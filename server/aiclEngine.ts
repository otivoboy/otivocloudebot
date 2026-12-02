import WebSocket from 'ws';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AccountInfo, AuthMode } from '../src/types.ts';
import {
  AICL_ALL_MARKETS,
  buildAiClReport,
  computeRecoverabilityPlan,
  createEmptyPerformanceRecord,
  createInitialRuntimeState,
  DEFAULT_AICL_CONFIG,
  evaluateCalibrationNeed,
  evaluateStrategySignal,
  extractAiClLastDigit,
  formatAiClSpot,
  generateExtraStrategyVariants,
  getBuiltInStrategies,
  matchesStrategyFocus,
  PLATFORM_MIN_STAKE,
  recomputeApprovalsAndRankings,
  round2,
  runPreTradeSafetyChecks,
  sanitizeAiClConfig,
  settleStrategyTrade,
  shouldTreatAsBlownDemoAccount,
  upsertSavedBestStrategy,
  type AiClCalibrationPhase,
  type AiClConfig,
  type AiClContractType,
  type AiClDisqualificationEntry,
  type AiClOpenTradeInfo,
  type AiClOperatingMode,
  type AiClPerformanceRecord,
  type AiClSavedBestStrategy,
  type AiClSnapshot,
  type AiClStrategyDefinition,
  type AiClStrategyRuntimeState,
  type AiClStructuredEvent,
  type AiClTick,
} from '../src/lib/aiclEngineLogic.ts';
import {
  extractTpTPocEntrySpot,
  extractTpTPocExitSpot,
  resolveTpTTickEndpoints,
  TPT_DATA_APP_ID,
  TPT_WS_DEFAULT_APP_ID,
} from '../src/lib/tptEngineLogic.ts';

const PAT_API_URL = 'https://api.derivws.com/trading/v1/options';
const AICL_STATE_FILE = path.resolve(process.cwd(), 'data', 'aicl_state.json');

export interface AiClHostCredentials {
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

class AiClWsClient {
  private ws: WebSocket | null = null;
  private nextReqId = 1;
  private pending = new Map<number, PendingReq>();
  private subscribers = new Set<(msg: any) => void>();
  private closeListeners = new Set<(closedByCaller: boolean) => void>();
  private closedByCaller = false;

  async connect(url: string, timeoutMs = 15_000, headers?: Record<string, string>): Promise<void> {
    this.closedByCaller = false;
    await this.close();
    this.closedByCaller = false;

    await new Promise<void>((resolve, reject) => {
      const ws = headers ? new WebSocket(url, { headers }) : new WebSocket(url);
      this.ws = ws;
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.dispose(ws);
          if (this.ws === ws) this.ws = null;
          reject(new Error('AI.CL WebSocket connection timed out.'));
        }
      }, timeoutMs);

      ws.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });

      ws.once('open', () => {
        if (settled) {
          this.dispose(ws);
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve();
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          const rid = msg.req_id;
          if (typeof rid === 'number' && this.pending.has(rid)) {
            const p = this.pending.get(rid)!;
            clearTimeout(p.timer);
            this.pending.delete(rid);
            p.resolve(msg);
          }
          for (const sub of this.subscribers) {
            try {
              sub(msg);
            } catch {
              // ignore
            }
          }
        } catch {
          // ignore invalid frame
        }
      });

      ws.on('close', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('AI.CL WebSocket closed before opening.'));
        }
        if (this.ws === ws) this.ws = null;
        for (const [id, p] of this.pending.entries()) {
          clearTimeout(p.timer);
          this.pending.delete(id);
          p.reject(new Error('WebSocket closed'));
        }
        for (const fn of this.closeListeners) {
          try {
            fn(this.closedByCaller);
          } catch {
            // ignore
          }
        }
      });
    });
  }

  private dispose(ws: WebSocket): void {
    try {
      ws.removeAllListeners('open');
      ws.removeAllListeners('message');
      ws.removeAllListeners('close');
      ws.removeAllListeners('error');
      ws.on('error', () => {});
      if (ws.readyState === WebSocket.OPEN) ws.close();
      else if (ws.readyState === WebSocket.CONNECTING) ws.terminate();
    } catch {
      // ignore
    }
  }

  isOpen(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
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
      // ignore
    }
  }

  request(payload: Record<string, unknown>, timeoutMs = 12_000): Promise<any> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('AI.CL WebSocket is not open.'));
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
    if (ws) this.dispose(ws);
  }
}

interface PersistedAiClState {
  version: 1;
  config: AiClConfig;
  strategies: AiClStrategyDefinition[];
  records: AiClPerformanceRecord[];
  multiMarketRollups?: AiClPerformanceRecord[];
  savedBestStrategies?: AiClSavedBestStrategy[];
  disqualified: AiClDisqualificationEntry[];
  permanentlyBlacklistedIds: string[];
  strategyStates: Record<string, AiClStrategyRuntimeState>;
  events: AiClStructuredEvent[];
  sessionStartingBalance: number;
  sessionPnl: number;
  sessionMaxDrawdown: number;
  sessionPeakEquity: number;
  activeStrategyId: string | null;
  activeMarket: string | null;
  schedulerCursor: number;
  calibrationCycleCalibrated?: boolean;
  calibrationResetCount?: number;
  calibrationBurnTradesCount?: number;
}

export class AiClBotEngine {
  private onStateChange: (snapshot: AiClSnapshot) => void;
  private getHostAccount: () => AccountInfo | null;
  private getHostCredentials: () => AiClHostCredentials | null;
  private resetHostDemoAccount?: () => Promise<{
    balance: number;
    currency: string;
    loginId: string;
    target: 'primary' | 'virtual';
  }>;

  private config: AiClConfig = structuredClone(DEFAULT_AICL_CONFIG);
  private strategies: AiClStrategyDefinition[] = getBuiltInStrategies();
  private recordsMap = new Map<string, AiClPerformanceRecord>();
  private multiMarketRollups = new Map<string, AiClPerformanceRecord>();
  private savedBestStrategies: AiClSavedBestStrategy[] = [];
  private disqualified: AiClDisqualificationEntry[] = [];
  private permanentlyBlacklistedIds = new Set<string>();
  private strategyStates = new Map<string, AiClStrategyRuntimeState>();
  private events: AiClStructuredEvent[] = [];

  private running = false;
  private pausedReason: string | null = null;
  private sessionStartingBalance = 0;
  private sessionPnl = 0;
  private sessionPeakEquity = 0;
  private sessionMaxDrawdown = 0;
  private activeStrategyId: string | null = 'H1a';
  private activeMarket: string | null = 'R_100';
  private schedulerCursor = 0;

  private calibrationPhase: AiClCalibrationPhase = 'IDLE';
  private calibrationCycleCalibrated = false;
  private calibrationResetCount = 0;
  private calibrationBurnTradesCount = 0;
  private calibrationLastMessage: string | null = null;
  private calibrationBurnDirection: 'CALL' | 'PUT' = 'CALL';
  private calibrationMaxBurnCap = 5000;
  private calibrationInFlight = false;
  private burnToResetMode = false;

  private openTrade: AiClOpenTradeInfo | null = null;
  private dispatchInFlight = false;
  private consecutiveApiErrors = 0;
  private nextRetryAllowedAt = 0;
  private lastWaitLogKey = '';
  private lastWaitLogAt = 0;

  private tickWs: AiClWsClient | null = null;
  private tickKeepalive: NodeJS.Timeout | null = null;
  private tickReconnectTimer: NodeJS.Timeout | null = null;
  private subscribedMarketsKey = '';
  private ticksByMarket = new Map<string, AiClTick[]>();

  private tradeWs: AiClWsClient | null = null;
  private tradeWsCredsKey = '';
  private tradeWsLoginId: string | null = null;
  private tradeWsBalance: number | null = null;
  private tradeWsCurrency = 'USD';
  private tradeWsIsVirtual = false;

  private persistTimer: NodeJS.Timeout | null = null;
  private emitTimer: NodeJS.Timeout | null = null;

  constructor(opts: {
    onStateChange: (snapshot: AiClSnapshot) => void;
    getHostAccount: () => AccountInfo | null;
    getHostCredentials: () => AiClHostCredentials | null;
    resetHostDemoAccount?: () => Promise<{
      balance: number;
      currency: string;
      loginId: string;
      target: 'primary' | 'virtual';
    }>;
  }) {
    this.onStateChange = opts.onStateChange;
    this.getHostAccount = opts.getHostAccount;
    this.getHostCredentials = opts.getHostCredentials;
    this.resetHostDemoAccount = opts.resetHostDemoAccount;

    this.loadFromDisk();
    this.ensureTickStreams().catch(() => {});
  }

  private ensureDataDir(): void {
    const dir = path.dirname(AICL_STATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(AICL_STATE_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(AICL_STATE_FILE, 'utf-8')) as Partial<PersistedAiClState>;
      if (!raw || typeof raw !== 'object') return;
      if (raw.config) {
        this.config = sanitizeAiClConfig(raw.config);
      }
      if (Array.isArray(raw.permanentlyBlacklistedIds)) {
        for (const id of raw.permanentlyBlacklistedIds) {
          if (typeof id === 'string' && id.trim()) this.permanentlyBlacklistedIds.add(id.trim());
        }
      }
      if (Array.isArray(raw.strategies) && raw.strategies.length > 0) {
        const builtIns = getBuiltInStrategies();
        const builtInIds = new Set(builtIns.map((s) => s.id));
        const custom = raw.strategies.filter((s) => s && s.id && !builtInIds.has(s.id));
        this.strategies = [...builtIns, ...custom];
      }
      if (Array.isArray(raw.records)) {
        for (const r of raw.records) {
          if (r && r.key) {
            const normalized: AiClPerformanceRecord = {
              ...r,
              retestStatus: r.retestStatus ?? 'NONE',
              retestStartTrades: r.retestStartTrades ?? null,
              retestStartWins: r.retestStartWins ?? null,
              retestTargetTrades: r.retestTargetTrades ?? this.config.retestTradesRequired,
              initialTestWinRate: r.initialTestWinRate ?? null,
              retestWinRate: r.retestWinRate ?? null,
            };
            if (this.permanentlyBlacklistedIds.has(normalized.strategyId)) {
              normalized.status = 'DISQUALIFIED';
              normalized.retestStatus = 'NONE';
            }
            this.recordsMap.set(normalized.key, normalized);
          }
        }
      }
      if (Array.isArray(raw.multiMarketRollups)) {
        for (const r of raw.multiMarketRollups) {
          if (r && r.key) {
            this.multiMarketRollups.set(r.key, {
              ...r,
              retestStatus: r.retestStatus ?? 'NONE',
              retestStartTrades: r.retestStartTrades ?? null,
              retestStartWins: r.retestStartWins ?? null,
              retestTargetTrades: r.retestTargetTrades ?? this.config.retestTradesRequired,
              initialTestWinRate: r.initialTestWinRate ?? null,
              retestWinRate: r.retestWinRate ?? null,
            });
          }
        }
      }
      if (Array.isArray(raw.savedBestStrategies)) {
        this.savedBestStrategies = raw.savedBestStrategies.filter(
          (s) => s && s.key && !this.permanentlyBlacklistedIds.has(s.strategyId)
        );
      }
      if (Array.isArray(raw.disqualified)) {
        this.disqualified = raw.disqualified;
      }
      if (raw.strategyStates && typeof raw.strategyStates === 'object') {
        for (const [k, st] of Object.entries(raw.strategyStates)) {
          if (st && st.strategyId && st.market) this.strategyStates.set(k, st);
        }
      }
      if (Array.isArray(raw.events)) {
        this.events = raw.events.slice(0, 200).map((ev) => ({
          ...ev,
          mode: ev.mode === 'REAL' ? 'REAL' : 'DEMO',
        }));
      }
      if (typeof raw.sessionStartingBalance === 'number' && Number.isFinite(raw.sessionStartingBalance)) {
        this.sessionStartingBalance = round2(Math.max(0, raw.sessionStartingBalance));
      }
      if (typeof raw.sessionPnl === 'number' && Number.isFinite(raw.sessionPnl)) {
        this.sessionPnl = round2(raw.sessionPnl);
      }
      if (typeof raw.sessionMaxDrawdown === 'number' && Number.isFinite(raw.sessionMaxDrawdown)) {
        this.sessionMaxDrawdown = round2(raw.sessionMaxDrawdown);
      }
      if (typeof raw.sessionPeakEquity === 'number' && Number.isFinite(raw.sessionPeakEquity)) {
        this.sessionPeakEquity = round2(raw.sessionPeakEquity);
      }
      if (typeof raw.activeStrategyId === 'string') {
        this.activeStrategyId = raw.activeStrategyId;
      }
      if (typeof raw.activeMarket === 'string') {
        this.activeMarket = raw.activeMarket;
      }
      if (typeof raw.schedulerCursor === 'number' && Number.isFinite(raw.schedulerCursor)) {
        this.schedulerCursor = raw.schedulerCursor;
      }
      if (typeof raw.calibrationCycleCalibrated === 'boolean') {
        this.calibrationCycleCalibrated = raw.calibrationCycleCalibrated;
      }
      if (typeof raw.calibrationResetCount === 'number' && Number.isFinite(raw.calibrationResetCount)) {
        this.calibrationResetCount = Math.max(0, Math.round(raw.calibrationResetCount));
      }
      if (
        typeof raw.calibrationBurnTradesCount === 'number' &&
        Number.isFinite(raw.calibrationBurnTradesCount)
      ) {
        this.calibrationBurnTradesCount = Math.max(0, Math.round(raw.calibrationBurnTradesCount));
      }
    } catch {
      // keep clean defaults if file corrupted
    }
  }

