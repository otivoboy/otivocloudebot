import { MARKET_DECIMALS } from './tptEngineLogic.ts';

export type AiClOperatingMode = 'DEMO' | 'REAL';
export type AiClContractFamily = 'HYBRID' | 'DIGITDIFF';
export type AiClContractType =
  | 'DIGITEVEN'
  | 'DIGITODD'
  | 'CALL'
  | 'PUT'
  | 'DIGITOVER'
  | 'DIGITUNDER'
  | 'DIGITDIFF';

export type AiClStrategyStatus = 'TESTING' | 'RETESTING' | 'APPROVED' | 'DISQUALIFIED';
export type AiClStrategyFocus =
  | 'DIGITDIFF'
  | 'HYBRID'
  | 'EO'
  | 'RF'
  | 'OU'
  | 'SAVED_BEST';
export type AiClRetestStatus = 'NONE' | 'RETESTING' | 'VERIFIED';

export type AiClEventType =
  | 'TRADE_PLACED'
  | 'TRADE_SETTLED'
  | 'CALIBRATION_TRADE'
  | 'ACCOUNT_RESET'
  | 'STRATEGY_SWITCHED'
  | 'STRATEGY_DISQUALIFIED'
  | 'STRATEGY_APPROVED'
  | 'STRATEGY_SAVED'
  | 'CHAIN_ABORTED'
  | 'WAIT'
  | 'PAUSED'
  | 'ERROR';

export type AiClCalibrationPhase = 'IDLE' | 'RESETTING' | 'CALIBRATING' | 'TESTING';

export interface AiClCalibrationStatus {
  enabled: boolean;
  phase: AiClCalibrationPhase;
  targetCapital: number;
  resetCount: number;
  burnTradesCount: number;
  lastMessage: string | null;
}

export interface AiClMarketInfo {
  symbol: string;
  label: string;
  shortLabel: string;
  decimals: number;
}

export const AICL_MARKET_DECIMALS: Record<string, number> = {
  ...MARKET_DECIMALS,
  JD10: 2,
  JD25: 2,
  JD50: 2,
  JD100: 2,
};

export const AICL_ALL_MARKETS: AiClMarketInfo[] = [
  { symbol: 'R_10', label: 'Volatility 10 Index', shortLabel: 'Vol 10', decimals: 3 },
  { symbol: 'R_25', label: 'Volatility 25 Index', shortLabel: 'Vol 25', decimals: 3 },
  { symbol: 'R_50', label: 'Volatility 50 Index', shortLabel: 'Vol 50', decimals: 4 },
  { symbol: 'R_75', label: 'Volatility 75 Index', shortLabel: 'Vol 75', decimals: 4 },
  { symbol: 'R_100', label: 'Volatility 100 Index', shortLabel: 'Vol 100', decimals: 2 },
  { symbol: '1HZ10V', label: 'Volatility 10 (1s) Index', shortLabel: 'Vol 10 (1s)', decimals: 2 },
  { symbol: '1HZ15V', label: 'Volatility 15 (1s) Index', shortLabel: 'Vol 15 (1s)', decimals: 3 },
  { symbol: '1HZ25V', label: 'Volatility 25 (1s) Index', shortLabel: 'Vol 25 (1s)', decimals: 2 },
  { symbol: '1HZ30V', label: 'Volatility 30 (1s) Index', shortLabel: 'Vol 30 (1s)', decimals: 3 },
  { symbol: '1HZ50V', label: 'Volatility 50 (1s) Index', shortLabel: 'Vol 50 (1s)', decimals: 2 },
  { symbol: '1HZ75V', label: 'Volatility 75 (1s) Index', shortLabel: 'Vol 75 (1s)', decimals: 2 },
  { symbol: '1HZ90V', label: 'Volatility 90 (1s) Index', shortLabel: 'Vol 90 (1s)', decimals: 3 },
  { symbol: '1HZ100V', label: 'Volatility 100 (1s) Index', shortLabel: 'Vol 100 (1s)', decimals: 2 },
  { symbol: 'JD10', label: 'Jump 10 Index', shortLabel: 'Jump 10', decimals: 2 },
  { symbol: 'JD25', label: 'Jump 25 Index', shortLabel: 'Jump 25', decimals: 2 },
  { symbol: 'JD50', label: 'Jump 50 Index', shortLabel: 'Jump 50', decimals: 2 },
  { symbol: 'JD100', label: 'Jump 100 Index', shortLabel: 'Jump 100', decimals: 2 },
];

export const AICL_DEFAULT_MARKETS: string[] = [
  'R_10',
  'R_25',
  'R_50',
  'R_75',
  'R_100',
  '1HZ10V',
  '1HZ25V',
  '1HZ50V',
  '1HZ75V',
  '1HZ100V',
];

export const PLATFORM_MIN_STAKE = 0.35;
export const PLATFORM_MAX_STAKE = 50000;
export const INSUFFICIENT_DATA_LABEL = 'INSUFFICIENT DATA';

export interface AiClConfig {
  markets: string[];
  autoScanAllMarkets: boolean;
  strategyFocusEnabled: boolean;
  strategyFocus: AiClStrategyFocus;
  differsAutoStake: boolean;
  demoCapitalTargetEnabled: boolean;
  demoCapitalTarget: number;
  minTradesBeforeRanking: number;
  retestTradesRequired: number;
  minSavedWinRatePct: number;
  stoplossPctOfSeriesBalance: number;
  maxStoplossStrikes: number;
  dailyLossLimitPct: number;
  dailyProfitTarget: number;
  hybridMartingaleMultiplier: number;
  differsMartingaleMultiplier: number;
  riskCapPctOfSeriesBalance: number;
  maxStakeUser: number;
  cooldownTicksAfterAbort: number;
  activeStrategyCap: number;
  tradesPerRotation: number;
  maxTickAgeMs: number;
  pinnedStrategyId: string | null;
  pinnedMarket: string | null;
}

export const DEFAULT_AICL_CONFIG: AiClConfig = {
  markets: [...AICL_DEFAULT_MARKETS],
  autoScanAllMarkets: false,
  strategyFocusEnabled: false,
  strategyFocus: 'DIGITDIFF',
  differsAutoStake: true,
  demoCapitalTargetEnabled: true,
  demoCapitalTarget: 30,
  minTradesBeforeRanking: 100,
  retestTradesRequired: 25,
  minSavedWinRatePct: 75,
  stoplossPctOfSeriesBalance: 25,
  maxStoplossStrikes: 3,
  dailyLossLimitPct: 30,
  dailyProfitTarget: 0,
  hybridMartingaleMultiplier: 2.1,
  differsMartingaleMultiplier: 13,
  riskCapPctOfSeriesBalance: 100,
  maxStakeUser: 250,
  cooldownTicksAfterAbort: 20,
  activeStrategyCap: 60,
  tradesPerRotation: 25,
  maxTickAgeMs: 5000,
  pinnedStrategyId: null,
  pinnedMarket: null,
};

export interface AiClTick {
  epoch: number;
  quote: number;
  lastDigit: number;
  receivedAt: number;
}

export type AiClBaseRuleKind =
  | 'H1a'
  | 'H1b'
  | 'H1c'
  | 'H1d'
  | 'H2a'
  | 'H2b'
  | 'H2c'
  | 'H3'
  | 'DF1'
  | 'DF2'
  | 'DF3'
  | 'DF4'
  | 'DF5'
  | 'DF6'
  | 'DF7'
  | 'DF8'
  | 'DF9'
  | 'DF10';

export type AiClFilterKind =
  | 'none'
  | 'calm'
  | 'volatile'
  | 'high_zone'
  | 'mid_digits'
  | 'no_repeat_5';

export interface AiClStrategyRuleSpec {
  baseRule: AiClBaseRuleKind;
  windowN: number;
  waitTouches: number;
  gapThreshold: number;
  filter: AiClFilterKind;
}

export interface AiClStrategyDefinition {
  id: string;
  name: string;
  description: string;
  family: AiClContractFamily;
  defaultContractType: AiClContractType;
  isBuiltIn: boolean;
  createdAt: string;
  rule: AiClStrategyRuleSpec;
}

export interface AiClStrategyRuntimeState {
  strategyId: string;
  market: string;
  currentStep: number;
  currentStake: number;
  seriesStartBalance: number;
  seriesCumulativeLoss: number;
  cooldownRemainingTicks: number;
  hybridPhase: 'EO' | 'RF';
  hybridRotationIndex: number;
  overUnderToggle: 'DIGITOVER' | 'DIGITUNDER';
  armedDigit: number | null;
  armedTicksRemaining: number;
  lastSignalTickEpoch: number | null;
  tradesInCurrentCycle: number;
}

export interface AiClPerformanceRecord {
  key: string;
  strategyId: string;
  description: string;
  family: AiClContractFamily;
  contractType: AiClContractType;
  market: string;
  tradesTotal: number;
  wins: number;
  losses: number;
  winRate: number | null;
  hasSufficientSample: boolean;
  netProfitLoss: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number;
  maxDrawdown: number;
  peakEquity: number;
  currentEquity: number;
  longestLossStreak: number;
  currentLossStreak: number;
  stoplossHits: number;
  strikeReasons: string[];
  status: AiClStrategyStatus;
  approvedWinRate: number | null;
  retestStatus: AiClRetestStatus;
  retestStartTrades: number | null;
  retestStartWins: number | null;
  retestTargetTrades: number;
  initialTestWinRate: number | null;
  retestWinRate: number | null;
  recentOutcomes: boolean[];
  compositeScore: number;
  lastUpdated: string;
  createdAt: string;
}

export interface AiClSavedBestStrategy {
  key: string;
  strategyId: string;
  strategyName: string;
  description: string;
  family: AiClContractFamily;
  contractType: AiClContractType;
  market: string;
  initialTestTrades: number;
  initialTestWinRate: number;
  retestTrades: number;
  retestWinRate: number;
  overallTrades: number;
  overallWins: number;
  overallWinRate: number;
  netProfitLoss: number;
  profitFactor: number;
  maxDrawdown: number;
  stoplossHits: number;
  compositeScore: number;
  savedAt: string;
  lastVerifiedAt: string;
}

export interface AiClDisqualificationEntry {
  strategyId: string;
  description: string;
  family: AiClContractFamily;
  market: string;
  reason: string;
  stoplossHits: number;
  tradesTotal: number;
  netProfitLoss: number;
  disqualifiedAt: string;
}

export interface AiClStructuredEvent {
  id: string;
  timestamp: string;
  mode: AiClOperatingMode;
  account_id?: string | null;
  event: AiClEventType;
  strategy_id: string | null;
  market: string | null;
  contract_id?: string | null;
  contract_type: AiClContractType | null;
  barrier_or_digit: number | null;
  stake: number | null;
  martingale_step: number | null;
  entry_spot?: number | null;
  exit_spot?: number | null;
  entry_digit?: number | null;
  exit_digit?: number | null;
  outcome: 'WIN' | 'LOSS' | null;
  profit_loss: number | null;
  payout?: number | null;
  balance_after: number | null;
  reason: string;
}

export interface AiClRecoverabilityPlan {
  canTrade: boolean;
  baseStake: number;
  multiplier: number;
  maxStep: number;
  chainStakes: number[];
  worstCaseExposure: number;
  riskCapAmount: number;
  reason?: string;
}

