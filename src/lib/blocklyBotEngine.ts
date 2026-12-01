import type { TickPoint } from '../types';
import {
  computeAccuNoiseSignal,
  computeAccumulatorSignal,
  computeDiffersSignal,
  computeMatchSignal,
  computeOverUnderSignal,
  getStoredTicksForMarket,
  updateAllMarketTicks,
  updateMarketTicks,
} from './analysisSignalBridge';
import { calculateBollingerBands, calculateEMA, calculateRSI } from './autobotSignals';

export interface BuilderTradeRecord {
  id: string;
  batchId?: string;
  legIndex?: number;
  contractId: string;
  timestamp: string;
  createdAt: number;
  referenceId: string;
  buyPrice: number;
  sellPrice: number;
  profit: number;
  contractType: string;
  entrySpot?: number | string;
  exitSpot?: number | string;
  barrier?: string | number;
  status: 'won' | 'lost' | 'pending';
  isVirtual?: boolean;
  symbol: string;
}

export interface BuilderJournalEntry {
  id: string;
  timestamp: string;
  type: 'info' | 'success' | 'error' | 'warn';
  message: string;
}

export interface BuilderStats {
  totalStake: number;
  totalPayout: number;
  noOfRuns: number;
  contractsWon: number;
  contractsLost: number;
  totalProfit: number;
}

export interface BuilderEngineState {
  isBotRunning: boolean;
  isConnected: boolean;
  botStatus: string;
  progress: number;
  stats: BuilderStats;
  trades: BuilderTradeRecord[];
  journals: BuilderJournalEntry[];
  ticks: number[];
  digits: number[];
  ohlc: Array<{ epoch: number; open: number; high: number; low: number; close: number }>;
  isMonitoring: boolean;
  isVirtualActive: boolean;
  virtualLossesCount: number;
  totalTradesCount: number;
  hasActiveContract: boolean;
  currentSymbol: string;
  balance: number;
  currency: string;
  accountType: 'REAL' | 'DEMO';
  loginId: string;
  hasVirtualToken: boolean;
  isAutoRestartAfterTPEnabled: boolean;
  overallTP: number;
  currentProfit: number;
}

type StateListener = (state: BuilderEngineState) => void;

const ALL_VOLATILITY_SYMBOLS = [
  '1HZ10V',
  'R_10',
  '1HZ25V',
  'R_25',
  '1HZ50V',
  'R_50',
  '1HZ75V',
  'R_75',
  '1HZ100V',
  'R_100',
];

const MARKET_DECIMALS: Record<string, number> = {
  '1HZ10V': 2,
  '1HZ15V': 3,
  '1HZ25V': 2,
  '1HZ30V': 3,
  '1HZ50V': 2,
  '1HZ75V': 2,
  '1HZ90V': 3,
  '1HZ100V': 2,
  R_10: 3,
  R_25: 3,
  R_50: 4,
  R_75: 4,
  R_100: 2,
  JD10: 2,
  JD25: 2,
  JD50: 2,
  JD100: 2,
  RDBULL: 4,
  RDBEAR: 4,
};

function getLastDigitFromPrice(price: number, symbol: string): number {
  const dec = MARKET_DECIMALS[symbol] ?? 2;
  const s = Number(price).toFixed(dec);
  return Number(s.charAt(s.length - 1)) || 0;
}

function base32ToBytes(base32: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = alphabet.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

async function computeTotpCode(secret: string): Promise<string> {
  if (!secret || typeof crypto === 'undefined' || !crypto.subtle) return '000000';
  try {
    const keyBytes = base32ToBytes(secret);
    const epochStep = Math.floor(Date.now() / 1000 / 30);
    const msg = new Uint8Array(8);
    let tmp = epochStep;
    for (let i = 7; i >= 0; i--) {
      msg[i] = tmp & 0xff;
      tmp = Math.floor(tmp / 256);
    }
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      keyBytes.buffer as ArrayBuffer,
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, msg.buffer as ArrayBuffer));
    const offset = sig[sig.length - 1] & 0x0f;
    const code =
      (((sig[offset] & 0x7f) << 24) |
        ((sig[offset + 1] & 0xff) << 16) |
        ((sig[offset + 2] & 0xff) << 8) |
        (sig[offset + 3] & 0xff)) %
      1_000_000;
    return String(code).padStart(6, '0');
  } catch {
    return '000000';
  }
}

type EventHandler = (...args: any[]) => void;

class SimpleEventEmitter {
  private listeners = new Map<string, Set<EventHandler>>();

  setMaxListeners(_n: number): this {
    return this;
  }

  on(event: string, listener: EventHandler): this {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return this;
  }

  once(event: string, listener: EventHandler): this {
    const wrapped: EventHandler = (...args: any[]) => {
      this.off(event, wrapped);
      listener(...args);
    };
    return this.on(event, wrapped);
  }

  off(event: string, listener: EventHandler): this {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  removeListener(event: string, listener: EventHandler): this {
    return this.off(event, listener);
  }

  removeAllListeners(event?: string): this {
    if (event) {
      this.listeners.delete(event);
    } else {
      this.listeners.clear();
    }
    return this;
  }

  emit(event: string, ...args: any[]): boolean {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return false;
    for (const fn of Array.from(set)) {
      try {
        fn(...args);
      } catch {
        // ignore listener error
      }
    }
    return true;
  }
}

class BotBuilderEngine extends SimpleEventEmitter {
  private subscribers = new Set<StateListener>();
  private state: BuilderEngineState = {
    isBotRunning: false,
    isConnected: false,
    botStatus: 'Bot is not running',
    progress: 0,
    stats: {
      totalStake: 0,
      totalPayout: 0,
      noOfRuns: 0,
      contractsWon: 0,
      contractsLost: 0,
      totalProfit: 0,
    },
    trades: [],
    journals: [],
    ticks: [],
    digits: [],
    ohlc: [],
    isMonitoring: false,
    isVirtualActive: false,
    virtualLossesCount: 0,
    totalTradesCount: 0,
    hasActiveContract: false,
    currentSymbol: '1HZ10V',
    balance: 0,
    currency: 'USD',
    accountType: 'DEMO',
    loginId: '',
    hasVirtualToken: false,
    isAutoRestartAfterTPEnabled: false,
    overallTP: 50,
    currentProfit: 0,
  };

  public sessionStartTime = Date.now();
  private cycleExecutedTrade = false;
  private panelTpLimit = 0;
  private panelSlLimit = 0;

  // Strategy runtime configuration state
  private stopFlag = false;
  private shouldTradeAgain = false;
  private entryArmed = false;
  private currentRunCode = '';
  private market = 'synthetic_index';
  private submarket = 'random_index';
  private symbol = '1HZ10V';
  private tradeTypeCat = 'callput';
  private tradeType = 'callput';
  private contractType = 'both';
  private candleInterval = 60;
  private restartOnError = true;
  private restartBuySell = false;
  private duration = 1;
  private durationUnit = 't';
  private baseStake = 0.35;
  private currentStake = 0.35;
  private prediction: number | string = 0;
  private prediction2: number | string = 4;
  private barrier: string | number = '';
  private barrierType: string = 'offset_plus';
  private growthRate = 0.02;
  private accuTakeProfit = 0;
  private tpLimit = 0;
  private slLimit = 0;
  private multTakeProfit = 0;
  private multStopLoss = 0;
  private multiplier = 100;
  private maxRuns = 0;
  private consecutiveLosses = 0;

  // Virtual Trade Manager config & runtime counters
  private vtmConfig = {
    sequenceSwitch: false,
    continuousSwitch: false,
    tickLossSwitch: false,
    virtualLossesTarget: 0,
    realTradesAllowed: 1,
    lossesAfterRealLoss: 1,
    seq1Count: 1,
    seq1Type: 'VIRTUAL_LOSS',
    seq2Count: 1,
    seq2Type: 'REAL_TRADE',
    seq3Count: 1,
    seq3Type: 'REAL_TRADE',
    tickLossCount: 3,
    tickLossWindow: 10,
    tickLastResult: 'WIN',
  };
  private vtmSeqIndex = 0;
  private vtmSeqStepCount = 0;
  private vtmConsecVirtualLosses = 0;
  private vtmRealTradesRemaining = 0;
  private vtmMode: 'virtual' | 'real' = 'real';

  // Auto Stake config & runtime counters
  private autoStakeConfig = {
    enabled: false,
    martingale: 2,
    fallback: 0,
  };

  // Last closed trade details
  private lastContractResult: {
    won: boolean;
    profit: number;
    payout: number;
    buyPrice: number;
    sellPrice: number;
    contractId: string;
    contractType: string;
    entrySpot?: number;
    exitSpot?: number;
    barrier?: string | number;
    legs?: number[];
  } | null = null;

  // Active open contract (for during_purchase monitoring)
  private activeOpenContract: {
    contractId: string;
    buyPrice: number;
    payout: number;
    askPrice: number;
    entrySpot?: number;
    isSold: boolean;
    profit: number;
    sellPrice: number;
    isValidToSell: boolean;
    currency: string;
  } | null = null;

  private promptHandler: ((title: string, msg: string) => Promise<string>) | null = null;
  private onBalanceRefresh: (() => void) | null = null;
  private candleFetchTimer = 0;
  private hasDuringPurchaseFn = false;
  private duringPurchaseFn: (() => Promise<void>) | null = null;

  constructor() {
    super();
    this.setMaxListeners(50);
  }

  getState(): BuilderEngineState {
    return this.state;
  }

