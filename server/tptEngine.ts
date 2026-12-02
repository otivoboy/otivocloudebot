import WebSocket from 'ws';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AuthMode, VirtualAccountInfo } from '../src/types.ts';
import {
  classifyTpTTradingError,
  computeTpTMartingaleStake,
  computeTpTMarketAnalysis,
  countTrailingTpTLosses,
  DEFAULT_TPT_CONFIG,
  evaluateTpTAllMarketsAnalysisTick,
  evaluateTpTAnalysisTick,
  evaluateTpTAutoResetAfterTp,
  evaluateTpTContractOutcome,
  evaluateTpTDueAlarms,
  evaluateTpTStopConditions,
  extractTpTLastDigit,
  extractTpTPocEntrySpot,
  extractTpTPocExitSpot,
  findTpTFirstTickAfterBuy,
  findTpTNextTickAfterEntry,
  getTpTDualSyncLegContracts,
  getTpTRequiredTickSymbols,
  isTpT1TickInstantDigitContract,
  isTpTAccumulatorContract,
  isTpTDigitBarrierContract,
  isTpTHardAuthFailure,
  isTpTMartingaleActive,
  reconcileTpTSettlement,
  resolveNextTpTContractForTick,
  resolveTpT1TickFastSettlement,
  resolveTpTActiveAnalysisCategory,
  resolveTpTContinuousLossMarketLock,
  resolveTpTNextAccumulatorMarket,
  resolveTpTNextMarket,
  resolveTpTOverUnderAnalysisPlan,
  resolveTpTPredictionDigit,
  resolveTpTTickDispatchGate,
  resolveTpTTickEndpoints,
  roundTpTCurrency,
  sanitizeTpTConfig,
  shouldAcceptTpTTickEpoch,
  TPT_DATA_APP_ID,
  TPT_ROTATION_MARKETS,
  TPT_WS_DEFAULT_APP_ID,
  usesTpTAccumulator,
  type TpTConfig,
  type TpTContractType,
  type TpTLogEntry,
  type TpTMarketScanTracker,
  type TpTScannedMarketState,
  type TpTSnapshot,
  type TpTToast,
  type TpTTradeRecord,
} from '../src/lib/tptEngineLogic.ts';
import {
  evaluateTpTWatchdogHealth,
  sanitizePersistedTpTRuntime,
  shouldAutoResumeTpT,
  type TpTPersistedOpenContract,
  type TpTPersistedRuntime,
} from '../src/lib/tptCloudState.ts';

const PAT_API_URL = 'https://api.derivws.com/trading/v1/options';
const TPT_CONFIG_FILE = path.resolve(process.cwd(), 'data', 'tpt_config.json');
const TPT_RUNTIME_FILE = path.resolve(process.cwd(), 'data', 'tpt_runtime.json');
const TPT_CUSTOM_CONNECTION_FILE = path.resolve(
  process.cwd(),
  'data',
  'tpt_custom_connection.json'
);

export interface TpTCredentials {
  token: string;
  authMode: AuthMode;
  accountId?: string;
  appId: string;
}

interface PendingReq {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class TpTWsClient {
  private ws: WebSocket | null = null;
  private nextReqId = 1;
  private pending = new Map<number, PendingReq>();
  private subscribers = new Set<(msg: any) => void>();
  private closeListeners = new Set<(closedByCaller: boolean) => void>();
  private closedByCaller = false;
  private lastActivityAt = 0;

  async connect(
    url: string,
    timeoutMs = 15_000,
    headers?: Record<string, string>
  ): Promise<void> {
    this.closedByCaller = false;
    await this.close();
    this.closedByCaller = false;

    await new Promise<void>((resolve, reject) => {
      const ws = headers ? new WebSocket(url, { headers }) : new WebSocket(url);
      this.ws = ws;
      let settled = false;

      const onErr = (err: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      };

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.safeDisposeSocket(ws);
          if (this.ws === ws) this.ws = null;
          reject(new Error('TpT WebSocket connection timed out.'));
        }
      }, timeoutMs);

      ws.on('error', onErr);