export interface AiClOpenTradeInfo {
  tradeId: string;
  contractId: string;
  strategyId: string;
  market: string;
  contractType: AiClContractType;
  barrierOrDigit: number | null;
  stake: number;
  martingaleStep: number;
  mode: AiClOperatingMode;
  executionSource: 'DERIV_ACTIVE_DEMO' | 'DERIV_ACTIVE_REAL';
  accountLoginId?: string | null;
  entrySpot?: number;
  entryDigit?: number | null;
  openedAt: string;
}

export interface AiClReport {
  generatedAt: string;
  mode: AiClOperatingMode;
  activeStrategyId: string | null;
  activeMarket: string | null;
  activeMartingaleStep: number;
  activeWorstCaseExposure: number;
  balance: number;
  sessionPnl: number;
  maxSessionDrawdown: number;
  dailyLossRemaining: number;
  leaderboard: AiClPerformanceRecord[];
  disqualified: AiClDisqualificationEntry[];
}

export interface AiClSnapshot {
  running: boolean;
  pausedReason: string | null;
  config: AiClConfig;
  mode: AiClOperatingMode;
  executionSource: 'DERIV_ACTIVE_DEMO' | 'DERIV_ACTIVE_REAL' | 'DISCONNECTED';
  connected: boolean;
  hasActiveAccount: boolean;
  accountLoginId: string | null;
  accountType: 'DEMO' | 'REAL' | 'NONE';
  balance: number;
  currency: string;
  sessionStartingBalance: number;
  sessionPnl: number;
  sessionMaxDrawdown: number;
  dailyLossUsedPct: number;
  activeStrategyId: string | null;
  activeMarket: string | null;
  activeRecoverability: AiClRecoverabilityPlan | null;
  calibrationStatus: AiClCalibrationStatus;
  openTrade: AiClOpenTradeInfo | null;
  latestMarketQuotes: Record<
    string,
    {
      quote: number;
      lastDigit: number;
      epoch: number;
      ageMs: number;
      conditionMet?: boolean;
      signalReason?: string;
      contractType?: AiClContractType;
      barrierOrDigit?: number | null;
    }
  >;
  strategies: AiClStrategyDefinition[];
  strategyStates: Record<string, AiClStrategyRuntimeState>;
  records: AiClPerformanceRecord[];
  savedBestStrategies: AiClSavedBestStrategy[];
  disqualified: AiClDisqualificationEntry[];
  permanentlyBlacklistedIds: string[];
  events: AiClStructuredEvent[];
  report: AiClReport;
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function extractAiClLastDigit(quote: number, symbol: string): number {
  const decimals = AICL_MARKET_DECIMALS[symbol] ?? 2;
  const fixed = quote.toFixed(decimals);
  return Number(fixed.charAt(fixed.length - 1));
}

export function formatAiClSpot(quote: number | null | undefined, symbol: string | null | undefined): string {
  if (typeof quote !== 'number' || !Number.isFinite(quote)) return '-';
  const decimals = (symbol && AICL_MARKET_DECIMALS[symbol]) || 2;
  return quote.toFixed(decimals);
}

export function isLowPayoutContract(contractType: AiClContractType): boolean {
  return contractType === 'DIGITDIFF';
}

export function getContractFamily(contractType: AiClContractType): AiClContractFamily {
  return contractType === 'DIGITDIFF' ? 'DIGITDIFF' : 'HYBRID';
}

const VALID_FOCUS_SET = new Set<AiClStrategyFocus>([
  'DIGITDIFF',
  'HYBRID',
  'EO',
  'RF',
  'OU',
  'SAVED_BEST',
]);

export function sanitizeAiClConfig(raw: unknown): AiClConfig {
  const src = raw && typeof raw === 'object' ? (raw as Partial<AiClConfig>) : {};
  const validMarketSet = new Set(AICL_ALL_MARKETS.map((m) => m.symbol));
  const rawMarkets = Array.isArray(src.markets)
    ? src.markets.map(String).filter((s) => validMarketSet.has(s))
    : [];
  const markets = rawMarkets.length > 0 ? Array.from(new Set(rawMarkets)) : [...AICL_DEFAULT_MARKETS];
  const rawFocus = String(src.strategyFocus ?? DEFAULT_AICL_CONFIG.strategyFocus) as AiClStrategyFocus;

  return {
    markets,
    autoScanAllMarkets: Boolean(src.autoScanAllMarkets ?? DEFAULT_AICL_CONFIG.autoScanAllMarkets),
    strategyFocusEnabled: Boolean(src.strategyFocusEnabled ?? DEFAULT_AICL_CONFIG.strategyFocusEnabled),
    strategyFocus: VALID_FOCUS_SET.has(rawFocus) ? rawFocus : DEFAULT_AICL_CONFIG.strategyFocus,
    differsAutoStake:
      src.differsAutoStake === undefined ? DEFAULT_AICL_CONFIG.differsAutoStake : Boolean(src.differsAutoStake),
    demoCapitalTargetEnabled:
      src.demoCapitalTargetEnabled === undefined
        ? DEFAULT_AICL_CONFIG.demoCapitalTargetEnabled
        : Boolean(src.demoCapitalTargetEnabled),
    demoCapitalTarget: clamp(
      round2(Number(src.demoCapitalTarget ?? DEFAULT_AICL_CONFIG.demoCapitalTarget)),
      1,
      9500
    ),
    minTradesBeforeRanking: clamp(
      Math.round(Number(src.minTradesBeforeRanking ?? DEFAULT_AICL_CONFIG.minTradesBeforeRanking)),
      10,
      1000
    ),
    retestTradesRequired: clamp(
      Math.round(Number(src.retestTradesRequired ?? DEFAULT_AICL_CONFIG.retestTradesRequired)),
      5,
      500
    ),
    minSavedWinRatePct: clamp(
      Number(src.minSavedWinRatePct ?? DEFAULT_AICL_CONFIG.minSavedWinRatePct),
      55,
      99
    ),
    stoplossPctOfSeriesBalance: clamp(
      Number(src.stoplossPctOfSeriesBalance ?? DEFAULT_AICL_CONFIG.stoplossPctOfSeriesBalance),
      5,
      100
    ),
    maxStoplossStrikes: clamp(
      Math.round(Number(src.maxStoplossStrikes ?? DEFAULT_AICL_CONFIG.maxStoplossStrikes)),
      1,
      5
    ),
    dailyLossLimitPct: clamp(
      Number(src.dailyLossLimitPct ?? DEFAULT_AICL_CONFIG.dailyLossLimitPct),
      5,
      100
    ),
    dailyProfitTarget: Math.max(
      0,
      round2(Number(src.dailyProfitTarget ?? DEFAULT_AICL_CONFIG.dailyProfitTarget))
    ),
    hybridMartingaleMultiplier: clamp(
      Number(src.hybridMartingaleMultiplier ?? DEFAULT_AICL_CONFIG.hybridMartingaleMultiplier),
      1.1,
      5
    ),
    differsMartingaleMultiplier: clamp(
      Number(src.differsMartingaleMultiplier ?? DEFAULT_AICL_CONFIG.differsMartingaleMultiplier),
      2,
      20
    ),
    riskCapPctOfSeriesBalance: clamp(
      Number(src.riskCapPctOfSeriesBalance ?? DEFAULT_AICL_CONFIG.riskCapPctOfSeriesBalance),
      10,
      100
    ),
    maxStakeUser: clamp(
      round2(Number(src.maxStakeUser ?? DEFAULT_AICL_CONFIG.maxStakeUser)),
      PLATFORM_MIN_STAKE,
      PLATFORM_MAX_STAKE
    ),
    cooldownTicksAfterAbort: clamp(
      Math.round(Number(src.cooldownTicksAfterAbort ?? DEFAULT_AICL_CONFIG.cooldownTicksAfterAbort)),
      0,
      200
    ),
    activeStrategyCap: clamp(
      Math.round(Number(src.activeStrategyCap ?? DEFAULT_AICL_CONFIG.activeStrategyCap)),
      18,
      200
    ),
    tradesPerRotation: clamp(
      Math.round(Number(src.tradesPerRotation ?? DEFAULT_AICL_CONFIG.tradesPerRotation)),
      5,
      500
    ),
    maxTickAgeMs: clamp(
      Math.round(Number(src.maxTickAgeMs ?? DEFAULT_AICL_CONFIG.maxTickAgeMs)),
      1500,
      30000
    ),
    pinnedStrategyId:
      typeof src.pinnedStrategyId === 'string' && src.pinnedStrategyId.trim()
        ? src.pinnedStrategyId.trim()
        : null,
    pinnedMarket:
      typeof src.pinnedMarket === 'string' && validMarketSet.has(src.pinnedMarket.trim())
        ? src.pinnedMarket.trim()
        : null,
  };
}

/**
 * Exact AutoBot Auto-Stake calculation:
 *   val = (balance * 0.98) / (1 + martingale)
 *   clamped to [0.35, 830] (and 0 if balance < 0.35).
 */
export function computeAutoBotAutoStake(balance: number, martingale: number = 13): number {
  if (!Number.isFinite(balance) || balance < PLATFORM_MIN_STAKE) {
    return 0;
  }
  const bal = balance > 0 ? balance : 100;
  const m = Math.max(1.1, martingale || 2);
  const val = (bal * 0.98) / (1 + m);
  return round2(Math.min(bal, Math.max(PLATFORM_MIN_STAKE, Math.min(830, round2(val)))));
}

export function matchesStrategyFocus(
  strategy: AiClStrategyDefinition,
  focus: AiClStrategyFocus,
  savedStrategyIds?: Set<string>
): boolean {
  switch (focus) {
    case 'DIGITDIFF':
      return strategy.family === 'DIGITDIFF';
    case 'HYBRID':
      return strategy.family === 'HYBRID';
    case 'EO':
      return (
        strategy.family === 'HYBRID' &&
        (strategy.rule.baseRule === 'H1a' ||
          strategy.rule.baseRule === 'H1b' ||
          strategy.rule.baseRule === 'H1c' ||
          strategy.rule.baseRule === 'H1d' ||
          strategy.rule.baseRule === 'H3')
      );
    case 'RF':
      return (
        strategy.family === 'HYBRID' &&
        (strategy.rule.baseRule === 'H1a' ||
          strategy.rule.baseRule === 'H1b' ||
          strategy.rule.baseRule === 'H1c' ||
          strategy.rule.baseRule === 'H1d' ||
          strategy.rule.baseRule === 'H3')
      );
    case 'OU':
      return (
        strategy.family === 'HYBRID' &&
        (strategy.rule.baseRule === 'H2a' ||
          strategy.rule.baseRule === 'H2b' ||
          strategy.rule.baseRule === 'H2c' ||
          strategy.rule.baseRule === 'H3')
      );
    case 'SAVED_BEST':
      return Boolean(savedStrategyIds && savedStrategyIds.has(strategy.id));
    default:
      return true;
  }
}

/**
 * Section 4: Account & Stake Selection
 * Hybrid high-payout anchor: $20 -> 0.35 (1.75%), min 0.35
 * Differs auto-stake: Exact AutoBot formula (bal * 0.98) / (1 + m) capped at $830
 */
export function computeProportionalBaseStake(
  balance: number,
  family: AiClContractFamily,
  maxStakeCap: number = PLATFORM_MAX_STAKE,
  differsMartingaleMultiplier: number = DEFAULT_AICL_CONFIG.differsMartingaleMultiplier,
  useAutoBotDiffersStake: boolean = true
): number {
  if (!Number.isFinite(balance) || balance < PLATFORM_MIN_STAKE) {
    return 0;
  }
  if (family === 'DIGITDIFF' && useAutoBotDiffersStake) {
    return computeAutoBotAutoStake(balance, differsMartingaleMultiplier);
  }
  const raw =
    family === 'DIGITDIFF'
      ? Math.max(PLATFORM_MIN_STAKE, balance / 14)
      : Math.max(PLATFORM_MIN_STAKE, balance * 0.0175);
  const effectiveMax = Math.min(PLATFORM_MAX_STAKE, Math.max(PLATFORM_MIN_STAKE, maxStakeCap), balance);
  return round2(Math.min(effectiveMax, Math.max(PLATFORM_MIN_STAKE, raw)));
}

/**
 * Section 4.3 & Section 5: Mandatory Recoverability Check & Martingale Chain Sizing
 */
export function computeRecoverabilityPlan(params: {
  balance: number;
  seriesStartBalance: number;
  family: AiClContractFamily;
  config: AiClConfig;
}): AiClRecoverabilityPlan {
  const { balance, seriesStartBalance, family, config } = params;
  const multiplier =
    family === 'DIGITDIFF'
      ? config.differsMartingaleMultiplier
      : config.hybridMartingaleMultiplier;
  const useDiffersAutoStake = family === 'DIGITDIFF' && config.differsAutoStake !== false;
  const maxStake = useDiffersAutoStake
    ? Math.min(PLATFORM_MAX_STAKE, balance)
    : Math.min(PLATFORM_MAX_STAKE, config.maxStakeUser, balance);
  const riskCapAmount = round2(
    Math.min(balance, Math.max(0, seriesStartBalance * (config.riskCapPctOfSeriesBalance / 100)))
  );

  if (balance < PLATFORM_MIN_STAKE || riskCapAmount < PLATFORM_MIN_STAKE) {
    return {
      canTrade: false,
      baseStake: 0,
      multiplier,
      maxStep: -1,
      chainStakes: [],
      worstCaseExposure: 0,
      riskCapAmount,
      reason: 'Balance or risk cap is below minimum Deriv stake ($0.35).',
    };
  }

  let candidateBase = computeProportionalBaseStake(
    balance,
    family,
    maxStake,
    config.differsMartingaleMultiplier,
    config.differsAutoStake !== false
  );
  const buildChain = (base: number): number[] => {
    const chain: number[] = [];
    let cumulative = 0;
    let stake = round2(base);
    const hardStepCap = family === 'DIGITDIFF' ? (useDiffersAutoStake ? 1 : 3) : 8;
    for (let step = 0; step <= hardStepCap; step++) {
      if (stake < PLATFORM_MIN_STAKE || stake > maxStake) break;
      if (round2(cumulative + stake) > riskCapAmount + 1e-6) break;
      chain.push(stake);
      cumulative = round2(cumulative + stake);
      stake = round2(stake * multiplier);
    }
    return chain;
  };

  let chain = buildChain(candidateBase);
  // Section 4.3: For Differs, aim for at least 1 recovery step (2 trades) if possible; reduce base stake if needed
  const desiredMinLen = family === 'DIGITDIFF' ? 2 : 3;
  while (chain.length < desiredMinLen && candidateBase > PLATFORM_MIN_STAKE) {
    const nextLower = round2(Math.max(PLATFORM_MIN_STAKE, candidateBase * 0.75));
    if (nextLower === candidateBase) break;
    candidateBase = nextLower;
    chain = buildChain(candidateBase);
  }

  if (chain.length === 0) {
    return {
      canTrade: false,
      baseStake: 0,
      multiplier,
      maxStep: -1,
      chainStakes: [],
      worstCaseExposure: 0,
      riskCapAmount,
      reason: 'Insufficient balance to cover minimum base contract stake.',
    };
  }

  const worstCaseExposure = round2(chain.reduce((acc, s) => acc + s, 0));
  return {
    canTrade: true,
    baseStake: chain[0],
    multiplier,
    maxStep: chain.length - 1,
    chainStakes: chain,
    worstCaseExposure,
    riskCapAmount,
  };
}

export function getBuiltInStrategies(createdAt = '2026-12-01T00:00:00.000Z'): AiClStrategyDefinition[] {
  return [
    {
      id: 'H1a',
      name: 'EO ⇄ RF Alternator (Less Frequent Parity)',
      description:
        'Starts on Even/Odd picking the less frequent parity over last N ticks; switches to Rise/Fall on loss with ×2.1 martingale.',
      family: 'HYBRID',
      defaultContractType: 'DIGITEVEN',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'H1a', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'H1b',
      name: 'EO ⇄ RF Alternator (More Frequent Parity)',
      description:
        'Starts on Even/Odd picking the more frequent parity over last N ticks; switches to Rise/Fall on loss with ×2.1 martingale.',
      family: 'HYBRID',
      defaultContractType: 'DIGITEVEN',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'H1b', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'H1c',
      name: 'EO ⇄ RF Alternator (Momentum Continue)',
      description:
        'Trades Rise/Fall continuing the last tick direction; switches to Even/Odd on loss with ×2.1 martingale.',
      family: 'HYBRID',
      defaultContractType: 'CALL',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'H1c', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'H1d',
      name: 'EO ⇄ RF Alternator (Mean Reversion)',
      description:
        'Trades Rise/Fall reversing the last tick move; switches to Even/Odd on loss with ×2.1 martingale.',
      family: 'HYBRID',
      defaultContractType: 'PUT',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'H1d', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'H2a',
      name: 'Over 4 / Under 5 Alternator (Toggle)',
      description:
        'Alternates between Over 4 and Under 5 on every loss with ×2.1 martingale; resets on win.',
      family: 'HYBRID',
      defaultContractType: 'DIGITOVER',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'H2a', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'H2b',
      name: 'Over 4 / Under 5 (Under-Represented Zone)',
      description:
        'Picks whichever zone (0–4 vs 5–9) appeared less in last N ticks; alternates on loss with ×2.1 martingale.',
      family: 'HYBRID',
      defaultContractType: 'DIGITUNDER',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'H2b', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'H2c',
      name: 'Over 4 / Under 5 (Last-2-Ticks Zone)',
      description:
        'Enters Over 4 or Under 5 matching the zone of the last 2 consecutive ticks; alternates on loss with ×2.1 martingale.',
      family: 'HYBRID',
      defaultContractType: 'DIGITOVER',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'H2c', windowN: 20, waitTouches: 2, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'H3',
      name: 'Dual Hybrid 4-Way Rotation',
      description:
        'Rotates through Even/Odd, Rise/Fall, Over 4, and Under 5 on loss with ×2.1 martingale; resets on win.',
      family: 'HYBRID',
      defaultContractType: 'DIGITEVEN',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'H3', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'DF1',
      name: 'Least-Appeared Digit (Immediate)',
      description:
        'Counts last digits over last N ticks and trades Digit Differs immediately on the least-appeared digit.',
      family: 'DIGITDIFF',
      defaultContractType: 'DIGITDIFF',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'DF1', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'DF2',
      name: 'Wait For Least Digit To Touch',
      description:
        'Finds least-appeared digit over last N ticks, waits until it appears on latest tick, then trades Digit Differs on it.',
      family: 'DIGITDIFF',
      defaultContractType: 'DIGITDIFF',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'DF2', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'DF3',
      name: 'Double-Touch Under 5',
      description:
        'Trades Digit Differs when the least-appeared digit is < 5 and appeared at least twice in last 10 ticks.',
      family: 'DIGITDIFF',
      defaultContractType: 'DIGITDIFF',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'DF3', windowN: 20, waitTouches: 2, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'DF4',
      name: 'Cold Digit Cooling (Gap >= 15)',
      description:
        'Selects the digit with the longest absence streak (>= 15 ticks without appearing) and trades Digit Differs.',
      family: 'DIGITDIFF',
      defaultContractType: 'DIGITDIFF',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'DF4', windowN: 50, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'DF5',
      name: 'Hot Digit Exhaustion',
      description:
        'Tracks the highest-frequency digit over last N ticks and trades Digit Differs after it appears 2 times in a row.',
      family: 'DIGITDIFF',
      defaultContractType: 'DIGITDIFF',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'DF5', windowN: 20, waitTouches: 2, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'DF6',
      name: 'Gap-Then-Hit Trigger',
      description:
        'Finds a digit absent >= 20 ticks, waits for it to hit once, then trades Digit Differs on it 1 tick later.',
      family: 'DIGITDIFF',
      defaultContractType: 'DIGITDIFF',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'DF6', windowN: 50, waitTouches: 1, gapThreshold: 20, filter: 'none' },
    },
    {
      id: 'DF7',
      name: 'Streak Break (Repeated Digit)',
      description:
        'Waits until any digit repeats 2 ticks in a row and trades Digit Differs on that repeated digit.',
      family: 'DIGITDIFF',
      defaultContractType: 'DIGITDIFF',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'DF7', windowN: 20, waitTouches: 2, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'DF8',
      name: 'Bottom-3 Digit Rotation',
      description:
        'Ranks the 3 least-appeared digits over last N ticks and trades Digit Differs whenever one appears on the latest tick.',
      family: 'DIGITDIFF',
      defaultContractType: 'DIGITDIFF',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'DF8', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'none' },
    },
    {
      id: 'DF9',
      name: 'Even-Zone Filter (Last 3 >= 5)',
      description:
        'Same selection as DF1 (least-appeared digit), gated to enter only when the last 3 ticks have digits >= 5.',
      family: 'DIGITDIFF',
      defaultContractType: 'DIGITDIFF',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'DF9', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'high_zone' },
    },
    {
      id: 'DF10',
      name: 'Low-Digit Guard (2–8, Unique 5)',
      description:
        'Wait for least digit (restricted to 2–8) to touch, requiring no repeated digits in the last 5 ticks.',
      family: 'DIGITDIFF',
      defaultContractType: 'DIGITDIFF',
      isBuiltIn: true,
      createdAt,
      rule: { baseRule: 'DF10', windowN: 20, waitTouches: 1, gapThreshold: 15, filter: 'no_repeat_5' },
    },
  ];
}

