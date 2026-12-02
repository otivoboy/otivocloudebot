import {
  computeTpTMartingaleStake,
  DEFAULT_TPT_CONFIG,
  evaluateTpTAutoResetAfterTp,
  isTpTMartingaleActive,
  roundTpTCurrency,
  sanitizeTpTConfig,
  TPT_CONTRACT_OPTIONS,
  TPT_MARKETS,
  type TpTConfig,
  type TpTContractType,
  type TpTLogEntry,
  type TpTTradeRecord,
} from './tptEngineLogic.ts';

export interface TpTPersistedOpenContract {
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
  dualLegIndex?: 0 | 1;
  isRecovery?: boolean;
  isVirtual?: boolean;
  fastSettled?: boolean;
  fastWon?: boolean;
  fastStake?: number;
  fastPayout?: number;
  fastProfit?: number;
  fastSettledAt?: number;
}

export interface TpTPersistedRuntime {
  version: number;
  savedAt: number;
  configUpdatedAt: number;
  isTrading: boolean;
  connectionSource: 'synced' | 'custom' | 'none';
  userDisconnectedExplicitly: boolean;
  activeSymbol: string;
  totalProfitLoss: number;
  cumulativeProfitLoss: number;
  totalStake: number;
  totalPayout: number;
  wins: number;
  losses: number;
  virtualTrades: number;
  virtualWins: number;
  virtualLossesStreak: number;
  inRealPhase: boolean;
  lastTradeResult: 'win' | 'loss' | null;
  consecutiveLosses: number;
  currentStake: number;
  activeContractType: TpTContractType;
  inRecovery: boolean;
  continuousLossLockedMarket: string | null;
  hybridIndex: number;
  dualSyncLegLosses: [number, number];
  dualSyncLegStakes: [number, number];
  dispatchedCount: number;
  stoppedReason: string | null;
  analysisTriggered: boolean;
  analysisLockedSymbol: string | null;
  analysisStreak: number;
  analysisPreviousQuote: number | null;
  analysisLastDirection: 'RISE' | 'FALL' | 'FLAT' | null;
  tradeSeq: number;
  tradeHistory: TpTTradeRecord[];
  logs: TpTLogEntry[];
  openContracts: TpTPersistedOpenContract[];
}

const VALID_CONTRACTS = new Set<TpTContractType>(
  TPT_CONTRACT_OPTIONS.map((c) => c.value)
);
const VALID_SYMBOLS = new Set<string>(TPT_MARKETS.map((m) => m.symbol));

