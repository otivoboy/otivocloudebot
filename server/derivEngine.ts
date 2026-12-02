import WebSocket from 'ws';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AccountInfo,
  ActiveTrade,
  AppSnapshot,
  AuthMode,
  BotSettings,
  LogEntry,
  OpenPosition,
  SavedStrategy,
  SessionStats,
  TickPoint,
  TradeRecord,
  TradeType,
  VirtualAccountInfo,
} from '../src/types.ts';
import {
  ALL_TRADE_TYPES,
  MARKETS,
  AUTOBOT_MARKETS,
  MT5_SYMBOLS,
  DEFAULT_SETTINGS,
  BARRIER_TYPES,
  DIGIT_TYPES,
  DUAL_TYPES,
  VALID_DIGITS,
  getDualSyncPairConfig,
  isEveryTickSupportedType,
} from '../src/types.ts';
import { pickActiveAnalysisStrategy, type AnalysisStrategySignalState } from '../src/lib/analysisStrategies.ts';
import { resolveDualHlBarriers } from '../src/lib/dualHlBarriers.ts';
import {
  estimateDigitBarrierWinMultiplier,
  evaluateDualOuOutcome,
  normalizeDualOuPredictions,
} from '../src/lib/dualOuPredictions.ts';
import {
  evaluateRunTradeOutcome,
  getTicksBoundsForTypes,
  isRunContractType,
} from '../src/lib/onlyUpsDowns.ts';
import {
  computeNextFixedMartStep,
  DEFAULT_FIXED_MART_STAKES,
  MAX_FIXED_MART_STAKE,
  normalizeFixedMartStakes,
  roundStake,
} from '../src/lib/fixedMartingale.ts';
import { reconcileTerminalEveryTickRealSettlement } from '../src/lib/terminalEveryTick.ts';
import { CloudBotsManager } from './cloudBots.ts';
import { TpTBotEngine } from './tptEngine.ts';
import { AiClBotEngine } from './aiclEngine.ts';

const DEFAULT_WS_APP_ID = '1089';
const PAT_API_URL = 'https://api.derivws.com/trading/v1/options';
export const DERIV_DATA_APP_ID = '34SRQBBtI5nwEFQqmc3se';
const DEFAULT_PAT_APP_ID = DERIV_DATA_APP_ID;
const PUBLIC_WS_URL = `wss://api.derivws.com/trading/v1/options/ws/public?app_id=${DERIV_DATA_APP_ID}`;
const MAX_MART_STAKE = 1_000_000;
const STRATEGIES_FILE = path.resolve(process.cwd(), 'data', 'strategies.json');
const CONNECTION_FILE = path.resolve(process.cwd(), 'data', 'connection.json');
const VIRTUAL_CONNECTION_FILE = path.resolve(process.cwd(), 'data', 'virtual_connection.json');
const SETTINGS_FILE = path.resolve(process.cwd(), 'data', 'settings.json');

type Listener = (event: string, payload: unknown) => void;

const EXTRA_MARKET_DECIMALS: Record<string, number> = {
  JD10: 2,
  JD25: 2,
  JD50: 2,
  JD100: 2,
  RDBULL: 4,
  RDBEAR: 4,
  BOOM300N: 4,
  CRASH300N: 4,
  BOOM600: 4,
  BOOM900: 4,
  CRASH600: 4,
  CRASH900: 4,
};

const MARKET_DECIMALS: Record<string, number> = {
  ...EXTRA_MARKET_DECIMALS,
  ...Object.fromEntries(MT5_SYMBOLS.map((m) => [m.symbol, m.decimals])),
  ...Object.fromEntries(AUTOBOT_MARKETS.map((m) => [m.symbol, m.decimals])),
  ...Object.fromEntries(MARKETS.map((m) => [m.symbol, m.decimals])),
};
const MARKET_LABELS: Record<string, string> = {
  ...Object.fromEntries(MT5_SYMBOLS.map((m) => [m.symbol, m.label])),
  ...Object.fromEntries(AUTOBOT_MARKETS.map((m) => [m.symbol, m.label])),
  ...Object.fromEntries(MARKETS.map((m) => [m.symbol, m.label])),
};

function extractLastDigit(quote: number, symbol: string): number {
  const dec = MARKET_DECIMALS[symbol] ?? 2;
  const fixed = quote.toFixed(dec);
  return Number(fixed.charAt(fixed.length - 1));
}

function nowIso(): string {
  return new Date().toISOString();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function detectDemoFromLoginId(loginId: string): boolean {
  const upper = loginId.toUpperCase();
  return upper.startsWith('VR') || upper.startsWith('DOT') || upper.includes('DEMO');
}

function parseSpotNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

export function extractPocEntrySpot(poc: any): number | undefined {
  if (!poc || typeof poc !== 'object') return undefined;
  const fromFields =
    parseSpotNumber(poc.entry_spot) ??
    parseSpotNumber(poc.entry_spot_display_value) ??
    parseSpotNumber(poc.entry_tick) ??
    parseSpotNumber(poc.entry_tick_display_value);
  if (fromFields !== undefined) return fromFields;

  const startAudit = Array.isArray(poc.audit_details?.contract_start)
    ? poc.audit_details.contract_start
    : null;
  if (startAudit && startAudit.length > 0) {
    const startItem =
      startAudit.find((x: any) => x?.flag === 'highlight_tick') ??
      startAudit[startAudit.length - 1];
    const auditSpot =
      parseSpotNumber(startItem?.tick) ?? parseSpotNumber(startItem?.tick_display_value);
    if (auditSpot !== undefined) return auditSpot;
  }
  if (Array.isArray(poc.tick_stream) && poc.tick_stream.length > 0) {
    const firstTick = poc.tick_stream[0];
    const tsSpot =
      parseSpotNumber(firstTick?.tick) ?? parseSpotNumber(firstTick?.tick_display_value);
    if (tsSpot !== undefined) return tsSpot;
  }
  if (poc.is_sold) {
    return parseSpotNumber(poc.spot) ?? parseSpotNumber(poc.spot_display_value);
  }
  return undefined;
}

export function extractPocExitSpot(poc: any, lastCurrentSpot?: number): number | undefined {
  if (!poc || typeof poc !== 'object') return undefined;
  const fromFields =
    parseSpotNumber(poc.exit_spot) ??
    parseSpotNumber(poc.exit_spot_display_value) ??
    parseSpotNumber(poc.exit_tick) ??
    parseSpotNumber(poc.exit_tick_display_value) ??
    (poc.is_sold ? parseSpotNumber(poc.sell_spot) : undefined);
  if (fromFields !== undefined) return fromFields;

  const endAudit = Array.isArray(poc.audit_details?.contract_end)
    ? poc.audit_details.contract_end
    : null;
  if (endAudit && endAudit.length > 0) {
    const highlight =
      endAudit.find(
        (x: any) =>
          x?.flag === 'highlight_tick' &&
          (parseSpotNumber(x?.tick) !== undefined ||
            parseSpotNumber(x?.tick_display_value) !== undefined)
      ) ??
      [...endAudit]
        .reverse()
        .find(
          (x: any) =>
            parseSpotNumber(x?.tick) !== undefined ||
            parseSpotNumber(x?.tick_display_value) !== undefined
        );
    const auditSpot =
      parseSpotNumber(highlight?.tick) ?? parseSpotNumber(highlight?.tick_display_value);
    if (auditSpot !== undefined) return auditSpot;
  }

  if (poc.is_sold) {
    if (Array.isArray(poc.tick_stream) && poc.tick_stream.length > 0) {
      const lastTick = poc.tick_stream[poc.tick_stream.length - 1];
      const tsSpot =
        parseSpotNumber(lastTick?.tick) ?? parseSpotNumber(lastTick?.tick_display_value);
      if (tsSpot !== undefined) return tsSpot;
    }
    const curSpot =
      parseSpotNumber(poc.current_spot) ?? parseSpotNumber(poc.current_spot_display_value);
    if (curSpot !== undefined) return curSpot;
    if (lastCurrentSpot !== undefined && Number.isFinite(lastCurrentSpot)) {
      return lastCurrentSpot;
    }
  }
  return undefined;
}

interface PendingReq {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

class DerivWsConnection {
  private ws: WebSocket | null = null;
  private nextReqId = 1;
  private pending = new Map<number, PendingReq>();
  private subscribers = new Set<(msg: any) => void>();
  private closedByCaller = false;
  private abortConnect: ((err: Error) => void) | null = null;
  private lastActivityAt = 0;

  async connect(
    url: string,
    timeoutMs = 20_000,
    headers?: Record<string, string>
  ): Promise<void> {
    this.closedByCaller = false;
    await this.close();
    this.closedByCaller = false;

    await new Promise<void>((resolve, reject) => {
      const ws = headers ? new WebSocket(url, { headers }) : new WebSocket(url);
      this.ws = ws;
      let settled = false;

      // Always keep an error listener attached for the entire socket lifetime
      // so asynchronous socket errors or CONNECTING aborts never crash Node.js.
      const handleSocketError = (err: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(connectTimer);
          this.abortConnect = null;
          reject(err);
        }
      };

      ws.on('error', handleSocketError);

      const connectTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.abortConnect = null;
          this.safeDisposeSocket(ws);
          if (this.ws === ws) this.ws = null;
          reject(new Error('Deriv WebSocket connection timed out'));
        }
      }, timeoutMs);

      this.abortConnect = (err: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(connectTimer);
          this.abortConnect = null;
          reject(err);
        }
      };

      ws.once('open', () => {
        this.lastActivityAt = Date.now();
        if (!settled) {
          settled = true;
          clearTimeout(connectTimer);
          this.abortConnect = null;
          resolve();
        }
      });

      ws.on('pong', () => {
        this.lastActivityAt = Date.now();
      });

      ws.on('message', (raw) => {
        this.lastActivityAt = Date.now();
        try {
          const msg = JSON.parse(raw.toString());
          const rid = msg.req_id;
          if (typeof rid === 'number' && this.pending.has(rid)) {
            const p = this.pending.get(rid)!;
            this.pending.delete(rid);
            clearTimeout(p.timer);
            p.resolve(msg);
          }
          for (const sub of this.subscribers) {
            sub(msg);
          }
        } catch {
          // ignore malformed frames
        }
      });

      ws.on('close', () => {
        if (!settled) {
          settled = true;
          clearTimeout(connectTimer);
          this.abortConnect = null;
          reject(new Error('WebSocket closed before opening'));
        }
        if (this.ws === ws) {
          this.ws = null;
        }
        for (const [rid, p] of this.pending.entries()) {
          clearTimeout(p.timer);
          p.reject(new Error('WebSocket connection closed'));
          this.pending.delete(rid);
        }
      });
    });
  }

  private safeDisposeSocket(ws: WebSocket): void {
    try {
      ws.removeAllListeners('open');
      ws.removeAllListeners('message');
      ws.removeAllListeners('close');
      // Keep a no-op error listener attached so ws.close()/terminate() during
      // CONNECTING never emits an unhandled 'error' event.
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

  forceDisconnect(): void {
    const ws = this.ws;
    this.ws = null;
    for (const [rid, p] of this.pending.entries()) {
      clearTimeout(p.timer);
      p.reject(new Error('WebSocket connection closed'));
      this.pending.delete(rid);
    }
    if (ws) {
      try {
        ws.removeAllListeners('open');
        ws.removeAllListeners('message');
        ws.removeAllListeners('close');
        ws.removeAllListeners('pong');
        ws.removeAllListeners('error');
        ws.on('error', () => {});
        ws.terminate();
      } catch {
        // ignore
      }
    }
  }

  onMessage(fn: (msg: any) => void): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  request(payload: Record<string, unknown>, timeoutMs = 45_000): Promise<any> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Deriv WebSocket is not connected'));
    }
    const reqId = this.nextReqId++;
    const body = { ...payload, req_id: reqId };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        this.forceDisconnect();
        reject(new Error('Deriv API request timed out'));
      }, timeoutMs);

      this.pending.set(reqId, { resolve, reject, timer });
      try {
        this.ws!.send(JSON.stringify(body), (err) => {
          if (err) {
            this.pending.delete(reqId);
            clearTimeout(timer);
            this.forceDisconnect();
            reject(err);
          }
        });
      } catch (err: any) {
        this.pending.delete(reqId);
        clearTimeout(timer);
        this.forceDisconnect();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  sendFireAndForget(payload: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      const reqId = this.nextReqId++;
      this.ws.send(JSON.stringify({ ...payload, req_id: reqId }));
    } catch {
      // ignore send errors on fire-and-forget cleanup
    }
  }

  async close(): Promise<void> {
    this.closedByCaller = true;
    if (this.abortConnect) {
      this.abortConnect(new Error('Connection closed by caller'));
      this.abortConnect = null;
    }
    for (const [rid, p] of this.pending.entries()) {
      clearTimeout(p.timer);
      p.reject(new Error('Connection closed'));
      this.pending.delete(rid);
    }
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      this.safeDisposeSocket(ws);
    }
  }

  wasClosedByCaller(): boolean {
    return this.closedByCaller;
  }
}

export class DerivBotEngine {
  private listeners = new Set<Listener>();
  private account: AccountInfo | null = null;
  private credentials: {
    token: string;
    authMode: AuthMode;
    accountId?: string;
    appId: string;
    virtualToken?: string;
  } | null = null;

  private virtualAccount: VirtualAccountInfo | null = null;
  private virtualCredentials: {
    token: string;
    authMode: AuthMode;
    accountId?: string;
    appId: string;
  } | null = null;
  private virtualConn: DerivWsConnection | null = null;
  private virtualPingInterval: NodeJS.Timeout | null = null;
  private virtualReconnectPromise: Promise<DerivWsConnection> | null = null;

  private accountConn: DerivWsConnection | null = null;
  private accountReconnectPromise: Promise<DerivWsConnection> | null = null;
  private tickConn: DerivWsConnection | null = null;
  private tickMarket = 'R_100';
  private tickConnectingMarket: string | null = null;
  private ticks: TickPoint[] = [];

  private multiTickConn: DerivWsConnection | null = null;
  private multiConnectPromise: Promise<DerivWsConnection> | null = null;
  private multiSubscribedSymbols = new Set<string>();
  private multiTicks: Record<string, TickPoint[]> = {};

  private positions = new Map<string, OpenPosition>();
  private subscribedPositionIds = new Set<string>();

  private settings: BotSettings = structuredClone(DEFAULT_SETTINGS);
  private strategies: SavedStrategy[] = [];
  private trades: TradeRecord[] = [];
  private logs: LogEntry[] = [];
  private cfCache = new Map<string, any[]>();
  private activeSymbolsCache: { fetchedAt: number; symbols: any[] } | null = null;
  private unsupportedDirectBuy = new Set<string>();
  private botBuilderContracts = new Map<
    string,
    {
      contractId: string;
      buyPrice: number;
      askPrice?: number;
      sellPrice?: number;
      profit: number;
      isValidToSell: boolean;
      isSold: boolean;
      entrySpot?: number;
      exitSpot?: number;
      currentSpot?: number;
      isVirtual: boolean;
      subId?: string;
      updatedAt?: number;
    }
  >();

  private session: SessionStats = this.createIdleSession();
  private activeTrade: ActiveTrade | null = null;
  private activeTradesMap = new Map<string, ActiveTrade>();
  private stopRequested = false;
  private activeLoopPromise: Promise<void> | null = null;
  private pingInterval: NodeJS.Timeout | null = null;
  private lastContractActivityAt = 0;
  public readonly cloudBots: CloudBotsManager;
  public readonly tpt: TpTBotEngine;
  public readonly aicl: AiClBotEngine;

  constructor() {
    this.loadStrategies();
    this.loadSettings();
    if (this.settings.market && MARKET_DECIMALS[this.settings.market]) {
      this.tickMarket = this.settings.market;
    }
    this.cloudBots = new CloudBotsManager({
      isAccountConnected: () => Boolean(this.account?.connected && this.accountConn?.isOpen()),
      ensureAccountConnected: () => this.ensureAccountConnected(),
      getAccountBalance: () => Number(this.account?.balance ?? 0),
      getAccountCurrency: () => this.account?.currency ?? this.session.currency ?? 'USD',
      hasVirtualToken: () => this.hasVirtualToken(),
      executeAutoBotTrade: (params) => this.executeAutoBotTrade(params),
      emitCloudBots: (snapshot) => this.emit('cloud_bots', snapshot),
      addLog: (level, message) => this.addLog(level, message),
      isFastExecution: () => this.isFastExecution(),
      getLastContractActivityAt: () => this.lastContractActivityAt,
    });
    this.tpt = new TpTBotEngine({
      onStateChange: (snapshot) => this.emit('tpt_state', snapshot),
      getHostCredentials: () =>
        this.credentials?.token
          ? {
              token: this.credentials.token,
              authMode: this.credentials.authMode,
              accountId: this.credentials.accountId,
              appId: this.credentials.appId,
            }
          : null,
      ensureHostConnected: () => this.ensureAccountConnected(),
      getVirtualCredentials: () =>
        this.virtualCredentials?.token
          ? {
              token: this.virtualCredentials.token,
              authMode: this.virtualCredentials.authMode,
              accountId: this.virtualCredentials.accountId,
              appId:
                this.virtualCredentials.appId ||
                (this.virtualCredentials.authMode === 'pat'
                  ? DEFAULT_PAT_APP_ID
                  : DEFAULT_WS_APP_ID),
            }
          : null,
      hasVirtualToken: () => this.hasVirtualToken(),
      getVirtualAccount: () => this.virtualAccount,
      ensureVirtualConnected: () =>
        this.ensureVirtualConn()
          .then(() => true)
          .catch(() => false),
    });
    this.aicl = new AiClBotEngine({
      onStateChange: (snapshot) => this.emit('aicl_state', snapshot),
      getHostAccount: () => this.account,
      getHostCredentials: () =>
        this.credentials?.token
          ? {
              token: this.credentials.token,
              authMode: this.credentials.authMode,
              accountId: this.credentials.accountId,
              appId: this.credentials.appId,
            }
          : null,
      resetHostDemoAccount: () => this.topupVirtualAccount('primary'),
    });
    this.startTickStream(this.tickMarket).catch(() => {});
    this.restorePersistedConnection().catch(() => {});
  }

  private createIdleSession(): SessionStats {
    return {
      status: 'idle',
      contractStage: 'NOT_RUNNING',
      realTrades: 0,
      realWins: 0,
      realLosses: 0,
      virtualTrades: 0,
      virtualWins: 0,
      virtualLossesStreak: 0,
      vneed: 0,
      inRealPhase: true,
      totalStake: 0,
      totalPayout: 0,
      totalProfit: 0,
      currentStake: 0,
      baseStake: 0,
      martingaleStep: 0,
      currentTicks: 1,
      activeTypeIndex: 0,
      activeType: null,
      currency: this.account?.currency ?? 'USD',
      inRecovery: false,
      recoveryType: null,
      activeAnalysisStrategy: null,
      activeMarket: null,
      dualSyncPair: null,
      dualSyncLegStakes: null,
      dualSyncLegSteps: null,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: string, payload: unknown): void {
    if (event === 'account' && this.aicl) {
      this.aicl.onHostAccountChanged();
    }
    for (const fn of this.listeners) {
      try {
        fn(event, payload);
      } catch {
        // ignore listener failure
      }
    }
  }

  public addLog(level: LogEntry['level'], message: string): void {
    const entry: LogEntry = {
      id: crypto.randomUUID(),
      timestamp: nowIso(),
      level,
      message,
    };
    this.logs = [entry, ...this.logs].slice(0, 250);
    this.emit('log', entry);
  }

  private emitActiveTradesState(): void {
    const list = Array.from(this.activeTradesMap.values()).reverse();
    this.activeTrade = list[0] ?? null;
    this.session = {
      ...this.session,
      openTradesCount: list.length,
    };
    this.emit('active_trades', list);
    this.emit('active_trade', this.activeTrade);
  }

  private upsertActiveTrade(trade: ActiveTrade): void {
    this.activeTradesMap.set(trade.id, trade);
    this.emitActiveTradesState();
  }

  private removeActiveTrade(id: string): void {
    if (!this.activeTradesMap.delete(id)) return;
    this.emitActiveTradesState();
  }

  private clearActiveTrades(): void {
    this.activeTradesMap.clear();
    this.activeTrade = null;
    this.session = {
      ...this.session,
      openTradesCount: 0,
    };
    this.emit('active_trades', []);
    this.emit('active_trade', null);
  }

  private setActiveTrade(trade: ActiveTrade | null): void {
    if (!trade) {
      this.clearActiveTrades();
      return;
    }
    this.activeTradesMap.clear();
    this.upsertActiveTrade(trade);
  }

  hasVirtualToken(): boolean {
    return Boolean(this.virtualCredentials?.token?.trim() && this.virtualAccount?.connected);
  }

  getVirtualAccount(): VirtualAccountInfo | null {
    return this.virtualAccount;
  }

  getSnapshot(): AppSnapshot {
    const activeTrades = Array.from(this.activeTradesMap.values()).reverse();
    return {
      account: this.account,
      virtualAccount: this.virtualAccount,
      hasVirtualToken: this.hasVirtualToken(),
      session: this.session,
      activeTrade: activeTrades[0] ?? this.activeTrade,
      activeTrades,
      trades: this.trades,
      logs: this.logs,
      strategies: this.strategies,
      ticks: this.ticks,
      tickMarket: this.tickMarket,
      settings: this.settings,
      multiTicks: this.multiTicks,
      positions: Array.from(this.positions.values()),
      cloudBots: this.cloudBots.getSnapshot(),
      tptState: this.tpt.getSnapshot(),
      aiclState: this.aicl.getSnapshot(),
    };
  }

  public flushPersistence(): void {
    this.tpt.flushPersistence();
    this.aicl.flushPersistence();
  }

  // ---------- Persistence for Connection, Settings & Strategies ----------
  private ensureDataDir(): void {
    const dir = path.dirname(STRATEGIES_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  private loadSettings(): void {
    try {
      if (fs.existsSync(SETTINGS_FILE)) {
        const raw = fs.readFileSync(SETTINGS_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.settings = { ...structuredClone(DEFAULT_SETTINGS), ...parsed };
        }
      }
    } catch {
      this.settings = structuredClone(DEFAULT_SETTINGS);
    }
  }

  getSettings(): BotSettings {
    return this.settings;
  }

  isFastExecution(): boolean {
    return this.settings.exec === 'fast';
  }

  saveSettings(next: BotSettings): BotSettings {
    const merged = { ...structuredClone(DEFAULT_SETTINGS), ...structuredClone(next) };
    const hasSavedVirtual = fs.existsSync(VIRTUAL_CONNECTION_FILE);
    if (!this.hasVirtualToken() && !hasSavedVirtual) {
      merged.virtual = false;
    }
    this.settings = merged;
    try {
      this.ensureDataDir();
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify(this.settings, null, 2));
    } catch {
      // ignore if read-only
    }
    this.emit('settings', this.settings);
    return this.settings;
  }

  private saveConnectionToDisk(creds: {
    token: string;
    authMode: AuthMode;
    accountId?: string;
    appId: string;
    virtualToken?: string;
  }): void {
    try {
      this.ensureDataDir();
      fs.writeFileSync(CONNECTION_FILE, JSON.stringify(creds, null, 2));
    } catch {
      // ignore
    }
  }

  private clearConnectionFromDisk(): void {
    try {
      if (fs.existsSync(CONNECTION_FILE)) {
        fs.unlinkSync(CONNECTION_FILE);
      }
    } catch {
      // ignore
    }
  }

  private saveVirtualConnectionToDisk(creds: {
    token: string;
    authMode: AuthMode;
    accountId?: string;
    appId: string;
  }): void {
    try {
      this.ensureDataDir();
      fs.writeFileSync(VIRTUAL_CONNECTION_FILE, JSON.stringify(creds, null, 2));
    } catch {
      // ignore
    }
  }

  private clearVirtualConnectionFromDisk(): void {
    try {
      if (fs.existsSync(VIRTUAL_CONNECTION_FILE)) {
        fs.unlinkSync(VIRTUAL_CONNECTION_FILE);
      }
    } catch {
      // ignore
    }
  }

  private async restorePersistedConnection(): Promise<void> {
    let legacyVirtualToken: string | undefined;
    if (fs.existsSync(CONNECTION_FILE)) {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const raw = fs.readFileSync(CONNECTION_FILE, 'utf-8');
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.token === 'string' && parsed.token.trim()) {
            legacyVirtualToken =
              typeof parsed.virtualToken === 'string' ? parsed.virtualToken.trim() : undefined;
            await this.connectAccount({
              token: parsed.token,
              authMode: parsed.authMode,
              accountId: parsed.accountId,
              appId: parsed.appId,
            });
          }
          break;
        } catch (err: any) {
          if (this.isHardAuthError(String(err?.message || '')) || attempt >= 3) {
            break;
          }
          await sleep(2000 * (attempt + 1));
        }
      }
    }

    try {
      if (fs.existsSync(VIRTUAL_CONNECTION_FILE)) {
        const vRaw = fs.readFileSync(VIRTUAL_CONNECTION_FILE, 'utf-8');
        const vParsed = JSON.parse(vRaw);
        if (vParsed && typeof vParsed.token === 'string' && vParsed.token.trim()) {
          await this.connectVirtualToken({
            token: vParsed.token,
            authMode: vParsed.authMode,
            accountId: vParsed.accountId,
            appId: vParsed.appId,
          });
        }
      } else if (legacyVirtualToken) {
        await this.connectVirtualToken({ token: legacyVirtualToken });
      }
    } catch {
      // ignore invalid virtual saved connection on boot
    }