/**
 * Section 6.3: Deterministic Self-Generated Extra Strategy Variants up to activeStrategyCap
 */
export function generateExtraStrategyVariants(params: {
  existingStrategies: AiClStrategyDefinition[];
  blacklistedIds: Set<string>;
  cap: number;
  nowIso?: string;
}): AiClStrategyDefinition[] {
  const { existingStrategies, blacklistedIds, cap, nowIso = new Date().toISOString() } = params;
  const activeExisting = existingStrategies.filter((s) => !blacklistedIds.has(s.id));
  const usedIds = new Set([
    ...existingStrategies.map((s) => s.id),
    ...Array.from(blacklistedIds),
  ]);

  if (activeExisting.length >= cap) {
    return existingStrategies;
  }

  const candidateSpecs: Array<{
    prefix: 'DF' | 'H';
    name: string;
    description: string;
    family: AiClContractFamily;
    defaultContractType: AiClContractType;
    rule: AiClStrategyRuleSpec;
  }> = [];

  const windows = [10, 50, 100, 200];
  const filters: Array<{ kind: AiClFilterKind; label: string }> = [
    { kind: 'none', label: 'raw window' },
    { kind: 'calm', label: 'calm-tick filter' },
    { kind: 'volatile', label: 'volatile-tick filter' },
    { kind: 'high_zone', label: 'high-digit (>=5) guard' },
    { kind: 'mid_digits', label: 'mid-digit (2-8) guard' },
    { kind: 'no_repeat_5', label: '5-tick no-repeat filter' },
  ];

  // Parametric + combined Differs variants
  const diffBases: Array<{
    baseRule: AiClBaseRuleKind;
    title: string;
    waitTouches: number;
    gapThreshold: number;
  }> = [
    { baseRule: 'DF1', title: 'Least-Digit', waitTouches: 1, gapThreshold: 15 },
    { baseRule: 'DF2', title: 'Touch-Least', waitTouches: 1, gapThreshold: 15 },
    { baseRule: 'DF4', title: 'Cold-Gap', waitTouches: 1, gapThreshold: 10 },
    { baseRule: 'DF4', title: 'Deep-Cold-Gap', waitTouches: 1, gapThreshold: 25 },
    { baseRule: 'DF5', title: 'Hot-Exhaustion', waitTouches: 2, gapThreshold: 15 },
    { baseRule: 'DF6', title: 'Gap-Then-Hit', waitTouches: 1, gapThreshold: 15 },
    { baseRule: 'DF7', title: 'Streak-Break-3x', waitTouches: 3, gapThreshold: 15 },
    { baseRule: 'DF8', title: 'Bottom-3-Touch', waitTouches: 1, gapThreshold: 15 },
  ];

  for (const db of diffBases) {
    for (const w of windows) {
      for (const f of filters) {
        if (f.kind === 'none' && w === 20) continue;
        candidateSpecs.push({
          prefix: 'DF',
          name: `${db.title} N=${w}${f.kind !== 'none' ? ` + ${f.label}` : ''}`,
          description: `${db.title} (N=${w}, gap>=${db.gapThreshold}, touches=${db.waitTouches}) with ${f.label}.`,
          family: 'DIGITDIFF',
          defaultContractType: 'DIGITDIFF',
          rule: {
            baseRule: db.baseRule,
            windowN: w,
            waitTouches: db.waitTouches,
            gapThreshold: db.gapThreshold,
            filter: f.kind,
          },
        });
      }
    }
  }

  // Parametric + combined Hybrid variants
  const hybridBases: Array<{
    baseRule: AiClBaseRuleKind;
    title: string;
    contract: AiClContractType;
  }> = [
    { baseRule: 'H1a', title: 'EO-RF Minor-Parity', contract: 'DIGITEVEN' },
    { baseRule: 'H1b', title: 'EO-RF Major-Parity', contract: 'DIGITEVEN' },
    { baseRule: 'H1c', title: 'EO-RF Momentum', contract: 'CALL' },
    { baseRule: 'H1d', title: 'EO-RF Reversion', contract: 'PUT' },
    { baseRule: 'H2b', title: 'O4/U5 Rare-Zone', contract: 'DIGITUNDER' },
    { baseRule: 'H3', title: 'Quad-Hybrid Rotate', contract: 'DIGITEVEN' },
  ];

  for (const hb of hybridBases) {
    for (const w of [10, 50, 100]) {
      for (const f of filters.slice(0, 3)) {
        candidateSpecs.push({
          prefix: 'H',
          name: `${hb.title} N=${w}${f.kind !== 'none' ? ` + ${f.label}` : ''}`,
          description: `${hb.title} (N=${w}) with ${f.label} and ×2.1 alternation.`,
          family: 'HYBRID',
          defaultContractType: hb.contract,
          rule: {
            baseRule: hb.baseRule,
            windowN: w,
            waitTouches: 1,
            gapThreshold: 15,
            filter: f.kind,
          },
        });
      }
    }
  }

  const ruleKey = (r: AiClStrategyRuleSpec) =>
    `${r.baseRule}:${r.windowN}:${r.waitTouches}:${r.gapThreshold}:${r.filter}`;
  const existingKeys = new Set(existingStrategies.map((s) => ruleKey(s.rule)));

  let nextDfNum = 11;
  let nextHNum = 4;
  for (const s of existingStrategies) {
    if (s.id.startsWith('DF')) {
      const n = Number(s.id.slice(2));
      if (Number.isFinite(n) && n >= nextDfNum) nextDfNum = n + 1;
    } else if (s.id.startsWith('H') && !['H1a', 'H1b', 'H1c', 'H1d', 'H2a', 'H2b', 'H2c', 'H3'].includes(s.id)) {
      const n = Number(s.id.slice(1));
      if (Number.isFinite(n) && n >= nextHNum) nextHNum = n + 1;
    }
  }

  const additions: AiClStrategyDefinition[] = [];
  let activeCount = activeExisting.length;
  // Interleave DF and H candidates so both families grow evenly
  const dfCands = candidateSpecs.filter((c) => c.prefix === 'DF');
  const hCands = candidateSpecs.filter((c) => c.prefix === 'H');
  const interleaved: typeof candidateSpecs = [];
  const maxLen = Math.max(dfCands.length, hCands.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < dfCands.length) interleaved.push(dfCands[i]);
    if (i < hCands.length) interleaved.push(hCands[i]);
  }

  for (const cand of interleaved) {
    if (activeCount >= cap) break;
    const rk = ruleKey(cand.rule);
    if (existingKeys.has(rk)) continue;

    let id = '';
    if (cand.prefix === 'DF') {
      while (usedIds.has(`DF${nextDfNum}`)) nextDfNum++;
      id = `DF${nextDfNum++}`;
    } else {
      while (usedIds.has(`H${nextHNum}`)) nextHNum++;
      id = `H${nextHNum++}`;
    }
    usedIds.add(id);
    existingKeys.add(rk);
    additions.push({
      id,
      name: cand.name,
      description: cand.description,
      family: cand.family,
      defaultContractType: cand.defaultContractType,
      isBuiltIn: false,
      createdAt: nowIso,
      rule: cand.rule,
    });
    activeCount++;
  }

  return [...existingStrategies, ...additions];
}