function finiteOr(val: unknown, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function sanitizePersistedTpTRuntime(
  raw: unknown,
  config: TpTConfig = DEFAULT_TPT_CONFIG
): TpTPersistedRuntime | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;

  const safeCfg = sanitizeTpTConfig(config);
  const connectionSource: TpTPersistedRuntime['connectionSource'] =
    src.connectionSource === 'custom' || src.connectionSource === 'synced'
      ? src.connectionSource
      : 'none';

  const analysisTriggered = safeCfg.analysisEnabled ? Boolean(src.analysisTriggered) : true;
  const analysisLockedSymbol =
    safeCfg.analysisEnabled &&
    safeCfg.analysisScanAllMarkets &&
    analysisTriggered &&
    typeof src.analysisLockedSymbol === 'string' &&
    VALID_SYMBOLS.has(src.analysisLockedSymbol)
      ? src.analysisLockedSymbol
      : null;

  const continuousLossLockedMarket =
    safeCfg.continuousRealOnLoss &&
    typeof src.continuousLossLockedMarket === 'string' &&
    VALID_SYMBOLS.has(src.continuousLossLockedMarket)
      ? src.continuousLossLockedMarket
      : null;

  const activeSymbol =
    analysisLockedSymbol ??
    continuousLossLockedMarket ??
    (typeof src.activeSymbol === 'string' && VALID_SYMBOLS.has(src.activeSymbol)
      ? src.activeSymbol
      : safeCfg.symbol);

  const activeContractType: TpTContractType =
    typeof src.activeContractType === 'string' &&
    VALID_CONTRACTS.has(src.activeContractType as TpTContractType)
      ? (src.activeContractType as TpTContractType)
      : safeCfg.tradingMode === 'hybrid'
      ? safeCfg.hybridTypes[0] ?? safeCfg.contractType
      : safeCfg.contractType;

  const wins = clampInt(src.wins, 0, 1_000_000, 0);
  const losses = clampInt(src.losses, 0, 1_000_000, 0);
  const martActive = isTpTMartingaleActive(safeCfg);
  const consecutiveLosses = martActive
    ? clampInt(src.consecutiveLosses, 0, 100, 0)
    : 0;

  const rawDualLosses = Array.isArray(src.dualSyncLegLosses)
    ? src.dualSyncLegLosses
    : [0, 0];
  const leg0Losses = martActive
    ? clampInt(rawDualLosses[0], 0, 100, 0)
    : 0;
  const leg1Losses = martActive
    ? clampInt(rawDualLosses[1], 0, 100, 0)
    : 0;

  const leg0Stake = computeTpTMartingaleStake(safeCfg, leg0Losses);
  const leg1Stake = computeTpTMartingaleStake(safeCfg, leg1Losses);

  const currentStake =
    safeCfg.tradingMode === 'dual_sync'
      ? roundTpTCurrency(leg0Stake + leg1Stake)
      : computeTpTMartingaleStake(safeCfg, consecutiveLosses, activeContractType);

  const hybridMax = Math.max(0, safeCfg.hybridTypes.length - 1);
  const hybridIndex = clampInt(src.hybridIndex, 0, hybridMax, 0);

  const tradeHistory: TpTTradeRecord[] = Array.isArray(src.tradeHistory)
    ? (src.tradeHistory as TpTTradeRecord[])
        .filter((r) => r && typeof r === 'object' && typeof r.id === 'string')
        .slice(0, 100)
    : [];

  const logs: TpTLogEntry[] = Array.isArray(src.logs)
    ? (src.logs as TpTLogEntry[])
        .filter(
          (l) =>
            l &&
            typeof l === 'object' &&
            typeof l.id === 'string' &&
            typeof l.message === 'string'
        )
        .slice(0, 120)
    : [];

  const openContracts: TpTPersistedOpenContract[] = Array.isArray(src.openContracts)
    ? (src.openContracts as TpTPersistedOpenContract[])
        .filter(
          (c) =>
            c &&
            typeof c === 'object' &&
            typeof c.contractId === 'string' &&
            typeof c.tradeId === 'string' &&
            typeof c.symbol === 'string' &&
            VALID_CONTRACTS.has(c.contractType)
        )
        .slice(0, 40)
    : [];

  const analysisPreviousQuote =
    typeof src.analysisPreviousQuote === 'number' &&
    Number.isFinite(src.analysisPreviousQuote)
      ? src.analysisPreviousQuote
      : null;

  const analysisLastDirection =
    src.analysisLastDirection === 'RISE' ||
    src.analysisLastDirection === 'FALL' ||
    src.analysisLastDirection === 'FLAT'
      ? src.analysisLastDirection
      : null;

  const totalProfitLoss = roundTpTCurrency(finiteOr(src.totalProfitLoss, 0));
  const cumulativeProfitLoss = roundTpTCurrency(
    finiteOr(src.cumulativeProfitLoss, totalProfitLoss)
  );

  const virtualTrades = clampInt(src.virtualTrades, 0, 1_000_000, 0);
  const virtualWins = clampInt(src.virtualWins, 0, 1_000_000, 0);
  const virtualLossesStreak = safeCfg.virtualEnabled
    ? clampInt(src.virtualLossesStreak, 0, 100, 0)
    : 0;
  const inRealPhase = safeCfg.virtualEnabled
    ? src.inRealPhase === undefined
      ? virtualLossesStreak >= safeCfg.virtualLossTarget
      : Boolean(src.inRealPhase)
    : true;

  return {
    version: 1,
    savedAt: finiteOr(src.savedAt, Date.now()),
    configUpdatedAt: finiteOr(src.configUpdatedAt, 0),
    isTrading: Boolean(src.isTrading),
    connectionSource,
    userDisconnectedExplicitly: Boolean(src.userDisconnectedExplicitly),
    activeSymbol,
    totalProfitLoss,
    cumulativeProfitLoss,
    totalStake: roundTpTCurrency(Math.max(0, finiteOr(src.totalStake, 0))),
    totalPayout: roundTpTCurrency(Math.max(0, finiteOr(src.totalPayout, 0))),
    wins,
    losses,
    virtualTrades,
    virtualWins,
    virtualLossesStreak,
    inRealPhase,
    lastTradeResult:
      src.lastTradeResult === 'win' || src.lastTradeResult === 'loss'
        ? src.lastTradeResult
        : null,
    consecutiveLosses,
    currentStake,
    activeContractType,
    inRecovery:
      safeCfg.recoveryEnabled && safeCfg.tradingMode !== 'dual_sync'
        ? Boolean(src.inRecovery)
        : false,
    continuousLossLockedMarket,
    hybridIndex,
    dualSyncLegLosses: [leg0Losses, leg1Losses],
    dualSyncLegStakes: [leg0Stake, leg1Stake],
    dispatchedCount: clampInt(src.dispatchedCount, 0, 10_000_000, 0),
    stoppedReason: typeof src.stoppedReason === 'string' ? src.stoppedReason : null,
    analysisTriggered,
    analysisLockedSymbol,
    analysisStreak: clampInt(src.analysisStreak, 0, 100, 0),
    analysisPreviousQuote,
    analysisLastDirection,
    tradeSeq: clampInt(src.tradeSeq, 0, 10_000_000, tradeHistory.length),
    tradeHistory,
    logs,
    openContracts,
  };
}