    if (this.account?.connected) {
      this.cloudBots.resumePersistedBots();
    }
    await this.tpt.resumePersistedSession().catch(() => {});
  }

  private loadStrategies(): void {
    try {
      if (fs.existsSync(STRATEGIES_FILE)) {
        const raw = fs.readFileSync(STRATEGIES_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.strategies = parsed;
        }
      }
    } catch {
      this.strategies = [];
    }
  }

  private saveStrategiesToDisk(): void {
    try {
      this.ensureDataDir();
      fs.writeFileSync(STRATEGIES_FILE, JSON.stringify(this.strategies, null, 2));
    } catch {
      // ignore if read-only
    }
  }

  listStrategies(): SavedStrategy[] {
    return this.strategies;
  }

  saveStrategy(name: string, settings: BotSettings): SavedStrategy {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 40) {
      throw new Error('Strategy name must be 1 to 40 characters.');
    }
    if (
      this.strategies.some((s) => s.name.toLowerCase() === trimmed.toLowerCase())
    ) {
      throw new Error('A strategy with that name already exists.');
    }
    const now = nowIso();
    const item: SavedStrategy = {
      id: crypto.randomUUID(),
      name: trimmed,
      createdAt: now,
      updatedAt: now,
      settings: structuredClone(settings),
    };
    this.strategies = [item, ...this.strategies];
    this.saveStrategiesToDisk();
    this.emit('strategies', this.strategies);
    return item;
  }

  updateStrategy(
    id: string,
    patch: { name?: string; settings?: Partial<BotSettings> }
  ): SavedStrategy {
    const idx = this.strategies.findIndex((s) => s.id === id);
    if (idx === -1) throw new Error('Strategy not found.');
    const existing = this.strategies[idx];
    let nextName = existing.name;
    if (patch.name !== undefined) {
      const trimmed = patch.name.trim();
      if (!trimmed || trimmed.length > 40) {
        throw new Error('Strategy name must be 1 to 40 characters.');
      }
      if (
        this.strategies.some(
          (s) => s.id !== id && s.name.toLowerCase() === trimmed.toLowerCase()
        )
      ) {
        throw new Error('Another strategy already uses that name.');
      }
      nextName = trimmed;
    }
    const updated: SavedStrategy = {
      ...existing,
      name: nextName,
      updatedAt: nowIso(),
      settings: patch.settings
        ? { ...existing.settings, ...patch.settings }
        : existing.settings,
    };
    this.strategies = this.strategies.map((s) => (s.id === id ? updated : s));
    this.saveStrategiesToDisk();
    this.emit('strategies', this.strategies);
    return updated;
  }

  deleteStrategy(id: string): void {
    this.strategies = this.strategies.filter((s) => s.id !== id);
    this.saveStrategiesToDisk();
    this.emit('strategies', this.strategies);
  }

  // ---------- Live Market Tick Stream ----------
  async startTickStream(market: string): Promise<void> {
    if (!MARKET_DECIMALS[market]) {
      throw new Error(`Unsupported market: ${market}`);
    }
    if (
      this.tickMarket === market &&
      ((this.tickConn?.isOpen() && this.ticks.length > 0) ||
        this.tickConnectingMarket === market)
    ) {
      return;
    }

    this.tickMarket = market;
    this.tickConnectingMarket = market;
    this.ticks = [];
    this.emit('ticks_reset', { market });

    if (this.tickConn) {
      await this.tickConn.close();
    }

    const conn = new DerivWsConnection();
    this.tickConn = conn;

    try {
      if (this.credentials?.authMode === 'api_token') {
        try {
          await conn.connect(
            `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(this.credentials.appId)}`
          );
        } catch {
          await conn.connect(PUBLIC_WS_URL, 20_000, {
            'Deriv-App-ID': DERIV_DATA_APP_ID,
          });
        }
      } else {
        await conn.connect(PUBLIC_WS_URL, 20_000, {
          'Deriv-App-ID': DERIV_DATA_APP_ID,
        });
      }

      conn.onMessage((msg) => {
        if (msg.msg_type === 'history' && msg.history) {
          const prices: number[] = msg.history.prices ?? [];
          const times: number[] = msg.history.times ?? [];
          const pts: TickPoint[] = prices.map((p, i) => ({
            epoch: times[i] ?? Math.floor(Date.now() / 1000),
            quote: Number(p),
            lastDigit: extractLastDigit(Number(p), market),
          }));
          this.ticks = pts.slice(-60);
          this.emit('ticks', { market, ticks: this.ticks });
        } else if (msg.msg_type === 'tick' && msg.tick && msg.tick.symbol === market) {
          const q = Number(msg.tick.quote);
          const pt: TickPoint = {
            epoch: Number(msg.tick.epoch),
            quote: q,
            lastDigit: extractLastDigit(q, market),
          };
          this.ticks = [...this.ticks, pt].slice(-60);
          this.emit('tick', { market, tick: pt });
        }
      });

      const histRes = await conn.request({
        ticks_history: market,
        adjust_start_time: 1,
        count: 50,
        end: 'latest',
        style: 'ticks',
        subscribe: 1,
      });

      if (histRes.error) {
        this.addLog('warn', `Tick feed notice (${market}): ${histRes.error.message}`);
      }
    } catch (err: any) {
      if (!conn.wasClosedByCaller()) {
        this.addLog('warn', `Market stream error: ${err?.message ?? 'Disconnected'}`);
      }
    } finally {
      if (this.tickConnectingMarket === market) {
        this.tickConnectingMarket = null;
      }
    }
  }

  // ---------- Multi-Market Tick Stream (for AutoBot & Analysis Tool) ----------
  async subscribeMultiMarkets(symbols: string[]): Promise<void> {
    const valid = Array.from(
      new Set(symbols.map((s) => s.trim()).filter((s) => s.length > 0))
    ).slice(0, 20);
    if (valid.length === 0) return;

    let conn = this.multiTickConn;
    if (!conn || !conn.isOpen()) {
      if (!this.multiConnectPromise) {
        this.multiConnectPromise = (async () => {
          if (this.multiTickConn) {
            await this.multiTickConn.close().catch(() => {});
          }
          const nextConn = new DerivWsConnection();
          this.multiTickConn = nextConn;
          this.multiSubscribedSymbols.clear();
          await nextConn.connect(PUBLIC_WS_URL, 20_000, {
            'Deriv-App-ID': DERIV_DATA_APP_ID,
          });
          nextConn.onMessage((msg) => {
            if (msg.msg_type === 'history' && msg.history && msg.echo_req?.ticks_history) {
              const sym = String(msg.echo_req.ticks_history);
              const prices: number[] = msg.history.prices ?? [];
              const times: number[] = msg.history.times ?? [];
              const pts: TickPoint[] = prices.map((p, i) => ({
                epoch: times[i] ?? Math.floor(Date.now() / 1000),
                quote: Number(p),
                lastDigit: extractLastDigit(Number(p), sym),
              }));
              this.multiTicks[sym] = pts.slice(-200);
              this.emit('multi_ticks', { symbol: sym, ticks: this.multiTicks[sym] });
            } else if (msg.msg_type === 'tick' && msg.tick) {
              const sym = String(msg.tick.symbol);
              const q = Number(msg.tick.quote);
              const pt: TickPoint = {
                epoch: Number(msg.tick.epoch),
                quote: q,
                lastDigit: extractLastDigit(q, sym),
              };
              const prev = this.multiTicks[sym] ?? [];
              this.multiTicks[sym] = [...prev, pt].slice(-200);
              this.emit('multi_tick', { symbol: sym, tick: pt });
            }
          });
          return nextConn;
        })().finally(() => {
          this.multiConnectPromise = null;
        });
      }
      conn = await this.multiConnectPromise;
    }

    const toSubscribe = valid.filter((sym) => !this.multiSubscribedSymbols.has(sym));
    for (const sym of toSubscribe) {
      this.multiSubscribedSymbols.add(sym);
      conn
        .request({
          ticks_history: sym,
          adjust_start_time: 1,
          count: 150,
          end: 'latest',
          style: 'ticks',
          subscribe: 1,
        })
        .catch(() => {
          this.multiSubscribedSymbols.delete(sym);
        });
    }
  }

  // ---------- Account Connection & Real/Demo Detection ----------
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

  private async openAccountConnection(creds: {
    token: string;
    authMode: AuthMode;
    accountId?: string;
    appId: string;
  }): Promise<{ conn: DerivWsConnection; info: AccountInfo }> {
    const conn = new DerivWsConnection();

    if (creds.authMode === 'pat') {
      if (!creds.accountId?.trim()) {
        throw new Error('Deriv Account ID is required when using a pat_ token.');
      }
      const wsUrl = await this.getPatWsUrl(creds.accountId.trim(), creds.token, creds.appId);
      await conn.connect(wsUrl);
      const balRes = await conn.request({ balance: 1, subscribe: 1 });
      if (balRes.error) {
        await conn.close();
        throw new Error(balRes.error.message);
      }
      const balData = balRes.balance ?? {};
      const loginId = String(balData.loginid || creds.accountId.trim());
      const isVirtual =
        typeof balData.is_virtual === 'number'
          ? balData.is_virtual === 1
          : detectDemoFromLoginId(loginId);

      const info: AccountInfo = {
        connected: true,
        authMode: 'pat',
        loginId,
        accountType: isVirtual ? 'DEMO' : 'REAL',
        isVirtual,
        balance: Number(balData.balance ?? 0),
        currency: String(balData.currency || 'USD'),
        appId: creds.appId,
        lastUpdated: nowIso(),
      };
      return { conn, info };
    }

    // Standard Deriv API Token (wss://ws.derivws.com/websockets/v3)
    const wsUrl = `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(creds.appId)}`;
    await conn.connect(wsUrl);

    const authRes = await conn.request({ authorize: creds.token });
    if (authRes.error) {
      await conn.close();
      throw new Error(authRes.error.message || 'Invalid Deriv API token.');
    }

    const auth = authRes.authorize;
    const isVirtual = Number(auth.is_virtual) === 1;
    const loginId = String(auth.loginid || '');

    // Subscribe to live balance updates
    const balRes = await conn.request({ balance: 1, subscribe: 1 }).catch(() => null);
    const liveBalance =
      balRes && !balRes.error && balRes.balance
        ? Number(balRes.balance.balance)
        : Number(auth.balance ?? 0);
    const currency =
      balRes && !balRes.error && balRes.balance?.currency
        ? String(balRes.balance.currency)
        : String(auth.currency || 'USD');

    const info: AccountInfo = {
      connected: true,
      authMode: 'api_token',
      loginId,
      accountType: isVirtual ? 'DEMO' : 'REAL',
      isVirtual,
      balance: liveBalance,
      currency,
      fullname: auth.fullname ? String(auth.fullname) : undefined,
      email: auth.email ? String(auth.email) : undefined,
      scopes: Array.isArray(auth.scopes) ? auth.scopes : undefined,
      appId: creds.appId,
      lastUpdated: nowIso(),
    };

    return { conn, info };
  }

  private attachAccountListeners(conn: DerivWsConnection): void {
    conn.onMessage((msg) => {
      if (msg.msg_type === 'balance' && msg.balance && this.account) {
        const nextBal = Number(msg.balance.balance);
        const nextCur = msg.balance.currency
          ? String(msg.balance.currency)
          : this.account.currency;
        const loginId = msg.balance.loginid
          ? String(msg.balance.loginid)
          : this.account.loginId;
        const isVirtual =
          typeof msg.balance.is_virtual === 'number'
            ? msg.balance.is_virtual === 1
            : this.account.isVirtual;

        this.account = {
          ...this.account,
          balance: nextBal,
          currency: nextCur,
          loginId,
          isVirtual,
          accountType: isVirtual ? 'DEMO' : 'REAL',
          lastUpdated: nowIso(),
        };
        this.emit('account', this.account);
      } else if (msg.msg_type === 'proposal_open_contract' && msg.proposal_open_contract) {
        const poc = msg.proposal_open_contract;
        const cid = String(poc.contract_id);
        if (this.subscribedPositionIds.has(cid)) {
          const sym = String(poc.underlying_symbol || poc.underlying || poc.symbol || '');
          const pos: OpenPosition = {
            id: cid,
            symbol: sym,
            contractType: String(poc.contract_type || ''),
            buyPrice: Number(poc.buy_price ?? 0),
            profit: Number(poc.profit ?? 0),
            currency: String(poc.currency || this.account?.currency || 'USD'),
            entrySpot: poc.entry_spot !== undefined ? Number(poc.entry_spot) : undefined,
            currentSpot: poc.current_spot !== undefined ? Number(poc.current_spot) : undefined,
            isSold: Boolean(poc.is_sold),
          };
          if (poc.is_sold) {
            this.positions.delete(cid);
            this.subscribedPositionIds.delete(cid);
            this.emit('mt_closed', {
              ...pos,
              entrySpot: extractPocEntrySpot(poc) ?? poc.entry_tick_display_value ?? poc.entry_spot,
              exitSpot: extractPocExitSpot(poc) ?? poc.exit_tick_display_value ?? poc.exit_tick,
              timestamp: nowIso(),
            });
          } else {
            this.positions.set(cid, pos);
          }
          this.emit('positions', Array.from(this.positions.values()));
        }
      }
    });
  }

  async connectAccount(params: {
    token: string;
    authMode?: AuthMode;
    accountId?: string;
    appId?: string;
    virtualToken?: string;
  }): Promise<AccountInfo> {
    const token = params.token.trim();
    if (!token) {
      throw new Error('Please enter your Deriv API token.');
    }
    if (this.session.status === 'running') {
      throw new Error('Stop the active trading session before switching accounts.');
    }

    const authMode: AuthMode =
      params.authMode ?? (token.startsWith('pat_') ? 'pat' : 'api_token');
    const appId =
      params.appId?.trim() ||
      (authMode === 'pat' ? DEFAULT_PAT_APP_ID : DEFAULT_WS_APP_ID);

    const creds = {
      token,
      authMode,
      accountId: params.accountId?.trim(),
      appId,
      virtualToken: params.virtualToken?.trim() || undefined,
    };

    const { conn, info } = await this.openAccountConnection(creds);

    if (this.accountConn) {
      await this.accountConn.close();
    }
    this.credentials = creds;
    this.accountConn = conn;
    this.account = info;
    this.cfCache.clear();
    this.attachAccountListeners(conn);
    this.startAccountKeepalive();

    this.session.currency = info.currency;
    this.saveConnectionToDisk(creds);
    this.emit('account', this.account);
    this.emit('session', this.session);
    this.addLog('info', `You are using your ${info.currency} account (${info.accountType} · ${info.loginId}).`);
    this.addLog(
      'info',
      `Connected ${info.accountType} account (${info.loginId}) · Balance ${info.balance.toFixed(2)} ${info.currency}`
    );

    // Refresh tick stream if appId changed
    this.startTickStream(this.tickMarket).catch(() => {});
    this.fetchPortfolio().catch(() => {});

    if (params.virtualToken?.trim()) {
      await this.connectVirtualToken({ token: params.virtualToken.trim() }).catch(() => {});
    }

    this.tpt.syncFromHostAccount().catch(() => {});

    return info;
  }

  private attachVirtualListeners(conn: DerivWsConnection): void {
    conn.onMessage((msg) => {
      if (msg.msg_type === 'balance' && msg.balance && this.virtualAccount) {
        const nextBal = Number(msg.balance.balance);
        const nextCur = msg.balance.currency
          ? String(msg.balance.currency)
          : this.virtualAccount.currency;
        const loginId = msg.balance.loginid
          ? String(msg.balance.loginid)
          : this.virtualAccount.loginId;
        const isVirtual =
          typeof msg.balance.is_virtual === 'number'
            ? msg.balance.is_virtual === 1
            : this.virtualAccount.isVirtual;

        this.virtualAccount = {
          ...this.virtualAccount,
          balance: nextBal,
          currency: nextCur,
          loginId,
          isVirtual,
          accountType: isVirtual ? 'DEMO' : 'REAL',
          lastUpdated: nowIso(),
        };
        this.emit('virtual_account', this.virtualAccount);
      }
    });
  }

  async connectVirtualToken(params: {
    token: string;
    authMode?: AuthMode;
    accountId?: string;
    appId?: string;
  }): Promise<VirtualAccountInfo> {
    const token = params.token.trim();
    if (!token) {
      throw new Error('Please enter a Virtual API or PAT token.');
    }

    const authMode: AuthMode =
      params.authMode ?? (token.startsWith('pat_') ? 'pat' : 'api_token');
    const appId =
      params.appId?.trim() ||
      (authMode === 'pat' ? DEFAULT_PAT_APP_ID : DEFAULT_WS_APP_ID);

    const vCreds = {
      token,
      authMode,
      accountId: params.accountId?.trim() || undefined,
      appId,
    };

    const { conn, info } = await this.openAccountConnection(vCreds);

    if (this.virtualConn) {
      await this.virtualConn.close().catch(() => {});
    }
    const vAccount: VirtualAccountInfo = {
      connected: true,
      authMode,
      accountId: vCreds.accountId,
      loginId: info.loginId,
      accountType: info.accountType,
      isVirtual: info.isVirtual,
      balance: info.balance,
      currency: info.currency,
      appId: info.appId,
      lastUpdated: nowIso(),
    };

    this.virtualCredentials = vCreds;
    this.virtualConn = conn;
    this.virtualAccount = vAccount;
    this.attachVirtualListeners(conn);
    this.startVirtualKeepalive();

    this.saveVirtualConnectionToDisk(vCreds);
    this.emit('virtual_account', this.virtualAccount);
    void this.tpt.syncVirtualConnectionFromHost().catch(() => {});
    this.addLog(
      'info',
      `Virtual Mode enabled (${vAccount.accountType} · ${vAccount.loginId} · ${vAccount.balance.toFixed(2)} ${vAccount.currency}).`
    );

    return vAccount;
  }

  async disconnectVirtualToken(): Promise<void> {
    if (this.virtualPingInterval) {
      clearInterval(this.virtualPingInterval);
      this.virtualPingInterval = null;
    }
    if (this.virtualConn) {
      await this.virtualConn.close().catch(() => {});
      this.virtualConn = null;
    }
    this.virtualCredentials = null;
    this.virtualAccount = null;
    this.clearVirtualConnectionFromDisk();

    if (this.credentials?.virtualToken) {
      this.credentials = { ...this.credentials, virtualToken: undefined };
      this.saveConnectionToDisk(this.credentials);
    }

    if (this.settings.virtual) {
      this.saveSettings({ ...this.settings, virtual: false });
    }

    this.emit('virtual_account', null);
    void this.tpt.syncVirtualConnectionFromHost().catch(() => {});
    this.addLog('info', 'Virtual token removed. Virtual strategies hidden until reconfigured.');
  }

  private isHardAuthError(message: string): boolean {
    const m = message.toLowerCase();
    return (
      m.includes('invalidtoken') ||
      m.includes('invalid deriv api token') ||
      m.includes('invalid token') ||
      m.includes('authorizationrequired') ||
      m.includes('pat authentication failed (401)') ||
      m.includes('pat authentication failed (403)')
    );
  }

  private isFatalTradingError(message: string): boolean {
    const m = message.toLowerCase();
    return (
      this.isHardAuthError(message) ||
      m.includes('credentials cleared') ||
      m.includes('insufficientbalance') ||
      m.includes('insufficient') ||
      m.includes('not available on') ||
      m.includes('not supported') ||
      m.includes('invalidstake') ||
      m.includes('stopped by user') ||
      m.includes('connect your deriv')
    );
  }

  private startAccountKeepalive(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
    }
    this.pingInterval = setInterval(() => {
      if (!this.credentials) return;
      const shouldStayHot =
        this.session.status === 'running' ||
        this.cloudBots.hasAnyRunningBot() ||
        this.tpt.isRunning();
      const c = this.accountConn;
      if (!c || !c.isOpen()) {
        if (shouldStayHot && !this.accountReconnectPromise) {
          void this.ensureAccountConn().catch(() => {});
        }
        return;
      }
      if (Date.now() - c.getLastActivityAt() > 55_000) {
        c.forceDisconnect();
        if (shouldStayHot && !this.accountReconnectPromise) {
          void this.ensureAccountConn().catch(() => {});
        }
        return;
      }
      c.request({ ping: 1 }, 12_000).catch(() => {
        if (this.accountConn === c) {
          c.forceDisconnect();
          if (shouldStayHot && !this.accountReconnectPromise) {
            void this.ensureAccountConn().catch(() => {});
          }
        }
      });
    }, 20_000);
  }

  private startVirtualKeepalive(): void {
    if (this.virtualPingInterval) {
      clearInterval(this.virtualPingInterval);
    }
    this.virtualPingInterval = setInterval(() => {
      if (!this.virtualCredentials?.token) return;
      const shouldStayHot =
        this.session.status === 'running' ||
        this.cloudBots.hasAnyRunningBot() ||
        this.tpt.isRunning();
      const vc = this.virtualConn;
      if (!vc || !vc.isOpen()) {
        if (shouldStayHot && !this.virtualReconnectPromise) {
          void this.ensureVirtualConn().catch(() => {});
        }
        return;
      }
      if (Date.now() - vc.getLastActivityAt() > 55_000) {
        vc.forceDisconnect();
        if (shouldStayHot && !this.virtualReconnectPromise) {
          void this.ensureVirtualConn().catch(() => {});
        }
        return;
      }
      vc.request({ ping: 1 }, 12_000).catch(() => {
        if (this.virtualConn === vc) {
          vc.forceDisconnect();
          if (shouldStayHot && !this.virtualReconnectPromise) {
            void this.ensureVirtualConn().catch(() => {});
          }
        }
      });
    }, 20_000);
  }

  private async ensureAccountConn(): Promise<DerivWsConnection> {
    if (this.accountConn?.isOpen()) return this.accountConn;

    if (!this.credentials) {
      try {
        if (fs.existsSync(CONNECTION_FILE)) {
          const parsed = JSON.parse(fs.readFileSync(CONNECTION_FILE, 'utf-8'));
          if (parsed && typeof parsed.token === 'string' && parsed.token.trim()) {
            const info = await this.connectAccount({
              token: parsed.token,
              authMode: parsed.authMode,
              accountId: parsed.accountId,
              appId: parsed.appId,
            });
            if (info && this.accountConn?.isOpen()) {
              return this.accountConn;
            }
          }
        }
      } catch {
        // fall through to error
      }
      throw new Error('Account credentials cleared');
    }

    if (!this.accountReconnectPromise) {
      const creds = this.credentials;
      this.accountReconnectPromise = (async () => {
        let delay = 1000;
        let lastErr: Error = new Error('Failed to reconnect to Deriv WebSocket.');
        for (let attempt = 0; attempt < 6; attempt++) {
          if (
            this.stopRequested &&
            !this.cloudBots.hasAnyRunningBot() &&
            !this.tpt.isRunning()
          )
            throw new Error('Stopped by user');
          try {
            const { conn, info } = await this.openAccountConnection(creds);
            if (this.accountConn && this.accountConn !== conn) {
              await this.accountConn.close().catch(() => {});
            }
            this.accountConn = conn;
            this.account = info;
            this.attachAccountListeners(conn);
            this.startAccountKeepalive();
            this.emit('account', this.account);
            this.addLog('info', 'Reconnected to Deriv WebSocket.');
            return conn;
          } catch (err: any) {
            lastErr = err instanceof Error ? err : new Error(String(err));
            if (this.isHardAuthError(lastErr.message)) {
              throw lastErr;
            }
            if (attempt < 5) {
              await sleep(delay);
              delay = Math.min(delay * 2, 10_000);
            }
          }
        }
        throw lastErr;
      })().finally(() => {
        this.accountReconnectPromise = null;
      });
    }

    return this.accountReconnectPromise;
  }

  async ensureAccountConnected(): Promise<boolean> {
    try {
      await this.ensureAccountConn();
      if (this.virtualCredentials?.token && !this.virtualConn?.isOpen()) {
        await this.ensureVirtualConn().catch(() => {});
      }
      return Boolean(this.account?.connected && this.accountConn?.isOpen());
    } catch {
      return false;
    }
  }

  private async ensureVirtualConn(): Promise<DerivWsConnection> {
    if (!this.virtualCredentials?.token) {
      throw new Error('Virtual API / PAT token is not configured in Settings.');
    }
    if (this.virtualConn?.isOpen()) return this.virtualConn;

    if (!this.virtualReconnectPromise) {
      const vCreds = this.virtualCredentials;
      this.virtualReconnectPromise = (async () => {
        let delay = 1000;
        let lastErr: Error = new Error('Failed to reconnect Virtual Deriv WebSocket.');
        for (let attempt = 0; attempt < 5; attempt++) {
          if (
            this.stopRequested &&
            !this.cloudBots.hasAnyRunningBot() &&
            !this.tpt.isRunning()
          )
            throw new Error('Stopped by user');
          try {
            const { conn, info } = await this.openAccountConnection(vCreds);
            if (this.virtualConn && this.virtualConn !== conn) {
              await this.virtualConn.close().catch(() => {});
            }
            this.virtualConn = conn;
            this.virtualAccount = {
              connected: true,
              authMode: vCreds.authMode,
              accountId: vCreds.accountId,
              loginId: info.loginId,
              accountType: info.accountType,
              isVirtual: info.isVirtual,
              balance: info.balance,
              currency: info.currency,
              appId: info.appId,
              lastUpdated: nowIso(),
            };
            this.attachVirtualListeners(conn);
            this.startVirtualKeepalive();
            this.emit('virtual_account', this.virtualAccount);
            return conn;
          } catch (err: any) {
            lastErr = err instanceof Error ? err : new Error(String(err));
            if (this.isHardAuthError(lastErr.message)) {
              throw lastErr;
            }
            if (attempt < 4) {
              await sleep(delay);
              delay = Math.min(delay * 2, 8000);
            }
          }
        }
        throw lastErr;
      })().finally(() => {
        this.virtualReconnectPromise = null;
      });
    }

    return this.virtualReconnectPromise;
  }

  async refreshBalance(): Promise<AccountInfo> {
    if (!this.accountConn || !this.credentials) {
      throw new Error('No account connected.');
    }
    if (!this.accountConn.isOpen()) {
      const { conn, info } = await this.openAccountConnection(this.credentials);
      this.accountConn = conn;
      this.account = info;
      this.attachAccountListeners(conn);
      this.emit('account', this.account);
      return info;
    }
    const res = await this.accountConn.request({ balance: 1 });
    if (res.error) throw new Error(res.error.message);
    if (this.account && res.balance) {
      this.account = {
        ...this.account,
        balance: Number(res.balance.balance),
        currency: String(res.balance.currency || this.account.currency),
        lastUpdated: nowIso(),
      };
      this.emit('account', this.account);
    }
    return this.account!;
  }

  async disconnectAccount(): Promise<void> {
    if (this.session.status === 'running') {
      await this.stopSession();
      if (this.activeLoopPromise) {
        await this.activeLoopPromise.catch(() => {});
      }
    }
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.accountConn) {
      await this.accountConn.close();
      this.accountConn = null;
    }
    this.credentials = null;
    this.account = null;
    this.positions.clear();
    this.subscribedPositionIds.clear();
    this.cfCache.clear();
    this.clearConnectionFromDisk();
    this.tpt.clearSyncedAccount().catch(() => {});
    this.emit('account', null);
    this.emit('positions', []);
    this.addLog('info', 'Account disconnected and token cleared from memory.');
  }

  // ---------- MetaTrader Instant Orders & Positions ----------
  async fetchPortfolio(): Promise<OpenPosition[]> {
    if (!this.accountConn || !this.credentials) return [];
    if (!this.accountConn.isOpen()) {
      const { conn, info } = await this.openAccountConnection(this.credentials);
      this.accountConn = conn;
      this.account = info;
      this.attachAccountListeners(conn);
    }
    const res = await this.accountConn.request({ portfolio: 1 });
    if (res.error) throw new Error(res.error.message);
    const contracts: any[] = res.portfolio?.contracts ?? [];
    const activeIds = new Set<string>();
    for (const c of contracts) {
      const cid = String(c.contract_id);
      activeIds.add(cid);
      if (!this.positions.has(cid)) {
        this.positions.set(cid, {
          id: cid,
          symbol: String(c.symbol || c.underlying || ''),
          contractType: String(c.contract_type || ''),
          buyPrice: Number(c.buy_price ?? 0),
          profit: 0,
          currency: this.account?.currency || 'USD',
        });
      }
      if (!this.subscribedPositionIds.has(cid)) {
        this.subscribedPositionIds.add(cid);
        this.accountConn
          .request({
            proposal_open_contract: 1,
            contract_id: Number(cid) || cid,
            subscribe: 1,
          })
          .catch(() => {});
      }
    }
    for (const cid of Array.from(this.positions.keys())) {
      if (!activeIds.has(cid)) {
        this.positions.delete(cid);
        this.subscribedPositionIds.delete(cid);
      }
    }
    const list = Array.from(this.positions.values());
    this.emit('positions', list);
    return list;
  }

  async placeManualOrder(params: {
    symbol: string;
    contractType: string;
    stake: number;
    multiplier?: number;
    duration?: number;
    durationUnit?: string;
  }): Promise<OpenPosition> {
    if (!this.account || !this.credentials || !this.accountConn) {
      throw new Error('Connect your Deriv API token before placing an order.');
    }
    if (!this.accountConn.isOpen()) {
      const { conn, info } = await this.openAccountConnection(this.credentials);
      this.accountConn = conn;
      this.account = info;
      this.attachAccountListeners(conn);
    }

    const stake = Number(params.stake);
    if (!Number.isFinite(stake) || stake <= 0) {
      throw new Error('Order stake must be greater than 0.');
    }

    const symbolKey = this.credentials.authMode === 'pat' ? 'underlying_symbol' : 'symbol';
    const currency = this.account.currency || 'USD';
    const orderParams: Record<string, unknown> = {
      amount: stake,
      basis: 'stake',
      contract_type: params.contractType,
      currency,
      [symbolKey]: params.symbol,
    };

    if (params.contractType === 'MULTUP' || params.contractType === 'MULTDOWN') {
      orderParams.multiplier = params.multiplier ?? 100;
    } else {
      orderParams.duration = params.duration ?? 1;
      orderParams.duration_unit = params.durationUnit ?? 'm';
    }

    const buyRes = await this.accountConn.request({
      buy: 1,
      price: stake,
      parameters: orderParams,
    });
    if (buyRes.error) {
      throw new Error(buyRes.error.message || 'Order rejected by Deriv.');
    }

    const cid = String(buyRes.buy.contract_id);
    const pos: OpenPosition = {
      id: cid,
      symbol: params.symbol,
      contractType: params.contractType,
      buyPrice: Number(buyRes.buy.buy_price ?? stake),
      profit: 0,
      currency,
    };
    this.positions.set(cid, pos);
    this.subscribedPositionIds.add(cid);
    this.emit('positions', Array.from(this.positions.values()));

    this.accountConn
      .request({
        proposal_open_contract: 1,
        contract_id: Number(cid) || cid,
        subscribe: 1,
      })
      .catch(() => {});

    return pos;
  }

  async closePosition(contractId: string): Promise<void> {
    if (!this.accountConn || !this.accountConn.isOpen()) {
      throw new Error('Deriv account connection is not active.');
    }
    const res = await this.accountConn.request({
      sell: Number(contractId) || contractId,
      price: 0,
    });
    if (res.error) {
      throw new Error(res.error.message || 'Could not close position.');
    }
  }

  // ---------- Trading Helpers ----------
  private validateSettings(s: BotSettings): void {
    s.everyTick = Boolean(s.everyTick);
    if (s.mode !== 'hybrid' && s.mode !== 'dual_sync') {
      s.mode = 'single';
    }
    if (!MARKET_DECIMALS[s.market]) {
      throw new Error('Select a valid market.');
    }
    s.fixedMart = Boolean(s.fixedMart);
    if (s.mode === 'dual_sync') {
      const validPairs = ['rise_fall', 'over4_under5', 'even_odd', 'only_ups_downs'] as const;
      const chosenPair = validPairs.includes(s.dualSyncPair as any)
        ? s.dualSyncPair!
        : 'even_odd';
      s.dualSyncPair = chosenPair;
      const pairCfg = getDualSyncPairConfig(chosenPair);
      s.types = [pairCfg.tradeType];
      s.everyTick = false;
      s.mart = !s.fixedMart;
      s.recoveryEnabled = false;
      s.analysisStreamEnabled = false;
    } else {
      if (!s.types || s.types.length === 0) {
        throw new Error('Select at least one trade type.');
      }
      if (s.mode === 'hybrid' && s.types.length < 2) {
        throw new Error('Hybrid mode requires at least 2 trade types.');
      }
      if (s.everyTick) {
        for (const t of s.types) {
          if (!isEveryTickSupportedType(t)) {
            throw new Error(
              `${t} is not supported in Trade on Every Tick mode (1-tick contracts only).`
            );
          }
        }
        s.ticks = 1;
        s.martTickStep = 0;
      }
    }
    const minStake = s.types.includes('Accumulator') ? 1.0 : 0.01;
    if (s.fixedMart) {
      s.mart = false;
      const rawList = Array.isArray(s.fixedMartStakes) ? s.fixedMartStakes : [];
      if (rawList.length === 0) {
        s.fixedMartStakes = normalizeFixedMartStakes(DEFAULT_FIXED_MART_STAKES, minStake);
      } else {
        const cleanedList: number[] = [];
        for (let i = 0; i < rawList.length; i += 1) {
          const val = Number(rawList[i]);
          if (!Number.isFinite(val) || val < minStake || val > MAX_FIXED_MART_STAKE) {
            throw new Error(
              `Fixed Martingale Item #${i + 1} must be between ${minStake} and ${MAX_FIXED_MART_STAKE}.`
            );
          }
          cleanedList.push(roundStake(val));
        }
        s.fixedMartStakes = cleanedList;
      }
    } else {
      if (Array.isArray(s.fixedMartStakes) && s.fixedMartStakes.length > 0) {
        s.fixedMartStakes = normalizeFixedMartStakes(s.fixedMartStakes, 0.01);
      } else {
        s.fixedMartStakes = [...DEFAULT_FIXED_MART_STAKES];
      }
      if (!Number.isFinite(s.stake) || s.stake < minStake || s.stake > 5000) {
        throw new Error(`Stake must be between ${minStake} and 5000.`);
      }
    }
    const needsDur = s.types.some((t) => t !== 'Accumulator');
    const hasBarrier = s.types.some((t) => BARRIER_TYPES.includes(t) || t === 'Dual H/L');
    const { minTicks, maxTicks } = getTicksBoundsForTypes(s.types, hasBarrier);
    if (needsDur && (!Number.isInteger(s.ticks) || s.ticks < minTicks || s.ticks > maxTicks)) {
      throw new Error(`Duration must be an integer between ${minTicks} and ${maxTicks} ticks.`);
    }
    s.dualOuPredictions = normalizeDualOuPredictions(s.dualOuPredictions);
    s.dualHlAutoPercent = Boolean(s.dualHlAutoPercent);
    s.dualHlBarrier5050 = Boolean(s.dualHlBarrier5050);
    s.dualHlTargetPercent = Math.max(10, Math.min(90, Number(s.dualHlTargetPercent ?? 50) || 50));
    if (s.types.includes('Dual H/L') && (s.dualHlBarrier5050 || s.dualHlAutoPercent)) {
      const resolved = resolveDualHlBarriers({
        market: s.market,
        ticks: this.getTicksForMarket(s.market),
        barrier5050: s.dualHlBarrier5050,
        autoPercent: s.dualHlAutoPercent,
        targetPercent: s.dualHlTargetPercent,
        manualBarriers: s.barriers,
      });
      s.barriers = { ...s.barriers, Higher: resolved.Higher, Lower: resolved.Lower };
    }
    for (const t of s.types) {
      if (t === 'Higher' || t === 'Lower' || t === 'Dual H/L') {
        const checkList: ('Higher' | 'Lower')[] =
          t === 'Dual H/L' ? ['Higher', 'Lower'] : [t];
        for (const bt of checkList) {
          const b = s.barriers[bt];
          if (!b || !/^[+-][0-9]+(\.[0-9]+)?$/.test(b.trim())) {
            throw new Error(`Barrier for ${bt} must be a signed offset like +0.5 or -0.5.`);
          }
        }
      }
      if (t === 'Accumulator') {
        if (![0.01, 0.02, 0.03, 0.04, 0.05].includes(Number(s.growth.toFixed(2)))) {
          throw new Error('Accumulator growth rate must be 1% to 5%.');
        }
        if (!Number.isFinite(s.atp) || s.atp < 0.01) {
          throw new Error('Accumulator limit take profit must be >= 0.01.');
        }
      }
    }
    if (s.mart) {
      if (!Number.isFinite(s.mult) || s.mult < 1.1 || s.mult > 100) {
        throw new Error('Martingale multiplier must be between 1.1 and 100.');
      }
    }
    if (s.mart || s.fixedMart) {
      if (minTicks >= maxTicks) {
        s.martTickStep = 0;
      } else if (!s.everyTick && s.martTickStep > 0) {
        if (s.martTickStep < 1 || s.martTickStep > 50) {
          throw new Error('Martingale tick step must be between 1 and 50.');
        }
        if (s.martTicks < minTicks || s.martTicks > maxTicks || s.martTicks === s.ticks) {
          throw new Error(
            `Martingale alternate ticks must be ${minTicks}-${maxTicks} and different from normal duration.`
          );
        }
      }
    }
    if (!this.hasVirtualToken()) {
      s.virtual = false;
    }
    if (s.virtual && (s.vneed < 1 || s.vneed > 50)) {
      throw new Error('Virtual losses required must be between 1 and 50.');
    }
    if (!Number.isFinite(s.tp) || s.tp <= 0) {
      throw new Error('Take profit must be greater than 0.');
    }
    if (!Number.isFinite(s.sl) || s.sl <= 0) {
      throw new Error('Stop loss must be greater than 0.');
    }
    s.recoveryEnabled = Boolean(s.recoveryEnabled);
    s.analysisStreamEnabled = Boolean(s.analysisStreamEnabled);
    s.analysisSignalGate = Boolean(s.analysisSignalGate);
    if (s.recoveryEnabled) {
      const recType = s.recoveryType || 'Over';
      if (!ALL_TRADE_TYPES.includes(recType)) {
        throw new Error('Select a valid Recovery Contract Type.');
      }
      s.recoveryType = recType;
      s.recoveryDualOuPredictions = normalizeDualOuPredictions(
        s.recoveryDualOuPredictions ?? s.dualOuPredictions
      );
      if (s.everyTick && !isEveryTickSupportedType(recType)) {
        throw new Error(
          `Recovery contract ${recType} is not supported in Trade on Every Tick mode (1-tick contracts only).`
        );
      }
      s.recoveryDualHlAutoPercent = Boolean(s.recoveryDualHlAutoPercent);
      s.recoveryDualHlBarrier5050 = Boolean(s.recoveryDualHlBarrier5050);
      s.recoveryDualHlTargetPercent = Math.max(
        10,
        Math.min(90, Number(s.recoveryDualHlTargetPercent ?? 50) || 50)
      );
      if (
        recType === 'Dual H/L' &&
        (s.recoveryDualHlBarrier5050 || s.recoveryDualHlAutoPercent)
      ) {
        const resolvedRec = resolveDualHlBarriers({
          market: s.market,
          ticks: this.getTicksForMarket(s.market),
          barrier5050: s.recoveryDualHlBarrier5050,
          autoPercent: s.recoveryDualHlAutoPercent,
          targetPercent: s.recoveryDualHlTargetPercent,
          manualBarriers: s.recoveryBarriers || s.barriers,
        });
        s.recoveryBarriers = {
          ...(s.recoveryBarriers || {}),
          Higher: resolvedRec.Higher,
          Lower: resolvedRec.Lower,
        };
      }
      if (recType === 'Higher' || recType === 'Lower' || recType === 'Dual H/L') {
        const recBarriers = s.recoveryBarriers || s.barriers;
        const checkList: ('Higher' | 'Lower')[] =
          recType === 'Dual H/L' ? ['Higher', 'Lower'] : [recType];
        for (const bt of checkList) {
          const b = recBarriers?.[bt] ?? (bt === 'Higher' ? '+0.5' : '-0.5');
          if (!/^[+-][0-9]+(\.[0-9]+)?$/.test(b.trim())) {
            throw new Error(`Recovery barrier for ${bt} must be a signed offset like +0.5 or -0.5.`);
          }
        }
      }
      if (recType === 'Accumulator') {
        const recGrowth = s.recoveryGrowth ?? s.growth ?? 0.02;
        const recAtp = s.recoveryAtp ?? s.atp ?? 1.0;
        if (![0.01, 0.02, 0.03, 0.04, 0.05].includes(Number(recGrowth.toFixed(2)))) {
          throw new Error('Recovery Accumulator growth rate must be 1% to 5%.');
        }
        if (!Number.isFinite(recAtp) || recAtp < 0.01) {
          throw new Error('Recovery Accumulator limit order TP must be >= 0.01.');
        }
        s.recoveryGrowth = recGrowth;
        s.recoveryAtp = recAtp;
      }
      if (!s.everyTick && recType !== 'Accumulator' && s.recoveryTicks !== undefined) {
        const { minTicks: recMinTicks, maxTicks: recMaxTicks } = getTicksBoundsForTypes(
          [recType],
          recType === 'Higher' || recType === 'Lower' || recType === 'Dual H/L'
        );
        if (
          !Number.isInteger(s.recoveryTicks) ||
          s.recoveryTicks < recMinTicks ||
          s.recoveryTicks > recMaxTicks
        ) {
          throw new Error(
            `Recovery duration must be between ${recMinTicks} and ${recMaxTicks} ticks.`
          );
        }
      }
    }
    const rawSwitchMode = s.marketSwitchMode;
    s.marketSwitchMode =
      rawSwitchMode === 'on_loss' || rawSwitchMode === 'on_trade' ? rawSwitchMode : 'off';
    const validPool = Array.isArray(s.marketSwitchPool)
      ? Array.from(new Set(s.marketSwitchPool.filter((sym) => Boolean(MARKET_DECIMALS[sym]))))
      : [];
    s.marketSwitchPool =
      validPool.length >= 2 ? validPool : MARKETS.map((m) => m.symbol);
  }

  private pickParam(s: BotSettings, t: TradeType): string | number | null {
    if (DIGIT_TYPES.includes(t)) {
      const dt = t as 'Differs' | 'Match' | 'Over' | 'Under';
      const fixed = s.digits[dt];
      if (fixed !== null && fixed !== undefined) return fixed;
      const pool = VALID_DIGITS[dt];
      return pool[Math.floor(Math.random() * pool.length)];
    }
    if (BARRIER_TYPES.includes(t)) {
      return s.barriers[t as 'Higher' | 'Lower'] ?? '+0.5';
    }
    return null;
  }

  private pickRecoveryParam(s: BotSettings, t: TradeType): string | number | null {
    if (DIGIT_TYPES.includes(t)) {
      const dt = t as 'Differs' | 'Match' | 'Over' | 'Under';
      const fixed = s.recoveryDigits?.[dt];
      if (fixed !== null && fixed !== undefined) return fixed;
      const pool = VALID_DIGITS[dt];
      return pool[Math.floor(Math.random() * pool.length)];
    }
    if (BARRIER_TYPES.includes(t)) {
      const bt = t as 'Higher' | 'Lower';
      return s.recoveryBarriers?.[bt] ?? s.barriers[bt] ?? (bt === 'Higher' ? '+0.5' : '-0.5');
    }
    return null;
  }

  private buildMarketPool(s: BotSettings): string[] {
    if (!s.marketSwitchMode || s.marketSwitchMode === 'off') {
      return [s.market];
    }
    const allSyms = MARKETS.map((m) => m.symbol);
    const validPool = Array.isArray(s.marketSwitchPool)
      ? s.marketSwitchPool.filter((sym) => Boolean(MARKET_DECIMALS[sym]))
      : [];
    const basePool = validPool.length >= 2 ? validPool : allSyms;
    const deduped = Array.from(new Set([s.market, ...basePool]));
    return deduped.length >= 2 ? deduped : allSyms;
  }

  private getTicksForMarket(market: string): TickPoint[] {
    if (market === this.tickMarket && this.ticks.length > 0) {
      return this.ticks;
    }
    const multi = this.multiTicks[market];
    if (multi && multi.length > 0) {
      return multi.slice(-60);
    }
    return this.ticks;
  }

  private syncActiveChartMarket(market: string): void {
    this.tickMarket = market;
    const buffered = (this.multiTicks[market] ?? []).slice(-60);
    this.ticks = buffered;
    this.emit('ticks', { market, ticks: buffered });
  }

  private resolveExecutionParams(
    s: BotSettings,
    baseType: TradeType,
    inRecovery: boolean,
    activeMarket?: string
  ): {
    effectiveType: TradeType;
    param: string | number | null;
    effectiveSettings: BotSettings;
    useRecovery: boolean;
    analysisStrategy: string | null;
    analysisSignal: AnalysisStrategySignalState;
  } {
    const market = activeMarket || s.market;
    const useRecovery = Boolean(s.recoveryEnabled && inRecovery && s.recoveryType);
    const effectiveType: TradeType = useRecovery ? s.recoveryType! : baseType;
    const marketTicks = this.getTicksForMarket(market);
    let effectiveBarriers = useRecovery
      ? {
          Higher: s.recoveryBarriers?.Higher ?? s.barriers.Higher ?? '+0.5',
          Lower: s.recoveryBarriers?.Lower ?? s.barriers.Lower ?? '-0.5',
        }
      : {
          Higher: s.barriers.Higher ?? '+0.5',
          Lower: s.barriers.Lower ?? '-0.5',
        };
    if (effectiveType === 'Dual H/L') {
      const resolvedDual = resolveDualHlBarriers({
        market,
        ticks: marketTicks,
        barrier5050: useRecovery ? s.recoveryDualHlBarrier5050 : s.dualHlBarrier5050,
        autoPercent: useRecovery ? s.recoveryDualHlAutoPercent : s.dualHlAutoPercent,
        targetPercent: useRecovery ? s.recoveryDualHlTargetPercent : s.dualHlTargetPercent,
        manualBarriers: effectiveBarriers,
      });
      effectiveBarriers = { Higher: resolvedDual.Higher, Lower: resolvedDual.Lower };
    }
    const effectiveGrowth = useRecovery ? (s.recoveryGrowth ?? s.growth) : s.growth;
    const effectiveAtp = useRecovery ? (s.recoveryAtp ?? s.atp) : s.atp;
    const effectiveDualOu = normalizeDualOuPredictions(
      useRecovery ? s.recoveryDualOuPredictions ?? s.dualOuPredictions : s.dualOuPredictions
    );
    const effectiveSettings: BotSettings =
      market !== s.market ||
      useRecovery ||
      effectiveType === 'Dual H/L' ||
      effectiveType === 'Dual O5/U4'
        ? {
            ...s,
            market,
            barriers: effectiveBarriers,
            dualOuPredictions: effectiveDualOu,
            growth: effectiveGrowth,
            atp: effectiveAtp,
          }
        : s;

    let param: string | number | null = useRecovery
      ? this.pickRecoveryParam(s, effectiveType)
      : this.pickParam(s, effectiveType);
    let analysisStrategy: string | null = null;
    let analysisSignal: AnalysisStrategySignalState = 'ENTER';

    if (s.analysisStreamEnabled) {
      const preferredId = s.analysisStrategyByType?.[effectiveType];
      const strat = pickActiveAnalysisStrategy(
        this.getTicksForMarket(market),
        market,
        effectiveType,
        preferredId,
        {
          growth: effectiveGrowth,
          barriers: effectiveBarriers,
          dualOuPredictions: effectiveDualOu,
        }
      );
      if (strat) {
        analysisStrategy = strat.name;
        analysisSignal = strat.signal;
        if (DIGIT_TYPES.includes(effectiveType) && strat.predictedDigit !== undefined) {
          const dt = effectiveType as 'Differs' | 'Match' | 'Over' | 'Under';
          const allowed = VALID_DIGITS[dt];
          if (allowed.includes(strat.predictedDigit)) {
            param = strat.predictedDigit;
          } else {
            param = Math.max(allowed[0], Math.min(allowed[allowed.length - 1], strat.predictedDigit));
          }
        } else if (BARRIER_TYPES.includes(effectiveType) && strat.predictedBarrier) {
          param = strat.predictedBarrier;
        }
      }
    }

    return {
      effectiveType,
      param,
      effectiveSettings,
      useRecovery,
      analysisStrategy,
      analysisSignal,
    };
  }

  private makeLabel(
    s: BotSettings,
    t: TradeType,
    param: string | number | null,
    opts?: { isRecovery?: boolean; strategyName?: string | null; legStakes?: [number, number] }
  ): string {
    let base: string;
    if (t === 'Accumulator') base = `Accumulator ${Math.round(s.growth * 100)}%`;
    else if (t === 'Dual H/L') base = `Dual H${s.barriers.Higher}/L${s.barriers.Lower}`;
    else if (t === 'Dual O5/U4') {
      const preds = normalizeDualOuPredictions(s.dualOuPredictions);
      base = `Dual Over ${preds.over} / Under ${preds.under}`;
    } else if (t === 'Dual Rise/Fall') base = 'Dual Sync Rise / Fall';
    else if (t === 'Dual O4/U5') base = 'Dual Sync Over 4 / Under 5';
    else if (t === 'Dual Even/Odd') base = 'Dual Sync Even / Odd';
    else if (t === 'Dual Only Ups/Downs') base = 'Dual Only Ups / Downs';
    else base = param !== null ? `${t} ${param}` : t;

    const tags: string[] = [];
    if (opts?.legStakes) {
      tags.push(`${opts.legStakes[0].toFixed(2)} / ${opts.legStakes[1].toFixed(2)}`);
    }
    if (opts?.isRecovery) tags.push('Rec');
    if (opts?.strategyName) tags.push(opts.strategyName);
    return tags.length > 0 ? `${base} · ${tags.join(' · ')}` : base;
  }

  private mapContractType(t: TradeType, authMode: AuthMode): string {
    switch (t) {
      case 'Differs':
        return 'DIGITDIFF';
      case 'Match':
        return 'DIGITMATCH';
      case 'Over':
        return 'DIGITOVER';
      case 'Under':
        return 'DIGITUNDER';
      case 'Even':
        return 'DIGITEVEN';
      case 'Odd':
        return 'DIGITODD';
      case 'Rise':
        return 'CALL';
      case 'Fall':
        return 'PUT';
      case 'Higher':
        return authMode === 'pat' ? 'HIGHER' : 'CALL';
      case 'Lower':
        return authMode === 'pat' ? 'LOWER' : 'PUT';
      case 'Only Ups':
        return 'RUNHIGH';
      case 'Only Downs':
        return 'RUNLOW';
      case 'Accumulator':
        return 'ACCU';
      default:
        return 'CALL';
    }
  }

  private buildProposal(
    s: BotSettings,
    t: TradeType,
    param: string | number | null,
    stake: number,
    currency: string,
    ticks: number,
    authMode: AuthMode
  ): Record<string, unknown> {
    const symbolKey = authMode === 'pat' ? 'underlying_symbol' : 'symbol';

    if (t === 'Accumulator') {
      return {
        proposal: 1,
        amount: stake,
        basis: 'stake',
        contract_type: 'ACCU',
        currency,
        growth_rate: s.growth,
        [symbolKey]: s.market,
        limit_order: { take_profit: s.atp },
      };
    }

    const req: Record<string, unknown> = {
      proposal: 1,
      amount: stake,
      basis: 'stake',
      contract_type: this.mapContractType(t, authMode),
      currency,
      duration: ticks,
      duration_unit: 't',
      [symbolKey]: s.market,
    };

    if (param !== null) {
      req.barrier = String(param);
    }
    return req;
  }

  private dualLegs(
    s: BotSettings,
    t: TradeType,
    authMode: AuthMode
  ): Array<{ ctype: string; barrier?: string }> {
    if (t === 'Dual O5/U4') {
      const preds = normalizeDualOuPredictions(s.dualOuPredictions);
      return [
        { ctype: 'DIGITOVER', barrier: String(preds.over) },
        { ctype: 'DIGITUNDER', barrier: String(preds.under) },
      ];
    }
    if (t === 'Dual O4/U5') {
      return [
        { ctype: 'DIGITOVER', barrier: '4' },
        { ctype: 'DIGITUNDER', barrier: '5' },
      ];
    }
    if (t === 'Dual Rise/Fall') {
      return [
        { ctype: 'CALL' },
        { ctype: 'PUT' },
      ];
    }
    if (t === 'Dual Even/Odd') {
      return [
        { ctype: 'DIGITEVEN' },
        { ctype: 'DIGITODD' },
      ];
    }
    if (t === 'Dual Only Ups/Downs') {
      return [
        { ctype: 'RUNHIGH' },
        { ctype: 'RUNLOW' },
      ];
    }
    return [
      {
        ctype: authMode === 'pat' ? 'HIGHER' : 'CALL',
        barrier: s.barriers.Higher ?? '+0.5',
      },
      {
        ctype: authMode === 'pat' ? 'LOWER' : 'PUT',
        barrier: s.barriers.Lower ?? '-0.5',
      },
    ];
  }

  private async checkBarrierContract(
    conn: DerivWsConnection,
    market: string,
    t: 'Higher' | 'Lower',
    ticks: number,
    authMode: AuthMode
  ): Promise<void> {
    if (!this.cfCache.has(market)) {
      const res = await conn.request({ contracts_for: market });
      if (res.error) throw new Error(res.error.message);
      this.cfCache.set(market, res.contracts_for?.available ?? []);
    }
    const available = this.cfCache.get(market)!;
    const targetType = this.mapContractType(t, authMode);
    const matching = available.filter((c) => {
      if (c.contract_type !== targetType) return false;
      if (authMode === 'api_token' && c.barrier_category) {
        return c.barrier_category !== 'euro_atm';
      }
      return true;
    });

    if (matching.length === 0) {
      // Fallback: check any matching contract_type
      const anyType = available.filter((c) => c.contract_type === targetType);
      if (anyType.length === 0) {
        throw new Error(`${t} is not available on ${market}.`);
      }
    }

    const candidates = matching.length > 0 ? matching : available.filter((c) => c.contract_type === targetType);
    const parseTicks = (v: unknown): number | null => {
      const str = String(v ?? '');
      return str.endsWith('t') && /^\d+$/.test(str.slice(0, -1))
        ? Number(str.slice(0, -1))
        : null;
    };

    for (const c of candidates) {
      const lo = parseTicks(c.min_contract_duration);
      const hi = parseTicks(c.max_contract_duration);
      if (lo !== null && hi !== null && ticks >= lo && ticks <= hi) {
        return;
      }
    }

    if (candidates.length > 0 && ticks < 5) {
      throw new Error(
        `${t} on ${market}: ${ticks} ticks not supported (allowed ${candidates[0].min_contract_duration} to ${candidates[0].max_contract_duration}).`
      );
    }
  }

  private async fetchActiveSymbolsList(conn?: DerivWsConnection): Promise<any[]> {
    if (this.activeSymbolsCache && Date.now() - this.activeSymbolsCache.fetchedAt < 300_000) {
      return this.activeSymbolsCache.symbols;
    }
    const targetConn = conn && conn.isOpen() ? conn : this.accountConn ?? this.tickConn;
    if (!targetConn?.isOpen()) return [];
    const res = await targetConn
      .request({ active_symbols: 'brief', product_type: 'basic' }, 10_000)
      .catch(() => null);
    if (res && !res.error && Array.isArray(res.active_symbols)) {
      this.activeSymbolsCache = { fetchedAt: Date.now(), symbols: res.active_symbols };
      return res.active_symbols;
    }
    return this.activeSymbolsCache?.symbols ?? [];
  }

  private async withDataConn<T>(fn: (conn: DerivWsConnection) => Promise<T>): Promise<T> {
    if (this.accountConn?.isOpen()) {
      return fn(this.accountConn);
    }
    if (this.tickConn?.isOpen()) {
      return fn(this.tickConn);
    }
    const temp = new DerivWsConnection();
    await temp.connect(PUBLIC_WS_URL, 15_000, { 'Deriv-App-ID': DERIV_DATA_APP_ID });
    try {
      return await fn(temp);
    } finally {
      await temp.close();
    }
  }

  async getActiveSymbols(): Promise<any[]> {
    return this.withDataConn((conn) => this.fetchActiveSymbolsList(conn));
  }

  async getContractsFor(market: string): Promise<any[]> {
    const sym = String(market || 'R_100').trim();
    if (!this.cfCache.has(sym)) {
      const available = await this.withDataConn(async (conn) => {
        const res = await conn.request({ contracts_for: sym });
        if (res.error) throw new Error(res.error.message);
        return res.contracts_for?.available ?? [];
      });
      this.cfCache.set(sym, available);
    }
    return this.cfCache.get(sym) ?? [];
  }

  private async checkActiveSymbolAndContractsFor(
    conn: DerivWsConnection,
    market: string,
    contractTypes: string[],
    ticks: number
  ): Promise<void> {
    const symbols = await this.fetchActiveSymbolsList(conn);
    if (symbols.length > 0) {
      const found = symbols.find((item) => item?.symbol === market);
      if (found && found.exchange_is_open === 0) {
        throw new Error(`Market ${market} is currently closed according to active_symbols.`);
      }
    }

    if (!this.cfCache.has(market)) {
      const res = await conn.request({ contracts_for: market });
      if (res.error) throw new Error(res.error.message);
      this.cfCache.set(market, res.contracts_for?.available ?? []);
    }
    const available = this.cfCache.get(market) ?? [];
    const parseTicks = (v: unknown): number | null => {
      const str = String(v ?? '');
      return str.endsWith('t') && /^\d+$/.test(str.slice(0, -1))
        ? Number(str.slice(0, -1))
        : null;
    };

    for (const ctype of contractTypes) {
      const matching = available.filter((c) => c.contract_type === ctype);
      if (matching.length === 0) {
        throw new Error(`${ctype} (Only Ups/Downs) is not available on ${market}.`);
      }
      const validTickRange = matching.some((c) => {
        const lo = parseTicks(c.min_contract_duration);
        const hi = parseTicks(c.max_contract_duration);
        return lo !== null && hi !== null && ticks >= lo && ticks <= hi;
      });
      if (!validTickRange) {
        throw new Error(
          `${ctype} on ${market}: ${ticks} ticks not supported (allowed ${matching[0].min_contract_duration} to ${matching[0].max_contract_duration}).`
        );
      }
    }
  }

  private async waitSettled(
    conn: DerivWsConnection,
    contractIds: string[],
    ensureConn: () => Promise<DerivWsConnection>,
    onEntrySpot?: (
      entrySpot: number,
      currentSpot?: number,
      profit?: number,
      sellInfo?: { isValidToSell: boolean; sellPrice?: number }
    ) => void,
    opts?: { bufferedPocs?: any[]; everyTick?: boolean }
  ): Promise<{ profits: Record<string, number>; entrySpot?: number; exitSpot?: number }> {
    const profits: Record<string, number> = {};
    let entrySpot: number | undefined;
    let exitSpot: number | undefined;
    let lastCurrentSpot: number | undefined;
    let activeConn = conn;
    const seenPocIds = new Set<string>();
    const pocSubIds = new Set<string>();
    const isShortTick = Boolean(opts?.everyTick);
    const stallTimeoutMs = isShortTick ? 15_000 : 45_000;
    const maxRecoveryAttempts = isShortTick ? 2 : 4;

    const processPoc = (poc: any) => {
      if (!poc || !contractIds.includes(String(poc.contract_id))) return;
      this.lastContractActivityAt = Date.now();
      seenPocIds.add(String(poc.contract_id));

      const cur =
        parseSpotNumber(poc.current_spot) ??
        parseSpotNumber(poc.current_spot_display_value);
      if (cur !== undefined) {
        lastCurrentSpot = cur;
      }
      const liveProfit = parseSpotNumber(poc.profit);
      const sellInfo = {
        isValidToSell: Boolean(poc.is_valid_to_sell && !poc.is_sold),
        sellPrice: parseSpotNumber(poc.bid_price ?? poc.sell_price),
      };

      const detectedEntry = extractPocEntrySpot(poc);
      if (detectedEntry !== undefined) {
        entrySpot = detectedEntry;
        onEntrySpot?.(entrySpot, cur, liveProfit, sellInfo);
      } else if ((cur !== undefined || liveProfit !== undefined) && entrySpot !== undefined) {
        onEntrySpot?.(entrySpot, cur ?? lastCurrentSpot, liveProfit, sellInfo);
      }

      const detectedExit = extractPocExitSpot(poc, lastCurrentSpot);
      if (detectedExit !== undefined) {
        exitSpot = detectedExit;
      }

      if (poc.is_sold) {
        profits[String(poc.contract_id)] = Number(poc.profit);
      }
    };

    try {
      if (opts?.bufferedPocs) {
        for (const bp of opts.bufferedPocs) {
          processPoc(bp);
        }
      }

      let recoveryAttempts = 0;
      while (Object.keys(profits).length < contractIds.length) {
        const unsubRef: { fn: (() => void) | null } = { fn: null };
        let stallTimer: NodeJS.Timeout | null = null;
        let pollTimer: NodeJS.Timeout | null = null;
        let pollInFlight = false;

        try {
          await new Promise<void>(async (resolve, reject) => {
            let done = false;
            const cleanupTimers = () => {
              if (stallTimer) {
                clearTimeout(stallTimer);
                stallTimer = null;
              }
              if (pollTimer) {
                clearInterval(pollTimer);
                pollTimer = null;
              }
            };
            const armStallTimer = () => {
              if (done) return;
              if (stallTimer) clearTimeout(stallTimer);
              stallTimer = setTimeout(() => {
                if (done) return;
                done = true;
                cleanupTimers();
                unsubRef.fn?.();
                reject(new Error('Contract settlement timed out'));
              }, stallTimeoutMs);
            };
            const finishResolve = () => {
              if (done) return;
              done = true;
              cleanupTimers();
              unsubRef.fn?.();
              resolve();
            };
            const finishReject = (e: Error) => {
              if (done) return;
              done = true;
              cleanupTimers();
              unsubRef.fn?.();
              reject(e);
            };

            armStallTimer();

            // Lightweight polling fallback for short 1-tick contracts in case a POC push is dropped
            if (isShortTick) {
              pollTimer = setInterval(() => {
                if (done || pollInFlight || !activeConn.isOpen()) return;
                const unsettled = contractIds.filter((cid) => profits[cid] === undefined);
                if (unsettled.length === 0) {
                  finishResolve();
                  return;
                }
                pollInFlight = true;
                void Promise.all(
                  unsettled.map((cid) =>
                    activeConn
                      .request(
                        {
                          proposal_open_contract: 1,
                          contract_id: Number(cid) || cid,
                        },
                        6_000
                      )
                      .catch(() => null)
                  )
                )
                  .then((pollResults) => {
                    if (done) return;
                    for (const pRes of pollResults) {
                      if (pRes?.proposal_open_contract) {
                        armStallTimer();
                        processPoc(pRes.proposal_open_contract);
                      }
                    }
                    if (Object.keys(profits).length >= contractIds.length) {
                      finishResolve();
                    }
                  })
                  .finally(() => {
                    pollInFlight = false;
                  });
              }, 1_200);
            }

            unsubRef.fn = activeConn.onMessage((msg) => {
              if (msg.error) {
                // Only reject if this error explicitly targets one of our contracts/subscriptions;
                // never let an error from an unrelated concurrent request abort healthy contracts.
                const errCid =
                  msg.echo_req?.contract_id !== undefined
                    ? String(msg.echo_req.contract_id)
                    : null;
                const errSubId =
                  msg.subscription?.id !== undefined ? String(msg.subscription.id) : null;
                const isForThisContract =
                  (errCid !== null && contractIds.includes(errCid)) ||
                  (errSubId !== null && pocSubIds.has(errSubId));
                if (isForThisContract) {
                  finishReject(new Error(msg.error.message));
                }
                return;
              }
              const poc = msg.proposal_open_contract;
              if (poc && contractIds.includes(String(poc.contract_id))) {
                armStallTimer();
                if (msg.subscription?.id) {
                  pocSubIds.add(String(msg.subscription.id));
                }
                processPoc(poc);
                if (Object.keys(profits).length >= contractIds.length) {
                  finishResolve();
                }
              }
            });

            const pendingSubscribeCids = contractIds.filter(
              (cid) => profits[cid] === undefined && !seenPocIds.has(cid)
            );
            if (pendingSubscribeCids.length > 0) {
              const subResults = await Promise.all(
                pendingSubscribeCids.map((cid) =>
                  activeConn
                    .request(
                      {
                        proposal_open_contract: 1,
                        contract_id: Number(cid) || cid,
                        subscribe: 1,
                      },
                      isShortTick ? 10_000 : 45_000
                    )
                    .catch((err) => ({ error: { message: err.message } }))
                )
              );

              for (const subRes of subResults) {
                if (subRes?.error) {
                  finishReject(new Error(subRes.error.message));
                  return;
                }
                if (subRes?.subscription?.id) {
                  pocSubIds.add(String(subRes.subscription.id));
                }
                if (subRes?.proposal_open_contract) {
                  armStallTimer();
                  processPoc(subRes.proposal_open_contract);
                }
              }
            }

            if (Object.keys(profits).length >= contractIds.length) {
              finishResolve();
            }
          });
        } catch (err: any) {
          if (stallTimer) {
            clearTimeout(stallTimer);
            stallTimer = null;
          }
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
          unsubRef.fn?.();
          if (this.stopRequested) throw err;
          const em = String(err?.message || '').toLowerCase();
          const isRecoverable =
            em.includes('closed') ||
            em.includes('not connected') ||
            em.includes('timed out');
          if (isRecoverable && recoveryAttempts < maxRecoveryAttempts) {
            recoveryAttempts += 1;
            this.addLog(
              'warn',
              `Connection interrupted while monitoring contract (${err?.message}). Reconnecting...`
            );
            if (
              em.includes('timed out') &&
              activeConn.isOpen() &&
              (!isShortTick ||
                this.activeTradesMap.size <= 1 ||
                Date.now() - activeConn.getLastActivityAt() > 12_000)
            ) {
              activeConn.forceDisconnect();
            }
            activeConn = await ensureConn();
            seenPocIds.clear();
            continue;
          }
          throw err;
        }
      }

      if ((this.isFastExecution() || isShortTick) && lastCurrentSpot !== undefined) {
        if (entrySpot === undefined) entrySpot = lastCurrentSpot;
        if (exitSpot === undefined) exitSpot = lastCurrentSpot;
      }

      if ((exitSpot === undefined || entrySpot === undefined) && contractIds.length > 0 && activeConn.isOpen()) {
        const cid = contractIds[contractIds.length - 1];
        const finalRes = await Promise.race([
          activeConn
            .request({
              proposal_open_contract: 1,
              contract_id: Number(cid) || cid,
            })
            .catch(() => null),
          sleep(2500).then(() => null),
        ]);
        const finalPoc = finalRes?.proposal_open_contract;
        if (finalPoc) {
          if (entrySpot === undefined) {
            entrySpot = extractPocEntrySpot(finalPoc);
          }
          if (exitSpot === undefined) {
            exitSpot = extractPocExitSpot(finalPoc, lastCurrentSpot);
          }
        }
      }

      if (exitSpot === undefined && lastCurrentSpot !== undefined) {
        exitSpot = lastCurrentSpot;
      }

      return { profits, entrySpot, exitSpot };
    } finally {
      for (const subId of pocSubIds) {
        activeConn.sendFireAndForget({ forget: subId });
      }
    }
  }

  private async buyAndTrackSingleContract(
    conn: DerivWsConnection,
    proposalReq: Record<string, unknown>,
    stake: number,
    authMode: AuthMode,
    ensureConn: () => Promise<DerivWsConnection>,
    onPurchased?: (contractIds: string[]) => void,
    onEntrySpot?: (
      entrySpot: number,
      currentSpot?: number,
      profit?: number,
      sellInfo?: { isValidToSell: boolean; sellPrice?: number }
    ) => void,
    opts?: { forceDirectBuy?: boolean; everyTick?: boolean }
  ): Promise<{
    profit: number;
    contractIds: string[];
    entrySpot?: number;
    exitSpot?: number;
  }> {
    const bufferedPocs: any[] = [];
    const preUnsub = conn.onMessage((msg) => {
      if (msg?.proposal_open_contract) {
        bufferedPocs.push(msg.proposal_open_contract);
      }
    });
    const reqTimeoutMs = opts?.everyTick || opts?.forceDirectBuy ? 12_000 : 45_000;

    try {
      const ctypeKey = String(proposalReq.contract_type || 'UNKNOWN');
      const directKey = `${authMode}:${ctypeKey}`;
      const isRunContract = ctypeKey === 'RUNHIGH' || ctypeKey === 'RUNLOW';
      let buyRes: any = null;

      if (
        !isRunContract &&
        (this.isFastExecution() || opts?.forceDirectBuy) &&
        !this.unsupportedDirectBuy.has(directKey)
      ) {
        const { proposal: _omit, ...parameters } = proposalReq;
        const directRes = await conn
          .request(
            {
              buy: 1,
              price: stake,
              parameters,
            },
            reqTimeoutMs
          )
          .catch(() => null);

        if (directRes && !directRes.error && directRes.buy?.contract_id) {
          buyRes = directRes;
        } else if (directRes?.error) {
          const code = String(directRes.error.code || '');
          if (
            code === 'InsufficientBalance' ||
            code === 'MarketIsClosed' ||
            code === 'RateLimit' ||
            code === 'AuthorizationRequired' ||
            code === 'InvalidToken'
          ) {
            throw new Error(directRes.error.message);
          }
          this.unsupportedDirectBuy.add(directKey);
        }
      }

      if (!buyRes) {
        const prop = await conn.request(proposalReq, reqTimeoutMs);
        if (prop.error) {
          throw new Error(prop.error.message);
        }
        const propId = prop.proposal?.id;
        if (!propId) {
          throw new Error('Proposal ID missing from Deriv response.');
        }

        const subBuyRes = await conn.request({ buy: propId, price: stake }, reqTimeoutMs);
        if (subBuyRes.error) {
          throw new Error(subBuyRes.error.message);
        }
        buyRes = subBuyRes;
      }

      const cid = String(buyRes.buy.contract_id);
      onPurchased?.([cid]);
      preUnsub();
      const settled = await this.waitSettled(conn, [cid], ensureConn, onEntrySpot, {
        bufferedPocs,
        everyTick: opts?.everyTick,
      });
      return {
        profit: settled.profits[cid] ?? 0,
        contractIds: [cid],
        entrySpot: settled.entrySpot,
        exitSpot: settled.exitSpot,
      };
    } finally {
      preUnsub();
    }
  }

  private async executeSingleContract(
    conn: DerivWsConnection,
    s: BotSettings,
    t: TradeType,
    param: string | number | null,
    stake: number,
    currency: string,
    ticks: number,
    authMode: AuthMode,
    ensureConn: () => Promise<DerivWsConnection>,
    onPurchased?: (contractIds: string[]) => void,
    onEntrySpot?: (
      entrySpot: number,
      currentSpot?: number,
      profit?: number,
      sellInfo?: { isValidToSell: boolean; sellPrice?: number }
    ) => void,
    opts?: { forceDirectBuy?: boolean; everyTick?: boolean }
  ): Promise<{
    profit: number;
    contractIds: string[];
    entrySpot?: number;
    exitSpot?: number;
  }> {
    if (t === 'Higher' || t === 'Lower') {
      await this.checkBarrierContract(conn, s.market, t, ticks, authMode);
    } else if (t === 'Only Ups' || t === 'Only Downs') {
      await this.checkActiveSymbolAndContractsFor(
        conn,
        s.market,
        [this.mapContractType(t, authMode)],
        ticks
      );
    }

    const req = this.buildProposal(s, t, param, stake, currency, ticks, authMode);
    return this.buyAndTrackSingleContract(
      conn,
      req,
      stake,
      authMode,
      ensureConn,
      onPurchased,
      onEntrySpot,
      opts
    );
  }

  private async executeDualContract(
    conn: DerivWsConnection,
    s: BotSettings,
    t: TradeType,
    stakes: number | [number, number],
    currency: string,
    ticks: number,
    authMode: AuthMode,
    ensureConn: () => Promise<DerivWsConnection>,
    onPurchased?: (contractIds: string[]) => void,
    onEntrySpot?: (
      entrySpot: number,
      currentSpot?: number,
      profit?: number,
      sellInfo?: { isValidToSell: boolean; sellPrice?: number }
    ) => void,
    opts?: { forceDirectBuy?: boolean; everyTick?: boolean }
  ): Promise<{
    profit: number;
    legs: number[];
    contractIds: string[];
    entrySpot?: number;
    exitSpot?: number;
  }> {
    if (t === 'Dual H/L') {
      await this.checkBarrierContract(conn, s.market, 'Higher', ticks, authMode);
      await this.checkBarrierContract(conn, s.market, 'Lower', ticks, authMode);
    } else if (t === 'Dual Only Ups/Downs') {
      await this.checkActiveSymbolAndContractsFor(conn, s.market, ['RUNHIGH', 'RUNLOW'], ticks);
    }

    const legs = this.dualLegs(s, t, authMode);
    const legStakes: [number, number] = Array.isArray(stakes)
      ? [Number(stakes[0].toFixed(2)), Number(stakes[1].toFixed(2))]
      : [Number(stakes.toFixed(2)), Number(stakes.toFixed(2))];
    const symbolKey = authMode === 'pat' ? 'underlying_symbol' : 'symbol';

    const bufferedPocs: any[] = [];
    const preUnsub = conn.onMessage((msg) => {
      if (msg?.proposal_open_contract) {
        bufferedPocs.push(msg.proposal_open_contract);
      }
    });

    try {
      let buys: any[] | null = null;
      const hasRunLeg = legs.some((leg) => leg.ctype === 'RUNHIGH' || leg.ctype === 'RUNLOW');
      const tryDirect = !hasRunLeg && (this.isFastExecution() || Boolean(opts?.forceDirectBuy));
      const anyUnsupported = legs.some((leg) =>
        this.unsupportedDirectBuy.has(`${authMode}:${leg.ctype}`)
      );

      if (tryDirect && !anyUnsupported) {
        const directBuys = await Promise.all(
          legs.map((leg, idx) => {
            const legStake = legStakes[idx] ?? legStakes[0];
            const parameters: Record<string, unknown> = {
              amount: legStake,
              basis: 'stake',
              contract_type: leg.ctype,
              currency,
              duration: ticks,
              duration_unit: 't',
              [symbolKey]: s.market,
            };
            if (leg.barrier !== undefined) {
              parameters.barrier = leg.barrier;
            }
            return conn
              .request({
                buy: 1,
                price: legStake,
                parameters,
              })
              .catch(() => null);
          })
        );
        if (directBuys.every((b) => b && !b.error && b.buy?.contract_id)) {
          buys = directBuys;
        } else {
          for (let i = 0; i < directBuys.length; i++) {
            const db = directBuys[i];
            if (db?.error) {
              const code = String(db.error.code || '');
              if (
                code === 'InsufficientBalance' ||
                code === 'MarketIsClosed' ||
                code === 'RateLimit' ||
                code === 'AuthorizationRequired' ||
                code === 'InvalidToken'
              ) {
                throw new Error(db.error.message);
              }
              this.unsupportedDirectBuy.add(`${authMode}:${legs[i].ctype}`);
            }
          }
        }
      }

      if (!buys) {
        const props = await Promise.all(
          legs.map((leg, idx) => {
            const legStake = legStakes[idx] ?? legStakes[0];
            const propReq: Record<string, unknown> = {
              proposal: 1,
              amount: legStake,
              basis: 'stake',
              contract_type: leg.ctype,
              currency,
              duration: ticks,
              duration_unit: 't',
              [symbolKey]: s.market,
            };
            if (leg.barrier !== undefined) {
              propReq.barrier = leg.barrier;
            }
            return conn.request(propReq);
          })
        );

        for (let i = 0; i < props.length; i++) {
          if (props[i].error) {
            const suffix = legs[i].barrier !== undefined ? ` ${legs[i].barrier}` : '';
            throw new Error(`${legs[i].ctype}${suffix}: ${props[i].error.message}`);
          }
        }

        buys = await Promise.all(
          props.map((p, idx) =>
            conn.request({ buy: p.proposal.id, price: legStakes[idx] ?? legStakes[0] })
          )
        );
      }

      const cids: string[] = [];
      const errs: string[] = [];
      for (const b of buys) {
        if (b.error) errs.push(b.error.message);
        else cids.push(String(b.buy.contract_id));
      }
      if (cids.length === 0) {
        throw new Error(errs[0] || 'Failed to buy dual legs');
      }

      onPurchased?.(cids);
      preUnsub();
      const settled = await this.waitSettled(conn, cids, ensureConn, onEntrySpot, {
        bufferedPocs,
        everyTick: opts?.everyTick,
      });
      if (errs.length > 0) {
        const partial = cids.reduce((acc, c) => acc + (settled.profits[c] ?? 0), 0);
        throw new Error(
          `One leg failed (${errs[0]}). Other leg settled ${partial >= 0 ? '+' : ''}${partial.toFixed(2)}.`
        );
      }

      const legProfits = cids.map((c) => Number((settled.profits[c] ?? 0).toFixed(2)));
      return {
        profit: Number(legProfits.reduce((a, b) => a + b, 0).toFixed(2)),
        legs: legProfits,
        contractIds: cids,
        entrySpot: settled.entrySpot,
        exitSpot: settled.exitSpot,
      };
    } finally {
      preUnsub();
    }
  }

  private async simulateVirtualTradeOnLiveTicks(
    s: BotSettings,
    t: TradeType,
    param: string | number | null,
    ticks: number
  ): Promise<{ profit: number; entrySpot: number; exitSpot: number; legs?: number[] }> {
    const useMultiFeed = Boolean(
      this.multiTickConn?.isOpen() && this.multiSubscribedSymbols.has(s.market)
    );
    let sourceConn: DerivWsConnection | null = useMultiFeed ? this.multiTickConn : this.tickConn;
    if (!useMultiFeed && (this.tickMarket !== s.market || !this.tickConn?.isOpen())) {
      await this.startTickStream(s.market);
      sourceConn = this.tickConn;
    }
    if (!sourceConn?.isOpen()) {
      await this.startTickStream(s.market);
      sourceConn = this.tickConn;
    }

    const targetTicks = t === 'Accumulator' ? 2 : Math.max(1, ticks);
    const collected: TickPoint[] = [];

    await new Promise<void>((resolve, reject) => {
      let unsub: (() => void) | null = null;
      const timer = setTimeout(() => {
        if (unsub) unsub();
        reject(new Error('Live tick feed timed out during virtual trade.'));
      }, 30_000);

      unsub = sourceConn!.onMessage((msg) => {
        if (msg.msg_type === 'tick' && msg.tick && msg.tick.symbol === s.market) {
          const q = Number(msg.tick.quote);
          collected.push({
            epoch: Number(msg.tick.epoch),
            quote: q,
            lastDigit: extractLastDigit(q, s.market),
          });
          // Need entry tick + targetTicks subsequent ticks
          if (collected.length >= targetTicks + 1) {
            clearTimeout(timer);
            if (unsub) unsub();
            resolve();
          }
        }
      });
    });

    const entry = collected[0];
    const exit = collected[collected.length - 1];
    const vStake = t === 'Accumulator' ? 1.0 : 0.35;

    let won = false;
    let profit = -vStake;
    let legs: number[] | undefined;

    if (t === 'Differs') {
      won = exit.lastDigit !== Number(param);
      profit = won ? Number((vStake * 0.09).toFixed(2)) : -vStake;
    } else if (t === 'Match') {
      won = exit.lastDigit === Number(param);
      profit = won ? Number((vStake * 8.0).toFixed(2)) : -vStake;
    } else if (t === 'Over') {
      won = exit.lastDigit > Number(param);
      profit = won ? Number((vStake * 0.95).toFixed(2)) : -vStake;
    } else if (t === 'Under') {
      won = exit.lastDigit < Number(param);
      profit = won ? Number((vStake * 0.95).toFixed(2)) : -vStake;
    } else if (t === 'Even') {
      won = exit.lastDigit % 2 === 0;
      profit = won ? Number((vStake * 0.95).toFixed(2)) : -vStake;
    } else if (t === 'Odd') {
      won = exit.lastDigit % 2 === 1;
      profit = won ? Number((vStake * 0.95).toFixed(2)) : -vStake;
    } else if (t === 'Rise') {
      won = exit.quote > entry.quote;
      profit = won ? Number((vStake * 0.95).toFixed(2)) : -vStake;
    } else if (t === 'Fall') {
      won = exit.quote < entry.quote;
      profit = won ? Number((vStake * 0.95).toFixed(2)) : -vStake;
    } else if (t === 'Higher') {
      const barrierOffset = parseFloat(s.barriers.Higher ?? '+0.5');
      won = exit.quote > entry.quote + barrierOffset;
      profit = won ? Number((vStake * 1.1).toFixed(2)) : -vStake;
    } else if (t === 'Lower') {
      const barrierOffset = parseFloat(s.barriers.Lower ?? '-0.5');
      won = exit.quote < entry.quote + barrierOffset;
      profit = won ? Number((vStake * 1.1).toFixed(2)) : -vStake;
    } else if (t === 'Dual O5/U4') {
      const preds = normalizeDualOuPredictions(s.dualOuPredictions);
      const mult1 = estimateDigitBarrierWinMultiplier(9 - preds.over);
      const mult2 = estimateDigitBarrierWinMultiplier(preds.under);
      const leg1 = exit.lastDigit > preds.over ? Number((vStake * mult1).toFixed(2)) : -vStake;
      const leg2 = exit.lastDigit < preds.under ? Number((vStake * mult2).toFixed(2)) : -vStake;
      legs = [leg1, leg2];
      profit = Number((leg1 + leg2).toFixed(2));
      won = profit > 0;
    } else if (t === 'Dual O4/U5') {
      const leg1 = exit.lastDigit > 4 ? Number((vStake * 0.95).toFixed(2)) : -vStake;
      const leg2 = exit.lastDigit < 5 ? Number((vStake * 0.95).toFixed(2)) : -vStake;
      legs = [leg1, leg2];
      profit = Number((leg1 + leg2).toFixed(2));
      won = profit > 0;
    } else if (t === 'Dual Rise/Fall') {
      const leg1 = exit.quote > entry.quote ? Number((vStake * 0.95).toFixed(2)) : -vStake;
      const leg2 = exit.quote < entry.quote ? Number((vStake * 0.95).toFixed(2)) : -vStake;
      legs = [leg1, leg2];
      profit = Number((leg1 + leg2).toFixed(2));
      won = profit > 0;
    } else if (t === 'Dual Even/Odd') {
      const leg1 = exit.lastDigit % 2 === 0 ? Number((vStake * 0.95).toFixed(2)) : -vStake;
      const leg2 = exit.lastDigit % 2 === 1 ? Number((vStake * 0.95).toFixed(2)) : -vStake;
      legs = [leg1, leg2];
      profit = Number((leg1 + leg2).toFixed(2));
      won = profit > 0;
    } else if (t === 'Dual H/L') {
      const hiOff = parseFloat(s.barriers.Higher ?? '+0.5');
      const loOff = parseFloat(s.barriers.Lower ?? '-0.5');
      const leg1 = exit.quote > entry.quote + hiOff ? Number((vStake * 1.2).toFixed(2)) : -vStake;
      const leg2 = exit.quote < entry.quote + loOff ? Number((vStake * 1.2).toFixed(2)) : -vStake;
      legs = [leg1, leg2];
      profit = Number((leg1 + leg2).toFixed(2));
      won = profit > 0;
    } else if (t === 'Only Ups' || t === 'Only Downs' || t === 'Dual Only Ups/Downs') {
      const runOutcome = evaluateRunTradeOutcome(
        t,
        collected.map((c) => c.quote),
        vStake
      );
      won = runOutcome.won;
      profit = runOutcome.profit;
      legs = runOutcome.legs;
    } else if (t === 'Accumulator') {
      // Check if spot stayed within modest tick band
      const diffPct = Math.abs(exit.quote - entry.quote) / Math.max(1, entry.quote);
      won = diffPct < 0.003;
      profit = won ? Number((vStake * s.growth * 2).toFixed(2)) : -vStake;
    }

    return {
      profit,
      entrySpot: entry.quote,
      exitSpot: exit.quote,
      legs,
    };
  }

  async sellActiveContract(contractId?: string): Promise<{
    contractIds: string[];
    sold: Array<{ contractId: string; soldFor: number }>;
  }> {
    const trimmedId = contractId?.trim();
    if (trimmedId && this.tpt.hasOpenContract(trimmedId)) {
      const res = await this.tpt.sellContract(trimmedId);
      return {
        contractIds: [res.contractId],
        sold: [res],
      };
    }

    const conn = this.accountConn?.isOpen() ? this.accountConn : await this.ensureAccountConn();
    const targetIds: string[] = trimmedId
      ? [trimmedId]
      : Array.from(this.activeTradesMap.values())
          .flatMap((t) => t.contractIds)
          .filter((id) => id && id !== 'PENDING');
    if (targetIds.length === 0) {
      throw new Error('No active open contract available to sell.');
    }
    const sold: Array<{ contractId: string; soldFor: number }> = [];
    for (const cid of targetIds) {
      const res = await conn.request({ sell: Number(cid) || cid, price: 0 }, 15_000);
      if (res.error) {
        throw new Error(res.error.message || `Could not sell contract ${cid}.`);
      }
      sold.push({
        contractId: cid,
        soldFor: Number(res.sell?.sold_for ?? 0),
      });
    }
    this.addLog(
      'info',
      `Early close executed via sell API for ${sold.map((s) => `${s.contractId} (${s.soldFor.toFixed(2)})`).join(', ')}.`
    );
    return { contractIds: targetIds, sold };
  }

  // ---------- Start / Stop Session ----------
  async startSession(rawSettings: BotSettings): Promise<void> {
    if (!this.account || !this.credentials || !this.accountConn?.isOpen()) {
      await this.ensureAccountConn().catch(() => {
        throw new Error('Connect your Deriv API token before starting the bot.');
      });
    }
    if (!this.account || !this.credentials || !this.accountConn) {
      throw new Error('Connect your Deriv API token before starting the bot.');
    }
    if (
      Array.isArray(this.account.scopes) &&
      this.account.scopes.length > 0 &&
      !this.account.scopes.some((sc) => sc.toLowerCase() === 'trade')
    ) {
      throw new Error(
        'Your Deriv API token does not have the "trade" scope enabled. Enable trading scope and reconnect.'
      );
    }
    if (this.session.status === 'running' || this.session.status === 'stopping') {
      throw new Error('A trading session is already active.');
    }

    const s = structuredClone(rawSettings);
    this.validateSettings(s);
    this.saveSettings(s);

    // Ensure tick chart matches trading market
    this.startTickStream(s.market).catch(() => {});
    const marketPool = this.buildMarketPool(s);
    if (s.marketSwitchMode && s.marketSwitchMode !== 'off' && marketPool.length > 1) {
      this.subscribeMultiMarkets(marketPool).catch(() => {});
    }

    this.stopRequested = false;
    this.trades = [];
    this.emit('trades_reset', []);

    const fast = s.exec === 'fast';
    const isFixedMart = Boolean(s.fixedMart);
    const fixedMinStake = s.types.includes('Accumulator') ? 1.0 : 0.01;
    const fixedStakes = isFixedMart
      ? normalizeFixedMartStakes(s.fixedMartStakes, fixedMinStake)
      : [];
    const baseStake = isFixedMart ? fixedStakes[0] : s.stake;
    const currency = this.account.currency;

    const isDualSync = s.mode === 'dual_sync';
    const dualSyncCfg = isDualSync ? getDualSyncPairConfig(s.dualSyncPair) : null;

    this.session = {
      status: 'running',
      contractStage: 'STARTING',
      startedAt: nowIso(),
      realTrades: 0,
      realWins: 0,
      realLosses: 0,
      virtualTrades: 0,
      virtualWins: 0,
      virtualLossesStreak: 0,
      vneed: s.virtual ? s.vneed : 0,
      inRealPhase: !s.virtual,
      totalStake: 0,
      totalPayout: 0,
      totalProfit: 0,
      currentStake: isDualSync ? Number((baseStake * 2).toFixed(2)) : baseStake,
      baseStake,
      martingaleStep: 0,
      fixedMart: isFixedMart,
      currentTicks: s.everyTick ? 1 : s.ticks,
      activeTypeIndex: 0,
      activeType: s.types[0],
      currency,
      everyTick: Boolean(s.everyTick),
      openTradesCount: 0,
      lastTickId: undefined,
      lastTickWon: undefined,
      lastTickReason: undefined,
      lastTickDirection: undefined,
      lastTickDigit: undefined,
      inRecovery: false,
      recoveryType: null,
      activeAnalysisStrategy: null,
      activeMarket: s.market,
      dualSyncPair: isDualSync ? dualSyncCfg!.id : null,
      dualSyncLegStakes: isDualSync ? [baseStake, baseStake] : null,
      dualSyncLegSteps: isDualSync ? [0, 0] : null,
    };
    this.emit('session', this.session);

    const modeDesc = isDualSync
      ? `Dual Sync (${dualSyncCfg!.label})`
      : s.types.length > 1
      ? `Hybrid (${s.types.join(' -> ')})`
      : s.types[0];
    const extraTags: string[] = [];
    if (s.marketSwitchMode === 'on_loss') {
      extraTags.push(`Market Switch: On Loss (${marketPool.length})`);
    } else if (s.marketSwitchMode === 'on_trade') {
      extraTags.push(`Market Switch: Every Time (${marketPool.length})`);
    }
    if (!isDualSync && s.recoveryEnabled && s.recoveryType) {
      extraTags.push(`Recovery: ${s.recoveryType}`);
    }
    if (!isDualSync && s.analysisStreamEnabled) extraTags.push('Analysis Stream ON');
    if (isFixedMart) {
      extraTags.push(
        `${isDualSync ? 'Per-Leg ' : ''}Fixed Martingale (${fixedStakes.length} items)`
      );
    } else if (isDualSync) {
      extraTags.push(`Per-Leg Martingale x${s.mult}`);
    }
    this.addLog(
      'info',
      `${s.everyTick ? 'EVERY-TICK (1t)' : fast ? 'FAST' : 'NORMAL'} session started on ${MARKET_LABELS[s.market] || s.market} · ${modeDesc}${extraTags.length > 0 ? ` · ${extraTags.join(' · ')}` : ''} · Base stake ${baseStake} ${currency}${isDualSync ? ' / leg' : ''} · TP ${s.tp} / SL ${s.sl}`
    );

    this.activeLoopPromise = s.everyTick ? this.runEveryTickLoop(s) : this.runTradingLoop(s);
  }

  resetStats(): void {
    if (this.session.status === 'running' || this.session.status === 'stopping') {
      throw new Error('Stop the bot before resetting statistics.');
    }
    this.clearActiveTrades();
    this.trades = [];
    this.logs = [];
    this.session = this.createIdleSession();
    if (this.account) {
      this.addLog('info', `You are using your ${this.account.currency} account.`);
    }
    this.emit('trades_reset', []);
    this.emit('logs_reset', this.logs);
    this.emit('session', this.session);
  }

  async stopSession(): Promise<void> {
    if (this.session.status !== 'running') {
      return;
    }
    this.stopRequested = true;
    this.session = {
      ...this.session,
      status: 'stopping',
      contractStage: 'IS_STOPPING',
    };
    this.emit('session', this.session);
    this.addLog(
      'warn',
      this.session.everyTick
        ? 'Stop requested. Halting new tick entries and settling open 1-tick contracts...'
        : 'Stop requested. Finishing current contract before halting...'
    );
  }

  private evaluateEveryTickOutcome(
    t: TradeType,
    param: string | number | null,
    prevTick: TickPoint | null,
    currTick: TickPoint,
    dualOuPredictions?: { over: number; under: number } | null
  ): {
    won: boolean;
    direction: 'rise' | 'fall' | 'flat';
    reason: string;
  } {
    const direction: 'rise' | 'fall' | 'flat' = !prevTick
      ? 'flat'
      : currTick.quote > prevTick.quote
      ? 'rise'
      : currTick.quote < prevTick.quote
      ? 'fall'
      : 'flat';

    const digit = currTick.lastDigit;
    const target = Number(param ?? 0);

    switch (t) {
      case 'Differs': {
        const won = digit !== target;
        return {
          won,
          direction,
          reason: won ? `Digit ${digit} ≠ ${target}` : `Digit ${digit} = ${target}`,
        };
      }
      case 'Match': {
        const won = digit === target;
        return {
          won,
          direction,
          reason: won ? `Digit ${digit} = ${target}` : `Digit ${digit} ≠ ${target}`,
        };
      }
      case 'Over': {
        const won = digit > target;
        return {
          won,
          direction,
          reason: won ? `Digit ${digit} > ${target}` : `Digit ${digit} ≤ ${target}`,
        };
      }
      case 'Under': {
        const won = digit < target;
        return {
          won,
          direction,
          reason: won ? `Digit ${digit} < ${target}` : `Digit ${digit} ≥ ${target}`,
        };
      }
      case 'Even': {
        const won = digit % 2 === 0;
        return {
          won,
          direction,
          reason: `Digit ${digit} (${won ? 'Even' : 'Odd'})`,
        };
      }
      case 'Odd': {
        const won = digit % 2 === 1;
        return {
          won,
          direction,
          reason: `Digit ${digit} (${won ? 'Odd' : 'Even'})`,
        };
      }
      case 'Rise': {
        const won = direction === 'rise';
        return {
          won,
          direction,
          reason:
            direction === 'rise'
              ? 'Rise Tick ↑'
              : direction === 'fall'
              ? 'Fall Tick ↓'
              : 'Flat Tick',
        };
      }
      case 'Fall': {
        const won = direction === 'fall';
        return {
          won,
          direction,
          reason:
            direction === 'fall'
              ? 'Fall Tick ↓'
              : direction === 'rise'
              ? 'Rise Tick ↑'
              : 'Flat Tick',
        };
      }
      case 'Dual O5/U4': {
        const res = evaluateDualOuOutcome(dualOuPredictions, digit);
        return {
          won: res.won,
          direction,
          reason: res.reason,
        };
      }
      default: {
        const won = direction === 'rise';
        return {
          won,
          direction,
          reason: direction === 'rise' ? 'Rise Tick ↑' : 'Fall Tick ↓',
        };
      }
    }
  }

  private async runEveryTickLoop(s: BotSettings): Promise<void> {
    const isFixedMart = Boolean(s.fixedMart);
    const fixedMinStake = s.types.includes('Accumulator') ? 1.0 : 0.01;
    const fixedStakes = isFixedMart
      ? normalizeFixedMartStakes(s.fixedMartStakes, fixedMinStake)
      : [];
    const base = isFixedMart ? fixedStakes[0] : s.stake;
    const ticks = 1;
    let stake = base;
    let step = 0;
    let idx = 0;
    let inRecovery = false;
    let vloss = 0;
    let inRealPhase = !s.virtual;
    let inFlightReal = false;
    let inFlightVirtual = false;
    let total = 0;
    let seq = 0;
    let stoppedReason = 'Stopped by user';
    let tpSlTriggered = false;
    let fatalError: Error | null = null;

    const ensureAccountConn = () => this.ensureAccountConn();

    let virtualConn: DerivWsConnection | null = null;
    let virtualCurrency = this.virtualAccount?.currency || 'USD';
    let virtualAuthMode: AuthMode = this.virtualCredentials?.authMode || 'api_token';
    let useVirtualConn = false;

    if (s.virtual && this.hasVirtualToken()) {
      try {
        virtualConn = await this.ensureVirtualConn();
        useVirtualConn = Boolean(virtualConn?.isOpen());
        virtualCurrency = this.virtualAccount?.currency || 'USD';
        virtualAuthMode = this.virtualCredentials!.authMode;
        this.addLog(
          'info',
          `Every-Tick Virtual phase active on ${this.virtualAccount?.loginId} (${(this.virtualAccount?.balance ?? 0).toFixed(2)} ${virtualCurrency}).`
        );
      } catch (err: any) {
        this.addLog(
          'warn',
          `Virtual token connection failed (${err?.message}). Using live tick virtual evaluation.`
        );
        virtualConn = null;
        useVirtualConn = false;
      }
    } else if (s.virtual) {
      s.virtual = false;
      inRealPhase = true;
    }

    const inFlightRealTrades = new Set<Promise<void>>();
    const inFlightVirtualTrades = new Set<Promise<void>>();
    const switchMode = s.marketSwitchMode ?? 'off';
    const marketPool = this.buildMarketPool(s);
    const useMultiStream = switchMode !== 'off' && marketPool.length > 1;
    let marketIdx = 0;
    let activeMarket = marketPool[0] || s.market;

    const lastTickByMarket: Record<string, TickPoint> = {};
    if (this.ticks.length > 0) {
      lastTickByMarket[this.tickMarket] = this.ticks[this.ticks.length - 1];
    }
    for (const sym of marketPool) {
      const buf = this.multiTicks[sym];
      if (buf && buf.length > 0) {
        lastTickByMarket[sym] = buf[buf.length - 1];
      }
    }
    const lastProcessedByMarket: Record<string, { epoch: number; quote: number }> = {};

    let pendingLiveVirtual: {
      market: string;
      type: TradeType;
      param: string | number | null;
      dualOuPredictions?: { over: number; under: number };
      label: string;
      entrySpot: number;
      stake: number;
    } | null = null;
    let lastTickReceivedAt = Date.now();
    let tickStreamConn: DerivWsConnection | null = null;
    const tickSubRef: { unsub: (() => void) | null } = { unsub: null };
    const loopCtrl: { resolve: (() => void) | null } = { resolve: null };

    const advanceMarket = (reason: string) => {
      if (marketPool.length <= 1) return;
      const prev = activeMarket;
      marketIdx = (marketIdx + 1) % marketPool.length;
      activeMarket = marketPool[marketIdx];
      this.syncActiveChartMarket(activeMarket);
      this.session = { ...this.session, activeMarket };
      this.emit('session', this.session);
      this.addLog(
        'info',
        `Market switched: ${MARKET_LABELS[prev] || prev} -> ${MARKET_LABELS[activeMarket] || activeMarket} (${reason}).`
      );
    };

    const triggerStopNow = (reason?: string) => {
      if (reason) stoppedReason = reason;
      this.stopRequested = true;
      loopCtrl.resolve?.();
    };

    const recordLiveVirtualSettlement = (
      pending: {
        market: string;
        type: TradeType;
        param: string | number | null;
        dualOuPredictions?: { over: number; under: number };
        label: string;
        entrySpot: number;
        stake: number;
      },
      exitQuote: number,
      evalWon: boolean,
      evalDirection: 'rise' | 'fall' | 'flat',
      evalReason: string,
      vLossCountAfter: number
    ) => {
      const dualPreds = normalizeDualOuPredictions(pending.dualOuPredictions ?? s.dualOuPredictions);
      const dualAvgWinDigits = ((9 - dualPreds.over) + dualPreds.under) / 2;
      const estWinMult =
        pending.type === 'Differs'
          ? 0.09
          : pending.type === 'Match'
          ? 8.0
          : pending.type === 'Dual O5/U4'
          ? estimateDigitBarrierWinMultiplier(dualAvgWinDigits)
          : 0.95;
      const vProfit = evalWon
        ? Number((pending.stake * estWinMult).toFixed(2))
        : -pending.stake;
      const vPayout = evalWon ? Number((pending.stake + vProfit).toFixed(2)) : 0;
      seq += 1;
      const record: TradeRecord = {
        id: crypto.randomUUID(),
        seq,
        timestamp: nowIso(),
        isVirtual: true,
        market: pending.market,
        marketLabel: MARKET_LABELS[pending.market] || pending.market,
        contractType: pending.type,
        label: pending.label,
        contractIds: ['LIVE-TICK-1T'],
        stake: pending.stake,
        payout: vPayout,
        currency: virtualCurrency,
        ticks: 1,
        entrySpot: pending.entrySpot,
        exitSpot: exitQuote,
        profit: vProfit,
        won: evalWon,
        martingaleStep: 0,
        sessionTotalAfter: total,
        everyTick: true,
        tickDirection: evalDirection,
        tickReason: evalReason,
      };
      this.trades = [record, ...this.trades].slice(0, 500);
      this.session = {
        ...this.session,
        virtualTrades: this.session.virtualTrades + 1,
        virtualWins: this.session.virtualWins + (evalWon ? 1 : 0),
        virtualLossesStreak: vLossCountAfter,
      };
      this.emit('trade', record);
      this.emit('session', this.session);
      this.addLog(
        evalWon ? 'win' : 'loss',
        `V#${this.session.virtualTrades} [1t] ${pending.label} (${pending.market}) · ${evalWon ? 'WIN' : 'LOSS'} ${vProfit >= 0 ? '+' : ''}${vProfit.toFixed(2)} ${virtualCurrency} · Virtual losses ${vLossCountAfter}/${s.vneed}`
      );
    };

    try {
      await ensureAccountConn();
      if (useMultiStream) {
        await this.subscribeMultiMarkets(marketPool);
        for (const sym of marketPool) {
          const buf = this.multiTicks[sym];
          if (buf && buf.length > 0 && !lastTickByMarket[sym]) {
            lastTickByMarket[sym] = buf[buf.length - 1];
          }
        }
      } else if (this.tickMarket !== activeMarket || !this.tickConn?.isOpen()) {
        await this.startTickStream(activeMarket);
      }

      const dispatchRealTickTrade = (
        tradeMarket: string,
        t: TradeType,
        param: string | number | null,
        tradeStake: number,
        tradeStep: number,
        evalDirection?: 'rise' | 'fall' | 'flat',
        evalReason?: string,
        execSettings: BotSettings = s,
        strategyName: string | null = null,
        isRecoveryTrade: boolean = false
      ) => {
        if (inFlightReal || this.stopRequested || tpSlTriggered) return;
        inFlightReal = true;

        const activeId = crypto.randomUUID();
        const boundSettings: BotSettings =
          execSettings.market === tradeMarket ? execSettings : { ...execSettings, market: tradeMarket };
        const label = this.makeLabel(boundSettings, t, param, {
          isRecovery: isRecoveryTrade,
          strategyName,
        });
        const currency = this.account?.currency || this.session.currency || 'USD';
        const effectiveStake = DUAL_TYPES.includes(t)
          ? Number((tradeStake * 2).toFixed(2))
          : tradeStake;

        const baseActive: ActiveTrade = {
          id: activeId,
          isVirtual: false,
          market: tradeMarket,
          marketLabel: MARKET_LABELS[tradeMarket] || tradeMarket,
          contractType: t,
          label,
          contractIds: ['PENDING'],
          stake: effectiveStake,
          currency,
          ticks: 1,
          timestamp: nowIso(),
          everyTick: true,
          martingaleStep: tradeStep,
          tickDirection: evalDirection,
          tickReason: evalReason,
        };
        this.upsertActiveTrade(baseActive);

        const task = (async () => {
          try {
            const conn = await ensureAccountConn();
            const authMode = this.credentials!.authMode;

            const handlePurchased = (cids: string[]) => {
              const cur = this.activeTradesMap.get(activeId) ?? baseActive;
              this.upsertActiveTrade({ ...cur, contractIds: cids });
            };

            const handleEntrySpot = (
              entry: number,
              current?: number,
              liveProfit?: number
            ) => {
              const cur = this.activeTradesMap.get(activeId);
              if (!cur) return;
              this.upsertActiveTrade({
                ...cur,
                entrySpot: entry,
                currentSpot: current,
                profit: liveProfit,
              });
            };

            let profit = 0;
            let contractIds: string[] = [];
            let entrySpot: number | undefined;
            let exitSpot: number | undefined;
            let legs: number[] | undefined;

            if (DUAL_TYPES.includes(t)) {
              const res = await this.executeDualContract(
                conn,
                boundSettings,
                t,
                tradeStake,
                currency,
                ticks,
                authMode,
                ensureAccountConn,
                handlePurchased,
                handleEntrySpot,
                { forceDirectBuy: true, everyTick: true }
              );
              profit = res.profit;
              legs = res.legs;
              contractIds = res.contractIds;
              entrySpot = res.entrySpot;
              exitSpot = res.exitSpot;
            } else {
              const res = await this.executeSingleContract(
                conn,
                boundSettings,
                t,
                param,
                tradeStake,
                currency,
                ticks,
                authMode,
                ensureAccountConn,
                handlePurchased,
                handleEntrySpot,
                { forceDirectBuy: true, everyTick: true }
              );
              profit = res.profit;
              contractIds = res.contractIds;
              entrySpot = res.entrySpot;
              exitSpot = res.exitSpot;
            }

            const won = profit > 0;
            total = Number((total + profit).toFixed(2));
            seq += 1;
            const payout = won ? Number((effectiveStake + profit).toFixed(2)) : 0;

            const activeSnapshot = this.activeTradesMap.get(activeId);
            const record: TradeRecord = {
              id: activeId,
              seq,
              timestamp: nowIso(),
              isVirtual: false,
              market: tradeMarket,
              marketLabel: MARKET_LABELS[tradeMarket] || tradeMarket,
              contractType: t,
              label,
              contractIds,
              stake: effectiveStake,
              payout,
              currency,
              ticks: 1,
              entrySpot,
              exitSpot,
              profit,
              won,
              legs,
              martingaleStep: tradeStep,
              sessionTotalAfter: total,
              balanceAfter: this.account?.balance,
              everyTick: true,
              tickDirection: activeSnapshot?.tickDirection ?? evalDirection,
              tickReason: activeSnapshot?.tickReason ?? evalReason,
            };

            this.trades = [record, ...this.trades].slice(0, 500);
            this.removeActiveTrade(activeId);

            this.addLog(
              won ? 'win' : 'loss',
              `#${this.session.realTrades + 1} [1t] ${label} (stake ${tradeStake}${tradeStep > 0 ? ` · M${tradeStep}` : ''}) · ${won ? 'WIN' : 'LOSS'} ${profit >= 0 ? '+' : ''}${profit.toFixed(2)} ${currency} · P/L ${total >= 0 ? '+' : ''}${total.toFixed(2)}`
            );

            // Authoritatively reconcile stake, Martingale step, recovery, hybrid rotation, virtual phase, and market switch
            const rec = reconcileTerminalEveryTickRealSettlement({
              won,
              baseStake: base,
              currentStake: stake,
              currentStep: step,
              martEnabled: s.mart,
              martMultiplier: s.mult,
              maxMartStake: MAX_MART_STAKE,
              fixedMartEnabled: isFixedMart,
              fixedMartStakes: fixedStakes,
              fixedMinStake,
              virtualEnabled: s.virtual,
              continuousRealAfterVirtual: s.cont,
              inRecovery,
              recoveryEnabled: Boolean(s.recoveryEnabled),
              typesCount: s.types.length,
              currentTypeIndex: idx,
              switchMode,
            });

            step = rec.nextStep;
            stake = rec.nextStake;
            inRecovery = rec.nextInRecovery;
            idx = rec.nextTypeIndex;
            inRealPhase = rec.nextInRealPhase;
            if (rec.nextVirtualLosses !== null) {
              vloss = rec.nextVirtualLosses;
            }

            if (rec.recoveryCleared) {
              this.addLog('info', 'Real win confirmed — Recovery Contract cleared; returning to primary strategy.');
            } else if (won && tradeStep > 0) {
              this.addLog('info', `Real win confirmed — Martingale reset to base stake (${base}).`);
            }
            if (rec.recoveryActivated) {
              this.addLog(
                'warn',
                `Real loss — Recovery Contract (${s.recoveryType ?? 'Over'}) active until a real win.`
              );
            }
            if (rec.hybridRotated) {
              this.addLog('info', `Real loss — switching hybrid type to ${s.types[idx]}.`);
            }
            if (rec.fixedCapped) {
              this.addLog('warn', 'Fixed Martingale sequence completed; stake reset to Item #1.');
            } else if (rec.martCapped) {
              this.addLog('warn', 'Martingale safety cap reached; stake reset to base.');
            }
            if (s.virtual && won) {
              this.addLog('info', 'Real win confirmed — returning to virtual tick phase.');
            } else if (s.virtual && !won && !s.cont) {
              this.addLog('info', 'Returning to virtual tick phase.');
            }

            if (rec.shouldAdvanceMarket && rec.advanceMarketReason) {
              advanceMarket(rec.advanceMarketReason);
            }

            this.session = {
              ...this.session,
              contractStage:
                this.stopRequested || tpSlTriggered ? 'IS_STOPPING' : 'CONTRACT_CLOSED',
              realTrades: this.session.realTrades + 1,
              realWins: this.session.realWins + (won ? 1 : 0),
              realLosses: this.session.realLosses + (won ? 0 : 1),
              totalStake: Number((this.session.totalStake + effectiveStake).toFixed(2)),
              totalPayout: Number((this.session.totalPayout + payout).toFixed(2)),
              totalProfit: total,
              martingaleStep: step,
              currentStake: stake,
              activeTypeIndex: idx,
              inRecovery,
              recoveryType: inRecovery ? (s.recoveryType ?? 'Over') : null,
              inRealPhase,
              virtualLossesStreak: vloss,
              activeMarket,
            };
            this.emit('trade', record);
            this.emit('session', this.session);

            if (!tpSlTriggered && total >= s.tp) {
              tpSlTriggered = true;
              const reason = `Take profit reached (${total >= 0 ? '+' : ''}${total.toFixed(2)} ${currency})`;
              this.addLog('win', reason);
              this.session = {
                ...this.session,
                status: 'stopping',
                contractStage: 'IS_STOPPING',
              };
              this.emit('session', this.session);
              triggerStopNow(reason);
            } else if (!tpSlTriggered && total <= -s.sl) {
              tpSlTriggered = true;
              const reason = `Stop loss reached (${total.toFixed(2)} ${currency})`;
              this.addLog('error', reason);
              this.session = {
                ...this.session,
                status: 'stopping',
                contractStage: 'IS_STOPPING',
              };
              this.emit('session', this.session);
              triggerStopNow(reason);
            }
          } catch (err: any) {
            this.removeActiveTrade(activeId);
            const msg = String(err?.message || 'Every-tick trade error');
            if (this.isFatalTradingError(msg)) {
              fatalError = err instanceof Error ? err : new Error(msg);
              triggerStopNow(msg);
            } else if (!this.stopRequested) {
              this.addLog('warn', `1-tick contract issue (${msg}); continuing tick stream.`);
            }
          } finally {
            inFlightReal = false;
          }
        })().finally(() => {
          inFlightRealTrades.delete(task);
        });

        inFlightRealTrades.add(task);
      };

      const dispatchVirtualTickTrade = (
        tradeMarket: string,
        t: TradeType,
        param: string | number | null,
        openQuote: number,
        evalDirection: 'rise' | 'fall' | 'flat',
        evalReason: string,
        execSettings: BotSettings = s,
        strategyName: string | null = null
      ) => {
        if (inFlightVirtual || inFlightReal || this.stopRequested || tpSlTriggered) return;

        const vStake = 0.35;
        const vTotalStake = DUAL_TYPES.includes(t) ? Number((vStake * 2).toFixed(2)) : vStake;
        const boundSettings: BotSettings =
          execSettings.market === tradeMarket ? execSettings : { ...execSettings, market: tradeMarket };
        const label = this.makeLabel(boundSettings, t, param, { strategyName });

        if (useVirtualConn && this.hasVirtualToken()) {
          inFlightVirtual = true;
          const vActiveId = crypto.randomUUID();
          const vBaseActive: ActiveTrade = {
            id: vActiveId,
            isVirtual: true,
            market: tradeMarket,
            marketLabel: MARKET_LABELS[tradeMarket] || tradeMarket,
            contractType: t,
            label,
            contractIds: ['PENDING'],
            stake: vTotalStake,
            currency: virtualCurrency,
            ticks: 1,
            timestamp: nowIso(),
            everyTick: true,
            martingaleStep: 0,
            tickDirection: evalDirection,
            tickReason: evalReason,
          };
          this.upsertActiveTrade(vBaseActive);

          const task = (async () => {
            try {
              const vConn = virtualConn?.isOpen()
                ? virtualConn
                : await this.ensureVirtualConn();
              virtualConn = vConn;
              virtualCurrency = this.virtualAccount?.currency || virtualCurrency;
              virtualAuthMode = this.virtualCredentials?.authMode || virtualAuthMode;

              const handleVirtualPurchased = (cids: string[]) => {
                const cur = this.activeTradesMap.get(vActiveId) ?? vBaseActive;
                this.upsertActiveTrade({ ...cur, contractIds: cids });
              };

              const handleVirtualEntrySpot = (
                entry: number,
                current?: number,
                liveProfit?: number
              ) => {
                const cur = this.activeTradesMap.get(vActiveId);
                if (!cur) return;
                this.upsertActiveTrade({
                  ...cur,
                  entrySpot: entry,
                  currentSpot: current,
                  profit: liveProfit,
                });
              };

              const res = DUAL_TYPES.includes(t)
                ? await this.executeDualContract(
                    vConn,
                    boundSettings,
                    t,
                    vStake,
                    virtualCurrency,
                    ticks,
                    virtualAuthMode,
                    () => this.ensureVirtualConn(),
                    handleVirtualPurchased,
                    handleVirtualEntrySpot,
                    { forceDirectBuy: true, everyTick: true }
                  )
                : await this.executeSingleContract(
                    vConn,
                    boundSettings,
                    t,
                    param,
                    vStake,
                    virtualCurrency,
                    ticks,
                    virtualAuthMode,
                    () => this.ensureVirtualConn(),
                    handleVirtualPurchased,
                    handleVirtualEntrySpot,
                    { forceDirectBuy: true, everyTick: true }
                  );
              const vWon = res.profit > 0;
              const vPayout = vWon ? Number((vTotalStake + res.profit).toFixed(2)) : 0;
              const activeSnapshot = this.activeTradesMap.get(vActiveId);
              vloss = vWon ? 0 : vloss + 1;
              seq += 1;
              const record: TradeRecord = {
                id: vActiveId,
                seq,
                timestamp: nowIso(),
                isVirtual: true,
                market: tradeMarket,
                marketLabel: MARKET_LABELS[tradeMarket] || tradeMarket,
                contractType: t,
                label,
                contractIds: res.contractIds,
                stake: vTotalStake,
                payout: vPayout,
                currency: virtualCurrency,
                ticks: 1,
                entrySpot: res.entrySpot,
                exitSpot: res.exitSpot,
                profit: res.profit,
                won: vWon,
                legs: (res as { legs?: number[] }).legs,
                martingaleStep: 0,
                sessionTotalAfter: total,
                everyTick: true,
                tickDirection: activeSnapshot?.tickDirection ?? evalDirection,
                tickReason: activeSnapshot?.tickReason ?? evalReason,
              };
              this.removeActiveTrade(vActiveId);
              this.trades = [record, ...this.trades].slice(0, 500);
              const reachedTarget = !vWon && vloss >= s.vneed;
              if (reachedTarget) {
                inRealPhase = true;
              }
              this.session = {
                ...this.session,
                virtualTrades: this.session.virtualTrades + 1,
                virtualWins: this.session.virtualWins + (vWon ? 1 : 0),
                virtualLossesStreak: vloss,
                inRealPhase,
              };
              this.emit('trade', record);
              this.emit('session', this.session);
              this.addLog(
                vWon ? 'win' : 'loss',
                `V#${this.session.virtualTrades} [1t] ${label} · ${vWon ? 'WIN' : 'LOSS'} ${res.profit >= 0 ? '+' : ''}${res.profit.toFixed(2)} ${virtualCurrency} · Virtual losses ${vloss}/${s.vneed}`
              );
              if (reachedTarget) {
                this.addLog(
                  'warn',
                  `Virtual loss target (${s.vneed}) reached. Firing REAL 1-tick ${s.cont ? 'trades' : 'trade'} (stake ${stake}${step > 0 ? ` · M${step}` : ''}).`
                );
              } else if (switchMode === 'on_trade') {
                advanceMarket('every trade');
              }
            } catch (err: any) {
              this.removeActiveTrade(vActiveId);
              const msg = String(err?.message || '');
              if (this.isHardAuthError(msg) || msg.toLowerCase().includes('insufficient')) {
                useVirtualConn = false;
                if (!this.stopRequested) {
                  this.addLog(
                    'warn',
                    `Virtual account notice (${msg}). Switching to live tick virtual evaluation.`
                  );
                }
              }
            } finally {
              inFlightVirtual = false;
            }
          })().finally(() => {
            inFlightVirtualTrades.delete(task);
          });
          inFlightVirtualTrades.add(task);
          return;
        }

        // Fast live-tick virtual tracking: record entry spot on open tick, settle cleanly on next tick
        pendingLiveVirtual = {
          market: tradeMarket,
          type: t,
          param,
          dualOuPredictions: boundSettings.dualOuPredictions,
          label,
          entrySpot: openQuote,
          stake: vTotalStake,
        };
      };

      const onTickReceived = (pt: TickPoint, tickSym: string) => {
        if (this.stopRequested || tpSlTriggered) return;
        const prevProc = lastProcessedByMarket[tickSym];
        if (prevProc && pt.epoch === prevProc.epoch && pt.quote === prevProc.quote) return;
        lastProcessedByMarket[tickSym] = { epoch: pt.epoch, quote: pt.quote };
        lastTickReceivedAt = Date.now();

        const prevTickForMarket = lastTickByMarket[tickSym] ?? null;
        lastTickByMarket[tickSym] = pt;

        // Update live spot/outcome preview on the active trade belonging to tickSym
        if (this.activeTradesMap.size > 0) {
          let updatedAny = false;
          for (const [id, activeItem] of this.activeTradesMap.entries()) {
            if (activeItem.market !== tickSym) continue;
            const dt = activeItem.contractType as 'Differs' | 'Match' | 'Over' | 'Under';
            const itemParam = DIGIT_TYPES.includes(activeItem.contractType)
              ? s.digits[dt] ?? null
              : null;
            const itemEval = this.evaluateEveryTickOutcome(
              activeItem.contractType,
              itemParam,
              prevTickForMarket,
              pt,
              s.dualOuPredictions
            );
            this.activeTradesMap.set(id, {
              ...activeItem,
              currentSpot: pt.quote,
              tickOutcome: itemEval.won ? 'WIN' : 'LOSS',
              tickDirection: itemEval.direction,
              tickReason: itemEval.reason,
            });
            updatedAny = true;
          }
          if (updatedAny) {
            this.emitActiveTradesState();
          }
        }

        // Settle live-tick virtual trade if it belongs to tickSym
        if (s.virtual && !inRealPhase && pendingLiveVirtual && pendingLiveVirtual.market === tickSym) {
          const vEval = this.evaluateEveryTickOutcome(
            pendingLiveVirtual.type,
            pendingLiveVirtual.param,
            prevTickForMarket,
            pt,
            pendingLiveVirtual.dualOuPredictions ?? s.dualOuPredictions
          );
          vloss = vEval.won ? 0 : vloss + 1;
          recordLiveVirtualSettlement(
            pendingLiveVirtual,
            pt.quote,
            vEval.won,
            vEval.direction,
            vEval.reason,
            vloss
          );
          pendingLiveVirtual = null;
          if (vloss >= s.vneed) {
            inRealPhase = true;
            this.addLog(
              'warn',
              `Virtual loss target (${s.vneed}) reached on tick (${vEval.reason}). Firing REAL 1-tick ${s.cont ? 'trades' : 'trade'} (stake ${stake}${step > 0 ? ` · M${step}` : ''}).`
            );
          } else if (switchMode === 'on_trade') {
            advanceMarket('every trade');
          }
        }

        // Only open trades when tick matches current activeMarket
        if (tickSym !== activeMarket) return;

        const previewEval = this.evaluateEveryTickOutcome(
          s.types[idx],
          this.pickParam(s, s.types[idx]),
          prevTickForMarket,
          pt,
          s.dualOuPredictions
        );

        // Gentle 1-by-1 guard: while a contract is settling on Deriv, keep live tick info fresh without overlapping
        if (inFlightReal || inFlightVirtual) {
          this.session = {
            ...this.session,
            lastTickId: `${pt.epoch}-${Date.now()}`,
            lastTickWon: previewEval.won,
            lastTickReason: previewEval.reason,
            lastTickDirection: previewEval.direction,
            lastTickDigit: pt.lastDigit,
          };
          this.emit('session', this.session);
          return;
        }

        const willExecuteReal = !s.virtual || inRealPhase;
        const useRecoveryNext = Boolean(s.recoveryEnabled && inRecovery && willExecuteReal);
        const resolved = this.resolveExecutionParams(
          s,
          s.types[idx],
          useRecoveryNext,
          activeMarket
        );
        const nextType = resolved.effectiveType;
        const nextParam = resolved.param;

        const displayEval =
          nextType === s.types[idx]
            ? previewEval
            : this.evaluateEveryTickOutcome(
                nextType,
                nextParam,
                prevTickForMarket,
                pt,
                resolved.effectiveSettings.dualOuPredictions
              );

        if (this.stopRequested || tpSlTriggered) return;

        if (willExecuteReal) {
          if (s.analysisStreamEnabled && s.analysisSignalGate && resolved.analysisSignal !== 'ENTER') {
            this.session = {
              ...this.session,
              lastTickId: `${pt.epoch}-${Date.now()}`,
              lastTickWon: displayEval.won,
              lastTickReason: displayEval.reason,
              lastTickDirection: displayEval.direction,
              lastTickDigit: pt.lastDigit,
            };
            this.emit('session', this.session);
            return;
          }

          this.session = {
            ...this.session,
            contractStage: 'PURCHASE_SENT',
            activeTypeIndex: idx,
            activeType: nextType,
            currentTicks: 1,
            currentStake: stake,
            martingaleStep: step,
            virtualLossesStreak: vloss,
            inRealPhase: true,
            everyTick: true,
            lastTickId: `${pt.epoch}-${Date.now()}`,
            lastTickWon: displayEval.won,
            lastTickReason: displayEval.reason,
            lastTickDirection: displayEval.direction,
            lastTickDigit: pt.lastDigit,
            inRecovery: useRecoveryNext,
            recoveryType: useRecoveryNext ? nextType : null,
            activeAnalysisStrategy: resolved.analysisStrategy,
            activeMarket,
          };
          this.emit('session', this.session);

          dispatchRealTickTrade(
            activeMarket,
            nextType,
            nextParam,
            stake,
            step,
            displayEval.direction,
            displayEval.reason,
            resolved.effectiveSettings,
            resolved.analysisStrategy,
            useRecoveryNext
          );
        } else {
          this.session = {
            ...this.session,
            activeTypeIndex: idx,
            activeType: nextType,
            currentTicks: 1,
            currentStake: stake,
            martingaleStep: step,
            virtualLossesStreak: vloss,
            inRealPhase: false,
            everyTick: true,
            lastTickId: `${pt.epoch}-${Date.now()}`,
            lastTickWon: displayEval.won,
            lastTickReason: displayEval.reason,
            lastTickDirection: displayEval.direction,
            lastTickDigit: pt.lastDigit,
            inRecovery: false,
            recoveryType: null,
            activeAnalysisStrategy: resolved.analysisStrategy,
            activeMarket,
          };
          this.emit('session', this.session);

          if (!pendingLiveVirtual) {
            dispatchVirtualTickTrade(
              activeMarket,
              nextType,
              nextParam,
              pt.quote,
              displayEval.direction,
              displayEval.reason,
              resolved.effectiveSettings,
              resolved.analysisStrategy
            );
          }
        }
      };

      const attachTickListener = () => {
        if (tickSubRef.unsub) {
          tickSubRef.unsub();
          tickSubRef.unsub = null;
        }
        if (useMultiStream) {
          tickStreamConn = this.multiTickConn;
          if (tickStreamConn) {
            tickSubRef.unsub = tickStreamConn.onMessage((msg) => {
              if (msg.msg_type === 'tick' && msg.tick && marketPool.includes(msg.tick.symbol)) {
                const sym = String(msg.tick.symbol);
                const q = Number(msg.tick.quote);
                const pt: TickPoint = {
                  epoch: Number(msg.tick.epoch),
                  quote: q,
                  lastDigit: extractLastDigit(q, sym),
                };
                if (sym === activeMarket) {
                  this.tickMarket = activeMarket;
                  this.ticks = [...this.ticks, pt].slice(-60);
                  this.emit('tick', { market: activeMarket, tick: pt });
                }
                onTickReceived(pt, sym);
              }
            });
          }
        } else {
          tickStreamConn = this.tickConn;
          if (tickStreamConn) {
            tickSubRef.unsub = tickStreamConn.onMessage((msg) => {
              if (msg.msg_type === 'tick' && msg.tick && msg.tick.symbol === activeMarket) {
                const q = Number(msg.tick.quote);
                onTickReceived(
                  {
                    epoch: Number(msg.tick.epoch),
                    quote: q,
                    lastDigit: extractLastDigit(q, activeMarket),
                  },
                  activeMarket
                );
              }
            });
          }
        }
      };

      attachTickListener();

      await new Promise<void>((resolve) => {
        let finished = false;
        const finishLoop = () => {
          if (finished) return;
          finished = true;
          clearInterval(pollTimer);
          resolve();
        };
        loopCtrl.resolve = finishLoop;
        const pollTimer = setInterval(async () => {
          if (this.stopRequested || tpSlTriggered || fatalError) {
            finishLoop();
            return;
          }
          if (useMultiStream) {
            if (!this.multiTickConn?.isOpen() || Date.now() - lastTickReceivedAt > 12_000) {
              try {
                await this.subscribeMultiMarkets(marketPool);
                attachTickListener();
                lastTickReceivedAt = Date.now();
              } catch {
                // retry next interval
              }
            } else if (this.multiTickConn !== tickStreamConn) {
              attachTickListener();
            }
          } else {
            // Watchdog: ensure tick stream stays live if socket stalls
            if (!this.tickConn?.isOpen() || Date.now() - lastTickReceivedAt > 12_000) {
              try {
                if (this.tickConn?.isOpen()) {
                  this.tickConn.forceDisconnect();
                }
                await this.startTickStream(activeMarket);
                attachTickListener();
                lastTickReceivedAt = Date.now();
              } catch {
                // retry next interval
              }
            } else if (this.tickConn !== tickStreamConn) {
              attachTickListener();
            }
          }
        }, 1500);
        if (this.stopRequested || tpSlTriggered || fatalError) {
          finishLoop();
        }
      });

      if (tickSubRef.unsub) {
        tickSubRef.unsub();
        tickSubRef.unsub = null;
      }

      const pendingInFlight = [...inFlightRealTrades, ...inFlightVirtualTrades];
      if (pendingInFlight.length > 0) {
        this.session = {
          ...this.session,
          status: 'stopping',
          contractStage: 'IS_STOPPING',
        };
        this.emit('session', this.session);
        await Promise.race([
          Promise.allSettled(pendingInFlight),
          sleep(15_000),
        ]);
      }

      await this.refreshBalance().catch(() => {});

      if (fatalError) {
        throw fatalError;
      }

      this.session = {
        ...this.session,
        status: 'idle',
        contractStage: 'NOT_RUNNING',
        stoppedReason,
        currentStake: stake,
        martingaleStep: step,
        virtualLossesStreak: vloss,
        inRealPhase: !s.virtual || inRealPhase,
        openTradesCount: 0,
        inRecovery: false,
        recoveryType: null,
        activeAnalysisStrategy: null,
        activeMarket: null,
      };
      this.emit('session', this.session);
      this.addLog(
        'info',
        `Every-Tick session finished (${stoppedReason}). Real trades: ${this.session.realTrades}, Wins: ${this.session.realWins}, Total P/L: ${total >= 0 ? '+' : ''}${total.toFixed(2)} ${this.account?.currency ?? ''}`
      );
    } catch (err: any) {
      const msg = err?.message || 'Unexpected every-tick session error';
      this.session = {
        ...this.session,
        status: 'error',
        contractStage: 'NOT_RUNNING',
        errorMessage: msg,
        stoppedReason: msg,
        openTradesCount: 0,
        inRecovery: false,
        recoveryType: null,
        activeAnalysisStrategy: null,
        activeMarket: null,
      };
      this.emit('session', this.session);
      this.addLog('error', `Every-Tick session halted: ${msg}`);
    } finally {
      if (tickSubRef.unsub) {
        tickSubRef.unsub();
        tickSubRef.unsub = null;
      }
      this.clearActiveTrades();
      this.stopRequested = false;
      this.activeLoopPromise = null;
    }
  }

  private async runTradingLoop(s: BotSettings): Promise<void> {
    const fast = s.exec === 'fast';
    const isFixedMart = Boolean(s.fixedMart);
    const fixedMinStake = s.types.includes('Accumulator') ? 1.0 : 0.01;
    const fixedStakes = isFixedMart
      ? normalizeFixedMartStakes(s.fixedMartStakes, fixedMinStake)
      : [];
    const base = isFixedMart ? fixedStakes[0] : s.stake;
    const isDualSync = s.mode === 'dual_sync';
    const dualSyncCfg = isDualSync ? getDualSyncPairConfig(s.dualSyncPair) : null;
    let stake = isDualSync ? Number((base * 2).toFixed(2)) : base;
    let step = 0;
    let leg1Stake = base;
    let leg2Stake = base;
    let leg1Step = 0;
    let leg2Step = 0;
    let idx = 0;
    let inRecovery = false;
    let vloss = 0;
    let inRealPhase = !s.virtual;
    let total = 0;
    let curTicks = s.ticks;
    let seq = 0;
    let stoppedReason = 'Stopped by user';

    const ensureAccountConn = () => this.ensureAccountConn();

    // Use configured Virtual API/PAT connection for Virtual Phase when s.virtual is true
    let virtualConn: DerivWsConnection | null = null;
    let virtualCurrency = this.virtualAccount?.currency || 'USD';
    let virtualAuthMode: AuthMode = this.virtualCredentials?.authMode || 'api_token';

    if (s.virtual && this.hasVirtualToken()) {
      try {
        virtualConn = await this.ensureVirtualConn();
        virtualCurrency = this.virtualAccount?.currency || 'USD';
        virtualAuthMode = this.virtualCredentials!.authMode;
        this.addLog(
          'info',
          `Virtual phase active on ${this.virtualAccount?.loginId} (${(this.virtualAccount?.balance ?? 0).toFixed(2)} ${virtualCurrency}).`
        );
      } catch (err: any) {
        this.addLog(
          'warn',
          `Virtual token connection failed (${err?.message}). Falling back to live tick virtual evaluation.`
        );
        virtualConn = null;
      }
    } else if (s.virtual) {
      s.virtual = false;
      inRealPhase = true;
      this.addLog(
        'info',
        'Virtual mode skipped: no Virtual API/PAT token configured in Settings.'
      );
    }

    const effectiveTicks = (): number => {
      const activeStep = isDualSync ? Math.max(leg1Step, leg2Step) : step;
      if ((s.mart || isFixedMart) && s.martTickStep > 0 && s.martTicks > 0 && activeStep >= s.martTickStep) {
        return s.martTicks;
      }
      return s.ticks;
    };

    const switchMode = s.marketSwitchMode ?? 'off';
    const marketPool = this.buildMarketPool(s);
    let marketIdx = 0;
    let activeMarket = marketPool[0] || s.market;
    const checkedBarrierMarkets = new Set<string>();

    const advanceMarket = (reason: string) => {
      if (marketPool.length <= 1) return;
      const prev = activeMarket;
      marketIdx = (marketIdx + 1) % marketPool.length;
      activeMarket = marketPool[marketIdx];
      this.syncActiveChartMarket(activeMarket);
      this.session = { ...this.session, activeMarket };
      this.emit('session', this.session);
      this.addLog(
        'info',
        `Market switched: ${MARKET_LABELS[prev] || prev} -> ${MARKET_LABELS[activeMarket] || activeMarket} (${reason}).`
      );
    };

    try {
      if (switchMode !== 'off' && marketPool.length > 1) {
        await this.subscribeMultiMarkets(marketPool).catch(() => {});
      }

      const ensureBarrierChecksForMarket = async (connRef: DerivWsConnection, mkt: string) => {
        if (checkedBarrierMarkets.has(mkt)) return;
        checkedBarrierMarkets.add(mkt);
        const ticksToCheck =
          (s.mart || isFixedMart) && s.martTickStep > 0 && s.martTicks > 0
            ? [s.ticks, s.martTicks]
            : [s.ticks];
        for (const tk of ticksToCheck) {
          for (const t of s.types) {
            if (t === 'Higher' || t === 'Lower') {
              await this.checkBarrierContract(connRef, mkt, t, tk, this.credentials!.authMode);
            } else if (t === 'Dual H/L') {
              await this.checkBarrierContract(connRef, mkt, 'Higher', tk, this.credentials!.authMode);
              await this.checkBarrierContract(connRef, mkt, 'Lower', tk, this.credentials!.authMode);
            } else if (t === 'Only Ups' || t === 'Only Downs') {
              await this.checkActiveSymbolAndContractsFor(
                connRef,
                mkt,
                [this.mapContractType(t, this.credentials!.authMode)],
                tk
              );
            } else if (t === 'Dual Only Ups/Downs') {
              await this.checkActiveSymbolAndContractsFor(connRef, mkt, ['RUNHIGH', 'RUNLOW'], tk);
            }
          }
        }
        if (!isDualSync && s.recoveryEnabled && s.recoveryType) {
          const rt = s.recoveryType;
          const recBounds = getTicksBoundsForTypes(
            [rt],
            rt === 'Higher' || rt === 'Lower' || rt === 'Dual H/L'
          );
          const rtk =
            s.recoveryTicks !== undefined
              ? Math.max(recBounds.minTicks, Math.min(recBounds.maxTicks, s.recoveryTicks))
              : Math.max(recBounds.minTicks, Math.min(recBounds.maxTicks, s.ticks));
          if (rt === 'Higher' || rt === 'Lower') {
            await this.checkBarrierContract(connRef, mkt, rt, rtk, this.credentials!.authMode);
          } else if (rt === 'Dual H/L') {
            await this.checkBarrierContract(connRef, mkt, 'Higher', rtk, this.credentials!.authMode);
            await this.checkBarrierContract(connRef, mkt, 'Lower', rtk, this.credentials!.authMode);
          } else if (rt === 'Only Ups' || rt === 'Only Downs') {
            await this.checkActiveSymbolAndContractsFor(
              connRef,
              mkt,
              [this.mapContractType(rt, this.credentials!.authMode)],
              rtk
            );
          } else if (rt === 'Dual Only Ups/Downs') {
            await this.checkActiveSymbolAndContractsFor(connRef, mkt, ['RUNHIGH', 'RUNLOW'], rtk);
          }
        }
      };

      // Pre-check Higher/Lower and Only Ups/Downs duration support on starting market
      const conn0 = await ensureAccountConn();
      await ensureBarrierChecksForMarket(conn0, activeMarket);

      let consecutiveTransientErrors = 0;
      while (!this.stopRequested) {
        const useRecovery = Boolean(
          !isDualSync && s.recoveryEnabled && inRecovery && (!s.virtual || inRealPhase)
        );
        const resolved = this.resolveExecutionParams(
          s,
          isDualSync ? dualSyncCfg!.tradeType : s.types[idx],
          useRecovery,
          activeMarket
        );
        const t = resolved.effectiveType;
        const param = resolved.param;
        const execSettings = resolved.effectiveSettings;
        const currentDualStakes: [number, number] | undefined = isDualSync
          ? [leg1Stake, leg2Stake]
          : undefined;
        const currentDualSteps: [number, number] | undefined = isDualSync
          ? [leg1Step, leg2Step]
          : undefined;
        const label = this.makeLabel(execSettings, t, param, {
          isRecovery: useRecovery,
          strategyName: isDualSync ? null : resolved.analysisStrategy,
          legStakes: currentDualStakes,
        });
        const activeBounds = getTicksBoundsForTypes(
          [t],
          BARRIER_TYPES.includes(t) || t === 'Dual H/L'
        );
        const rawTicks =
          useRecovery && s.recoveryTicks !== undefined ? s.recoveryTicks : effectiveTicks();
        const tk =
          t === 'Accumulator'
            ? 0
            : Math.max(activeBounds.minTicks, Math.min(activeBounds.maxTicks, rawTicks));
        const tradeStake = isDualSync
          ? Number((leg1Stake + leg2Stake).toFixed(2))
          : t === 'Accumulator'
          ? Math.max(1, stake)
          : stake;

        this.session = {
          ...this.session,
          activeTypeIndex: idx,
          activeType: t,
          currentTicks: tk,
          currentStake: tradeStake,
          martingaleStep: isDualSync ? Math.max(leg1Step, leg2Step) : step,
          virtualLossesStreak: vloss,
          inRealPhase: !s.virtual || inRealPhase,
          inRecovery: useRecovery,
          recoveryType: useRecovery ? t : null,
          activeAnalysisStrategy: isDualSync ? null : resolved.analysisStrategy,
          activeMarket,
          dualSyncPair: isDualSync ? dualSyncCfg!.id : null,
          dualSyncLegStakes: currentDualStakes ?? null,
          dualSyncLegSteps: currentDualSteps ?? null,
        };
        this.emit('session', this.session);

        if (
          !isDualSync &&
          s.analysisStreamEnabled &&
          s.analysisSignalGate &&
          (!s.virtual || inRealPhase) &&
          resolved.analysisSignal !== 'ENTER'
        ) {
          await sleep(650);
          continue;
        }

        try {
        // ----- VIRTUAL PHASE -----
        if (s.virtual && !inRealPhase) {
          const vStake = t === 'Accumulator' ? 1.0 : 0.35;
          let vProfit = 0;
          let entrySpot: number | undefined;
          let exitSpot: number | undefined;
          let legs: number[] | undefined;
          let cids: string[] = [];

          if (this.hasVirtualToken() && (!virtualConn || !virtualConn.isOpen())) {
            virtualConn = await this.ensureVirtualConn().catch(() => null);
          }

          if (virtualConn && virtualConn.isOpen()) {
            if (DUAL_TYPES.includes(t)) {
              const res = await this.executeDualContract(
                virtualConn,
                execSettings,
                t,
                vStake,
                virtualCurrency,
                tk,
                virtualAuthMode,
                () => this.ensureVirtualConn()
              );
              vProfit = res.profit;
              legs = res.legs;
              cids = res.contractIds;
              entrySpot = res.entrySpot;
              exitSpot = res.exitSpot;
            } else {
              const res = await this.executeSingleContract(
                virtualConn,
                execSettings,
                t,
                param,
                vStake,
                virtualCurrency,
                tk,
                virtualAuthMode,
                () => this.ensureVirtualConn()
              );
              vProfit = res.profit;
              cids = res.contractIds;
              entrySpot = res.entrySpot;
              exitSpot = res.exitSpot;
            }
          } else {
            const sim = await this.simulateVirtualTradeOnLiveTicks(execSettings, t, param, tk);
            vProfit = sim.profit;
            entrySpot = sim.entrySpot;
            exitSpot = sim.exitSpot;
            legs = sim.legs;
            cids = ['LIVE-TICK-SIM'];
          }

          const vWon = vProfit > 0;
          const vTotalStake = DUAL_TYPES.includes(t) ? vStake * 2 : vStake;
          const vPayout = vProfit > 0 ? Number((vTotalStake + vProfit).toFixed(2)) : 0;
          vloss = vWon ? 0 : vloss + 1;
          seq += 1;

          const record: TradeRecord = {
            id: crypto.randomUUID(),
            seq,
            timestamp: nowIso(),
            isVirtual: true,
            market: activeMarket,
            marketLabel: MARKET_LABELS[activeMarket] || activeMarket,
            contractType: t,
            label,
            contractIds: cids,
            stake: vTotalStake,
            payout: vPayout,
            currency: virtualCurrency,
            ticks: tk,
            entrySpot,
            exitSpot,
            profit: vProfit,
            won: vWon,
            legs,
            martingaleStep: step,
            sessionTotalAfter: total,
          };

          this.trades = [record, ...this.trades].slice(0, 500);
          this.session = {
            ...this.session,
            contractStage: this.stopRequested ? 'IS_STOPPING' : 'CONTRACT_CLOSED',
            virtualTrades: this.session.virtualTrades + 1,
            virtualWins: this.session.virtualWins + (vWon ? 1 : 0),
            virtualLossesStreak: vloss,
          };

          this.emit('trade', record);
          this.emit('session', this.session);
          this.addLog(
            vWon ? 'win' : 'loss',
            `V#${this.session.virtualTrades} ${label} (${activeMarket}) · ${vWon ? 'WIN' : 'LOSS'} ${vProfit >= 0 ? '+' : ''}${vProfit.toFixed(2)} · Virtual losses ${vloss}/${s.vneed}`
          );

          if (switchMode === 'on_trade') {
            advanceMarket('every trade');
          }

          if (vloss >= s.vneed) {
            inRealPhase = true;
            this.session = { ...this.session, inRealPhase: true };
            this.emit('session', this.session);
            this.addLog('warn', `Virtual loss target (${s.vneed}) reached. Switching to REAL trade (${t} on ${activeMarket}).`);
            continue;
          }

          if (!this.isFastExecution() && !this.stopRequested) {
            await sleep(900);
          }
          continue;
        }

        // ----- REAL TRADE PHASE -----
        this.session = {
          ...this.session,
          contractStage: this.stopRequested ? 'IS_STOPPING' : 'PURCHASE_SENT',
        };
        this.emit('session', this.session);

        const conn = await ensureAccountConn();
        await ensureBarrierChecksForMarket(conn, activeMarket);
        const authMode = this.credentials!.authMode;
        const currency = this.account!.currency;

        let profit = 0;
        let contractIds: string[] = [];
        let entrySpot: number | undefined;
        let exitSpot: number | undefined;
        let legs: number[] | undefined;

        const effectiveStake = isDualSync
          ? Number((leg1Stake + leg2Stake).toFixed(2))
          : DUAL_TYPES.includes(t)
          ? Number((tradeStake * 2).toFixed(2))
          : tradeStake;
        const activeId = crypto.randomUUID();
        const emitActiveContract = (cids: string[], entry?: number, current?: number) => {
          this.setActiveTrade({
            id: activeId,
            isVirtual: false,
            market: activeMarket,
            marketLabel: MARKET_LABELS[activeMarket] || activeMarket,
            contractType: t,
            label,
            contractIds: cids,
            stake: effectiveStake,
            legStakes: currentDualStakes,
            legSteps: currentDualSteps,
            currency,
            ticks: tk,
            entrySpot: entry,
            currentSpot: current,
            timestamp: nowIso(),
            martingaleStep: isDualSync ? Math.max(leg1Step, leg2Step) : step,
          });
        };

        const handlePurchased = (cids: string[]) => {
          this.session = {
            ...this.session,
            contractStage: this.stopRequested ? 'IS_STOPPING' : 'CONTRACT_OPEN',
          };
          this.emit('session', this.session);
          emitActiveContract(cids);
        };

        const handleEntrySpot = (
          entry: number,
          current?: number,
          liveProfit?: number,
          sellInfo?: { isValidToSell: boolean; sellPrice?: number }
        ) => {
          if (this.activeTrade && this.activeTrade.id === activeId) {
            this.setActiveTrade({
              ...this.activeTrade,
              entrySpot: entry,
              currentSpot: current,
              profit: liveProfit,
              isValidToSell: sellInfo?.isValidToSell ?? this.activeTrade.isValidToSell,
              sellPrice: sellInfo?.sellPrice ?? this.activeTrade.sellPrice,
            });
          }
        };

        if (DUAL_TYPES.includes(t)) {
          const dualStakesInput: number | [number, number] = isDualSync
            ? [leg1Stake, leg2Stake]
            : tradeStake;
          const res = await this.executeDualContract(
            conn,
            execSettings,
            t,
            dualStakesInput,
            currency,
            tk,
            authMode,
            ensureAccountConn,
            handlePurchased,
            handleEntrySpot
          );
          profit = res.profit;
          legs = res.legs;
          contractIds = res.contractIds;
          entrySpot = res.entrySpot;
          exitSpot = res.exitSpot;
        } else {
          const res = await this.executeSingleContract(
            conn,
            execSettings,
            t,
            param,
            tradeStake,
            currency,
            tk,
            authMode,
            ensureAccountConn,
            handlePurchased,
            handleEntrySpot
          );
          profit = res.profit;
          contractIds = res.contractIds;
          entrySpot = res.entrySpot;
          exitSpot = res.exitSpot;
        }

        total = Number((total + profit).toFixed(2));
        const won = profit > 0;
        seq += 1;
        const payout = isDualSync && legs
          ? Number(
              (
                ((legs[0] ?? 0) > 0 ? leg1Stake + (legs[0] ?? 0) : 0) +
                ((legs[1] ?? 0) > 0 ? leg2Stake + (legs[1] ?? 0) : 0)
              ).toFixed(2)
            )
          : profit > 0
          ? Number((effectiveStake + profit).toFixed(2))
          : 0;

        let balanceAfter = this.account?.balance;
        if (!this.isFastExecution()) {
          try {
            const refreshed = await this.refreshBalance();
            balanceAfter = refreshed.balance;
          } catch {
            // rely on subscribed balance
          }
        }

        const record: TradeRecord = {
          id: activeId,
          seq,
          timestamp: nowIso(),
          isVirtual: false,
          market: activeMarket,
          marketLabel: MARKET_LABELS[activeMarket] || activeMarket,
          contractType: t,
          label,
          contractIds,
          stake: effectiveStake,
          payout,
          currency,
          ticks: tk,
          entrySpot,
          exitSpot,
          profit,
          won,
          legs,
          legStakes: currentDualStakes,
          legSteps: currentDualSteps,
          martingaleStep: isDualSync ? Math.max(leg1Step, leg2Step) : step,
          sessionTotalAfter: total,
          balanceAfter,
        };

        this.trades = [record, ...this.trades].slice(0, 500);
        this.session = {
          ...this.session,
          contractStage: this.stopRequested ? 'IS_STOPPING' : 'CONTRACT_CLOSED',
          realTrades: this.session.realTrades + 1,
          realWins: this.session.realWins + (won ? 1 : 0),
          realLosses: this.session.realLosses + (won ? 0 : 1),
          totalStake: Number((this.session.totalStake + effectiveStake).toFixed(2)),
          totalPayout: Number((this.session.totalPayout + payout).toFixed(2)),
          totalProfit: total,
        };

        this.emit('trade', record);
        this.setActiveTrade(null);
        this.emit('session', this.session);
        if (isDualSync && legs && dualSyncCfg) {
          const [l1, l2] = legs;
          this.addLog(
            won ? 'win' : 'loss',
            `#${this.session.realTrades} REAL ${label} (${dualSyncCfg.legLabels[0]} ${l1 >= 0 ? '+' : ''}${l1.toFixed(2)}, ${dualSyncCfg.legLabels[1]} ${l2 >= 0 ? '+' : ''}${l2.toFixed(2)}) · Net ${profit >= 0 ? '+' : ''}${profit.toFixed(2)} ${currency} · Session P/L ${total >= 0 ? '+' : ''}${total.toFixed(2)} ${currency}`
          );
        } else {
          this.addLog(
            won ? 'win' : 'loss',
            `#${this.session.realTrades} REAL ${label} (stake ${stake}) · ${won ? 'WIN' : 'LOSS'} ${profit >= 0 ? '+' : ''}${profit.toFixed(2)} ${currency} · Session P/L ${total >= 0 ? '+' : ''}${total.toFixed(2)} ${currency}`
          );
        }

        // Check TP / SL
        if (total >= s.tp) {
          stoppedReason = `Take profit reached (${total >= 0 ? '+' : ''}${total.toFixed(2)} ${currency})`;
          this.addLog('win', stoppedReason);
          break;
        }
        if (total <= -s.sl) {
          stoppedReason = `Stop loss reached (${total.toFixed(2)} ${currency})`;
          this.addLog('error', stoppedReason);
          break;
        }

        if (isDualSync && legs && dualSyncCfg) {
          // Asymmetric per-leg Martingale: increase ONLY on the losing side(s); reset winning side(s) to base
          const leg1Profit = legs[0] ?? 0;
          const leg2Profit = legs[1] ?? 0;

          if (isFixedMart) {
            const next1 = computeNextFixedMartStep(
              leg1Step,
              fixedStakes,
              leg1Profit >= 0,
              fixedMinStake
            );
            leg1Step = next1.step;
            leg1Stake = next1.stake;
            if (next1.capped) {
              this.addLog(
                'warn',
                `${dualSyncCfg.legLabels[0]} leg reached end of Fixed Martingale list; reset to Item #1.`
              );
            }

            const next2 = computeNextFixedMartStep(
              leg2Step,
              fixedStakes,
              leg2Profit >= 0,
              fixedMinStake
            );
            leg2Step = next2.step;
            leg2Stake = next2.stake;
            if (next2.capped) {
              this.addLog(
                'warn',
                `${dualSyncCfg.legLabels[1]} leg reached end of Fixed Martingale list; reset to Item #1.`
              );
            }
          } else {
            if (leg1Profit < 0) {
              leg1Step += 1;
              const next1 = Number((base * Math.pow(s.mult, leg1Step)).toFixed(2));
              if (next1 > MAX_MART_STAKE) {
                leg1Step = 0;
                leg1Stake = base;
                this.addLog('warn', `${dualSyncCfg.legLabels[0]} leg reached Martingale safety cap; reset to base.`);
              } else {
                leg1Stake = next1;
              }
            } else {
              leg1Step = 0;
              leg1Stake = base;
            }

            if (leg2Profit < 0) {
              leg2Step += 1;
              const next2 = Number((base * Math.pow(s.mult, leg2Step)).toFixed(2));
              if (next2 > MAX_MART_STAKE) {
                leg2Step = 0;
                leg2Stake = base;
                this.addLog('warn', `${dualSyncCfg.legLabels[1]} leg reached Martingale safety cap; reset to base.`);
              } else {
                leg2Stake = next2;
              }
            } else {
              leg2Step = 0;
              leg2Stake = base;
            }
          }

          step = Math.max(leg1Step, leg2Step);
          stake = Number((leg1Stake + leg2Stake).toFixed(2));
          this.session = {
            ...this.session,
            currentStake: stake,
            martingaleStep: step,
            dualSyncLegStakes: [leg1Stake, leg2Stake],
            dualSyncLegSteps: [leg1Step, leg2Step],
          };
          this.emit('session', this.session);
          this.addLog(
            'info',
            `Dual Sync next cycle: ${dualSyncCfg.legLabels[0]} ${leg1Stake.toFixed(2)} ${currency} (M${leg1Step}) / ${dualSyncCfg.legLabels[1]} ${leg2Stake.toFixed(2)} ${currency} (M${leg2Step})`
          );

          const nextTk = effectiveTicks();
          if (nextTk !== curTicks && s.ticks > 0) {
            curTicks = nextTk;
            this.addLog(
              'info',
              nextTk === s.ticks
                ? `Dual Sync step ${step}: duration restored to ${nextTk} ticks.`
                : `Dual Sync step ${step}: duration switched to ${nextTk} ticks.`
            );
          }

          if (switchMode === 'on_trade') {
            advanceMarket('every trade');
          } else if (switchMode === 'on_loss' && !won) {
            advanceMarket('after loss');
          }
        } else {
          // Recovery Contract Type switch on REAL loss / clear on REAL win
          if (won) {
            if (inRecovery) {
              inRecovery = false;
              this.addLog('info', 'Real win confirmed — Recovery Contract cleared; returning to primary strategy.');
            }
          } else if (s.recoveryEnabled && !inRecovery) {
            inRecovery = true;
            this.addLog(
              'warn',
              `Real loss — switching to Recovery Contract (${s.recoveryType ?? 'Over'}) until a real win.`
            );
          }

          // Hybrid type rotation only on REAL loss
          if (!won && s.types.length > 1) {
            idx = (idx + 1) % s.types.length;
            this.addLog('info', `Real loss — switching hybrid type to ${s.types[idx]}.`);
          }

          // Market Switch Strategy
          if (switchMode === 'on_trade') {
            advanceMarket('every trade');
          } else if (switchMode === 'on_loss' && !won) {
            advanceMarket('after loss');
          }

          // Martingale calculation
          if (isFixedMart) {
            const nextFixed = computeNextFixedMartStep(step, fixedStakes, won, fixedMinStake);
            step = nextFixed.step;
            stake = nextFixed.stake;
            if (nextFixed.capped) {
              this.addLog('warn', 'Fixed Martingale sequence completed; stake reset to Item #1.');
            }
            const nextTk = effectiveTicks();
            if (nextTk !== curTicks && s.ticks > 0) {
              curTicks = nextTk;
              this.addLog(
                'info',
                nextTk === s.ticks
                  ? `Fixed Martingale step ${step}: duration restored to ${nextTk} ticks.`
                  : `Fixed Martingale step ${step}: duration switched to ${nextTk} ticks.`
              );
            }
          } else if (s.mart) {
            if (won) {
              step = 0;
              stake = base;
            } else {
              step += 1;
              const nextStake = Number((base * Math.pow(s.mult, step)).toFixed(2));
              if (nextStake > MAX_MART_STAKE) {
                step = 0;
                stake = base;
                this.addLog('warn', 'Martingale safety cap reached; stake reset to base.');
              } else {
                stake = nextStake;
              }
            }
            const nextTk = effectiveTicks();
            if (nextTk !== curTicks && s.ticks > 0) {
              curTicks = nextTk;
              this.addLog(
                'info',
                nextTk === s.ticks
                  ? `Martingale step ${step}: duration restored to ${nextTk} ticks.`
                  : `Martingale step ${step}: duration switched to ${nextTk} ticks.`
              );
            }
          }
        }

        // Virtual mode return logic
        if (s.virtual) {
          if (won) {
            vloss = 0;
            inRealPhase = false;
            this.addLog('info', 'Real win — returning to virtual mode.');
          } else if (s.cont) {
            inRealPhase = true;
            this.addLog('info', 'Real loss — continuing real trades until a win.');
          } else {
            vloss = 0;
            inRealPhase = false;
            this.addLog('info', 'Returning to virtual mode.');
          }
        }

        consecutiveTransientErrors = 0;

        if (!this.isFastExecution() && !this.stopRequested) {
          await sleep(1200);
        }
        } catch (iterErr: any) {
          if (this.stopRequested) break;
          const errMsg = iterErr?.message || 'Transient trading error';
          if (this.isFatalTradingError(errMsg) || consecutiveTransientErrors >= 20) {
            throw iterErr;
          }
          consecutiveTransientErrors += 1;
          this.setActiveTrade(null);
          const backoffMs = Math.min(2000 * consecutiveTransientErrors, 15_000);
          this.addLog(
            'warn',
            `Transient issue (${errMsg}). Reconnecting & retrying in ${(backoffMs / 1000).toFixed(0)}s (attempt ${consecutiveTransientErrors}/20)...`
          );
          await sleep(backoffMs);
          if (!this.stopRequested) {
            if (s.virtual && !inRealPhase && this.hasVirtualToken()) {
              virtualConn = await this.ensureVirtualConn().catch(() => null);
            } else {
              await ensureAccountConn().catch(() => {});
            }
          }
        }
      }

      if (this.isFastExecution()) {
        await this.refreshBalance().catch(() => {});
      }

      this.session = {
        ...this.session,
        status: 'idle',
        contractStage: 'NOT_RUNNING',
        stoppedReason,
        currentStake: stake,
        martingaleStep: step,
        virtualLossesStreak: vloss,
        inRealPhase: !s.virtual || inRealPhase,
        inRecovery: false,
        recoveryType: null,
        activeAnalysisStrategy: null,
        activeMarket: null,
        dualSyncPair: null,
        dualSyncLegStakes: null,
        dualSyncLegSteps: null,
      };
      this.emit('session', this.session);
      this.addLog(
        'info',
        `Session finished (${stoppedReason}). Real trades: ${this.session.realTrades}, Wins: ${this.session.realWins}, Total P/L: ${total >= 0 ? '+' : ''}${total.toFixed(2)} ${this.account?.currency ?? ''}`
      );
    } catch (err: any) {
      const msg = err?.message || 'Unexpected trading session error';
      this.session = {
        ...this.session,
        status: 'error',
        contractStage: 'NOT_RUNNING',
        errorMessage: msg,
        stoppedReason: msg,
        inRecovery: false,
        recoveryType: null,
        activeAnalysisStrategy: null,
        activeMarket: null,
      };
      this.emit('session', this.session);
      this.addLog('error', `Session halted: ${msg}`);
    } finally {
      this.setActiveTrade(null);
      this.stopRequested = false;
      this.activeLoopPromise = null;
    }
  }

  // ---------- AutoBot Single-Signal Trade Execution (Real or Virtual Token) ----------
  async executeAutoBotTrade(params: {
    symbol: string;
    contractType:
      | 'digitdiff'
      | 'digitmatch'
      | 'digitover'
      | 'digitunder'
      | 'digiteven'
      | 'digitodd'
      | 'accumulator'
      | 'dual_ou';
    prediction: number;
    prediction2?: number;
    stake: number;
    duration?: number;
    growthRate?: number;
    takeProfit?: number;
    isVirtual: boolean;
    strategyName?: string;
    everyTick?: boolean;
    forceDirectBuy?: boolean;
    martingaleStep?: number;
  }): Promise<{
    won: boolean;
    profit: number;
    stake: number;
    payout: number;
    contractIds: string[];
    isVirtual: boolean;
    entrySpot?: number;
    exitSpot?: number;
    balanceAfter?: number;
    currency: string;
    legs?: number[];
  }> {
    const symbol = String(params.symbol || '').trim();
    if (!symbol) {
      throw new Error('Market symbol is required.');
    }

    const isVirtual = Boolean(params.isVirtual);
    if (isVirtual && !this.hasVirtualToken()) {
      throw new Error('Virtual API / PAT token must be saved in Deriv API Connection before executing Virtual trades.');
    }
    if (!isVirtual && (!this.account || !this.credentials)) {
      const ok = await this.ensureAccountConnected();
      if (!ok || !this.account || !this.credentials) {
        throw new Error('Connect your Deriv Real/Demo API token first.');
      }
    }

    const ctype = params.contractType;
    const rawStake = Number(params.stake);
    // Hardcoded stakes for Virtual Mode API account: $1.00 USD for Accumulators, $0.35 USD for all others
    const stake = isVirtual
      ? ctype === 'accumulator'
        ? 1.0
        : 0.35
      : rawStake;
    if (!Number.isFinite(stake) || stake <= 0) {
      throw new Error('Trade stake must be greater than 0.');
    }

    const ensureTargetConn = async (): Promise<DerivWsConnection> => {
      if (isVirtual) {
        return this.ensureVirtualConn();
      }
      return this.ensureAccountConn();
    };

    this.lastContractActivityAt = Date.now();
    const runWithPreBuyRetry = async <T>(fn: (activeConn: DerivWsConnection) => Promise<T>): Promise<T> => {
      let lastErr: any;
      for (let attempt = 0; attempt < 2; attempt++) {
        const activeConn = await ensureTargetConn();
        try {
          return await fn(activeConn);
        } catch (err: any) {
          lastErr = err;
          const m = String(err?.message || '').toLowerCase();
          const alreadyPurchased = cids.length > 0;
          const retryable =
            !alreadyPurchased &&
            attempt === 0 &&
            (m.includes('closed') ||
              m.includes('not connected') ||
              m.includes('timed out') ||
              m.includes('ratelimit') ||
              m.includes('too many'));
          if (!retryable) throw err;
          if (m.includes('timed out') && activeConn.isOpen()) {
            activeConn.forceDisconnect();
          }
          await sleep(800);
        }
      }
      throw lastErr;
    };

    await ensureTargetConn();
    // Pre-warm primary real/demo socket during virtual trades so virtual->real transition has zero handshake lag
    if (isVirtual && this.credentials && !this.accountConn?.isOpen()) {
      void this.ensureAccountConn().catch(() => {});
    }

    const authMode: AuthMode = isVirtual
      ? this.virtualCredentials!.authMode
      : this.credentials!.authMode;
    const currency = isVirtual
      ? this.virtualAccount?.currency || 'USD'
      : this.account!.currency || 'USD';
    const symbolKey = authMode === 'pat' ? 'underlying_symbol' : 'symbol';
    const duration = Math.max(1, Math.min(10, Math.round(params.duration ?? 1)));

    const tradeTypeEnum: TradeType =
      ctype === 'digitdiff'
        ? 'Differs'
        : ctype === 'digitmatch'
        ? 'Match'
        : ctype === 'digitover'
        ? 'Over'
        : ctype === 'digitunder'
        ? 'Under'
        : ctype === 'digiteven'
        ? 'Even'
        : ctype === 'digitodd'
        ? 'Odd'
        : ctype === 'accumulator'
        ? 'Accumulator'
        : 'Dual O5/U4';

    const label =
      params.strategyName?.trim() ||
      (ctype === 'dual_ou'
        ? `AutoBot Dual O${params.prediction}/U${params.prediction2 ?? 4}`
        : ctype === 'accumulator'
        ? `AutoBot ACCU ${Math.round((params.growthRate ?? 0.02) * 100)}%`
        : ctype === 'digiteven' || ctype === 'digitodd'
        ? `AutoBot ${tradeTypeEnum}`
        : `AutoBot ${tradeTypeEnum} ${params.prediction}`);

    const activeId = crypto.randomUUID();
    const isEveryTick = Boolean(params.everyTick);
    const tryDirectBuy = Boolean(params.forceDirectBuy || params.everyTick);
    const effectiveStake = ctype === 'dual_ou' ? Number((stake * 2).toFixed(2)) : Number(stake.toFixed(2));
    const emitActive = (cidsList: string[], entry?: number, current?: number) => {
      const nextTrade: ActiveTrade = {
        id: activeId,
        isVirtual,
        market: symbol,
        marketLabel: MARKET_LABELS[symbol] || symbol,
        contractType: tradeTypeEnum,
        label,
        contractIds: cidsList,
        stake: effectiveStake,
        currency,
        ticks: ctype === 'accumulator' ? 0 : duration,
        entrySpot: entry,
        currentSpot: current,
        timestamp: nowIso(),
        everyTick: isEveryTick,
      };
      if (isEveryTick) {
        this.upsertActiveTrade(nextTrade);
      } else {
        this.setActiveTrade(nextTrade);
      }
      this.session = {
        ...this.session,
        contractStage: 'PURCHASE_SENT',
        activeType: tradeTypeEnum,
        inRealPhase: !isVirtual,
        everyTick: isEveryTick || this.session.everyTick,
      };
      this.emit('session', this.session);
    };

    const onEntrySpot = (entry: number, current?: number, liveProfit?: number) => {
      const cur = isEveryTick ? this.activeTradesMap.get(activeId) : this.activeTrade;
      if (cur && cur.id === activeId) {
        const updated: ActiveTrade = {
          ...cur,
          entrySpot: entry,
          currentSpot: current,
          profit: liveProfit,
        };
        if (isEveryTick) {
          this.upsertActiveTrade(updated);
        } else {
          this.setActiveTrade(updated);
        }
      }
    };

    let cids: string[] = [];
    try {
      let profit = 0;
      let entrySpot: number | undefined;
      let exitSpot: number | undefined;
      let legs: number[] | undefined;

      if (ctype === 'dual_ou') {
        const overBarrier = String(Math.max(0, Math.min(8, Math.round(params.prediction))));
        const underBarrier = String(Math.max(1, Math.min(9, Math.round(params.prediction2 ?? 4))));
        const legDefs = [
          { ctype: 'DIGITOVER', barrier: overBarrier },
          { ctype: 'DIGITUNDER', barrier: underBarrier },
        ];
        const settledDual = await runWithPreBuyRetry(async (activeConn) => {
          const bufferedPocs: any[] = [];
          const preUnsub = activeConn.onMessage((msg) => {
            if (msg?.proposal_open_contract) {
              bufferedPocs.push(msg.proposal_open_contract);
            }
          });
          try {
            let buys: any[] | null = null;
            const anyUnsupported = legDefs.some((leg) =>
              this.unsupportedDirectBuy.has(`${authMode}:${leg.ctype}`)
            );
            if ((this.isFastExecution() || tryDirectBuy) && !anyUnsupported) {
              const directBuys = await Promise.all(
                legDefs.map((leg) =>
                  activeConn
                    .request({
                      buy: 1,
                      price: stake,
                      parameters: {
                        amount: stake,
                        basis: 'stake',
                        contract_type: leg.ctype,
                        currency,
                        duration,
                        duration_unit: 't',
                        [symbolKey]: symbol,
                        barrier: leg.barrier,
                      },
                    })
                    .catch(() => null)
                )
              );
              const allOk = directBuys.every((b) => b && !b.error && b.buy?.contract_id);
              if (allOk) {
                buys = directBuys;
              } else {
                const anyPartial = directBuys.some((b) => b && !b.error && b.buy?.contract_id);
                if (anyPartial) {
                  buys = directBuys;
                } else {
                  const errItem = directBuys.find((b) => b?.error);
                  const code = String(errItem?.error?.code || '');
                  if (
                    code === 'InsufficientBalance' ||
                    code === 'MarketIsClosed' ||
                    code === 'RateLimit' ||
                    code === 'AuthorizationRequired' ||
                    code === 'InvalidToken'
                  ) {
                    throw new Error(errItem.error.message);
                  }
                  if (errItem) {
                    legDefs.forEach((leg) =>
                      this.unsupportedDirectBuy.add(`${authMode}:${leg.ctype}`)
                    );
                  }
                }
              }
            }

            if (!buys) {
              const props = await Promise.all(
                legDefs.map((leg) =>
                  activeConn.request({
                    proposal: 1,
                    amount: stake,
                    basis: 'stake',
                    contract_type: leg.ctype,
                    currency,
                    duration,
                    duration_unit: 't',
                    [symbolKey]: symbol,
                    barrier: leg.barrier,
                  })
                )
              );
              for (let i = 0; i < props.length; i++) {
                if (props[i].error) {
                  throw new Error(`${legDefs[i].ctype} ${legDefs[i].barrier}: ${props[i].error.message}`);
                }
              }
              buys = await Promise.all(
                props.map((p) => activeConn.request({ buy: p.proposal.id, price: stake }))
              );
            }

            const errs: string[] = [];
            for (const b of buys) {
              if (!b || b.error || !b.buy?.contract_id) {
                errs.push(b?.error?.message || 'Purchase failed.');
              } else {
                cids.push(String(b.buy.contract_id));
              }
            }
            if (cids.length === 0) {
              throw new Error(errs[0] || 'Failed to purchase dual Over/Under legs.');
            }
            emitActive(cids);
            preUnsub();
            const settled = await this.waitSettled(activeConn, cids, ensureTargetConn, onEntrySpot, {
              bufferedPocs,
              everyTick: isEveryTick,
            });
            if (errs.length > 0) {
              throw new Error(`One Dual O/U leg failed: ${errs[0]}`);
            }
            return settled;
          } finally {
            preUnsub();
          }
        });
        legs = cids.map((c) => settledDual.profits[c] ?? 0);
        profit = Number(legs.reduce((a, b) => a + b, 0).toFixed(2));
        entrySpot = settledDual.entrySpot;
        exitSpot = settledDual.exitSpot;
      } else {
        const proposalReq: Record<string, unknown> =
          ctype === 'accumulator'
            ? {
                proposal: 1,
                amount: stake,
                basis: 'stake',
                contract_type: 'ACCU',
                currency,
                growth_rate: Math.max(0.01, Math.min(0.05, Number(params.growthRate ?? 0.02))),
                [symbolKey]: symbol,
                limit_order: { take_profit: Math.max(0.01, Number(params.takeProfit ?? 0.1)) },
              }
            : ctype === 'digiteven' || ctype === 'digitodd'
            ? {
                proposal: 1,
                amount: stake,
                basis: 'stake',
                contract_type: ctype.toUpperCase(),
                currency,
                duration,
                duration_unit: 't',
                [symbolKey]: symbol,
              }
            : {
                proposal: 1,
                amount: stake,
                basis: 'stake',
                contract_type: ctype.toUpperCase(),
                currency,
                duration,
                duration_unit: 't',
                [symbolKey]: symbol,
                barrier: String(Math.max(0, Math.min(9, Math.round(params.prediction)))),
              };

        const res = await runWithPreBuyRetry((activeConn) =>
          this.buyAndTrackSingleContract(
            activeConn,
            proposalReq,
            stake,
            authMode,
            ensureTargetConn,
            (purchasedIds) => {
              cids = purchasedIds;
              emitActive(purchasedIds);
            },
            onEntrySpot,
            { forceDirectBuy: tryDirectBuy, everyTick: isEveryTick }
          )
        );
        cids = res.contractIds;
        profit = Number(res.profit.toFixed(2));
        entrySpot = res.entrySpot;
        exitSpot = res.exitSpot;
      }

      const won = profit > 0;
      const payout = profit > 0 ? Number((effectiveStake + profit).toFixed(2)) : 0;

      // Refresh balance in background so Virtual->Real transition returns with zero lag
      const balanceAfter = isVirtual ? this.virtualAccount?.balance : this.account?.balance;
      const balConn = isVirtual ? this.virtualConn : this.accountConn;
      if (balConn?.isOpen()) {
        void balConn
          .request({ balance: 1 })
          .then((balRes) => {
          if (!balRes.error && balRes.balance) {
            const liveBal = Number(balRes.balance.balance);
            if (isVirtual && this.virtualAccount) {
              this.virtualAccount = {
                ...this.virtualAccount,
                balance: liveBal,
                lastUpdated: nowIso(),
              };
              this.emit('virtual_account', this.virtualAccount);
            } else if (!isVirtual && this.account) {
              this.account = {
                ...this.account,
                balance: liveBal,
                lastUpdated: nowIso(),
              };
              this.emit('account', this.account);
            }
          }
          })
          .catch(() => {});
      }

      if (isEveryTick) {
        this.removeActiveTrade(activeId);
      } else {
        this.setActiveTrade(null);
      }

      // Update global RunPanel session counters for AutoBot / Analysis Tool / Frequency Bot trades
      if (isVirtual) {
        const nextVStreak = won ? 0 : (this.session.virtualLossesStreak || 0) + 1;
        this.session = {
          ...this.session,
          contractStage:
            isEveryTick && this.activeTradesMap.size > 0 ? 'PURCHASE_SENT' : 'CONTRACT_CLOSED',
          virtualTrades: this.session.virtualTrades + 1,
          virtualWins: this.session.virtualWins + (won ? 1 : 0),
          virtualLossesStreak: nextVStreak,
          inRealPhase: false,
          activeType: tradeTypeEnum,
          currency: this.account?.currency || this.session.currency || currency,
        };
      } else {
        const entryStep =
          typeof params.martingaleStep === 'number' && Number.isFinite(params.martingaleStep)
            ? Math.max(0, Math.floor(params.martingaleStep))
            : this.session.martingaleStep || 0;
        const nextTotalStake = Number((this.session.totalStake + effectiveStake).toFixed(2));
        const nextTotalPayout = Number((this.session.totalPayout + payout).toFixed(2));
        const nextTotalProfit = Number((this.session.totalProfit + profit).toFixed(2));
        const nextStep = won ? 0 : entryStep + 1;
        this.session = {
          ...this.session,
          contractStage:
            isEveryTick && this.activeTradesMap.size > 0 ? 'PURCHASE_SENT' : 'CONTRACT_CLOSED',
          realTrades: this.session.realTrades + 1,
          realWins: this.session.realWins + (won ? 1 : 0),
          realLosses: this.session.realLosses + (won ? 0 : 1),
          totalStake: nextTotalStake,
          totalPayout: nextTotalPayout,
          totalProfit: nextTotalProfit,
          currentStake: effectiveStake,
          martingaleStep: nextStep,
          inRealPhase: true,
          activeType: tradeTypeEnum,
          currency: this.account?.currency || this.session.currency || currency,
        };
      }

      const entryRecordStep = isVirtual
        ? 0
        : typeof params.martingaleStep === 'number' && Number.isFinite(params.martingaleStep)
        ? Math.max(0, Math.floor(params.martingaleStep))
        : this.session.martingaleStep;
      const nextSeq = (this.trades[0]?.seq ?? 0) + 1;
      const record: TradeRecord = {
        id: activeId,
        seq: nextSeq,
        timestamp: nowIso(),
        isVirtual,
        market: symbol,
        marketLabel: MARKET_LABELS[symbol] || symbol,
        contractType: tradeTypeEnum,
        label,
        contractIds: cids,
        stake: effectiveStake,
        payout,
        currency,
        ticks: ctype === 'accumulator' ? 0 : duration,
        entrySpot,
        exitSpot,
        profit,
        won,
        legs,
        martingaleStep: entryRecordStep,
        sessionTotalAfter: this.session.totalProfit,
        balanceAfter,
        everyTick: isEveryTick,
      };

      this.trades = [record, ...this.trades].slice(0, 500);
      this.emit('trade', record);
      this.emit('session', this.session);
      this.addLog(
        won ? 'win' : 'loss',
        `${isVirtual ? 'VIRTUAL' : 'REAL'}${isEveryTick ? ' [1t]' : ''} ${label} on ${MARKET_LABELS[symbol] || symbol} (stake ${effectiveStake}) · ${won ? 'WIN' : 'LOSS'} ${profit >= 0 ? '+' : ''}${profit.toFixed(2)} ${currency}`
      );

      return {
        won,
        profit,
        stake: effectiveStake,
        payout,
        contractIds: cids,
        isVirtual,
        entrySpot,
        exitSpot,
        balanceAfter,
        currency,
        legs,
      };
    } finally {
      if (isEveryTick) {
        this.removeActiveTrade(activeId);
      } else {
        this.setActiveTrade(null);
      }
    }
  }

  // ---------- Bot Builder & Market Candle Endpoints Support ----------
  async fetchMarketCandles(
    symbol: string,
    granularity = 60,
    count = 80
  ): Promise<{
    symbol: string;
    granularity: number;
    candles?: Array<{ open: number; high: number; low: number; close: number; epoch: number }>;
    ticks?: TickPoint[];
  }> {
    const sym = String(symbol || 'R_100').trim() || 'R_100';
    const gran = Math.max(0, Math.round(Number(granularity) || 0));
    const cnt = Math.max(10, Math.min(1000, Math.round(Number(count) || 80)));

    let tempConn: DerivWsConnection | null = null;
    const conn = this.tickConn?.isOpen()
      ? this.tickConn
      : this.accountConn?.isOpen()
      ? this.accountConn
      : (tempConn = new DerivWsConnection());

    try {
      if (tempConn) {
        await tempConn.connect(PUBLIC_WS_URL, 15_000, { 'Deriv-App-ID': DERIV_DATA_APP_ID });
      }
      if (gran > 0) {
        const res = await conn.request({
          ticks_history: sym,
          style: 'candles',
          granularity: gran,
          count: cnt,
          end: 'latest',
          adjust_start_time: 1,
        });
        if (res.error) throw new Error(res.error.message || 'Failed to load candles.');
        const candles = Array.isArray(res.candles)
          ? res.candles.map((c: any) => ({
              open: Number(c.open),
              high: Number(c.high),
              low: Number(c.low),
              close: Number(c.close),
              epoch: Number(c.epoch),
            }))
          : [];
        return { symbol: sym, granularity: gran, candles };
      }

      const res = await conn.request({
        ticks_history: sym,
        style: 'ticks',
        count: cnt,
        end: 'latest',
        adjust_start_time: 1,
      });
      if (res.error) throw new Error(res.error.message || 'Failed to load ticks.');
      const prices: number[] = res.history?.prices ?? [];
      const times: number[] = res.history?.times ?? [];
      const ticks: TickPoint[] = prices.map((p, i) => ({
        epoch: Number(times[i] ?? Math.floor(Date.now() / 1000)),
        quote: Number(p),
        lastDigit: extractLastDigit(Number(p), sym),
      }));
      return { symbol: sym, granularity: 0, ticks };
    } finally {
      if (tempConn) {
        await tempConn.close().catch(() => {});
      }
    }
  }

  private buildBotBuilderProposal(params: {
    symbol: string;
    contractType: string;
    tradeType?: string;
    tradeTypeCat?: string;
    stake: number;
    currency: string;
    authMode: AuthMode;
    duration?: number;
    durationUnit?: string;
    prediction?: unknown;
    barrier?: unknown;
    barrier2?: unknown;
    barrierType?: string;
    growthRate?: number;
    takeProfit?: number;
    stopLoss?: number;
    multiplier?: number;
  }): Record<string, unknown> {
    const rawCtype = String(params.contractType || 'CALL').toUpperCase();
    const tradeType = String(params.tradeType || '').toLowerCase();
    const ctype =
      rawCtype === 'RISE'
        ? 'CALL'
        : rawCtype === 'FALL'
        ? 'PUT'
        : rawCtype === 'HIGHER'
        ? params.authMode === 'pat'
          ? 'HIGHER'
          : 'CALL'
        : rawCtype === 'LOWER'
        ? params.authMode === 'pat'
          ? 'LOWER'
          : 'PUT'
        : rawCtype === 'DIGITDIFFER'
        ? 'DIGITDIFF'
        : rawCtype === 'ONLYUPS'
        ? 'RUNHIGH'
        : rawCtype === 'ONLYDOWNS'
        ? 'RUNLOW'
        : rawCtype;

    const symbolKey = params.authMode === 'pat' ? 'underlying_symbol' : 'symbol';
    const req: Record<string, unknown> = {
      proposal: 1,
      amount: Number(params.stake.toFixed(2)),
      basis: 'stake',
      contract_type: ctype,
      currency: params.currency,
      [symbolKey]: params.symbol,
    };

    if (ctype === 'ACCU') {
      req.growth_rate = Math.max(0.01, Math.min(0.05, Number(params.growthRate ?? 0.02)));
      if (params.takeProfit && params.takeProfit > 0) {
        req.limit_order = { take_profit: Number(params.takeProfit) };
      }
      return req;
    }

    if (ctype === 'MULTUP' || ctype === 'MULTDOWN') {
      req.multiplier = Math.max(10, Math.round(Number(params.multiplier ?? 100)));
      const limit: Record<string, number> = {};
      if (params.takeProfit && params.takeProfit > 0) limit.take_profit = Number(params.takeProfit);
      if (params.stopLoss && params.stopLoss > 0) limit.stop_loss = Number(params.stopLoss);
      if (Object.keys(limit).length > 0) req.limit_order = limit;
      return req;
    }

    const durationUnit = String(params.durationUnit || 't');
    let duration = Math.max(1, Math.round(Number(params.duration ?? 1)));
    const isRiseFallOnly =
      (rawCtype === 'RISE' || rawCtype === 'FALL' || ctype === 'CALL' || ctype === 'PUT' || ctype === 'CALLE' || ctype === 'PUTE') &&
      rawCtype !== 'HIGHER' &&
      rawCtype !== 'LOWER' &&
      tradeType !== 'higherlower' &&
      tradeType !== 'touchnotouch' &&
      tradeType !== 'staysinout' &&
      tradeType !== 'endsinout';

    req.duration = duration;
    req.duration_unit = durationUnit;

    if (['DIGITDIFF', 'DIGITMATCH', 'DIGITOVER', 'DIGITUNDER'].includes(ctype)) {
      const predNum = Number(params.prediction ?? params.barrier ?? 0);
      req.barrier = String(Math.max(0, Math.min(9, Math.round(Number.isFinite(predNum) ? predNum : 0))));
    } else if (
      !isRiseFallOnly &&
      params.barrier !== undefined &&
      params.barrier !== null &&
      String(params.barrier) !== ''
    ) {
      let bStr = String(params.barrier).trim();
      if (
        (params.barrierType === 'offset_plus' || !params.barrierType) &&
        !bStr.startsWith('+') &&
        !bStr.startsWith('-') &&
        Number.isFinite(Number(bStr)) &&
        (rawCtype === 'HIGHER' || rawCtype === 'LOWER' || tradeType === 'higherlower')
      ) {
        bStr = rawCtype === 'LOWER' ? `-${Math.abs(Number(bStr))}` : `+${Math.abs(Number(bStr))}`;
      } else if (
        params.barrierType === 'offset_minus' &&
        !bStr.startsWith('+') &&
        !bStr.startsWith('-') &&
        Number.isFinite(Number(bStr))
      ) {
        bStr = `-${Math.abs(Number(bStr))}`;
      }
      req.barrier = bStr;
      if (params.barrier2 !== undefined && params.barrier2 !== null && String(params.barrier2) !== '') {
        req.barrier2 = String(params.barrier2);
      }
    }

    return req;
  }

  async getBotBuilderProposalQuote(params: {
    symbol: string;
    contractType: string;
    tradeType?: string;
    tradeTypeCat?: string;
    stake: number;
    duration?: number;
    durationUnit?: string;
    prediction?: unknown;
    barrier?: unknown;
    barrierType?: string;
    growthRate?: number;
  }): Promise<{ payout: number; askPrice: number; id?: string }> {
    const conn = await this.ensureAccountConn();
    const authMode: AuthMode = this.credentials?.authMode ?? 'api_token';
    const currency = this.account?.currency || 'USD';
    const stake = Math.max(0.35, Number(params.stake) || 1);
    const req = this.buildBotBuilderProposal({
      symbol: params.symbol,
      contractType: params.contractType,
      tradeType: params.tradeType,
      tradeTypeCat: params.tradeTypeCat,
      stake,
      currency,
      authMode,
      duration: params.duration,
      durationUnit: params.durationUnit,
      prediction: params.prediction,
      barrier: params.barrier,
      barrierType: params.barrierType,
      growthRate: params.growthRate,
    });
    const res = await conn.request(req);
    if (res.error) throw new Error(res.error.message || 'Proposal query failed.');
    return {
      payout: Number(res.proposal?.payout ?? 0),
      askPrice: Number(res.proposal?.ask_price ?? stake),
      id: res.proposal?.id ? String(res.proposal.id) : undefined,
    };
  }

  async executeBotBuilderTrade(params: {
    symbol: string;
    contractType: string;
    contractType2?: string;
    tradeType?: string;
    tradeTypeCat?: string;
    stake: number;
    duration?: number;
    durationUnit?: string;
    prediction?: unknown;
    prediction2?: unknown;
    barrier?: unknown;
    barrier2?: unknown;
    barrierType?: string;
    growthRate?: number;
    takeProfit?: number;
    stopLoss?: number;
    multiplier?: number;
    isVirtual: boolean;
    strategyName?: string;
  }): Promise<{
    won: boolean;
    profit: number;
    stake: number;
    payout: number;
    contractIds: string[];
    isVirtual: boolean;
    entrySpot?: number;
    exitSpot?: number;
    currency: string;
  }> {
    const symbol = String(params.symbol || 'R_100').trim();
    const isVirtual = Boolean(params.isVirtual);
    if (isVirtual && !this.hasVirtualToken()) {
      throw new Error('Virtual API / PAT token must be saved in Deriv API Connection before executing Virtual trades.');
    }
    if (!isVirtual && (!this.account || !this.credentials)) {
      const ok = await this.ensureAccountConnected();
      if (!ok || !this.account || !this.credentials) {
        throw new Error('Connect your Deriv Real/Demo API token first.');
      }
    }

    const stake = Math.max(0.35, Number(params.stake) || 1);
    const ensureTargetConn = async (): Promise<DerivWsConnection> =>
      isVirtual ? this.ensureVirtualConn() : this.ensureAccountConn();

    this.lastContractActivityAt = Date.now();
    const activeConn = await ensureTargetConn();
    const authMode: AuthMode = isVirtual
      ? this.virtualCredentials!.authMode
      : this.credentials!.authMode;
    const currency = isVirtual
      ? this.virtualAccount?.currency || 'USD'
      : this.account!.currency || 'USD';

    const ctype1 = String(params.contractType || 'CALL').toUpperCase();
    const activeId = crypto.randomUUID();
    let cids: string[] = [];
    let profit = 0;
    let entrySpot: number | undefined;
    let exitSpot: number | undefined;
    const effectiveStake = params.contractType2 ? Number((stake * 2).toFixed(2)) : Number(stake.toFixed(2));

    if (params.contractType2) {
      const req1 = this.buildBotBuilderProposal({
        ...params,
        symbol,
        contractType: ctype1,
        stake,
        currency,
        authMode,
      });
      const req2 = this.buildBotBuilderProposal({
        ...params,
        symbol,
        contractType: params.contractType2,
        prediction: params.prediction2 ?? params.prediction,
        barrier: params.barrier2 ?? params.barrier,
        stake,
        currency,
        authMode,
      });
      const [p1, p2] = await Promise.all([activeConn.request(req1), activeConn.request(req2)]);
      if (p1.error) throw new Error(p1.error.message);
      if (p2.error) throw new Error(p2.error.message);
      const bufferedPocs: any[] = [];
      const preUnsub = activeConn.onMessage((msg) => {
        if (msg?.proposal_open_contract) bufferedPocs.push(msg.proposal_open_contract);
      });
      try {
        const [b1, b2] = await Promise.all([
          activeConn.request({ buy: p1.proposal.id, price: stake }),
          activeConn.request({ buy: p2.proposal.id, price: stake }),
        ]);
        if (b1.error) throw new Error(b1.error.message);
        if (b2.error) throw new Error(b2.error.message);
        cids = [String(b1.buy.contract_id), String(b2.buy.contract_id)];
        preUnsub();
        const settled = await this.waitSettled(activeConn, cids, ensureTargetConn, undefined, { bufferedPocs });
        profit = Number(cids.reduce((acc, id) => acc + (settled.profits[id] ?? 0), 0).toFixed(2));
        entrySpot = settled.entrySpot;
        exitSpot = settled.exitSpot;
      } finally {
        preUnsub();
      }
    } else {
      let req = this.buildBotBuilderProposal({
        ...params,
        symbol,
        contractType: ctype1,
        stake,
        currency,
        authMode,
      });
      let res;
      try {
        res = await this.buyAndTrackSingleContract(
          activeConn,
          req,
          stake,
          authMode,
          ensureTargetConn,
          (purchasedIds) => {
            cids = purchasedIds;
          }
        );
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        if (
          (req.duration_unit === 't' && Number(req.duration) < 5) &&
          (msg.includes('duration') || msg.includes('ticks') || msg.includes('5'))
        ) {
          req = { ...req, duration: 5 };
          res = await this.buyAndTrackSingleContract(
            activeConn,
            req,
            stake,
            authMode,
            ensureTargetConn,
            (purchasedIds) => {
              cids = purchasedIds;
            }
          );
        } else {
          throw err;
        }
      }
      cids = res.contractIds;
      profit = Number(res.profit.toFixed(2));
      entrySpot = res.entrySpot;
      exitSpot = res.exitSpot;
    }

    const won = profit > 0;
    const payout = profit > 0 ? Number((effectiveStake + profit).toFixed(2)) : 0;
    const nextSeq = (this.trades[0]?.seq ?? 0) + 1;
    const bbTradeType: TradeType =
      ctype1 === 'DIGITDIFF'
        ? 'Differs'
        : ctype1 === 'DIGITMATCH'
        ? 'Match'
        : ctype1 === 'DIGITOVER'
        ? 'Over'
        : ctype1 === 'DIGITUNDER'
        ? 'Under'
        : ctype1 === 'DIGITEVEN'
        ? 'Even'
        : ctype1 === 'DIGITODD'
        ? 'Odd'
        : ctype1 === 'PUT' || ctype1 === 'PUTE' || ctype1 === 'FALL'
        ? 'Fall'
        : ctype1 === 'ACCU'
        ? 'Accumulator'
        : ctype1 === 'HIGHER'
        ? 'Higher'
        : ctype1 === 'LOWER'
        ? 'Lower'
        : ctype1 === 'RUNHIGH'
        ? 'Only Ups'
        : ctype1 === 'RUNLOW'
        ? 'Only Downs'
        : 'Rise';
    const record: TradeRecord = {
      id: activeId,
      seq: nextSeq,
      timestamp: nowIso(),
      isVirtual,
      market: symbol,
      marketLabel: MARKET_LABELS[symbol] || symbol,
      contractType: bbTradeType,
      label: params.strategyName?.trim() || `BotBuilder ${ctype1}`,
      contractIds: cids,
      stake: effectiveStake,
      payout,
      currency,
      ticks: Number(params.duration ?? 1),
      entrySpot,
      exitSpot,
      profit,
      won,
      martingaleStep: 0,
      sessionTotalAfter: this.session.totalProfit,
      balanceAfter: isVirtual ? this.virtualAccount?.balance : this.account?.balance,
    };
    this.trades = [record, ...this.trades].slice(0, 500);
    this.emit('trade', record);

    return {
      won,
      profit,
      stake: effectiveStake,
      payout,
      contractIds: cids,
      isVirtual,
      entrySpot,
      exitSpot,
      currency,
    };
  }

  async buyBotBuilderContract(params: {
    symbol: string;
    contractType: string;
    tradeType?: string;
    tradeTypeCat?: string;
    stake: number;
    duration?: number;
    durationUnit?: string;
    prediction?: unknown;
    barrier?: unknown;
    barrier2?: unknown;
    barrierType?: string;
    growthRate?: number;
    takeProfit?: number;
    stopLoss?: number;
    multiplier?: number;
    isVirtual: boolean;
  }): Promise<{
    contractId: string;
    buyPrice: number;
    askPrice?: number;
    isValidToSell: boolean;
    isSold: boolean;
    profit: number;
    entrySpot?: number;
    exitSpot?: number;
    sellPrice?: number;
  }> {
    const isVirtual = Boolean(params.isVirtual);
    const conn = isVirtual ? await this.ensureVirtualConn() : await this.ensureAccountConn();
    const authMode: AuthMode = isVirtual
      ? this.virtualCredentials!.authMode
      : this.credentials!.authMode;
    const currency = isVirtual
      ? this.virtualAccount?.currency || 'USD'
      : this.account!.currency || 'USD';
    const stake = Math.max(0.35, Number(params.stake) || 1);

    let req = this.buildBotBuilderProposal({
      ...params,
      stake,
      currency,
      authMode,
    });
    let propRes = await conn.request(req);
    if (propRes.error) {
      const msg = String(propRes.error.message || '').toLowerCase();
      if (
        req.duration_unit === 't' &&
        Number(req.duration) < 5 &&
        (msg.includes('duration') || msg.includes('ticks') || msg.includes('5'))
      ) {
        req = { ...req, duration: 5 };
        propRes = await conn.request(req);
      }
    }
    if (propRes.error) throw new Error(propRes.error.message || 'Proposal failed.');

    const buyRes = await conn.request({ buy: propRes.proposal.id, price: stake });
    if (buyRes.error) throw new Error(buyRes.error.message || 'Buy failed.');

    const contractId = String(buyRes.buy.contract_id);
    const buyPrice = Number(buyRes.buy.buy_price ?? stake);
    const entry: {
      contractId: string;
      buyPrice: number;
      askPrice?: number;
      sellPrice?: number;
      profit: number;
      isValidToSell: boolean;
      isSold: boolean;
      entrySpot?: number;
      exitSpot?: number;
      currentSpot?: number;
      isVirtual: boolean;
      subId?: string;
      updatedAt?: number;
    } = {
      contractId,
      buyPrice,
      askPrice: Number(propRes.proposal?.ask_price ?? buyPrice),
      profit: 0,
      isValidToSell: false,
      isSold: false,
      isVirtual,
      updatedAt: Date.now(),
    };
    this.botBuilderContracts.set(contractId, entry);
    this.lastContractActivityAt = Date.now();

    const applyPoc = (poc: any) => {
      if (!poc || String(poc.contract_id) !== contractId) return;
      this.lastContractActivityAt = Date.now();
      const cur = this.botBuilderContracts.get(contractId) || entry;
      const updated = {
        ...cur,
        profit: Number(poc.profit ?? cur.profit),
        isValidToSell: Boolean(poc.is_valid_to_sell),
        isSold: Boolean(poc.is_sold),
        sellPrice: poc.sell_price !== undefined ? Number(poc.sell_price) : cur.sellPrice,
        entrySpot: extractPocEntrySpot(poc) ?? cur.entrySpot,
        exitSpot: extractPocExitSpot(poc, cur.currentSpot) ?? cur.exitSpot,
        currentSpot: parseSpotNumber(poc.current_spot) ?? cur.currentSpot,
        updatedAt: Date.now(),
      };
      this.botBuilderContracts.set(contractId, updated);
      return updated;
    };

    const unsub = conn.onMessage((msg) => {
      const updated = applyPoc(msg?.proposal_open_contract);
      if (updated?.isSold) {
        unsub();
        if (updated.subId) {
          conn.sendFireAndForget({ forget: updated.subId });
        }
      }
    });

    const subRes = await conn
      .request({
        proposal_open_contract: 1,
        contract_id: Number(contractId) || contractId,
        subscribe: 1,
      })
      .catch(() => null);
    if (subRes?.proposal_open_contract) {
      applyPoc(subRes.proposal_open_contract);
    }
    if (subRes?.subscription?.id) {
      const cur = this.botBuilderContracts.get(contractId);
      if (cur) {
        cur.subId = String(subRes.subscription.id);
        if (cur.isSold) {
          unsub();
          conn.sendFireAndForget({ forget: cur.subId });
        }
      }
    }

    const latest = this.botBuilderContracts.get(contractId) || entry;
    return {
      contractId,
      buyPrice,
      askPrice: latest.askPrice,
      isValidToSell: latest.isValidToSell,
      isSold: latest.isSold,
      profit: latest.profit,
      entrySpot: latest.entrySpot,
      exitSpot: latest.exitSpot,
      sellPrice: latest.sellPrice,
    };
  }

  async getBotBuilderContractStatus(id: string) {
    const cid = String(id);
    const tracked = this.botBuilderContracts.get(cid);
    if (!tracked) return null;
    if (!tracked.isSold && Date.now() - (tracked.updatedAt ?? 0) > 1800) {
      try {
        const conn = tracked.isVirtual ? await this.ensureVirtualConn() : await this.ensureAccountConn();
        const res = await conn.request({
          proposal_open_contract: 1,
          contract_id: Number(cid) || cid,
        });
        const poc = res?.proposal_open_contract;
        if (poc && String(poc.contract_id) === cid) {
          const updated = {
            ...tracked,
            profit: Number(poc.profit ?? tracked.profit),
            isValidToSell: Boolean(poc.is_valid_to_sell),
            isSold: Boolean(poc.is_sold),
            sellPrice: poc.sell_price !== undefined ? Number(poc.sell_price) : tracked.sellPrice,
            entrySpot: extractPocEntrySpot(poc) ?? tracked.entrySpot,
            exitSpot: extractPocExitSpot(poc, tracked.currentSpot) ?? tracked.exitSpot,
            currentSpot: parseSpotNumber(poc.current_spot) ?? tracked.currentSpot,
            updatedAt: Date.now(),
          };
          this.botBuilderContracts.set(cid, updated);
          return updated;
        }
      } catch {
        // return last known state
      }
    }
    return tracked;
  }

  async sellBotBuilderContract(contractId: string): Promise<{
    contractId: string;
    soldPrice: number;
    profit: number;
  }> {
    const cid = String(contractId || '').trim();
    if (!cid) throw new Error('Contract ID is required.');
    const tracked = this.botBuilderContracts.get(cid);
    const conn = tracked?.isVirtual
      ? await this.ensureVirtualConn()
      : await this.ensureAccountConn();
    const res = await conn.request({ sell: Number(cid) || cid, price: 0 });
    if (res.error) throw new Error(res.error.message || 'Failed to sell contract.');
    const soldPrice = Number(res.sell?.sold_for ?? 0);
    const buyPrice = tracked?.buyPrice ?? 0;
    const profit = Number((soldPrice - buyPrice).toFixed(2));
    if (tracked) {
      tracked.isSold = true;
      tracked.sellPrice = soldPrice;
      tracked.profit = profit;
    }
    return { contractId: cid, soldPrice, profit };
  }

  async topupVirtualAccount(
    target: 'auto' | 'primary' | 'virtual' = 'auto'
  ): Promise<{ balance: number; currency: string; loginId: string; target: 'primary' | 'virtual' }> {
    let resolvedTarget: 'primary' | 'virtual';
    if (target === 'primary') {
      resolvedTarget = 'primary';
    } else if (target === 'virtual') {
      resolvedTarget = 'virtual';
    } else {
      resolvedTarget =
        this.account?.isVirtual && this.credentials
          ? 'primary'
          : this.virtualAccount?.isVirtual && this.virtualCredentials
          ? 'virtual'
          : 'primary';
    }

    const isVirtualTarget = resolvedTarget === 'virtual';
    const targetAccount = isVirtualTarget ? this.virtualAccount : this.account;
    const targetCreds = isVirtualTarget ? this.virtualCredentials : this.credentials;

    if (!targetAccount || !targetCreds?.token) {
      throw new Error(
        isVirtualTarget
          ? 'No Virtual Demo account is connected.'
          : 'No Deriv account is connected.'
      );
    }
    if (!targetAccount.isVirtual) {
      throw new Error('Only Deriv Demo accounts can have their balance reset.');
    }

    const conn = isVirtualTarget
      ? await this.ensureVirtualConn()
      : await this.ensureAccountConn();

    let balance: number | null = null;
    let currency = targetAccount.currency || 'USD';

    if (targetCreds.authMode === 'pat') {
      const accountId = targetCreds.accountId?.trim() || targetAccount.loginId;
      if (!accountId) {
        throw new Error('Deriv Demo Account ID is required to reset balance.');
      }
      const res = await fetch(
        `${PAT_API_URL}/accounts/${encodeURIComponent(accountId)}/reset-demo-balance`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${targetCreds.token}`,
            'Deriv-App-ID': targetCreds.appId || DEFAULT_PAT_APP_ID,
          },
          signal: AbortSignal.timeout(15_000),
        }
      );
      if (!res.ok) {
        let errMsg = `Deriv reset demo failed (${res.status}).`;
        const txt = await res.text().catch(() => '');
        if (txt) {
          try {
            const parsed: any = JSON.parse(txt);
            errMsg =
              parsed?.errors?.[0]?.message ||
              parsed?.error?.message ||
              parsed?.message ||
              errMsg;
          } catch {
            errMsg = txt;
          }
        }
        throw new Error(errMsg);
      }

      const balRes = await conn.request({ balance: 1 }).catch(() => null);
      if (balRes && !balRes.error && balRes.balance) {
        const parsedBal = Number(balRes.balance.balance);
        if (Number.isFinite(parsedBal)) balance = parsedBal;
        if (balRes.balance.currency) currency = String(balRes.balance.currency);
      }
      if (balance === null) balance = 10000;
    } else {
      const res = await conn.request({ topup_virtual: 1 });
      if (res.error) {
        throw new Error(res.error.message || 'Demo account reset failed.');
      }
      const rawBal = Number(res.topup_virtual?.balance);
      if (Number.isFinite(rawBal)) {
        balance = rawBal;
      } else {
        const balRes = await conn.request({ balance: 1 }).catch(() => null);
        const fetchedBal = Number(balRes?.balance?.balance);
        balance = Number.isFinite(fetchedBal) ? fetchedBal : 10000;
      }
      if (res.topup_virtual?.currency) {
        currency = String(res.topup_virtual.currency);
      }
    }

    if (isVirtualTarget && this.virtualAccount) {
      this.virtualAccount = {
        ...this.virtualAccount,
        balance,
        currency,
        lastUpdated: nowIso(),
      };
      this.emit('virtual_account', this.virtualAccount);
      this.tpt.syncAccountBalance('virtual', balance, currency);
      this.addLog(
        'info',
        `Virtual Demo account (${this.virtualAccount.loginId}) reset to ${balance.toFixed(2)} ${currency}.`
      );
    } else if (!isVirtualTarget && this.account) {
      this.account = {
        ...this.account,
        balance,
        currency,
        lastUpdated: nowIso(),
      };
      this.emit('account', this.account);
      this.tpt.syncAccountBalance('primary', balance, currency);
      this.aicl.syncHostAccountBalance(balance, currency);
      this.addLog(
        'info',
        `Demo account (${this.account.loginId}) reset to ${balance.toFixed(2)} ${currency}.`
      );
    }

    return {
      balance,
      currency,
      loginId: targetAccount.loginId,
      target: resolvedTarget,
    };
  }
}