export function createInitialRuntimeState(
  strategy: AiClStrategyDefinition,
  market: string,
  seriesStartBalance: number,
  config: AiClConfig
): AiClStrategyRuntimeState {
  const baseStake = computeProportionalBaseStake(
    seriesStartBalance,
    strategy.family,
    config.maxStakeUser,
    config.differsMartingaleMultiplier,
    config.differsAutoStake !== false
  );
  return {
    strategyId: strategy.id,
    market,
    currentStep: 0,
    currentStake: baseStake,
    seriesStartBalance: round2(seriesStartBalance),
    seriesCumulativeLoss: 0,
    cooldownRemainingTicks: 0,
    hybridPhase:
      strategy.rule.baseRule === 'H1c' || strategy.rule.baseRule === 'H1d' ? 'RF' : 'EO',
    hybridRotationIndex: 0,
    overUnderToggle: strategy.defaultContractType === 'DIGITUNDER' ? 'DIGITUNDER' : 'DIGITOVER',
    armedDigit: null,
    armedTicksRemaining: 0,
    lastSignalTickEpoch: null,
    tradesInCurrentCycle: 0,
  };
}

function passesTickFilter(ticks: AiClTick[], filter: AiClFilterKind): { ok: boolean; reason?: string } {
  if (filter === 'none') return { ok: true };
  const lastDigits = ticks.map((t) => t.lastDigit);

  if (filter === 'high_zone') {
    if (lastDigits.length < 3) return { ok: false, reason: 'Waiting for >=3 ticks for high-zone guard' };
    const last3 = lastDigits.slice(-3);
    if (!last3.every((d) => d >= 5)) {
      return { ok: false, reason: `High-zone filter waiting (last 3: ${last3.join(',')})` };
    }
    return { ok: true };
  }

  if (filter === 'no_repeat_5') {
    if (lastDigits.length < 5) return { ok: false, reason: 'Waiting for >=5 ticks for uniqueness guard' };
    const last5 = lastDigits.slice(-5);
    if (new Set(last5).size !== 5) {
      return { ok: false, reason: `No-repeat-5 filter waiting (last 5: ${last5.join(',')})` };
    }
    return { ok: true };
  }

  if (filter === 'calm' || filter === 'volatile') {
    if (ticks.length < 11) return { ok: false, reason: 'Waiting for 11 ticks to measure dispersion' };
    const recent = ticks.slice(-11);
    const diffs: number[] = [];
    for (let i = 1; i < recent.length; i++) {
      diffs.push(Math.abs(recent[i].quote - recent[i - 1].quote));
    }
    const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const latestDiff = diffs[diffs.length - 1];
    if (filter === 'calm' && mean > 0 && latestDiff > mean * 1.15) {
      return { ok: false, reason: 'Calm-tick filter waiting for lower tick dispersion' };
    }
    if (filter === 'volatile' && latestDiff < mean * 0.9) {
      return { ok: false, reason: 'Volatile-tick filter waiting for expansion tick' };
    }
    return { ok: true };
  }

  return { ok: true };
}

function computeDigitStats(digits: number[]): {
  counts: number[];
  gaps: number[];
  leastDigit: number;
  hottestDigit: number;
  bottom3: number[];
} {
  const counts = Array.from({ length: 10 }, () => 0);
  for (const d of digits) {
    if (d >= 0 && d <= 9) counts[d]++;
  }
  const gaps = Array.from({ length: 10 }, (_, d) => {
    for (let i = digits.length - 1, gap = 0; i >= 0; i--, gap++) {
      if (digits[i] === d) return gap;
    }
    return digits.length;
  });

  const rankedAsc = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].sort((a, b) => {
    if (counts[a] !== counts[b]) return counts[a] - counts[b];
    return gaps[b] - gaps[a];
  });
  const rankedDesc = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].sort((a, b) => {
    if (counts[b] !== counts[a]) return counts[b] - counts[a];
    return gaps[a] - gaps[b];
  });

  return {
    counts,
    gaps,
    leastDigit: rankedAsc[0],
    hottestDigit: rankedDesc[0],
    bottom3: rankedAsc.slice(0, 3),
  };
}

export interface AiClSignalDecision {
  action: 'TRADE' | 'WAIT';
  contractType: AiClContractType;
  barrierOrDigit: number | null;
  reason: string;
  nextStatePatch?: Partial<AiClStrategyRuntimeState>;
}

/**
 * Section 6: Pure Strategy Signal Evaluation (Hybrid & Digit Differs)
 */