export function shouldAutoResumeTpT(
  runtime: TpTPersistedRuntime | null,
  config: TpTConfig
): boolean {
  if (!runtime || !runtime.isTrading) return false;
  if (runtime.userDisconnectedExplicitly) return false;
  const policy = evaluateTpTAutoResetAfterTp({
    autoRestartAfterTp: config.autoRestartAfterTp,
    autoRestartMaxTp: config.autoRestartMaxTp,
    cumulativeProfitLoss: runtime.cumulativeProfitLoss,
    totalProfitLoss: runtime.totalProfitLoss,
    takeProfit: config.takeProfit,
    stopLoss: config.stopLoss,
  });
  return policy.action === 'continue' || policy.action === 'auto_reset_restart';
}

export type TpTWatchdogAction =
  | 'ok'
  | 'recover_hung_dispatch'
  | 'reconnect_trade'
  | 'reconnect_ticks'
  | 'nudge_dispatch';

export function evaluateTpTWatchdogHealth(params: {
  isTrading: boolean;
  now: number;
  activeSymbol: string;
  tradeSocketOpen: boolean;
  tickSocketOpen: boolean;
  tickStreamOpenedAt: number;
  activeSymbolLastTickAt: number;
  globalLastTickAt: number;
  pendingDispatch: boolean;
  pendingDispatchStartedAt: number;
  openContractsCount: number;
  analysisTriggered: boolean;
  lastDispatchAttemptAt: number;
  lastSettlementAt: number;
}): TpTWatchdogAction {
  if (!params.isTrading) return 'ok';

  const {
    now,
    activeSymbol,
    tradeSocketOpen,
    tickSocketOpen,
    tickStreamOpenedAt,
    activeSymbolLastTickAt,
    globalLastTickAt,
    pendingDispatch,
    pendingDispatchStartedAt,
    openContractsCount,
    analysisTriggered,
    lastDispatchAttemptAt,
    lastSettlementAt,
  } = params;

  if (
    pendingDispatch &&
    pendingDispatchStartedAt > 0 &&
    now - pendingDispatchStartedAt > 15_000
  ) {
    return 'recover_hung_dispatch';
  }

  if (!tradeSocketOpen) {
    return 'reconnect_trade';
  }

  if (!tickSocketOpen) {
    return 'reconnect_ticks';
  }

  const isOneSecondMarket = activeSymbol.startsWith('1HZ');
  const stallThresholdMs = isOneSecondMarket ? 12_000 : 22_000;
  const streamAgeMs = tickStreamOpenedAt > 0 ? now - tickStreamOpenedAt : Infinity;

  if (streamAgeMs > stallThresholdMs) {
    const lastActiveAt =
      activeSymbolLastTickAt > 0 ? activeSymbolLastTickAt : globalLastTickAt;
    if (lastActiveAt === 0 || now - lastActiveAt > stallThresholdMs) {
      return 'reconnect_ticks';
    }
  }

  // If ticks on activeSymbol are arriving freshly, trading is unlocked, nothing is open,
  // and no trade was attempted or settled recently, gently nudge next dispatch.
  if (
    analysisTriggered &&
    !pendingDispatch &&
    openContractsCount === 0 &&
    activeSymbolLastTickAt > 0 &&
    now - activeSymbolLastTickAt <= 4_500 &&
    now - lastDispatchAttemptAt > 5_000 &&
    now - lastSettlementAt > 5_000
  ) {
    return 'nudge_dispatch';
  }

  return 'ok';
}

export function shouldClientPushSavedConfigOnMount(params: {
  hasLocalSaved: boolean;
  localUpdatedAt: number;
  serverIsTrading: boolean;
  serverConfigUpdatedAt?: number;
  serverHasSessionActivity: boolean;
}): boolean {
  if (!params.hasLocalSaved) return false;
  if (params.serverIsTrading) return false;

  const serverUpdatedAt =
    typeof params.serverConfigUpdatedAt === 'number' &&
    Number.isFinite(params.serverConfigUpdatedAt)
      ? params.serverConfigUpdatedAt
      : 0;

  if (serverUpdatedAt > 0) {
    return params.localUpdatedAt > serverUpdatedAt;
  }

  if (params.serverHasSessionActivity) {
    return false;
  }

  // Legacy migration: server has no timestamped config yet and no session activity
  return params.localUpdatedAt > 0;
}

export function resolveTpTPreferredConfigForRunPanel(params: {
  serverConfig?: TpTConfig | null;
  serverConfigUpdatedAt?: number;
  localConfig?: TpTConfig | null;
  localUpdatedAt?: number;
  isTrading?: boolean;
}): TpTConfig {
  const {
    serverConfig,
    serverConfigUpdatedAt = 0,
    localConfig,
    localUpdatedAt = 0,
    isTrading = false,
  } = params;

  if (isTrading && serverConfig) {
    return sanitizeTpTConfig(serverConfig);
  }
  if (serverConfig && serverConfigUpdatedAt >= localUpdatedAt) {
    return sanitizeTpTConfig(serverConfig);
  }
  if (localConfig && localUpdatedAt > serverConfigUpdatedAt) {
    return sanitizeTpTConfig(localConfig);
  }
  if (serverConfig) {
    return sanitizeTpTConfig(serverConfig);
  }
  if (localConfig) {
    return sanitizeTpTConfig(localConfig);
  }
  return structuredClone(DEFAULT_TPT_CONFIG);
}