      ws.once('open', () => {
        this.lastActivityAt = Date.now();
        if (settled) {
          this.safeDisposeSocket(ws);
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve();
      });

      ws.on('pong', () => {
        this.lastActivityAt = Date.now();
      });

      ws.on('message', (raw) => {
        this.lastActivityAt = Date.now();
        try {
          const msg = JSON.parse(raw.toString());
          const reqId = msg.req_id;
          if (typeof reqId === 'number' && this.pending.has(reqId)) {
            const p = this.pending.get(reqId)!;
            clearTimeout(p.timer);
            this.pending.delete(reqId);
            p.resolve(msg);
          }
          for (const sub of this.subscribers) {
            try {
              sub(msg);
            } catch {
              // ignore subscriber failure
            }
          }
        } catch {
          // ignore invalid JSON
        }
      });

      ws.on('close', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('Deriv WebSocket closed before opening'));
        }
        if (this.ws === ws) {
          this.ws = null;
        }
        for (const [id, p] of this.pending.entries()) {
          clearTimeout(p.timer);
          this.pending.delete(id);
          p.reject(
            new Error(
              this.closedByCaller ? 'Connection closed' : 'Deriv WebSocket disconnected'
            )
          );
        }
        for (const fn of this.closeListeners) {
          try {
            fn(this.closedByCaller);
          } catch {
            // ignore listener errors
          }
        }
      });
    });
  }

  private safeDisposeSocket(ws: WebSocket): void {
    try {
      ws.removeAllListeners('open');
      ws.removeAllListeners('message');
      ws.removeAllListeners('close');
      ws.removeAllListeners('error');
      ws.on('error', () => {});
      if (ws.readyState === WebSocket.OPEN) {
        ws.close();
      } else if (ws.readyState === WebSocket.CONNECTING) {
        ws.terminate();
      }
    } catch {
      // ignore disposal errors
    }
  }

  isOpen(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  getLastActivityAt(): number {
    return this.lastActivityAt;
  }

  onMessage(fn: (msg: any) => void): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  onClose(fn: (closedByCaller: boolean) => void): () => void {
    this.closeListeners.add(fn);
    return () => this.closeListeners.delete(fn);
  }

  sendFireAndForget(payload: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify({ ...payload, req_id: this.nextReqId++ }));
    } catch {
      // ignore send errors
    }
  }

  request(payload: Record<string, unknown>, timeoutMs = 12_000): Promise<any> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('WebSocket is not open.'));
    }
    const reqId = this.nextReqId++;
    const body = { ...payload, req_id: reqId };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`Deriv request timed out (${Object.keys(payload)[0]})`));
      }, timeoutMs);
      this.pending.set(reqId, { resolve, reject, timer });
      try {
        this.ws!.send(JSON.stringify(body));
      } catch (err: any) {
        clearTimeout(timer);
        this.pending.delete(reqId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async close(): Promise<void> {
    this.closedByCaller = true;
    const ws = this.ws;
    this.ws = null;
    for (const [id, p] of this.pending.entries()) {
      clearTimeout(p.timer);
      this.pending.delete(id);
      p.reject(new Error('Connection closed'));
    }
    if (!ws) return;
    this.safeDisposeSocket(ws);
  }
}

export class TpTBotEngine {
  private onStateChange: (snapshot: TpTSnapshot) => void;
  private getHostCredentials: () => TpTCredentials | null;
  private ensureHostConnected?: () => Promise<unknown>;
  private getVirtualCredentials?: () => TpTCredentials | null;
  private hasVirtualTokenCb?: () => boolean;
  private getVirtualAccount?: () => VirtualAccountInfo | null;
  private ensureVirtualConnected?: () => Promise<unknown>;

  private config: TpTConfig = structuredClone(DEFAULT_TPT_CONFIG);
  private creds: TpTCredentials | null = null;
  private connectionSource: 'synced' | 'custom' | 'none' = 'none';
  private userDisconnectedExplicitly = false;

  private connected = false;
  private loginId: string | null = null;
  private accountType: 'REAL' | 'DEMO' | null = null;
  private isVirtual = false;
  private balance: number | null = null;
  private currency = 'USD';

  private isTrading = false;
  private pendingDispatch = false;
  private pendingDispatchStartedAt = 0;
  private pendingTickDispatchAfterBuy = false;
  private dispatchedCount = 0;
  private lastDispatchAttemptAt = 0;
  private lastSettlementAt = 0;
  private tradeReconnectPromise: Promise<void> | null = null;
  private reconnectNoticeLogged = false;
  private configUpdatedAt = 0;
  private hasPersistedRuntime = false;
  private hasAttemptedCloudResume = false;
  private pendingAutoResumeFromHost = false;
  private persistedWasTrading = false;
  private persistTimer: NodeJS.Timeout | null = null;
  private alarmTimer: NodeJS.Timeout | null = null;
  private alarmCheckInFlight = false;
  private alarmLastAttemptAt = new Map<string, number>();

  private currentPrice: number | null = null;
  private lastDigit: number | null = null;
  private activeSymbol: string = DEFAULT_TPT_CONFIG.symbol;
  private totalProfitLoss = 0;
  private cumulativeProfitLoss = 0;
  private totalStake = 0;
  private totalPayout = 0;
  private wins = 0;
  private losses = 0;
  private virtualTrades = 0;
  private virtualWins = 0;
  private virtualLossesStreak = 0;
  private inRealPhase = true;
  private lastTradeResult: 'win' | 'loss' | null = null;
  private consecutiveLosses = 0;
  private currentStake = DEFAULT_TPT_CONFIG.stake;
  private activeContractType: TpTContractType = DEFAULT_TPT_CONFIG.contractType;
  private inRecovery = false;
  private continuousLossLockedMarket: string | null = null;
  private hybridIndex = 0;
  private dualSyncLegLosses: [number, number] = [0, 0];
  private dualSyncLegStakes: [number, number] = [
    DEFAULT_TPT_CONFIG.stake,
    DEFAULT_TPT_CONFIG.stake,
  ];
  private stoppedReason: string | null = null;
  private analysisTriggered = true;
  private analysisLockedSymbol: string | null = null;
  private analysisStreak = 0;
  private analysisPreviousQuote: number | null = null;
  private analysisLastDirection: 'RISE' | 'FALL' | 'FLAT' | null = null;
  private analysisScanTracker: TpTMarketScanTracker = {
    streaks: {},
    previousQuotes: {},
    lastDirections: {},
  };
  private lastScanEmitAt = 0;
  private tradeHistory: TpTTradeRecord[] = [];
  private logs: TpTLogEntry[] = [];
  private tradeSeq = 0;
  private lastToast: TpTToast | null = null;
  private toastSeq = 1;
  private error: string | null = null;

  private tradeWs: TpTWsClient | null = null;
  private virtualTradeWs: TpTWsClient | null = null;
  private virtualCreds: TpTCredentials | null = null;
  private virtualLoginId: string | null = null;
  private virtualBalance: number | null = null;
  private virtualCurrency = 'USD';
  private virtualUnsupportedDirectBuy = false;
  private virtualReconnectPromise: Promise<void> | null = null;
  private virtualKeepaliveTimer: NodeJS.Timeout | null = null;
  private tickWs: TpTWsClient | null = null;
  private subscribedTickSymbol: string | null = null;
  private activeTickEndpointKey: string | null = null;
  private tickReconnectTimer: NodeJS.Timeout | null = null;
  private tradeReconnectTimer: NodeJS.Timeout | null = null;
  private keepaliveTimer: NodeJS.Timeout | null = null;
  private tickKeepaliveTimer: NodeJS.Timeout | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private unsupportedDirectBuy = false;

  private tickSeq = 0;
  private tickStreamOpenedAt = 0;
  private lastTickEpochBySymbol = new Map<string, number>();
  private lastTickAtBySymbol = new Map<string, number>();
  private latestQuoteBySymbol = new Map<string, { quote: number; epoch?: number }>();
  private lastTickReceivedAt = 0;
  private recentTicks: { seq: number; epoch?: number; symbol: string; quote: number }[] = [];
  private recentTicksBySymbol = new Map<
    string,
    { seq: number; epoch?: number; symbol: string; quote: number }[]
  >();

  private openContracts = new Map<
    string,
    {
      tradeId: string;
      contractId: string;
      seq: number;
      symbol: string;
      contractType: TpTContractType;
      prediction?: number;
      stake: number;
      potentialPayout: number;
      openedAt: number;
      openedTickSeq: number;
      buyStartTime?: number;
      triggerSpot?: number;
      buySpot?: number;
      entrySpot?: number;
      entryTickSeq?: number;
      entryEpoch?: number;
      lastCurrentSpot?: number;
      pocSubId?: string;
      dualLegIndex?: 0 | 1;
      isRecovery?: boolean;
      isVirtual?: boolean;
    }
  >();
  private fastSettledAwaitingPoc = new Map<
    string,
    {
      tradeId: string;
      contractId: string;
      seq: number;
      symbol: string;
      contractType: TpTContractType;
      prediction?: number;
      stake: number;
      potentialPayout: number;
      openedAt: number;
      openedTickSeq: number;
      buyStartTime?: number;
      triggerSpot?: number;
      buySpot?: number;
      entrySpot?: number;
      lastCurrentSpot?: number;
      pocSubId?: string;
      dualLegIndex?: 0 | 1;
      isRecovery?: boolean;
      isVirtual?: boolean;
      fastWon: boolean;
      fastStake: number;
      fastPayout: number;
      fastProfit: number;
      fastSettledAt: number;
    }
  >();
  private settlingContracts = new Set<string>();

  constructor(opts: {
    onStateChange: (snapshot: TpTSnapshot) => void;
    getHostCredentials: () => TpTCredentials | null;
    ensureHostConnected?: () => Promise<unknown>;
    getVirtualCredentials?: () => TpTCredentials | null;
    hasVirtualToken?: () => boolean;
    getVirtualAccount?: () => VirtualAccountInfo | null;
    ensureVirtualConnected?: () => Promise<unknown>;
  }) {
    this.onStateChange = opts.onStateChange;
    this.getHostCredentials = opts.getHostCredentials;
    this.ensureHostConnected = opts.ensureHostConnected;
    this.getVirtualCredentials = opts.getVirtualCredentials;
    this.hasVirtualTokenCb = opts.hasVirtualToken;
    this.getVirtualAccount = opts.getVirtualAccount;
    this.ensureVirtualConnected = opts.ensureVirtualConnected;
    this.loadConfig();
    this.activeSymbol = this.config.symbol;
    this.activeContractType =
      this.config.tradingMode === 'hybrid'
        ? this.config.hybridTypes[0] ?? this.config.contractType
        : this.config.contractType;
    this.currentStake =
      this.config.tradingMode === 'dual_sync'
        ? roundTpTCurrency(this.config.stake * 2)
        : computeTpTMartingaleStake(this.config, 0, this.activeContractType);
    this.dualSyncLegStakes = [this.config.stake, this.config.stake];
    this.inRealPhase = !this.config.virtualEnabled;
    this.loadRuntimeFromDisk();
    this.startTickKeepalive();
    this.startAlarmScheduler();
    this.ensureTickStream(this.activeSymbol || this.config.symbol).catch(() => {});
  }

  public isRunning(): boolean {
    return this.isTrading;
  }

  public flushPersistence(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.saveConfig();
    this.saveRuntimeNow();
  }

  private ensureDataDir(): void {
    const dir = path.dirname(TPT_CONFIG_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  private loadConfig(): void {
    try {
      if (fs.existsSync(TPT_CONFIG_FILE)) {
        const stat = fs.statSync(TPT_CONFIG_FILE);
        const raw = JSON.parse(fs.readFileSync(TPT_CONFIG_FILE, 'utf-8'));
        this.config = sanitizeTpTConfig(raw);
        if (typeof raw?.configUpdatedAt === 'number' && Number.isFinite(raw.configUpdatedAt)) {
          this.configUpdatedAt = raw.configUpdatedAt;
        } else {
          this.configUpdatedAt = Math.round(stat.mtimeMs);
        }
      }
    } catch {
      this.config = structuredClone(DEFAULT_TPT_CONFIG);
      this.configUpdatedAt = 0;
    }
  }

  private saveConfig(): void {
    try {
      this.ensureDataDir();
      fs.writeFileSync(
        TPT_CONFIG_FILE,
        JSON.stringify({ ...this.config, configUpdatedAt: this.configUpdatedAt }, null, 2)
      );
    } catch {
      // ignore disk write failures
    }
  }

  private saveCustomConnectionToDisk(creds: TpTCredentials): void {
    try {
      this.ensureDataDir();
      fs.writeFileSync(TPT_CUSTOM_CONNECTION_FILE, JSON.stringify(creds, null, 2), {
        mode: 0o600,
      });
    } catch {
      // ignore disk write failures
    }
  }

  private loadCustomConnectionFromDisk(): TpTCredentials | null {
    try {
      if (!fs.existsSync(TPT_CUSTOM_CONNECTION_FILE)) return null;
      const raw = JSON.parse(fs.readFileSync(TPT_CUSTOM_CONNECTION_FILE, 'utf-8'));
      if (!raw || typeof raw.token !== 'string' || !raw.token.trim()) return null;
      return {
        token: raw.token.trim(),
        authMode: raw.authMode === 'pat' ? 'pat' : 'api_token',
        accountId: typeof raw.accountId === 'string' ? raw.accountId.trim() : undefined,
        appId:
          typeof raw.appId === 'string' && raw.appId.trim()
            ? raw.appId.trim()
            : raw.authMode === 'pat'
            ? TPT_DATA_APP_ID
            : TPT_WS_DEFAULT_APP_ID,
      };
    } catch {
      return null;
    }
  }

  private clearCustomConnectionFromDisk(): void {
    try {
      if (fs.existsSync(TPT_CUSTOM_CONNECTION_FILE)) {
        fs.unlinkSync(TPT_CUSTOM_CONNECTION_FILE);
      }
    } catch {
      // ignore disk errors
    }
  }

  private buildPersistedRuntime(): TpTPersistedRuntime {
    const openContracts: TpTPersistedOpenContract[] = [
      ...Array.from(this.openContracts.values()).map((c) => ({
        tradeId: c.tradeId,
        contractId: c.contractId,
        seq: c.seq,
        symbol: c.symbol,
        contractType: c.contractType,
        prediction: c.prediction,
        stake: c.stake,
        potentialPayout: c.potentialPayout,
        openedAt: c.openedAt,
        openedTickSeq: c.openedTickSeq,
        buyStartTime: c.buyStartTime,
        triggerSpot: c.triggerSpot,
        buySpot: c.buySpot,
        entrySpot: c.entrySpot,
        lastCurrentSpot: c.lastCurrentSpot,
        dualLegIndex: c.dualLegIndex,
        isRecovery: c.isRecovery,
        isVirtual: c.isVirtual,
        fastSettled: false,
      })),
      ...Array.from(this.fastSettledAwaitingPoc.values()).map((c) => ({
        tradeId: c.tradeId,
        contractId: c.contractId,
        seq: c.seq,
        symbol: c.symbol,
        contractType: c.contractType,
        prediction: c.prediction,
        stake: c.stake,
        potentialPayout: c.potentialPayout,
        openedAt: c.openedAt,
        openedTickSeq: c.openedTickSeq,
        buyStartTime: c.buyStartTime,
        triggerSpot: c.triggerSpot,
        buySpot: c.buySpot,
        entrySpot: c.entrySpot,
        lastCurrentSpot: c.lastCurrentSpot,
        dualLegIndex: c.dualLegIndex,
        isRecovery: c.isRecovery,
        isVirtual: c.isVirtual,
        fastSettled: true,
        fastWon: c.fastWon,
        fastStake: c.fastStake,
        fastPayout: c.fastPayout,
        fastProfit: c.fastProfit,
        fastSettledAt: c.fastSettledAt,
      })),
    ];

    return {
      version: 1,
      savedAt: Date.now(),
      configUpdatedAt: this.configUpdatedAt,
      isTrading: this.isTrading,
      connectionSource: this.connectionSource,
      userDisconnectedExplicitly: this.userDisconnectedExplicitly,
      activeSymbol: this.activeSymbol || this.config.symbol,
      totalProfitLoss: roundTpTCurrency(this.totalProfitLoss),
      cumulativeProfitLoss: roundTpTCurrency(this.cumulativeProfitLoss),
      totalStake: roundTpTCurrency(this.totalStake),
      totalPayout: roundTpTCurrency(this.totalPayout),
      wins: this.wins,
      losses: this.losses,
      virtualTrades: this.virtualTrades,
      virtualWins: this.virtualWins,
      virtualLossesStreak: this.virtualLossesStreak,
      inRealPhase: this.config.virtualEnabled ? this.inRealPhase : true,
      lastTradeResult: this.lastTradeResult,
      consecutiveLosses: this.consecutiveLosses,
      currentStake: roundTpTCurrency(this.currentStake),
      activeContractType: this.activeContractType,
      inRecovery: this.inRecovery,
      continuousLossLockedMarket: this.continuousLossLockedMarket,
      hybridIndex: this.hybridIndex,
      dualSyncLegLosses: [this.dualSyncLegLosses[0], this.dualSyncLegLosses[1]],
      dualSyncLegStakes: [this.dualSyncLegStakes[0], this.dualSyncLegStakes[1]],
      dispatchedCount: this.dispatchedCount,
      stoppedReason: this.stoppedReason,
      analysisTriggered: this.analysisTriggered,
      analysisLockedSymbol: this.analysisLockedSymbol,
      analysisStreak: this.analysisStreak,
      analysisPreviousQuote: this.analysisPreviousQuote,
      analysisLastDirection: this.analysisLastDirection,
      tradeSeq: this.tradeSeq,
      tradeHistory: this.tradeHistory.slice(0, 100),
      logs: this.logs.slice(0, 120),
      openContracts: openContracts.slice(0, 40),
    };
  }

  private saveRuntimeNow(): void {
    try {
      this.ensureDataDir();
      const payload = this.buildPersistedRuntime();
      this.hasPersistedRuntime = true;
      fs.writeFileSync(TPT_RUNTIME_FILE, JSON.stringify(payload, null, 2));
    } catch {
      // ignore disk write failures
    }
  }

  private schedulePersistRuntime(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.saveRuntimeNow();
    }, 350);
  }

  private loadRuntimeFromDisk(): void {
    try {
      if (!fs.existsSync(TPT_RUNTIME_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(TPT_RUNTIME_FILE, 'utf-8'));
      const restored = sanitizePersistedTpTRuntime(raw, this.config);
      if (!restored) return;

      this.hasPersistedRuntime = true;
      if (restored.configUpdatedAt > this.configUpdatedAt) {
        this.configUpdatedAt = restored.configUpdatedAt;
      }
      this.connectionSource = restored.connectionSource;
      this.userDisconnectedExplicitly = restored.userDisconnectedExplicitly;
      this.activeSymbol = restored.activeSymbol;
      this.totalProfitLoss = restored.totalProfitLoss;
      this.cumulativeProfitLoss = restored.cumulativeProfitLoss;
      this.totalStake = restored.totalStake;
      this.totalPayout = restored.totalPayout;
      this.wins = restored.wins;
      this.losses = restored.losses;
      this.virtualTrades = restored.virtualTrades ?? 0;
      this.virtualWins = restored.virtualWins ?? 0;
      this.virtualLossesStreak = restored.virtualLossesStreak ?? 0;
      this.inRealPhase = this.config.virtualEnabled ? (restored.inRealPhase ?? false) : true;
      this.lastTradeResult = restored.lastTradeResult;
      this.consecutiveLosses = restored.consecutiveLosses;
      this.currentStake = restored.currentStake;
      this.activeContractType = restored.activeContractType;
      this.inRecovery = restored.inRecovery;
      this.continuousLossLockedMarket = restored.continuousLossLockedMarket;
      this.hybridIndex = restored.hybridIndex;
      this.dualSyncLegLosses = restored.dualSyncLegLosses;
      this.dualSyncLegStakes = restored.dualSyncLegStakes;
      this.dispatchedCount = restored.dispatchedCount;
      this.stoppedReason = restored.stoppedReason;
      this.analysisTriggered = restored.analysisTriggered;
      this.analysisLockedSymbol = restored.analysisLockedSymbol;
      this.analysisStreak = restored.analysisStreak;
      this.analysisPreviousQuote = restored.analysisPreviousQuote;
      this.analysisLastDirection = restored.analysisLastDirection;
      this.tradeSeq = restored.tradeSeq;
      this.tradeHistory = restored.tradeHistory;
      this.logs = restored.logs;
      this.persistedWasTrading = shouldAutoResumeTpT(restored, this.config);

      for (const oc of restored.openContracts) {
        if (oc.fastSettled) {
          this.fastSettledAwaitingPoc.set(oc.contractId, {
            tradeId: oc.tradeId,
            contractId: oc.contractId,
            seq: oc.seq,
            symbol: oc.symbol,
            contractType: oc.contractType,
            prediction: oc.prediction,
            stake: oc.stake,
            potentialPayout: oc.potentialPayout,
            openedAt: oc.openedAt,
            openedTickSeq: oc.openedTickSeq,
            buyStartTime: oc.buyStartTime,
            triggerSpot: oc.triggerSpot,
            buySpot: oc.buySpot,
            entrySpot: oc.entrySpot,
            lastCurrentSpot: oc.lastCurrentSpot,
            dualLegIndex: oc.dualLegIndex,
            isRecovery: oc.isRecovery,
            isVirtual: oc.isVirtual,
            fastWon: Boolean(oc.fastWon),
            fastStake: oc.fastStake ?? oc.stake,
            fastPayout: oc.fastPayout ?? 0,
            fastProfit: oc.fastProfit ?? 0,
            fastSettledAt: oc.fastSettledAt ?? Date.now(),
          });
        } else {
          this.openContracts.set(oc.contractId, {
            tradeId: oc.tradeId,
            contractId: oc.contractId,
            seq: oc.seq,
            symbol: oc.symbol,
            contractType: oc.contractType,
            prediction: oc.prediction,
            stake: oc.stake,
            potentialPayout: oc.potentialPayout,
            openedAt: oc.openedAt,
            openedTickSeq: oc.openedTickSeq,
            buyStartTime: oc.buyStartTime,
            triggerSpot: oc.triggerSpot,
            buySpot: oc.buySpot,
            entrySpot: oc.entrySpot,
            lastCurrentSpot: oc.lastCurrentSpot,
            dualLegIndex: oc.dualLegIndex,
            isRecovery: oc.isRecovery,
            isVirtual: oc.isVirtual,
          });
        }
      }
    } catch {
      // ignore corrupted runtime cache on disk
    }
  }

  private async activateResumedTradingSession(): Promise<void> {
    if (this.isTrading || !this.connected || !this.tradeWs?.isOpen()) return;
    this.persistedWasTrading = false;
    this.pendingAutoResumeFromHost = false;
    this.isTrading = true;
    this.pendingDispatch = false;
    this.pendingDispatchStartedAt = 0;
    this.pendingTickDispatchAfterBuy = false;
    this.stoppedReason = null;
    this.reconnectNoticeLogged = false;
    this.error = null;
    await this.ensureTickStream(this.activeSymbol || this.config.symbol);
    this.startWatchdog();
    if (this.openContracts.size > 0 || this.fastSettledAwaitingPoc.size > 0) {
      this.resubscribeOpenContracts();
    }
    this.addLog(
      'info',
      `TpT cloud session auto-resumed (${this.wins}W · ${this.losses}L · P&L ${
        this.totalProfitLoss >= 0 ? '+' : '-'
      }$${Math.abs(this.totalProfitLoss).toFixed(2)} · Next $${this.currentStake.toFixed(2)}).`
    );
    this.saveRuntimeNow();
    this.emitState();
    const lastActiveTickAt = this.lastTickAtBySymbol.get(this.activeSymbol) ?? 0;
    if (
      this.analysisTriggered &&
      this.currentPrice !== null &&
      lastActiveTickAt > 0 &&
      Date.now() - lastActiveTickAt <= 5_000
    ) {
      void this.dispatchFastTickTrade();
    }
  }

  async resumePersistedSession(): Promise<void> {
    if (this.hasAttemptedCloudResume) return;
    this.hasAttemptedCloudResume = true;

    const customCreds =
      this.connectionSource === 'custom' ? this.loadCustomConnectionFromDisk() : null;

    if (customCreds && !this.userDisconnectedExplicitly) {
      try {
        await this.connectWithCredentials(customCreds, 'custom', false);
      } catch {
        // leave disconnected if custom auth failed
      }
    } else if (!this.userDisconnectedExplicitly) {
      await this.syncFromHostAccount(false);
    }

    await this.syncVirtualConnectionFromHost().catch(() => {});

    if (this.openContracts.size > 0 || this.fastSettledAwaitingPoc.size > 0) {
      this.resubscribeOpenContracts();
    }

    if (this.persistedWasTrading) {
      if (this.connected && this.tradeWs?.isOpen()) {
        await this.activateResumedTradingSession();
      } else if (this.connectionSource !== 'custom' && !this.userDisconnectedExplicitly) {
        this.pendingAutoResumeFromHost = true;
      }
    }
  }

  getSnapshot(): TpTSnapshot {
    const activeSym = this.activeSymbol || this.config.symbol;
    const activeQuotes = (this.recentTicksBySymbol.get(activeSym) ?? [])
      .slice(-100)
      .map((t) => t.quote);
    const overDigit =
      this.config.tradingMode === 'dual_sync'
        ? this.config.dualOuPredictions?.over ?? 5
        : typeof this.config.digits?.DIGITOVER === 'number'
        ? this.config.digits.DIGITOVER
        : 1;
    const underDigit =
      this.config.tradingMode === 'dual_sync'
        ? this.config.dualOuPredictions?.under ?? 4
        : typeof this.config.digits?.DIGITUNDER === 'number'
        ? this.config.digits.DIGITUNDER
        : 8;
    const analysisSummary = computeTpTMarketAnalysis({
      quotes: activeQuotes,
      symbol: activeSym,
      overDigit,
      underDigit,
      matchDigit:
        typeof this.config.digits?.DIGITMATCH === 'number'
          ? this.config.digits.DIGITMATCH
          : undefined,
      differDigit:
        typeof this.config.digits?.DIGITDIFF === 'number'
          ? this.config.digits.DIGITDIFF
          : undefined,
    });
    const analysisCat = resolveTpTActiveAnalysisCategory(
      this.config,
      this.activeContractType
    );
    const analysisOuPlan =
      analysisCat === 'digits' && this.config.analysisOverUnderEnabled
        ? resolveTpTOverUnderAnalysisPlan(this.config, this.activeContractType)
        : null;
    const analysisTargetCount =
      analysisCat === 'digits' && analysisOuPlan
        ? analysisOuPlan.consecutiveCount
        : analysisCat === 'even_odd'
        ? this.config.analysisEvenOddCount
        : analysisCat === 'rise_fall'
        ? this.config.analysisRiseFallCount
        : 1;
    const scanPrefix = this.config.analysisScanAllMarkets ? 'All Markets · ' : '';
    const analysisWaitingLabel = !this.config.analysisEnabled
      ? 'Analysis OFF'
      : this.analysisTriggered
      ? this.analysisLockedSymbol
        ? `Locked ${this.analysisLockedSymbol} · Trading to TP`
        : 'Triggered · Trading to TP'
      : analysisCat === 'digits'
      ? analysisOuPlan
        ? `${scanPrefix}${analysisOuPlan.contractType === 'DIGITOVER' ? 'Over' : 'Under'} ${analysisOuPlan.barrier} · ${this.analysisStreak}/${analysisTargetCount} [${analysisOuPlan.waitDigits.join(', ')}]`
        : `${scanPrefix}Wait Digit(s): [${this.config.analysisWaitDigits.join(', ') || 'None'}]`
      : analysisCat === 'even_odd'
      ? `${scanPrefix}Count ${this.analysisStreak}/${analysisTargetCount} ${this.config.analysisEvenOddTarget}`
      : `${scanPrefix}Count ${this.analysisStreak}/${analysisTargetCount} ${this.config.analysisRiseFallTarget}`;

    const marketStates: TpTScannedMarketState[] | undefined =
      this.config.analysisEnabled && this.config.analysisScanAllMarkets
        ? TPT_ROTATION_MARKETS.map((m) => {
            const symTicks = this.recentTicksBySymbol.get(m.symbol) ?? [];
            const latest = this.latestQuoteBySymbol.get(m.symbol);
            const currentPrice = latest && Number.isFinite(latest.quote) ? latest.quote : null;
            const lastDigit =
              currentPrice !== null ? extractTpTLastDigit(currentPrice, m.symbol) : null;
            return {
              symbol: m.symbol,
              shortLabel: m.shortLabel,
              lastDigit,
              currentPrice,
              streak: this.analysisScanTracker.streaks[m.symbol] ?? 0,
              targetCount: analysisTargetCount,
              sampleCount: symTicks.length,
              lastDirection: this.analysisScanTracker.lastDirections[m.symbol] ?? null,
            };
          })
        : undefined;

    return {
      connected: this.connected,
      connectionSource: this.connectionSource,
      loginId: this.loginId,
      accountType: this.accountType,
      appId: this.creds?.appId ?? this.getHostCredentials()?.appId ?? null,
      isVirtual: this.isVirtual,
      balance: this.balance,
      currency: this.currency,
      isTrading: this.isTrading,
      symbol: activeSym,
      activeMarket: activeSym,
      currentPrice: this.currentPrice,
      lastDigit: this.lastDigit,
      totalProfitLoss: roundTpTCurrency(this.totalProfitLoss),
      cumulativeProfitLoss: roundTpTCurrency(this.cumulativeProfitLoss),
      totalStake: roundTpTCurrency(this.totalStake),
      totalPayout: roundTpTCurrency(this.totalPayout),
      wins: this.wins,
      losses: this.losses,
      virtualTrades: this.virtualTrades,
      virtualWins: this.virtualWins,
      virtualLossesStreak: this.virtualLossesStreak,
      inRealPhase: this.config.virtualEnabled ? this.inRealPhase : true,
      hasVirtualToken: Boolean(
        this.getVirtualCredentials?.()?.token ||
          this.hasVirtualTokenCb?.() ||
          this.virtualCreds?.token
      ),
      virtualLoginId:
        this.virtualLoginId ?? this.getVirtualAccount?.()?.loginId ?? null,
      virtualBalance:
        this.virtualBalance ?? this.getVirtualAccount?.()?.balance ?? null,
      virtualCurrency:
        this.virtualCurrency || this.getVirtualAccount?.()?.currency || 'USD',
      openContractsCount: this.openContracts.size,
      lastTradeResult: this.lastTradeResult,
      consecutiveLosses: this.consecutiveLosses,
      currentStake: roundTpTCurrency(this.currentStake),
      activeContractType: this.activeContractType,
      inRecovery: this.inRecovery,
      continuousLossLockedMarket: this.continuousLossLockedMarket,
      recoveryContractType: this.config.recoveryEnabled ? this.config.recoveryContractType : null,
      hybridIndex: this.hybridIndex,
      dualSyncLegStakes:
        this.config.tradingMode === 'dual_sync'
          ? [roundTpTCurrency(this.dualSyncLegStakes[0]), roundTpTCurrency(this.dualSyncLegStakes[1])]
          : null,
      dualSyncLegLosses:
        this.config.tradingMode === 'dual_sync'
          ? [this.dualSyncLegLosses[0], this.dualSyncLegLosses[1]]
          : null,
      stoppedReason: this.stoppedReason,
      analysisSummary,
      analysisRuntime: {
        enabled: Boolean(this.config.analysisEnabled),
        scanAllMarkets: Boolean(this.config.analysisScanAllMarkets),
        lockedSymbol: this.analysisLockedSymbol,
        category: analysisCat,
        triggered: !this.config.analysisEnabled || this.analysisTriggered,
        waitingLabel: analysisWaitingLabel,
        currentStreak: this.analysisStreak,
        targetCount: analysisTargetCount,
        lastEvaluatedDigit: this.lastDigit,
        lastDirection: this.analysisLastDirection,
        marketStates,
      },
      config: this.config,
      configUpdatedAt: this.configUpdatedAt,
      cloudPersisted: this.hasPersistedRuntime || this.configUpdatedAt > 0,
      tradeHistory: this.tradeHistory,
      logs: this.logs,
      lastToast: this.lastToast,
      error: this.error,
    };
  }

  private emitState(): void {
    this.onStateChange(this.getSnapshot());
  }

  private addLog(level: TpTLogEntry['level'], message: string): void {
    const entry: TpTLogEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      level,
      message,
    };
    this.logs = [entry, ...this.logs].slice(0, 120);
  }

  private pushToast(
    title: string,
    description: string,
    variant: 'default' | 'destructive' = 'default'
  ): void {
    this.lastToast = {
      id: this.toastSeq++,
      title,
      description,
      variant,
    };
    this.emitState();
  }

  async syncFromHostAccount(force = false): Promise<void> {
    if (this.connectionSource === 'custom' && this.connected) return;
    if (!force && this.userDisconnectedExplicitly) return;
    const hostCreds = this.getHostCredentials();
    if (!hostCreds?.token) return;
    if (
      this.connected &&
      this.tradeWs?.isOpen() &&
      this.creds?.token === hostCreds.token &&
      this.creds?.authMode === hostCreds.authMode &&
      this.creds?.accountId === hostCreds.accountId &&
      this.creds?.appId === hostCreds.appId
    ) {
      if (this.pendingAutoResumeFromHost) {
        await this.activateResumedTradingSession();
      }
      return;
    }
    try {
      await this.connectWithCredentials(hostCreds, 'synced', false);
      if (this.pendingAutoResumeFromHost) {
        await this.activateResumedTradingSession();
      }
    } catch {
      // ignore background auto-sync failure
    }
  }

  syncAccountBalance(target: 'primary' | 'virtual', balance: number, currency?: string): void {
    if (!Number.isFinite(balance)) return;
    let changed = false;
    if (target === 'primary' && this.connectionSource === 'synced') {
      this.balance = balance;
      if (currency) this.currency = currency;
      changed = true;
    } else if (target === 'virtual') {
      this.virtualBalance = balance;
      if (currency) this.virtualCurrency = currency;
      changed = true;
    }
    if (changed) {
      this.emitState();
    }
  }

  async clearSyncedAccount(): Promise<void> {
    if (this.connectionSource !== 'synced') return;
    this.pendingAutoResumeFromHost = false;
    this.persistedWasTrading = false;
    this.stopTradingInternal(false);
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    if (this.tradeReconnectTimer) {
      clearTimeout(this.tradeReconnectTimer);
      this.tradeReconnectTimer = null;
    }
    if (this.tradeWs) {
      await this.tradeWs.close();
      this.tradeWs = null;
    }
    this.creds = null;
    this.connectionSource = 'none';
    this.connected = false;
    this.loginId = null;
    this.accountType = null;
    this.balance = null;
    this.error = null;
    this.userDisconnectedExplicitly = false;
    this.saveRuntimeNow();
    this.ensureTickStream(this.config.symbol, true).catch(() => {});
    this.emitState();
  }

  async connectWithToken(params: {
    token: string;
    authMode?: AuthMode;
    accountId?: string;
    appId?: string;
  }): Promise<TpTSnapshot> {
    const token = params.token.trim();
    if (!token) {
      throw new Error('Please enter your Deriv API token to connect.');
    }
    const authMode: AuthMode =
      params.authMode ?? (token.startsWith('pat_') ? 'pat' : 'api_token');
    const appId =
      params.appId?.trim() ||
      (authMode === 'pat' ? TPT_DATA_APP_ID : TPT_WS_DEFAULT_APP_ID);

    this.userDisconnectedExplicitly = false;
    this.pendingAutoResumeFromHost = false;
    const customCreds: TpTCredentials = {
      token,
      authMode,
      accountId: params.accountId?.trim() || undefined,
      appId,
    };
    await this.connectWithCredentials(customCreds, 'custom', true);
    this.saveCustomConnectionToDisk(customCreds);
    this.saveRuntimeNow();
    return this.getSnapshot();
  }

  async connectUsingHostAccount(): Promise<TpTSnapshot> {
    const hostCreds = this.getHostCredentials();
    if (!hostCreds?.token) {
      throw new Error('Connect your main Deriv API token first or enter a token for TpT.');
    }
    this.userDisconnectedExplicitly = false;
    this.clearCustomConnectionFromDisk();
    await this.connectWithCredentials(hostCreds, 'synced', true);
    this.saveRuntimeNow();
    return this.getSnapshot();
  }

  private async getPatWsUrl(accountId: string, pat: string, appId: string): Promise<string> {
    const res = await fetch(`${PAT_API_URL}/accounts/${encodeURIComponent(accountId)}/otp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pat}`,
        'Deriv-App-ID': appId,
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Deriv PAT authentication failed (${res.status}): ${txt || res.statusText}`);
    }
    const json: any = await res.json();
    const url = json?.data?.url;
    if (!url) {
      throw new Error('Deriv OTP endpoint did not return a WebSocket URL.');
    }
    return url;
  }

  private async openSocketForCredentials(creds: TpTCredentials): Promise<{
    client: TpTWsClient;
    loginId: string;
    isVirtual: boolean;
    balance: number;
    currency: string;
  }> {
    const client = new TpTWsClient();
    let loginId = creds.accountId || '';
    let isVirtual = loginId.toUpperCase().startsWith('VR') || loginId.toUpperCase().startsWith('DOT');
    let balance = 0;
    let currency = 'USD';

    if (creds.authMode === 'pat') {
      if (!creds.accountId?.trim()) {
        throw new Error('Deriv Account ID is required when using a pat_ token.');
      }
      const wsUrl = await this.getPatWsUrl(creds.accountId.trim(), creds.token, creds.appId);
      await client.connect(wsUrl, 15_000, {
        'Deriv-App-ID': creds.appId || TPT_DATA_APP_ID,
      });
      const balRes = await client.request({ balance: 1, subscribe: 1 });
      if (balRes.error) {
        await client.close();
        throw new Error(balRes.error.message || 'PAT balance fetch failed.');
      }
      const balData = balRes.balance ?? {};
      loginId = String(balData.loginid || creds.accountId.trim());
      isVirtual =
        typeof balData.is_virtual === 'number'
          ? balData.is_virtual === 1
          : loginId.toUpperCase().startsWith('VR') || loginId.toUpperCase().startsWith('DOT');
      balance = Number(balData.balance ?? 0);
      currency = String(balData.currency || 'USD');
    } else {
      const wsUrl = `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(
        creds.appId || TPT_WS_DEFAULT_APP_ID
      )}`;
      await client.connect(wsUrl, 15_000);
      const authRes = await client.request({ authorize: creds.token });
      if (authRes.error) {
        await client.close();
        throw new Error(authRes.error.message || 'Invalid Deriv API token.');
      }
      const auth = authRes.authorize;
      loginId = String(auth.loginid || '');
      isVirtual = Number(auth.is_virtual) === 1;
      const balSub = await client.request({ balance: 1, subscribe: 1 }).catch(() => null);
      balance =
        balSub && !balSub.error && balSub.balance
          ? Number(balSub.balance.balance)
          : Number(auth.balance ?? 0);
      currency =
        balSub && !balSub.error && balSub.balance?.currency
          ? String(balSub.balance.currency)
          : String(auth.currency || 'USD');
    }

    return { client, loginId, isVirtual, balance, currency };
  }

  private async connectWithCredentials(
    creds: TpTCredentials,
    source: 'synced' | 'custom',
    notify: boolean
  ): Promise<void> {
    const { client, loginId, isVirtual, balance, currency } =
      await this.openSocketForCredentials(creds);

    const prevWs = this.tradeWs;
    this.tradeWs = client;
    this.creds = creds;
    this.connectionSource = source;
    this.connected = true;
    this.loginId = loginId;
    this.isVirtual = isVirtual;
    this.accountType = isVirtual ? 'DEMO' : 'REAL';
    this.balance = balance;
    this.currency = currency;
    this.unsupportedDirectBuy = false;
    this.reconnectNoticeLogged = false;
    this.error = null;

    this.attachTradeSocketListeners(client);
    this.startKeepalive();

    if (prevWs && prevWs !== client) {
      await prevWs.close().catch(() => {});
    }

    if (this.openContracts.size > 0) {
      this.resubscribeOpenContracts();
    }

    // Ensure tick stream uses the active credentials' App ID / WS mode
    this.ensureTickStream(this.config.symbol, false).catch(() => {});
    this.addLog(
      'info',
      `TpT connected to ${loginId || 'Deriv API'} (${this.accountType} · App ID ${creds.appId}).`
    );

    if (notify) {
      this.pushToast('Connected', `TpT connected to ${loginId || 'Deriv API'} (${this.accountType})`);
    } else {
      this.emitState();
    }
  }

  async syncVirtualConnectionFromHost(): Promise<void> {
    const vCreds = this.getVirtualCredentials?.() ?? null;
    if (!vCreds?.token) {
      if (this.virtualKeepaliveTimer) {
        clearInterval(this.virtualKeepaliveTimer);
        this.virtualKeepaliveTimer = null;
      }
      if (this.virtualTradeWs) {
        await this.virtualTradeWs.close().catch(() => {});
        this.virtualTradeWs = null;
      }
      this.virtualCreds = null;
      this.virtualLoginId = null;
      this.virtualBalance = null;
      this.virtualCurrency = 'USD';
      this.emitState();
      return;
    }

    if (
      this.virtualTradeWs?.isOpen() &&
      this.virtualCreds?.token === vCreds.token &&
      this.virtualCreds?.authMode === vCreds.authMode &&
      this.virtualCreds?.accountId === vCreds.accountId
    ) {
      const vAcc = this.getVirtualAccount?.();
      if (vAcc) {
        this.virtualLoginId = vAcc.loginId;
        this.virtualBalance = vAcc.balance;
        this.virtualCurrency = vAcc.currency;
      }
      this.emitState();
      return;
    }

    try {
      const { client, loginId, balance, currency } =
        await this.openSocketForCredentials(vCreds);
      const prev = this.virtualTradeWs;
      this.virtualTradeWs = client;
      this.virtualCreds = vCreds;
      this.virtualLoginId = loginId;
      this.virtualBalance = balance;
      this.virtualCurrency = currency;
      this.virtualUnsupportedDirectBuy = false;
      this.attachVirtualSocketListeners(client);
      this.startVirtualKeepalive();
      if (prev && prev !== client) {
        await prev.close().catch(() => {});
      }
      this.emitState();
    } catch {
      const vAcc = this.getVirtualAccount?.();
      this.virtualCreds = vCreds;
      if (vAcc) {
        this.virtualLoginId = vAcc.loginId;
        this.virtualBalance = vAcc.balance;
        this.virtualCurrency = vAcc.currency;
      }
      this.emitState();
    }
  }

  private async ensureVirtualSocketConnected(forceNewSocket = false): Promise<boolean> {
    const freshCreds = this.getVirtualCredentials?.() ?? this.virtualCreds;
    if (!freshCreds?.token) {
      return false;
    }
    if (
      !forceNewSocket &&
      this.virtualTradeWs?.isOpen() &&
      this.virtualCreds?.token === freshCreds.token
    ) {
      return true;
    }
    if (this.virtualReconnectPromise) {
      try {
        await this.virtualReconnectPromise;
      } catch {
        // handled below
      }
      return Boolean(this.virtualTradeWs?.isOpen());
    }

    this.virtualReconnectPromise = (async () => {
      if (forceNewSocket && this.virtualTradeWs) {
        await this.virtualTradeWs.close().catch(() => {});
      }
      let delay = 350;
      for (let attempt = 0; attempt < 3; attempt++) {
        const creds = this.getVirtualCredentials?.() ?? freshCreds;
        if (!creds?.token) return;
        try {
          const { client, loginId, balance, currency } =
            await this.openSocketForCredentials(creds);
          const prev = this.virtualTradeWs;
          this.virtualTradeWs = client;
          this.virtualCreds = creds;
          this.virtualLoginId = loginId;
          this.virtualBalance = balance;
          this.virtualCurrency = currency;
          this.virtualUnsupportedDirectBuy = false;
          this.attachVirtualSocketListeners(client);
          this.startVirtualKeepalive();
          if (prev && prev !== client) {
            await prev.close().catch(() => {});
          }
          return;
        } catch (err: any) {
          const msg = err instanceof Error ? err.message : String(err);
          if (isTpTHardAuthFailure(msg)) return;
          if (attempt < 2) {
            await sleep(delay);
            delay = Math.min(delay * 2, 2_500);
          }
        }
      }
    })().finally(() => {
      this.virtualReconnectPromise = null;
    });

    await this.virtualReconnectPromise;
    return Boolean(this.virtualTradeWs?.isOpen());
  }

  private attachVirtualSocketListeners(client: TpTWsClient): void {
    client.onMessage((msg) => {
      if (this.virtualTradeWs !== client) return;
      if (msg.msg_type === 'balance' && msg.balance) {
        const nextBal = Number(msg.balance.balance);
        if (Number.isFinite(nextBal)) {
          this.virtualBalance = nextBal;
        }
        if (msg.balance.currency) {
          this.virtualCurrency = String(msg.balance.currency);
        }
        this.emitState();
      } else if (msg.msg_type === 'proposal_open_contract' && msg.proposal_open_contract) {
        const subId = msg.subscription?.id ? String(msg.subscription.id) : undefined;
        void this.handleProposalOpenContract(msg.proposal_open_contract, subId);
      }
    });

    client.onClose((closedByCaller) => {
      if (closedByCaller || this.virtualTradeWs !== client) return;
      if (this.getVirtualCredentials?.()?.token) {
        setTimeout(() => {
          if (this.getVirtualCredentials?.()?.token) {
            void this.ensureVirtualSocketConnected().catch(() => {});
          }
        }, 500);
      }
    });
  }

  private startVirtualKeepalive(): void {
    if (this.virtualKeepaliveTimer) clearInterval(this.virtualKeepaliveTimer);
    this.virtualKeepaliveTimer = setInterval(() => {
      if (!this.getVirtualCredentials?.()?.token) return;
      if (!this.virtualTradeWs || !this.virtualTradeWs.isOpen()) {
        void this.ensureVirtualSocketConnected();
        return;
      }
      this.virtualTradeWs.request({ ping: 1 }, 10_000).catch(() => {});
    }, 20_000);
  }

  private async ensureTradeSocketConnected(forceNewSocket = false): Promise<boolean> {
    if (!forceNewSocket && this.tradeWs?.isOpen()) {
      return true;
    }
    if (!this.creds || this.userDisconnectedExplicitly) {
      return false;
    }
    if (this.tradeReconnectPromise) {
      try {
        await this.tradeReconnectPromise;
      } catch {
        // handled below
      }
      return Boolean(this.tradeWs?.isOpen());
    }

    const credsSnapshot = this.creds;
    const sourceSnapshot: 'synced' | 'custom' =
      this.connectionSource === 'custom' ? 'custom' : 'synced';

    this.tradeReconnectPromise = (async () => {
      if (forceNewSocket && this.tradeWs) {
        await this.tradeWs.close().catch(() => {});
      }
      let delay = 400;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (!this.creds || this.userDisconnectedExplicitly) return;
        try {
          await this.connectWithCredentials(credsSnapshot, sourceSnapshot, false);
          return;
        } catch (err: any) {
          const msg = err instanceof Error ? err.message : String(err);
          if (isTpTHardAuthFailure(msg)) {
            if (this.isTrading) {
              this.stopTradingInternal(false, msg);
              this.error = msg;
              this.addLog('error', `TpT auth error: ${msg}`);
              this.pushToast('Auth Error', msg, 'destructive');
            }
            return;
          }
          if (attempt < 3) {
            await sleep(delay);
            delay = Math.min(delay * 2, 4_000);
          }
        }
      }
    })().finally(() => {
      this.tradeReconnectPromise = null;
    });

    await this.tradeReconnectPromise;
    return Boolean(this.tradeWs?.isOpen());
  }

  private attachTradeSocketListeners(client: TpTWsClient): void {
    client.onMessage((msg) => {
      if (this.tradeWs !== client) return;
      if (msg.msg_type === 'balance' && msg.balance) {
        const nextBal = Number(msg.balance.balance);
        if (Number.isFinite(nextBal)) {
          this.balance = nextBal;
        }
        if (msg.balance.currency) {
          this.currency = String(msg.balance.currency);
        }
        this.emitState();
      } else if (msg.msg_type === 'proposal_open_contract' && msg.proposal_open_contract) {
        const subId = msg.subscription?.id ? String(msg.subscription.id) : undefined;
        void this.handleProposalOpenContract(msg.proposal_open_contract, subId);
      }
    });

    client.onClose((closedByCaller) => {
      if (closedByCaller || this.tradeWs !== client || !this.creds) return;
      if (this.tradeReconnectTimer) clearTimeout(this.tradeReconnectTimer);
      this.tradeReconnectTimer = setTimeout(() => {
        if (!this.creds || !this.connected || this.userDisconnectedExplicitly) return;
        void this.ensureTradeSocketConnected().then((ok) => {
          if (!ok && this.creds && this.connected && !this.userDisconnectedExplicitly) {
            if (this.tradeReconnectTimer) clearTimeout(this.tradeReconnectTimer);
            this.tradeReconnectTimer = setTimeout(() => {
              void this.ensureTradeSocketConnected();
            }, 2_000);
          }
        });
      }, 300);
    });
  }

  private startKeepalive(): void {
    if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
    this.keepaliveTimer = setInterval(() => {
      if (!this.creds || this.userDisconnectedExplicitly) return;
      if (!this.tradeWs || !this.tradeWs.isOpen()) {
        if (this.connected) {
          void this.ensureTradeSocketConnected();
        }
        return;
      }
      this.tradeWs.request({ ping: 1 }, 10_000).catch(() => {});
    }, 20_000);
  }

  private startTickKeepalive(): void {
    if (this.tickKeepaliveTimer) clearInterval(this.tickKeepaliveTimer);
    this.tickKeepaliveTimer = setInterval(() => {
      const symbol = this.activeSymbol || this.config.symbol;
      if (!this.tickWs || !this.tickWs.isOpen()) {
        this.ensureTickStream(this.config.symbol, true).catch(() => {});
        return;
      }
      const now = Date.now();
      const streamAge = this.tickStreamOpenedAt > 0 ? now - this.tickStreamOpenedAt : Infinity;
      const lastActiveAt =
        this.lastTickAtBySymbol.get(symbol) ?? this.lastTickReceivedAt;
      const staleThreshold = symbol.startsWith('1HZ') ? 12_000 : 22_000;
      if (streamAge > staleThreshold && (lastActiveAt === 0 || now - lastActiveAt > staleThreshold)) {
        this.ensureTickStream(this.config.symbol, true).catch(() => {});
        return;
      }
      this.tickWs.request({ ping: 1 }, 8_000).catch(() => {
        this.ensureTickStream(this.config.symbol, true).catch(() => {});
      });
    }, 10_000);
  }

  async disconnect(): Promise<TpTSnapshot> {
    this.stopTradingInternal(false);
    this.pendingAutoResumeFromHost = false;
    this.persistedWasTrading = false;
    this.userDisconnectedExplicitly = true;
    this.clearCustomConnectionFromDisk();
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    if (this.tradeReconnectTimer) {
      clearTimeout(this.tradeReconnectTimer);
      this.tradeReconnectTimer = null;
    }
    if (this.tradeWs) {
      await this.tradeWs.close();
      this.tradeWs = null;
    }
    this.creds = null;
    this.connectionSource = 'none';
    this.connected = false;
    this.loginId = null;
    this.accountType = null;
    this.balance = null;
    this.error = null;
    this.saveRuntimeNow();
    this.ensureTickStream(this.config.symbol, true).catch(() => {});
    this.pushToast('Disconnected', 'TpT disconnected from Deriv API', 'destructive');
    return this.getSnapshot();
  }

  updateConfig(patch: Partial<TpTConfig>): TpTSnapshot {
    const prevSymbol = this.config.symbol;
    const prevContract = this.config.contractType;
    const prevMode = this.config.tradingMode;
    const prevMartActive = isTpTMartingaleActive(this.config);
    const prevVirtualEnabled = Boolean(this.config.virtualEnabled);
    const prevStreamKey = getTpTRequiredTickSymbols(this.config).slice().sort().join(',');
    const next = sanitizeTpTConfig({ ...this.config, ...patch });
    this.config = next;
    this.configUpdatedAt = Date.now();
    this.saveConfig();

    if (!this.isTrading || prevContract !== next.contractType || prevMode !== next.tradingMode) {
      this.inRecovery = false;
      this.hybridIndex = 0;
      this.activeContractType =
        next.tradingMode === 'hybrid'
          ? next.hybridTypes[0] ?? next.contractType
          : next.contractType;
    }

    const nextMartActive = isTpTMartingaleActive(next);
    if (!nextMartActive) {
      this.consecutiveLosses = 0;
      this.dualSyncLegLosses = [0, 0];
      this.dualSyncLegStakes = [next.stake, next.stake];
      this.currentStake =
        next.tradingMode === 'dual_sync'
          ? roundTpTCurrency(next.stake * 2)
          : computeTpTMartingaleStake(next, 0, this.activeContractType);
    } else if (!prevMartActive && nextMartActive) {
      this.consecutiveLosses = 0;
      this.dualSyncLegLosses = [0, 0];
      this.dualSyncLegStakes = [next.stake, next.stake];
      this.currentStake =
        next.tradingMode === 'dual_sync'
          ? roundTpTCurrency(next.stake * 2)
          : computeTpTMartingaleStake(next, 0, this.activeContractType);
    } else {
      const leg0 = computeTpTMartingaleStake(next, this.dualSyncLegLosses[0]);
      const leg1 = computeTpTMartingaleStake(next, this.dualSyncLegLosses[1]);
      this.dualSyncLegStakes = [leg0, leg1];
      this.currentStake =
        next.tradingMode === 'dual_sync'
          ? roundTpTCurrency(leg0 + leg1)
          : computeTpTMartingaleStake(next, this.consecutiveLosses, this.activeContractType);
    }

    if (!next.continuousRealOnLoss) {
      this.continuousLossLockedMarket = null;
    }

    if (!next.virtualEnabled) {
      this.inRealPhase = true;
      this.virtualLossesStreak = 0;
    } else if (!prevVirtualEnabled && next.virtualEnabled && !this.isTrading) {
      this.inRealPhase = false;
      this.virtualLossesStreak = 0;
    }

    if (!this.isTrading) {
      this.analysisTriggered = !next.analysisEnabled;
      this.analysisLockedSymbol = null;
      this.analysisStreak = 0;
      this.analysisScanTracker.streaks = {};
    }
    const nextStreamKey = getTpTRequiredTickSymbols(next).slice().sort().join(',');
    if (prevSymbol !== next.symbol || !this.isTrading) {
      this.activeSymbol = next.symbol;
    }
    if (prevSymbol !== next.symbol) {
      this.currentPrice = this.latestQuoteBySymbol.get(next.symbol)?.quote ?? null;
      this.lastDigit =
        this.currentPrice !== null ? extractTpTLastDigit(this.currentPrice, next.symbol) : null;
    }
    if (prevSymbol !== next.symbol || prevStreamKey !== nextStreamKey) {
      this.ensureTickStream(next.symbol, prevStreamKey !== nextStreamKey).catch(() => {});
    }
    this.saveRuntimeNow();
    this.emitState();
    return this.getSnapshot();
  }

  private startAlarmScheduler(): void {
    if (this.alarmTimer) clearInterval(this.alarmTimer);
    this.alarmTimer = setInterval(() => {
      void this.checkScheduledAlarmsNow();
    }, 1_000);
  }

  async checkScheduledAlarmsNow(nowUtcMs?: number): Promise<boolean> {
    if (this.alarmCheckInFlight) return false;
    if (!this.config.isAlarmSchedulerEnabled || this.isTrading) return false;
    if (!this.config.alarms || this.config.alarms.length === 0) return false;

    const { dueAlarm, todayKey, hm } = evaluateTpTDueAlarms({
      alarms: this.config.alarms,
      isAlarmSchedulerEnabled: this.config.isAlarmSchedulerEnabled,
      isTrading: this.isTrading,
      timezoneOffsetMinutes: this.config.timezoneOffsetMinutes,
      nowUtcMs,
    });
    if (!dueAlarm) return false;

    const attemptKey = `${dueAlarm.id}:${todayKey}:${hm}`;
    const lastAttempt = this.alarmLastAttemptAt.get(attemptKey) ?? 0;
    if (Date.now() - lastAttempt < 15_000) return false;
    this.alarmLastAttemptAt.set(attemptKey, Date.now());

    this.alarmCheckInFlight = true;
    try {
      if (!this.connected || !this.tradeWs?.isOpen()) {
        if (this.ensureHostConnected && this.connectionSource !== 'custom') {
          await this.ensureHostConnected().catch(() => false);
        }
        const customCreds =
          this.connectionSource === 'custom' && !this.userDisconnectedExplicitly
            ? this.loadCustomConnectionFromDisk()
            : null;
        if (customCreds) {
          await this.connectWithCredentials(customCreds, 'custom', false);
        } else {
          this.userDisconnectedExplicitly = false;
          await this.syncFromHostAccount(true);
        }
      }

      const prevStop = evaluateTpTStopConditions({
        totalProfitLoss: this.totalProfitLoss,
        takeProfit: this.config.takeProfit,
        stopLoss: this.config.stopLoss,
      });
      if (prevStop !== null) {
        this.resetSubSessionCounters(true);
      }
      if (
        this.config.autoRestartAfterTp &&
        this.cumulativeProfitLoss >= this.config.autoRestartMaxTp
      ) {
        this.cumulativeProfitLoss = 0;
      }

      await this.startTrading();

      this.config = {
        ...this.config,
        alarms: this.config.alarms.map((a) =>
          a.id === dueAlarm.id ? { ...a, triggeredToday: todayKey } : a
        ),
      };
      this.configUpdatedAt = Date.now();
      this.saveConfig();
      this.addLog(
        'info',
        `Scheduled cloud alarm triggered (${dueAlarm.time}${
          dueAlarm.label ? ` · ${dueAlarm.label}` : ''
        }) — TpT started automatically.`
      );
      this.saveRuntimeNow();
      this.emitState();
      return true;
    } catch (err: any) {
      const errMsg = err?.message || 'Scheduled cloud alarm failed to start TpT.';
      this.error = errMsg;
      this.addLog('error', `TpT Cloud Alarm Error: ${errMsg}`);
      this.saveRuntimeNow();
      this.emitState();
      return false;
    } finally {
      this.alarmCheckInFlight = false;
    }
  }

  private getActiveTickCredentials(): TpTCredentials | null {
    return this.creds ?? this.getHostCredentials();
  }

  private switchActiveMarket(nextSymbol: string): void {
    if (!nextSymbol || nextSymbol === this.activeSymbol) return;
    this.activeSymbol = nextSymbol;
    const cached = this.latestQuoteBySymbol.get(nextSymbol);
    if (cached && Number.isFinite(cached.quote)) {
      this.currentPrice = cached.quote;
      this.lastDigit = extractTpTLastDigit(cached.quote, nextSymbol);
    }
  }

  private async ensureTickStream(symbol: string, forceReconnect = false): Promise<void> {
    const endpoints = resolveTpTTickEndpoints(this.getActiveTickCredentials());
    const primaryKey = endpoints[0]
      ? `${endpoints[0].appId}:${endpoints[0].url}`
      : TPT_DATA_APP_ID;
    const requiredSymbols = getTpTRequiredTickSymbols(this.config);
    const streamKey = `${symbol}|${requiredSymbols.slice().sort().join(',')}`;

    if (
      !forceReconnect &&
      this.subscribedTickSymbol === streamKey &&
      this.activeTickEndpointKey === primaryKey &&
      this.tickWs?.isOpen()
    ) {
      return;
    }

    this.subscribedTickSymbol = streamKey;
    this.activeTickEndpointKey = primaryKey;
    if (this.tickReconnectTimer) {
      clearTimeout(this.tickReconnectTimer);
      this.tickReconnectTimer = null;
    }
    if (this.tickWs) {
      await this.tickWs.close();
      this.tickWs = null;
    }
    this.lastTickEpochBySymbol.clear();
    this.lastTickAtBySymbol.clear();
    this.lastTickReceivedAt = 0;
    this.tickStreamOpenedAt = 0;

    const client = new TpTWsClient();
    this.tickWs = client;

    try {
      let connectedEndpoint = false;
      let lastConnectErr: Error | null = null;

      for (const ep of endpoints) {
        if (this.tickWs !== client || this.subscribedTickSymbol !== streamKey) {
          await client.close();
          return;
        }
        try {
          await client.connect(ep.url, 15_000, ep.headers);
          if (this.tickWs !== client || this.subscribedTickSymbol !== streamKey) {
            await client.close();
            return;
          }
          this.tickStreamOpenedAt = Date.now();

          // Attach handlers BEFORE sending ticks_history so initial history/tick isn't missed
          const handleTickMessage = (msg: any) => {
            if (this.tickWs !== client) return;

            if (msg.msg_type === 'history' && msg.history) {
              const reqSym = String(msg.echo_req?.ticks_history || symbol);
              const prices: unknown[] = Array.isArray(msg.history.prices)
                ? msg.history.prices
                : [];
              const times: unknown[] = Array.isArray(msg.history.times)
                ? msg.history.times
                : [];
              const parsedTicks: { seq: number; epoch?: number; symbol: string; quote: number }[] = [];
              for (let i = 0; i < prices.length; i++) {
                const quote = Number(prices[i]);
                if (!Number.isFinite(quote)) continue;
                const epochRaw = Number(times[i]);
                const epoch = Number.isFinite(epochRaw) && epochRaw > 0 ? epochRaw : undefined;
                this.tickSeq++;
                parsedTicks.push({
                  seq: this.tickSeq,
                  epoch,
                  symbol: reqSym,
                  quote,
                });
              }
              if (parsedTicks.length > 0) {
                const latest = parsedTicks[parsedTicks.length - 1];
                this.recentTicks = [...this.recentTicks, ...parsedTicks.slice(-30)].slice(-400);
                const prevSymTicks = this.recentTicksBySymbol.get(reqSym) ?? [];
                this.recentTicksBySymbol.set(
                  reqSym,
                  [...prevSymTicks, ...parsedTicks].slice(-120)
                );
                this.latestQuoteBySymbol.set(reqSym, {
                  quote: latest.quote,
                  epoch: latest.epoch,
                });
                if (this.analysisScanTracker.previousQuotes[reqSym] === undefined) {
                  this.analysisScanTracker.previousQuotes[reqSym] = latest.quote;
                }
                if (parsedTicks.length >= 2) {
                  const prevHist = parsedTicks[parsedTicks.length - 2].quote;
                  this.analysisScanTracker.lastDirections[reqSym] =
                    latest.quote > prevHist
                      ? 'RISE'
                      : latest.quote < prevHist
                      ? 'FALL'
                      : 'FLAT';
                }
                if (latest.epoch !== undefined) {
                  this.lastTickEpochBySymbol.set(reqSym, latest.epoch);
                }
                const nowMs = Date.now();
                this.lastTickReceivedAt = nowMs;
                this.lastTickAtBySymbol.set(reqSym, nowMs);
                if (reqSym === this.activeSymbol) {
                  this.currentPrice = latest.quote;
                  this.lastDigit = extractTpTLastDigit(latest.quote, reqSym);
                  this.emitState();
                } else if (this.config.analysisEnabled && this.config.analysisScanAllMarkets) {
                  this.emitState();
                }
              }
              return;
            }

            if (msg.msg_type === 'tick' && msg.tick?.symbol) {
              const tickSym = String(msg.tick.symbol);
              const prevEpoch = this.lastTickEpochBySymbol.get(tickSym) ?? null;
              if (!shouldAcceptTpTTickEpoch(prevEpoch, msg.tick.epoch)) {
                return;
              }
              const quote = Number(msg.tick.quote);
              if (!Number.isFinite(quote)) return;
              const epochRaw = Number(msg.tick.epoch);
              const epoch = Number.isFinite(epochRaw) && epochRaw > 0 ? epochRaw : undefined;
              if (epoch !== undefined) {
                this.lastTickEpochBySymbol.set(tickSym, epoch);
              }
              const nowMs = Date.now();
              this.lastTickReceivedAt = nowMs;
              this.lastTickAtBySymbol.set(tickSym, nowMs);
              this.tickSeq++;
              const tickSample = { seq: this.tickSeq, epoch, symbol: tickSym, quote };
              this.recentTicks = [...this.recentTicks, tickSample].slice(-400);
              const prevSymTicks = this.recentTicksBySymbol.get(tickSym) ?? [];
              this.recentTicksBySymbol.set(tickSym, [...prevSymTicks, tickSample].slice(-120));
              this.latestQuoteBySymbol.set(tickSym, { quote, epoch });

              // Settle any open 1-tick trades for this tick's symbol immediately
              this.tryFastSettleOpenContracts(tickSym);

              if (this.isTrading && this.config.analysisEnabled && !this.analysisTriggered) {
                if (!this.config.analysisScanAllMarkets && tickSym !== this.activeSymbol) {
                  return;
                }
                const scanRes = evaluateTpTAllMarketsAnalysisTick({
                  config: this.config,
                  activeContractType: this.activeContractType,
                  symbol: tickSym,
                  quote,
                  alreadyTriggered: this.analysisTriggered,
                  lockedSymbol: this.analysisLockedSymbol,
                  activeSymbol: this.activeSymbol,
                  tracker: this.analysisScanTracker,
                });

                if (tickSym === this.activeSymbol) {
                  this.currentPrice = quote;
                  this.lastDigit = scanRes.evalResult.lastDigit;
                  this.analysisPreviousQuote = quote;
                  this.analysisStreak = scanRes.evalResult.nextStreak;
                  this.analysisLastDirection = scanRes.evalResult.lastDirection;
                }

                if (scanRes.justTriggered) {
                  this.analysisTriggered = true;
                  this.analysisLockedSymbol = scanRes.nextLockedSymbol;
                  this.analysisStreak = scanRes.evalResult.nextStreak;
                  this.analysisLastDirection = scanRes.evalResult.lastDirection;
                  this.analysisPreviousQuote = quote;
                  if (scanRes.nextActiveSymbol !== this.activeSymbol) {
                    this.switchActiveMarket(scanRes.nextActiveSymbol);
                  }
                  this.currentPrice = quote;
                  this.lastDigit = scanRes.evalResult.lastDigit;
                  this.addLog(
                    'info',
                    scanRes.nextLockedSymbol
                      ? `All-markets signal found on ${tickSym} (${scanRes.evalResult.waitingLabel}, digit ${scanRes.evalResult.lastDigit}) — locked to ${scanRes.nextLockedSymbol}, buying contracts only on this market until TP.`
                      : `Analysis trigger met (${scanRes.evalResult.waitingLabel} on ${tickSym}, digit ${scanRes.evalResult.lastDigit}) — starting immediate trades until TP.`
                  );
                  this.schedulePersistRuntime();
                  this.emitState();
                  const dispatchGate = resolveTpTTickDispatchGate({
                    isTrading: this.isTrading,
                    pendingDispatch: this.pendingDispatch,
                  });
                  if (dispatchGate === 'dispatch') {
                    void this.dispatchFastTickTrade();
                  } else if (dispatchGate === 'queue_after_buy') {
                    this.pendingTickDispatchAfterBuy = true;
                  }
                  return;
                }

                if (tickSym === this.activeSymbol) {
                  this.emitState();
                } else if (
                  this.config.analysisScanAllMarkets &&
                  nowMs - this.lastScanEmitAt >= 350
                ) {
                  this.lastScanEmitAt = nowMs;
                  this.emitState();
                }
                return;
              }

              if (tickSym !== this.activeSymbol) {
                return;
              }

              this.currentPrice = quote;
              this.lastDigit = extractTpTLastDigit(quote, tickSym);
              this.emitState();

              const dispatchGate = resolveTpTTickDispatchGate({
                isTrading: this.isTrading,
                pendingDispatch: this.pendingDispatch,
              });
              if (dispatchGate === 'dispatch') {
                void this.dispatchFastTickTrade();
              } else if (dispatchGate === 'queue_after_buy') {
                this.pendingTickDispatchAfterBuy = true;
              }
            }
          };

          const unsubMsg = client.onMessage(handleTickMessage);
          let primarySubOk = false;
          let primaryErr: Error | null = null;
          const primarySym = requiredSymbols[0];
          try {
            const histRes = await client.request(
              {
                ticks_history: primarySym,
                adjust_start_time: 1,
                count: 50,
                end: 'latest',
                style: 'ticks',
                subscribe: 1,
              },
              12_000
            );
            if (histRes?.error) {
              primaryErr = new Error(
                histRes.error.message || 'Tick stream subscription error.'
              );
            } else {
              primarySubOk = true;
            }
          } catch (err: any) {
            primaryErr = err instanceof Error ? err : new Error(String(err));
          }

          if (!primarySubOk) {
            unsubMsg();
            await client.close();
            lastConnectErr = primaryErr ?? new Error('Tick stream subscription error.');
            continue;
          }

          if (requiredSymbols.length > 1) {
            const secondaryCount = this.config.analysisScanAllMarkets ? 30 : 15;
            await Promise.allSettled(
              requiredSymbols.slice(1).map((sym) =>
                client
                  .request(
                    {
                      ticks_history: sym,
                      adjust_start_time: 1,
                      count: secondaryCount,
                      end: 'latest',
                      style: 'ticks',
                      subscribe: 1,
                    },
                    12_000
                  )
                  .catch(() => null)
              )
            );
          }

          connectedEndpoint = true;
          this.activeTickEndpointKey = `${ep.appId}:${ep.url}`;
          break;
        } catch (err: any) {
          lastConnectErr = err instanceof Error ? err : new Error(String(err));
          await client.close();
        }
      }

      if (!connectedEndpoint) {
        throw lastConnectErr ?? new Error('Unable to open Deriv live tick stream.');
      }

      client.onClose((closedByCaller) => {
        if (closedByCaller || this.tickWs !== client || this.subscribedTickSymbol !== streamKey) {
          return;
        }
        if (this.tickReconnectTimer) clearTimeout(this.tickReconnectTimer);
        this.tickReconnectTimer = setTimeout(() => {
          if (this.subscribedTickSymbol === streamKey) {
            this.ensureTickStream(this.config.symbol, true).catch(() => {});
          }
        }, 1_500);
      });

      this.startTickKeepalive();
    } catch {
      if (this.subscribedTickSymbol === streamKey) {
        if (this.tickReconnectTimer) clearTimeout(this.tickReconnectTimer);
        this.tickReconnectTimer = setTimeout(() => {
          this.ensureTickStream(this.config.symbol, true).catch(() => {});
        }, 2_500);
      }
    }
  }

  async startTrading(overrideConfig?: Partial<TpTConfig>): Promise<TpTSnapshot> {
    if (overrideConfig) {
      this.config = sanitizeTpTConfig({ ...this.config, ...overrideConfig });
      this.configUpdatedAt = Date.now();
      this.saveConfig();
    }
    const hostCreds = this.getHostCredentials();
    if (!this.config.virtualEnabled || Boolean(hostCreds?.token)) {
      if (
        hostCreds?.token &&
        this.connectionSource !== 'custom' &&
        (!this.connected ||
          !this.tradeWs?.isOpen() ||
          this.creds?.token !== hostCreds.token ||
          this.creds?.authMode !== hostCreds.authMode ||
          this.creds?.accountId !== hostCreds.accountId ||
          this.creds?.appId !== hostCreds.appId)
      ) {
        this.userDisconnectedExplicitly = false;
        await this.connectWithCredentials(hostCreds, 'synced', false);
      }
    }
    if (!this.connected || !this.tradeWs?.isOpen()) {
      throw new Error('Please connect your Deriv account before starting TpT trading.');
    }

    if (this.config.virtualEnabled) {
      const hasVToken = Boolean(this.getVirtualCredentials?.()?.token);
      if (hasVToken) {
        await this.ensureVirtualSocketConnected();
      } else if (usesTpTAccumulator(this.config)) {
        throw new Error(
          'Connect your Virtual API token in Settings to run Accumulator in Virtual mode.'
        );
      }
    }

    const startAnalysisCategory = resolveTpTActiveAnalysisCategory(this.config);
    const startOuPlan =
      startAnalysisCategory === 'digits' && this.config.analysisOverUnderEnabled
        ? resolveTpTOverUnderAnalysisPlan(this.config)
        : null;

    if (
      this.config.analysisEnabled &&
      startAnalysisCategory === 'digits' &&
      !startOuPlan &&
      this.config.analysisWaitDigits.length === 0
    ) {
      throw new Error('Select at least one digit to wait for in the Analysis section.');
    }

    if (
      this.config.autoRestartAfterTp &&
      this.cumulativeProfitLoss >= this.config.autoRestartMaxTp
    ) {
      this.cumulativeProfitLoss = 0;
    }
    const startStopCheck = evaluateTpTStopConditions({
      totalProfitLoss: this.totalProfitLoss,
      takeProfit: this.config.takeProfit,
      stopLoss: this.config.stopLoss,
    });
    if (startStopCheck !== null) {
      this.resetSubSessionCounters(false);
    }

    this.isTrading = true;
    this.persistedWasTrading = false;
    this.pendingAutoResumeFromHost = false;
    this.pendingDispatch = false;
    this.pendingDispatchStartedAt = 0;
    this.pendingTickDispatchAfterBuy = false;
    this.dispatchedCount = 0;
    this.lastDispatchAttemptAt = 0;
    this.lastSettlementAt = 0;
    this.consecutiveLosses = 0;
    this.inRecovery = false;
    this.continuousLossLockedMarket = null;
    this.hybridIndex = 0;
    this.dualSyncLegLosses = [0, 0];
    this.dualSyncLegStakes = [this.config.stake, this.config.stake];
    this.virtualLossesStreak = 0;
    this.inRealPhase = !this.config.virtualEnabled;
    this.activeContractType =
      this.config.tradingMode === 'hybrid'
        ? this.config.hybridTypes[0] ?? this.config.contractType
        : this.config.contractType;
    this.currentStake =
      this.config.tradingMode === 'dual_sync'
        ? roundTpTCurrency(this.config.stake * 2)
        : computeTpTMartingaleStake(this.config, 0, this.activeContractType);
    const useAccuPool = usesTpTAccumulator(this.config);
    this.activeSymbol =
      (this.config.marketSwitchMode !== 'off' || useAccuPool) &&
      this.config.marketSwitchPool.length >= 2
        ? this.config.marketSwitchPool.includes(this.config.symbol)
          ? this.config.symbol
          : this.config.marketSwitchPool[0]
        : this.config.symbol;
    const cachedActive = this.latestQuoteBySymbol.get(this.activeSymbol);
    if (cachedActive) {
      this.currentPrice = cachedActive.quote;
      this.lastDigit = extractTpTLastDigit(cachedActive.quote, this.activeSymbol);
    }
    this.analysisTriggered = !this.config.analysisEnabled;
    this.analysisLockedSymbol = null;
    this.analysisStreak = 0;
    this.analysisPreviousQuote = this.currentPrice;
    this.analysisLastDirection = null;
    this.analysisScanTracker = {
      streaks: {},
      previousQuotes: {},
      lastDirections: {},
    };
    for (const [sym, q] of this.latestQuoteBySymbol.entries()) {
      this.analysisScanTracker.previousQuotes[sym] = q.quote;
    }
    this.stoppedReason = null;
    this.reconnectNoticeLogged = false;
    this.error = null;

    await this.ensureTickStream(this.config.symbol);
    this.startWatchdog();
    const modeLabel =
      this.config.tradingMode === 'dual_sync'
        ? `Dual Sync (${this.config.dualSyncPair})`
        : this.config.tradingMode === 'hybrid'
        ? `Hybrid (${this.config.hybridTypes.join(' → ')})`
        : this.config.contractType;
    const analysisCategory = resolveTpTActiveAnalysisCategory(
      this.config,
      this.activeContractType
    );
    const activeOuPlan =
      analysisCategory === 'digits' && this.config.analysisOverUnderEnabled
        ? resolveTpTOverUnderAnalysisPlan(this.config, this.activeContractType)
        : null;
    const scanNote = this.config.analysisScanAllMarkets ? ' [All Markets]' : '';
    const analysisNote = this.config.analysisEnabled
      ? analysisCategory === 'digits'
        ? activeOuPlan
          ? ` · Analysis${scanNote} ${activeOuPlan.contractType === 'DIGITOVER' ? 'Over' : 'Under'} ${activeOuPlan.barrier} ${activeOuPlan.consecutiveCount}x [${activeOuPlan.waitDigits.join(',')}]`
          : ` · Analysis${scanNote} Wait Digits [${this.config.analysisWaitDigits.join(',')}]`
        : analysisCategory === 'even_odd'
        ? ` · Analysis${scanNote} ${this.config.analysisEvenOddCount}x ${this.config.analysisEvenOddTarget}`
        : ` · Analysis${scanNote} ${this.config.analysisRiseFallCount}x ${this.config.analysisRiseFallTarget}`
      : '';
    const virtualNote = this.config.virtualEnabled
      ? ` · Virtual ${this.config.virtualLossTarget}L (${
          this.getVirtualCredentials?.()?.token ? 'Virtual Token' : 'Live-Tick Sim'
        })`
      : '';
    const accuNote = useAccuPool
      ? ` · ACCU ${(this.config.accumulatorGrowthRate * 100).toFixed(0)}% TP $${this.config.accumulatorTakeProfit.toFixed(2)} (Multi-Market)`
      : '';
    this.addLog(
      'info',
      `TpT started: ${modeLabel} on ${this.activeSymbol} · Stake $${this.currentStake.toFixed(
        2
      )}${
        isTpTMartingaleActive(this.config)
          ? ` · Martingale x${this.config.martingaleValue}`
          : ''
      }${this.config.continuousRealOnLoss ? ' · Continuous Loss Recovery ON' : ''}${
        this.config.autoRestartAfterTp
          ? ` · Auto-Reset TP ($${this.config.autoRestartMaxTp.toFixed(2)})`
          : ''
      }${this.config.recoveryEnabled && this.config.tradingMode !== 'dual_sync' ? ` · Recovery ${this.config.recoveryContractType}` : ''}${
        this.config.marketSwitchMode !== 'off' ? ` · Market Switch (${this.config.marketSwitchMode})` : ''
      }${accuNote}${virtualNote}${analysisNote} · App ID ${this.creds?.appId ?? TPT_DATA_APP_ID}`
    );
    this.saveRuntimeNow();
    this.emitState();
    const lastActiveTickAt = this.lastTickAtBySymbol.get(this.activeSymbol) ?? 0;
    if (
      this.analysisTriggered &&
      this.currentPrice !== null &&
      lastActiveTickAt > 0 &&
      Date.now() - lastActiveTickAt <= 5_000
    ) {
      void this.dispatchFastTickTrade();
    }
    return this.getSnapshot();
  }

  stopTrading(): TpTSnapshot {
    return this.stopTradingInternal(true, 'Stopped by user');
  }

  private stopTradingInternal(notify: boolean, reason?: string): TpTSnapshot {
    this.isTrading = false;
    this.persistedWasTrading = false;
    this.pendingAutoResumeFromHost = false;
    this.pendingDispatch = false;
    this.pendingDispatchStartedAt = 0;
    this.pendingTickDispatchAfterBuy = false;
    if (reason) {
      this.stoppedReason = reason;
    }
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (notify) {
      this.addLog('info', reason || 'TpT every-tick trading stopped.');
      this.saveRuntimeNow();
      this.emitState();
    } else {
      this.saveRuntimeNow();
      this.emitState();
    }
    return this.getSnapshot();
  }

  private resetSubSessionCounters(keepOpenTrades: boolean): void {
    this.totalProfitLoss = 0;
    this.totalStake = 0;
    this.totalPayout = 0;
    this.wins = 0;
    this.losses = 0;
    this.virtualLossesStreak = 0;
    this.inRealPhase = !this.config.virtualEnabled;
    this.lastTradeResult = null;
    this.consecutiveLosses = 0;
    this.inRecovery = false;
    this.continuousLossLockedMarket = null;
    this.hybridIndex = 0;
    this.dualSyncLegLosses = [0, 0];
    this.dualSyncLegStakes = [this.config.stake, this.config.stake];
    this.activeContractType =
      this.config.tradingMode === 'hybrid'
        ? this.config.hybridTypes[0] ?? this.config.contractType
        : this.config.contractType;
    this.currentStake =
      this.config.tradingMode === 'dual_sync'
        ? roundTpTCurrency(this.config.stake * 2)
        : computeTpTMartingaleStake(this.config, 0, this.activeContractType);
    const useAccuPool = usesTpTAccumulator(this.config);
    this.activeSymbol =
      (this.config.marketSwitchMode !== 'off' || useAccuPool) &&
      this.config.marketSwitchPool.length >= 2
        ? this.config.marketSwitchPool.includes(this.config.symbol)
          ? this.config.symbol
          : this.config.marketSwitchPool[0]
        : this.config.symbol;
    const cachedActive = this.latestQuoteBySymbol.get(this.activeSymbol);
    if (cachedActive) {
      this.currentPrice = cachedActive.quote;
      this.lastDigit = extractTpTLastDigit(cachedActive.quote, this.activeSymbol);
    }
    this.analysisTriggered = !this.config.analysisEnabled;
    this.analysisLockedSymbol = null;
    this.analysisStreak = 0;
    this.analysisPreviousQuote = this.currentPrice;
    this.analysisLastDirection = null;
    this.analysisScanTracker = {
      streaks: {},
      previousQuotes: {},
      lastDirections: {},
    };
    for (const [sym, q] of this.latestQuoteBySymbol.entries()) {
      this.analysisScanTracker.previousQuotes[sym] = q.quote;
    }
    this.stoppedReason = null;
    this.pendingTickDispatchAfterBuy = false;
    this.tradeHistory = keepOpenTrades
      ? this.tradeHistory.filter((r) => r.status === 'open')
      : [];
  }

  resetSession(): TpTSnapshot {
    this.cumulativeProfitLoss = 0;
    this.virtualTrades = 0;
    this.virtualWins = 0;
    this.resetSubSessionCounters(false);
    this.activeSymbol = this.config.symbol;
    this.analysisPreviousQuote = null;
    this.logs = [];
    this.tradeSeq = 0;
    this.openContracts.clear();
    this.fastSettledAwaitingPoc.clear();
    this.settlingContracts.clear();
    this.error = null;
    this.saveRuntimeNow();
    this.emitState();
    return this.getSnapshot();
  }

  hasOpenContract(contractId: string): boolean {
    return this.openContracts.has(contractId);
  }

  async sellContract(contractId: string): Promise<{ contractId: string; soldFor: number }> {
    const meta = this.openContracts.get(contractId);
    const targetWs = meta?.isVirtual ? this.virtualTradeWs : this.tradeWs;
    if (!targetWs?.isOpen()) {
      throw new Error('TpT Deriv connection is not open.');
    }
    const res = await targetWs.request(
      { sell: Number(contractId) || contractId, price: 0 },
      12_000
    );
    if (res?.error) {
      throw new Error(res.error.message || `Could not sell contract ${contractId}.`);
    }
    const soldFor = Number(res?.sell?.sold_for ?? 0);
    this.addLog('info', `TpT early close executed for ${contractId} ($${soldFor.toFixed(2)}).`);
    this.emitState();
    return { contractId, soldFor };
  }

  private resubscribeOpenContracts(): void {
    const allCids = [
      ...Array.from(this.openContracts.keys()),
      ...Array.from(this.fastSettledAwaitingPoc.keys()),
    ];
    for (const cid of allCids) {
      if (this.settlingContracts.has(cid) || cid.startsWith('VIRT-')) continue;
      const meta =
        this.openContracts.get(cid) ?? this.fastSettledAwaitingPoc.get(cid);
      const targetWs = meta?.isVirtual ? this.virtualTradeWs : this.tradeWs;
      if (!targetWs?.isOpen()) continue;
      targetWs
        .request({
          proposal_open_contract: 1,
          contract_id: Number(cid) || cid,
          subscribe: 1,
        })
        .then((res) => {
          const subId =
            res?.subscription?.id ?? res?.proposal_open_contract?.subscription?.id;
          const activeMeta =
            this.openContracts.get(cid) ?? this.fastSettledAwaitingPoc.get(cid);
          if (activeMeta && subId) {
            activeMeta.pocSubId = String(subId);
          }
          if (res?.proposal_open_contract) {
            void this.handleProposalOpenContract(
              res.proposal_open_contract,
              subId ? String(subId) : undefined
            );
          }
        })
        .catch(() => {});
    }
  }

  private startWatchdog(): void {
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.watchdogTimer = setInterval(() => {
      const now = Date.now();
      for (const [cid, meta] of Array.from(this.fastSettledAwaitingPoc.entries())) {
        if (cid.startsWith('VIRT-')) {
          this.fastSettledAwaitingPoc.delete(cid);
          continue;
        }
        const targetWs = meta.isVirtual ? this.virtualTradeWs : this.tradeWs;
        if (now - meta.fastSettledAt > 35_000) {
          if (meta.pocSubId && targetWs?.isOpen()) {
            targetWs.sendFireAndForget({ forget: meta.pocSubId });
          }
          this.fastSettledAwaitingPoc.delete(cid);
        } else if (now - meta.fastSettledAt > 4_000 && targetWs?.isOpen()) {
          targetWs
            .request({
              proposal_open_contract: 1,
              contract_id: Number(cid) || cid,
            })
            .then((res) => {
              if (res?.proposal_open_contract) {
                void this.handleProposalOpenContract(res.proposal_open_contract);
              }
            })
            .catch(() => {});
        }
      }

      for (const [cid, meta] of Array.from(this.openContracts.entries())) {
        if (this.settlingContracts.has(cid) || cid.startsWith('VIRT-')) continue;
        const targetWs = meta.isVirtual ? this.virtualTradeWs : this.tradeWs;
        const isAccu = isTpTAccumulatorContract(meta.contractType);
        if (now - meta.openedAt > 1_600) {
          if (!targetWs?.isOpen()) {
            if (meta.isVirtual) {
              void this.ensureVirtualSocketConnected();
            } else {
              void this.ensureTradeSocketConnected();
            }
          } else {
            targetWs
              .request({
                proposal_open_contract: 1,
                contract_id: Number(cid) || cid,
              })
              .then((res) => {
                if (res?.proposal_open_contract) {
                  void this.handleProposalOpenContract(res.proposal_open_contract);
                } else if (now - meta.openedAt > 30_000 && res?.error) {
                  this.openContracts.delete(cid);
                  this.tradeHistory = this.tradeHistory.map((row) =>
                    row.id === meta.tradeId
                      ? { ...row, status: 'lost', pnl: 0, isValidToSell: false }
                      : row
                  );
                  this.addLog(
                    'warn',
                    `Contract ${cid} closed by watchdog (${res.error.message || 'stale'}).`
                  );
                  this.schedulePersistRuntime();
                  this.emitState();
                }
              })
              .catch(() => {});
          }
        }
        if (!isAccu && now - meta.openedAt > 45_000) {
          if (meta.pocSubId && targetWs?.isOpen()) {
            targetWs.sendFireAndForget({ forget: meta.pocSubId });
          }
          this.openContracts.delete(cid);
          this.tradeHistory = this.tradeHistory.map((row) =>
            row.id === meta.tradeId
              ? { ...row, status: 'lost', pnl: 0, isValidToSell: false }
              : row
          );
          this.addLog('warn', `Contract ${cid} timed out awaiting settlement; continuing TpT.`);
          this.schedulePersistRuntime();
          this.emitState();
        }
      }

      const activeSym = this.activeSymbol || this.config.symbol;
      const healthAction = evaluateTpTWatchdogHealth({
        isTrading: this.isTrading,
        now,
        activeSymbol: activeSym,
        tradeSocketOpen: Boolean(this.tradeWs?.isOpen()),
        tickSocketOpen: Boolean(this.tickWs?.isOpen()),
        tickStreamOpenedAt: this.tickStreamOpenedAt,
        activeSymbolLastTickAt: this.lastTickAtBySymbol.get(activeSym) ?? 0,
        globalLastTickAt: this.lastTickReceivedAt,
        pendingDispatch: this.pendingDispatch,
        pendingDispatchStartedAt: this.pendingDispatchStartedAt,
        openContractsCount: this.openContracts.size,
        analysisTriggered: !this.config.analysisEnabled || this.analysisTriggered,
        lastDispatchAttemptAt: this.lastDispatchAttemptAt,
        lastSettlementAt: this.lastSettlementAt,
      });

      if (healthAction === 'recover_hung_dispatch') {
        this.pendingDispatch = false;
        this.pendingDispatchStartedAt = 0;
        this.pendingTickDispatchAfterBuy = false;
        this.addLog('warn', 'TpT cloud watchdog recovered stalled trade dispatch; reconnecting...');
        this.emitState();
        void this.ensureTradeSocketConnected(true);
      } else if (healthAction === 'reconnect_trade') {
        void this.ensureTradeSocketConnected();
      } else if (healthAction === 'reconnect_ticks') {
        this.ensureTickStream(this.config.symbol, true).catch(() => {});
      } else if (healthAction === 'nudge_dispatch') {
        void this.dispatchFastTickTrade();
      }
    }, 1_200);
  }

  private async executeBuyLeg(leg: {
    tradeContractType: TpTContractType;
    prediction?: number;
    stake: number;
    symbol: string;
    openedTickSeq: number;
    triggerSpot?: number;
    martingaleStep: number;
    dualLegIndex?: 0 | 1;
    isRecovery?: boolean;
    useVirtual?: boolean;
  }): Promise<boolean> {
    const {
      tradeContractType,
      prediction,
      stake,
      symbol,
      openedTickSeq,
      triggerSpot,
      martingaleStep,
      dualLegIndex,
      isRecovery,
      useVirtual = false,
    } = leg;
    const isAccu = isTpTAccumulatorContract(tradeContractType);

    if (
      isAccu &&
      Array.from(this.openContracts.values()).some(
        (c) =>
          c.contractType === 'ACCU' &&
          Boolean(c.isVirtual) === Boolean(useVirtual) &&
          c.symbol === symbol
      )
    ) {
      return false;
    }

    const effectiveStake = isAccu
      ? roundTpTCurrency(Math.max(1, stake))
      : roundTpTCurrency(Math.max(0.35, stake));

    const targetCreds = useVirtual ? this.virtualCreds : this.creds;
    const targetWs = useVirtual ? this.virtualTradeWs : this.tradeWs;

    // Live-tick simulation fallback when Virtual Mode runs without a connected Virtual API token
    if (useVirtual && !this.getVirtualCredentials?.()?.token) {
      if (isAccu) {
        throw new Error(
          'Connect your Virtual API token in Settings to run Accumulator in Virtual mode.'
        );
      }
      const contractId = `VIRT-${crypto.randomUUID()}`;
      const tradeId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const seq = ++this.tradeSeq;
      const potentialPayout = roundTpTCurrency(effectiveStake * 1.95);
      const record: TpTTradeRecord = {
        id: tradeId,
        seq,
        contractId,
        isVirtual: true,
        time: new Date().toLocaleTimeString(),
        timestamp: nowIso,
        startedAt: nowIso,
        symbol,
        contractType: tradeContractType,
        prediction: isTpTDigitBarrierContract(tradeContractType) ? prediction : undefined,
        stake: effectiveStake,
        payout: potentialPayout,
        status: 'open',
        pnl: 0,
        currentSpot: triggerSpot,
        martingaleStep,
        dualLegIndex,
        isRecovery,
      };
      this.openContracts.set(contractId, {
        tradeId,
        contractId,
        seq,
        symbol,
        contractType: tradeContractType,
        prediction: record.prediction,
        stake: effectiveStake,
        potentialPayout,
        openedAt: Date.now(),
        openedTickSeq,
        triggerSpot,
        dualLegIndex,
        isRecovery,
        isVirtual: true,
      });
      this.tradeHistory = [record, ...this.tradeHistory].slice(0, 100);
      this.error = null;
      this.addLog(
        'info',
        `Virtual Sim ${tradeContractType}${record.prediction !== undefined ? ` ${record.prediction}` : ''} on ${symbol} (#${seq}) · Stake $${effectiveStake.toFixed(2)}`
      );
      this.emitState();
      return true;
    }

    if (!targetCreds || !targetWs?.isOpen()) {
      throw new Error('WebSocket is not open.');
    }

    const currency = (useVirtual ? this.virtualCurrency : this.currency) || 'USD';
    const isPat = targetCreds.authMode === 'pat';

    const params: Record<string, unknown> = isAccu
      ? {
          amount: effectiveStake,
          basis: 'stake',
          contract_type: 'ACCU',
          currency,
          growth_rate: this.config.accumulatorGrowthRate,
          [isPat ? 'underlying_symbol' : 'symbol']: symbol,
          limit_order: {
            take_profit: this.config.accumulatorTakeProfit,
          },
        }
      : {
          amount: effectiveStake,
          basis: 'stake',
          contract_type: tradeContractType,
          currency,
          duration: 1,
          duration_unit: 't',
          [isPat ? 'underlying_symbol' : 'symbol']: symbol,
        };

    if (!isAccu && isTpTDigitBarrierContract(tradeContractType) && prediction !== undefined) {
      params.barrier = String(prediction);
    }

    let buyRes: any = null;
    let proposalSpot: number | undefined;
    let proposalPayout: number | undefined;
    const directUnsupported = useVirtual
      ? this.virtualUnsupportedDirectBuy
      : this.unsupportedDirectBuy;

    if (!isPat && !isAccu && !directUnsupported) {
      try {
        buyRes = await targetWs.request(
          {
            buy: 1,
            price: Math.max(effectiveStake * 2, effectiveStake + 10),
            parameters: params,
          },
          5_000
        );
        if (buyRes?.error) {
          const code = String(buyRes.error.code || '');
          if (code === 'ContractCreationFailure' || code === 'InputValidationFailed') {
            if (useVirtual) {
              this.virtualUnsupportedDirectBuy = true;
            } else {
              this.unsupportedDirectBuy = true;
            }
            buyRes = null;
          }
        }
      } catch {
        buyRes = null;
      }
    }

    if (!buyRes) {
      if (!targetWs?.isOpen()) {
        throw new Error('WebSocket is not open.');
      }
      const propRes = await targetWs.request({ proposal: 1, ...params }, 6_000);
      if (propRes.error) {
        throw new Error(propRes.error.message || 'Proposal failed.');
      }
      const propId = propRes.proposal?.id;
      if (!propId) {
        throw new Error('Proposal ID missing from Deriv response.');
      }
      const pSpot = Number(propRes.proposal?.spot);
      if (Number.isFinite(pSpot)) {
        proposalSpot = pSpot;
      }
      const pPayout = Number(propRes.proposal?.payout);
      if (Number.isFinite(pPayout) && pPayout > 0) {
        proposalPayout = pPayout;
      }
      if (!this.isTrading) return false;
      buyRes = await targetWs.request(
        {
          buy: propId,
          price: Math.max(
            effectiveStake * 2,
            Number(propRes.proposal?.ask_price ?? effectiveStake) + 10
          ),
        },
        6_000
      );
    }

    if (buyRes?.error) {
      throw new Error(buyRes.error.message || 'Buy contract failed.');
    }
    const buy = buyRes?.buy;
    if (!buy?.contract_id) {
      throw new Error('Contract ID missing from Deriv buy response.');
    }

    const contractId = String(buy.contract_id);
    const buyPrice = roundTpTCurrency(Number(buy.buy_price ?? effectiveStake));
    const potentialPayout = roundTpTCurrency(
      Number(buy.payout ?? proposalPayout ?? 0)
    );
    const buyStartTimeRaw = Number(buy.start_time);
    const buyStartTime =
      Number.isFinite(buyStartTimeRaw) && buyStartTimeRaw > 0
        ? buyStartTimeRaw
        : undefined;

    if (typeof buy.balance_after === 'number') {
      if (useVirtual) {
        this.virtualBalance = Number(buy.balance_after);
      } else {
        this.balance = Number(buy.balance_after);
      }
    }

    const buySpotRaw = Number(buy.spot);
    const buySpot = Number.isFinite(buySpotRaw) ? buySpotRaw : proposalSpot;
    const buyEntrySpot = extractTpTPocEntrySpot(buy);

    const tradeId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const seq = ++this.tradeSeq;
    const initialEntryDigit =
      buyEntrySpot !== undefined
        ? extractTpTLastDigit(buyEntrySpot, symbol)
        : undefined;

    const record: TpTTradeRecord = {
      id: tradeId,
      seq,
      contractId,
      isVirtual: useVirtual || undefined,
      time: new Date().toLocaleTimeString(),
      timestamp: nowIso,
      startedAt: nowIso,
      symbol,
      contractType: tradeContractType,
      prediction: isTpTDigitBarrierContract(tradeContractType) ? prediction : undefined,
      stake: buyPrice,
      payout: potentialPayout,
      status: 'open',
      pnl: 0,
      entrySpot: buyEntrySpot,
      currentSpot: triggerSpot,
      martingaleStep,
      entryDigit: initialEntryDigit,
      dualLegIndex,
      isRecovery,
    };

    this.openContracts.set(contractId, {
      tradeId,
      contractId,
      seq,
      symbol,
      contractType: tradeContractType,
      prediction: record.prediction,
      stake: buyPrice,
      potentialPayout,
      openedAt: Date.now(),
      openedTickSeq,
      buyStartTime,
      triggerSpot,
      buySpot,
      entrySpot: buyEntrySpot,
      dualLegIndex,
      isRecovery,
      isVirtual: useVirtual || undefined,
    });
    this.tradeHistory = [record, ...this.tradeHistory].slice(0, 100);
    this.error = null;
    this.addLog(
      'info',
      `${useVirtual ? 'Virtual ' : ''}Bought ${
        isAccu
          ? `ACCU ${(this.config.accumulatorGrowthRate * 100).toFixed(0)}% (TP $${this.config.accumulatorTakeProfit.toFixed(2)})`
          : `${tradeContractType}${record.prediction !== undefined ? ` ${record.prediction}` : ''}`
      } on ${symbol} (#${seq})${
        dualLegIndex !== undefined ? ` [Leg ${dualLegIndex + 1}]` : ''
      }${isRecovery ? ' [Recovery]' : ''} · Stake $${buyPrice.toFixed(2)}${
        martingaleStep > 0 && !useVirtual ? ` (M${martingaleStep})` : ''
      } · ID ${contractId}`
    );

    if (!isAccu) {
      this.tryFastSettleSingleOpenContract(contractId);
    }
    this.emitState();

    targetWs
      .request({
        proposal_open_contract: 1,
        contract_id: Number(contractId) || contractId,
        subscribe: 1,
      })
      .then((subRes) => {
        const subId =
          subRes?.subscription?.id ?? subRes?.proposal_open_contract?.subscription?.id;
        const meta =
          this.openContracts.get(contractId) ??
          this.fastSettledAwaitingPoc.get(contractId);
        if (meta && subId) {
          meta.pocSubId = String(subId);
        }
        if (subRes?.proposal_open_contract) {
          void this.handleProposalOpenContract(
            subRes.proposal_open_contract,
            subId ? String(subId) : undefined
          );
        } else if (
          subId &&
          !this.openContracts.has(contractId) &&
          !this.fastSettledAwaitingPoc.has(contractId)
        ) {
          targetWs?.sendFireAndForget({ forget: String(subId) });
        }
      })
      .catch(() => {});

    return true;
  }

  private async dispatchFastTickTrade(): Promise<void> {
    const gate = resolveTpTTickDispatchGate({
      isTrading: this.isTrading,
      pendingDispatch: this.pendingDispatch,
    });
    if (gate !== 'dispatch') {
      if (gate === 'queue_after_buy') {
        this.pendingTickDispatchAfterBuy = true;
      }
      return;
    }

    const useVirtual = Boolean(this.config.virtualEnabled && !this.inRealPhase);
    const hasVirtualCreds = Boolean(this.getVirtualCredentials?.()?.token);

    if (!useVirtual || hasVirtualCreds) {
      if (useVirtual) {
        if (!this.virtualTradeWs || !this.virtualTradeWs.isOpen()) {
          const ok = await this.ensureVirtualSocketConnected();
          if (!ok) {
            this.addLog('warn', 'Virtual Deriv socket reconnecting — retrying on next tick.');
            this.emitState();
            return;
          }
        }
      } else {
        if (!this.creds || this.userDisconnectedExplicitly) {
          const msg = 'Deriv account credentials are missing. Trading stopped.';
          this.addLog('error', msg);
          this.stopTradingInternal(false, msg);
          this.error = msg;
          return;
        }
        if (!this.tradeWs || !this.tradeWs.isOpen()) {
          if (!this.reconnectNoticeLogged) {
            this.reconnectNoticeLogged = true;
            this.addLog(
              'warn',
              'Deriv trading socket reconnecting — TpT will resume automatically.'
            );
            this.emitState();
          }
          void this.ensureTradeSocketConnected();
          return;
        }
      }
    }

    this.pendingDispatch = true;
    this.pendingDispatchStartedAt = Date.now();
    this.lastDispatchAttemptAt = this.pendingDispatchStartedAt;
    const baseSymbol =
      this.analysisLockedSymbol ||
      this.continuousLossLockedMarket ||
      this.activeSymbol ||
      this.config.symbol;
    const openedTickSeq = this.tickSeq;
    const triggerSpot = this.currentPrice !== null ? this.currentPrice : undefined;
    const martActive = isTpTMartingaleActive(this.config);

    try {
      if (this.config.tradingMode === 'dual_sync') {
        const legs = getTpTDualSyncLegContracts(this.config);
        const leg0Stake = useVirtual
          ? 0.35
          : computeTpTMartingaleStake(this.config, this.dualSyncLegLosses[0]);
        const leg1Stake = useVirtual
          ? 0.35
          : computeTpTMartingaleStake(this.config, this.dualSyncLegLosses[1]);
        if (!useVirtual) {
          this.dualSyncLegStakes = [leg0Stake, leg1Stake];
          this.currentStake = roundTpTCurrency(leg0Stake + leg1Stake);
        }

        const [res0, res1] = await Promise.allSettled([
          this.executeBuyLeg({
            tradeContractType: legs[0].contractType,
            prediction: legs[0].prediction,
            stake: leg0Stake,
            symbol: baseSymbol,
            openedTickSeq,
            triggerSpot,
            martingaleStep: !useVirtual && martActive ? this.dualSyncLegLosses[0] : 0,
            dualLegIndex: 0,
            isRecovery: false,
            useVirtual,
          }),
          this.executeBuyLeg({
            tradeContractType: legs[1].contractType,
            prediction: legs[1].prediction,
            stake: leg1Stake,
            symbol: baseSymbol,
            openedTickSeq,
            triggerSpot,
            martingaleStep: !useVirtual && martActive ? this.dualSyncLegLosses[1] : 0,
            dualLegIndex: 1,
            isRecovery: false,
            useVirtual,
          }),
        ]);

        const ok0 = res0.status === 'fulfilled' && res0.value;
        const ok1 = res1.status === 'fulfilled' && res1.value;
        if (ok0 || ok1) {
          this.dispatchedCount++;
          if (
            this.config.marketSwitchMode === 'on_trade' &&
            !this.analysisLockedSymbol &&
            !this.continuousLossLockedMarket
          ) {
            const nextSym = resolveTpTNextMarket({
              currentSymbol: baseSymbol,
              defaultSymbol: this.config.symbol,
              mode: this.config.marketSwitchMode,
              pool: this.config.marketSwitchPool,
              event: 'on_dispatch',
              lockedSymbol: this.analysisLockedSymbol,
              continuousLossLockedSymbol: this.continuousLossLockedMarket,
            });
            this.switchActiveMarket(nextSym);
          }
        }
        if (res0.status === 'rejected' && res1.status === 'rejected') {
          throw res0.reason;
        }
      } else {
        const useZigzagNow =
          this.config.tradingMode === 'single' &&
          this.config.useZigzag &&
          !isTpTAccumulatorContract(this.activeContractType) &&
          !(this.config.recoveryEnabled && this.inRecovery);
        const { tradeContractType, nextActiveContractType } =
          resolveNextTpTContractForTick({
            activeContractType: this.activeContractType,
            useZigzag: useZigzagNow,
            dispatchedCount: this.dispatchedCount,
          });
        const isAccu = isTpTAccumulatorContract(tradeContractType);
        const stake = useVirtual
          ? isAccu
            ? 1.0
            : 0.35
          : computeTpTMartingaleStake(this.config, this.consecutiveLosses, tradeContractType);
        if (!useVirtual) {
          this.currentStake = stake;
        }

        let targetSymbol = baseSymbol;
        const openAccuSymbols = isAccu
          ? Array.from(this.openContracts.values())
              .filter(
                (c) =>
                  c.contractType === 'ACCU' &&
                  Boolean(c.isVirtual) === Boolean(useVirtual)
              )
              .map((c) => c.symbol)
          : [];

        if (isAccu) {
          const picked = resolveTpTNextAccumulatorMarket({
            currentSymbol: this.activeSymbol || baseSymbol,
            pool: this.config.marketSwitchPool,
            openAccuSymbols,
          });
          if (!picked) {
            // All pool markets currently have an open ACCU; wait quietly for one to settle
            return;
          }
          targetSymbol = picked;
        }

        const prediction = resolveTpTPredictionDigit(
          tradeContractType,
          this.config,
          this.inRecovery
        );
        const bought = await this.executeBuyLeg({
          tradeContractType,
          prediction,
          stake,
          symbol: targetSymbol,
          openedTickSeq,
          triggerSpot:
            this.latestQuoteBySymbol.get(targetSymbol)?.quote ?? triggerSpot,
          martingaleStep: !useVirtual && martActive ? this.consecutiveLosses : 0,
          isRecovery: !useVirtual && this.inRecovery,
          useVirtual,
        });
        if (bought) {
          this.dispatchedCount++;
          if (useZigzagNow) {
            this.activeContractType = nextActiveContractType;
          }
          if (isAccu) {
            // Mandatory multi-market rotation for Accumulator so every new ACCU uses a different market
            const nextFree = resolveTpTNextAccumulatorMarket({
              currentSymbol: targetSymbol,
              pool: this.config.marketSwitchPool,
              openAccuSymbols: [...openAccuSymbols, targetSymbol],
            });
            if (nextFree && nextFree !== this.activeSymbol) {
              this.switchActiveMarket(nextFree);
            }
          } else if (
            this.config.marketSwitchMode === 'on_trade' &&
            !this.analysisLockedSymbol &&
            !this.continuousLossLockedMarket
          ) {
            const nextSym = resolveTpTNextMarket({
              currentSymbol: targetSymbol,
              defaultSymbol: this.config.symbol,
              mode: this.config.marketSwitchMode,
              pool: this.config.marketSwitchPool,
              event: 'on_dispatch',
              lockedSymbol: this.analysisLockedSymbol,
              continuousLossLockedSymbol: this.continuousLossLockedMarket,
            });
            this.switchActiveMarket(nextSym);
          }
        }
      }
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : String(err);
      const errorAction = classifyTpTTradingError(msg);
      this.error = msg;
      if (errorAction === 'fatal_stop') {
        this.addLog('error', `TpT stopped (${msg})`);
        this.stopTradingInternal(false, msg);
      } else if (errorAction === 'reconnect') {
        this.addLog('warn', `TpT socket issue (${msg}); reconnecting automatically...`);
        this.emitState();
        if (useVirtual) {
          void this.ensureVirtualSocketConnected(true);
        } else {
          void this.ensureTradeSocketConnected(true);
        }
      } else {
        // If Deriv rejected ACCU due to existing open contract on this symbol, advance activeSymbol immediately
        if (
          msg.toLowerCase().includes('accumulator') ||
          msg.toLowerCase().includes('already open')
        ) {
          const openAccuSymbols = Array.from(this.openContracts.values())
            .filter(
              (c) =>
                c.contractType === 'ACCU' &&
                Boolean(c.isVirtual) === Boolean(useVirtual)
            )
            .map((c) => c.symbol);
          const nextFree = resolveTpTNextAccumulatorMarket({
            currentSymbol: this.activeSymbol,
            pool: this.config.marketSwitchPool,
            openAccuSymbols: [...openAccuSymbols, this.activeSymbol],
          });
          if (nextFree) {
            this.switchActiveMarket(nextFree);
          }
        }
        this.addLog('warn', `TpT transient error (${msg}); retrying on next tick.`);
        this.emitState();
      }
    } finally {
      this.pendingDispatch = false;
      this.pendingDispatchStartedAt = 0;
      this.schedulePersistRuntime();
      if (this.isTrading && this.pendingTickDispatchAfterBuy) {
        this.pendingTickDispatchAfterBuy = false;
        void this.dispatchFastTickTrade();
      }
    }
  }

  private handleVirtualPhaseSettlement(params: {
    won: boolean;
    profit: number;
    symbol: string;
    contractType: TpTContractType;
    seq: number;
  }): void {
    const { won, profit, symbol, contractType, seq } = params;
    this.virtualTrades++;
    if (won) {
      this.virtualWins++;
      this.virtualLossesStreak = 0;
    } else {
      this.virtualLossesStreak++;
    }
    this.lastSettlementAt = Date.now();

    this.addLog(
      won ? 'win' : 'loss',
      `V#${seq} ${contractType} (${symbol}) · ${won ? 'WIN' : 'LOSS'} ${
        profit >= 0 ? '+' : '-'
      }$${Math.abs(profit).toFixed(2)} · Virtual losses ${this.virtualLossesStreak}/${
        this.config.virtualLossTarget
      }`
    );

    if (
      !won &&
      !isTpTAccumulatorContract(contractType) &&
      this.config.marketSwitchMode === 'on_loss' &&
      symbol === this.activeSymbol &&
      !this.analysisLockedSymbol &&
      !this.continuousLossLockedMarket
    ) {
      const nextSym = resolveTpTNextMarket({
        currentSymbol: this.activeSymbol,
        defaultSymbol: this.config.symbol,
        mode: this.config.marketSwitchMode,
        pool: this.config.marketSwitchPool,
        won: false,
        event: 'on_settlement',
        lockedSymbol: this.analysisLockedSymbol,
        continuousLossLockedSymbol: this.continuousLossLockedMarket,
      });
      this.switchActiveMarket(nextSym);
    }

    if (
      this.config.virtualEnabled &&
      !this.inRealPhase &&
      this.virtualLossesStreak >= this.config.virtualLossTarget
    ) {
      this.inRealPhase = true;
      this.addLog(
        'warn',
        `Virtual loss target (${this.config.virtualLossTarget}) reached — switching to REAL trades.`
      );
    }

    this.schedulePersistRuntime();
    this.emitState();
  }

  private applyRealReturnToVirtualIfNeeded(won: boolean): void {
    if (!this.config.virtualEnabled) return;
    if (won) {
      this.virtualLossesStreak = 0;
      this.inRealPhase = false;
      this.addLog('info', 'Real win — returning to virtual mode.');
    } else if (this.config.continuousRealOnLoss) {
      this.inRealPhase = true;
    } else {
      this.virtualLossesStreak = 0;
      this.inRealPhase = false;
      this.addLog('info', 'Returning to virtual mode.');
    }
  }

  private applySettlementOutcome(params: {
    won: boolean;
    profit: number;
    dualLegIndex?: 0 | 1;
    symbol: string;
    isFastSettlement: boolean;
  }): void {
    const { won, profit, dualLegIndex, symbol, isFastSettlement } = params;
    if (this.config.tradingMode === 'dual_sync' && dualLegIndex !== undefined) {
      const idx = dualLegIndex;
      const nextLosses = won ? 0 : this.dualSyncLegLosses[idx] + 1;
      this.dualSyncLegLosses[idx] = nextLosses;
      this.dualSyncLegStakes[idx] = computeTpTMartingaleStake(this.config, nextLosses);
      this.currentStake = roundTpTCurrency(
        this.dualSyncLegStakes[0] + this.dualSyncLegStakes[1]
      );
      this.consecutiveLosses = Math.max(
        this.dualSyncLegLosses[0],
        this.dualSyncLegLosses[1]
      );
      if (this.config.continuousRealOnLoss) {
        if (!won) {
          this.continuousLossLockedMarket = this.continuousLossLockedMarket ?? symbol;
          this.switchActiveMarket(this.continuousLossLockedMarket);
        } else if (this.dualSyncLegLosses[0] === 0 && this.dualSyncLegLosses[1] === 0) {
          this.continuousLossLockedMarket = null;
        }
      } else {
        this.continuousLossLockedMarket = null;
      }
    } else {
      const reconciled = reconcileTpTSettlement({
        config: this.config,
        profit: won ? Math.max(0.01, profit) : Math.min(-0.01, profit),
        consecutiveLosses: this.consecutiveLosses,
        activeContractType: this.activeContractType,
        inRecovery: this.inRecovery,
        hybridIndex: this.hybridIndex,
      });
      this.consecutiveLosses = reconciled.nextConsecutiveLosses;
      this.currentStake = reconciled.nextStake;
      this.inRecovery = reconciled.nextInRecovery;
      this.hybridIndex = reconciled.nextHybridIndex;
      const useZigzagNow =
        this.config.tradingMode === 'single' &&
        this.config.useZigzag &&
        !isTpTAccumulatorContract(this.activeContractType) &&
        !(this.config.recoveryEnabled && this.inRecovery);
      if (!useZigzagNow || reconciled.nextInRecovery || this.config.recoveryEnabled) {
        this.activeContractType = reconciled.nextActiveContractType;
      }
      this.continuousLossLockedMarket = resolveTpTContinuousLossMarketLock({
        continuousRealOnLoss: this.config.continuousRealOnLoss,
        won,
        tradeSymbol: symbol,
        currentLockedSymbol: this.continuousLossLockedMarket,
      });
      if (this.continuousLossLockedMarket) {
        this.switchActiveMarket(this.continuousLossLockedMarket);
      }
    }

    if (
      isFastSettlement &&
      this.config.marketSwitchMode === 'on_loss' &&
      !won &&
      !isTpTAccumulatorContract(this.activeContractType) &&
      symbol === this.activeSymbol &&
      !this.analysisLockedSymbol &&
      !this.continuousLossLockedMarket
    ) {
      const nextSym = resolveTpTNextMarket({
        currentSymbol: this.activeSymbol,
        defaultSymbol: this.config.symbol,
        mode: this.config.marketSwitchMode,
        pool: this.config.marketSwitchPool,
        won: false,
        event: 'on_settlement',
        lockedSymbol: this.analysisLockedSymbol,
        continuousLossLockedSymbol: this.continuousLossLockedMarket,
      });
      this.switchActiveMarket(nextSym);
    }
  }

  private applyStopOrAutoResetAfterSettlement(emitWhenContinuing = false): void {
    const policy = evaluateTpTAutoResetAfterTp({
      autoRestartAfterTp: this.config.autoRestartAfterTp,
      autoRestartMaxTp: this.config.autoRestartMaxTp,
      cumulativeProfitLoss: this.cumulativeProfitLoss,
      totalProfitLoss: this.totalProfitLoss,
      takeProfit: this.config.takeProfit,
      stopLoss: this.config.stopLoss,
    });
    this.lastSettlementAt = Date.now();

    if (this.isTrading && policy.action === 'stop_overall_tp') {
      const msg = `Overall Auto-Start Take Profit of $${this.config.autoRestartMaxTp.toFixed(
        2
      )} reached (Session ${this.cumulativeProfitLoss >= 0 ? '+' : '-'}$${Math.abs(
        this.cumulativeProfitLoss
      ).toFixed(2)}). Auto Start OFF & bot stopped.`;
      this.config = { ...this.config, autoRestartAfterTp: false };
      this.configUpdatedAt = Date.now();
      this.saveConfig();
      this.addLog('win', msg);
      this.stopTradingInternal(false, msg);
      return;
    }

    if (this.isTrading && policy.action === 'stop_stop_loss') {
      const msg = `Hit stop loss of $${this.config.stopLoss.toFixed(2)}.`;
      this.addLog('error', `${msg} Trading stopped.`);
      this.stopTradingInternal(false, msg);
      return;
    }

    if (this.isTrading && policy.action === 'auto_reset_restart') {
      const hitTp = this.totalProfitLoss;
      this.addLog(
        'win',
        `Take Profit (+$${hitTp.toFixed(
          2
        )}) hit! Auto-reset (↻) & restarting toward $${this.config.autoRestartMaxTp.toFixed(
          2
        )} Overall TP (Session ${this.cumulativeProfitLoss >= 0 ? '+' : '-'}$${Math.abs(
          this.cumulativeProfitLoss
        ).toFixed(2)}).`
      );
      this.resetSubSessionCounters(true);
      this.saveRuntimeNow();
      this.emitState();
      return;
    }

    if (this.isTrading && policy.action === 'stop_take_profit') {
      const msg = `Reached take profit of $${this.config.takeProfit.toFixed(2)}.`;
      this.addLog('win', `${msg} Trading stopped.`);
      this.stopTradingInternal(false, msg);
      return;
    }

    this.schedulePersistRuntime();
    if (emitWhenContinuing) {
      this.emitState();
    }
  }

  private tryFastSettleOpenContracts(forSymbol?: string): void {
    if (this.openContracts.size === 0) return;
    for (const [cid, meta] of Array.from(this.openContracts.entries())) {
      if (forSymbol && meta.symbol !== forSymbol) continue;
      this.tryFastSettleSingleOpenContract(cid);
    }
  }

  private tryFastSettleSingleOpenContract(cid: string): boolean {
    const openMeta = this.openContracts.get(cid);
    if (!openMeta || this.settlingContracts.has(cid)) return false;
    if (isTpTAccumulatorContract(openMeta.contractType)) return false;

    const symbolTicks = this.recentTicksBySymbol.get(openMeta.symbol) ?? this.recentTicks;

    if (openMeta.entrySpot === undefined) {
      const entryTick = findTpTFirstTickAfterBuy({
        ticks: symbolTicks,
        symbol: openMeta.symbol,
        dispatchedTickSeq: openMeta.openedTickSeq,
        buyStartTime: openMeta.buyStartTime,
      });
      if (entryTick) {
        openMeta.entrySpot = entryTick.quote;
        openMeta.entryTickSeq = entryTick.seq;
        openMeta.entryEpoch = entryTick.epoch;
      }
    }

    if (openMeta.entrySpot === undefined) return false;

    let exitSpot: number | undefined;
    if (isTpT1TickInstantDigitContract(openMeta.contractType)) {
      exitSpot = openMeta.entrySpot;
    } else if (openMeta.entryTickSeq !== undefined) {
      const exitTick = findTpTNextTickAfterEntry({
        ticks: symbolTicks,
        symbol: openMeta.symbol,
        entryTickSeq: openMeta.entryTickSeq,
        entryEpoch: openMeta.entryEpoch,
      });
      if (exitTick) {
        exitSpot = exitTick.quote;
      }
    }

    const fastResult = resolveTpT1TickFastSettlement({
      contractType: openMeta.contractType,
      prediction: openMeta.prediction,
      symbol: openMeta.symbol,
      stake: openMeta.stake,
      potentialPayout: openMeta.potentialPayout,
      entrySpot: openMeta.entrySpot,
      exitSpot,
    });
    if (!fastResult) {
      if (openMeta.entrySpot !== undefined) {
        const entryDigit = extractTpTLastDigit(openMeta.entrySpot, openMeta.symbol);
        this.tradeHistory = this.tradeHistory.map((row) =>
          row.id === openMeta.tradeId
            ? {
                ...row,
                entrySpot: openMeta.entrySpot,
                entryDigit,
              }
            : row
        );
      }
      return false;
    }

    this.openContracts.delete(cid);
    if (!cid.startsWith('VIRT-')) {
      this.fastSettledAwaitingPoc.set(cid, {
        ...openMeta,
        fastWon: fastResult.won,
        fastStake: openMeta.stake,
        fastPayout: fastResult.payout,
        fastProfit: fastResult.profit,
        fastSettledAt: Date.now(),
      });
    }

    const settledAtIso = new Date().toISOString();
    this.tradeHistory = this.tradeHistory.map((row) =>
      row.id === openMeta.tradeId
        ? {
            ...row,
            timestamp: settledAtIso,
            stake: openMeta.stake,
            payout: fastResult.payout,
            status: fastResult.won ? 'won' : 'lost',
            pnl: fastResult.profit,
            entrySpot: fastResult.entrySpot,
            exitSpot: fastResult.exitSpot,
            currentSpot: fastResult.exitSpot,
            liveProfit: fastResult.profit,
            isValidToSell: false,
            entryDigit: fastResult.entryDigit,
            exitDigit: fastResult.exitDigit,
          }
        : row
    );

    if (openMeta.isVirtual) {
      this.handleVirtualPhaseSettlement({
        won: fastResult.won,
        profit: fastResult.profit,
        symbol: openMeta.symbol,
        contractType: openMeta.contractType,
        seq: openMeta.seq,
      });
      return true;
    }

    this.totalStake = roundTpTCurrency(this.totalStake + openMeta.stake);
    if (fastResult.won) {
      this.totalPayout = roundTpTCurrency(this.totalPayout + fastResult.payout);
      this.wins++;
      this.lastTradeResult = 'win';
    } else {
      this.losses++;
      this.lastTradeResult = 'loss';
    }
    this.totalProfitLoss = roundTpTCurrency(this.totalProfitLoss + fastResult.profit);
    this.cumulativeProfitLoss = roundTpTCurrency(
      this.cumulativeProfitLoss + fastResult.profit
    );

    this.applySettlementOutcome({
      won: fastResult.won,
      profit: fastResult.profit,
      dualLegIndex: openMeta.dualLegIndex,
      symbol: openMeta.symbol,
      isFastSettlement: true,
    });
    this.applyRealReturnToVirtualIfNeeded(fastResult.won);

    this.addLog(
      fastResult.won ? 'win' : 'loss',
      `${fastResult.won ? 'WON' : 'LOST'} ${openMeta.contractType} on ${openMeta.symbol} (#${
        openMeta.seq
      }) · Stake $${openMeta.stake.toFixed(2)} · Payout $${fastResult.payout.toFixed(
        2
      )} · P&L ${fastResult.profit >= 0 ? '+' : '-'}$${Math.abs(
        fastResult.profit
      ).toFixed(2)}${
        isTpTMartingaleActive(this.config)
          ? ` · Next $${(
              openMeta.dualLegIndex !== undefined
                ? this.dualSyncLegStakes[openMeta.dualLegIndex]
                : this.currentStake
            ).toFixed(2)}`
          : ''
      }`
    );

    this.applyStopOrAutoResetAfterSettlement(false);

    return true;
  }

  private async fetchAuthoritativePoc(
    contractId: string,
    isVirtual = false
  ): Promise<any | null> {
    const targetWs = isVirtual ? this.virtualTradeWs : this.tradeWs;
    if (!targetWs?.isOpen()) return null;
    try {
      const res = await Promise.race([
        targetWs
          .request({
            proposal_open_contract: 1,
            contract_id: Number(contractId) || contractId,
          })
          .catch(() => null),
        sleep(1_500).then(() => null),
      ]);
      return res?.proposal_open_contract ?? null;
    } catch {
      return null;
    }
  }

  private async handleProposalOpenContract(poc: any, msgSubId?: string): Promise<void> {
    const cid = String(poc.contract_id ?? '');
    if (!cid) return;

    const fastMeta = this.fastSettledAwaitingPoc.get(cid);
    const openMeta = this.openContracts.get(cid);
    if (!openMeta && !fastMeta) {
      if (msgSubId) {
        if (this.tradeWs?.isOpen()) {
          this.tradeWs.sendFireAndForget({ forget: String(msgSubId) });
        }
        if (this.virtualTradeWs?.isOpen()) {
          this.virtualTradeWs.sendFireAndForget({ forget: String(msgSubId) });
        }
      }
      return;
    }

    const activeMeta = openMeta ?? fastMeta!;
    const targetWs = activeMeta.isVirtual ? this.virtualTradeWs : this.tradeWs;
    if (msgSubId && !activeMeta.pocSubId) {
      activeMeta.pocSubId = String(msgSubId);
    }

    const curSpotRaw = poc.current_spot ?? poc.current_spot_display_value;
    const curSpot =
      curSpotRaw !== undefined && curSpotRaw !== null && curSpotRaw !== ''
        ? Number(curSpotRaw)
        : undefined;
    if (curSpot !== undefined && Number.isFinite(curSpot)) {
      activeMeta.lastCurrentSpot = curSpot;
    }

    const isSettled = Boolean(
      poc.is_sold ||
        poc.is_settled ||
        poc.status === 'won' ||
        poc.status === 'lost'
    );

    if (fastMeta && !openMeta) {
      if (!isSettled) {
        return;
      }
      if (this.settlingContracts.has(cid)) return;
      this.settlingContracts.add(cid);
      this.fastSettledAwaitingPoc.delete(cid);

      const subToForget =
        fastMeta.pocSubId ??
        (msgSubId ? String(msgSubId) : undefined) ??
        (poc.subscription?.id ? String(poc.subscription.id) : undefined);
      if (subToForget && targetWs?.isOpen()) {
        targetWs.sendFireAndForget({ forget: subToForget });
      }

      try {
        let finalPoc = poc;
        let entrySpot = extractTpTPocEntrySpot(finalPoc) ?? fastMeta.entrySpot;
        let exitSpot = extractTpTPocExitSpot(finalPoc, fastMeta.lastCurrentSpot);

        if (entrySpot === undefined || exitSpot === undefined) {
          const fetched = await this.fetchAuthoritativePoc(
            cid,
            Boolean(fastMeta.isVirtual)
          );
          if (fetched) {
            finalPoc = { ...finalPoc, ...fetched };
            entrySpot = extractTpTPocEntrySpot(finalPoc) ?? entrySpot;
            exitSpot = extractTpTPocExitSpot(finalPoc, fastMeta.lastCurrentSpot) ?? exitSpot;
          }
        }

        if (!this.tradeHistory.some((r) => r.id === fastMeta.tradeId)) {
          return;
        }

        if (entrySpot === undefined) {
          entrySpot = fastMeta.entrySpot ?? fastMeta.buySpot ?? fastMeta.triggerSpot;
        }
        if (exitSpot === undefined) {
          exitSpot =
            fastMeta.lastCurrentSpot ??
            (isTpT1TickInstantDigitContract(fastMeta.contractType) ? entrySpot : undefined);
        }

        const buyPrice = roundTpTCurrency(Number(finalPoc.buy_price ?? fastMeta.fastStake));
        const sellPrice = roundTpTCurrency(Number(finalPoc.sell_price ?? 0));
        const hasDerivProfit =
          finalPoc.profit !== undefined || finalPoc.sell_price !== undefined;

        const evaluated = evaluateTpTContractOutcome({
          contractType: fastMeta.contractType,
          prediction: fastMeta.prediction,
          entrySpot,
          exitSpot,
          symbol: fastMeta.symbol,
        });

        const officialProfit = roundTpTCurrency(
          finalPoc.profit !== undefined ? Number(finalPoc.profit) : sellPrice - buyPrice
        );
        const officialWon =
          finalPoc.status === 'won'
            ? true
            : finalPoc.status === 'lost'
            ? false
            : hasDerivProfit
            ? officialProfit > 0
            : Boolean(evaluated?.won);

        const officialPayout = officialWon ? sellPrice : 0;

        const entryDigit =
          evaluated?.entryDigit ??
          (entrySpot !== undefined
            ? extractTpTLastDigit(entrySpot, fastMeta.symbol)
            : undefined);
        const exitDigit =
          evaluated?.exitDigit ??
          (exitSpot !== undefined
            ? extractTpTLastDigit(exitSpot, fastMeta.symbol)
            : undefined);

        this.tradeHistory = this.tradeHistory.map((row) =>
          row.id === fastMeta.tradeId
            ? {
                ...row,
                stake: buyPrice,
                payout: officialPayout,
                status: officialWon ? 'won' : 'lost',
                pnl: officialProfit,
                entrySpot: entrySpot ?? row.entrySpot,
                exitSpot: exitSpot ?? row.exitSpot,
                currentSpot: exitSpot ?? row.currentSpot,
                liveProfit: officialProfit,
                isValidToSell: false,
                entryDigit: entryDigit ?? row.entryDigit,
                exitDigit: exitDigit ?? row.exitDigit,
              }
            : row
        );

        if (fastMeta.isVirtual) {
          if (officialWon !== fastMeta.fastWon) {
            this.virtualWins += officialWon ? 1 : -1;
            this.virtualLossesStreak = officialWon ? 0 : this.virtualLossesStreak + 1;
          }
          this.schedulePersistRuntime();
          this.emitState();
          return;
        }

        this.totalStake = roundTpTCurrency(
          this.totalStake + (buyPrice - fastMeta.fastStake)
        );
        this.totalPayout = roundTpTCurrency(
          this.totalPayout + (officialPayout - (fastMeta.fastWon ? fastMeta.fastPayout : 0))
        );
        this.totalProfitLoss = roundTpTCurrency(
          this.totalProfitLoss + (officialProfit - fastMeta.fastProfit)
        );
        this.cumulativeProfitLoss = roundTpTCurrency(
          this.cumulativeProfitLoss + (officialProfit - fastMeta.fastProfit)
        );
        if (officialWon !== fastMeta.fastWon) {
          this.wins += officialWon ? 1 : -1;
          this.losses += officialWon ? -1 : 1;
        }

        if (officialWon !== fastMeta.fastWon) {
          const realRows = this.tradeHistory.filter((r) => !r.isVirtual);
          if (this.config.tradingMode === 'dual_sync' && fastMeta.dualLegIndex !== undefined) {
            const idx = fastMeta.dualLegIndex;
            const legRows = realRows.filter((r) => r.dualLegIndex === idx);
            this.dualSyncLegLosses[idx] = countTrailingTpTLosses(legRows);
            this.dualSyncLegStakes[idx] = computeTpTMartingaleStake(
              this.config,
              this.dualSyncLegLosses[idx]
            );
            this.currentStake = roundTpTCurrency(
              this.dualSyncLegStakes[0] + this.dualSyncLegStakes[1]
            );
          } else {
            this.consecutiveLosses = countTrailingTpTLosses(realRows);
            this.currentStake = computeTpTMartingaleStake(
              this.config,
              this.consecutiveLosses,
              this.activeContractType
            );
            if (this.config.recoveryEnabled) {
              this.inRecovery = this.consecutiveLosses > 0;
              if (!this.inRecovery) {
                this.activeContractType =
                  this.config.tradingMode === 'hybrid'
                    ? this.config.hybridTypes[this.hybridIndex] ?? this.config.contractType
                    : this.config.contractType;
              }
            }
          }
          this.addLog(
            officialWon ? 'win' : 'loss',
            `POC reconciled #${fastMeta.seq} -> ${officialWon ? 'WON' : 'LOST'} · P&L ${
              officialProfit >= 0 ? '+' : '-'
            }$${Math.abs(officialProfit).toFixed(2)} · Next $${this.currentStake.toFixed(2)}`
          );
        }

        this.applyStopOrAutoResetAfterSettlement(true);
      } finally {
        this.settlingContracts.delete(cid);
      }
      return;
    }

    if (!openMeta) return;

    if (!isSettled) {
      const entry = extractTpTPocEntrySpot(poc);
      const liveProfitRaw = poc.profit !== undefined ? Number(poc.profit) : undefined;
      const liveProfit =
        liveProfitRaw !== undefined && Number.isFinite(liveProfitRaw)
          ? roundTpTCurrency(liveProfitRaw)
          : undefined;
      const isValidToSell = Boolean(poc.is_valid_to_sell && !poc.is_sold);
      const sellPriceRaw = Number(poc.bid_price ?? poc.sell_price);
      const sellPrice = Number.isFinite(sellPriceRaw) ? roundTpTCurrency(sellPriceRaw) : undefined;

      if (entry !== undefined) {
        openMeta.entrySpot = entry;
      }

      if (
        entry !== undefined &&
        isTpT1TickInstantDigitContract(openMeta.contractType) &&
        this.tryFastSettleSingleOpenContract(cid)
      ) {
        this.emitState();
        return;
      }

      const nextEntry = openMeta.entrySpot;
      const entryDigit =
        nextEntry !== undefined ? extractTpTLastDigit(nextEntry, openMeta.symbol) : undefined;
      this.tradeHistory = this.tradeHistory.map((row) =>
        row.id === openMeta.tradeId
          ? {
              ...row,
              entrySpot: nextEntry ?? row.entrySpot,
              entryDigit: entryDigit ?? row.entryDigit,
              currentSpot: curSpot ?? row.currentSpot,
              liveProfit: liveProfit ?? row.liveProfit,
              isValidToSell,
              sellPrice: sellPrice ?? row.sellPrice,
            }
          : row
      );
      this.emitState();
      return;
    }

    if (this.settlingContracts.has(cid)) return;
    this.settlingContracts.add(cid);
    this.openContracts.delete(cid);

    const subToForget =
      openMeta.pocSubId ??
      (msgSubId ? String(msgSubId) : undefined) ??
      (poc.subscription?.id ? String(poc.subscription.id) : undefined);
    if (subToForget && targetWs?.isOpen()) {
      targetWs.sendFireAndForget({ forget: subToForget });
    }

    try {
      let finalPoc = poc;
      let entrySpot = extractTpTPocEntrySpot(finalPoc) ?? openMeta.entrySpot;
      let exitSpot = extractTpTPocExitSpot(finalPoc, openMeta.lastCurrentSpot);

      if (entrySpot === undefined || exitSpot === undefined) {
        const fetched1 = await this.fetchAuthoritativePoc(
          cid,
          Boolean(openMeta.isVirtual)
        );
        if (fetched1) {
          finalPoc = { ...finalPoc, ...fetched1 };
          entrySpot = extractTpTPocEntrySpot(finalPoc) ?? entrySpot;
          exitSpot = extractTpTPocExitSpot(finalPoc, openMeta.lastCurrentSpot) ?? exitSpot;
        }
        if ((entrySpot === undefined || exitSpot === undefined) && targetWs?.isOpen()) {
          await sleep(150);
          const fetched2 = await this.fetchAuthoritativePoc(
            cid,
            Boolean(openMeta.isVirtual)
          );
          if (fetched2) {
            finalPoc = { ...finalPoc, ...fetched2 };
            entrySpot = extractTpTPocEntrySpot(finalPoc) ?? entrySpot;
            exitSpot = extractTpTPocExitSpot(finalPoc, openMeta.lastCurrentSpot) ?? exitSpot;
          }
        }
      }

      if (!this.tradeHistory.some((r) => r.id === openMeta.tradeId)) {
        return;
      }

      const symbolTicks = this.recentTicksBySymbol.get(openMeta.symbol) ?? this.recentTicks;
      const streamExitTick = symbolTicks.find(
        (t) => t.symbol === openMeta.symbol && t.seq > openMeta.openedTickSeq
      )?.quote;

      if (entrySpot === undefined) {
        entrySpot = openMeta.buySpot ?? openMeta.triggerSpot;
      }
      if (exitSpot === undefined) {
        if (
          openMeta.lastCurrentSpot !== undefined &&
          Number.isFinite(openMeta.lastCurrentSpot)
        ) {
          exitSpot = openMeta.lastCurrentSpot;
        } else if (streamExitTick !== undefined && Number.isFinite(streamExitTick)) {
          exitSpot = streamExitTick;
        } else if (
          this.config.symbol === openMeta.symbol &&
          this.currentPrice !== null &&
          Number.isFinite(this.currentPrice)
        ) {
          exitSpot = this.currentPrice;
        } else {
          exitSpot = entrySpot;
        }
      }

      const buyPrice = Number(finalPoc.buy_price ?? openMeta.stake);
      const sellPrice = Number(finalPoc.sell_price ?? 0);
      const hasDerivProfit =
        finalPoc.profit !== undefined || finalPoc.sell_price !== undefined;

      const evaluated = evaluateTpTContractOutcome({
        contractType: openMeta.contractType,
        prediction: openMeta.prediction,
        entrySpot,
        exitSpot,
        symbol: openMeta.symbol,
      });

      const profit = roundTpTCurrency(
        finalPoc.profit !== undefined ? Number(finalPoc.profit) : sellPrice - buyPrice
      );
      const won =
        finalPoc.status === 'won'
          ? true
          : finalPoc.status === 'lost'
          ? false
          : hasDerivProfit
          ? profit > 0
          : Boolean(evaluated?.won);

      const entryDigit =
        evaluated?.entryDigit ??
        (entrySpot !== undefined
          ? extractTpTLastDigit(entrySpot, openMeta.symbol)
          : undefined);
      const exitDigit =
        evaluated?.exitDigit ??
        (exitSpot !== undefined
          ? extractTpTLastDigit(exitSpot, openMeta.symbol)
          : undefined);

      const settledAtIso = new Date().toISOString();
      this.tradeHistory = this.tradeHistory.map((row) =>
        row.id === openMeta.tradeId
          ? {
              ...row,
              timestamp: settledAtIso,
              stake: buyPrice,
              payout: sellPrice,
              status: won ? 'won' : 'lost',
              pnl: profit,
              entrySpot: entrySpot ?? row.entrySpot,
              exitSpot: exitSpot ?? row.exitSpot,
              currentSpot: exitSpot ?? row.currentSpot,
              liveProfit: profit,
              isValidToSell: false,
              entryDigit: entryDigit ?? row.entryDigit,
              exitDigit: exitDigit ?? row.exitDigit,
            }
          : row
      );

      if (openMeta.isVirtual) {
        this.handleVirtualPhaseSettlement({
          won,
          profit,
          symbol: openMeta.symbol,
          contractType: openMeta.contractType,
          seq: openMeta.seq,
        });
        return;
      }

      this.totalStake = roundTpTCurrency(this.totalStake + buyPrice);
      if (won) {
        this.totalPayout = roundTpTCurrency(this.totalPayout + sellPrice);
      }
      this.totalProfitLoss = roundTpTCurrency(this.totalProfitLoss + profit);
      this.cumulativeProfitLoss = roundTpTCurrency(this.cumulativeProfitLoss + profit);
      if (won) {
        this.wins++;
        this.lastTradeResult = 'win';
      } else {
        this.losses++;
        this.lastTradeResult = 'loss';
      }

      this.applySettlementOutcome({
        won,
        profit,
        dualLegIndex: openMeta.dualLegIndex,
        symbol: openMeta.symbol,
        isFastSettlement: true,
      });
      this.applyRealReturnToVirtualIfNeeded(won);

      this.addLog(
        won ? 'win' : 'loss',
        `${won ? 'WON' : 'LOST'} ${openMeta.contractType} on ${openMeta.symbol} · Stake $${buyPrice.toFixed(
          2
        )} · Payout $${sellPrice.toFixed(2)} · P&L ${profit >= 0 ? '+' : '-'}$${Math.abs(
          profit
        ).toFixed(2)}${
          isTpTMartingaleActive(this.config)
            ? ` · Next $${(
                openMeta.dualLegIndex !== undefined
                  ? this.dualSyncLegStakes[openMeta.dualLegIndex]
                  : this.currentStake
              ).toFixed(2)}`
            : ''
        }`
      );

      this.applyStopOrAutoResetAfterSettlement(true);
    } finally {
      this.settlingContracts.delete(cid);
    }
  }
}