export function evaluateStrategySignal(params: {
  strategy: AiClStrategyDefinition;
  state: AiClStrategyRuntimeState;
  ticks: AiClTick[];
}): AiClSignalDecision {
  const { strategy, state, ticks } = params;
  const { baseRule, windowN, waitTouches, gapThreshold, filter } = strategy.rule;
  const requiredTicks = Math.max(20, windowN);

  if (ticks.length < requiredTicks) {
    return {
      action: 'WAIT',
      contractType: strategy.defaultContractType,
      barrierOrDigit: null,
      reason: `Warming up tick history (${ticks.length}/${requiredTicks})`,
    };
  }

  const filterCheck = passesTickFilter(ticks, filter);
  if (!filterCheck.ok) {
    return {
      action: 'WAIT',
      contractType: strategy.defaultContractType,
      barrierOrDigit: null,
      reason: filterCheck.reason || 'Filter condition not met',
    };
  }

  const windowTicks = ticks.slice(-windowN);
  const windowDigits = windowTicks.map((t) => t.lastDigit);
  const latestTick = ticks[ticks.length - 1];
  const prevTick = ticks[ticks.length - 2];
  const latestDigit = latestTick.lastDigit;

  // ---------- HYBRID STRATEGIES ----------
  if (strategy.family === 'HYBRID') {
    const evenCount = windowDigits.filter((d) => d % 2 === 0).length;
    const oddCount = windowDigits.length - evenCount;
    const lowZoneCount = windowDigits.filter((d) => d <= 4).length;
    const highZoneCount = windowDigits.length - lowZoneCount;
    const delta = latestTick.quote - prevTick.quote;

    if (baseRule === 'H1a' || baseRule === 'H1b' || baseRule === 'H1c' || baseRule === 'H1d') {
      if (state.hybridPhase === 'EO') {
        const pickLessFrequent = baseRule === 'H1a' || baseRule === 'H1d';
        const contractType: AiClContractType = pickLessFrequent
          ? evenCount <= oddCount
            ? 'DIGITEVEN'
            : 'DIGITODD'
          : evenCount >= oddCount
          ? 'DIGITEVEN'
          : 'DIGITODD';
        return {
          action: 'TRADE',
          contractType,
          barrierOrDigit: null,
          reason: `${strategy.id} EO phase (${evenCount}E/${oddCount}O over ${windowN} ticks) -> ${contractType}`,
        };
      }
      // Rise/Fall phase
      if (delta === 0) {
        return {
          action: 'WAIT',
          contractType: 'CALL',
          barrierOrDigit: null,
          reason: `${strategy.id} RF phase waiting for non-flat tick`,
        };
      }
      const reverse = baseRule === 'H1d' || baseRule === 'H1b';
      const contractType: AiClContractType = reverse
        ? delta > 0
          ? 'PUT'
          : 'CALL'
        : delta > 0
        ? 'CALL'
        : 'PUT';
      return {
        action: 'TRADE',
        contractType,
        barrierOrDigit: null,
        reason: `${strategy.id} RF phase (${delta > 0 ? 'tick up' : 'tick down'}) -> ${contractType}`,
      };
    }

    if (baseRule === 'H2a') {
      const ct = state.overUnderToggle;
      return {
        action: 'TRADE',
        contractType: ct,
        barrierOrDigit: ct === 'DIGITOVER' ? 4 : 5,
        reason: `${strategy.id} alternating ${ct === 'DIGITOVER' ? 'Over 4' : 'Under 5'}`,
      };
    }

    if (baseRule === 'H2b') {
      if (state.currentStep > 0) {
        const ct = state.overUnderToggle;
        return {
          action: 'TRADE',
          contractType: ct,
          barrierOrDigit: ct === 'DIGITOVER' ? 4 : 5,
          reason: `${strategy.id} recovery step ${state.currentStep} -> ${ct === 'DIGITOVER' ? 'Over 4' : 'Under 5'}`,
        };
      }
      const ct: AiClContractType = lowZoneCount < highZoneCount ? 'DIGITUNDER' : 'DIGITOVER';
      return {
        action: 'TRADE',
        contractType: ct,
        barrierOrDigit: ct === 'DIGITOVER' ? 4 : 5,
        reason: `${strategy.id} under-represented zone (0-4:${lowZoneCount}, 5-9:${highZoneCount}) -> ${ct}`,
        nextStatePatch: { overUnderToggle: ct },
      };
    }

    if (baseRule === 'H2c') {
      if (state.currentStep > 0) {
        const ct = state.overUnderToggle;
        return {
          action: 'TRADE',
          contractType: ct,
          barrierOrDigit: ct === 'DIGITOVER' ? 4 : 5,
          reason: `${strategy.id} alternating recovery -> ${ct === 'DIGITOVER' ? 'Over 4' : 'Under 5'}`,
        };
      }
      const lastTwo = ticks.slice(-2).map((t) => t.lastDigit);
      if (lastTwo.every((d) => d >= 5)) {
        return {
          action: 'TRADE',
          contractType: 'DIGITOVER',
          barrierOrDigit: 4,
          reason: `${strategy.id} last 2 ticks (${lastTwo.join(',')}) in 5-9 zone -> Over 4`,
          nextStatePatch: { overUnderToggle: 'DIGITOVER' },
        };
      }
      if (lastTwo.every((d) => d <= 4)) {
        return {
          action: 'TRADE',
          contractType: 'DIGITUNDER',
          barrierOrDigit: 5,
          reason: `${strategy.id} last 2 ticks (${lastTwo.join(',')}) in 0-4 zone -> Under 5`,
          nextStatePatch: { overUnderToggle: 'DIGITUNDER' },
        };
      }
      return {
        action: 'WAIT',
        contractType: 'DIGITOVER',
        barrierOrDigit: 4,
        reason: `${strategy.id} waiting for 2 consecutive digits in same 0-4 or 5-9 zone`,
      };
    }

    // H3 Dual Hybrid 4-way rotation: Even/Odd -> Rise/Fall -> Over 4 -> Under 5
    const rot = state.hybridRotationIndex % 4;
    if (rot === 0) {
      const ct: AiClContractType = evenCount <= oddCount ? 'DIGITEVEN' : 'DIGITODD';
      return {
        action: 'TRADE',
        contractType: ct,
        barrierOrDigit: null,
        reason: `${strategy.id} cycle [Even/Odd] (${evenCount}E/${oddCount}O) -> ${ct}`,
      };
    }
    if (rot === 1) {
      if (delta === 0) {
        return {
          action: 'WAIT',
          contractType: 'CALL',
          barrierOrDigit: null,
          reason: `${strategy.id} cycle [Rise/Fall] waiting for non-flat tick`,
        };
      }
      const ct: AiClContractType = delta > 0 ? 'CALL' : 'PUT';
      return {
        action: 'TRADE',
        contractType: ct,
        barrierOrDigit: null,
        reason: `${strategy.id} cycle [Rise/Fall] -> ${ct}`,
      };
    }
    if (rot === 2) {
      return {
        action: 'TRADE',
        contractType: 'DIGITOVER',
        barrierOrDigit: 4,
        reason: `${strategy.id} cycle [Over 4]`,
      };
    }
    return {
      action: 'TRADE',
      contractType: 'DIGITUNDER',
      barrierOrDigit: 5,
      reason: `${strategy.id} cycle [Under 5]`,
    };
  }

  // ---------- DIGIT DIFFERS STRATEGIES ----------
  const { counts, gaps, leastDigit, hottestDigit, bottom3 } = computeDigitStats(windowDigits);
  const fullGaps = computeDigitStats(ticks.map((t) => t.lastDigit)).gaps;

  const allowDigit = (d: number): boolean => {
    if (filter === 'mid_digits' && (d < 2 || d > 8)) return false;
    return true;
  };

  if (baseRule === 'DF1' || baseRule === 'DF9') {
    const candidates = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
      .filter(allowDigit)
      .sort((a, b) => (counts[a] !== counts[b] ? counts[a] - counts[b] : gaps[b] - gaps[a]));
    const picked = candidates[0] ?? leastDigit;
    return {
      action: 'TRADE',
      contractType: 'DIGITDIFF',
      barrierOrDigit: picked,
      reason: `${strategy.id} least-appeared digit ${picked} (${counts[picked]}/${windowN} ticks)`,
    };
  }

  if (baseRule === 'DF2' || baseRule === 'DF10') {
    const candidates = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
      .filter((d) => (baseRule === 'DF10' ? d >= 2 && d <= 8 : allowDigit(d)))
      .sort((a, b) => (counts[a] !== counts[b] ? counts[a] - counts[b] : gaps[b] - gaps[a]));
    const target = candidates[0];
    if (target === undefined) {
      return {
        action: 'WAIT',
        contractType: 'DIGITDIFF',
        barrierOrDigit: null,
        reason: `${strategy.id} no eligible digit`,
      };
    }
    if (latestDigit === target) {
      return {
        action: 'TRADE',
        contractType: 'DIGITDIFF',
        barrierOrDigit: target,
        reason: `${strategy.id} least digit ${target} touched on latest tick`,
      };
    }
    return {
      action: 'WAIT',
      contractType: 'DIGITDIFF',
      barrierOrDigit: target,
      reason: `${strategy.id} waiting for least digit ${target} to touch (latest=${latestDigit})`,
    };
  }

  if (baseRule === 'DF3') {
    const last10 = ticks.slice(-10).map((t) => t.lastDigit);
    const countLast10 = last10.filter((d) => d === leastDigit).length;
    if (leastDigit < 5 && countLast10 >= 2) {
      return {
        action: 'TRADE',
        contractType: 'DIGITDIFF',
        barrierOrDigit: leastDigit,
        reason: `${strategy.id} least digit ${leastDigit} < 5 appeared ${countLast10}x in last 10 ticks`,
      };
    }
    return {
      action: 'WAIT',
      contractType: 'DIGITDIFF',
      barrierOrDigit: leastDigit,
      reason: `${strategy.id} waiting (least=${leastDigit}, last10_count=${countLast10})`,
    };
  }

  if (baseRule === 'DF4') {
    const coldCandidates = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
      .filter((d) => fullGaps[d] >= gapThreshold && allowDigit(d))
      .sort((a, b) => fullGaps[b] - fullGaps[a]);
    if (coldCandidates.length > 0) {
      const picked = coldCandidates[0];
      return {
        action: 'TRADE',
        contractType: 'DIGITDIFF',
        barrierOrDigit: picked,
        reason: `${strategy.id} cold digit ${picked} absent for ${fullGaps[picked]} ticks (>= ${gapThreshold})`,
      };
    }
    return {
      action: 'WAIT',
      contractType: 'DIGITDIFF',
      barrierOrDigit: null,
      reason: `${strategy.id} waiting for any digit gap >= ${gapThreshold} (max gap=${Math.max(...fullGaps)})`,
    };
  }

  if (baseRule === 'DF5') {
    const reqStreak = Math.max(2, waitTouches);
    const tail = ticks.slice(-reqStreak).map((t) => t.lastDigit);
    if (tail.every((d) => d === hottestDigit) && allowDigit(hottestDigit)) {
      return {
        action: 'TRADE',
        contractType: 'DIGITDIFF',
        barrierOrDigit: hottestDigit,
        reason: `${strategy.id} hottest digit ${hottestDigit} hit ${reqStreak}x in a row`,
      };
    }
    return {
      action: 'WAIT',
      contractType: 'DIGITDIFF',
      barrierOrDigit: hottestDigit,
      reason: `${strategy.id} waiting for hot digit ${hottestDigit} (${counts[hottestDigit]}x) to repeat ${reqStreak}x`,
    };
  }

  if (baseRule === 'DF6') {
    // If previously armed on prior tick, trigger 1 tick later
    if (state.armedDigit !== null && state.armedTicksRemaining <= 0) {
      const triggeredDigit = state.armedDigit;
      return {
        action: 'TRADE',
        contractType: 'DIGITDIFF',
        barrierOrDigit: triggeredDigit,
        reason: `${strategy.id} gap-then-hit firing 1 tick after ${triggeredDigit} landed`,
        nextStatePatch: { armedDigit: null, armedTicksRemaining: 0 },
      };
    }
    // Check if latest tick broke a long gap (>= gapThreshold before this tick)
    const priorDigits = ticks.slice(0, -1).map((t) => t.lastDigit);
    const priorGaps = computeDigitStats(priorDigits).gaps;
    if (priorGaps[latestDigit] >= gapThreshold && allowDigit(latestDigit)) {
      return {
        action: 'WAIT',
        contractType: 'DIGITDIFF',
        barrierOrDigit: latestDigit,
        reason: `${strategy.id} digit ${latestDigit} ended ${priorGaps[latestDigit]}-tick gap; armed for next tick`,
        nextStatePatch: { armedDigit: latestDigit, armedTicksRemaining: 0 },
      };
    }
    return {
      action: 'WAIT',
      contractType: 'DIGITDIFF',
      barrierOrDigit: null,
      reason: `${strategy.id} waiting for digit with gap >= ${gapThreshold} to hit once`,
    };
  }

  if (baseRule === 'DF7') {
    const reqStreak = Math.max(2, waitTouches);
    const tail = ticks.slice(-reqStreak).map((t) => t.lastDigit);
    if (tail.every((d) => d === latestDigit) && allowDigit(latestDigit)) {
      return {
        action: 'TRADE',
        contractType: 'DIGITDIFF',
        barrierOrDigit: latestDigit,
        reason: `${strategy.id} digit ${latestDigit} repeated ${reqStreak}x in a row`,
      };
    }
    return {
      action: 'WAIT',
      contractType: 'DIGITDIFF',
      barrierOrDigit: null,
      reason: `${strategy.id} waiting for any digit to repeat ${reqStreak}x (latest=${latestDigit})`,
    };
  }

  // DF8 Bottom-3 Rotation
  const allowedBottom3 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
    .filter(allowDigit)
    .sort((a, b) => (counts[a] !== counts[b] ? counts[a] - counts[b] : gaps[b] - gaps[a]))
    .slice(0, 3);
  const bottomSet = allowedBottom3.length > 0 ? allowedBottom3 : bottom3;
  if (bottomSet.includes(latestDigit)) {
    return {
      action: 'TRADE',
      contractType: 'DIGITDIFF',
      barrierOrDigit: latestDigit,
      reason: `${strategy.id} bottom-3 digit ${latestDigit} appeared [${bottomSet.join(',')}]`,
    };
  }
  return {
    action: 'WAIT',
    contractType: 'DIGITDIFF',
    barrierOrDigit: null,
    reason: `${strategy.id} waiting for bottom-3 [${bottomSet.join(',')}] (latest=${latestDigit})`,
  };
}