  subscribe(listener: StateListener): () => void {
    this.subscribers.add(listener);
    listener(this.state);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  private notifySubscribers() {
    for (const fn of this.subscribers) {
      try {
        fn(this.state);
      } catch {
        // ignore listener failure
      }
    }
  }

  private patchState(patch: Partial<BuilderEngineState>) {
    this.state = { ...this.state, ...patch };
    this.notifySubscribers();
  }

  setPromptHandler(fn: (title: string, msg: string) => Promise<string>) {
    this.promptHandler = fn;
  }

  setOnBalanceRefresh(fn: () => void) {
    this.onBalanceRefresh = fn;
  }

  syncExternalContext(ctx: {
    isConnected: boolean;
    balance: number;
    currency: string;
    accountType: 'REAL' | 'DEMO';
    loginId: string;
    hasVirtualToken: boolean;
    multiTicks?: Record<string, TickPoint[]>;
  }) {
    if (ctx.multiTicks) {
      updateAllMarketTicks(ctx.multiTicks);
    }
    const symTicks = getStoredTicksForMarket(this.symbol);
    const prices = symTicks.map((t) => t.quote);
    const digits = symTicks.map((t) => t.lastDigit);

    this.patchState({
      isConnected: ctx.isConnected,
      balance: ctx.balance,
      currency: ctx.currency || 'USD',
      accountType: ctx.accountType || 'DEMO',
      loginId: ctx.loginId || '',
      hasVirtualToken: ctx.hasVirtualToken,
      ...(prices.length > 0 ? { ticks: prices.slice(-200), digits: digits.slice(-200) } : {}),
    });
  }

  setAutoRestartAfterTP(enabled: boolean) {
    this.patchState({ isAutoRestartAfterTPEnabled: enabled });
  }

  setOverallTP(amount: number) {
    const safe = Math.max(0.1, Number(amount) || 50);
    this.patchState({ overallTP: safe });
  }

  setPanelLimits(takeProfit?: number, stopLoss?: number) {
    if (takeProfit !== undefined) {
      this.panelTpLimit = Math.max(0, Number(takeProfit) || 0);
    }
    if (stopLoss !== undefined) {
      this.panelSlLimit = Math.max(0, Number(stopLoss) || 0);
    }
  }

  getVirtualMode(): 'virtual' | 'real' {
    return this.vtmMode;
  }

  isContinuousTradingActive(): boolean {
    return Boolean(this.vtmConfig.continuousSwitch && this.vtmConfig.virtualLossesTarget > 0);
  }

  resetStats() {
    this.sessionStartTime = Date.now();
    this.lastContractResult = null;
    this.consecutiveLosses = 0;
    this.vtmConsecVirtualLosses = 0;
    this.patchState({
      stats: {
        totalStake: 0,
        totalPayout: 0,
        noOfRuns: 0,
        contractsWon: 0,
        contractsLost: 0,
        totalProfit: 0,
      },
      trades: [],
      journals: [],
      virtualLossesCount: 0,
      totalTradesCount: 0,
      currentProfit: 0,
    });
  }

  clearStatsOnly() {
    this.resetStats();
  }

  addJournal(type: 'info' | 'success' | 'error' | 'warn', message: string) {
    const entry: BuilderJournalEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toLocaleTimeString(),
      type,
      message,
    };
    this.patchState({
      journals: [entry, ...this.state.journals].slice(0, 250),
    });
    this.emit('journal', entry);
  }

