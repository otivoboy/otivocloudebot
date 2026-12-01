import WebSocket from 'ws';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AuthMode } from '../src/types.ts';
import {
  DEFAULT_TPT_CONFIG,
  evaluateTpTContractOutcome,
  evaluateTpTStopConditions,
  extractTpTLastDigit,
  extractTpTPocEntrySpot,
  extractTpTPocExitSpot,
  isTpTDigitBarrierContract,
  reconcileTpTSettlement,
  resolveNextTpTContractForTick,
  resolveTpTTickEndpoints,
  roundTpTCurrency,
  sanitizeTpTConfig,
  shouldAcceptTpTTickEpoch,
  TPT_DATA_APP_ID,
  TPT_WS_DEFAULT_APP_ID,
  type TpTConfig,
  type TpTContractType,
  type TpTLogEntry,
  type TpTSnapshot,
  type TpTToast,
  type TpTTradeRecord,
} from '../src/lib/tptEngineLogic.ts';

const PAT_API_URL = 'https://api.derivws.com/trading/v1/options';
const TPT_CONFIG_FILE = path.resolve(process.cwd(), 'data', 'tpt_config.json');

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
  private dispatchedCount = 0;

  private currentPrice: number | null = null;
  private lastDigit: number | null = null;
  private totalProfitLoss = 0;
  private totalStake = 0;
  private totalPayout = 0;
  private wins = 0;
  private losses = 0;
  private lastTradeResult: 'win' | 'loss' | null = null;
  private consecutiveLosses = 0;
  private currentStake = DEFAULT_TPT_CONFIG.stake;
  private activeContractType: TpTContractType = DEFAULT_TPT_CONFIG.contractType;
  private stoppedReason: string | null = null;
  private tradeHistory: TpTTradeRecord[] = [];
  private logs: TpTLogEntry[] = [];
  private tradeSeq = 0;
  private lastToast: TpTToast | null = null;
  private toastSeq = 1;
  private error: string | null = null;

  private tradeWs: TpTWsClient | null = null;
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
  private lastTickEpoch: number | null = null;
  private lastTickReceivedAt = 0;
  private recentTicks: { seq: number; epoch?: number; symbol: string; quote: number }[] = [];

  private openContracts = new Map<
    string,
    {
      tradeId: string;
      contractId: string;
      symbol: string;
      contractType: TpTContractType;
      prediction?: number;
      stake: number;
      openedAt: number;
      openedTickSeq: number;
      triggerSpot?: number;
      buySpot?: number;
      entrySpot?: number;
      lastCurrentSpot?: number;
      pocSubId?: string;
    }
  >();
  private settlingContracts = new Set<string>();

  constructor(opts: {
    onStateChange: (snapshot: TpTSnapshot) => void;
    getHostCredentials: () => TpTCredentials | null;
  }) {
    this.onStateChange = opts.onStateChange;
    this.getHostCredentials = opts.getHostCredentials;
    this.loadConfig();
    this.currentStake = this.config.stake;
    this.activeContractType = this.config.contractType;
    this.ensureTickStream(this.config.symbol).catch(() => {});
  }

  private loadConfig(): void {
    try {
      if (fs.existsSync(TPT_CONFIG_FILE)) {
        const raw = JSON.parse(fs.readFileSync(TPT_CONFIG_FILE, 'utf-8'));
        this.config = sanitizeTpTConfig(raw);
      }
    } catch {
      this.config = structuredClone(DEFAULT_TPT_CONFIG);
    }
  }

  private saveConfig(): void {
    try {
      const dir = path.dirname(TPT_CONFIG_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(TPT_CONFIG_FILE, JSON.stringify(this.config, null, 2));
    } catch {
      // ignore disk write failures
    }
  }

  getSnapshot(): TpTSnapshot {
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
      symbol: this.config.symbol,
      currentPrice: this.currentPrice,
      lastDigit: this.lastDigit,
      totalProfitLoss: roundTpTCurrency(this.totalProfitLoss),
      totalStake: roundTpTCurrency(this.totalStake),
      totalPayout: roundTpTCurrency(this.totalPayout),
      wins: this.wins,
      losses: this.losses,
      openContractsCount: this.openContracts.size,
      lastTradeResult: this.lastTradeResult,
      consecutiveLosses: this.consecutiveLosses,
      currentStake: roundTpTCurrency(this.currentStake),
      activeContractType: this.activeContractType,
      stoppedReason: this.stoppedReason,
      config: this.config,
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
      return;
    }
    try {
      await this.connectWithCredentials(hostCreds, 'synced', false);
    } catch {
      // ignore background auto-sync failure
    }
  }

  async clearSyncedAccount(): Promise<void> {
    if (this.connectionSource !== 'synced') return;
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
    await this.connectWithCredentials(
      {
        token,
        authMode,
        accountId: params.accountId?.trim() || undefined,
        appId,
      },
      'custom',
      true
    );
    return this.getSnapshot();
  }

  async connectUsingHostAccount(): Promise<TpTSnapshot> {
    const hostCreds = this.getHostCredentials();
    if (!hostCreds?.token) {
      throw new Error('Connect your main Deriv API token first or enter a token for TpT.');
    }
    this.userDisconnectedExplicitly = false;
    await this.connectWithCredentials(hostCreds, 'synced', true);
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

  private async connectWithCredentials(
    creds: TpTCredentials,
    source: 'synced' | 'custom',
    notify: boolean
  ): Promise<void> {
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

    if (this.tradeWs) {
      await this.tradeWs.close();
    }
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
    this.error = null;

    this.attachTradeSocketListeners(client);
    this.startKeepalive();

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
        if (!this.creds || !this.connected) return;
        this.connectWithCredentials(
          this.creds,
          this.connectionSource === 'custom' ? 'custom' : 'synced',
          false
        ).catch(() => {});
      }, 1_000);
    });
  }

  private startKeepalive(): void {
    if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
    this.keepaliveTimer = setInterval(() => {
      if (!this.creds) return;
      if (!this.tradeWs || !this.tradeWs.isOpen()) {
        if (this.connected) {
          this.connectWithCredentials(
            this.creds,
            this.connectionSource === 'custom' ? 'custom' : 'synced',
            false
          ).catch(() => {});
        }
        return;
      }
      this.tradeWs.request({ ping: 1 }, 10_000).catch(() => {});
    }, 20_000);
  }

  private startTickKeepalive(): void {
    if (this.tickKeepaliveTimer) clearInterval(this.tickKeepaliveTimer);
    this.tickKeepaliveTimer = setInterval(() => {
      const symbol = this.config.symbol;
      if (!this.tickWs || !this.tickWs.isOpen()) {
        this.ensureTickStream(symbol, true).catch(() => {});
        return;
      }
      // If ticks stopped arriving for >12s, refresh the tick subscription immediately
      if (this.lastTickReceivedAt > 0 && Date.now() - this.lastTickReceivedAt > 12_000) {
        this.ensureTickStream(symbol, true).catch(() => {});
        return;
      }
      this.tickWs.request({ ping: 1 }, 8_000).catch(() => {
        this.ensureTickStream(symbol, true).catch(() => {});
      });
    }, 10_000);
  }

  async disconnect(): Promise<TpTSnapshot> {
    this.stopTradingInternal(false);
    this.userDisconnectedExplicitly = true;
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
    this.ensureTickStream(this.config.symbol, true).catch(() => {});
    this.pushToast('Disconnected', 'TpT disconnected from Deriv API', 'destructive');
    return this.getSnapshot();
  }

  updateConfig(patch: Partial<TpTConfig>): TpTSnapshot {
    const prevSymbol = this.config.symbol;
    const prevContract = this.config.contractType;
    const prevUseMartingale = this.config.useMartingale;
    const next = sanitizeTpTConfig({ ...this.config, ...patch });
    this.config = next;
    this.saveConfig();

    if (!next.useMartingale) {
      this.consecutiveLosses = 0;
      this.currentStake = next.stake;
    } else if (!prevUseMartingale && next.useMartingale) {
      this.consecutiveLosses = 0;
      this.currentStake = next.stake;
    } else if (!this.isTrading && this.consecutiveLosses === 0) {
      this.currentStake = next.stake;
    }

    if (!this.isTrading || prevContract !== next.contractType) {
      this.activeContractType = next.contractType;
    }
    if (prevSymbol !== next.symbol) {
      this.currentPrice = null;
      this.lastDigit = null;
      this.lastTickEpoch = null;
      this.lastTickReceivedAt = 0;
      this.recentTicks = [];
      this.ensureTickStream(next.symbol, true).catch(() => {});
    }
    this.emitState();
    return this.getSnapshot();
  }

  private getActiveTickCredentials(): TpTCredentials | null {
    return this.creds ?? this.getHostCredentials();
  }

  private async ensureTickStream(symbol: string, forceReconnect = false): Promise<void> {
    const endpoints = resolveTpTTickEndpoints(this.getActiveTickCredentials());
    const primaryKey = endpoints[0]
      ? `${endpoints[0].appId}:${endpoints[0].url}`
      : TPT_DATA_APP_ID;

    if (
      !forceReconnect &&
      this.subscribedTickSymbol === symbol &&
      this.activeTickEndpointKey === primaryKey &&
      this.tickWs?.isOpen()
    ) {
      return;
    }

    this.subscribedTickSymbol = symbol;
    this.activeTickEndpointKey = primaryKey;
    if (this.tickReconnectTimer) {
      clearTimeout(this.tickReconnectTimer);
      this.tickReconnectTimer = null;
    }
    if (this.tickWs) {
      await this.tickWs.close();
      this.tickWs = null;
    }
    this.lastTickEpoch = null;
    this.lastTickReceivedAt = 0;

    const client = new TpTWsClient();
    this.tickWs = client;

    try {
      let connectedEndpoint = false;
      let lastConnectErr: Error | null = null;

      for (const ep of endpoints) {
        if (this.tickWs !== client || this.subscribedTickSymbol !== symbol) {
          await client.close();
          return;
        }
        try {
          await client.connect(ep.url, 15_000, ep.headers);
          if (this.tickWs !== client || this.subscribedTickSymbol !== symbol) {
            await client.close();
            return;
          }

          // Attach handlers BEFORE sending ticks_history so initial history/tick isn't missed
          const handleTickMessage = (msg: any) => {
            if (this.tickWs !== client) return;

            if (msg.msg_type === 'history' && msg.history) {
              const reqSym = msg.echo_req?.ticks_history;
              if (reqSym && reqSym !== this.config.symbol) return;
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
                  symbol: this.config.symbol,
                  quote,
                });
              }
              if (parsedTicks.length > 0) {
                const latest = parsedTicks[parsedTicks.length - 1];
                this.recentTicks = parsedTicks.slice(-60);
                this.currentPrice = latest.quote;
                this.lastDigit = extractTpTLastDigit(latest.quote, this.config.symbol);
                if (latest.epoch !== undefined) {
                  this.lastTickEpoch = latest.epoch;
                }
                this.lastTickReceivedAt = Date.now();
                this.emitState();
              }
              return;
            }

            if (msg.msg_type === 'tick' && msg.tick && msg.tick.symbol === this.config.symbol) {
              if (!shouldAcceptTpTTickEpoch(this.lastTickEpoch, msg.tick.epoch)) {
                return;
              }
              const quote = Number(msg.tick.quote);
              if (!Number.isFinite(quote)) return;
              const epochRaw = Number(msg.tick.epoch);
              const epoch = Number.isFinite(epochRaw) && epochRaw > 0 ? epochRaw : undefined;
              if (epoch !== undefined) {
                this.lastTickEpoch = epoch;
              }
              this.lastTickReceivedAt = Date.now();
              this.tickSeq++;
              this.recentTicks = [
                ...this.recentTicks,
                { seq: this.tickSeq, epoch, symbol: this.config.symbol, quote },
              ].slice(-60);
              this.currentPrice = quote;
              this.lastDigit = extractTpTLastDigit(quote, this.config.symbol);
              this.emitState();

              if (this.isTrading && !this.pendingDispatch) {
                void this.dispatchFastTickTrade();
              }
            }
          };

          const unsubMsg = client.onMessage(handleTickMessage);
          const histRes = await client.request(
            {
              ticks_history: symbol,
              adjust_start_time: 1,
              count: 50,
              end: 'latest',
              style: 'ticks',
              subscribe: 1,
            },
            12_000
          );

          if (histRes?.error) {
            unsubMsg();
            await client.close();
            lastConnectErr = new Error(histRes.error.message || 'Tick stream subscription error.');
            continue;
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
        if (closedByCaller || this.tickWs !== client || this.subscribedTickSymbol !== symbol) {
          return;
        }
        if (this.tickReconnectTimer) clearTimeout(this.tickReconnectTimer);
        this.tickReconnectTimer = setTimeout(() => {
          if (this.subscribedTickSymbol === symbol) {
            this.ensureTickStream(symbol, true).catch(() => {});
          }
        }, 1_500);
      });

      this.startTickKeepalive();
    } catch {
      if (this.subscribedTickSymbol === symbol) {
        if (this.tickReconnectTimer) clearTimeout(this.tickReconnectTimer);
        this.tickReconnectTimer = setTimeout(() => {
          this.ensureTickStream(symbol, true).catch(() => {});
        }, 2_500);
      }
    }
  }

  async startTrading(overrideConfig?: Partial<TpTConfig>): Promise<TpTSnapshot> {
    if (overrideConfig) {
      this.config = sanitizeTpTConfig({ ...this.config, ...overrideConfig });
      this.saveConfig();
    }
    const hostCreds = this.getHostCredentials();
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
    if (!this.connected || !this.tradeWs?.isOpen()) {
      throw new Error('Please connect your Deriv account before starting TpT trading.');
    }

    this.isTrading = true;
    this.pendingDispatch = false;
    this.dispatchedCount = 0;
    this.consecutiveLosses = 0;
    this.currentStake = this.config.stake;
    this.activeContractType = this.config.contractType;
    this.stoppedReason = null;
    this.error = null;

    await this.ensureTickStream(this.config.symbol);
    this.startWatchdog();
    this.addLog(
      'info',
      `TpT started: ${this.config.contractType} on ${this.config.symbol} · Stake $${this.config.stake.toFixed(
        2
      )} · App ID ${this.creds?.appId ?? TPT_DATA_APP_ID}`
    );
    this.pushToast(
      'Trading Started',
      `Starting fast every-tick ${this.config.contractType} trades on ${this.config.symbol}`
    );
    return this.getSnapshot();
  }

  stopTrading(): TpTSnapshot {
    return this.stopTradingInternal(true, 'Stopped by user');
  }

  private stopTradingInternal(notify: boolean, reason?: string): TpTSnapshot {
    this.isTrading = false;
    this.pendingDispatch = false;
    if (reason) {
      this.stoppedReason = reason;
    }
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (notify) {
      this.addLog('info', reason || 'TpT every-tick trading stopped.');
      this.pushToast('Trading Stopped', 'All TpT every-tick trading has been stopped.');
    } else {
      this.emitState();
    }
    return this.getSnapshot();
  }

  resetSession(): TpTSnapshot {
    this.totalProfitLoss = 0;
    this.totalStake = 0;
    this.totalPayout = 0;
    this.wins = 0;
    this.losses = 0;
    this.lastTradeResult = null;
    this.consecutiveLosses = 0;
    this.currentStake = this.config.stake;
    this.activeContractType = this.config.contractType;
    this.stoppedReason = null;
    this.tradeHistory = [];
    this.logs = [];
    this.tradeSeq = 0;
    this.openContracts.clear();
    this.settlingContracts.clear();
    this.error = null;
    this.emitState();
    return this.getSnapshot();
  }

  hasOpenContract(contractId: string): boolean {
    return this.openContracts.has(contractId);
  }

  async sellContract(contractId: string): Promise<{ contractId: string; soldFor: number }> {
    if (!this.tradeWs?.isOpen()) {
      throw new Error('TpT Deriv connection is not open.');
    }
    const res = await this.tradeWs.request(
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

  private startWatchdog(): void {
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.watchdogTimer = setInterval(() => {
      if (this.openContracts.size === 0) return;
      const now = Date.now();
      for (const [cid, meta] of Array.from(this.openContracts.entries())) {
        if (now - meta.openedAt > 2_500 && this.tradeWs?.isOpen() && !this.settlingContracts.has(cid)) {
          this.tradeWs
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
        if (now - meta.openedAt > 90_000) {
          if (meta.pocSubId && this.tradeWs?.isOpen()) {
            this.tradeWs.sendFireAndForget({ forget: meta.pocSubId });
          }
          this.openContracts.delete(cid);
          this.emitState();
        }
      }
    }, 1_500);
  }

  private async dispatchFastTickTrade(): Promise<void> {
    if (!this.isTrading || this.pendingDispatch) return;
    if (!this.tradeWs || !this.tradeWs.isOpen() || !this.creds) {
      this.stopTradingInternal(false);
      this.error = 'Deriv trading connection closed.';
      this.pushToast('Connection Error', 'Deriv trading connection closed.', 'destructive');
      return;
    }

    this.pendingDispatch = true;
    const { tradeContractType, nextActiveContractType } =
      resolveNextTpTContractForTick({
        activeContractType: this.activeContractType,
        useZigzag: this.config.useZigzag,
        dispatchedCount: this.dispatchedCount,
      });

    const stake = roundTpTCurrency(Math.max(0.35, this.currentStake));
    const symbol = this.config.symbol;
    const duration = 1;
    const prediction = this.config.prediction;
    const openedTickSeq = this.tickSeq;
    const triggerSpot = this.currentPrice !== null ? this.currentPrice : undefined;
    const currency = this.currency || 'USD';
    const isPat = this.creds.authMode === 'pat';

    const params: Record<string, unknown> = {
      amount: stake,
      basis: 'stake',
      contract_type: tradeContractType,
      currency,
      duration,
      duration_unit: 't',
      [isPat ? 'underlying_symbol' : 'symbol']: symbol,
    };

    if (isTpTDigitBarrierContract(tradeContractType)) {
      params.barrier = String(prediction);
    }

    try {
      let buyRes: any = null;
      let proposalSpot: number | undefined;

      if (!isPat && !this.unsupportedDirectBuy) {
        try {
          buyRes = await this.tradeWs.request(
            {
              buy: 1,
              price: Math.max(stake * 2, stake + 10),
              parameters: params,
            },
            5_000
          );
          if (buyRes?.error) {
            const code = String(buyRes.error.code || '');
            if (code === 'ContractCreationFailure' || code === 'InputValidationFailed') {
              this.unsupportedDirectBuy = true;
              buyRes = null;
            }
          }
        } catch {
          buyRes = null;
        }
      }

      if (!buyRes) {
        const propRes = await this.tradeWs.request({ proposal: 1, ...params }, 6_000);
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
        if (!this.isTrading) return;
        buyRes = await this.tradeWs.request(
          {
            buy: propId,
            price: Math.max(stake * 2, Number(propRes.proposal?.ask_price ?? stake) + 10),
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

      this.dispatchedCount++;
      if (this.config.useZigzag) {
        this.activeContractType = nextActiveContractType;
      }

      const contractId = String(buy.contract_id);
      const buyPrice = roundTpTCurrency(Number(buy.buy_price ?? stake));
      if (typeof buy.balance_after === 'number') {
        this.balance = Number(buy.balance_after);
      }

      const buySpotRaw = Number(buy.spot);
      const buySpot = Number.isFinite(buySpotRaw) ? buySpotRaw : proposalSpot;
      const buyEntrySpot = extractTpTPocEntrySpot(buy);

      const tradeId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const seq = ++this.tradeSeq;
      const martingaleStep = this.config.useMartingale ? this.consecutiveLosses : 0;
      const initialEntryDigit =
        buyEntrySpot !== undefined
          ? extractTpTLastDigit(buyEntrySpot, symbol)
          : undefined;

      const record: TpTTradeRecord = {
        id: tradeId,
        seq,
        contractId,
        time: new Date().toLocaleTimeString(),
        timestamp: nowIso,
        startedAt: nowIso,
        symbol,
        contractType: tradeContractType,
        prediction: isTpTDigitBarrierContract(tradeContractType) ? prediction : undefined,
        stake: buyPrice,
        payout: Number(buy.payout ?? 0),
        status: 'open',
        pnl: 0,
        entrySpot: buyEntrySpot,
        currentSpot: triggerSpot,
        martingaleStep,
        entryDigit: initialEntryDigit,
      };

      this.openContracts.set(contractId, {
        tradeId,
        contractId,
        symbol,
        contractType: tradeContractType,
        prediction: record.prediction,
        stake: buyPrice,
        openedAt: Date.now(),
        openedTickSeq,
        triggerSpot,
        buySpot,
        entrySpot: buyEntrySpot,
      });
      this.tradeHistory = [record, ...this.tradeHistory].slice(0, 100);
      this.addLog(
        'info',
        `Bought ${tradeContractType} on ${symbol} (#${seq}) · Stake $${buyPrice.toFixed(
          2
        )} · ID ${contractId}`
      );
      this.emitState();

      // Release dispatch lock immediately so the VERY NEXT tick can trade without waiting for settlement!
      this.pendingDispatch = false;

      // Subscribe to contract settlement in the background and clean up subId on settlement
      this.tradeWs
        .request({
          proposal_open_contract: 1,
          contract_id: Number(contractId) || contractId,
          subscribe: 1,
        })
        .then((subRes) => {
          const subId =
            subRes?.subscription?.id ?? subRes?.proposal_open_contract?.subscription?.id;
          const meta = this.openContracts.get(contractId);
          if (meta && subId) {
            meta.pocSubId = String(subId);
          }
          if (subRes?.proposal_open_contract) {
            void this.handleProposalOpenContract(
              subRes.proposal_open_contract,
              subId ? String(subId) : undefined
            );
          } else if (subId && !this.openContracts.has(contractId)) {
            this.tradeWs?.sendFireAndForget({ forget: String(subId) });
          }
        })
        .catch(() => {});
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : String(err);
      this.error = msg;
      this.addLog('error', `TpT API error: ${msg}`);
      this.pushToast('API Error', msg, 'destructive');
      const lower = msg.toLowerCase();
      if (
        lower.includes('insufficient') ||
        lower.includes('invalidtoken') ||
        lower.includes('authorization')
      ) {
        this.stopTradingInternal(false, msg);
      }
    } finally {
      this.pendingDispatch = false;
    }
  }

  private async fetchAuthoritativePoc(contractId: string): Promise<any | null> {
    if (!this.tradeWs?.isOpen()) return null;
    try {
      const res = await Promise.race([
        this.tradeWs
          .request({
            proposal_open_contract: 1,
            contract_id: Number(contractId) || contractId,
          })
          .catch(() => null),
        sleep(3_000).then(() => null),
      ]);
      return res?.proposal_open_contract ?? null;
    } catch {
      return null;
    }
  }

  private async handleProposalOpenContract(poc: any, msgSubId?: string): Promise<void> {
    const cid = String(poc.contract_id ?? '');
    if (!cid) return;
    const openMeta = this.openContracts.get(cid);
    if (!openMeta) {
      if (msgSubId && this.tradeWs?.isOpen()) {
        this.tradeWs.sendFireAndForget({ forget: String(msgSubId) });
      }
      return;
    }

    if (msgSubId && !openMeta.pocSubId) {
      openMeta.pocSubId = String(msgSubId);
    }

    const curSpotRaw = poc.current_spot ?? poc.current_spot_display_value;
    const curSpot =
      curSpotRaw !== undefined && curSpotRaw !== null && curSpotRaw !== ''
        ? Number(curSpotRaw)
        : undefined;
    if (curSpot !== undefined && Number.isFinite(curSpot)) {
      openMeta.lastCurrentSpot = curSpot;
    }

    const isSettled = Boolean(
      poc.is_sold ||
        poc.is_settled ||
        poc.status === 'won' ||
        poc.status === 'lost'
    );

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
    if (subToForget && this.tradeWs?.isOpen()) {
      this.tradeWs.sendFireAndForget({ forget: subToForget });
    }

    try {
      let finalPoc = poc;
      let entrySpot = extractTpTPocEntrySpot(finalPoc) ?? openMeta.entrySpot;
      let exitSpot = extractTpTPocExitSpot(finalPoc, openMeta.lastCurrentSpot);

      // Push settlement frames often omit entry_spot/exit_spot/audit_details; fetch authoritative POC directly
      if (entrySpot === undefined || exitSpot === undefined) {
        const fetched1 = await this.fetchAuthoritativePoc(cid);
        if (fetched1) {
          finalPoc = { ...finalPoc, ...fetched1 };
          entrySpot = extractTpTPocEntrySpot(finalPoc) ?? entrySpot;
          exitSpot = extractTpTPocExitSpot(finalPoc, openMeta.lastCurrentSpot) ?? exitSpot;
        }
        if ((entrySpot === undefined || exitSpot === undefined) && this.tradeWs?.isOpen()) {
          await sleep(250);
          const fetched2 = await this.fetchAuthoritativePoc(cid);
          if (fetched2) {
            finalPoc = { ...finalPoc, ...fetched2 };
            entrySpot = extractTpTPocEntrySpot(finalPoc) ?? entrySpot;
            exitSpot = extractTpTPocExitSpot(finalPoc, openMeta.lastCurrentSpot) ?? exitSpot;
          }
        }
      }

      const streamExitTick = this.recentTicks.find(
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
      const won = hasDerivProfit
        ? profit > 0
        : finalPoc.status === 'won' || Boolean(evaluated?.won);

      this.totalStake = roundTpTCurrency(this.totalStake + buyPrice);
      if (won) {
        this.totalPayout = roundTpTCurrency(this.totalPayout + sellPrice);
      }
      this.totalProfitLoss = roundTpTCurrency(this.totalProfitLoss + profit);
      if (won) {
        this.wins++;
        this.lastTradeResult = 'win';
      } else {
        this.losses++;
        this.lastTradeResult = 'loss';
      }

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

      const reconciled = reconcileTpTSettlement({
        config: this.config,
        profit,
        consecutiveLosses: this.consecutiveLosses,
        activeContractType: this.activeContractType,
      });
      this.consecutiveLosses = reconciled.nextConsecutiveLosses;
      this.currentStake = reconciled.nextStake;
      if (!this.config.useZigzag) {
        this.activeContractType = reconciled.nextActiveContractType;
      }

      this.addLog(
        won ? 'win' : 'loss',
        `${won ? 'WON' : 'LOST'} ${openMeta.contractType} on ${openMeta.symbol} · Stake $${buyPrice.toFixed(
          2
        )} · Payout $${sellPrice.toFixed(2)} · P&L ${profit >= 0 ? '+' : '-'}$${Math.abs(
          profit
        ).toFixed(2)}`
      );

      this.pushToast(
        won ? 'Trade Won!' : 'Trade Lost',
        `Stake: $${buyPrice.toFixed(2)}, Payout: $${sellPrice.toFixed(2)}, P&L: ${
          profit >= 0 ? '+' : '-'
        }$${Math.abs(profit).toFixed(2)}`,
        won ? 'default' : 'destructive'
      );

      const stopReason = evaluateTpTStopConditions({
        totalProfitLoss: this.totalProfitLoss,
        takeProfit: this.config.takeProfit,
        stopLoss: this.config.stopLoss,
      });
      if (stopReason === 'take_profit') {
        const msg = `Reached take profit of $${this.config.takeProfit.toFixed(2)}.`;
        this.addLog('win', `${msg} Trading stopped.`);
        this.stopTradingInternal(false, msg);
        this.pushToast(
          'Take Profit Hit',
          `Reached take profit of $${this.config.takeProfit.toFixed(2)}. Trading stopped.`
        );
      } else if (stopReason === 'stop_loss') {
        const msg = `Hit stop loss of $${this.config.stopLoss.toFixed(2)}.`;
        this.addLog('error', `${msg} Trading stopped.`);
        this.stopTradingInternal(false, msg);
        this.pushToast(
          'Stop Loss Hit',
          `Hit stop loss of $${this.config.stopLoss.toFixed(2)}. Trading stopped.`,
          'destructive'
        );
      } else {
        this.emitState();
      }
    } finally {
      this.settlingContracts.delete(cid);
    }
  }
}