/**
 * Evaluate exact settlement on live Deriv ticks (used by virtual sim & deterministic testing)
 */
export function evaluateTickContractOutcome(params: {
  contractType: AiClContractType;
  barrierOrDigit: number | null;
  entrySpot: number;
  exitSpot: number;
  symbol: string;
  stake: number;
}): { won: boolean; profit: number; payout: number; exitDigit: number } {
  const { contractType, barrierOrDigit, entrySpot, exitSpot, symbol, stake } = params;
  const exitDigit = extractAiClLastDigit(exitSpot, symbol);
  let won = false;

  switch (contractType) {
    case 'DIGITEVEN':
      won = exitDigit % 2 === 0;
      break;
    case 'DIGITODD':
      won = exitDigit % 2 === 1;
      break;
    case 'CALL':
      won = exitSpot > entrySpot;
      break;
    case 'PUT':
      won = exitSpot < entrySpot;
      break;
    case 'DIGITOVER':
      won = exitDigit > Number(barrierOrDigit ?? 4);
      break;
    case 'DIGITUNDER':
      won = exitDigit < Number(barrierOrDigit ?? 5);
      break;
    case 'DIGITDIFF':
      won = exitDigit !== Number(barrierOrDigit ?? 0);
      break;
  }

  // Deriv realistic synthetic contract payout ratios:
  // ~95% return on High-Payout (0.95x), ~9.8% return on Digit Differs (0.098x)
  const netReturnRate = contractType === 'DIGITDIFF' ? 0.098 : 0.95;
  const profit = won ? round2(stake * netReturnRate) : round2(-stake);
  const payout = won ? round2(stake + profit) : 0;
  return { won, profit, payout, exitDigit };
}

export function createEmptyPerformanceRecord(params: {
  strategy: AiClStrategyDefinition;
  market: string;
  nowIso?: string;
}): AiClPerformanceRecord {
  const { strategy, market, nowIso = new Date().toISOString() } = params;
  return {
    key: `${strategy.id}::${market}`,
    strategyId: strategy.id,
    description: strategy.description,
    family: strategy.family,
    contractType: strategy.defaultContractType,
    market,
    tradesTotal: 0,
    wins: 0,
    losses: 0,
    winRate: null,
    hasSufficientSample: false,
    netProfitLoss: 0,
    grossProfit: 0,
    grossLoss: 0,
    profitFactor: 0,
    maxDrawdown: 0,
    peakEquity: 0,
    currentEquity: 0,
    longestLossStreak: 0,
    currentLossStreak: 0,
    stoplossHits: 0,
    strikeReasons: [],
    status: 'TESTING',
    approvedWinRate: null,
    retestStatus: 'NONE',
    retestStartTrades: null,
    retestStartWins: null,
    retestTargetTrades: 25,
    initialTestWinRate: null,
    retestWinRate: null,
    recentOutcomes: [],
    compositeScore: 0,
    lastUpdated: nowIso,
    createdAt: strategy.createdAt,
  };
}

/**
 * Section 7.2: Composite Score Formula
 * composite_score =
 *   (win_rate * 0.40) +
 *   (profit_factor_normalized * 0.25) +
 *   ((1 - max_drawdown_normalized) * 0.20) +
 *   ((1 - stoploss_hits / 3) * 0.15)
 */
export function computeCompositeScore(params: {
  winRateFraction: number;
  profitFactor: number;
  maxDrawdown: number;
  referenceBalance: number;
  stoplossHits: number;
  maxStrikes?: number;
}): number {
  const {
    winRateFraction,
    profitFactor,
    maxDrawdown,
    referenceBalance,
    stoplossHits,
    maxStrikes = 3,
  } = params;
  const wrNorm = clamp(winRateFraction, 0, 1);
  const pfNorm = clamp(profitFactor / 3.0, 0, 1);
  const ddNorm = clamp(maxDrawdown / Math.max(1, referenceBalance), 0, 1);
  const slPenalty = clamp(stoplossHits / Math.max(1, maxStrikes), 0, 1);
  const raw = wrNorm * 0.4 + pfNorm * 0.25 + (1 - ddNorm) * 0.2 + (1 - slPenalty) * 0.15;
  return Math.round(raw * 10000) / 10000;
}

export interface AiClSettlementTransition {
  updatedRecord: AiClPerformanceRecord;
  updatedState: AiClStrategyRuntimeState;
  stoplossTriggered: boolean;
  chainAborted: boolean;
  disqualifiedNow: boolean;
  demotedFromApproved: boolean;
  enteredRetestNow: boolean;
  verifiedAndSavedNow: boolean;
  disqualificationReason?: string;
}

/**
 * Settle a single trade into per-(strategy, market) performance record & per-strategy martingale state.
 */