  private saveToDiskNow(): void {
    try {
      this.ensureDataDir();
      const payload: PersistedAiClState = {
        version: 1,
        config: this.config,
        strategies: this.strategies,
        records: Array.from(this.recordsMap.values()),
        multiMarketRollups: Array.from(this.multiMarketRollups.values()),
        savedBestStrategies: this.savedBestStrategies,
        disqualified: this.disqualified,
        permanentlyBlacklistedIds: Array.from(this.permanentlyBlacklistedIds),
        strategyStates: Object.fromEntries(this.strategyStates.entries()),
        events: this.events.slice(0, 200),
        sessionStartingBalance: this.sessionStartingBalance,
        sessionPnl: this.sessionPnl,
        sessionMaxDrawdown: this.sessionMaxDrawdown,
        sessionPeakEquity: this.sessionPeakEquity,
        activeStrategyId: this.activeStrategyId,
        activeMarket: this.activeMarket,
        schedulerCursor: this.schedulerCursor,
        calibrationCycleCalibrated: this.calibrationCycleCalibrated,
        calibrationResetCount: this.calibrationResetCount,
        calibrationBurnTradesCount: this.calibrationBurnTradesCount,
      };
      const tmp = `${AICL_STATE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2));
      fs.renameSync(tmp, AICL_STATE_FILE);
    } catch {
      // ignore disk errors
    }
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.saveToDiskNow();
    }, 250);
  }

  public flushPersistence(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.saveToDiskNow();
  }

  private scheduleEmit(): void {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.onStateChange(this.getSnapshot());
    }, 120);
  }

  private emitNow(): void {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    this.onStateChange(this.getSnapshot());
  }

  private buildCredsKey(creds: AiClHostCredentials | null): string {
    if (!creds?.token) return '';
    return `${creds.authMode}:${creds.appId}:${creds.accountId || ''}:${creds.token.slice(0, 8)}`;
  }

  private resolveExecutionTarget(): {
    mode: AiClOperatingMode;
    source: 'DERIV_ACTIVE_DEMO' | 'DERIV_ACTIVE_REAL' | 'DISCONNECTED';
    creds: AiClHostCredentials | null;
    credsKey: string;
    loginId: string | null;
    accountType: 'DEMO' | 'REAL' | 'NONE';
    balance: number;
    currency: string;
  } {
    const hostAcc = this.getHostAccount();
    const hostCreds = this.getHostCredentials();
    const credsKey = this.buildCredsKey(hostCreds);

    if (hostAcc?.connected && hostCreds?.token) {
      const isDemo = Boolean(hostAcc.isVirtual);
      const liveSyncedBal =
        this.tradeWs?.isOpen() &&
        this.tradeWsCredsKey === credsKey &&
        this.tradeWsBalance !== null
          ? this.tradeWsBalance
          : hostAcc.balance;
      return {
        mode: isDemo ? 'DEMO' : 'REAL',
        source: isDemo ? 'DERIV_ACTIVE_DEMO' : 'DERIV_ACTIVE_REAL',
        creds: hostCreds,
        credsKey,
        loginId: hostAcc.loginId,
        accountType: isDemo ? 'DEMO' : 'REAL',
        balance: round2(liveSyncedBal),
        currency: hostAcc.currency || 'USD',
      };
    }

    return {
      mode: 'DEMO',
      source: 'DISCONNECTED',
      creds: null,
      credsKey: '',
      loginId: null,
      accountType: 'NONE',
      balance: 0,
      currency: 'USD',
    };
  }

  public onHostAccountChanged(): void {
    const exec = this.resolveExecutionTarget();
    if (this.tradeWs && this.tradeWsCredsKey !== exec.credsKey) {
      this.tradeWs.close().catch(() => {});
      this.tradeWs = null;
      this.tradeWsCredsKey = '';
      this.tradeWsBalance = null;
      this.tradeWsLoginId = null;
    }
    if (exec.source === 'DISCONNECTED' && this.running) {
      this.stop('Paused: active Deriv account disconnected.');
      return;
    }
    if (exec.source !== 'DISCONNECTED' && this.sessionPnl === 0 && exec.balance > 0) {
      this.sessionStartingBalance = round2(exec.balance);
    }
    if (
      exec.mode === 'DEMO' &&
      this.config.demoCapitalTargetEnabled &&
      exec.balance > this.config.demoCapitalTarget + 0.34
    ) {
      this.calibrationCycleCalibrated = false;
    }
    this.scheduleEmit();
  }

  public syncHostAccountBalance(balance: number, currency?: string): void {
    const bal = round2(balance);
    this.tradeWsBalance = bal;
    if (currency) this.tradeWsCurrency = currency;
    if (
      this.config.demoCapitalTargetEnabled &&
      bal > this.config.demoCapitalTarget + 0.34 &&
      bal >= 9000
    ) {
      this.calibrationCycleCalibrated = false;
      this.calibrationMaxBurnCap = 5000;
      this.burnToResetMode = false;
      this.sessionStartingBalance = bal;
      this.sessionPnl = 0;
      this.sessionPeakEquity = 0;
      this.sessionMaxDrawdown = 0;
    }
    this.schedulePersist();
    this.emitNow();
  }

  private pushEvent(ev: Omit<AiClStructuredEvent, 'id' | 'timestamp' | 'mode'>): void {
    const exec = this.resolveExecutionTarget();
    const entry: AiClStructuredEvent = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      mode: exec.mode,
      account_id: exec.loginId,
      ...ev,
    };
    this.events = [entry, ...this.events].slice(0, 200);
  }

  private getOrCreateRecord(strategy: AiClStrategyDefinition, market: string): AiClPerformanceRecord {
    const key = `${strategy.id}::${market}`;
    let rec = this.recordsMap.get(key);
    if (!rec) {
      rec = createEmptyPerformanceRecord({ strategy, market });
      if (this.permanentlyBlacklistedIds.has(strategy.id)) {
        rec.status = 'DISQUALIFIED';
      }
      this.recordsMap.set(key, rec);
    }
    return rec;
  }

  private getOrCreateRuntimeState(
    strategy: AiClStrategyDefinition,
    market: string,
    balance: number
  ): AiClStrategyRuntimeState {
    const key = `${strategy.id}::${market}`;
    let st = this.strategyStates.get(key);
    if (!st) {
      st = createInitialRuntimeState(strategy, market, balance, this.config);
      this.strategyStates.set(key, st);
    }
    return st;
  }

  private getActiveSubscribedMarkets(): string[] {
    if (this.config.autoScanAllMarkets) {
      return AICL_ALL_MARKETS.map((m) => m.symbol);
    }
    return this.config.markets.length > 0 ? this.config.markets : ['R_100'];
  }

  private getEligibleStrategies(): AiClStrategyDefinition[] {
    const savedIds = new Set(this.savedBestStrategies.map((s) => s.strategyId));
    const nonBlacklisted = this.strategies.filter(
      (s) => !this.permanentlyBlacklistedIds.has(s.id)
    );
    if (!this.config.strategyFocusEnabled) {
      return nonBlacklisted;
    }
    return nonBlacklisted.filter((s) =>
      matchesStrategyFocus(s, this.config.strategyFocus, savedIds)
    );
  }

  public getSnapshot(): AiClSnapshot {
    const exec = this.resolveExecutionTarget();
    const records = Array.from(this.recordsMap.values());
    const startBalanceRef =
      this.sessionStartingBalance > 0 ? this.sessionStartingBalance : exec.balance;

    const eligible = this.getEligibleStrategies();
    const activeStrat =
      eligible.find((s) => s.id === this.activeStrategyId) ??
      this.strategies.find((s) => s.id === this.activeStrategyId) ??
      eligible[0] ??
      null;
    const activeKey =
      activeStrat && this.activeMarket ? `${activeStrat.id}::${this.activeMarket}` : null;
    const activeState = activeKey ? this.strategyStates.get(activeKey) ?? null : null;
    const activeRecoverability = activeStrat
      ? computeRecoverabilityPlan({
          balance: exec.balance,
          seriesStartBalance: activeState?.seriesStartBalance ?? exec.balance,
          family: activeStrat.family,
          config: this.config,
        })
      : null;

    const subscribedMarkets = this.getActiveSubscribedMarkets();
    const now = Date.now();
    const latestMarketQuotes: AiClSnapshot['latestMarketQuotes'] = {};
    for (const sym of subscribedMarkets) {
      const list = this.ticksByMarket.get(sym);
      const last = list?.[list.length - 1];
      if (last) {
        let conditionMet = false;
        let signalReason: string | undefined;
        let contractType: AiClContractType | undefined;
        let barrierOrDigit: number | null | undefined;
        if (activeStrat && list && list.length >= 20) {
          const st =
            this.strategyStates.get(`${activeStrat.id}::${sym}`) ??
            createInitialRuntimeState(activeStrat, sym, Math.max(20, exec.balance), this.config);
          const sig = evaluateStrategySignal({ strategy: activeStrat, state: st, ticks: list });
          conditionMet = sig.action === 'TRADE';
          signalReason = sig.reason;
          contractType = sig.contractType;
          barrierOrDigit = sig.barrierOrDigit;
        }
        latestMarketQuotes[sym] = {
          quote: last.quote,
          lastDigit: last.lastDigit,
          epoch: last.epoch,
          ageMs: Math.max(0, now - last.receivedAt),
          conditionMet,
          signalReason,
          contractType,
          barrierOrDigit,
        };
      }
    }

    const dailyLossUsedPct =
      startBalanceRef > 0 && this.sessionPnl < 0
        ? round2((Math.abs(this.sessionPnl) / startBalanceRef) * 100)
        : 0;

    const report = buildAiClReport({
      mode: exec.mode,
      activeStrategyId: this.activeStrategyId,
      activeMarket: this.activeMarket,
      activeState,
      activeRecoverability,
      balance: exec.balance,
      sessionStartingBalance: startBalanceRef,
      sessionPnl: this.sessionPnl,
      sessionMaxDrawdown: this.sessionMaxDrawdown,
      records,
      disqualified: this.disqualified,
      config: this.config,
    });

    return {
      running: this.running,
      pausedReason: this.pausedReason,
      config: this.config,
      mode: exec.mode,
      executionSource: exec.source,
      connected: exec.source !== 'DISCONNECTED',
      hasActiveAccount: exec.source !== 'DISCONNECTED',
      accountLoginId: exec.loginId,
      accountType: exec.accountType,
      balance: exec.balance,
      currency: exec.currency,
      sessionStartingBalance: startBalanceRef,
      sessionPnl: this.sessionPnl,
      sessionMaxDrawdown: this.sessionMaxDrawdown,
      dailyLossUsedPct,
      activeStrategyId: this.activeStrategyId,
      activeMarket: this.activeMarket,
      activeRecoverability,
      calibrationStatus: {
        enabled: exec.mode === 'DEMO' && this.config.demoCapitalTargetEnabled,
        phase: this.running ? this.calibrationPhase : 'IDLE',
        targetCapital: this.config.demoCapitalTarget,
        resetCount: this.calibrationResetCount,
        burnTradesCount: this.calibrationBurnTradesCount,
        lastMessage: this.calibrationLastMessage,
      },
      openTrade: this.openTrade,
      latestMarketQuotes,
      strategies: this.strategies,
      strategyStates: Object.fromEntries(this.strategyStates.entries()),
      records,
      savedBestStrategies: this.savedBestStrategies,
      disqualified: this.disqualified,
      permanentlyBlacklistedIds: Array.from(this.permanentlyBlacklistedIds),
      events: this.events,
      report,
    };
  }

  // ---------- Controls ----------

  public updateConfig(patch: Partial<AiClConfig>): AiClSnapshot {
    const prevSubKey = this.getActiveSubscribedMarkets().join(',');
    const prevTarget = this.config.demoCapitalTarget;
    const prevCalEnabled = this.config.demoCapitalTargetEnabled;
    const merged = sanitizeAiClConfig({
      ...this.config,
      ...patch,
    });
    this.config = merged;

    const eligible = this.getEligibleStrategies();
    const eligibleIds = new Set(eligible.map((s) => s.id));
    if (merged.strategyFocusEnabled && merged.pinnedStrategyId && !eligibleIds.has(merged.pinnedStrategyId)) {
      this.config = { ...this.config, pinnedStrategyId: null };
    }
    if (merged.strategyFocusEnabled && this.activeStrategyId && !eligibleIds.has(this.activeStrategyId)) {
      this.activeStrategyId = eligible[0]?.id ?? null;
    }

    if (
      merged.demoCapitalTarget !== prevTarget ||
      merged.demoCapitalTargetEnabled !== prevCalEnabled
    ) {
      const exec = this.resolveExecutionTarget();
      this.calibrationMaxBurnCap = 5000;
      this.burnToResetMode = false;
      if (exec.mode === 'DEMO' && merged.demoCapitalTargetEnabled) {
        if (Math.abs(exec.balance - merged.demoCapitalTarget) <= 0.34) {
          this.calibrationCycleCalibrated = true;
          this.calibrationPhase = this.running ? 'TESTING' : 'IDLE';
          this.calibrationLastMessage = `Balance $${exec.balance.toFixed(2)} matches target $${merged.demoCapitalTarget.toFixed(2)}.`;
        } else {
          this.calibrationCycleCalibrated = false;
          this.calibrationPhase =
            exec.balance < Math.max(PLATFORM_MIN_STAKE, merged.demoCapitalTarget - 0.34)
              ? 'RESETTING'
              : 'CALIBRATING';
          this.calibrationLastMessage = `Target capital set to $${merged.demoCapitalTarget.toFixed(2)} — ready to calibrate from $${exec.balance.toFixed(2)}.`;
        }
      } else {
        this.calibrationCycleCalibrated = false;
        this.calibrationPhase = this.running ? 'TESTING' : 'IDLE';
        this.calibrationLastMessage = null;
      }
    }

    const nextSubKey = this.getActiveSubscribedMarkets().join(',');
    if (nextSubKey !== prevSubKey) {
      this.ensureTickStreams(true).catch(() => {});
    }
    this.saveToDiskNow();
    this.emitNow();
    return this.getSnapshot();
  }

  public removeSavedBestStrategy(key: string): AiClSnapshot {
    this.savedBestStrategies = this.savedBestStrategies.filter((s) => s.key !== key);
    this.saveToDiskNow();
    this.emitNow();
    return this.getSnapshot();
  }

  public generateVariants(): AiClSnapshot {
    const before = this.strategies.length;
    this.strategies = generateExtraStrategyVariants({
      existingStrategies: this.strategies,
      blacklistedIds: this.permanentlyBlacklistedIds,
      cap: this.config.activeStrategyCap,
    });
    const added = this.strategies.length - before;
    this.pushEvent({
      event: 'STRATEGY_SWITCHED',
      strategy_id: this.activeStrategyId,
      market: this.activeMarket,
      contract_type: null,
      barrier_or_digit: null,
      stake: null,
      martingale_step: null,
      outcome: null,
      profit_loss: null,
      balance_after: this.resolveExecutionTarget().balance,
      reason:
        added > 0
          ? `Generated ${added} new strategy variants (active cap ${this.config.activeStrategyCap}).`
          : `Strategy library already at cap (${this.config.activeStrategyCap}).`,
    });
    this.saveToDiskNow();
    this.emitNow();
    return this.getSnapshot();
  }

  public async triggerManualDemoResetAndCalibrate(): Promise<AiClSnapshot> {
    const exec = this.resolveExecutionTarget();
    if (exec.source === 'DISCONNECTED' || exec.mode !== 'DEMO') {
      throw new Error('Connect an active Deriv Demo account to reset & calibrate.');
    }
    await this.performDemoResetAndSwitchStrategy(
      false,
      `Manual Demo Reset & Calibrate requested (target $${this.config.demoCapitalTarget.toFixed(2)})`
    );
    return this.getSnapshot();
  }

  public async start(): Promise<AiClSnapshot> {
    const exec = this.resolveExecutionTarget();
    if (exec.source === 'DISCONNECTED' || !exec.creds) {
      throw new Error('Connect an active Deriv account before starting AI.CL.');
    }
    await this.ensureTradeSocket(exec.creds);

    const refreshed = this.resolveExecutionTarget();
    if (this.sessionStartingBalance <= 0 || this.sessionPnl === 0) {
      this.sessionStartingBalance = Math.max(1, refreshed.balance);
    }
    this.running = true;
    this.pausedReason = null;
    this.consecutiveApiErrors = 0;
    this.nextRetryAllowedAt = 0;
    this.calibrationMaxBurnCap = 5000;
    this.burnToResetMode = false;

    if (refreshed.mode === 'DEMO' && this.config.demoCapitalTargetEnabled) {
      const target = this.config.demoCapitalTarget;
      if (Math.abs(refreshed.balance - target) <= 0.34) {
        this.calibrationCycleCalibrated = true;
        this.calibrationPhase = 'TESTING';
        this.calibrationLastMessage = `Testing on calibrated capital ($${refreshed.balance.toFixed(2)}).`;
      } else {
        this.calibrationCycleCalibrated = false;
        this.calibrationPhase =
          refreshed.balance < Math.max(PLATFORM_MIN_STAKE, target - 0.34)
            ? 'RESETTING'
            : 'CALIBRATING';
        this.calibrationLastMessage =
          this.calibrationPhase === 'RESETTING'
            ? `Balance $${refreshed.balance.toFixed(2)} < $${target.toFixed(2)} — resetting demo to $10,000.`
            : `Calibrating $${refreshed.balance.toFixed(2)} → $${target.toFixed(2)} via Rise/Fall (1 tick).`;
      }
    } else {
      this.calibrationCycleCalibrated = false;
      this.calibrationPhase = 'TESTING';
      this.calibrationLastMessage = null;
    }

    await this.ensureTickStreams(false);
    this.pushEvent({
      event: 'STRATEGY_SWITCHED',
      strategy_id: this.activeStrategyId,
      market: this.activeMarket,
      contract_type: null,
      barrier_or_digit: null,
      stake: null,
      martingale_step: null,
      outcome: null,
      profit_loss: null,
      balance_after: refreshed.balance,
      reason: `AI.CL autonomous engine started on active ${refreshed.accountType} account (${refreshed.loginId})${
        refreshed.mode === 'DEMO' && this.config.demoCapitalTargetEnabled
          ? ` · Testing capital target $${this.config.demoCapitalTarget.toFixed(2)} (endless auto-reset ON)`
          : ''
      }.`,
    });
    this.saveToDiskNow();
    this.emitNow();
    return this.getSnapshot();
  }

  public stop(reason = 'Stopped by user'): AiClSnapshot {
    this.running = false;
    this.pausedReason = reason;
    this.openTrade = null;
    this.dispatchInFlight = false;
    this.calibrationInFlight = false;
    this.calibrationPhase = 'IDLE';
    this.pushEvent({
      event: 'PAUSED',
      strategy_id: this.activeStrategyId,
      market: this.activeMarket,
      contract_type: null,
      barrier_or_digit: null,
      stake: null,
      martingale_step: null,
      outcome: null,
      profit_loss: null,
      balance_after: this.resolveExecutionTarget().balance,
      reason,
    });
    this.saveToDiskNow();
    this.emitNow();
    return this.getSnapshot();
  }

  /**
   * Resets session P&L and active testing records — NEVER clears permanent 3-strike blacklist!
   */
  public resetSession(): AiClSnapshot {
    this.running = false;
    this.pausedReason = null;
    this.openTrade = null;
    this.dispatchInFlight = false;
    this.calibrationInFlight = false;
    this.calibrationPhase = 'IDLE';
    this.calibrationCycleCalibrated = false;
    this.calibrationBurnTradesCount = 0;
    this.calibrationResetCount = 0;
    this.calibrationLastMessage = null;
    this.burnToResetMode = false;
    const exec = this.resolveExecutionTarget();
    this.sessionStartingBalance = exec.balance > 0 ? round2(exec.balance) : 0;
    this.sessionPnl = 0;
    this.sessionPeakEquity = 0;
    this.sessionMaxDrawdown = 0;
    this.strategyStates.clear();
    this.multiMarketRollups.clear();
    this.events = [];
    for (const [k, rec] of this.recordsMap.entries()) {
      if (rec.status !== 'DISQUALIFIED' && !this.permanentlyBlacklistedIds.has(rec.strategyId)) {
        this.recordsMap.delete(k);
      }
    }
    this.schedulerCursor = 0;
    this.saveToDiskNow();
    this.emitNow();
    return this.getSnapshot();
  }

  // ---------- Deriv Tick Stream ----------

  public async ensureTickStreams(forceReconnect = false): Promise<void> {
    const markets = this.getActiveSubscribedMarkets();
    const key = markets.join(',');
    if (!forceReconnect && this.tickWs?.isOpen() && this.subscribedMarketsKey === key) {
      return;
    }

    if (this.tickReconnectTimer) {
      clearTimeout(this.tickReconnectTimer);
      this.tickReconnectTimer = null;
    }
    if (this.tickKeepalive) {
      clearInterval(this.tickKeepalive);
      this.tickKeepalive = null;
    }
    if (this.tickWs) {
      await this.tickWs.close().catch(() => {});
      this.tickWs = null;
    }

    const hostCreds = this.getHostCredentials();
    const endpoints = resolveTpTTickEndpoints(hostCreds);
    const client = new AiClWsClient();
    let connected = false;

    for (const ep of endpoints) {
      try {
        await client.connect(ep.url, 15_000, ep.headers);
        connected = true;
        break;
      } catch {
        await client.close();
      }
    }
    if (!connected) {
      this.tickReconnectTimer = setTimeout(() => {
        this.ensureTickStreams(true).catch(() => {});
      }, 3000);
      return;
    }

    this.tickWs = client;
    this.subscribedMarketsKey = key;

    client.onMessage((msg) => {
      if (this.tickWs !== client) return;
      if (msg.msg_type === 'history' && msg.history && msg.echo_req?.ticks_history) {
        const sym = String(msg.echo_req.ticks_history);
        const prices: number[] = msg.history.prices ?? [];
        const times: number[] = msg.history.times ?? [];
        const now = Date.now();
        const pts: AiClTick[] = prices.map((p, idx) => {
          const quote = Number(p);
          return {
            epoch: Number(times[idx] ?? Math.floor(now / 1000)),
            quote,
            lastDigit: extractAiClLastDigit(quote, sym),
            receivedAt: now - (prices.length - idx) * 1000,
          };
        });
        this.ticksByMarket.set(sym, pts.slice(-250));
        this.scheduleEmit();
      } else if (msg.msg_type === 'tick' && msg.tick) {
        const sym = String(msg.tick.symbol);
        const quote = Number(msg.tick.quote);
        const epoch = Number(msg.tick.epoch ?? Math.floor(Date.now() / 1000));
        if (!Number.isFinite(quote)) return;
        const pt: AiClTick = {
          epoch,
          quote,
          lastDigit: extractAiClLastDigit(quote, sym),
          receivedAt: Date.now(),
        };
        const existing = this.ticksByMarket.get(sym) ?? [];
        const last = existing[existing.length - 1];
        if (!last || pt.epoch > last.epoch) {
          this.ticksByMarket.set(sym, [...existing, pt].slice(-250));
          this.onIncomingTick(sym, pt);
        }
      }
    });

    client.onClose((closedByCaller) => {
      if (closedByCaller || this.tickWs !== client) return;
      this.tickReconnectTimer = setTimeout(() => {
        this.ensureTickStreams(true).catch(() => {});
      }, 2000);
    });

    await Promise.allSettled(
      markets.map((sym) =>
        client.request(
          {
            ticks_history: sym,
            adjust_start_time: 1,
            count: 220,
            end: 'latest',
            style: 'ticks',
            subscribe: 1,
          },
          12_000
        )
      )
    );

    this.tickKeepalive = setInterval(() => {
      if (this.tickWs?.isOpen()) {
        this.tickWs.request({ ping: 1 }, 8_000).catch(() => {});
      }
    }, 20_000);
  }

  // ---------- Deriv Trading Socket ----------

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
      throw new Error(`Deriv PAT auth failed (${res.status})`);
    }
    const json: any = await res.json();
    if (!json?.data?.url) throw new Error('Deriv OTP missing WebSocket URL.');
    return json.data.url;
  }

  private async ensureTradeSocket(creds: AiClHostCredentials): Promise<AiClWsClient> {
    const key = `${creds.authMode}:${creds.appId}:${creds.accountId || ''}:${creds.token.slice(0, 8)}`;
    if (this.tradeWs?.isOpen() && this.tradeWsCredsKey === key) {
      return this.tradeWs;
    }

    if (this.tradeWs) {
      await this.tradeWs.close().catch(() => {});
      this.tradeWs = null;
    }

    const client = new AiClWsClient();
    if (creds.authMode === 'pat') {
      if (!creds.accountId) throw new Error('Account ID required for PAT connection.');
      const wsUrl = await this.getPatWsUrl(creds.accountId, creds.token, creds.appId || TPT_DATA_APP_ID);
      await client.connect(wsUrl, 15_000, { 'Deriv-App-ID': creds.appId || TPT_DATA_APP_ID });
      const bal = await client.request({ balance: 1, subscribe: 1 });
      if (bal.error) throw new Error(bal.error.message);
      this.tradeWsLoginId = String(bal.balance?.loginid || creds.accountId);
      this.tradeWsBalance = Number(bal.balance?.balance ?? 0);
      this.tradeWsCurrency = String(bal.balance?.currency || 'USD');
      this.tradeWsIsVirtual = Number(bal.balance?.is_virtual) === 1;
    } else {
      const wsUrl = `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(
        creds.appId || TPT_WS_DEFAULT_APP_ID
      )}`;
      await client.connect(wsUrl, 15_000);
      const auth = await client.request({ authorize: creds.token });
      if (auth.error) throw new Error(auth.error.message || 'Deriv token authorization failed.');
      this.tradeWsLoginId = String(auth.authorize?.loginid || '');
      this.tradeWsIsVirtual = Number(auth.authorize?.is_virtual) === 1;
      const bal = await client.request({ balance: 1, subscribe: 1 }).catch(() => null);
      this.tradeWsBalance = Number(bal?.balance?.balance ?? auth.authorize?.balance ?? 0);
      this.tradeWsCurrency = String(bal?.balance?.currency ?? auth.authorize?.currency ?? 'USD');
    }

    client.onMessage((msg) => {
      if (this.tradeWs !== client) return;
      if (msg.msg_type === 'balance' && msg.balance) {
        const b = Number(msg.balance.balance);
        if (Number.isFinite(b)) {
          this.tradeWsBalance = b;
          this.scheduleEmit();
        }
      }
    });

    this.tradeWs = client;
    this.tradeWsCredsKey = key;
    return client;
  }

  // ---------- Decision Loop & Execution ----------

  private getStrategyTotalTrades(strategyId: string): number {
    let total = 0;
    for (const r of this.recordsMap.values()) {
      if (r.strategyId === strategyId) total += r.tradesTotal;
    }
    return total;
  }

  private getStrategyBestScore(strategyId: string): {
    isRetesting: boolean;
    isSaved: boolean;
    winRate: number;
    score: number;
  } {
    const saved = this.savedBestStrategies.find((s) => s.strategyId === strategyId);
    const rollup = this.multiMarketRollups.get(`${strategyId}::MULTI`);
    let isRetesting = rollup?.retestStatus === 'RETESTING';
    let bestScore = rollup?.compositeScore ?? 0;
    let bestWr = rollup && rollup.tradesTotal > 0 ? (rollup.wins / rollup.tradesTotal) * 100 : 0;

    for (const r of this.recordsMap.values()) {
      if (r.strategyId !== strategyId || r.status === 'DISQUALIFIED') continue;
      if (r.retestStatus === 'RETESTING') isRetesting = true;
      if (r.compositeScore > bestScore) bestScore = r.compositeScore;
      if (r.tradesTotal > 0) {
        const wr = (r.wins / r.tradesTotal) * 100;
        if (wr > bestWr) bestWr = wr;
      }
    }

    return {
      isRetesting,
      isSaved: Boolean(saved),
      winRate: bestWr,
      score: bestScore,
    };
  }

  private pickCandidateForAllMarketsScan(triggerSymbol: string): {
    strategy: AiClStrategyDefinition;
    market: string;
  } | null {
    const activeStrategies = this.getEligibleStrategies();
    if (activeStrategies.length === 0) return null;

    const allMarkets = AICL_ALL_MARKETS.map((m) => m.symbol);
    const orderedMarkets = [
      triggerSymbol,
      ...allMarkets.filter((m) => m !== triggerSymbol),
    ];

    // 1) Never abandon an active mid-recovery chain on its market
    if (this.activeStrategyId && this.activeMarket) {
      const curStrat = activeStrategies.find((s) => s.id === this.activeStrategyId);
      if (curStrat) {
        const key = `${curStrat.id}::${this.activeMarket}`;
        const rec = this.recordsMap.get(key);
        const st = this.strategyStates.get(key);
        if (
          rec?.status !== 'DISQUALIFIED' &&
          (!st || st.cooldownRemainingTicks === 0) &&
          (st?.currentStep ?? 0) > 0
        ) {
          return { strategy: curStrat, market: this.activeMarket };
        }
      }
    }

    // 2) Order candidate strategies: Pinned -> Retesting -> Active Cycle -> Top/Least-Tested
    let orderedStrategies: AiClStrategyDefinition[] = [];
    if (this.config.pinnedStrategyId) {
      const pinned = activeStrategies.find((s) => s.id === this.config.pinnedStrategyId);
      if (pinned) orderedStrategies = [pinned];
    }

    if (orderedStrategies.length === 0) {
      const ranked = [...activeStrategies].sort((a, b) => {
        const sa = this.getStrategyBestScore(a.id);
        const sb = this.getStrategyBestScore(b.id);
        if (sa.isRetesting !== sb.isRetesting) return sa.isRetesting ? -1 : 1;

        const ta = this.getStrategyTotalTrades(a.id);
        const tb = this.getStrategyTotalTrades(b.id);
        const aIsCur = a.id === this.activeStrategyId;
        const bIsCur = b.id === this.activeStrategyId;
        if (aIsCur !== bIsCur) {
          const curSt = this.activeMarket
            ? this.strategyStates.get(`${this.activeStrategyId}::${this.activeMarket}`)
            : null;
          const inCycle =
            (curSt?.tradesInCurrentCycle ?? 0) % this.config.tradesPerRotation !== 0 ||
            (curSt?.tradesInCurrentCycle ?? 0) === 0;
          if (inCycle) return aIsCur ? -1 : 1;
        }

        // Encourage completing initial test / retest for promising >75% strategies before opening cold ones
        const aPromising = ta >= 10 && ta < this.config.minTradesBeforeRanking && sa.winRate > this.config.minSavedWinRatePct;
        const bPromising = tb >= 10 && tb < this.config.minTradesBeforeRanking && sb.winRate > this.config.minSavedWinRatePct;
        if (aPromising !== bPromising) return aPromising ? -1 : 1;

        if (sa.isSaved !== sb.isSaved) return sa.isSaved ? -1 : 1;
        if (ta !== tb) return ta - tb;
        return sb.score - sa.score;
      });
      orderedStrategies = ranked;
    }

    const nowMs = Date.now();
    const exec = this.resolveExecutionTarget();

    // Scan strategies against all available live markets and pick the first market whose conditions meet
    for (const strat of orderedStrategies) {
      const minHistory = Math.max(20, strat.rule.windowN);
      for (const mkt of orderedMarkets) {
        const key = `${strat.id}::${mkt}`;
        const rec = this.recordsMap.get(key);
        const st = this.strategyStates.get(key);
        if (rec?.status === 'DISQUALIFIED') continue;
        if (st && st.cooldownRemainingTicks > 0) continue;

        const ticks = this.ticksByMarket.get(mkt) ?? [];
        if (ticks.length < minHistory) continue;
        const latest = ticks[ticks.length - 1];
        if (!latest || nowMs - latest.receivedAt > this.config.maxTickAgeMs) continue;

        const evalState =
          st ?? createInitialRuntimeState(strat, mkt, Math.max(20, exec.balance), this.config);
        const sig = evaluateStrategySignal({ strategy: strat, state: evalState, ticks });
        if (sig.action === 'TRADE') {
          return { strategy: strat, market: mkt };
        }
      }
    }

    // Fallback to top candidate on triggerSymbol so pre-trade/wait message is accurate
    return orderedStrategies[0]
      ? { strategy: orderedStrategies[0], market: triggerSymbol }
      : null;
  }

  private pickNextCandidate(triggerSymbol?: string): {
    strategy: AiClStrategyDefinition;
    market: string;
  } | null {
    if (this.config.autoScanAllMarkets && triggerSymbol) {
      return this.pickCandidateForAllMarketsScan(triggerSymbol);
    }

    const markets = this.config.markets.length > 0 ? this.config.markets : ['R_100'];
    const activeStrategies = this.getEligibleStrategies();
    if (activeStrategies.length === 0) return null;

    // Check pinned strategy/market first if valid and not disqualified
    if (this.config.pinnedStrategyId) {
      const strat = activeStrategies.find((s) => s.id === this.config.pinnedStrategyId);
      if (strat) {
        const mkt =
          this.config.pinnedMarket && markets.includes(this.config.pinnedMarket)
            ? this.config.pinnedMarket
            : this.activeMarket && markets.includes(this.activeMarket)
            ? this.activeMarket
            : markets[0];
        const key = `${strat.id}::${mkt}`;
        const st = this.strategyStates.get(key);
        const rec = this.recordsMap.get(key);
        if ((!st || st.cooldownRemainingTicks === 0) && rec?.status !== 'DISQUALIFIED') {
          return { strategy: strat, market: mkt };
        }
      }
    }

    // Check if current active pair still has cycle trades remaining or is mid-martingale recovery
    if (this.activeStrategyId && this.activeMarket) {
      const curStrat = activeStrategies.find((s) => s.id === this.activeStrategyId);
      const allowedMarkets = this.config.pinnedMarket ? [this.config.pinnedMarket] : markets;
      if (curStrat && allowedMarkets.includes(this.activeMarket)) {
        const key = `${curStrat.id}::${this.activeMarket}`;
        const rec = this.recordsMap.get(key);
        const st = this.strategyStates.get(key);
        if (rec?.status !== 'DISQUALIFIED') {
          const inRecovery = (st?.currentStep ?? 0) > 0;
          const notDoneCycle =
            (st?.tradesInCurrentCycle ?? 0) % this.config.tradesPerRotation !== 0 ||
            (st?.tradesInCurrentCycle ?? 0) === 0;
          if ((!st || st.cooldownRemainingTicks === 0) && (inRecovery || notDoneCycle)) {
            return { strategy: curStrat, market: this.activeMarket };
          }
        }
      }
    }

    const targetMarkets =
      this.config.pinnedMarket && markets.includes(this.config.pinnedMarket)
        ? [this.config.pinnedMarket]
        : markets;

    // Prioritize RETESTING pairs, then promising pairs, then fewest-trades round-robin
    const pairs: Array<{
      strategy: AiClStrategyDefinition;
      market: string;
      trades: number;
      isRetesting: boolean;
      isPromising: boolean;
    }> = [];
    for (const s of activeStrategies) {
      for (const m of targetMarkets) {
        const key = `${s.id}::${m}`;
        const rec = this.recordsMap.get(key);
        const st = this.strategyStates.get(key);
        if (rec?.status === 'DISQUALIFIED') continue;
        if (st && st.cooldownRemainingTicks > 0) continue;
        const trades = rec?.tradesTotal ?? 0;
        const wr = trades > 0 ? ((rec?.wins ?? 0) / trades) * 100 : 0;
        pairs.push({
          strategy: s,
          market: m,
          trades,
          isRetesting: rec?.retestStatus === 'RETESTING',
          isPromising:
            trades >= 10 &&
            trades < this.config.minTradesBeforeRanking &&
            wr > this.config.minSavedWinRatePct &&
            (rec?.stoplossHits ?? 0) <= 1,
        });
      }
    }
    if (pairs.length === 0) return null;

    const retesting = pairs.filter((p) => p.isRetesting);
    if (retesting.length > 0) {
      return { strategy: retesting[0].strategy, market: retesting[0].market };
    }

    const promising = pairs.filter((p) => p.isPromising).sort((a, b) => b.trades - a.trades);
    if (promising.length > 0) {
      return { strategy: promising[0].strategy, market: promising[0].market };
    }

    pairs.sort((a, b) => a.trades - b.trades);
    const minTrades = pairs[0].trades;
    const tied = pairs.filter((p) => p.trades === minTrades);
    const picked = tied[this.schedulerCursor % tied.length];
    this.schedulerCursor++;
    return { strategy: picked.strategy, market: picked.market };
  }

  private pickDifferentStrategyId(excludeId: string | null): string | null {
    let eligible = this.getEligibleStrategies();
    if (eligible.length === 0) {
      this.strategies = generateExtraStrategyVariants({
        existingStrategies: this.strategies,
        blacklistedIds: this.permanentlyBlacklistedIds,
        cap: Math.max(this.config.activeStrategyCap, this.strategies.length + 15),
      });
      eligible = this.getEligibleStrategies();
    }
    if (eligible.length === 0 && this.config.strategyFocusEnabled) {
      // Fallback within non-blacklisted pool if focus ran completely empty
      const nonBlacklisted = this.strategies.filter(
        (s) => !this.permanentlyBlacklistedIds.has(s.id)
      );
      if (nonBlacklisted.length > 0) {
        eligible = nonBlacklisted;
      }
    }
    if (eligible.length === 0) return null;
    if (eligible.length === 1) return eligible[0].id;
    const currentIdx = excludeId ? eligible.findIndex((s) => s.id === excludeId) : -1;
    const offset = (this.schedulerCursor % Math.max(1, eligible.length - 1)) + 1;
    const nextIdx =
      currentIdx >= 0
        ? (currentIdx + offset) % eligible.length
        : this.schedulerCursor % eligible.length;
    const picked = eligible[nextIdx];
    return picked.id === excludeId ? eligible[(nextIdx + 1) % eligible.length].id : picked.id;
  }

  private pickCalibrationMarket(triggerSymbol?: string): { market: string; tick: AiClTick } | null {
    const preferred = [
      'R_100',
      '1HZ100V',
      'R_50',
      'R_75',
      'R_25',
      'R_10',
      ...(triggerSymbol ? [triggerSymbol] : []),
      ...this.getActiveSubscribedMarkets(),
    ];
    const now = Date.now();
    for (const sym of preferred) {
      const list = this.ticksByMarket.get(sym);
      const last = list?.[list.length - 1];
      if (last && now - last.receivedAt <= this.config.maxTickAgeMs) {
        return { market: sym, tick: last };
      }
    }
    for (const [sym, list] of this.ticksByMarket.entries()) {
      const last = list[list.length - 1];
      if (last) return { market: sym, tick: last };
    }
    return null;
  }

  private async performDemoResetAndSwitchStrategy(
    rotateStrategy: boolean,
    reason: string
  ): Promise<void> {
    if (this.calibrationInFlight) return;
    const exec = this.resolveExecutionTarget();
    if (exec.mode !== 'DEMO' || exec.source === 'DISCONNECTED') return;

    this.calibrationInFlight = true;
    this.calibrationPhase = 'RESETTING';
    this.calibrationLastMessage = reason;
    this.emitNow();

    try {
      let nextStrategyId = this.activeStrategyId;
      if (rotateStrategy) {
        if (this.config.pinnedStrategyId) {
          this.config = { ...this.config, pinnedStrategyId: null };
        }
        nextStrategyId = this.pickDifferentStrategyId(this.activeStrategyId);
        this.activeStrategyId = nextStrategyId;
        this.schedulerCursor++;
      }

      if (!this.resetHostDemoAccount) {
        throw new Error('Demo reset handler is not configured.');
      }

      const res = await this.resetHostDemoAccount();
      const newBal = round2(res.balance);
      this.tradeWsBalance = newBal;
      this.calibrationResetCount++;
      this.calibrationCycleCalibrated = false;
      this.calibrationMaxBurnCap = 5000;
      this.burnToResetMode = false;
      this.strategyStates.clear();
      this.sessionStartingBalance = newBal;
      this.sessionPnl = 0;
      this.sessionPeakEquity = 0;
      this.sessionMaxDrawdown = 0;
      this.consecutiveApiErrors = 0;
      this.nextRetryAllowedAt = 0;
      this.calibrationPhase =
        newBal > this.config.demoCapitalTarget + 0.34 ? 'CALIBRATING' : 'TESTING';
      this.calibrationLastMessage = `Demo reset #${this.calibrationResetCount} ($${newBal.toFixed(
        2
      )}) · Target $${this.config.demoCapitalTarget.toFixed(2)}${
        rotateStrategy && nextStrategyId ? ` · Next strategy: ${nextStrategyId}` : ''
      }`;

      this.pushEvent({
        event: 'ACCOUNT_RESET',
        strategy_id: nextStrategyId,
        market: this.activeMarket,
        contract_type: null,
        barrier_or_digit: null,
        stake: null,
        martingale_step: 0,
        outcome: null,
        profit_loss: null,
        balance_after: newBal,
        reason: `${reason} → Demo reset to $${newBal.toFixed(2)}${
          rotateStrategy && nextStrategyId ? ` · Switched strategy to ${nextStrategyId}` : ''
        }.`,
      });
      this.saveToDiskNow();
      this.emitNow();
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : String(err);
      const curBal = this.resolveExecutionTarget().balance;
      if (curBal > this.config.demoCapitalTarget + 0.34) {
        this.calibrationCycleCalibrated = false;
        this.calibrationPhase = 'CALIBRATING';
        this.calibrationLastMessage = `Deriv skipped reset at $${curBal.toFixed(
          2
        )} (${msg}) — continuing Rise/Fall burn to $${this.config.demoCapitalTarget.toFixed(2)}.`;
      } else if (curBal > 950) {
        this.burnToResetMode = true;
        this.calibrationCycleCalibrated = false;
        this.calibrationPhase = 'CALIBRATING';
        this.calibrationLastMessage = `Lowering $${curBal.toFixed(
          2
        )} below $1,000 so Deriv accepts demo reset.`;
      } else {
        this.nextRetryAllowedAt = Date.now() + 3_000;
        this.calibrationLastMessage = `Demo reset retry scheduled: ${msg}`;
      }
      this.pushEvent({
        event: 'ERROR',
        strategy_id: this.activeStrategyId,
        market: this.activeMarket,
        contract_type: null,
        barrier_or_digit: null,
        stake: null,
        martingale_step: 0,
        outcome: null,
        profit_loss: null,
        balance_after: curBal,
        reason: `Demo reset note: ${msg}`,
      });
      this.emitNow();
    } finally {
      this.calibrationInFlight = false;
    }
  }

  private async executeCalibrationBurnTrade(
    exec: ReturnType<AiClBotEngine['resolveExecutionTarget']>,
    burnStake: number,
    triggerSymbol: string,
    triggerTick: AiClTick
  ): Promise<void> {
    if (!this.running || this.dispatchInFlight || this.calibrationInFlight) return;
    const picked = this.pickCalibrationMarket(triggerSymbol);
    const market = picked?.market ?? triggerSymbol;
    const entryTick = picked?.tick ?? triggerTick;
    const contractType: AiClContractType = this.calibrationBurnDirection;
    this.calibrationBurnDirection = contractType === 'CALL' ? 'PUT' : 'CALL';

    this.dispatchInFlight = true;
    this.calibrationPhase = 'CALIBRATING';
    const tradeId = crypto.randomUUID();
    const openedAt = new Date().toISOString();

    try {
      if (exec.source === 'DISCONNECTED' || !exec.creds || exec.mode !== 'DEMO') {
        return;
      }
      const ws = await this.ensureTradeSocket(exec.creds);
      const isPat = exec.creds.authMode === 'pat';
      const proposalReq: Record<string, unknown> = {
        proposal: 1,
        amount: burnStake,
        basis: 'stake',
        contract_type: contractType,
        currency: exec.currency,
        duration: 1,
        duration_unit: 't',
        [isPat ? 'underlying_symbol' : 'symbol']: market,
      };
      const propRes = await ws.request(proposalReq, 8_000);
      if (propRes?.error) {
        throw new Error(propRes.error.message || 'Deriv calibration proposal rejected.');
      }
      const proposalId = propRes?.proposal?.id;
      if (!proposalId) throw new Error('Deriv calibration proposal ID missing.');

      const buyRes = await ws.request(
        {
          buy: proposalId,
          price: Math.max(burnStake * 2, Number(propRes.proposal?.ask_price ?? burnStake) + 5),
        },
        8_000
      );
      if (buyRes?.error) {
        throw new Error(buyRes.error.message || 'Deriv calibration buy failed.');
      }
      const buy = buyRes?.buy;
      const contractId = String(buy?.contract_id || '');
      if (!contractId) throw new Error('Deriv calibration contract ID missing.');

      const buyPrice = round2(Number(buy.buy_price ?? burnStake));
      if (typeof buy.balance_after === 'number') {
        this.tradeWsBalance = round2(Number(buy.balance_after));
      }

      const initialEntrySpot = Number.isFinite(Number(buy.spot))
        ? Number(buy.spot)
        : entryTick.quote;
      const initialEntryDigit = extractAiClLastDigit(initialEntrySpot, market);

      this.openTrade = {
        tradeId,
        contractId,
        strategyId: 'CALIBRATION',
        market,
        contractType,
        barrierOrDigit: null,
        stake: buyPrice,
        martingaleStep: 0,
        mode: 'DEMO',
        executionSource: 'DERIV_ACTIVE_DEMO',
        accountLoginId: exec.loginId,
        entrySpot: initialEntrySpot,
        entryDigit: initialEntryDigit,
        openedAt,
      };
      this.calibrationLastMessage = `Placed ${
        contractType === 'CALL' ? 'Rise' : 'Fall'
      } $${buyPrice.toFixed(2)} (1 tick) on ${market} to reach $${this.config.demoCapitalTarget.toFixed(
        2
      )}`;
      this.emitNow();

      const settled = await this.waitForDerivContractSettlement(ws, contractId);
      this.openTrade = null;
      this.consecutiveApiErrors = 0;

      const expectedBal = round2(exec.balance + settled.profit);
      let balanceAfter = expectedBal;
      const balCheck = await ws.request({ balance: 1 }, 4_000).catch(() => null);
      if (balCheck && !balCheck.error && Number.isFinite(Number(balCheck.balance?.balance))) {
        balanceAfter = round2(Number(balCheck.balance.balance));
      }
      this.tradeWsBalance = balanceAfter;
      const won = settled.profit > 0;
      const finalEntrySpot = settled.entrySpot ?? initialEntrySpot;
      const finalExitSpot = settled.exitSpot ?? null;
      const finalEntryDigit = extractAiClLastDigit(finalEntrySpot, market);
      const finalExitDigit =
        finalExitSpot !== null ? extractAiClLastDigit(finalExitSpot, market) : null;

      this.calibrationBurnTradesCount++;

      this.pushEvent({
        event: 'CALIBRATION_TRADE',
        strategy_id: 'CALIBRATION',
        market,
        contract_id: contractId,
        contract_type: contractType,
        barrier_or_digit: null,
        stake: buyPrice,
        martingale_step: 0,
        entry_spot: finalEntrySpot,
        exit_spot: finalExitSpot,
        entry_digit: finalEntryDigit,
        exit_digit: finalExitDigit,
        outcome: won ? 'WIN' : 'LOSS',
        profit_loss: round2(settled.profit),
        payout: settled.payout,
        balance_after: balanceAfter,
        reason: won
          ? `Calibration ${contractType === 'CALL' ? 'Rise' : 'Fall'} $${buyPrice.toFixed(
              2
            )} WON (+$${settled.profit.toFixed(2)} → $${balanceAfter.toFixed(
              2
            )}) — resetting demo & retrying.`
          : `Calibration ${contractType === 'CALL' ? 'Rise' : 'Fall'} $${buyPrice.toFixed(
              2
            )} LOST (-$${buyPrice.toFixed(2)} → $${balanceAfter.toFixed(2)}) [target $${this.config.demoCapitalTarget.toFixed(
              2
            )}].`,
      });

      if (won) {
        this.calibrationCycleCalibrated = false;
        this.calibrationLastMessage = `Calibration $${buyPrice.toFixed(
          2
        )} WON — resetting demo account to retry.`;
        this.dispatchInFlight = false;
        await this.performDemoResetAndSwitchStrategy(
          false,
          `Calibration $${buyPrice.toFixed(2)} ${contractType} WON`
        );
      } else if (this.burnToResetMode) {
        if (balanceAfter <= 950) {
          this.burnToResetMode = false;
          this.dispatchInFlight = false;
          await this.performDemoResetAndSwitchStrategy(
            false,
            `Balance lowered to $${balanceAfter.toFixed(2)} — resetting demo to $10,000.`
          );
        }
      } else if (Math.abs(balanceAfter - this.config.demoCapitalTarget) <= 0.34) {
        this.calibrationCycleCalibrated = true;
        this.calibrationPhase = 'TESTING';
        this.calibrationMaxBurnCap = 5000;
        this.strategyStates.clear();
        this.sessionStartingBalance = balanceAfter;
        this.sessionPnl = 0;
        this.sessionPeakEquity = 0;
        this.sessionMaxDrawdown = 0;
        this.calibrationLastMessage = `Calibrated to $${balanceAfter.toFixed(
          2
        )} — testing strategies.`;
        this.pushEvent({
          event: 'ACCOUNT_RESET',
          strategy_id: this.activeStrategyId,
          market: this.activeMarket,
          contract_type: null,
          barrier_or_digit: null,
          stake: null,
          martingale_step: 0,
          outcome: null,
          profit_loss: null,
          balance_after: balanceAfter,
          reason: `Capital calibrated to $${balanceAfter.toFixed(
            2
          )} (target $${this.config.demoCapitalTarget.toFixed(2)}). Starting strategy testing.`,
        });
      } else {
        this.calibrationLastMessage = `Burned $${buyPrice.toFixed(2)} → $${balanceAfter.toFixed(
          2
        )} remaining (target $${this.config.demoCapitalTarget.toFixed(2)}).`;
      }

      this.saveToDiskNow();
      this.emitNow();
    } catch (err: any) {
      this.openTrade = null;
      const msg = err instanceof Error ? err.message : String(err);
      if (/maximum|exceed|payout|stake/i.test(msg)) {
        this.calibrationMaxBurnCap = Math.max(500, Math.floor(this.calibrationMaxBurnCap / 2));
      }
      this.nextRetryAllowedAt = Date.now() + 2_000;
      this.calibrationLastMessage = `Calibration trade retry (${msg})`;
      this.pushEvent({
        event: 'ERROR',
        strategy_id: 'CALIBRATION',
        market,
        contract_type: contractType,
        barrier_or_digit: null,
        stake: burnStake,
        martingale_step: 0,
        outcome: null,
        profit_loss: null,
        balance_after: this.resolveExecutionTarget().balance,
        reason: `Calibration trade error (retrying): ${msg}`,
      });
      this.emitNow();
    } finally {
      this.dispatchInFlight = false;
    }
  }

  private onIncomingTick(symbol: string, tick: AiClTick): void {
    // Tick down cooldowns for strategies bound to this market
    for (const [k, st] of this.strategyStates.entries()) {
      if (st.market === symbol && st.cooldownRemainingTicks > 0) {
        this.strategyStates.set(k, {
          ...st,
          cooldownRemainingTicks: st.cooldownRemainingTicks - 1,
        });
      }
    }

    if (
      !this.running ||
      this.openTrade !== null ||
      this.dispatchInFlight ||
      this.calibrationInFlight
    ) {
      this.scheduleEmit();
      return;
    }

    if (Date.now() < this.nextRetryAllowedAt) {
      return;
    }

    void this.evaluateAndMaybeTrade(symbol, tick);
  }

  private async evaluateAndMaybeTrade(triggerSymbol: string, triggerTick: AiClTick): Promise<void> {
    if (
      !this.running ||
      this.openTrade !== null ||
      this.dispatchInFlight ||
      this.calibrationInFlight
    ) {
      return;
    }

    const exec = this.resolveExecutionTarget();
    if (exec.source === 'DISCONNECTED' || !exec.creds) {
      this.stop('Paused: active Deriv account disconnected.');
      return;
    }

    const endlessLoopActive =
      exec.mode === 'DEMO' && this.config.demoCapitalTargetEnabled;

    // 1) Demo Capital Calibration Gate ($5,000 -> remaining excess -> exact targetCapital)
    if (endlessLoopActive) {
      if (this.burnToResetMode) {
        if (exec.balance <= 950) {
          this.burnToResetMode = false;
          await this.performDemoResetAndSwitchStrategy(
            false,
            `Balance lowered to $${exec.balance.toFixed(2)} — resetting demo to $10,000.`
          );
          return;
        }
        const burn = Math.min(
          this.calibrationMaxBurnCap,
          Math.max(1, round2(exec.balance - 500))
        );
        await this.executeCalibrationBurnTrade(exec, burn, triggerSymbol, triggerTick);
        return;
      }

      const cal = evaluateCalibrationNeed({
        mode: exec.mode,
        balance: exec.balance,
        targetCapital: this.config.demoCapitalTarget,
        enabled: this.config.demoCapitalTargetEnabled,
        cycleCalibrated: this.calibrationCycleCalibrated,
        burnCap: this.calibrationMaxBurnCap,
      });

      if (cal.phase === 'RESET_REQUIRED') {
        await this.performDemoResetAndSwitchStrategy(true, cal.reason);
        return;
      }
      if (cal.phase === 'BURN_TRADE' && cal.burnStake !== null) {
        this.calibrationLastMessage = cal.reason;
        await this.executeCalibrationBurnTrade(exec, cal.burnStake, triggerSymbol, triggerTick);
        return;
      }
      if (cal.phase === 'READY' && !this.calibrationCycleCalibrated) {
        this.calibrationCycleCalibrated = true;
        this.calibrationPhase = 'TESTING';
        this.calibrationMaxBurnCap = 5000;
        this.strategyStates.clear();
        this.sessionStartingBalance = round2(exec.balance);
        this.sessionPnl = 0;
        this.sessionPeakEquity = 0;
        this.sessionMaxDrawdown = 0;
        this.calibrationLastMessage = cal.reason;
        this.saveToDiskNow();
        this.emitNow();
      } else {
        this.calibrationPhase = 'TESTING';
      }
    }

    let candidate = this.pickNextCandidate(triggerSymbol);
    if (!candidate && endlessLoopActive) {
      // Never let all-cooldown or exhausted strategy focus stall the endless loop
      for (const [k, st] of this.strategyStates.entries()) {
        if (st.cooldownRemainingTicks > 0) {
          this.strategyStates.set(k, { ...st, cooldownRemainingTicks: 0 });
        }
      }
      candidate = this.pickNextCandidate(triggerSymbol);
      if (!candidate) {
        this.strategies = generateExtraStrategyVariants({
          existingStrategies: this.strategies,
          blacklistedIds: this.permanentlyBlacklistedIds,
          cap: Math.max(this.config.activeStrategyCap, this.strategies.length + 15),
        });
        candidate = this.pickNextCandidate(triggerSymbol);
      }
    }
    if (!candidate) {
      const waitReason =
        this.config.strategyFocusEnabled && this.config.strategyFocus === 'SAVED_BEST'
          ? 'Strategy Focus is set to Saved (>75%), but no verified strategies are saved yet.'
          : 'All active strategies in cooldown or disqualified.';
      this.pushWaitThrottled(null, triggerSymbol, waitReason);
      return;
    }

    if (!this.config.autoScanAllMarkets && candidate.market !== triggerSymbol) {
      const ticks = this.ticksByMarket.get(candidate.market) ?? [];
      if (ticks.length === 0) return;
      if (
        this.activeStrategyId === candidate.strategy.id &&
        this.activeMarket === candidate.market
      ) {
        return;
      }
    }

    const { strategy, market } = candidate;
    if (this.activeStrategyId !== strategy.id || this.activeMarket !== market) {
      const prev = this.activeStrategyId ? `${this.activeStrategyId}@${this.activeMarket}` : 'none';
      this.activeStrategyId = strategy.id;
      this.activeMarket = market;
      this.pushEvent({
        event: 'STRATEGY_SWITCHED',
        strategy_id: strategy.id,
        market,
        contract_type: strategy.defaultContractType,
        barrier_or_digit: null,
        stake: null,
        martingale_step: 0,
        outcome: null,
        profit_loss: null,
        balance_after: exec.balance,
        reason: `Switched active strategy from ${prev} to ${strategy.id} on ${market}.`,
      });
    }

    const record = this.getOrCreateRecord(strategy, market);
    let state = this.getOrCreateRuntimeState(strategy, market, exec.balance);
    const ticks = this.ticksByMarket.get(market) ?? [];

    const plan = computeRecoverabilityPlan({
      balance: exec.balance,
      seriesStartBalance: state.currentStep === 0 ? exec.balance : state.seriesStartBalance,
      family: strategy.family,
      config: this.config,
    });
    if (!plan.canTrade) {
      if (endlessLoopActive) {
        await this.performDemoResetAndSwitchStrategy(
          true,
          `Account blown ($${exec.balance.toFixed(2)}): ${
            plan.reason || 'Cannot cover minimum stake'
          }`
        );
        return;
      }
      this.stop(`Paused: ${plan.reason || 'Insufficient balance for minimum recoverable chain.'}`);
      return;
    }

    const stakeToUse =
      state.currentStep === 0
        ? plan.baseStake
        : round2(state.currentStake);

    const safety = runPreTradeSafetyChecks({
      mode: exec.mode,
      strategy,
      record,
      state,
      stake: stakeToUse,
      balance: exec.balance,
      sessionStartingBalance:
        this.sessionStartingBalance > 0 ? this.sessionStartingBalance : exec.balance,
      sessionPnl: this.sessionPnl,
      ticks,
      nowMs: Date.now(),
      blacklistedIds: this.permanentlyBlacklistedIds,
      config: this.config,
      hasActiveAccount: true,
    });

    if (!safety.allowed) {
      if (safety.eventType === 'PAUSED') {
        if (
          shouldTreatAsBlownDemoAccount({
            mode: exec.mode,
            enabled: this.config.demoCapitalTargetEnabled,
            balance: exec.balance,
            plan,
            safetyResult: safety,
          })
        ) {
          await this.performDemoResetAndSwitchStrategy(true, safety.reason);
          return;
        }
        this.stop(safety.reason);
      } else if (safety.eventType === 'CHAIN_ABORTED') {
        // Reset blown/oversized martingale chain cleanly instead of stalling
        if (endlessLoopActive && (exec.balance < PLATFORM_MIN_STAKE || plan.baseStake > exec.balance)) {
          await this.performDemoResetAndSwitchStrategy(true, safety.reason);
          return;
        }
        const resetState: AiClStrategyRuntimeState = {
          ...state,
          currentStep: 0,
          currentStake: plan.baseStake,
          seriesStartBalance: exec.balance,
          seriesCumulativeLoss: 0,
          cooldownRemainingTicks: endlessLoopActive ? 0 : this.config.cooldownTicksAfterAbort,
        };
        this.strategyStates.set(`${strategy.id}::${market}`, resetState);
        this.pushEvent({
          event: 'CHAIN_ABORTED',
          strategy_id: strategy.id,
          market,
          contract_type: strategy.defaultContractType,
          barrier_or_digit: null,
          stake: stakeToUse,
          martingale_step: state.currentStep,
          outcome: null,
          profit_loss: null,
          balance_after: exec.balance,
          reason: `${safety.reason} — reset martingale chain and switching strategy.`,
        });
        this.activeStrategyId = this.pickDifferentStrategyId(strategy.id);
        this.schedulerCursor++;
      } else if (safety.eventType === 'STRATEGY_DISQUALIFIED') {
        this.permanentlyBlacklistedIds.add(strategy.id);
        this.pushEvent({
          event: 'STRATEGY_DISQUALIFIED',
          strategy_id: strategy.id,
          market,
          contract_type: null,
          barrier_or_digit: null,
          stake: null,
          martingale_step: state.currentStep,
          outcome: null,
          profit_loss: null,
          balance_after: exec.balance,
          reason: safety.reason,
        });
        this.activeStrategyId = null;
      } else {
        this.pushWaitThrottled(strategy.id, market, safety.reason);
      }
      this.scheduleEmit();
      return;
    }

    const signal = evaluateStrategySignal({ strategy, state, ticks });
    if (signal.nextStatePatch) {
      state = { ...state, ...signal.nextStatePatch };
      this.strategyStates.set(`${strategy.id}::${market}`, state);
    }

    if (signal.action === 'WAIT') {
      this.pushWaitThrottled(strategy.id, market, signal.reason);
      this.scheduleEmit();
      return;
    }

    const latestTick = ticks[ticks.length - 1] ?? triggerTick;
    await this.executeTrade({
      exec,
      strategy,
      market,
      state,
      contractType: signal.contractType,
      barrierOrDigit: signal.barrierOrDigit,
      stake: stakeToUse,
      signalReason: signal.reason,
      entryTick: latestTick,
    });
  }

  private pushWaitThrottled(strategyId: string | null, market: string | null, reason: string): void {
    const key = `${strategyId ?? '-'}:${market ?? '-'}:${reason}`;
    const now = Date.now();
    if (key === this.lastWaitLogKey && now - this.lastWaitLogAt < 12_000) return;
    this.lastWaitLogKey = key;
    this.lastWaitLogAt = now;
    this.pushEvent({
      event: 'WAIT',
      strategy_id: strategyId,
      market,
      contract_type: null,
      barrier_or_digit: null,
      stake: null,
      martingale_step: null,
      outcome: null,
      profit_loss: null,
      balance_after: this.resolveExecutionTarget().balance,
      reason,
    });
  }

  private async executeTrade(params: {
    exec: ReturnType<AiClBotEngine['resolveExecutionTarget']>;
    strategy: AiClStrategyDefinition;
    market: string;
    state: AiClStrategyRuntimeState;
    contractType: AiClContractType;
    barrierOrDigit: number | null;
    stake: number;
    signalReason: string;
    entryTick: AiClTick;
  }): Promise<void> {
    const {
      exec,
      strategy,
      market,
      state,
      contractType,
      barrierOrDigit,
      stake,
      signalReason,
      entryTick,
    } = params;

    this.dispatchInFlight = true;
    const tradeId = crypto.randomUUID();
    const openedAt = new Date().toISOString();

    try {
      if (exec.source === 'DISCONNECTED' || !exec.creds) {
        throw new Error('Active Deriv account disconnected.');
      }

      // Execute strictly on the active connected Deriv account
      const ws = await this.ensureTradeSocket(exec.creds);
      const isPat = exec.creds.authMode === 'pat';
      const proposalReq: Record<string, unknown> = {
        proposal: 1,
        amount: stake,
        basis: 'stake',
        contract_type: contractType,
        currency: exec.currency,
        duration: 1,
        duration_unit: 't',
        [isPat ? 'underlying_symbol' : 'symbol']: market,
      };
      if (
        (contractType === 'DIGITOVER' ||
          contractType === 'DIGITUNDER' ||
          contractType === 'DIGITDIFF') &&
        barrierOrDigit !== null
      ) {
        proposalReq.barrier = String(barrierOrDigit);
      }

      const propRes = await ws.request(proposalReq, 8_000);
      if (propRes?.error) {
        throw new Error(propRes.error.message || 'Deriv proposal rejected.');
      }
      const proposalId = propRes?.proposal?.id;
      if (!proposalId) throw new Error('Deriv proposal ID missing.');

      const buyRes = await ws.request(
        {
          buy: proposalId,
          price: Math.max(stake * 2, Number(propRes.proposal?.ask_price ?? stake) + 5),
        },
        8_000
      );
      if (buyRes?.error) {
        throw new Error(buyRes.error.message || 'Deriv contract buy failed.');
      }
      const buy = buyRes?.buy;
      const contractId = String(buy?.contract_id || '');
      if (!contractId) throw new Error('Deriv contract ID missing.');

      const buyPrice = round2(Number(buy.buy_price ?? stake));
      if (typeof buy.balance_after === 'number') {
        this.tradeWsBalance = round2(Number(buy.balance_after));
      }

      const initialEntrySpot = Number.isFinite(Number(buy.spot))
        ? Number(buy.spot)
        : entryTick.quote;
      const initialEntryDigit = extractAiClLastDigit(initialEntrySpot, market);

      this.openTrade = {
        tradeId,
        contractId,
        strategyId: strategy.id,
        market,
        contractType,
        barrierOrDigit,
        stake: buyPrice,
        martingaleStep: state.currentStep,
        mode: exec.mode,
        executionSource: exec.source,
        accountLoginId: exec.loginId,
        entrySpot: initialEntrySpot,
        entryDigit: initialEntryDigit,
        openedAt,
      };

      this.pushEvent({
        event: 'TRADE_PLACED',
        strategy_id: strategy.id,
        market,
        contract_id: contractId,
        contract_type: contractType,
        barrier_or_digit: barrierOrDigit,
        stake: buyPrice,
        martingale_step: state.currentStep,
        entry_spot: initialEntrySpot,
        entry_digit: initialEntryDigit,
        exit_spot: null,
        exit_digit: null,
        outcome: null,
        profit_loss: null,
        payout: Number.isFinite(Number(buy.payout)) ? round2(Number(buy.payout)) : null,
        balance_after: this.tradeWsBalance ?? exec.balance,
        reason: `${signalReason} [Contract ${contractId} · Entry ${formatAiClSpot(initialEntrySpot, market)} (d${initialEntryDigit})]`,
      });
      this.emitNow();

      // Wait for proposal_open_contract settlement
      const settled = await this.waitForDerivContractSettlement(ws, contractId);
      const expectedBal = round2(exec.balance + settled.profit);
      let balanceAfter = expectedBal;
      const balCheck = await ws.request({ balance: 1 }, 4_000).catch(() => null);
      if (balCheck && !balCheck.error && Number.isFinite(Number(balCheck.balance?.balance))) {
        balanceAfter = round2(Number(balCheck.balance.balance));
      }
      this.tradeWsBalance = balanceAfter;

      const finalEntrySpot = settled.entrySpot ?? initialEntrySpot;
      const finalExitSpot = settled.exitSpot ?? null;
      const finalEntryDigit = extractAiClLastDigit(finalEntrySpot, market);
      const finalExitDigit =
        finalExitSpot !== null ? extractAiClLastDigit(finalExitSpot, market) : null;

      this.consecutiveApiErrors = 0;
      this.finalizeSettledTrade({
        strategyId: strategy.id,
        market,
        contractId,
        contractType,
        barrierOrDigit,
        stake: buyPrice,
        martingaleStep: state.currentStep,
        won: settled.profit > 0,
        profit: round2(settled.profit),
        payout: settled.payout,
        entrySpot: finalEntrySpot,
        exitSpot: finalExitSpot,
        entryDigit: finalEntryDigit,
        exitDigit: finalExitDigit,
        balanceAfter,
        reason: `Contract ${contractId} settled (${formatAiClSpot(finalEntrySpot, market)} d${finalEntryDigit} -> ${formatAiClSpot(finalExitSpot, market)}${finalExitDigit !== null ? ` d${finalExitDigit}` : ''})`,
      });
    } catch (err: any) {
      this.openTrade = null;
      this.consecutiveApiErrors++;
      const backoffMs = Math.min(30_000, 1000 * Math.pow(2, this.consecutiveApiErrors - 1));
      this.nextRetryAllowedAt = Date.now() + backoffMs;
      const msg = err instanceof Error ? err.message : String(err);
      const curExec = this.resolveExecutionTarget();
      const endlessLoopActive =
        curExec.mode === 'DEMO' &&
        this.config.demoCapitalTargetEnabled &&
        curExec.source !== 'DISCONNECTED';

      this.pushEvent({
        event: 'ERROR',
        strategy_id: strategy.id,
        market,
        contract_type: contractType,
        barrier_or_digit: barrierOrDigit,
        stake,
        martingale_step: state.currentStep,
        outcome: null,
        profit_loss: null,
        balance_after: curExec.balance,
        reason: `Trade execution error (backoff ${Math.round(backoffMs / 1000)}s): ${msg}`,
      });

      if (endlessLoopActive && /insufficient|balance|minimum/i.test(msg)) {
        this.dispatchInFlight = false;
        await this.performDemoResetAndSwitchStrategy(true, msg);
        return;
      }

      if (this.consecutiveApiErrors >= 5) {
        if (endlessLoopActive) {
          this.consecutiveApiErrors = 0;
          this.nextRetryAllowedAt = Date.now() + 10_000;
          if (this.tradeWs) {
            this.tradeWs.close().catch(() => {});
            this.tradeWs = null;
          }
          this.emitNow();
        } else {
          this.stop(`Paused after ${this.consecutiveApiErrors} consecutive API errors: ${msg}`);
        }
      } else {
        this.emitNow();
      }
    } finally {
      this.dispatchInFlight = false;
    }
  }

  private waitForDerivContractSettlement(
    ws: AiClWsClient,
    contractId: string
  ): Promise<{ profit: number; payout: number | null; entrySpot?: number; exitSpot?: number }> {
    return new Promise((resolve, reject) => {
      let done = false;
      let subId: string | undefined;
      let lastCurrentSpot: number | undefined;

      const finish = (fn: () => void) => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        clearInterval(poll);
        unsub();
        if (subId) ws.sendFireAndForget({ forget: subId });
        fn();
      };

      const handlePoc = (poc: any) => {
        if (!poc || String(poc.contract_id) !== contractId) return;
        const cur = Number(poc.current_spot ?? poc.current_spot_display_value);
        if (Number.isFinite(cur)) lastCurrentSpot = cur;
        if (poc.is_sold) {
          const profit = Number(poc.profit ?? 0);
          const payoutRaw = Number(poc.payout ?? poc.sell_price ?? 0);
          const payout = Number.isFinite(payoutRaw) && payoutRaw > 0 ? round2(payoutRaw) : null;
          const entrySpot = extractTpTPocEntrySpot(poc);
          const exitSpot = extractTpTPocExitSpot(poc, lastCurrentSpot);
          finish(() => resolve({ profit, payout, entrySpot, exitSpot }));
        }
      };

      const unsub = ws.onMessage((msg) => {
        if (msg.msg_type === 'proposal_open_contract' && msg.proposal_open_contract) {
          handlePoc(msg.proposal_open_contract);
        }
      });

      const timeout = setTimeout(() => {
        finish(() => reject(new Error(`Contract ${contractId} settlement timed out`)));
      }, 30_000);

      const poll = setInterval(() => {
        if (ws.isOpen()) {
          ws.request({ proposal_open_contract: 1, contract_id: Number(contractId) || contractId }, 5_000)
            .then((r) => handlePoc(r?.proposal_open_contract))
            .catch(() => {});
        }
      }, 2_000);

      ws.request(
        {
          proposal_open_contract: 1,
          contract_id: Number(contractId) || contractId,
          subscribe: 1,
        },
        8_000
      )
        .then((res) => {
          subId = res?.subscription?.id ? String(res.subscription.id) : undefined;
          if (res?.proposal_open_contract) handlePoc(res.proposal_open_contract);
        })
        .catch(() => {});
    });
  }

  private finalizeSettledTrade(params: {
    strategyId: string;
    market: string;
    contractId: string;
    contractType: AiClContractType;
    barrierOrDigit: number | null;
    stake: number;
    martingaleStep: number;
    won: boolean;
    profit: number;
    payout: number | null;
    entrySpot: number | null;
    exitSpot: number | null;
    entryDigit: number | null;
    exitDigit: number | null;
    balanceAfter: number;
    reason: string;
  }): void {
    const {
      strategyId,
      market,
      contractId,
      contractType,
      barrierOrDigit,
      stake,
      martingaleStep,
      won,
      profit,
      payout,
      entrySpot,
      exitSpot,
      entryDigit,
      exitDigit,
      balanceAfter,
      reason,
    } = params;

    this.openTrade = null;
    const strategy = this.strategies.find((s) => s.id === strategyId);
    if (!strategy) return;

    const record = this.getOrCreateRecord(strategy, market);
    const state = this.getOrCreateRuntimeState(strategy, market, balanceAfter);

    const transition = settleStrategyTrade({
      strategy,
      record,
      state,
      contractType,
      stake,
      won,
      profit,
      balanceAfter,
      config: this.config,
    });

    this.recordsMap.set(record.key, transition.updatedRecord);
    this.strategyStates.set(record.key, transition.updatedState);

    this.sessionPnl = round2(this.sessionPnl + profit);
    this.sessionPeakEquity = round2(Math.max(this.sessionPeakEquity, this.sessionPnl));
    this.sessionMaxDrawdown = round2(
      Math.max(this.sessionMaxDrawdown, Math.max(0, this.sessionPeakEquity - this.sessionPnl))
    );

    this.pushEvent({
      event: 'TRADE_SETTLED',
      strategy_id: strategyId,
      market,
      contract_id: contractId,
      contract_type: contractType,
      barrier_or_digit: barrierOrDigit,
      stake,
      martingale_step: martingaleStep,
      entry_spot: entrySpot,
      exit_spot: exitSpot,
      entry_digit: entryDigit,
      exit_digit: exitDigit,
      outcome: won ? 'WIN' : 'LOSS',
      profit_loss: profit,
      payout,
      balance_after: balanceAfter,
      reason,
    });

    if (transition.chainAborted) {
      this.pushEvent({
        event: 'CHAIN_ABORTED',
        strategy_id: strategyId,
        market,
        contract_type: contractType,
        barrier_or_digit: barrierOrDigit,
        stake,
        martingale_step: martingaleStep,
        outcome: 'LOSS',
        profit_loss: profit,
        balance_after: balanceAfter,
        reason: transition.updatedRecord.strikeReasons[transition.updatedRecord.strikeReasons.length - 1] || 'Chain aborted at max step',
      });
    }

    if (transition.disqualifiedNow) {
      this.permanentlyBlacklistedIds.add(strategyId);
      // Mark all market records for this strategy DISQUALIFIED so it is never picked again anywhere
      for (const [k, rec] of this.recordsMap.entries()) {
        if (rec.strategyId === strategyId) {
          this.recordsMap.set(k, { ...rec, status: 'DISQUALIFIED', retestStatus: 'NONE' });
        }
      }
      this.savedBestStrategies = this.savedBestStrategies.filter((s) => s.strategyId !== strategyId);
      this.disqualified = [
        {
          strategyId,
          description: strategy.description,
          family: strategy.family,
          market,
          reason: transition.disqualificationReason || '3 stop-loss strikes (NOT LEGIT)',
          stoplossHits: transition.updatedRecord.stoplossHits,
          tradesTotal: transition.updatedRecord.tradesTotal,
          netProfitLoss: transition.updatedRecord.netProfitLoss,
          disqualifiedAt: new Date().toISOString(),
        },
        ...this.disqualified.filter((d) => d.strategyId !== strategyId),
      ];
      this.pushEvent({
        event: 'STRATEGY_DISQUALIFIED',
        strategy_id: strategyId,
        market,
        contract_type: contractType,
        barrier_or_digit: null,
        stake: null,
        martingale_step: 0,
        outcome: null,
        profit_loss: transition.updatedRecord.netProfitLoss,
        balance_after: balanceAfter,
        reason: transition.disqualificationReason || 'Reached 3 stop-loss strikes — permanently blacklisted.',
      });
      this.activeStrategyId = null;
    } else if (transition.stoplossTriggered) {
      // Switch away immediately on stop-loss strike
      this.pushEvent({
        event: 'STRATEGY_SWITCHED',
        strategy_id: strategyId,
        market,
        contract_type: null,
        barrier_or_digit: null,
        stake: null,
        martingale_step: 0,
        outcome: null,
        profit_loss: null,
        balance_after: balanceAfter,
        reason: `Stop-loss strike ${transition.updatedRecord.stoplossHits}/${this.config.maxStoplossStrikes} — cooling down & switching strategy.`,
      });
    }

    if (transition.enteredRetestNow) {
      this.pushEvent({
        event: 'STRATEGY_SWITCHED',
        strategy_id: strategyId,
        market,
        contract_type: contractType,
        barrier_or_digit: null,
        stake: null,
        martingale_step: 0,
        outcome: null,
        profit_loss: transition.updatedRecord.netProfitLoss,
        balance_after: balanceAfter,
        reason: `${strategyId}@${market} passed initial test at ${transition.updatedRecord.initialTestWinRate?.toFixed(1)}% (> ${this.config.minSavedWinRatePct}%) — entered ${this.config.retestTradesRequired}-trade retest verification.`,
      });
    }

    if (transition.verifiedAndSavedNow) {
      this.savedBestStrategies = upsertSavedBestStrategy({
        existing: this.savedBestStrategies,
        strategy,
        record: transition.updatedRecord,
      });
      this.pushEvent({
        event: 'STRATEGY_SAVED',
        strategy_id: strategyId,
        market,
        contract_type: contractType,
        barrier_or_digit: null,
        stake: null,
        martingale_step: 0,
        outcome: null,
        profit_loss: transition.updatedRecord.netProfitLoss,
        balance_after: balanceAfter,
        reason: `Verified & saved ${strategyId}@${market} (${transition.updatedRecord.initialTestWinRate?.toFixed(1)}% initial, ${transition.updatedRecord.retestWinRate?.toFixed(1)}% retest — >${this.config.minSavedWinRatePct}% win rate).`,
      });
    } else if (transition.updatedRecord.retestStatus === 'VERIFIED') {
      this.savedBestStrategies = upsertSavedBestStrategy({
        existing: this.savedBestStrategies,
        strategy,
        record: transition.updatedRecord,
      });
    }

    // Track multi-market aggregate rollup when scanning across all markets
    if (this.config.autoScanAllMarkets && !transition.disqualifiedNow) {
      const multiKey = `${strategyId}::MULTI-MARKET`;
      const prevMulti =
        this.multiMarketRollups.get(multiKey) ??
        createEmptyPerformanceRecord({ strategy, market: 'MULTI-MARKET' });
      const multiTrans = settleStrategyTrade({
        strategy,
        record: prevMulti,
        state,
        contractType,
        stake,
        won,
        profit,
        balanceAfter,
        config: this.config,
      });
      this.multiMarketRollups.set(multiKey, multiTrans.updatedRecord);
      if (multiTrans.verifiedAndSavedNow) {
        this.savedBestStrategies = upsertSavedBestStrategy({
          existing: this.savedBestStrategies,
          strategy,
          record: multiTrans.updatedRecord,
        });
        this.pushEvent({
          event: 'STRATEGY_SAVED',
          strategy_id: strategyId,
          market: 'MULTI-MARKET',
          contract_type: contractType,
          barrier_or_digit: null,
          stake: null,
          martingale_step: 0,
          outcome: null,
          profit_loss: multiTrans.updatedRecord.netProfitLoss,
          balance_after: balanceAfter,
          reason: `Verified & saved ${strategyId} (MULTI-MARKET: ${multiTrans.updatedRecord.initialTestWinRate?.toFixed(1)}% initial, ${multiTrans.updatedRecord.retestWinRate?.toFixed(1)}% retest).`,
        });
      } else if (multiTrans.updatedRecord.retestStatus === 'VERIFIED') {
        this.savedBestStrategies = upsertSavedBestStrategy({
          existing: this.savedBestStrategies,
          strategy,
          record: multiTrans.updatedRecord,
        });
      }
    }

    if (transition.demotedFromApproved) {
      this.pushEvent({
        event: 'STRATEGY_SWITCHED',
        strategy_id: strategyId,
        market,
        contract_type: contractType,
        barrier_or_digit: null,
        stake: null,
        martingale_step: 0,
        outcome: null,
        profit_loss: null,
        balance_after: balanceAfter,
        reason: `${strategyId} rolling 50-trade win rate dropped >8 pts below approval benchmark — reverted to TESTING.`,
      });
    }

    // Recompute approval rankings across families
    const ranked = recomputeApprovalsAndRankings({
      records: Array.from(this.recordsMap.values()),
      blacklistedIds: this.permanentlyBlacklistedIds,
      config: this.config,
    });
    for (const r of ranked.records) {
      this.recordsMap.set(r.key, r);
    }
    for (const approved of ranked.newlyApproved) {
      this.pushEvent({
        event: 'STRATEGY_APPROVED',
        strategy_id: approved.strategyId,
        market: approved.market,
        contract_type: approved.contractType,
        barrier_or_digit: null,
        stake: null,
        martingale_step: 0,
        outcome: null,
        profit_loss: approved.netProfitLoss,
        balance_after: balanceAfter,
        reason: `${approved.strategyId}@${approved.market} reached APPROVED (${approved.wins}/${approved.tradesTotal}, score ${approved.compositeScore.toFixed(3)}).`,
      });
    }

    this.schedulePersist();
    this.emitNow();
  }
}