  private async ensureCandles(force = false): Promise<void> {
    const now = Date.now();
    if (!force && this.state.ohlc.length > 5 && now - this.candleFetchTimer < 15_000) return;
    this.candleFetchTimer = now;
    try {
      const gran = Math.max(60, Number(this.candleInterval) || 60);
      const res = await fetch(
        `/api/market/candles?symbol=${encodeURIComponent(this.symbol)}&granularity=${gran}&count=80`
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.candles) && data.candles.length > 0) {
          this.patchState({ ohlc: data.candles });
        }
      }
    } catch {
      // ignore candle fetch errors
    }
  }

  private async ensureTicks(): Promise<number[]> {
    const cached = getStoredTicksForMarket(this.symbol);
    if (cached.length >= 15) {
      const prices = cached.map((t) => t.quote);
      const digits = cached.map((t) => t.lastDigit);
      this.patchState({ ticks: prices, digits });
      return prices;
    }
    try {
      const res = await fetch(
        `/api/market/candles?symbol=${encodeURIComponent(this.symbol)}&granularity=0&count=100`
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.ticks) && data.ticks.length > 0) {
          updateMarketTicks(this.symbol, data.ticks);
          const prices = data.ticks.map((t: TickPoint) => t.quote);
          const digits = data.ticks.map((t: TickPoint) => t.lastDigit);
          this.patchState({ ticks: prices, digits });
          return prices;
        }
      }
    } catch {
      // ignore
    }
    return this.state.ticks;
  }

  private getTicksSync(): number[] {
    const cached = getStoredTicksForMarket(this.symbol);
    if (cached.length > 0) {
      return cached.map((t) => t.quote);
    }
    return this.state.ticks;
  }

  private getDigitsSync(): number[] {
    const cached = getStoredTicksForMarket(this.symbol);
    if (cached.length > 0) {
      return cached.map((t) => t.lastDigit);
    }
    return this.state.digits;
  }

  private buildOhlcFallbackFromTicks(): Array<{ epoch: number; open: number; high: number; low: number; close: number }> {
    if (this.state.ohlc.length > 0) return this.state.ohlc;
    const ticks = this.getTicksSync();
    if (ticks.length < 4) return [];
    const candles: Array<{ epoch: number; open: number; high: number; low: number; close: number }> = [];
    const bucketSize = 5;
    for (let i = 0; i + bucketSize <= ticks.length; i += bucketSize) {
      const slice = ticks.slice(i, i + bucketSize);
      candles.push({
        epoch: Math.floor(Date.now() / 1000) - (ticks.length - i),
        open: slice[0],
        high: Math.max(...slice),
        low: Math.min(...slice),
        close: slice[slice.length - 1],
      });
    }
    return candles;
  }

  private vtmSeqSteps: Array<{ count: number; type: string }> = [
    { count: 2, type: 'loss' },
    { count: 1, type: 'win' },
    { count: 1, type: 'loss' },
  ];

  private shouldExecuteVirtually(): boolean {
    if (this.vtmConfig.sequenceSwitch) {
      if (this.vtmMode === 'real' && this.vtmRealTradesRemaining > 0) {
        return false;
      }
      return true;
    }

    if (this.vtmConfig.tickLossSwitch) {
      if (this.vtmMode === 'real' && this.vtmRealTradesRemaining > 0) {
        return false;
      }
      return true;
    }

    if (this.vtmConfig.continuousSwitch && this.vtmConfig.virtualLossesTarget > 0) {
      return this.vtmMode === 'virtual';
    }

    if (this.vtmConfig.virtualLossesTarget > 0) {
      return this.vtmMode === 'virtual';
    }

    return false;
  }

  private advanceVirtualManagerAfterTrade(isVirtual: boolean, won: boolean) {
    if (this.vtmConfig.sequenceSwitch) {
      if (!isVirtual) {
        if (!won && this.vtmConfig.continuousSwitch && this.vtmConfig.lossesAfterRealLoss > 0) {
          this.vtmMode = 'virtual';
          this.vtmSeqIndex = 0;
          this.vtmSeqStepCount = 0;
        } else if (!this.vtmConfig.continuousSwitch) {
          this.vtmRealTradesRemaining = Math.max(0, this.vtmRealTradesRemaining - 1);
          if (this.vtmRealTradesRemaining === 0) {
            this.vtmMode = 'virtual';
            this.vtmSeqIndex = 0;
            this.vtmSeqStepCount = 0;
          }
        }
        this.patchState({
          isVirtualActive: this.vtmMode === 'virtual',
          virtualLossesCount: this.vtmConsecVirtualLosses,
        });
        return;
      }

      const activeSteps = this.vtmSeqSteps.filter((s) => s.count > 0);
      if (activeSteps.length === 0) {
        this.vtmMode = 'real';
        this.vtmRealTradesRemaining = Math.max(1, this.vtmConfig.realTradesAllowed);
        return;
      }
      const curStep = activeSteps[this.vtmSeqIndex % activeSteps.length];
      const expectedLoss = curStep.type.toLowerCase().includes('loss');
      const matched = expectedLoss ? !won : won;
      if (matched) {
        this.vtmSeqStepCount += 1;
        if (this.vtmSeqStepCount >= curStep.count) {
          this.vtmSeqStepCount = 0;
          this.vtmSeqIndex += 1;
          if (this.vtmSeqIndex >= activeSteps.length) {
            this.vtmSeqIndex = 0;
            this.vtmMode = 'real';
            this.vtmRealTradesRemaining = Math.max(1, this.vtmConfig.realTradesAllowed);
            this.addJournal('info', 'Virtual sequence matched — switching to REAL execution.');
          }
        }
      } else {
        this.vtmSeqIndex = 0;
        this.vtmSeqStepCount = 0;
      }
      this.patchState({
        isVirtualActive: this.vtmMode === 'virtual',
        virtualLossesCount: this.vtmConsecVirtualLosses,
      });
      return;
    }

    if (this.vtmConfig.tickLossSwitch) {
      if (!isVirtual) {
        if (!won && this.vtmConfig.continuousSwitch) {
          this.vtmMode = 'virtual';
          this.vtmConsecVirtualLosses = 0;
        } else if (!this.vtmConfig.continuousSwitch) {
          this.vtmRealTradesRemaining = Math.max(0, this.vtmRealTradesRemaining - 1);
          if (this.vtmRealTradesRemaining === 0) {
            this.vtmMode = 'virtual';
            this.vtmConsecVirtualLosses = 0;
          }
        }
        this.patchState({
          isVirtualActive: this.vtmMode === 'virtual',
          virtualLossesCount: this.vtmConsecVirtualLosses,
        });
        return;
      }

      if (!won) {
        this.vtmConsecVirtualLosses += 1;
      }
      const wantsLastLoss = String(this.vtmConfig.tickLastResult || 'loss').toLowerCase().includes('loss');
      const lastMatched = wantsLastLoss ? !won : won;
      if (this.vtmConsecVirtualLosses >= Math.max(1, this.vtmConfig.tickLossCount) && lastMatched) {
        this.vtmMode = 'real';
        this.vtmRealTradesRemaining = Math.max(1, this.vtmConfig.realTradesAllowed);
        this.vtmConsecVirtualLosses = 0;
        this.addJournal('info', 'Tick-loss virtual threshold matched — switching to REAL execution.');
      }
      this.patchState({
        isVirtualActive: this.vtmMode === 'virtual',
        virtualLossesCount: this.vtmConsecVirtualLosses,
      });
      return;
    }

    if (isVirtual) {
      if (won) {
        this.vtmConsecVirtualLosses = 0;
      } else {
        this.vtmConsecVirtualLosses += 1;
      }
      if (
        this.vtmConfig.virtualLossesTarget > 0 &&
        this.vtmConsecVirtualLosses >= this.vtmConfig.virtualLossesTarget
      ) {
        this.vtmMode = 'real';
        this.vtmRealTradesRemaining = Math.max(1, this.vtmConfig.realTradesAllowed);
        this.addJournal(
          'info',
          `Virtual loss target (${this.vtmConfig.virtualLossesTarget}) reached — switching to REAL execution.`
        );
      }
      this.patchState({
        isVirtualActive: this.vtmMode === 'virtual',
        virtualLossesCount: this.vtmConsecVirtualLosses,
      });
    } else {
      if (!won && this.vtmConfig.continuousSwitch) {
        this.vtmConsecVirtualLosses = 0;
        this.vtmMode = 'real';
      } else if (!won && this.vtmConfig.lossesAfterRealLoss > 0) {
        this.vtmConsecVirtualLosses = 0;
        this.vtmMode = 'virtual';
        this.addJournal(
          'warn',
          `Real loss detected — returning to Virtual Trade Manager (${this.vtmConfig.lossesAfterRealLoss} losses required).`
        );
      } else if (this.vtmConfig.virtualLossesTarget > 0 && !this.vtmConfig.continuousSwitch) {
        this.vtmRealTradesRemaining = Math.max(0, this.vtmRealTradesRemaining - 1);
        if (this.vtmRealTradesRemaining === 0 && !won) {
          this.vtmMode = 'virtual';
          this.vtmConsecVirtualLosses = 0;
        }
      }
      this.patchState({
        isVirtualActive: this.vtmMode === 'virtual',
        virtualLossesCount: this.vtmConsecVirtualLosses,
      });
    }
  }

  private async executeTradeInternal(params: {
    contractType: string;
    contractType2?: string;
    prediction?: number | string;
    prediction2?: number | string;
    barrier?: string | number;
    barrier2?: string | number;
    strategyName?: string;
  }): Promise<void> {
    if (this.stopFlag) return;
    this.cycleExecutedTrade = true;

    const isVirtual = this.shouldExecuteVirtually();
    const stake = Number(this.currentStake || this.baseStake || 1);
    const activeTP =
      params.contractType.toUpperCase() === 'ACCU' && this.accuTakeProfit > 0
        ? this.accuTakeProfit
        : this.multTakeProfit > 0
        ? this.multTakeProfit
        : undefined;

    const pred =
      params.prediction !== undefined ? params.prediction : this.prediction;
    const pred2 =
      params.prediction2 !== undefined ? params.prediction2 : this.prediction2;
    const effBarrier =
      params.barrier !== undefined && params.barrier !== ''
        ? params.barrier
        : this.barrier;

    const nowMs = Date.now();
    const ts = new Date(nowMs).toLocaleTimeString();
    const pendingIds: string[] = [];
    const pendingRows: BuilderTradeRecord[] = [];
    const batchId = params.contractType2
      ? `batch-${nowMs}-${Math.random().toString(36).slice(2, 6)}`
      : undefined;

    if (params.contractType2 && batchId) {
      const id1 = `${batchId}-0`;
      const id2 = `${batchId}-1`;
      pendingIds.push(id1, id2);
      pendingRows.push(
        {
          id: id1,
          batchId,
          legIndex: 0,
          contractId: `PENDING-${id1}`,
          timestamp: ts,
          createdAt: nowMs,
          referenceId: 'Pending...',
          buyPrice: stake,
          sellPrice: 0,
          profit: 0,
          contractType: params.contractType,
          barrier: effBarrier,
          status: 'pending',
          isVirtual,
          symbol: this.symbol,
        },
        {
          id: id2,
          batchId,
          legIndex: 1,
          contractId: `PENDING-${id2}`,
          timestamp: ts,
          createdAt: nowMs,
          referenceId: 'Pending...',
          buyPrice: stake,
          sellPrice: 0,
          profit: 0,
          contractType: params.contractType2,
          barrier: params.barrier2,
          status: 'pending',
          isVirtual,
          symbol: this.symbol,
        }
      );
    } else {
      const pid = `pending-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
      pendingIds.push(pid);
      pendingRows.push({
        id: pid,
        contractId: `PENDING-${pid}`,
        timestamp: ts,
        createdAt: nowMs,
        referenceId: 'Pending...',
        buyPrice: stake,
        sellPrice: 0,
        profit: 0,
        contractType: params.contractType,
        barrier: effBarrier,
        status: 'pending',
        isVirtual,
        symbol: this.symbol,
      });
    }

    this.patchState({
      botStatus: isVirtual ? 'Virtual Phase: Executing' : 'Attempting to Buy',
      progress: 45,
      isVirtualActive: isVirtual,
      hasActiveContract: true,
      trades: [...pendingRows, ...this.state.trades].slice(0, 300),
    });

    const removePendingRows = () => {
      if (pendingIds.length === 0) return;
      const pendingSet = new Set(pendingIds);
      this.patchState({
        hasActiveContract: false,
        trades: this.state.trades.filter((t) => !(t.status === 'pending' && pendingSet.has(t.id))),
      });
    };

    try {
      // Non-blocking path if DURING_PURCHASE blocks are attached on single contracts
      if (this.hasDuringPurchaseFn && this.duringPurchaseFn && !params.contractType2) {
        const buyRes = await fetch('/api/bot-builder/buy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: this.symbol,
            contractType: params.contractType,
            tradeType: this.tradeType,
            tradeTypeCat: this.tradeTypeCat,
            stake,
            duration: this.duration,
            durationUnit: this.durationUnit,
            prediction: pred,
            barrier: effBarrier,
            barrierType: this.barrierType,
            growthRate: this.growthRate,
            takeProfit: activeTP,
            stopLoss: this.multStopLoss || undefined,
            multiplier: this.multiplier,
            isVirtual,
          }),
        });
        const bought = await buyRes.json();
        if (!buyRes.ok) {
          throw new Error(bought.error || 'Failed to open contract');
        }

        this.activeOpenContract = bought;
        const pid = pendingIds[0];
        this.patchState({
          botStatus: bought.isSold ? 'Settling Contract...' : 'Monitoring Open Contract',
          progress: 65,
          hasActiveContract: true,
          trades: this.state.trades.map((t) =>
            t.id === pid
              ? {
                  ...t,
                  contractId: bought.contractId,
                  referenceId: bought.contractId,
                  buyPrice: Number(bought.buyPrice || stake),
                  entrySpot: bought.entrySpot ?? t.entrySpot,
                  exitSpot: bought.exitSpot ?? t.exitSpot,
                  profit: Number(bought.profit ?? 0),
                  sellPrice: Number(bought.sellPrice ?? 0),
                }
              : t
          ),
        });

        const pollStart = Date.now();
        while (!this.stopFlag && !this.activeOpenContract?.isSold && Date.now() - pollStart < 120_000) {
          await this.duringPurchaseFn();
          if (this.activeOpenContract?.isSold) {
            break;
          }
          await new Promise((r) => setTimeout(r, 450));
          const statusRes = await fetch(
            `/api/bot-builder/contract/${encodeURIComponent(bought.contractId)}`
          );
          if (statusRes.ok) {
            const st = await statusRes.json();
            this.activeOpenContract = {
              ...bought,
              ...st,
            };
            this.patchState({
              trades: this.state.trades.map((t) =>
                t.id === pid
                  ? {
                      ...t,
                      entrySpot: st.entrySpot ?? t.entrySpot,
                      exitSpot: st.exitSpot ?? t.exitSpot,
                      profit: Number(st.profit ?? t.profit),
                      sellPrice: Number(st.sellPrice ?? t.sellPrice),
                    }
                  : t
              ),
            });
            if (st.isSold) {
              break;
            }
          }
        }

        const finalStatus = this.activeOpenContract || bought;
        const profit = Number(finalStatus.profit ?? 0);
        const won = profit > 0;
        const buyPrice = Number(bought.buyPrice || stake);
        const payout = won ? Number((buyPrice + profit).toFixed(2)) : 0;
        this.recordTradeSettlement({
          won,
          profit,
          stake: buyPrice,
          payout,
          contractIds: [bought.contractId],
          isVirtual,
          entrySpot: finalStatus.entrySpot,
          exitSpot: finalStatus.exitSpot,
          contractType: params.contractType,
          barrier1: effBarrier,
          pendingIds,
          batchId,
        });
        this.activeOpenContract = null;
        return;
      }

      // Standard single or dual blocking execution
      const res = await fetch('/api/bot-builder/trade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: this.symbol,
          contractType: params.contractType,
          contractType2: params.contractType2,
          tradeType: this.tradeType,
          tradeTypeCat: this.tradeTypeCat,
          stake,
          duration: this.duration,
          durationUnit: this.durationUnit,
          prediction: pred,
          prediction2: pred2,
          barrier: effBarrier,
          barrier2: params.barrier2,
          barrierType: this.barrierType,
          growthRate: this.growthRate,
          takeProfit: activeTP,
          stopLoss: this.multStopLoss || undefined,
          multiplier: this.multiplier,
          isVirtual,
          strategyName: params.strategyName,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.error || 'Trade execution failed');
      }

      this.recordTradeSettlement({
        won: Boolean(result.won),
        profit: Number(result.profit || 0),
        stake: Number(result.stake || stake),
        payout: Number(result.payout || 0),
        contractIds: Array.isArray(result.contractIds) ? result.contractIds : [],
        isVirtual: Boolean(result.isVirtual),
        entrySpot: result.entrySpot,
        exitSpot: result.exitSpot,
        contractType: params.contractType,
        contractType2: params.contractType2,
        barrier1: effBarrier,
        barrier2: params.barrier2,
        legs: result.legs,
        pendingIds,
        batchId,
      });
    } catch (err) {
      this.activeOpenContract = null;
      removePendingRows();
      throw err;
    }
  }

  private recordTradeSettlement(data: {
    won: boolean;
    profit: number;
    stake: number;
    payout: number;
    contractIds: string[];
    isVirtual: boolean;
    entrySpot?: number;
    exitSpot?: number;
    contractType: string;
    contractType2?: string;
    barrier1?: string | number;
    barrier2?: string | number;
    legs?: number[];
    pendingIds?: string[];
    batchId?: string;
  }) {
    const cid = data.contractIds[0] || `CTR-${Date.now()}`;
    const sellPrice = data.won ? data.payout : 0;
    const profit = Number(data.profit.toFixed(2));
    const displayContractType = data.contractType2
      ? `${data.contractType}/${data.contractType2}`
      : data.contractType;

    this.lastContractResult = {
      won: data.won,
      profit,
      payout: data.payout,
      buyPrice: data.stake,
      sellPrice,
      contractId: cid,
      contractType: displayContractType,
      entrySpot: data.entrySpot,
      exitSpot: data.exitSpot,
      barrier: data.barrier1 || this.barrier || this.prediction,
      legs: data.legs,
    };

    const nowMs = Date.now();
    const ts = new Date(nowMs).toLocaleTimeString();
    const newRecords: BuilderTradeRecord[] = [];
    if (data.contractType2) {
      const batchId =
        data.batchId || `batch-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const halfStake = Number((data.stake / 2).toFixed(2));
      const p1 = Number((data.legs?.[0] ?? profit / 2).toFixed(2));
      const p2 = Number((data.legs?.[1] ?? profit - p1).toFixed(2));
      newRecords.push(
        {
          id: data.pendingIds?.[0] || `${batchId}-0`,
          batchId,
          legIndex: 0,
          contractId: data.contractIds[0] || `${cid}-1`,
          timestamp: ts,
          createdAt: nowMs,
          referenceId: data.contractIds[0] || `${cid}-1`,
          buyPrice: halfStake,
          sellPrice: p1 > 0 ? Number((halfStake + p1).toFixed(2)) : 0,
          profit: p1,
          contractType: data.contractType,
          entrySpot: data.entrySpot,
          exitSpot: data.exitSpot,
          barrier: data.barrier1,
          status: p1 >= 0 ? 'won' : 'lost',
          isVirtual: data.isVirtual,
          symbol: this.symbol,
        },
        {
          id: data.pendingIds?.[1] || `${batchId}-1`,
          batchId,
          legIndex: 1,
          contractId: data.contractIds[1] || `${cid}-2`,
          timestamp: ts,
          createdAt: nowMs,
          referenceId: data.contractIds[1] || `${cid}-2`,
          buyPrice: halfStake,
          sellPrice: p2 > 0 ? Number((halfStake + p2).toFixed(2)) : 0,
          profit: p2,
          contractType: data.contractType2,
          entrySpot: data.entrySpot,
          exitSpot: data.exitSpot,
          barrier: data.barrier2,
          status: p2 >= 0 ? 'won' : 'lost',
          isVirtual: data.isVirtual,
          symbol: this.symbol,
        }
      );
    } else {
      newRecords.push({
        id: data.pendingIds?.[0] || `${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
        contractId: cid,
        timestamp: ts,
        createdAt: nowMs,
        referenceId: data.contractIds.join(', ') || cid,
        buyPrice: data.stake,
        sellPrice,
        profit,
        contractType: data.contractType,
        entrySpot: data.entrySpot,
        exitSpot: data.exitSpot,
        barrier: data.barrier1,
        status: data.won ? 'won' : 'lost',
        isVirtual: data.isVirtual,
        symbol: this.symbol,
      });
    }

    if (data.won) {
      this.consecutiveLosses = 0;
    } else {
      this.consecutiveLosses += 1;
    }

    if (this.autoStakeConfig.enabled && !data.isVirtual) {
      const minFloor = Math.max(0.35, Number(this.autoStakeConfig.fallback) || this.baseStake);
      if (data.won) {
        this.currentStake = Math.max(minFloor, this.baseStake);
      } else {
        this.currentStake = Number(
          Math.max(
            minFloor,
            this.currentStake * Math.max(1, this.autoStakeConfig.martingale)
          ).toFixed(2)
        );
      }
    }

    this.advanceVirtualManagerAfterTrade(data.isVirtual, data.won);

    const prevStats = this.state.stats;
    const nextStats: BuilderStats = data.isVirtual
      ? { ...prevStats }
      : {
          totalStake: Number((prevStats.totalStake + data.stake).toFixed(2)),
          totalPayout: Number((prevStats.totalPayout + data.payout).toFixed(2)),
          noOfRuns: prevStats.noOfRuns + 1,
          contractsWon: prevStats.contractsWon + (data.won ? 1 : 0),
          contractsLost: prevStats.contractsLost + (data.won ? 0 : 1),
          totalProfit: Number((prevStats.totalProfit + profit).toFixed(2)),
        };

    const pendingSet = new Set(data.pendingIds || []);
    const remainingTrades = this.state.trades.filter((t) => !pendingSet.has(t.id));

    this.patchState({
      stats: nextStats,
      trades: [...newRecords, ...remainingTrades].slice(0, 300),
      totalTradesCount: data.isVirtual
        ? this.state.totalTradesCount
        : this.state.totalTradesCount + 1,
      currentProfit: nextStats.totalProfit,
      hasActiveContract: false,
      progress: 100,
      botStatus: data.isVirtual
        ? `Virtual ${data.won ? 'Win' : 'Loss'}: ${profit >= 0 ? '+' : ''}${profit.toFixed(2)}`
        : `Settled ${data.won ? 'Won' : 'Lost'}: ${profit >= 0 ? '+' : ''}${profit.toFixed(2)}`,
    });

    this.addJournal(
      data.won ? 'success' : 'error',
      `${data.isVirtual ? '[VIRTUAL] ' : ''}${displayContractType} on ${this.symbol} • Stake $${data.stake.toFixed(2)} • ${data.won ? 'WON' : 'LOST'} ${profit >= 0 ? '+' : ''}$${profit.toFixed(2)}`
    );

    if (!data.isVirtual && this.onBalanceRefresh) {
      this.onBalanceRefresh();
    }
  }

  getBotInterface() {
    const self = this;
    return {
      // Market / Trade Parameters
      setMarket: (v: string, submarket?: string, symbol?: string) => {
        self.market = String(v || 'synthetic_index');
        if (submarket) self.submarket = String(submarket);
        if (symbol) {
          self.symbol = String(symbol);
          self.patchState({ currentSymbol: self.symbol });
          void self.ensureTicks();
        }
      },
      setSubmarket: (v: string) => {
        self.submarket = String(v || 'random_index');
      },
      setSymbol: (v: string) => {
        const nextSym = String(v || '1HZ10V');
        if (self.symbol !== nextSym) {
          self.symbol = nextSym;
          self.patchState({ currentSymbol: nextSym });
          void self.ensureTicks();
        }
      },
      setTradeTypeCategory: (v: string) => {
        self.tradeTypeCat = String(v || 'digits');
      },
      setTradeType: (v: string, secondType?: string) => {
        if (secondType !== undefined) {
          self.tradeTypeCat = String(v || 'digits');
          self.tradeType = String(secondType || 'matchdiff');
        } else {
          self.tradeType = String(v || 'matchdiff');
        }
      },
      setContractType: (v: string) => {
        self.contractType = String(v || 'both');
      },
      setCandleInterval: (v: number | string) => {
        self.candleInterval = Number(v) || 60;
      },
      setRestartOnError: (v: boolean) => {
        self.restartOnError = Boolean(v);
      },
      setRestartBuySell: (v: boolean) => {
        self.restartBuySell = Boolean(v);
      },
      switchMarket: (v: string) => {
        const next = String(v || self.symbol);
        self.symbol = next;
        self.patchState({ currentSymbol: next });
        void self.ensureTicks();
        self.addJournal('info', `Switched active market to ${next}`);
      },
      scanAndSelectBestVolatilityMarket: async (criterion: string, autoSwitch: boolean) => {
        let bestSym = self.symbol;
        let bestScore = -1;
        for (const sym of ALL_VOLATILITY_SYMBOLS) {
          const list = getStoredTicksForMarket(sym);
          if (list.length < 10) continue;
          const prices = list.map((t) => t.quote);
          const digits = list.map((t) => t.lastDigit);
          let score = 50;
          if (criterion === 'DIFFERS' || criterion === 'statistical_edge' || criterion === 'coldest_digit') {
            const sig = computeDiffersSignal(digits, sym);
            score = criterion === 'coldest_digit' ? Math.max(0, 100 - sig.pct * 4) : sig.confidence;
          } else if (criterion === 'ACCUMULATOR') {
            score = computeAccumulatorSignal(prices, digits, sym).confidence;
          } else if (criterion === 'LOW_VOLATILITY' || criterion === 'CALM_NOISE') {
            const noise = computeAccuNoiseSignal(prices, sym);
            score = Math.max(0, 100 - noise.metrics.noiseScore);
          } else if (criterion === 'OVER_UNDER' || criterion === 'pattern_alignment') {
            score = Math.max(
              computeOverUnderSignal(digits, sym, 4, 4).confidence,
              computeDiffersSignal(digits, sym).confidence
            );
          } else if (criterion === 'dominant_digit') {
            score = computeMatchSignal(digits).confidence;
          } else {
            score = computeDiffersSignal(digits, sym).confidence;
          }
          if (score > bestScore) {
            bestScore = score;
            bestSym = sym;
          }
        }
        if (autoSwitch && bestSym !== self.symbol) {
          self.symbol = bestSym;
          self.patchState({ currentSymbol: bestSym });
          self.addJournal('info', `Scanner switched market to ${bestSym} (${criterion}: ${bestScore}%)`);
        }
        return bestSym;
      },
      getBestVolatilityMarket: () => {
        let bestSym = self.symbol;
        let bestConf = -1;
        for (const sym of ALL_VOLATILITY_SYMBOLS) {
          const list = getStoredTicksForMarket(sym);
          if (list.length < 5) continue;
          const sig = computeDiffersSignal(
            list.map((t) => t.lastDigit),
            sym
          );
          if (sig.confidence > bestConf) {
            bestConf = sig.confidence;
            bestSym = sym;
          }
        }
        return bestSym;
      },
      rotateVolatilityMarket: (condition: string) => {
        const cond = String(condition || 'on_win').toLowerCase();
        const shouldRotate =
          cond === 'always' ||
          ((cond === 'on_win' || cond === 'win') && Boolean(self.lastContractResult?.won)) ||
          ((cond === 'on_loss' || cond === 'loss') && Boolean(self.lastContractResult && !self.lastContractResult.won));
        if (!shouldRotate) return;
        const idx = ALL_VOLATILITY_SYMBOLS.indexOf(self.symbol);
        const next = ALL_VOLATILITY_SYMBOLS[(idx + 1) % ALL_VOLATILITY_SYMBOLS.length];
        self.symbol = next;
        self.patchState({ currentSymbol: next });
        self.addJournal('info', `Rotated market to ${next} (${condition})`);
      },
      checkDigitPatternSequence: (patternOrCount: string | number) => {
        const digits = self.getDigitsSync();
        if (typeof patternOrCount === 'number' || /^\d+$/.test(String(patternOrCount))) {
          const n = Math.max(1, Math.round(Number(patternOrCount) || 2));
          if (digits.length < n) return false;
          const target = digits[digits.length - 1];
          for (let i = 1; i < n; i++) {
            if (digits[digits.length - 1 - i] !== target) return false;
          }
          return true;
        }
        const pattern = String(patternOrCount || 'differs9_under9_under8');
        if (digits.length < 3) return false;
        const [d1, d2, d3] = digits.slice(-3);
        switch (pattern) {
          case 'differs9_under9_under8':
            return d1 !== 9 && d2 < 9 && d3 < 8;
          case 'differs0_over0_over1':
            return d1 !== 0 && d2 > 0 && d3 > 1;
          case 'even_even_even':
            return d1 % 2 === 0 && d2 % 2 === 0 && d3 % 2 === 0;
          case 'odd_odd_odd':
            return d1 % 2 === 1 && d2 % 2 === 1 && d3 % 2 === 1;
          case 'repeat_digit':
            return d2 === d3;
          case 'ascending':
            return d1 < d2 && d2 < d3;
          case 'descending':
            return d1 > d2 && d2 > d3;
          default:
            return d1 !== d3;
        }
      },
      setEntryArmed: (armed: boolean) => {
        self.entryArmed = Boolean(armed);
      },
      isEntryArmed: () => self.entryArmed,
      setTradeOptions: (opts: {
        durationType?: string;
        duration?: number;
        durationUnit?: string;
        amount?: number;
        prediction?: number | string;
        barrier?: string | number;
        barrierType?: string;
        takeProfit?: number;
        stopLoss?: number;
      }) => {
        if (opts.duration !== undefined) self.duration = Number(opts.duration) || 1;
        if (opts.durationUnit || opts.durationType) {
          self.durationUnit = String(opts.durationUnit || opts.durationType);
        }
        if (opts.amount !== undefined && Number(opts.amount) > 0) {
          const val = Number(opts.amount);
          self.baseStake = val;
          if (!self.autoStakeConfig.enabled || self.state.stats.noOfRuns === 0) {
            self.currentStake = val;
          }
        }
        if (opts.prediction !== undefined) self.prediction = opts.prediction;
        if (opts.barrier !== undefined) self.barrier = opts.barrier;
        if (opts.barrierType) self.barrierType = String(opts.barrierType);
        if (opts.takeProfit !== undefined) self.tpLimit = Number(opts.takeProfit) || 0;
        if (opts.stopLoss !== undefined) self.slLimit = Number(opts.stopLoss) || 0;
      },
      setAccumulatorParams: (opts: { growthRate?: number; amount?: number; takeProfit?: number }) => {
        if (opts.growthRate !== undefined) self.growthRate = Number(opts.growthRate) || 0.02;
        if (opts.amount !== undefined && Number(opts.amount) > 0) {
          self.baseStake = Number(opts.amount);
          self.currentStake = Number(opts.amount);
        }
        if (opts.takeProfit !== undefined) self.accuTakeProfit = Number(opts.takeProfit) || 0;
      },
      setAccumulatorTakeProfit: (pct: number) => {
        const stake = Number(self.currentStake || self.baseStake || 1);
        self.accuTakeProfit = Number(((stake * Math.max(1, Number(pct) || 10)) / 100).toFixed(2));
      },
      getAmount: () => Number(self.currentStake || self.baseStake || 1),
      noOfRuns: (n: number) => {
        self.maxRuns = Math.max(0, Math.round(Number(n) || 0));
        return self.maxRuns;
      },
      setMultiplierParams: (opts: { multiplier?: number; currency?: string; amount?: number }) => {
        if (opts.multiplier !== undefined) self.multiplier = Number(opts.multiplier) || 100;
        if (opts.amount !== undefined && Number(opts.amount) > 0) {
          self.baseStake = Number(opts.amount);
          self.currentStake = Number(opts.amount);
        }
      },
      setMultiplierTakeProfit: (tp: number) => {
        self.multTakeProfit = Number(tp) || 0;
      },
      setMultiplierStopLoss: (sl: number) => {
        self.multStopLoss = Number(sl) || 0;
      },
      setVirtualTradeConfig: (
        cfgOrLosses: Partial<typeof self.vtmConfig> | number,
        real?: number,
        afterRealLoss?: number,
        isSeq?: boolean,
        stepsArray?: Array<{ count: number; type: string }>,
        isContinuous?: boolean,
        tickLossConfig?: { enabled?: boolean; countedLosses?: number; tickWindow?: number; lastTradeResult?: string }
      ) => {
        if (typeof cfgOrLosses === 'object' && cfgOrLosses !== null) {
          self.vtmConfig = { ...self.vtmConfig, ...cfgOrLosses };
        } else {
          self.vtmConfig = {
            ...self.vtmConfig,
            virtualLossesTarget: Math.max(0, Number(cfgOrLosses) || 0),
            realTradesAllowed: Math.max(1, Number(real) || 1),
            lossesAfterRealLoss: Math.max(0, Number(afterRealLoss) || 0),
            sequenceSwitch: Boolean(isSeq),
            continuousSwitch: Boolean(isContinuous),
            tickLossSwitch: Boolean(tickLossConfig?.enabled),
            tickLossCount: Math.max(1, Number(tickLossConfig?.countedLosses) || 3),
            tickLossWindow: Math.max(1, Number(tickLossConfig?.tickWindow) || 10),
            tickLastResult: String(tickLossConfig?.lastTradeResult || 'loss'),
          };
          if (Array.isArray(stepsArray) && stepsArray.length > 0) {
            self.vtmSeqSteps = stepsArray;
          }
        }
        const wantsVirtual =
          self.vtmConfig.sequenceSwitch ||
          self.vtmConfig.tickLossSwitch ||
          self.vtmConfig.virtualLossesTarget > 0;
        if (wantsVirtual && self.state.stats.noOfRuns === 0 && !self.state.isVirtualActive) {
          self.vtmMode = 'virtual';
          self.patchState({ isVirtualActive: true });
        }
      },
      setAutoStakeConfig: (
        cfgOrMartingale: { martingale?: number; fallback?: number } | number,
        fallback?: number
      ) => {
        if (typeof cfgOrMartingale === 'object' && cfgOrMartingale !== null) {
          self.autoStakeConfig = {
            enabled: true,
            martingale: Number(cfgOrMartingale.martingale) || 2,
            fallback: Number(cfgOrMartingale.fallback) || 0,
          };
        } else {
          self.autoStakeConfig = {
            enabled: true,
            martingale: Number(cfgOrMartingale) || 2,
            fallback: Number(fallback) || 0,
          };
        }
      },

      // Purchase & Execution
      purchase: async (type: string) => {
        await self.executeTradeInternal({ contractType: type || self.contractType || 'CALL' });
      },
      purchaseDual: async (
        t1: string,
        t2: string,
        b1?: string | number | null,
        b2?: string | number | null
      ) => {
        await self.executeTradeInternal({
          contractType: t1,
          contractType2: t2,
          ...(b1 !== undefined && b1 !== null ? { barrier: b1, prediction: b1 } : {}),
          ...(b2 !== undefined && b2 !== null ? { barrier2: b2, prediction2: b2 } : {}),
        });
      },
      purchaseDualWithBarriers: async (
        t1: string,
        b1: string | number,
        t2: string,
        b2: string | number
      ) => {
        await self.executeTradeInternal({
          contractType: t1,
          barrier: b1,
          prediction: b1,
          contractType2: t2,
          barrier2: b2,
          prediction2: b2,
        });
      },
      setPrediction: (p: number | string) => {
        self.prediction = Number(p);
      },
      setPredictionDual: (p1: number | string, p2: number | string) => {
        self.prediction = Number(p1);
        self.prediction2 = Number(p2);
      },
      setBarrier: (b: string | number, barrierType?: string) => {
        self.barrier = b;
        if (barrierType) self.barrierType = barrierType;
      },
      tradeAgain: (again: boolean = true) => {
        self.shouldTradeAgain = Boolean(again);
      },
      stop: () => {
        self.stopFlag = true;
        self.shouldTradeAgain = false;
      },

      // Sell & Contract status
      checkSell: () => Boolean(self.activeOpenContract && self.activeOpenContract.isValidToSell && !self.activeOpenContract.isSold),
      sellAtMarket: async () => {
        if (!self.activeOpenContract || self.activeOpenContract.isSold) return;
        const cid = self.activeOpenContract.contractId;
        const res = await fetch('/api/bot-builder/sell', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contractId: cid }),
        });
        const data = await res.json();
        if (res.ok && self.activeOpenContract) {
          self.activeOpenContract.isSold = true;
          self.activeOpenContract.sellPrice = Number(data.soldPrice ?? 0);
          self.activeOpenContract.profit = Number(data.profit ?? 0);
          self.addJournal('info', `Sold contract ${cid} at market (${data.profit >= 0 ? '+' : ''}$${Number(data.profit).toFixed(2)})`);
        }
      },
      isPurchasing: () => Boolean(self.activeOpenContract && !self.activeOpenContract.isSold),
      isClosed: () => Boolean(!self.activeOpenContract || self.activeOpenContract.isSold),
      checkResult: (res: 'win' | 'loss' | 'stalled') => {
        if (!self.lastContractResult) return false;
        if (res === 'stalled') return false;
        return res === 'win' ? self.lastContractResult.won : !self.lastContractResult.won;
      },

      // Analysis & Ticks
      getLastTick: () => {
        const ticks = self.getTicksSync();
        return ticks.length > 0 ? ticks[ticks.length - 1] : 0;
      },
      getLastDigit: () => {
        const digits = self.getDigitsSync();
        return digits.length > 0 ? digits[digits.length - 1] : 0;
      },
      getLastDigitList: () => self.getDigitsSync(),
      getConsecutiveDigit: (count: number) => {
        const digits = self.getDigitsSync();
        const n = Math.max(1, Math.round(Number(count) || 2));
        if (digits.length < n) return -1;
        const target = digits[digits.length - 1];
        for (let i = 1; i < n; i++) {
          if (digits[digits.length - 1 - i] !== target) return -1;
        }
        return target;
      },
      getLeastDigit: () => {
        const digits = self.getDigitsSync();
        if (digits.length === 0) return 0;
        const counts = new Array(10).fill(0);
        for (const d of digits) {
          if (d >= 0 && d <= 9) counts[d]++;
        }
        let minIdx = 0;
        for (let i = 1; i <= 9; i++) {
          if (counts[i] < counts[minIdx]) minIdx = i;
        }
        return minIdx;
      },
      getLeastFrequentDigit: () => {
        return computeDiffersSignal(self.getDigitsSync(), self.symbol).prediction;
      },
      getMostFrequentDigit: () => {
        return computeMatchSignal(self.getDigitsSync()).prediction;
      },
      getDigitSignalPattern: (signalType: string = 'DIFFERS') => {
        const digits = self.getDigitsSync();
        const prices = self.getTicksSync();
        if (signalType === 'MOST_FREQUENT') return computeMatchSignal(digits).prediction;
        if (signalType === 'LEAST_FREQUENT') return computeDiffersSignal(digits, self.symbol).prediction;
        if (signalType === 'OVER_4') {
          const ou = computeOverUnderSignal(digits, self.symbol, 4, 4);
          return ou.overPct > ou.underPct;
        }
        if (signalType === 'UNDER_5') {
          const ou = computeOverUnderSignal(digits, self.symbol, 5, 5);
          return ou.underPct > ou.overPct;
        }
        if (signalType === 'EVEN') {
          const ev = digits.filter((d) => d % 2 === 0).length;
          return ev >= digits.length / 2;
        }
        if (signalType === 'ODD') {
          const od = digits.filter((d) => d % 2 === 1).length;
          return od > digits.length / 2;
        }
        if (signalType === 'ACCU_CALM') {
          return computeAccuNoiseSignal(prices, self.symbol).signal === 'BUY_ACCU';
        }
        return computeDiffersSignal(digits, self.symbol).prediction;
      },
      getRiseFallSignal: () => {
        const prices = self.getTicksSync();
        if (prices.length < 5) return 'NEUTRAL';
        const ema5 = calculateEMA(prices, 5);
        const ema14 = calculateEMA(prices, 14);
        const rsi = calculateRSI(prices, 14);
        const last5 = ema5[ema5.length - 1] ?? 0;
        const last14 = ema14[ema14.length - 1] ?? 0;
        if (last5 > last14 && rsi > 52) return 'RISE';
        if (last5 < last14 && rsi < 48) return 'FALL';
        return 'NEUTRAL';
      },
      getEvenOddSignal: () => {
        const digits = self.getDigitsSync().slice(-60);
        if (digits.length < 10) return 'NEUTRAL';
        const evenCount = digits.filter((d) => d % 2 === 0).length;
        const pct = (evenCount / digits.length) * 100;
        if (pct >= 55) return 'EVEN';
        if (pct <= 45) return 'ODD';
        return 'NEUTRAL';
      },
      getOverUnderSignal: (barrierOver: number = 4, barrierUnder: number = 4) => {
        return computeOverUnderSignal(
          self.getDigitsSync(),
          self.symbol,
          Number(barrierOver),
          Number(barrierUnder)
        ).direction;
      },
      getDifferSignal: () => computeDiffersSignal(self.getDigitsSync(), self.symbol).prediction,
      getAccumulatorSignal: () =>
        computeAccumulatorSignal(self.getTicksSync(), self.getDigitsSync(), self.symbol).action,
      getAccuNoiseSignal: () => computeAccuNoiseSignal(self.getTicksSync(), self.symbol).signal,
      getMatchSignal: () => computeMatchSignal(self.getDigitsSync()).prediction,
      getTicks: () => self.getTicksSync(),
      getOHLC: (_gran?: number, _index?: number) => {
        return self.buildOhlcFallbackFromTicks();
      },
      getOHLCFromSource: (source: string | number, index?: number) => {
        const candles = self.buildOhlcFallbackFromTicks();
        const idx = Math.max(1, Number(index ?? 1));
        const c = candles[Math.max(0, candles.length - idx)];
        if (!c) return { open: 0, high: 0, low: 0, close: 0, epoch: 0 };
        const s = String(source).toLowerCase();
        if (s === 'ticks' || s === 'candles') return c;
        if (s === 'open' || s === '0') return c.open;
        if (s === 'high' || s === '1') return c.high;
        if (s === 'low' || s === '2') return c.low;
        return c.close;
      },
      readOHLC: (arg1: any, arg2?: any) => {
        const list = self.buildOhlcFallbackFromTicks();
        const field = typeof arg1 === 'string' ? arg1 : typeof arg2 === 'string' ? arg2 : 'close';
        const rawObj = typeof arg1 === 'object' && arg1 !== null ? arg1 : typeof arg2 === 'object' && arg2 !== null ? arg2 : list[list.length - 1];
        if (!rawObj) return 0;
        const key = String(field || 'close').toLowerCase();
        return Number(rawObj[key] ?? rawObj.close ?? 0);
      },
      readOHLCObj: (arg1: any, arg2?: any) => {
        const field = typeof arg1 === 'string' ? arg1 : typeof arg2 === 'string' ? arg2 : 'close';
        const obj = typeof arg1 === 'object' && arg1 !== null ? arg1 : arg2;
        if (!obj) return 0;
        return Number(obj[String(field || 'close').toLowerCase()] ?? obj.close ?? 0);
      },
      getOHLCValuesInList: (ohlcList: any[], field: string) => {
        const list = Array.isArray(ohlcList) && ohlcList.length > 0 ? ohlcList : self.buildOhlcFallbackFromTicks();
        const key = String(field || 'close').toLowerCase();
        return list.map((c: any) => Number(c?.[key] ?? c?.close ?? 0));
      },
      isCandleBlack: (ohlcItem: any) => {
        const list = self.buildOhlcFallbackFromTicks();
        const obj =
          typeof ohlcItem === 'object' && ohlcItem !== null
            ? ohlcItem
            : list[list.length - 1];
        if (!obj) return false;
        return Number(obj.close) < Number(obj.open);
      },
      checkDirection: (dir: string) => {
        const ticks = self.getTicksSync();
        if (ticks.length < 2) return false;
        const prev = ticks[ticks.length - 2];
        const cur = ticks[ticks.length - 1];
        if (dir === 'rise') return cur > prev;
        if (dir === 'fall') return cur < prev;
        return cur === prev;
      },
      getDirection: () => {
        const ticks = self.getTicksSync();
        if (ticks.length < 2) return 'flat';
        const prev = ticks[ticks.length - 2];
        const cur = ticks[ticks.length - 1];
        if (cur > prev) return 'rise';
        if (cur < prev) return 'fall';
        return 'flat';
      },

      // Account & Stats readouts
      getBalance: (format?: string) => {
        const bal = Number(self.state.balance || 0);
        if (format === 'STR') return `${bal.toFixed(2)} ${self.state.currency}`;
        return bal;
      },
      getTotalProfit: () => Number(self.state.stats.totalProfit || 0),
      getTotalRuns: () => Number(self.state.stats.noOfRuns || 0),
      getTotalWin: () => Number(self.state.stats.contractsWon || 0),
      getTotalLoss: () => Number(self.state.stats.contractsLost || 0),
      getConsecutiveLosses: () => self.consecutiveLosses,
      getVirtualMode: () => self.vtmMode,
      getPayout: async (type?: string) => {
        try {
          const res = await fetch('/api/bot-builder/proposal', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              symbol: self.symbol,
              contractType: type || self.contractType || 'CALL',
              tradeType: self.tradeType,
              tradeTypeCat: self.tradeTypeCat,
              stake: self.currentStake || self.baseStake || 1,
              duration: self.duration,
              durationUnit: self.durationUnit,
              prediction: self.prediction,
              barrier: self.barrier,
              barrierType: self.barrierType,
              growthRate: self.growthRate,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            return Number(data.payout ?? 0);
          }
        } catch {
          // fallback estimate
        }
        return Number(((self.currentStake || 1) * 1.95).toFixed(2));
      },
      getSellPrice: () => Number(self.activeOpenContract?.sellPrice ?? self.lastContractResult?.sellPrice ?? 0),
      getAskPrice: () => Number(self.activeOpenContract?.askPrice ?? self.currentStake ?? 0),
      getMainAccount: () => self.state.loginId || (self.state.accountType === 'REAL' ? 'REAL' : 'DEMO'),
      getStat: (idx?: number | string) => {
        const i = Number(idx ?? 4);
        switch (i) {
          case 1:
            return self.state.stats.noOfRuns;
          case 2:
            return self.state.stats.contractsWon;
          case 3:
            return self.state.stats.contractsLost;
          case 4:
            return self.state.stats.totalProfit;
          case 5:
            return self.state.stats.totalStake;
          case 6:
            return self.state.stats.totalPayout;
          default:
            return self.state.stats.totalProfit;
        }
      },
      getStatList: () => ({
        noOfRuns: self.state.stats.noOfRuns,
        contractsWon: self.state.stats.contractsWon,
        contractsLost: self.state.stats.contractsLost,
        totalProfit: self.state.stats.totalProfit,
        totalStake: self.state.stats.totalStake,
        totalPayout: self.state.stats.totalPayout,
      }),
      readDetail: (index: number | string) => {
        const r = self.lastContractResult;
        const key = String(index || 'profit');
        if (!r) return key === '4' || key === 'profit' || key === 'payout' || key === 'purchase_price' ? 0 : '';
        switch (key) {
          case '1':
            return r.contractId;
          case '2':
          case 'purchase_price':
            return r.buyPrice;
          case '3':
          case 'payout':
            return r.payout;
          case '4':
          case 'profit':
            return r.profit;
          case '5':
          case 'contract_type':
            return r.contractType;
          case '6':
          case 'entry_tick':
            return r.entrySpot ?? '';
          case '7':
            return '';
          case '8':
          case 'exit_tick':
            return r.exitSpot ?? '';
          case '9':
            return '';
          case '10':
          case 'barrier':
            return r.barrier ?? '';
          case '11':
          case 'result':
            return r.won ? 'win' : 'loss';
          default:
            return r.profit;
        }
      },

      // Technical Indicators
      sma: (inputOrOpts: any, maybePeriod?: number) => {
        const opts = !Array.isArray(inputOrOpts) && typeof inputOrOpts === 'object' ? inputOrOpts : null;
        const list = opts?.inputList?.length > 0 ? opts.inputList : Array.isArray(inputOrOpts) && inputOrOpts.length > 0 ? inputOrOpts : self.getTicksSync();
        const p = Math.max(1, Math.round(Number(opts?.period ?? maybePeriod) || 14));
        if (list.length === 0) return 0;
        const slice = list.slice(-p);
        return slice.reduce((a: number, b: number) => a + Number(b || 0), 0) / slice.length;
      },
      smaArray: (inputOrOpts: any, maybePeriod?: number) => {
        const opts = !Array.isArray(inputOrOpts) && typeof inputOrOpts === 'object' ? inputOrOpts : null;
        const list = opts?.inputList?.length > 0 ? opts.inputList : Array.isArray(inputOrOpts) && inputOrOpts.length > 0 ? inputOrOpts : self.getTicksSync();
        const p = Math.max(1, Math.round(Number(opts?.period ?? maybePeriod) || 14));
        const out: number[] = [];
        for (let i = 0; i < list.length; i++) {
          const slice = list.slice(Math.max(0, i - p + 1), i + 1);
          out.push(slice.reduce((a: number, b: number) => a + Number(b || 0), 0) / slice.length);
        }
        return out;
      },
      ema: (inputOrOpts: any, maybePeriod?: number) => {
        const opts = !Array.isArray(inputOrOpts) && typeof inputOrOpts === 'object' ? inputOrOpts : null;
        const list = opts?.inputList?.length > 0 ? opts.inputList : Array.isArray(inputOrOpts) && inputOrOpts.length > 0 ? inputOrOpts : self.getTicksSync();
        const arr = calculateEMA(list, Math.max(1, Math.round(Number(opts?.period ?? maybePeriod) || 14)));
        return arr.length > 0 ? arr[arr.length - 1] : 0;
      },
      emaArray: (inputOrOpts: any, maybePeriod?: number) => {
        const opts = !Array.isArray(inputOrOpts) && typeof inputOrOpts === 'object' ? inputOrOpts : null;
        const list = opts?.inputList?.length > 0 ? opts.inputList : Array.isArray(inputOrOpts) && inputOrOpts.length > 0 ? inputOrOpts : self.getTicksSync();
        return calculateEMA(list, Math.max(1, Math.round(Number(opts?.period ?? maybePeriod) || 14)));
      },
      bb: (input: number[], periodOrField: number | string, stdOrPeriod: number, fieldOrStdUp?: string | number) => {
        const list = Array.isArray(input) && input.length > 0 ? input : self.getTicksSync();
        const p = Math.max(1, Math.round(Number(typeof periodOrField === 'number' ? periodOrField : stdOrPeriod) || 20));
        const mUp = Number(typeof periodOrField === 'number' ? stdOrPeriod : fieldOrStdUp) || 2;
        const bands = calculateBollingerBands(list, p, mUp);
        const f = String(typeof periodOrField === 'number' ? fieldOrStdUp ?? '0' : periodOrField).toLowerCase();
        if (f === '1' || f === 'middle') return bands.middle;
        if (f === '2' || f === 'lower') return bands.lower;
        return bands.upper;
      },
      bbArray: (inputOrOpts: any, fieldOrResult?: string | number, period?: number, stdUp?: number, stdDown?: number) => {
        const opts = !Array.isArray(inputOrOpts) && typeof inputOrOpts === 'object' ? inputOrOpts : null;
        const list: number[] =
          opts?.inputList?.length > 0
            ? opts.inputList
            : Array.isArray(inputOrOpts) && inputOrOpts.length > 0
            ? inputOrOpts
            : self.getTicksSync();
        const p = Math.max(1, Math.round(Number(opts?.period ?? period) || 20));
        const mUp = Number(opts?.stdDevUp ?? stdUp ?? 2) || 2;
        const mDown = Number(opts?.stdDevDown ?? stdDown ?? mUp) || mUp;
        const f = String(fieldOrResult ?? '0').toLowerCase();
        const out: number[] = [];
        for (let i = 0; i < list.length; i++) {
          const b = calculateBollingerBands(list.slice(0, i + 1), p, mUp);
          if (f === '1' || f === 'middle') out.push(b.middle);
          else if (f === '2' || f === 'lower') out.push(b.middle - mDown * b.stdDev);
          else out.push(b.upper);
        }
        return out;
      },
      rsi: (inputOrOpts: any, maybePeriod?: number) => {
        if (inputOrOpts && !Array.isArray(inputOrOpts) && typeof inputOrOpts === 'object') {
          const list = Array.isArray(inputOrOpts.inputList) && inputOrOpts.inputList.length > 0
            ? inputOrOpts.inputList
            : self.getTicksSync();
          const p = Math.max(2, Math.round(Number(inputOrOpts.period) || 14));
          return calculateRSI(list, p);
        }
        const list = Array.isArray(inputOrOpts) && inputOrOpts.length > 0 ? inputOrOpts : self.getTicksSync();
        return calculateRSI(list, Math.max(2, Math.round(Number(maybePeriod) || 14)));
      },
      rsiArray: (inputOrOpts: any, maybePeriod?: number) => {
        const opts = !Array.isArray(inputOrOpts) && typeof inputOrOpts === 'object' ? inputOrOpts : null;
        const list: number[] =
          opts?.inputList?.length > 0
            ? opts.inputList
            : Array.isArray(inputOrOpts) && inputOrOpts.length > 0
            ? inputOrOpts
            : self.getTicksSync();
        const p = Math.max(2, Math.round(Number(opts?.period ?? maybePeriod) || 14));
        const out: number[] = [];
        for (let i = 0; i < list.length; i++) {
          out.push(calculateRSI(list.slice(0, i + 1), p));
        }
        return out;
      },
      macdArray: (inputOrOpts: any, field?: string | number, fast?: number, slow?: number, signal?: number) => {
        const opts = !Array.isArray(inputOrOpts) && typeof inputOrOpts === 'object' ? inputOrOpts : null;
        const list: number[] =
          opts?.inputList?.length > 0
            ? opts.inputList
            : Array.isArray(inputOrOpts) && inputOrOpts.length > 0
            ? inputOrOpts
            : self.getTicksSync();
        const fP = Math.max(1, Number(opts?.fastPeriod ?? opts?.fastEmaPeriod ?? fast) || 12);
        const sP = Math.max(1, Number(opts?.slowPeriod ?? opts?.slowEmaPeriod ?? slow) || 26);
        const sigP = Math.max(1, Number(opts?.signalPeriod ?? opts?.signalEmaPeriod ?? signal) || 9);
        const fastArr = calculateEMA(list, fP);
        const slowArr = calculateEMA(list, sP);
        const macdLine = fastArr.map((v, idx) => v - (slowArr[idx] ?? v));
        const signalLine = calculateEMA(macdLine, sigP);
        const fld = String(opts?.field ?? field ?? '0');
        if (fld === '1' || fld.toLowerCase() === 'signal') return signalLine;
        if (fld === '2' || fld.toLowerCase() === 'histogram') {
          return macdLine.map((v, idx) => v - (signalLine[idx] ?? v));
        }
        return macdLine;
      },

      // Notifications, Utilities & Timing
      notify: (type: string, message: string, _sound?: string) => {
        const level =
          type === 'error'
            ? 'error'
            : type === 'warn'
            ? 'warn'
            : type === 'success'
            ? 'success'
            : 'info';
        self.addJournal(level, String(message ?? ''));
      },
      notifyTelegram: (_token: string, _chatId: string, message: string) => {
        self.addJournal('info', `[Telegram Notice] ${String(message ?? '')}`);
      },
      print: (message: string) => {
        const txt = String(message ?? '');
        self.addJournal('info', txt);
        self.emit('print', txt);
      },
      promptUser: async (type: string, msg: string) => {
        const question = String(msg || 'Enter value:');
        if (self.promptHandler) {
          const val = await self.promptHandler('Bot Input', question);
          return type === 'NUMBER' ? Number(val) || 0 : val;
        }
        return type === 'NUMBER' ? 0 : '';
      },
      sleep: async (ms: number) => {
        const waitMs = Math.max(0, Math.min(60_000, Number(ms) || 0));
        await new Promise((r) => setTimeout(r, waitMs));
      },
      tickDelay: async (ticksCount: number) => {
        const cnt = Math.max(1, Math.min(20, Math.round(Number(ticksCount) || 1)));
        await new Promise((r) => setTimeout(r, cnt * 1000));
      },
      getEpoch: () => Math.floor(Date.now() / 1000),
      toTimestamp: (dateStr: string) => {
        const ms = Date.parse(String(dateStr));
        return Number.isFinite(ms) ? Math.floor(ms / 1000) : Math.floor(Date.now() / 1000);
      },
      toDateTime: (epochSec: number) => {
        const ts = (Number(epochSec) || Math.floor(Date.now() / 1000)) * 1000;
        return new Date(ts).toISOString().replace('T', ' ').slice(0, 19);
      },
      loadStrategy: (urlOrName: string) => {
        self.addJournal('info', `Loader block referenced: ${String(urlOrName || '')}`);
      },
      getTOTPCode: async (secret: string) => computeTotpCode(String(secret || '')),
    };
  }

  async runCode(code: string): Promise<void> {
    if (this.state.isBotRunning) return;
    this.stopFlag = false;
    this.shouldTradeAgain = false;
    this.currentRunCode = code;
    this.consecutiveLosses = 0;
    this.vtmSeqIndex = 0;
    this.vtmSeqStepCount = 0;
    this.vtmConsecVirtualLosses = 0;
    this.vtmRealTradesRemaining = 0;
    this.vtmMode =
      this.vtmConfig.virtualLossesTarget > 0 || this.vtmConfig.sequenceSwitch
        ? 'virtual'
        : 'real';
    this.autoStakeConfig.enabled = false;
    this.maxRuns = 0;
    this.hasDuringPurchaseFn = false;
    this.duringPurchaseFn = null;

    this.patchState({
      isBotRunning: true,
      botStatus: 'Starting Bot...',
      progress: 10,
      isVirtualActive: false,
      hasActiveContract: false,
    });
    this.addJournal('info', 'Bot execution started.');

    try {
      await this.ensureTicks();
      await this.ensureCandles(true);

      const clearWindowHooks = () => {
        delete (window as any).INITIALIZATION;
        delete (window as any).TRADE_OPTIONS;
        delete (window as any).TICK_ANALYSIS;
        delete (window as any).BEFORE_PURCHASE;
        delete (window as any).DURING_PURCHASE;
        delete (window as any).AFTER_PURCHASE;
      };
      clearWindowHooks();

      const Bot = this.getBotInterface();
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

      const wrappedScript = `
        "use strict";
        let INITIALIZATION = null;
        let TRADE_OPTIONS = null;
        let TICK_ANALYSIS = null;
        let BEFORE_PURCHASE = null;
        let DURING_PURCHASE = null;
        let AFTER_PURCHASE = null;
        ${code}
        return {
          INITIALIZATION: typeof INITIALIZATION === 'function' ? INITIALIZATION : (typeof window.INITIALIZATION === 'function' ? window.INITIALIZATION : null),
          TRADE_OPTIONS: typeof TRADE_OPTIONS === 'function' ? TRADE_OPTIONS : (typeof window.TRADE_OPTIONS === 'function' ? window.TRADE_OPTIONS : null),
          TICK_ANALYSIS: typeof TICK_ANALYSIS === 'function' ? TICK_ANALYSIS : (typeof window.TICK_ANALYSIS === 'function' ? window.TICK_ANALYSIS : null),
          BEFORE_PURCHASE: typeof BEFORE_PURCHASE === 'function' ? BEFORE_PURCHASE : (typeof window.BEFORE_PURCHASE === 'function' ? window.BEFORE_PURCHASE : null),
          DURING_PURCHASE: typeof DURING_PURCHASE === 'function' ? DURING_PURCHASE : (typeof window.DURING_PURCHASE === 'function' ? window.DURING_PURCHASE : null),
          AFTER_PURCHASE: typeof AFTER_PURCHASE === 'function' ? AFTER_PURCHASE : (typeof window.AFTER_PURCHASE === 'function' ? window.AFTER_PURCHASE : null),
        };
      `;

      const compileFn = new AsyncFunction('Bot', wrappedScript);
      const hooks = await compileFn(Bot);
      clearWindowHooks();

      if (hooks.INITIALIZATION) {
        await hooks.INITIALIZATION();
      }

      this.hasDuringPurchaseFn = Boolean(hooks.DURING_PURCHASE);
      this.duringPurchaseFn = hooks.DURING_PURCHASE;

      const hasPurchaseInstruction = code.includes('Bot.purchase');

      // Main strategy loop
      while (!this.stopFlag) {
        try {
          this.shouldTradeAgain = false;
          this.cycleExecutedTrade = false;

          if (hooks.TRADE_OPTIONS) {
            await hooks.TRADE_OPTIONS();
          }
          if (this.stopFlag) break;

          if (hooks.TICK_ANALYSIS) {
            this.patchState({ botStatus: 'Running Market Analysis', progress: 25 });
            await hooks.TICK_ANALYSIS();
          }
          if (this.stopFlag) break;

          if (hooks.BEFORE_PURCHASE) {
            await hooks.BEFORE_PURCHASE();
          }
          if (this.stopFlag) break;

          if (!this.cycleExecutedTrade) {
            if (hasPurchaseInstruction) {
              this.patchState({ botStatus: 'Waiting for Signal...', progress: 20 });
              await new Promise((r) => setTimeout(r, 650));
              await this.ensureTicks();
              continue;
            }
            break;
          }

          if (hooks.AFTER_PURCHASE) {
            await hooks.AFTER_PURCHASE();
          }

          const effectiveTP = this.tpLimit > 0 ? this.tpLimit : this.panelTpLimit;
          const effectiveSL = this.slLimit > 0 ? this.slLimit : this.panelSlLimit;

          // Check run count / TP / SL limits
          if (this.maxRuns > 0 && this.state.stats.noOfRuns >= this.maxRuns) {
            this.addJournal('info', `Max runs (${this.maxRuns}) completed.`);
            this.stopFlag = true;
            break;
          }
          if (effectiveTP > 0 && this.state.stats.totalProfit >= effectiveTP) {
            this.addJournal('success', `Take Profit target ($${effectiveTP.toFixed(2)}) reached!`);
            this.emit('tp_reached', this.state.stats.totalProfit);
            this.stopFlag = true;
            break;
          }
          if (effectiveSL > 0 && this.state.stats.totalProfit <= -Math.abs(effectiveSL)) {
            this.addJournal('error', `Stop Loss limit (-$${Math.abs(effectiveSL).toFixed(2)}) reached!`);
            this.emit('sl_reached', this.state.stats.totalProfit);
            this.stopFlag = true;
            break;
          }
          if (
            this.state.isAutoRestartAfterTPEnabled &&
            this.state.overallTP > 0 &&
            this.state.currentProfit >= this.state.overallTP
          ) {
            this.addJournal(
              'success',
              `Overall Take Profit (+$${this.state.overallTP.toFixed(2)}) reached!`
            );
            this.emit('tp_reached', this.state.currentProfit);
            this.stopFlag = true;
            break;
          }

          if (!this.shouldTradeAgain) {
            break;
          }

          // Small tick pacing between cycles
          await new Promise((r) => setTimeout(r, 250));
        } catch (err: any) {
          const msg = err?.message || 'Bot runtime error';
          this.addJournal('error', `Bot error: ${msg}`);
          if (msg.toLowerCase().includes('insufficient') || msg.toLowerCase().includes('balance')) {
            this.emit('insufficient_balance', msg);
            this.stopFlag = true;
            break;
          }
          if (this.restartOnError && !this.stopFlag) {
            this.addJournal('warn', 'Restart-on-error active — pausing 3s.');
            this.patchState({ botStatus: 'Retrying after error...', progress: 15 });
            await new Promise((r) => setTimeout(r, 3000));
            continue;
          }
          this.stopFlag = true;
          break;
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Bot compilation/runtime error';
      this.addJournal('error', `Bot error: ${msg}`);
    } finally {
      this.activeOpenContract = null;
      this.patchState({
        isBotRunning: false,
        hasActiveContract: false,
        isVirtualActive: false,
        progress: 0,
        botStatus: 'Bot is not running',
      });
      this.addJournal('info', 'Bot stopped.');
      this.emit('stopped');
    }
  }

  stop() {
    this.stopFlag = true;
    this.shouldTradeAgain = false;
    this.patchState({ botStatus: 'Stopping...' });
  }

  async resetDemoBalance(): Promise<boolean> {
    try {
      const res = await fetch('/api/account/topup-virtual', { method: 'POST' });
      if (res.ok) {
        this.addJournal('success', 'Demo account balance topped up to $10,000 USD.');
        if (this.onBalanceRefresh) this.onBalanceRefresh();
        return true;
      }
      const err = await res.json().catch(() => ({}));
      this.addJournal('error', err?.error || 'Demo top-up failed.');
      return false;
    } catch {
      this.addJournal('error', 'Failed to reset demo balance.');
      return false;
    }
  }

  getLastCode(): string {
    return this.currentRunCode;
  }
}

export const botEngine = new BotBuilderEngine();