export function settleStrategyTrade(params: {
  strategy: AiClStrategyDefinition;
  record: AiClPerformanceRecord;
  state: AiClStrategyRuntimeState;
  contractType: AiClContractType;
  stake: number;
  won: boolean;
  profit: number;
  balanceAfter: number;
  config: AiClConfig;
  nowIso?: string;
}): AiClSettlementTransition {
  const {
    strategy,
    record,
    state,
    contractType,
    stake,
    won,
    profit,
    balanceAfter,
    config,
    nowIso = new Date().toISOString(),
  } = params;

  const tradesTotal = record.tradesTotal + 1;
  const wins = record.wins + (won ? 1 : 0);
  const losses = record.losses + (won ? 0 : 1);
  const winRateFraction = wins / tradesTotal;
  const hasSufficientSample = tradesTotal >= config.minTradesBeforeRanking;
  const winRate = hasSufficientSample ? Math.round(winRateFraction * 10000) / 100 : null;

  const netProfitLoss = round2(record.netProfitLoss + profit);
  const grossProfit = round2(record.grossProfit + (profit > 0 ? profit : 0));
  const grossLoss = round2(record.grossLoss + (profit < 0 ? Math.abs(profit) : 0));
  const profitFactor =
    grossLoss > 0 ? Math.round((grossProfit / grossLoss) * 1000) / 1000 : grossProfit > 0 ? 3.0 : 0;

  const currentEquity = netProfitLoss;
  const peakEquity = round2(Math.max(record.peakEquity, currentEquity));
  const drawdownNow = round2(Math.max(0, peakEquity - currentEquity));
  const maxDrawdown = round2(Math.max(record.maxDrawdown, drawdownNow));

  const currentLossStreak = won ? 0 : record.currentLossStreak + 1;
  const longestLossStreak = Math.max(record.longestLossStreak, currentLossStreak);
  const recentOutcomes = [...record.recentOutcomes, won].slice(-50);

  // Update per-strategy martingale & alternation state
  const plan = computeRecoverabilityPlan({
    balance: balanceAfter,
    seriesStartBalance: won ? balanceAfter : state.seriesStartBalance,
    family: strategy.family,
    config,
  });
  const multiplier =
    strategy.family === 'DIGITDIFF'
      ? config.differsMartingaleMultiplier
      : config.hybridMartingaleMultiplier;

  let nextStep = state.currentStep;
  let nextStake = state.currentStake;
  let nextSeriesStartBalance = state.seriesStartBalance;
  let nextSeriesCumulativeLoss = state.seriesCumulativeLoss;
  let nextCooldown = state.cooldownRemainingTicks;
  let nextHybridPhase = state.hybridPhase;
  let nextRotationIndex = state.hybridRotationIndex;
  let nextOverUnderToggle = state.overUnderToggle;
  let stoplossTriggered = false;
  let chainAborted = false;
  let strikeReason = '';

  const useDiffersAutoStake = strategy.family === 'DIGITDIFF' && config.differsAutoStake !== false;

  if (won) {
    nextStep = 0;
    nextSeriesStartBalance = round2(balanceAfter);
    nextSeriesCumulativeLoss = 0;
    nextStake = computeProportionalBaseStake(
      balanceAfter,
      strategy.family,
      config.maxStakeUser,
      config.differsMartingaleMultiplier,
      config.differsAutoStake !== false
    );
    nextRotationIndex = 0;
  } else {
    nextSeriesCumulativeLoss = round2(state.seriesCumulativeLoss + Math.abs(profit));
    const lossPctOfSeries =
      state.seriesStartBalance > 0
        ? (nextSeriesCumulativeLoss / state.seriesStartBalance) * 100
        : 100;

    // Alternation updates on loss for hybrid strategies
    if (strategy.family === 'HYBRID') {
      if (
        strategy.rule.baseRule === 'H1a' ||
        strategy.rule.baseRule === 'H1b' ||
        strategy.rule.baseRule === 'H1c' ||
        strategy.rule.baseRule === 'H1d'
      ) {
        nextHybridPhase = state.hybridPhase === 'EO' ? 'RF' : 'EO';
      } else if (
        strategy.rule.baseRule === 'H2a' ||
        strategy.rule.baseRule === 'H2b' ||
        strategy.rule.baseRule === 'H2c'
      ) {
        nextOverUnderToggle = state.overUnderToggle === 'DIGITOVER' ? 'DIGITUNDER' : 'DIGITOVER';
      } else if (strategy.rule.baseRule === 'H3') {
        nextRotationIndex = (state.hybridRotationIndex + 1) % 4;
      }
    }

    const candidateNextStep = state.currentStep + 1;
    const candidateNextStake = round2(stake * multiplier);
    const maxStakeAllowed = useDiffersAutoStake
      ? Math.min(PLATFORM_MAX_STAKE, balanceAfter)
      : Math.min(PLATFORM_MAX_STAKE, config.maxStakeUser, balanceAfter);
    const riskCapAllowed = round2(
      state.seriesStartBalance * (config.riskCapPctOfSeriesBalance / 100)
    );

    const hitsSeriesStoploss = lossPctOfSeries >= config.stoplossPctOfSeriesBalance;
    const exceedsChainCap =
      candidateNextStake > maxStakeAllowed ||
      candidateNextStake > balanceAfter ||
      round2(nextSeriesCumulativeLoss + candidateNextStake) > riskCapAllowed + 1e-6 ||
      (plan.maxStep >= 0 && candidateNextStep > plan.maxStep && candidateNextStake > balanceAfter);

    if (hitsSeriesStoploss || exceedsChainCap) {
      stoplossTriggered = true;
      chainAborted = exceedsChainCap && !hitsSeriesStoploss;
      strikeReason = hitsSeriesStoploss
        ? `Series stop-loss reached (${lossPctOfSeries.toFixed(1)}% >= ${config.stoplossPctOfSeriesBalance}%)`
        : `CHAIN_ABORTED at step ${state.currentStep} (next stake $${candidateNextStake.toFixed(
            2
          )} exceeds balance/cap $${Math.min(balanceAfter, maxStakeAllowed).toFixed(2)})`;
      nextStep = 0;
      nextSeriesStartBalance = round2(balanceAfter);
      nextSeriesCumulativeLoss = 0;
      nextStake = computeProportionalBaseStake(
        balanceAfter,
        strategy.family,
        config.maxStakeUser,
        config.differsMartingaleMultiplier,
        config.differsAutoStake !== false
      );
      nextCooldown = config.cooldownTicksAfterAbort;
    } else {
      nextStep = candidateNextStep;
      nextStake = candidateNextStake;
    }
  }

  let stoplossHits = record.stoplossHits + (stoplossTriggered ? 1 : 0);
  const strikeReasons = strikeReason
    ? [...record.strikeReasons, `${nowIso}: ${strikeReason}`]
    : record.strikeReasons;

  let status: AiClStrategyStatus = record.status;
  let approvedWinRate = record.approvedWinRate;
  let retestStatus: AiClRetestStatus = record.retestStatus ?? 'NONE';
  let retestStartTrades = record.retestStartTrades ?? null;
  let retestStartWins = record.retestStartWins ?? null;
  let retestTargetTrades = record.retestTargetTrades || config.retestTradesRequired;
  let initialTestWinRate = record.initialTestWinRate ?? null;
  let retestWinRate = record.retestWinRate ?? null;

  let disqualifiedNow = false;
  let demotedFromApproved = false;
  let enteredRetestNow = false;
  let verifiedAndSavedNow = false;
  let disqualificationReason: string | undefined;

  const overallWinPct = Math.round(winRateFraction * 10000) / 100;
  const minSavedWr = config.minSavedWinRatePct ?? 75;
  const requiredRetestTrades = Math.max(5, config.retestTradesRequired ?? 25);

  if (stoplossHits >= config.maxStoplossStrikes) {
    status = 'DISQUALIFIED';
    retestStatus = 'NONE';
    disqualifiedNow = record.status !== 'DISQUALIFIED';
    disqualificationReason = `NOT LEGIT — ${stoplossHits}/${config.maxStoplossStrikes} stop-loss strikes (${strikeReason || 'max strikes reached'})`;
  } else {
    if (status === 'APPROVED' && recentOutcomes.length >= 50) {
      const rollingWinPct = (recentOutcomes.filter(Boolean).length / recentOutcomes.length) * 100;
      if (approvedWinRate !== null && approvedWinRate - rollingWinPct > 8) {
        status = 'TESTING';
        approvedWinRate = null;
        demotedFromApproved = true;
      }
    }

    // Two-stage (>75%) Test -> Retest -> Save verification pipeline
    if (retestStatus === 'NONE') {
      if (
        tradesTotal >= config.minTradesBeforeRanking &&
        overallWinPct > minSavedWr &&
        netProfitLoss > 0 &&
        stoplossHits <= 1
      ) {
        retestStatus = 'RETESTING';
        retestStartTrades = tradesTotal;
        retestStartWins = wins;
        retestTargetTrades = requiredRetestTrades;
        initialTestWinRate = overallWinPct;
        retestWinRate = null;
        if (status !== 'APPROVED') {
          status = 'RETESTING';
        }
        enteredRetestNow = true;
      }
    } else if (retestStatus === 'RETESTING') {
      const startTrades = retestStartTrades ?? tradesTotal;
      const startWins = retestStartWins ?? wins;
      const targetTrades = retestTargetTrades || requiredRetestTrades;
      const rTrades = tradesTotal - startTrades;
      const rWins = wins - startWins;
      const rWinPct = rTrades > 0 ? Math.round((rWins / rTrades) * 10000) / 100 : null;
      retestWinRate = rWinPct;

      if (stoplossTriggered || overallWinPct <= minSavedWr) {
        retestStatus = 'NONE';
        retestStartTrades = null;
        retestStartWins = null;
        retestWinRate = null;
        if (status === 'RETESTING') status = 'TESTING';
      } else if (rTrades >= targetTrades) {
        if ((rWinPct ?? 0) > minSavedWr && overallWinPct > minSavedWr && netProfitLoss > 0 && stoplossHits <= 1) {
          retestStatus = 'VERIFIED';
          status = 'APPROVED';
          approvedWinRate = approvedWinRate ?? overallWinPct;
          verifiedAndSavedNow = true;
        } else {
          retestStatus = 'NONE';
          retestStartTrades = null;
          retestStartWins = null;
          if (status === 'RETESTING') status = 'TESTING';
        }
      }
    } else if (retestStatus === 'VERIFIED') {
      if (overallWinPct <= minSavedWr || netProfitLoss <= 0) {
        retestStatus = 'NONE';
        retestStartTrades = null;
        retestStartWins = null;
        if (status === 'RETESTING') status = 'TESTING';
      }
    }
  }

  const compositeScore = computeCompositeScore({
    winRateFraction,
    profitFactor,
    maxDrawdown,
    referenceBalance: Math.max(20, state.seriesStartBalance || balanceAfter || 100),
    stoplossHits,
    maxStrikes: config.maxStoplossStrikes,
  });

  const updatedRecord: AiClPerformanceRecord = {
    ...record,
    contractType,
    tradesTotal,
    wins,
    losses,
    winRate,
    hasSufficientSample,
    netProfitLoss,
    grossProfit,
    grossLoss,
    profitFactor,
    maxDrawdown,
    peakEquity,
    currentEquity,
    longestLossStreak,
    currentLossStreak,
    stoplossHits,
    strikeReasons,
    status,
    approvedWinRate,
    retestStatus,
    retestStartTrades,
    retestStartWins,
    retestTargetTrades,
    initialTestWinRate,
    retestWinRate,
    recentOutcomes,
    compositeScore,
    lastUpdated: nowIso,
  };

  const updatedState: AiClStrategyRuntimeState = {
    ...state,
    currentStep: nextStep,
    currentStake: nextStake,
    seriesStartBalance: nextSeriesStartBalance,
    seriesCumulativeLoss: nextSeriesCumulativeLoss,
    cooldownRemainingTicks: nextCooldown,
    hybridPhase: nextHybridPhase,
    hybridRotationIndex: nextRotationIndex,
    overUnderToggle: nextOverUnderToggle,
    tradesInCurrentCycle: state.tradesInCurrentCycle + 1,
  };

  return {
    updatedRecord,
    updatedState,
    stoplossTriggered,
    chainAborted,
    disqualifiedNow,
    demotedFromApproved,
    enteredRetestNow,
    verifiedAndSavedNow,
    disqualificationReason,
  };
}

/**
 * Section 7.3: Approval Re-Ranking across all non-disqualified records in each family.
 * APPROVED iff:
 *   1. tradesTotal >= minTradesBeforeRanking (default 100)
 *   2. stoplossHits <= 1
 *   3. netProfitLoss > 0
 *   4. In top 5 within its contract family
 */
export function recomputeApprovalsAndRankings(params: {
  records: AiClPerformanceRecord[];
  blacklistedIds: Set<string>;
  config: AiClConfig;
}): {
  records: AiClPerformanceRecord[];
  newlyApproved: AiClPerformanceRecord[];
} {
  const { records, blacklistedIds, config } = params;
  const newlyApproved: AiClPerformanceRecord[] = [];

  const sanitized = records.map((r) => {
    if (blacklistedIds.has(r.strategyId) || r.stoplossHits >= config.maxStoplossStrikes) {
      return r.status === 'DISQUALIFIED' ? r : { ...r, status: 'DISQUALIFIED' as const };
    }
    return r;
  });

  const families: AiClContractFamily[] = ['HYBRID', 'DIGITDIFF'];
  const top5KeysByFamily = new Set<string>();

  for (const fam of families) {
    const eligible = sanitized
      .filter(
        (r) =>
          r.family === fam &&
          r.status !== 'DISQUALIFIED' &&
          r.tradesTotal >= config.minTradesBeforeRanking &&
          r.stoplossHits <= 1 &&
          r.netProfitLoss > 0
      )
      .sort((a, b) => b.compositeScore - a.compositeScore);

    for (const r of eligible.slice(0, 5)) {
      top5KeysByFamily.add(r.key);
    }
  }

  const nextRecords = sanitized.map((r) => {
    if (r.status === 'DISQUALIFIED') return r;
    const isTop5 = top5KeysByFamily.has(r.key);
    const isVerifiedOver75 =
      r.retestStatus === 'VERIFIED' &&
      (r.winRate ?? 0) > (config.minSavedWinRatePct ?? 75) &&
      r.netProfitLoss > 0;
    if (isTop5 || isVerifiedOver75) {
      if (r.status !== 'APPROVED') {
        const winPct = r.tradesTotal > 0 ? Math.round((r.wins / r.tradesTotal) * 10000) / 100 : 0;
        const approvedRec: AiClPerformanceRecord = {
          ...r,
          status: 'APPROVED',
          approvedWinRate: r.approvedWinRate ?? winPct,
        };
        newlyApproved.push(approvedRec);
        return approvedRec;
      }
      return r;
    }
    if (r.status === 'APPROVED') {
      return {
        ...r,
        status: r.retestStatus === 'RETESTING' ? ('RETESTING' as const) : ('TESTING' as const),
        approvedWinRate: null,
      };
    }
    return r;
  });

  return { records: nextRecords, newlyApproved };
}

export function upsertSavedBestStrategy(params: {
  existing: AiClSavedBestStrategy[];
  strategy: AiClStrategyDefinition;
  record: AiClPerformanceRecord;
  nowIso?: string;
}): AiClSavedBestStrategy[] {
  const { existing, strategy, record, nowIso = new Date().toISOString() } = params;
  const overallWinRate =
    record.tradesTotal > 0 ? Math.round((record.wins / record.tradesTotal) * 10000) / 100 : 0;
  const initialTestTrades = record.retestStartTrades ?? record.tradesTotal;
  const retestTrades = Math.max(0, record.tradesTotal - initialTestTrades);
  const prev = existing.find((e) => e.key === record.key);
  const entry: AiClSavedBestStrategy = {
    key: record.key,
    strategyId: strategy.id,
    strategyName: strategy.name,
    description: strategy.description,
    family: strategy.family,
    contractType: record.contractType,
    market: record.market,
    initialTestTrades,
    initialTestWinRate: record.initialTestWinRate ?? overallWinRate,
    retestTrades: retestTrades > 0 ? retestTrades : record.retestTargetTrades,
    retestWinRate: record.retestWinRate ?? overallWinRate,
    overallTrades: record.tradesTotal,
    overallWins: record.wins,
    overallWinRate,
    netProfitLoss: record.netProfitLoss,
    profitFactor: record.profitFactor,
    maxDrawdown: record.maxDrawdown,
    stoplossHits: record.stoplossHits,
    compositeScore: record.compositeScore,
    savedAt: prev?.savedAt ?? nowIso,
    lastVerifiedAt: nowIso,
  };
  return [entry, ...existing.filter((e) => e.key !== record.key)].sort(
    (a, b) => b.overallWinRate - a.overallWinRate || b.compositeScore - a.compositeScore
  );
}

export interface AiClPreTradeCheckInput {
  mode: AiClOperatingMode;
  strategy: AiClStrategyDefinition;
  record: AiClPerformanceRecord;
  state: AiClStrategyRuntimeState;
  stake: number;
  balance: number;
  sessionStartingBalance: number;
  sessionPnl: number;
  ticks: AiClTick[];
  nowMs: number;
  blacklistedIds: Set<string>;
  config: AiClConfig;
  hasActiveAccount: boolean;
}

export interface AiClPreTradeCheckResult {
  allowed: boolean;
  reason: string;
  eventType?: AiClEventType;
}

/**
 * Section 9: Pre-Trade Safety Checks (Active Connected Account)
 */
export function runPreTradeSafetyChecks(input: AiClPreTradeCheckInput): AiClPreTradeCheckResult {
  const {
    strategy,
    record,
    state,
    stake,
    balance,
    sessionStartingBalance,
    sessionPnl,
    ticks,
    nowMs,
    blacklistedIds,
    config,
    hasActiveAccount,
  } = input;

  if (blacklistedIds.has(strategy.id) || record.status === 'DISQUALIFIED') {
    return {
      allowed: false,
      reason: `Strategy ${strategy.id} is permanently DISQUALIFIED (NOT LEGIT).`,
      eventType: 'STRATEGY_DISQUALIFIED',
    };
  }

  if (!hasActiveAccount) {
    return {
      allowed: false,
      reason: 'Active Deriv account is disconnected. Connect your account to trade.',
      eventType: 'PAUSED',
    };
  }

  if (state.cooldownRemainingTicks > 0) {
    return {
      allowed: false,
      reason: `${strategy.id} in post-abort cooldown (${state.cooldownRemainingTicks} ticks remaining).`,
      eventType: 'WAIT',
    };
  }

  const bypassDailyLossForEndlessDemo =
    input.mode === 'DEMO' && config.demoCapitalTargetEnabled;

  if (!bypassDailyLossForEndlessDemo) {
    const dailyLossLimitAmount = round2(sessionStartingBalance * (config.dailyLossLimitPct / 100));
    if (sessionPnl <= -dailyLossLimitAmount && dailyLossLimitAmount > 0) {
      return {
        allowed: false,
        reason: `Daily loss limit reached (${config.dailyLossLimitPct}% / -$${dailyLossLimitAmount.toFixed(2)}).`,
        eventType: 'PAUSED',
      };
    }

    if (config.dailyProfitTarget > 0 && sessionPnl >= config.dailyProfitTarget) {
      return {
        allowed: false,
        reason: `Daily profit target reached (+$${config.dailyProfitTarget.toFixed(2)}).`,
        eventType: 'PAUSED',
      };
    }
  }

  if (!Number.isFinite(stake) || stake < PLATFORM_MIN_STAKE) {
    return {
      allowed: false,
      reason: `Computed stake $${Number(stake || 0).toFixed(2)} is below Deriv minimum ($0.35).`,
      eventType: 'PAUSED',
    };
  }

  if (stake > balance) {
    return {
      allowed: false,
      reason: `Stake $${stake.toFixed(2)} exceeds current balance $${balance.toFixed(2)}.`,
      eventType: 'CHAIN_ABORTED',
    };
  }

  const useDiffersAutoStake = strategy.family === 'DIGITDIFF' && config.differsAutoStake !== false;
  const maxAllowed = useDiffersAutoStake
    ? Math.min(PLATFORM_MAX_STAKE, balance)
    : Math.min(PLATFORM_MAX_STAKE, config.maxStakeUser);
  if (stake > maxAllowed) {
    return {
      allowed: false,
      reason: `Stake $${stake.toFixed(2)} exceeds configured max stake $${maxAllowed.toFixed(2)}.`,
      eventType: 'CHAIN_ABORTED',
    };
  }

  const minHistory = Math.max(20, strategy.rule.windowN);
  if (ticks.length < minHistory) {
    return {
      allowed: false,
      reason: `Tick buffer warming up for ${record.market} (${ticks.length}/${minHistory}).`,
      eventType: 'WAIT',
    };
  }

  const latestTick = ticks[ticks.length - 1];
  const tickAgeMs = nowMs - latestTick.receivedAt;
  if (tickAgeMs > config.maxTickAgeMs) {
    return {
      allowed: false,
      reason: `Latest tick for ${record.market} is stale (${Math.round(tickAgeMs / 1000)}s > ${Math.round(
        config.maxTickAgeMs / 1000
      )}s).`,
      eventType: 'WAIT',
    };
  }

  return { allowed: true, reason: 'All pre-trade safety checks passed.' };
}

export function buildLeaderboard(params: {
  records: AiClPerformanceRecord[];
  family?: AiClContractFamily | 'ALL';
  market?: string | 'ALL';
  limit?: number;
}): AiClPerformanceRecord[] {
  const { records, family = 'ALL', market = 'ALL', limit = 10 } = params;
  return records
    .filter((r) => {
      if (r.status === 'DISQUALIFIED') return false;
      if (family !== 'ALL' && r.family !== family) return false;
      if (market !== 'ALL' && r.market !== market) return false;
      return r.tradesTotal > 0;
    })
    .sort((a, b) => {
      if (a.hasSufficientSample !== b.hasSufficientSample) {
        return a.hasSufficientSample ? -1 : 1;
      }
      if (a.status !== b.status) {
        if (a.status === 'APPROVED') return -1;
        if (b.status === 'APPROVED') return 1;
      }
      if (b.compositeScore !== a.compositeScore) {
        return b.compositeScore - a.compositeScore;
      }
      return b.netProfitLoss - a.netProfitLoss;
    })
    .slice(0, limit);
}

export function buildAiClReport(params: {
  mode: AiClOperatingMode;
  activeStrategyId: string | null;
  activeMarket: string | null;
  activeState: AiClStrategyRuntimeState | null;
  activeRecoverability: AiClRecoverabilityPlan | null;
  balance: number;
  sessionStartingBalance: number;
  sessionPnl: number;
  sessionMaxDrawdown: number;
  records: AiClPerformanceRecord[];
  disqualified: AiClDisqualificationEntry[];
  config: AiClConfig;
  nowIso?: string;
}): AiClReport {
  const {
    mode,
    activeStrategyId,
    activeMarket,
    activeState,
    activeRecoverability,
    balance,
    sessionStartingBalance,
    sessionPnl,
    sessionMaxDrawdown,
    records,
    disqualified,
    config,
    nowIso = new Date().toISOString(),
  } = params;

  const dailyLimitAmount = round2(sessionStartingBalance * (config.dailyLossLimitPct / 100));
  const dailyLossUsed = sessionPnl < 0 ? Math.abs(sessionPnl) : 0;
  const dailyLossRemaining = round2(Math.max(0, dailyLimitAmount - dailyLossUsed));

  return {
    generatedAt: nowIso,
    mode,
    activeStrategyId,
    activeMarket,
    activeMartingaleStep: activeState?.currentStep ?? 0,
    activeWorstCaseExposure: activeRecoverability?.worstCaseExposure ?? 0,
    balance: round2(balance),
    sessionPnl: round2(sessionPnl),
    maxSessionDrawdown: round2(sessionMaxDrawdown),
    dailyLossRemaining,
    leaderboard: buildLeaderboard({ records, limit: 10 }),
    disqualified,
  };
}

export interface AiClCalibrationDecision {
  phase: 'NONE' | 'RESET_REQUIRED' | 'BURN_TRADE' | 'READY';
  burnStake: number | null;
  reason: string;
}

/**
 * Computes whether an active Demo account needs reset, a Rise/Fall burn trade
 * ($5,000 first if excess > 5000, then exact remaining excess down to targetCapital),
 * or is calibrated and ready for strategy testing.
 */
export function evaluateCalibrationNeed(params: {
  mode: AiClOperatingMode;
  balance: number;
  targetCapital: number;
  enabled: boolean;
  cycleCalibrated: boolean;
  burnCap?: number;
}): AiClCalibrationDecision {
  const { mode, balance, targetCapital, enabled, cycleCalibrated, burnCap = 5000 } = params;
  if (mode !== 'DEMO' || !enabled) {
    return {
      phase: 'NONE',
      burnStake: null,
      reason: 'Demo capital calibration inactive.',
    };
  }

  const target = clamp(round2(targetCapital), 1, 9500);
  const bal = round2(Math.max(0, balance));
  const maxChunk = clamp(round2(burnCap), 1, 5000);

  if (bal < PLATFORM_MIN_STAKE) {
    return {
      phase: 'RESET_REQUIRED',
      burnStake: null,
      reason: `Account blown ($${bal.toFixed(2)} < $0.35) — resetting demo to $10,000 and recalibrating to $${target.toFixed(2)}.`,
    };
  }

  if (cycleCalibrated) {
    return {
      phase: 'READY',
      burnStake: null,
      reason: `Testing on calibrated capital (balance $${bal.toFixed(2)}, target $${target.toFixed(2)}).`,
    };
  }

  const lowerBound = Math.max(PLATFORM_MIN_STAKE, round2(target - 0.34));
  if (bal < lowerBound) {
    return {
      phase: 'RESET_REQUIRED',
      burnStake: null,
      reason: `Balance $${bal.toFixed(2)} is below target capital $${target.toFixed(2)} — resetting demo account.`,
    };
  }

  const excess = round2(bal - target);
  if (excess <= 0.34) {
    return {
      phase: 'READY',
      burnStake: null,
      reason: `Balance $${bal.toFixed(2)} calibrated to target $${target.toFixed(2)}.`,
    };
  }

  const burnStake = round2(excess > maxChunk ? maxChunk : excess);
  if (burnStake < PLATFORM_MIN_STAKE) {
    return {
      phase: 'READY',
      burnStake: null,
      reason: `Balance $${bal.toFixed(2)} within $0.35 of target $${target.toFixed(2)}.`,
    };
  }

  return {
    phase: 'BURN_TRADE',
    burnStake,
    reason: `Calibrating $${bal.toFixed(2)} → $${target.toFixed(2)}: Rise/Fall $${burnStake.toFixed(2)} (1 tick).`,
  };
}

export function shouldTreatAsBlownDemoAccount(params: {
  mode: AiClOperatingMode;
  enabled: boolean;
  balance: number;
  plan?: AiClRecoverabilityPlan | null;
  safetyResult?: AiClPreTradeCheckResult | null;
}): boolean {
  const { mode, enabled, balance, plan, safetyResult } = params;
  if (mode !== 'DEMO' || !enabled) return false;
  if (!Number.isFinite(balance) || balance < PLATFORM_MIN_STAKE) return true;
  if (plan && !plan.canTrade) return true;
  if (
    safetyResult &&
    !safetyResult.allowed &&
    safetyResult.eventType === 'PAUSED' &&
    !/disconnected/i.test(safetyResult.reason)
  ) {
    return true;
  }
  return false;
}

