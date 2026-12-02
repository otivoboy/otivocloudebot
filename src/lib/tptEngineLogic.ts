export type TpTContractType =
  | 'DIGITMATCH'
  | 'DIGITDIFF'
  | 'DIGITOVER'
  | 'DIGITUNDER'
  | 'DIGITEVEN'
  | 'DIGITODD'
  | 'CALL'
  | 'PUT'
  | 'ACCU';

export interface TpTMarketOption {
  symbol: string;
  label: string;
  decimals: number;
}

export const TPT_DATA_APP_ID = '34SRQBBtI5nwEFQqmc3se';
export const TPT_WS_DEFAULT_APP_ID = '1089';

export interface TpTTickEndpoint {
  url: string;
  appId: string;
  headers?: Record<string, string>;
}

export function resolveTpTTickEndpoints(
  creds?: { authMode?: string | null; appId?: string | null } | null
): TpTTickEndpoint[] {
  const rawAppId = creds?.appId?.trim();
  const authMode = creds?.authMode ?? undefined;

  if (authMode === 'api_token') {
    const wsAppId = rawAppId || TPT_WS_DEFAULT_APP_ID;
    return [
      {
        url: `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(wsAppId)}`,
        appId: wsAppId,
      },
      {
        url: `wss://api.derivws.com/trading/v1/options/ws/public?app_id=${encodeURIComponent(
          TPT_DATA_APP_ID
        )}`,
        appId: TPT_DATA_APP_ID,
        headers: { 'Deriv-App-ID': TPT_DATA_APP_ID },
      },
    ];
  }

  const publicAppId = rawAppId || TPT_DATA_APP_ID;
  const endpoints: TpTTickEndpoint[] = [
    {
      url: `wss://api.derivws.com/trading/v1/options/ws/public?app_id=${encodeURIComponent(
        publicAppId
      )}`,
      appId: publicAppId,
      headers: { 'Deriv-App-ID': publicAppId },
    },
  ];
  if (publicAppId !== TPT_DATA_APP_ID) {
    endpoints.push({
      url: `wss://api.derivws.com/trading/v1/options/ws/public?app_id=${encodeURIComponent(
        TPT_DATA_APP_ID
      )}`,
      appId: TPT_DATA_APP_ID,
      headers: { 'Deriv-App-ID': TPT_DATA_APP_ID },
    });
  }
  return endpoints;
}

export function shouldAcceptTpTTickEpoch(
  lastEpoch: number | null,
  incomingEpoch: unknown
): boolean {
  if (incomingEpoch === undefined || incomingEpoch === null || incomingEpoch === '') {
    return true;
  }
  const ep = Number(incomingEpoch);
  if (!Number.isFinite(ep) || ep <= 0) {
    return true;
  }
  if (lastEpoch !== null && Number.isFinite(lastEpoch) && ep <= lastEpoch) {
    return false;
  }
  return true;
}

export const MARKET_DECIMALS: Record<string, number> = {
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
};

export const TPT_MARKET_DECIMALS: Record<string, number> = MARKET_DECIMALS;

export const TPT_MARKETS: TpTMarketOption[] = [
  { symbol: '1HZ10V', label: 'Volatility 10 (1s) Index', decimals: MARKET_DECIMALS['1HZ10V'] },
  { symbol: '1HZ15V', label: 'Volatility 15 (1s) Index', decimals: MARKET_DECIMALS['1HZ15V'] },
  { symbol: '1HZ25V', label: 'Volatility 25 (1s) Index', decimals: MARKET_DECIMALS['1HZ25V'] },
  { symbol: '1HZ30V', label: 'Volatility 30 (1s) Index', decimals: MARKET_DECIMALS['1HZ30V'] },
  { symbol: '1HZ50V', label: 'Volatility 50 (1s) Index', decimals: MARKET_DECIMALS['1HZ50V'] },
  { symbol: '1HZ75V', label: 'Volatility 75 (1s) Index', decimals: MARKET_DECIMALS['1HZ75V'] },
  { symbol: '1HZ90V', label: 'Volatility 90 (1s) Index', decimals: MARKET_DECIMALS['1HZ90V'] },
  { symbol: '1HZ100V', label: 'Volatility 100 (1s) Index', decimals: MARKET_DECIMALS['1HZ100V'] },
  { symbol: 'R_10', label: 'Volatility 10 Index', decimals: MARKET_DECIMALS['R_10'] },
  { symbol: 'R_25', label: 'Volatility 25 Index', decimals: MARKET_DECIMALS['R_25'] },
  { symbol: 'R_50', label: 'Volatility 50 Index', decimals: MARKET_DECIMALS['R_50'] },
  { symbol: 'R_75', label: 'Volatility 75 Index', decimals: MARKET_DECIMALS['R_75'] },
  { symbol: 'R_100', label: 'Volatility 100 Index', decimals: MARKET_DECIMALS['R_100'] },
];

export type TpTTradingMode = 'single' | 'hybrid' | 'dual_sync';
export type TpTDualSyncPair = 'rise_fall' | 'over4_under5' | 'even_odd';
export type TpTMarketSwitchMode = 'off' | 'on_loss' | 'on_trade';
export type TpTAnalysisTriggerMode = 'auto' | 'digits' | 'even_odd' | 'rise_fall';
export type TpTEvenOddTarget = 'EVEN' | 'ODD';
export type TpTRiseFallTarget = 'RISE' | 'FALL';
export type TpTDigitBarrierContract =
  | 'DIGITDIFF'
  | 'DIGITMATCH'
  | 'DIGITOVER'
  | 'DIGITUNDER';
export type TpTDigitsMap = Partial<Record<TpTDigitBarrierContract, number | null>>;

export interface TpTMarketAnalysisSummary {
  sampleCount: number;
  recentDigits: number[];
  digitCounts: number[];
  digitPercentages: number[];
  hottestDigit: number;
  coldestDigit: number;
  overDigit: number;
  overWinPct: number;
  underDigit: number;
  underWinPct: number;
  matchDigit: number;
  matchWinPct: number;
  differDigit: number;
  differWinPct: number;
  evenPct: number;
  oddPct: number;
  liveEvenStreak: number;
  liveOddStreak: number;
  risePct: number;
  fallPct: number;
  liveRiseStreak: number;
  liveFallStreak: number;
}

export interface TpTScannedMarketState {
  symbol: string;
  shortLabel: string;
  lastDigit: number | null;
  currentPrice: number | null;
  streak: number;
  targetCount: number;
  sampleCount: number;
  lastDirection: 'RISE' | 'FALL' | 'FLAT' | null;
}

export interface TpTAnalysisRuntimeState {
  enabled: boolean;
  scanAllMarkets?: boolean;
  lockedSymbol?: string | null;
  category: 'digits' | 'even_odd' | 'rise_fall';
  triggered: boolean;
  waitingLabel: string;
  currentStreak: number;
  targetCount: number;
  lastEvaluatedDigit: number | null;
  lastDirection: 'RISE' | 'FALL' | 'FLAT' | null;
  marketStates?: TpTScannedMarketState[];
}

export const TPT_UI_CONTRACT_OPTIONS: {
  value: TpTContractType;
  label: string;
  shortLabel: string;
}[] = [
  { value: 'DIGITDIFF', label: 'Digit Differs', shortLabel: 'Differs' },
  { value: 'DIGITMATCH', label: 'Digit Matches', shortLabel: 'Match' },
  { value: 'DIGITOVER', label: 'Digit Over', shortLabel: 'Over' },
  { value: 'DIGITUNDER', label: 'Digit Under', shortLabel: 'Under' },
  { value: 'DIGITEVEN', label: 'Digit Even', shortLabel: 'Even' },
  { value: 'DIGITODD', label: 'Digit Odd', shortLabel: 'Odd' },
  { value: 'CALL', label: 'Rise', shortLabel: 'Rise' },
  { value: 'PUT', label: 'Fall', shortLabel: 'Fall' },
  { value: 'ACCU', label: 'Accumulator', shortLabel: 'Accumulator' },
];

export const TPT_CONTRACT_OPTIONS: { value: TpTContractType; label: string }[] = [
  { value: 'DIGITMATCH', label: 'Digit Matches' },
  { value: 'DIGITDIFF', label: 'Digit Differs' },
  { value: 'DIGITOVER', label: 'Digit Over' },
  { value: 'DIGITUNDER', label: 'Digit Under' },
  { value: 'DIGITEVEN', label: 'Digit Even' },
  { value: 'DIGITODD', label: 'Digit Odd' },
  { value: 'CALL', label: 'Rise' },
  { value: 'PUT', label: 'Fall' },
  { value: 'ACCU', label: 'Accumulator' },
];

export const TPT_CONTRACT_SHORT_LABELS: Record<TpTContractType, string> = {
  DIGITDIFF: 'Differs',
  DIGITMATCH: 'Match',
  DIGITOVER: 'Over',
  DIGITUNDER: 'Under',
  DIGITEVEN: 'Even',
  DIGITODD: 'Odd',
  CALL: 'Rise',
  PUT: 'Fall',
  ACCU: 'Accumulator',
};

export const TPT_VALID_DIGITS: Record<TpTDigitBarrierContract, number[]> = {
  DIGITDIFF: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  DIGITMATCH: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  DIGITOVER: [0, 1, 2, 3, 4, 5, 6, 7, 8],
  DIGITUNDER: [1, 2, 3, 4, 5, 6, 7, 8, 9],
};

export const TPT_ROTATION_MARKETS: {
  symbol: string;
  shortLabel: string;
  label: string;
  decimals: number;
}[] = [
  { symbol: 'R_10', shortLabel: 'Vol 10', label: 'Volatility 10 Index', decimals: MARKET_DECIMALS.R_10 },
  { symbol: '1HZ10V', shortLabel: 'Vol 10 (1s)', label: 'Volatility 10 (1s) Index', decimals: MARKET_DECIMALS['1HZ10V'] },
  { symbol: '1HZ15V', shortLabel: 'Vol 15 (1s)', label: 'Volatility 15 (1s) Index', decimals: MARKET_DECIMALS['1HZ15V'] },
  { symbol: 'R_25', shortLabel: 'Vol 25', label: 'Volatility 25 Index', decimals: MARKET_DECIMALS.R_25 },
  { symbol: '1HZ25V', shortLabel: 'Vol 25 (1s)', label: 'Volatility 25 (1s) Index', decimals: MARKET_DECIMALS['1HZ25V'] },
  { symbol: '1HZ30V', shortLabel: 'Vol 30 (1s)', label: 'Volatility 30 (1s) Index', decimals: MARKET_DECIMALS['1HZ30V'] },
  { symbol: 'R_50', shortLabel: 'Vol 50', label: 'Volatility 50 Index', decimals: MARKET_DECIMALS.R_50 },
  { symbol: '1HZ50V', shortLabel: 'Vol 50 (1s)', label: 'Volatility 50 (1s) Index', decimals: MARKET_DECIMALS['1HZ50V'] },
  { symbol: 'R_75', shortLabel: 'Vol 75', label: 'Volatility 75 Index', decimals: MARKET_DECIMALS.R_75 },
  { symbol: '1HZ75V', shortLabel: 'Vol 75 (1s)', label: 'Volatility 75 (1s) Index', decimals: MARKET_DECIMALS['1HZ75V'] },
  { symbol: '1HZ90V', shortLabel: 'Vol 90 (1s)', label: 'Volatility 90 (1s) Index', decimals: MARKET_DECIMALS['1HZ90V'] },
  { symbol: 'R_100', shortLabel: 'Vol 100', label: 'Volatility 100 Index', decimals: MARKET_DECIMALS.R_100 },
  { symbol: '1HZ100V', shortLabel: 'Vol 100 (1s)', label: 'Volatility 100 (1s) Index', decimals: MARKET_DECIMALS['1HZ100V'] },
];

export interface TpTDualSyncPairMeta {
  id: TpTDualSyncPair;
  label: string;
  tradeType: 'Dual Rise/Fall' | 'Dual O4/U5' | 'Dual Even/Odd';
  legContracts: [TpTContractType, TpTContractType];
  legLabels: [string, string];
  description: string;
}

export const TPT_DUAL_SYNC_PAIRS: TpTDualSyncPairMeta[] = [
  {
    id: 'rise_fall',
    label: 'Rise / Fall',
    tradeType: 'Dual Rise/Fall',
    legContracts: ['CALL', 'PUT'],
    legLabels: ['Rise', 'Fall'],
    description: 'Simultaneous 1-tick Rise & Fall; Martingale scales only on the losing leg.',
  },
  {
    id: 'over4_under5',
    label: 'Over 4 / Under 5',
    tradeType: 'Dual O4/U5',
    legContracts: ['DIGITOVER', 'DIGITUNDER'],
    legLabels: ['Over', 'Under'],
    description: 'Simultaneous 1-tick Over & Under; Martingale scales only on the losing leg.',
  },
  {
    id: 'even_odd',
    label: 'Even / Odd',
    tradeType: 'Dual Even/Odd',
    legContracts: ['DIGITEVEN', 'DIGITODD'],
    legLabels: ['Even', 'Odd'],
    description: 'Simultaneous 1-tick Even & Odd; Martingale scales only on the losing leg.',
  },
];

export const DEFAULT_TPT_DIGITS: Record<TpTDigitBarrierContract, number | null> = {
  DIGITDIFF: 5,
  DIGITMATCH: 5,
  DIGITOVER: 1,
  DIGITUNDER: 8,
};

export interface TpTAlarm {
  id: string;
  time: string;
  label: string;
  enabled: boolean;
  days?: number[];
  triggeredToday?: string;
}

export interface TpTConfig {
  symbol: string;
  contractType: TpTContractType;
  prediction: number;
  duration: number;
  stake: number;
  takeProfit: number;
  stopLoss: number;
  useZigzag: boolean;
  alternateOnLoss: boolean;
  useMartingale: boolean;
  martingaleValue: number;
  continuousRealOnLoss: boolean;
  autoRestartAfterTp: boolean;
  autoRestartMaxTp: number;
  alarms: TpTAlarm[];
  isAlarmSchedulerEnabled: boolean;
  timezoneOffsetMinutes: number;
  tradingMode: TpTTradingMode;
  hybridTypes: TpTContractType[];
  dualSyncPair: TpTDualSyncPair;
  dualOuPredictions: { over: number; under: number };
  digits: TpTDigitsMap;
  marketSwitchMode: TpTMarketSwitchMode;
  marketSwitchPool: string[];
  recoveryEnabled: boolean;
  recoveryContractType: TpTContractType;
  recoveryDigits: TpTDigitsMap;
  analysisEnabled: boolean;
  analysisScanAllMarkets: boolean;
  analysisTriggerMode: TpTAnalysisTriggerMode;
  analysisWaitDigits: number[];
  analysisOverUnderEnabled: boolean;
  analysisOverUnderCount: number;
  analysisOverUnderSide: 'auto' | 'DIGITOVER' | 'DIGITUNDER';
  analysisEvenOddTarget: TpTEvenOddTarget;
  analysisEvenOddCount: number;
  analysisRiseFallTarget: TpTRiseFallTarget;
  analysisRiseFallCount: number;
  accumulatorGrowthRate: number;
  accumulatorTakeProfit: number;
  virtualEnabled: boolean;
  virtualLossTarget: number;
}

export const DEFAULT_TPT_CONFIG: TpTConfig = {
  symbol: 'R_100',
  contractType: 'DIGITMATCH',
  prediction: 5,
  duration: 1,
  stake: 0.35,
  takeProfit: 50,
  stopLoss: 2997,
  useZigzag: false,
  alternateOnLoss: true,
  useMartingale: false,
  martingaleValue: 2.0,
  continuousRealOnLoss: false,
  autoRestartAfterTp: false,
  autoRestartMaxTp: 50,
  alarms: [],
  isAlarmSchedulerEnabled: true,
  timezoneOffsetMinutes: 0,
  tradingMode: 'single',
  hybridTypes: ['DIGITOVER', 'DIGITUNDER'],
  dualSyncPair: 'even_odd',
  dualOuPredictions: { over: 5, under: 4 },
  digits: { ...DEFAULT_TPT_DIGITS },
  marketSwitchMode: 'off',
  marketSwitchPool: TPT_ROTATION_MARKETS.map((m) => m.symbol),
  recoveryEnabled: false,
  recoveryContractType: 'DIGITOVER',
  recoveryDigits: { ...DEFAULT_TPT_DIGITS },
  analysisEnabled: false,
  analysisScanAllMarkets: false,
  analysisTriggerMode: 'auto',
  analysisWaitDigits: [0, 1],
  analysisOverUnderEnabled: false,
  analysisOverUnderCount: 2,
  analysisOverUnderSide: 'auto',
  analysisEvenOddTarget: 'EVEN',
  analysisEvenOddCount: 3,
  analysisRiseFallTarget: 'RISE',
  analysisRiseFallCount: 3,
  accumulatorGrowthRate: 0.02,
  accumulatorTakeProfit: 1.0,
  virtualEnabled: false,
  virtualLossTarget: 1,
};

export interface TpTTradeRecord {
  id: string;
  seq?: number;
  contractId?: string;
  time: string;
  timestamp?: string;
  startedAt?: string;
  symbol: string;
  contractType: TpTContractType;
  prediction?: number;
  stake: number;
  payout: number;
  status: 'open' | 'won' | 'lost';
  pnl: number;
  entrySpot?: number;
  exitSpot?: number;
  currentSpot?: number;
  liveProfit?: number;
  isValidToSell?: boolean;
  sellPrice?: number;
  martingaleStep?: number;
  entryDigit?: number;
  exitDigit?: number;
  dualLegIndex?: 0 | 1;
  isRecovery?: boolean;
  isVirtual?: boolean;
}

export interface TpTLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'win' | 'loss' | 'warn' | 'error';
  message: string;
}

export interface TpTToast {
  id: number;
  title: string;
  description: string;
  variant: 'default' | 'destructive';
}

export interface TpTSnapshot {
  connected: boolean;
  connectionSource: 'synced' | 'custom' | 'none';
  loginId: string | null;
  accountType: 'REAL' | 'DEMO' | null;
  appId: string | null;
  isVirtual: boolean;
  balance: number | null;
  currency: string;
  isTrading: boolean;
  symbol: string;
  activeMarket?: string;
  currentPrice: number | null;
  lastDigit: number | null;
  totalProfitLoss: number;
  cumulativeProfitLoss?: number;
  totalStake: number;
  totalPayout: number;
  wins: number;
  losses: number;
  virtualTrades: number;
  virtualWins: number;
  virtualLossesStreak: number;
  inRealPhase: boolean;
  hasVirtualToken: boolean;
  virtualLoginId?: string | null;
  virtualBalance?: number | null;
  virtualCurrency?: string | null;
  openContractsCount: number;
  lastTradeResult: 'win' | 'loss' | null;
  consecutiveLosses: number;
  currentStake: number;
  activeContractType: TpTContractType;
  inRecovery?: boolean;
  continuousLossLockedMarket?: string | null;
  recoveryContractType?: TpTContractType | null;
  hybridIndex?: number;
  dualSyncLegStakes?: [number, number] | null;
  dualSyncLegLosses?: [number, number] | null;
  stoppedReason: string | null;
  analysisSummary?: TpTMarketAnalysisSummary | null;
  analysisRuntime?: TpTAnalysisRuntimeState | null;
  config: TpTConfig;
  configUpdatedAt?: number;
  cloudPersisted?: boolean;
  tradeHistory: TpTTradeRecord[];
  logs: TpTLogEntry[];
  lastToast: TpTToast | null;
  error: string | null;
}

export function roundTpTCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isTpTDigitBarrierContract(
  contractType: TpTContractType
): contractType is TpTDigitBarrierContract {
  return (
    contractType === 'DIGITMATCH' ||
    contractType === 'DIGITDIFF' ||
    contractType === 'DIGITOVER' ||
    contractType === 'DIGITUNDER'
  );
}

export function extractTpTLastDigit(quote: number, symbol: string): number {
  if (!Number.isFinite(quote)) return 0;
  const decimals = TPT_MARKET_DECIMALS[symbol] ?? 2;
  const fixed = quote.toFixed(decimals);
  const ch = fixed.charAt(fixed.length - 1);
  const digit = Number(ch);
  return Number.isInteger(digit) && digit >= 0 && digit <= 9 ? digit : 0;
}

function clampValidDigitForContract(
  contractType: TpTDigitBarrierContract,
  value: number
): number {
  const valid = TPT_VALID_DIGITS[contractType];
  const rounded = Math.round(value);
  if (valid.includes(rounded)) return rounded;
  if (rounded < valid[0]) return valid[0];
  return valid[valid.length - 1];
}

function sanitizeDigitsMap(
  rawDigits?: TpTDigitsMap | null,
  fallbackBase: TpTDigitsMap = DEFAULT_TPT_DIGITS
): TpTDigitsMap {
  const result: TpTDigitsMap = {};
  const keys: TpTDigitBarrierContract[] = [
    'DIGITDIFF',
    'DIGITMATCH',
    'DIGITOVER',
    'DIGITUNDER',
  ];
  for (const key of keys) {
    const incoming = rawDigits && key in rawDigits ? rawDigits[key] : fallbackBase[key];
    if (incoming === null) {
      result[key] = null;
    } else if (typeof incoming === 'number' && Number.isFinite(incoming)) {
      result[key] = clampValidDigitForContract(key, incoming);
    } else {
      const fb = fallbackBase[key];
      result[key] =
        fb === null
          ? null
          : typeof fb === 'number' && Number.isFinite(fb)
          ? clampValidDigitForContract(key, fb)
          : TPT_VALID_DIGITS[key][0];
    }
  }
  return result;
}

export function sanitizeTpTConfig(raw?: Partial<TpTConfig> | null): TpTConfig {
  const validContracts = new Set<TpTContractType>(
    TPT_CONTRACT_OPTIONS.map((c) => c.value)
  );
  const validSymbols = new Set<string>(TPT_MARKETS.map((m) => m.symbol));
  const allPoolSymbols = TPT_ROTATION_MARKETS.map((m) => m.symbol);

  const symbol =
    raw?.symbol && validSymbols.has(raw.symbol)
      ? raw.symbol
      : DEFAULT_TPT_CONFIG.symbol;
  const contractType =
    raw?.contractType && validContracts.has(raw.contractType)
      ? raw.contractType
      : DEFAULT_TPT_CONFIG.contractType;

  const predRaw = Number(raw?.prediction ?? DEFAULT_TPT_CONFIG.prediction);
  let prediction = Number.isFinite(predRaw)
    ? Math.max(0, Math.min(9, Math.round(predRaw)))
    : DEFAULT_TPT_CONFIG.prediction;

  const digits = sanitizeDigitsMap(raw?.digits, DEFAULT_TPT_DIGITS);
  if (isTpTDigitBarrierContract(contractType)) {
    const rawDigitEntry = raw?.digits?.[contractType];
    if (raw?.digits && rawDigitEntry !== undefined) {
      if (typeof rawDigitEntry === 'number' && Number.isFinite(rawDigitEntry)) {
        prediction = clampValidDigitForContract(contractType, rawDigitEntry);
      }
    } else if (raw?.prediction !== undefined) {
      const clamped = clampValidDigitForContract(contractType, prediction);
      prediction = clamped;
      digits[contractType] = clamped;
    } else {
      const d = digits[contractType];
      if (typeof d === 'number') {
        prediction = d;
      }
    }
  }

  // Duration on TpT is always fixed to 1 tick (Accumulator ignores duration)
  const duration = 1;

  const tradingMode: TpTTradingMode =
    raw?.tradingMode === 'hybrid' || raw?.tradingMode === 'dual_sync'
      ? raw.tradingMode
      : 'single';

  const minStakeForPrimary = tradingMode === 'single' && contractType === 'ACCU' ? 1 : 0.35;
  const stakeRaw = Number(raw?.stake ?? DEFAULT_TPT_CONFIG.stake);
  const stake = Number.isFinite(stakeRaw)
    ? roundTpTCurrency(Math.max(minStakeForPrimary, stakeRaw))
    : roundTpTCurrency(Math.max(minStakeForPrimary, DEFAULT_TPT_CONFIG.stake));

  const tpRaw = Number(raw?.takeProfit ?? DEFAULT_TPT_CONFIG.takeProfit);
  const takeProfit = Number.isFinite(tpRaw)
    ? roundTpTCurrency(Math.max(0, tpRaw))
    : DEFAULT_TPT_CONFIG.takeProfit;

  const slRaw = Number(raw?.stopLoss ?? DEFAULT_TPT_CONFIG.stopLoss);
  const stopLoss = Number.isFinite(slRaw)
    ? roundTpTCurrency(Math.max(0, slRaw))
    : DEFAULT_TPT_CONFIG.stopLoss;

  const multRaw = Number(raw?.martingaleValue ?? DEFAULT_TPT_CONFIG.martingaleValue);
  const martingaleValue = Number.isFinite(multRaw)
    ? Math.round(Math.max(1.1, Math.min(100, multRaw)) * 100) / 100
    : DEFAULT_TPT_CONFIG.martingaleValue;

  const rawHybrid = Array.isArray(raw?.hybridTypes)
    ? raw.hybridTypes.filter((t): t is TpTContractType => validContracts.has(t))
    : [];
  const hybridTypes: TpTContractType[] =
    rawHybrid.length >= 2 ? rawHybrid : [...DEFAULT_TPT_CONFIG.hybridTypes];

  const dualSyncPair: TpTDualSyncPair =
    raw?.dualSyncPair === 'rise_fall' ||
    raw?.dualSyncPair === 'over4_under5' ||
    raw?.dualSyncPair === 'even_odd'
      ? raw.dualSyncPair
      : DEFAULT_TPT_CONFIG.dualSyncPair;

  const rawOver = Number(
    raw?.dualOuPredictions?.over ?? DEFAULT_TPT_CONFIG.dualOuPredictions.over
  );
  const rawUnder = Number(
    raw?.dualOuPredictions?.under ?? DEFAULT_TPT_CONFIG.dualOuPredictions.under
  );
  const dualOuPredictions = {
    over: Number.isFinite(rawOver) ? Math.max(0, Math.min(8, Math.round(rawOver))) : 5,
    under: Number.isFinite(rawUnder) ? Math.max(1, Math.min(9, Math.round(rawUnder))) : 4,
  };

  const marketSwitchMode: TpTMarketSwitchMode =
    raw?.marketSwitchMode === 'on_loss' || raw?.marketSwitchMode === 'on_trade'
      ? raw.marketSwitchMode
      : 'off';

  const rawPool = Array.isArray(raw?.marketSwitchPool)
    ? Array.from(
        new Set(raw.marketSwitchPool.filter((sym): sym is string => validSymbols.has(sym)))
      )
    : [];
  const marketSwitchPool = rawPool.length >= 2 ? rawPool : allPoolSymbols;

  const recoveryEnabled = Boolean(raw?.recoveryEnabled);
  const recoveryContractType =
    raw?.recoveryContractType && validContracts.has(raw.recoveryContractType)
      ? raw.recoveryContractType
      : DEFAULT_TPT_CONFIG.recoveryContractType;
  const recoveryDigits = sanitizeDigitsMap(raw?.recoveryDigits, DEFAULT_TPT_DIGITS);

  const analysisEnabled = Boolean(raw?.analysisEnabled);
  const analysisScanAllMarkets = Boolean(raw?.analysisScanAllMarkets);
  const analysisTriggerMode: TpTAnalysisTriggerMode =
    raw?.analysisTriggerMode === 'digits' ||
    raw?.analysisTriggerMode === 'even_odd' ||
    raw?.analysisTriggerMode === 'rise_fall'
      ? raw.analysisTriggerMode
      : 'auto';

  const analysisWaitDigits = Array.isArray(raw?.analysisWaitDigits)
    ? Array.from(
        new Set(
          raw.analysisWaitDigits
            .map((d) => Number(d))
            .filter((d) => Number.isInteger(d) && d >= 0 && d <= 9)
        )
      ).sort((a, b) => a - b)
    : [...DEFAULT_TPT_CONFIG.analysisWaitDigits];

  const analysisOverUnderEnabled = Boolean(raw?.analysisOverUnderEnabled);
  const ouCountRaw = Number(
    raw?.analysisOverUnderCount ?? DEFAULT_TPT_CONFIG.analysisOverUnderCount
  );
  const analysisOverUnderCount = Number.isFinite(ouCountRaw)
    ? Math.max(1, Math.min(20, Math.round(ouCountRaw)))
    : DEFAULT_TPT_CONFIG.analysisOverUnderCount;
  const analysisOverUnderSide: 'auto' | 'DIGITOVER' | 'DIGITUNDER' =
    raw?.analysisOverUnderSide === 'DIGITOVER' ||
    raw?.analysisOverUnderSide === 'DIGITUNDER'
      ? raw.analysisOverUnderSide
      : 'auto';

  const analysisEvenOddTarget: TpTEvenOddTarget =
    raw?.analysisEvenOddTarget === 'ODD' ? 'ODD' : 'EVEN';
  const eoRaw = Number(raw?.analysisEvenOddCount ?? DEFAULT_TPT_CONFIG.analysisEvenOddCount);
  const analysisEvenOddCount = Number.isFinite(eoRaw)
    ? Math.max(1, Math.min(20, Math.round(eoRaw)))
    : DEFAULT_TPT_CONFIG.analysisEvenOddCount;

  const analysisRiseFallTarget: TpTRiseFallTarget =
    raw?.analysisRiseFallTarget === 'FALL' ? 'FALL' : 'RISE';
  const rfRaw = Number(raw?.analysisRiseFallCount ?? DEFAULT_TPT_CONFIG.analysisRiseFallCount);
  const analysisRiseFallCount = Number.isFinite(rfRaw)
    ? Math.max(1, Math.min(20, Math.round(rfRaw)))
    : DEFAULT_TPT_CONFIG.analysisRiseFallCount;

  const continuousRealOnLoss = Boolean(raw?.continuousRealOnLoss);
  const autoRestartAfterTp = Boolean(raw?.autoRestartAfterTp);
  const maxTpRaw = Number(
    raw?.autoRestartMaxTp ?? DEFAULT_TPT_CONFIG.autoRestartMaxTp
  );
  const autoRestartMaxTp = Number.isFinite(maxTpRaw)
    ? roundTpTCurrency(Math.max(1, Math.min(1_000_000, maxTpRaw)))
    : DEFAULT_TPT_CONFIG.autoRestartMaxTp;

  const alarms: TpTAlarm[] = Array.isArray(raw?.alarms)
    ? raw.alarms
        .filter((a): a is TpTAlarm => Boolean(a && typeof a === 'object'))
        .map((a, idx): TpTAlarm | null => {
          const timeStr = typeof a.time === 'string' ? a.time.trim() : '';
          const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(timeStr);
          if (!match) return null;
          const hh = Math.max(0, Math.min(23, Number(match[1])));
          const mm = Math.max(0, Math.min(59, Number(match[2])));
          const normalizedTime = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
          const days = Array.isArray(a.days)
            ? Array.from(
                new Set(
                  a.days
                    .map((d) => Number(d))
                    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
                )
              ).sort((x, y) => x - y)
            : [0, 1, 2, 3, 4, 5, 6];
          return {
            id:
              typeof a.id === 'string' && a.id.trim()
                ? a.id.trim()
                : `tpt_alarm_${idx}_${normalizedTime}`,
            time: normalizedTime,
            label: typeof a.label === 'string' ? a.label.trim().slice(0, 64) : '',
            enabled: a.enabled !== false,
            days: days.length > 0 ? days : [0, 1, 2, 3, 4, 5, 6],
            ...(typeof a.triggeredToday === 'string' && a.triggeredToday.trim()
              ? { triggeredToday: a.triggeredToday.trim() }
              : {}),
          };
        })
        .filter((a): a is TpTAlarm => a !== null)
        .slice(0, 50)
    : [];

  const isAlarmSchedulerEnabled =
    raw?.isAlarmSchedulerEnabled === undefined
      ? DEFAULT_TPT_CONFIG.isAlarmSchedulerEnabled
      : Boolean(raw.isAlarmSchedulerEnabled);

  const tzRaw = Number(
    raw?.timezoneOffsetMinutes ?? DEFAULT_TPT_CONFIG.timezoneOffsetMinutes
  );
  const timezoneOffsetMinutes = Number.isFinite(tzRaw)
    ? Math.max(-840, Math.min(840, Math.round(tzRaw)))
    : DEFAULT_TPT_CONFIG.timezoneOffsetMinutes;

  const growthRaw = Number(
    raw?.accumulatorGrowthRate ?? DEFAULT_TPT_CONFIG.accumulatorGrowthRate
  );
  const growthPct = Number.isFinite(growthRaw)
    ? Math.max(1, Math.min(5, Math.round(growthRaw * 100)))
    : Math.round(DEFAULT_TPT_CONFIG.accumulatorGrowthRate * 100);
  const accumulatorGrowthRate = growthPct / 100;

  const atpRaw = Number(
    raw?.accumulatorTakeProfit ?? DEFAULT_TPT_CONFIG.accumulatorTakeProfit
  );
  const accumulatorTakeProfit = Number.isFinite(atpRaw)
    ? roundTpTCurrency(Math.max(0.01, Math.min(1_000_000, atpRaw)))
    : DEFAULT_TPT_CONFIG.accumulatorTakeProfit;

  const virtualEnabled = Boolean(raw?.virtualEnabled);
  const vTargetRaw = Number(
    raw?.virtualLossTarget ?? DEFAULT_TPT_CONFIG.virtualLossTarget
  );
  const virtualLossTarget = Number.isFinite(vTargetRaw)
    ? Math.max(1, Math.min(50, Math.round(vTargetRaw)))
    : DEFAULT_TPT_CONFIG.virtualLossTarget;

  return {
    symbol,
    contractType,
    prediction,
    duration,
    stake,
    takeProfit,
    stopLoss,
    useZigzag: Boolean(raw?.useZigzag),
    alternateOnLoss:
      raw?.alternateOnLoss === undefined
        ? DEFAULT_TPT_CONFIG.alternateOnLoss
        : Boolean(raw.alternateOnLoss),
    useMartingale: Boolean(raw?.useMartingale),
    martingaleValue,
    continuousRealOnLoss,
    autoRestartAfterTp,
    autoRestartMaxTp,
    alarms,
    isAlarmSchedulerEnabled,
    timezoneOffsetMinutes,
    tradingMode,
    hybridTypes,
    dualSyncPair,
    dualOuPredictions,
    digits,
    marketSwitchMode,
    marketSwitchPool,
    recoveryEnabled,
    recoveryContractType,
    recoveryDigits,
    analysisEnabled,
    analysisScanAllMarkets,
    analysisTriggerMode,
    analysisWaitDigits,
    analysisOverUnderEnabled,
    analysisOverUnderCount,
    analysisOverUnderSide,
    analysisEvenOddTarget,
    analysisEvenOddCount,
    analysisRiseFallTarget,
    analysisRiseFallCount,
    accumulatorGrowthRate,
    accumulatorTakeProfit,
    virtualEnabled,
    virtualLossTarget,
  };
}

export function isTpTAccumulatorContract(contractType: TpTContractType): boolean {
  return contractType === 'ACCU';
}

export function usesTpTAccumulator(
  config: Pick<
    TpTConfig,
    'tradingMode' | 'contractType' | 'hybridTypes' | 'recoveryEnabled' | 'recoveryContractType'
  >
): boolean {
  if (config.tradingMode === 'dual_sync') return false;
  if (config.tradingMode === 'single' && config.contractType === 'ACCU') return true;
  if (config.tradingMode === 'hybrid' && config.hybridTypes.includes('ACCU')) return true;
  if (config.recoveryEnabled && config.recoveryContractType === 'ACCU') return true;
  return false;
}

export function resolveTpTNextAccumulatorMarket(params: {
  currentSymbol: string;
  pool: string[];
  openAccuSymbols: Iterable<string>;
}): string | null {
  const validSymbols = new Set<string>(TPT_MARKETS.map((m) => m.symbol));
  const rawUnique = Array.from(
    new Set(params.pool.filter((sym) => validSymbols.has(sym)))
  );
  const candidates =
    rawUnique.length >= 2
      ? rawUnique
      : TPT_ROTATION_MARKETS.map((m) => m.symbol);
  const occupied = new Set(params.openAccuSymbols);
  const n = candidates.length;
  const currentIdx = candidates.indexOf(params.currentSymbol);
  const startIdx = currentIdx >= 0 ? (currentIdx + 1) % n : 0;

  for (let offset = 0; offset < n; offset++) {
    const sym = candidates[(startIdx + offset) % n];
    if (!occupied.has(sym)) {
      return sym;
    }
  }
  return null;
}

export function toggleAlternatingTpTContract(
  current: TpTContractType
): TpTContractType {
  switch (current) {
    case 'CALL':
      return 'PUT';
    case 'PUT':
      return 'CALL';
    case 'DIGITEVEN':
      return 'DIGITODD';
    case 'DIGITODD':
      return 'DIGITEVEN';
    case 'DIGITOVER':
      return 'DIGITUNDER';
    case 'DIGITUNDER':
      return 'DIGITOVER';
    case 'DIGITMATCH':
      return 'DIGITDIFF';
    case 'DIGITDIFF':
      return 'DIGITMATCH';
    case 'ACCU':
      return 'ACCU';
  }
}

export function resolveNextTpTContractForTick(params: {
  activeContractType: TpTContractType;
  useZigzag: boolean;
  dispatchedCount: number;
}): {
  tradeContractType: TpTContractType;
  nextActiveContractType: TpTContractType;
} {
  const { activeContractType, useZigzag } = params;
  if (!useZigzag || activeContractType === 'ACCU') {
    return {
      tradeContractType: activeContractType,
      nextActiveContractType: activeContractType,
    };
  }
  return {
    tradeContractType: activeContractType,
    nextActiveContractType: toggleAlternatingTpTContract(activeContractType),
  };
}

export function isTpTMartingaleActive(
  config: Pick<TpTConfig, 'useMartingale' | 'continuousRealOnLoss'>
): boolean {
  return Boolean(config.useMartingale || config.continuousRealOnLoss);
}

export function computeTpTMartingaleStake(
  config: Pick<TpTConfig, 'stake' | 'useMartingale' | 'martingaleValue' | 'continuousRealOnLoss'>,
  consecutiveLosses: number,
  contractType?: TpTContractType
): number {
  const minFloor = contractType === 'ACCU' ? 1.0 : 0.35;
  const baseStake = roundTpTCurrency(Math.max(minFloor, config.stake));
  if (!isTpTMartingaleActive(config) || consecutiveLosses <= 0) {
    return baseStake;
  }
  const mult = Math.max(1.1, config.martingaleValue);
  return roundTpTCurrency(
    Math.min(1_000_000, baseStake * Math.pow(mult, consecutiveLosses))
  );
}

export type TpTTickDispatchDecision = 'dispatch' | 'queue_after_buy' | 'ignore';

export function resolveTpTTickDispatchGate(params: {
  isTrading: boolean;
  pendingDispatch: boolean;
}): TpTTickDispatchDecision {
  const { isTrading, pendingDispatch } = params;
  if (!isTrading) {
    return 'ignore';
  }
  if (pendingDispatch) {
    return 'queue_after_buy';
  }
  return 'dispatch';
}

export function isTpT1TickInstantDigitContract(
  contractType: TpTContractType
): boolean {
  return contractType !== 'CALL' && contractType !== 'PUT' && contractType !== 'ACCU';
}

export interface TpTTickSample {
  seq: number;
  epoch?: number;
  symbol: string;
  quote: number;
}

export function findTpTFirstTickAfterBuy(params: {
  ticks: TpTTickSample[];
  symbol: string;
  dispatchedTickSeq: number;
  buyStartTime?: number;
}): TpTTickSample | null {
  const { ticks, symbol, dispatchedTickSeq, buyStartTime } = params;
  for (const t of ticks) {
    if (t.symbol !== symbol) continue;
    if (t.seq <= dispatchedTickSeq) continue;
    if (
      buyStartTime !== undefined &&
      t.epoch !== undefined &&
      t.epoch <= buyStartTime
    ) {
      continue;
    }
    return t;
  }
  return null;
}

export function findTpTNextTickAfterEntry(params: {
  ticks: TpTTickSample[];
  symbol: string;
  entryTickSeq: number;
  entryEpoch?: number;
}): TpTTickSample | null {
  const { ticks, symbol, entryTickSeq, entryEpoch } = params;
  for (const t of ticks) {
    if (t.symbol !== symbol) continue;
    if (t.seq <= entryTickSeq) continue;
    if (
      entryEpoch !== undefined &&
      t.epoch !== undefined &&
      t.epoch <= entryEpoch
    ) {
      continue;
    }
    return t;
  }
  return null;
}

export function resolveTpT1TickFastSettlement(params: {
  contractType: TpTContractType;
  prediction?: number;
  symbol: string;
  stake: number;
  potentialPayout: number;
  entrySpot?: number;
  exitSpot?: number;
}): {
  won: boolean;
  entrySpot: number;
  exitSpot: number;
  entryDigit?: number;
  exitDigit?: number;
  payout: number;
  profit: number;
} | null {
  const {
    contractType,
    prediction = 5,
    symbol,
    stake,
    potentialPayout,
    entrySpot,
    exitSpot,
  } = params;

  if (entrySpot === undefined || !Number.isFinite(entrySpot)) {
    return null;
  }

  const isDigit = isTpT1TickInstantDigitContract(contractType);
  const resolvedExitSpot =
    exitSpot !== undefined && Number.isFinite(exitSpot)
      ? exitSpot
      : isDigit
      ? entrySpot
      : undefined;

  if (resolvedExitSpot === undefined || !Number.isFinite(resolvedExitSpot)) {
    return null;
  }

  const evaluated = evaluateTpTContractOutcome({
    contractType,
    prediction,
    entrySpot,
    exitSpot: resolvedExitSpot,
    symbol,
  });
  if (!evaluated) {
    return null;
  }

  const safeStake = roundTpTCurrency(Math.max(0, stake));
  if (evaluated.won) {
    if (!Number.isFinite(potentialPayout) || potentialPayout <= 0) {
      return null;
    }
    const payout = roundTpTCurrency(potentialPayout);
    const profit = roundTpTCurrency(payout - safeStake);
    return {
      won: true,
      entrySpot,
      exitSpot: resolvedExitSpot,
      entryDigit: evaluated.entryDigit,
      exitDigit: evaluated.exitDigit,
      payout,
      profit,
    };
  }

  return {
    won: false,
    entrySpot,
    exitSpot: resolvedExitSpot,
    entryDigit: evaluated.entryDigit,
    exitDigit: evaluated.exitDigit,
    payout: 0,
    profit: roundTpTCurrency(-safeStake),
  };
}

export function countTrailingTpTLosses(
  tradeHistory: Pick<TpTTradeRecord, 'status'>[]
): number {
  let count = 0;
  for (const row of tradeHistory) {
    if (row.status === 'open') continue;
    if (row.status === 'won') break;
    if (row.status === 'lost') count++;
  }
  return count;
}

export type TpTErrorAction = 'fatal_stop' | 'reconnect' | 'retry_next_tick';

export function isTpTHardAuthFailure(message: string): boolean {
  const lower = String(message || '').toLowerCase();
  return (
    lower.includes('invalidtoken') ||
    lower.includes('invalid token') ||
    lower.includes('invalid deriv api token') ||
    lower.includes('token is invalid') ||
    lower.includes('token has expired') ||
    lower.includes('pat authentication failed (401)') ||
    lower.includes('pat authentication failed (403)')
  );
}

export function classifyTpTTradingError(message: string): TpTErrorAction {
  const lower = String(message || '').toLowerCase();
  if (
    lower.includes('insufficient') ||
    lower.includes('not enough balance') ||
    lower.includes('marketisclosed') ||
    lower.includes('market is closed') ||
    lower.includes('market is presently closed') ||
    isTpTHardAuthFailure(lower)
  ) {
    return 'fatal_stop';
  }
  if (
    lower.includes('websocket is not open') ||
    lower.includes('deriv websocket disconnected') ||
    lower.includes('deriv trading connection closed') ||
    lower.includes('connection closed') ||
    lower.includes('authorizationrequired') ||
    lower.includes('please log in') ||
    lower.includes('notauthorized')
  ) {
    return 'reconnect';
  }
  return 'retry_next_tick';
}

export function resolveTpTPredictionDigit(
  contractType: TpTContractType,
  config: Pick<TpTConfig, 'digits' | 'recoveryDigits' | 'prediction'>,
  inRecovery = false,
  rng: () => number = Math.random
): number | undefined {
  if (!isTpTDigitBarrierContract(contractType)) {
    return undefined;
  }
  const map = inRecovery ? config.recoveryDigits : config.digits;
  const configured = map?.[contractType];
  const valid = TPT_VALID_DIGITS[contractType];

  if (configured === null) {
    const idx = Math.floor(Math.max(0, Math.min(0.999999999, rng())) * valid.length);
    return valid[idx] ?? valid[0];
  }
  if (typeof configured === 'number' && Number.isFinite(configured)) {
    return clampValidDigitForContract(contractType, configured);
  }
  return clampValidDigitForContract(contractType, config.prediction ?? valid[0]);
}

export function resolveTpTNextMarket(params: {
  currentSymbol: string;
  defaultSymbol: string;
  mode: TpTMarketSwitchMode;
  pool: string[];
  won?: boolean;
  event: 'on_dispatch' | 'on_settlement';
  lockedSymbol?: string | null;
  continuousLossLockedSymbol?: string | null;
}): string {
  const {
    currentSymbol,
    defaultSymbol,
    mode,
    pool,
    won,
    event,
    lockedSymbol,
    continuousLossLockedSymbol,
  } = params;
  if (lockedSymbol && lockedSymbol.trim().length > 0) {
    return lockedSymbol;
  }
  if (continuousLossLockedSymbol && continuousLossLockedSymbol.trim().length > 0) {
    return continuousLossLockedSymbol;
  }
  if (mode === 'off' || pool.length < 2) {
    return defaultSymbol;
  }
  const shouldSwitch =
    (mode === 'on_trade' && event === 'on_dispatch') ||
    (mode === 'on_loss' && event === 'on_settlement' && won === false);

  if (!shouldSwitch) {
    return pool.includes(currentSymbol) ? currentSymbol : pool[0];
  }
  const idx = pool.indexOf(currentSymbol);
  if (idx === -1) {
    return pool[0];
  }
  return pool[(idx + 1) % pool.length];
}

export function getTpTRequiredTickSymbols(
  config: Pick<TpTConfig, 'symbol' | 'marketSwitchMode' | 'marketSwitchPool'> & {
    analysisEnabled?: boolean;
    analysisScanAllMarkets?: boolean;
    tradingMode?: TpTTradingMode;
    contractType?: TpTContractType;
    hybridTypes?: TpTContractType[];
    recoveryEnabled?: boolean;
    recoveryContractType?: TpTContractType;
  }
): string[] {
  if (config.analysisEnabled && config.analysisScanAllMarkets) {
    return Array.from(new Set([config.symbol, ...TPT_MARKETS.map((m) => m.symbol)]));
  }
  const accuUsed = usesTpTAccumulator({
    tradingMode: config.tradingMode ?? 'single',
    contractType: config.contractType ?? 'DIGITMATCH',
    hybridTypes: config.hybridTypes ?? [],
    recoveryEnabled: Boolean(config.recoveryEnabled),
    recoveryContractType: config.recoveryContractType ?? 'DIGITOVER',
  });
  if (accuUsed) {
    const pool =
      config.marketSwitchPool.length >= 2
        ? config.marketSwitchPool
        : TPT_ROTATION_MARKETS.map((m) => m.symbol);
    return Array.from(new Set([config.symbol, ...pool]));
  }
  if (config.marketSwitchMode !== 'off' && config.marketSwitchPool.length >= 2) {
    return Array.from(new Set([config.symbol, ...config.marketSwitchPool]));
  }
  return [config.symbol];
}

export interface TpTDualSyncLegPlan {
  legIndex: 0 | 1;
  contractType: TpTContractType;
  prediction?: number;
  label: string;
}

export function getTpTDualSyncLegContracts(
  config: Pick<TpTConfig, 'dualSyncPair' | 'dualOuPredictions'>
): [TpTDualSyncLegPlan, TpTDualSyncLegPlan] {
  if (config.dualSyncPair === 'rise_fall') {
    return [
      { legIndex: 0, contractType: 'CALL', label: 'Rise' },
      { legIndex: 1, contractType: 'PUT', label: 'Fall' },
    ];
  }
  if (config.dualSyncPair === 'over4_under5') {
    const over = Math.max(0, Math.min(8, Math.round(config.dualOuPredictions?.over ?? 5)));
    const under = Math.max(1, Math.min(9, Math.round(config.dualOuPredictions?.under ?? 4)));
    return [
      { legIndex: 0, contractType: 'DIGITOVER', prediction: over, label: `Over ${over}` },
      { legIndex: 1, contractType: 'DIGITUNDER', prediction: under, label: `Under ${under}` },
    ];
  }
  return [
    { legIndex: 0, contractType: 'DIGITEVEN', label: 'Even' },
    { legIndex: 1, contractType: 'DIGITODD', label: 'Odd' },
  ];
}

export function reconcileTpTSettlement(params: {
  config: TpTConfig;
  profit: number;
  consecutiveLosses: number;
  activeContractType: TpTContractType;
  inRecovery?: boolean;
  hybridIndex?: number;
}): {
  won: boolean;
  nextConsecutiveLosses: number;
  nextStake: number;
  nextActiveContractType: TpTContractType;
  nextInRecovery: boolean;
  nextHybridIndex: number;
} {
  const {
    config,
    profit,
    consecutiveLosses,
    activeContractType,
    inRecovery = false,
    hybridIndex = 0,
  } = params;
  const won = profit > 0;
  const nextConsecutiveLosses = won ? 0 : consecutiveLosses + 1;
  const hybridLen = Math.max(1, config.hybridTypes?.length ?? 0);
  const safeHybridIdx = ((hybridIndex % hybridLen) + hybridLen) % hybridLen;

  const recoveryActive = Boolean(config.recoveryEnabled) && config.tradingMode !== 'dual_sync';

  if (recoveryActive) {
    if (!won) {
      const nextHybridIndex =
        config.tradingMode === 'hybrid' && !inRecovery
          ? (safeHybridIdx + 1) % hybridLen
          : safeHybridIdx;
      const nextContract = config.recoveryContractType;
      return {
        won,
        nextConsecutiveLosses,
        nextStake: computeTpTMartingaleStake(config, nextConsecutiveLosses, nextContract),
        nextActiveContractType: nextContract,
        nextInRecovery: true,
        nextHybridIndex,
      };
    }
    const baseContract =
      config.tradingMode === 'hybrid'
        ? config.hybridTypes[safeHybridIdx] ?? config.contractType
        : inRecovery
        ? config.contractType
        : activeContractType;
    return {
      won,
      nextConsecutiveLosses,
      nextStake: computeTpTMartingaleStake(config, nextConsecutiveLosses, baseContract),
      nextActiveContractType: baseContract,
      nextInRecovery: false,
      nextHybridIndex: safeHybridIdx,
    };
  }

  if (config.tradingMode === 'hybrid' && config.hybridTypes.length >= 2) {
    const nextHybridIndex = !won ? (safeHybridIdx + 1) % config.hybridTypes.length : safeHybridIdx;
    const nextActiveContractType =
      config.hybridTypes[nextHybridIndex] ?? config.contractType;
    return {
      won,
      nextConsecutiveLosses,
      nextStake: computeTpTMartingaleStake(config, nextConsecutiveLosses, nextActiveContractType),
      nextActiveContractType,
      nextInRecovery: false,
      nextHybridIndex,
    };
  }

  const nextActiveContractType =
    !won && config.alternateOnLoss
      ? toggleAlternatingTpTContract(activeContractType)
      : activeContractType;

  return {
    won,
    nextConsecutiveLosses,
    nextStake: computeTpTMartingaleStake(config, nextConsecutiveLosses, nextActiveContractType),
    nextActiveContractType,
    nextInRecovery: false,
    nextHybridIndex: safeHybridIdx,
  };
}

export function evaluateTpTStopConditions(params: {
  totalProfitLoss: number;
  takeProfit: number;
  stopLoss: number;
}): 'take_profit' | 'stop_loss' | null {
  const { totalProfitLoss, takeProfit, stopLoss } = params;
  if (takeProfit > 0 && totalProfitLoss >= takeProfit) {
    return 'take_profit';
  }
  if (stopLoss > 0 && totalProfitLoss <= -stopLoss) {
    return 'stop_loss';
  }
  return null;
}

export function resolveTpTContinuousLossMarketLock(params: {
  continuousRealOnLoss: boolean;
  won: boolean;
  tradeSymbol: string;
  currentLockedSymbol: string | null;
}): string | null {
  const { continuousRealOnLoss, won, tradeSymbol, currentLockedSymbol } = params;
  if (!continuousRealOnLoss || won) {
    return null;
  }
  return currentLockedSymbol && currentLockedSymbol.trim().length > 0
    ? currentLockedSymbol
    : tradeSymbol;
}

export type TpTAutoResetPolicyAction =
  | 'continue'
  | 'auto_reset_restart'
  | 'stop_overall_tp'
  | 'stop_take_profit'
  | 'stop_stop_loss';

export function evaluateTpTAutoResetAfterTp(params: {
  autoRestartAfterTp: boolean;
  autoRestartMaxTp: number;
  cumulativeProfitLoss: number;
  totalProfitLoss: number;
  takeProfit: number;
  stopLoss: number;
}): {
  action: TpTAutoResetPolicyAction;
  nextAutoRestartAfterTp: boolean;
} {
  const {
    autoRestartAfterTp,
    autoRestartMaxTp,
    cumulativeProfitLoss,
    totalProfitLoss,
    takeProfit,
    stopLoss,
  } = params;

  const safeMaxTp = Math.max(1, Number(autoRestartMaxTp) || 50);
  if (autoRestartAfterTp && cumulativeProfitLoss >= safeMaxTp) {
    return {
      action: 'stop_overall_tp',
      nextAutoRestartAfterTp: false,
    };
  }

  if (stopLoss > 0 && totalProfitLoss <= -stopLoss) {
    return {
      action: 'stop_stop_loss',
      nextAutoRestartAfterTp: autoRestartAfterTp,
    };
  }

  if (takeProfit > 0 && totalProfitLoss >= takeProfit) {
    if (autoRestartAfterTp) {
      return {
        action: 'auto_reset_restart',
        nextAutoRestartAfterTp: true,
      };
    }
    return {
      action: 'stop_take_profit',
      nextAutoRestartAfterTp: false,
    };
  }

  return {
    action: 'continue',
    nextAutoRestartAfterTp: autoRestartAfterTp,
  };
}

export function evaluateTpTDueAlarms(params: {
  alarms: TpTAlarm[];
  isAlarmSchedulerEnabled: boolean;
  isTrading: boolean;
  timezoneOffsetMinutes: number;
  nowUtcMs?: number;
}): {
  dueAlarm: TpTAlarm | null;
  todayKey: string;
  hm: string;
  dayOfWeek: number;
} {
  const nowUtcMs = params.nowUtcMs ?? Date.now();
  const offsetMin = Number.isFinite(params.timezoneOffsetMinutes)
    ? params.timezoneOffsetMinutes
    : 0;
  const localMs = nowUtcMs - offsetMin * 60_000;
  const localDate = new Date(localMs);
  const hh = String(localDate.getUTCHours()).padStart(2, '0');
  const mm = String(localDate.getUTCMinutes()).padStart(2, '0');
  const hm = `${hh}:${mm}`;
  const todayKey = localDate.toISOString().slice(0, 10);
  const dayOfWeek = localDate.getUTCDay();

  if (
    !params.isAlarmSchedulerEnabled ||
    params.isTrading ||
    !Array.isArray(params.alarms) ||
    params.alarms.length === 0
  ) {
    return { dueAlarm: null, todayKey, hm, dayOfWeek };
  }

  for (const alarm of params.alarms) {
    if (!alarm.enabled) continue;
    if (alarm.time !== hm) continue;
    if (alarm.days && alarm.days.length > 0 && !alarm.days.includes(dayOfWeek)) continue;
    if (alarm.triggeredToday === todayKey) continue;
    return { dueAlarm: alarm, todayKey, hm, dayOfWeek };
  }

  return { dueAlarm: null, todayKey, hm, dayOfWeek };
}

function parseSpotNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

export function extractTpTPocEntrySpot(poc: any): number | undefined {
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
      parseSpotNumber(startItem?.tick) ??
      parseSpotNumber(startItem?.tick_display_value) ??
      parseSpotNumber(startItem?.quote);
    if (auditSpot !== undefined) return auditSpot;
  }

  if (Array.isArray(poc.tick_stream) && poc.tick_stream.length > 0) {
    const firstTick = poc.tick_stream[0];
    const tsSpot =
      parseSpotNumber(firstTick?.tick) ??
      parseSpotNumber(firstTick?.tick_display_value) ??
      parseSpotNumber(firstTick?.quote);
    if (tsSpot !== undefined) return tsSpot;
  }

  if (poc.is_sold) {
    return parseSpotNumber(poc.spot) ?? parseSpotNumber(poc.spot_display_value);
  }
  return undefined;
}

export function extractTpTPocExitSpot(
  poc: any,
  lastCurrentSpot?: number
): number | undefined {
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
            parseSpotNumber(x?.tick_display_value) !== undefined ||
            parseSpotNumber(x?.quote) !== undefined)
      ) ??
      [...endAudit]
        .reverse()
        .find(
          (x: any) =>
            parseSpotNumber(x?.tick) !== undefined ||
            parseSpotNumber(x?.tick_display_value) !== undefined ||
            parseSpotNumber(x?.quote) !== undefined
        );
    const auditSpot =
      parseSpotNumber(highlight?.tick) ??
      parseSpotNumber(highlight?.tick_display_value) ??
      parseSpotNumber(highlight?.quote);
    if (auditSpot !== undefined) return auditSpot;
  }

  if (poc.is_sold) {
    if (Array.isArray(poc.tick_stream) && poc.tick_stream.length > 0) {
      const lastTick = poc.tick_stream[poc.tick_stream.length - 1];
      const tsSpot =
        parseSpotNumber(lastTick?.tick) ??
        parseSpotNumber(lastTick?.tick_display_value) ??
        parseSpotNumber(lastTick?.quote);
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

export function formatTpTSpot(
  spot: number | undefined | null,
  symbol: string
): string {
  if (spot === undefined || spot === null || !Number.isFinite(spot)) return '—';
  const decimals = TPT_MARKET_DECIMALS[symbol] ?? 2;
  return spot.toFixed(decimals);
}

function formatDigitList(digits: number[]): string {
  if (digits.length === 0) return 'None';
  const sorted = Array.from(new Set(digits)).sort((a, b) => a - b);
  // Check if all digits are contiguous ranges (e.g. 3-9 or 0-4, 6-9) vs alternating (0, 2, 4, 6, 8)
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    if (prev - start >= 2) {
      ranges.push(`${start}–${prev}`);
    } else if (prev === start + 1) {
      ranges.push(`${start}, ${prev}`);
    } else {
      ranges.push(`${start}`);
    }
    start = cur;
    prev = cur;
  }
  return ranges.join(', ');
}

export interface TpTContractRuleSummary {
  winLabel: string;
  lossLabel: string;
  winningDigits?: number[];
  losingDigits?: number[];
}

export function getTpTContractRuleSummary(
  contractType: TpTContractType,
  prediction = 5
): TpTContractRuleSummary {
  const pred = Math.max(0, Math.min(9, Math.round(prediction)));
  const allDigits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

  if (contractType === 'CALL') {
    return { winLabel: 'Exit > Entry', lossLabel: 'Exit ≤ Entry' };
  }
  if (contractType === 'PUT') {
    return { winLabel: 'Exit < Entry', lossLabel: 'Exit ≥ Entry' };
  }
  if (contractType === 'ACCU') {
    return { winLabel: 'Stays in Range / Limit TP', lossLabel: 'Touches Barrier' };
  }

  let winningDigits: number[] = [];
  switch (contractType) {
    case 'DIGITOVER':
      winningDigits = allDigits.filter((d) => d > pred);
      break;
    case 'DIGITUNDER':
      winningDigits = allDigits.filter((d) => d < pred);
      break;
    case 'DIGITMATCH':
      winningDigits = [pred];
      break;
    case 'DIGITDIFF':
      winningDigits = allDigits.filter((d) => d !== pred);
      break;
    case 'DIGITEVEN':
      winningDigits = [0, 2, 4, 6, 8];
      break;
    case 'DIGITODD':
      winningDigits = [1, 3, 5, 7, 9];
      break;
  }
  const winSet = new Set(winningDigits);
  const losingDigits = allDigits.filter((d) => !winSet.has(d));

  return {
    winLabel: formatDigitList(winningDigits),
    lossLabel: formatDigitList(losingDigits),
    winningDigits,
    losingDigits,
  };
}

export function evaluateTpTContractOutcome(params: {
  contractType: TpTContractType;
  prediction?: number;
  entrySpot?: number;
  exitSpot?: number;
  symbol: string;
}): {
  won: boolean;
  entryDigit?: number;
  exitDigit?: number;
  evaluatedDigit?: number;
} | null {
  const { contractType, prediction = 5, entrySpot, exitSpot, symbol } = params;
  if (contractType === 'ACCU') {
    return null;
  }
  const decimals = TPT_MARKET_DECIMALS[symbol] ?? 2;
  const entryDigit =
    entrySpot !== undefined && Number.isFinite(entrySpot)
      ? extractTpTLastDigit(entrySpot, symbol)
      : undefined;
  const exitDigit =
    exitSpot !== undefined && Number.isFinite(exitSpot)
      ? extractTpTLastDigit(exitSpot, symbol)
      : undefined;

  if (contractType === 'CALL' || contractType === 'PUT') {
    if (
      entrySpot === undefined ||
      exitSpot === undefined ||
      !Number.isFinite(entrySpot) ||
      !Number.isFinite(exitSpot)
    ) {
      return null;
    }
    const entryFixed = Number(entrySpot.toFixed(decimals));
    const exitFixed = Number(exitSpot.toFixed(decimals));
    const won =
      contractType === 'CALL' ? exitFixed > entryFixed : exitFixed < entryFixed;
    return { won, entryDigit, exitDigit };
  }

  const evaluatedDigit = exitDigit ?? entryDigit;
  if (evaluatedDigit === undefined) return null;

  const rule = getTpTContractRuleSummary(contractType, prediction);
  const won = Boolean(rule.winningDigits?.includes(evaluatedDigit));
  return { won, entryDigit, exitDigit, evaluatedDigit };
}

export function parseTpTWaitDigitsInput(input: string): number[] {
  const digits: number[] = [];
  const seen = new Set<number>();
  for (const ch of String(input || '')) {
    if (ch >= '0' && ch <= '9') {
      const n = Number(ch);
      if (!seen.has(n)) {
        seen.add(n);
        digits.push(n);
      }
    }
  }
  return digits.sort((a, b) => a - b);
}

export function resolveTpTActiveAnalysisCategory(
  config: Pick<
    TpTConfig,
    'analysisTriggerMode' | 'tradingMode' | 'contractType' | 'hybridTypes' | 'dualSyncPair'
  >,
  activeContractType?: TpTContractType
): 'digits' | 'even_odd' | 'rise_fall' {
  if (config.analysisTriggerMode && config.analysisTriggerMode !== 'auto') {
    return config.analysisTriggerMode;
  }
  if (config.tradingMode === 'dual_sync') {
    if (config.dualSyncPair === 'rise_fall') return 'rise_fall';
    if (config.dualSyncPair === 'even_odd') return 'even_odd';
    return 'digits';
  }
  const ct =
    activeContractType ??
    (config.tradingMode === 'hybrid'
      ? config.hybridTypes?.[0] ?? config.contractType
      : config.contractType);
  if (ct === 'CALL' || ct === 'PUT') return 'rise_fall';
  if (ct === 'DIGITEVEN' || ct === 'DIGITODD') return 'even_odd';
  return 'digits';
}

function roundPct(num: number, denom: number): number {
  if (denom <= 0) return 0;
  return Math.round((num / denom) * 1000) / 10;
}

export function computeTpTMarketAnalysis(params: {
  quotes: number[];
  symbol: string;
  overDigit?: number | null;
  underDigit?: number | null;
  matchDigit?: number | null;
  differDigit?: number | null;
}): TpTMarketAnalysisSummary {
  const { quotes, symbol } = params;
  const decimals = TPT_MARKET_DECIMALS[symbol] ?? 2;
  const validQuotes = quotes.filter((q) => Number.isFinite(q));
  const digits = validQuotes.map((q) => extractTpTLastDigit(q, symbol));
  const digitCounts = Array(10).fill(0) as number[];
  for (const d of digits) {
    if (d >= 0 && d <= 9) digitCounts[d]++;
  }
  const total = digits.length;
  const digitPercentages = digitCounts.map((c) => roundPct(c, total));

  let hottestDigit = 0;
  let coldestDigit = 0;
  for (let d = 1; d <= 9; d++) {
    if (digitCounts[d] > digitCounts[hottestDigit]) hottestDigit = d;
    if (digitCounts[d] < digitCounts[coldestDigit]) coldestDigit = d;
  }

  const overDigit =
    typeof params.overDigit === 'number' && Number.isFinite(params.overDigit)
      ? Math.max(0, Math.min(8, Math.round(params.overDigit)))
      : 1;
  const underDigit =
    typeof params.underDigit === 'number' && Number.isFinite(params.underDigit)
      ? Math.max(1, Math.min(9, Math.round(params.underDigit)))
      : 8;
  const matchDigit =
    typeof params.matchDigit === 'number' && Number.isFinite(params.matchDigit)
      ? Math.max(0, Math.min(9, Math.round(params.matchDigit)))
      : hottestDigit;
  const differDigit =
    typeof params.differDigit === 'number' && Number.isFinite(params.differDigit)
      ? Math.max(0, Math.min(9, Math.round(params.differDigit)))
      : coldestDigit;

  const overCount = digits.filter((d) => d > overDigit).length;
  const underCount = digits.filter((d) => d < underDigit).length;
  const matchCount = digitCounts[matchDigit] ?? 0;
  const differCount = total - (digitCounts[differDigit] ?? 0);

  const evenCount = digits.filter((d) => d % 2 === 0).length;
  const oddCount = total - evenCount;

  let liveEvenStreak = 0;
  for (let i = digits.length - 1; i >= 0; i--) {
    if (digits[i] % 2 === 0) liveEvenStreak++;
    else break;
  }
  let liveOddStreak = 0;
  for (let i = digits.length - 1; i >= 0; i--) {
    if (digits[i] % 2 !== 0) liveOddStreak++;
    else break;
  }

  let riseCount = 0;
  let fallCount = 0;
  const moves: ('RISE' | 'FALL' | 'FLAT')[] = [];
  for (let i = 1; i < validQuotes.length; i++) {
    const prev = Number(validQuotes[i - 1].toFixed(decimals));
    const cur = Number(validQuotes[i].toFixed(decimals));
    if (cur > prev) {
      riseCount++;
      moves.push('RISE');
    } else if (cur < prev) {
      fallCount++;
      moves.push('FALL');
    } else {
      moves.push('FLAT');
    }
  }
  const moveTotal = moves.length;

  let liveRiseStreak = 0;
  for (let i = moves.length - 1; i >= 0; i--) {
    if (moves[i] === 'RISE') liveRiseStreak++;
    else break;
  }
  let liveFallStreak = 0;
  for (let i = moves.length - 1; i >= 0; i--) {
    if (moves[i] === 'FALL') liveFallStreak++;
    else break;
  }

  return {
    sampleCount: total,
    recentDigits: digits.slice(-20),
    digitCounts,
    digitPercentages,
    hottestDigit,
    coldestDigit,
    overDigit,
    overWinPct: roundPct(overCount, total),
    underDigit,
    underWinPct: roundPct(underCount, total),
    matchDigit,
    matchWinPct: roundPct(matchCount, total),
    differDigit,
    differWinPct: roundPct(differCount, total),
    evenPct: roundPct(evenCount, total),
    oddPct: roundPct(oddCount, total),
    liveEvenStreak,
    liveOddStreak,
    risePct: roundPct(riseCount, moveTotal),
    fallPct: roundPct(fallCount, moveTotal),
    liveRiseStreak,
    liveFallStreak,
  };
}

export function resolveTpTOverUnderAutoDigits(
  contractType: 'DIGITOVER' | 'DIGITUNDER',
  barrier: number
): number[] {
  const clamped =
    contractType === 'DIGITOVER'
      ? Math.max(0, Math.min(8, Math.round(barrier)))
      : Math.max(1, Math.min(9, Math.round(barrier)));
  const digits: number[] = [];
  if (contractType === 'DIGITOVER') {
    for (let d = 0; d <= clamped; d++) digits.push(d);
    return digits;
  }
  for (let d = clamped; d <= 9; d++) digits.push(d);
  return digits;
}

export interface TpTOverUnderAnalysisPlan {
  contractType: 'DIGITOVER' | 'DIGITUNDER';
  barrier: number;
  waitDigits: number[];
  consecutiveCount: number;
  hasBothSides: boolean;
}

export function resolveTpTOverUnderAnalysisPlan(
  config: Pick<
    TpTConfig,
    | 'tradingMode'
    | 'contractType'
    | 'prediction'
    | 'digits'
    | 'hybridTypes'
    | 'dualSyncPair'
    | 'dualOuPredictions'
    | 'analysisOverUnderCount'
    | 'analysisOverUnderSide'
  >,
  activeContractType?: TpTContractType
): TpTOverUnderAnalysisPlan | null {
  const consecutiveCount = Math.max(
    1,
    Math.min(20, Math.round(config.analysisOverUnderCount || 2))
  );

  let resolvedContract: 'DIGITOVER' | 'DIGITUNDER' | null = null;
  let hasBothSides = false;
  let barrier = 1;

  if (config.tradingMode === 'dual_sync') {
    if (config.dualSyncPair !== 'over4_under5') return null;
    hasBothSides = true;
    resolvedContract =
      config.analysisOverUnderSide === 'DIGITUNDER' ? 'DIGITUNDER' : 'DIGITOVER';
    barrier =
      resolvedContract === 'DIGITOVER'
        ? Math.max(0, Math.min(8, Math.round(config.dualOuPredictions?.over ?? 5)))
        : Math.max(1, Math.min(9, Math.round(config.dualOuPredictions?.under ?? 4)));
  } else if (config.tradingMode === 'hybrid') {
    const hasOver = config.hybridTypes.includes('DIGITOVER');
    const hasUnder = config.hybridTypes.includes('DIGITUNDER');
    if (!hasOver && !hasUnder) return null;
    hasBothSides = hasOver && hasUnder;
    if (hasBothSides && config.analysisOverUnderSide !== 'auto') {
      resolvedContract = config.analysisOverUnderSide;
    } else if (
      activeContractType === 'DIGITOVER' ||
      activeContractType === 'DIGITUNDER'
    ) {
      resolvedContract = activeContractType;
    } else {
      const firstOu = config.hybridTypes.find(
        (t): t is 'DIGITOVER' | 'DIGITUNDER' =>
          t === 'DIGITOVER' || t === 'DIGITUNDER'
      );
      resolvedContract = firstOu ?? null;
    }
    if (!resolvedContract) return null;
    const rawDigit = config.digits?.[resolvedContract];
    barrier =
      typeof rawDigit === 'number' && Number.isFinite(rawDigit)
        ? clampValidDigitForContract(resolvedContract, rawDigit)
        : clampValidDigitForContract(
            resolvedContract,
            resolvedContract === 'DIGITOVER'
              ? DEFAULT_TPT_DIGITS.DIGITOVER ?? 1
              : DEFAULT_TPT_DIGITS.DIGITUNDER ?? 8
          );
  } else {
    const ct = activeContractType ?? config.contractType;
    if (ct !== 'DIGITOVER' && ct !== 'DIGITUNDER') return null;
    resolvedContract = ct;
    const rawDigit = config.digits?.[ct];
    barrier =
      typeof rawDigit === 'number' && Number.isFinite(rawDigit)
        ? clampValidDigitForContract(ct, rawDigit)
        : clampValidDigitForContract(ct, config.prediction ?? (ct === 'DIGITOVER' ? 1 : 8));
  }

  return {
    contractType: resolvedContract,
    barrier,
    waitDigits: resolveTpTOverUnderAutoDigits(resolvedContract, barrier),
    consecutiveCount,
    hasBothSides,
  };
}

export function evaluateTpTAnalysisTick(params: {
  config: TpTConfig;
  activeContractType: TpTContractType;
  quote: number;
  previousQuote?: number | null;
  symbol: string;
  alreadyTriggered: boolean;
  currentStreak: number;
}): {
  triggered: boolean;
  justTriggered: boolean;
  nextStreak: number;
  category: 'digits' | 'even_odd' | 'rise_fall';
  lastDigit: number;
  lastDirection: 'RISE' | 'FALL' | 'FLAT' | null;
  waitingLabel: string;
  targetCount: number;
} {
  const {
    config,
    activeContractType,
    quote,
    previousQuote,
    symbol,
    alreadyTriggered,
    currentStreak,
  } = params;
  const category = resolveTpTActiveAnalysisCategory(config, activeContractType);
  const lastDigit = extractTpTLastDigit(quote, symbol);
  const decimals = TPT_MARKET_DECIMALS[symbol] ?? 2;

  let lastDirection: 'RISE' | 'FALL' | 'FLAT' | null = null;
  if (previousQuote !== undefined && previousQuote !== null && Number.isFinite(previousQuote)) {
    const prevFixed = Number(previousQuote.toFixed(decimals));
    const curFixed = Number(quote.toFixed(decimals));
    lastDirection =
      curFixed > prevFixed ? 'RISE' : curFixed < prevFixed ? 'FALL' : 'FLAT';
  }

  if (!config.analysisEnabled) {
    return {
      triggered: true,
      justTriggered: false,
      nextStreak: currentStreak,
      category,
      lastDigit,
      lastDirection,
      waitingLabel: 'Analysis OFF',
      targetCount: 1,
    };
  }

  if (alreadyTriggered) {
    return {
      triggered: true,
      justTriggered: false,
      nextStreak: currentStreak,
      category,
      lastDigit,
      lastDirection,
      waitingLabel: 'Triggered · Trading to TP',
      targetCount: 1,
    };
  }

  if (category === 'digits') {
    const ouPlan = config.analysisOverUnderEnabled
      ? resolveTpTOverUnderAnalysisPlan(config, activeContractType)
      : null;

    if (ouPlan) {
      const matched = ouPlan.waitDigits.includes(lastDigit);
      const nextStreak = matched ? currentStreak + 1 : 0;
      const triggered = nextStreak >= ouPlan.consecutiveCount;
      const sideLabel = ouPlan.contractType === 'DIGITOVER' ? 'Over' : 'Under';
      return {
        triggered,
        justTriggered: triggered,
        nextStreak,
        category,
        lastDigit,
        lastDirection,
        waitingLabel: `${sideLabel} ${ouPlan.barrier} · ${ouPlan.consecutiveCount}x [${ouPlan.waitDigits.join(', ')}]`,
        targetCount: ouPlan.consecutiveCount,
      };
    }

    const waitList = Array.isArray(config.analysisWaitDigits)
      ? config.analysisWaitDigits
      : [];
    const matched = waitList.includes(lastDigit);
    const labelDigits = waitList.length > 0 ? waitList.join(', ') : 'none';
    return {
      triggered: matched,
      justTriggered: matched,
      nextStreak: matched ? 1 : 0,
      category,
      lastDigit,
      lastDirection,
      waitingLabel: `Digits [${labelDigits}]`,
      targetCount: 1,
    };
  }

  if (category === 'even_odd') {
    const target = config.analysisEvenOddTarget === 'ODD' ? 'ODD' : 'EVEN';
    const targetCount = Math.max(1, Math.min(20, Math.round(config.analysisEvenOddCount || 1)));
    const matches = target === 'EVEN' ? lastDigit % 2 === 0 : lastDigit % 2 !== 0;
    const nextStreak = matches ? currentStreak + 1 : 0;
    const triggered = nextStreak >= targetCount;
    return {
      triggered,
      justTriggered: triggered,
      nextStreak,
      category,
      lastDigit,
      lastDirection,
      waitingLabel: `${targetCount}x ${target}`,
      targetCount,
    };
  }

  // rise_fall
  const target = config.analysisRiseFallTarget === 'FALL' ? 'FALL' : 'RISE';
  const targetCount = Math.max(1, Math.min(20, Math.round(config.analysisRiseFallCount || 1)));
  const matches = lastDirection !== null && lastDirection === target;
  const nextStreak = matches ? currentStreak + 1 : 0;
  const triggered = nextStreak >= targetCount;
  return {
    triggered,
    justTriggered: triggered,
    nextStreak,
    category,
    lastDigit,
    lastDirection,
    waitingLabel: `${targetCount}x ${target}`,
    targetCount,
  };
}

export interface TpTMarketScanTracker {
  streaks: Record<string, number>;
  previousQuotes: Record<string, number>;
  lastDirections: Record<string, 'RISE' | 'FALL' | 'FLAT'>;
}

export function evaluateTpTAllMarketsAnalysisTick(params: {
  config: TpTConfig;
  activeContractType: TpTContractType;
  symbol: string;
  quote: number;
  alreadyTriggered: boolean;
  lockedSymbol: string | null;
  activeSymbol: string;
  tracker: TpTMarketScanTracker;
}): {
  evaluated: boolean;
  triggered: boolean;
  justTriggered: boolean;
  matchedSymbol: string | null;
  nextLockedSymbol: string | null;
  nextActiveSymbol: string;
  evalResult: ReturnType<typeof evaluateTpTAnalysisTick>;
} {
  const {
    config,
    activeContractType,
    symbol,
    quote,
    alreadyTriggered,
    lockedSymbol,
    activeSymbol,
    tracker,
  } = params;

  const prevQuote = tracker.previousQuotes[symbol] ?? null;
  const curStreak = tracker.streaks[symbol] ?? 0;

  if (!config.analysisEnabled) {
    const evalResult = evaluateTpTAnalysisTick({
      config,
      activeContractType,
      quote,
      previousQuote: prevQuote,
      symbol,
      alreadyTriggered: true,
      currentStreak: curStreak,
    });
    return {
      evaluated: false,
      triggered: true,
      justTriggered: false,
      matchedSymbol: null,
      nextLockedSymbol: null,
      nextActiveSymbol: activeSymbol,
      evalResult,
    };
  }

  if (alreadyTriggered) {
    const evalResult = evaluateTpTAnalysisTick({
      config,
      activeContractType,
      quote,
      previousQuote: prevQuote,
      symbol,
      alreadyTriggered: true,
      currentStreak: curStreak,
    });
    return {
      evaluated: false,
      triggered: true,
      justTriggered: false,
      matchedSymbol: lockedSymbol,
      nextLockedSymbol: lockedSymbol,
      nextActiveSymbol: lockedSymbol || activeSymbol,
      evalResult,
    };
  }

  if (!config.analysisScanAllMarkets && symbol !== activeSymbol) {
    const evalResult = evaluateTpTAnalysisTick({
      config,
      activeContractType,
      quote,
      previousQuote: prevQuote,
      symbol,
      alreadyTriggered: false,
      currentStreak: curStreak,
    });
    return {
      evaluated: false,
      triggered: false,
      justTriggered: false,
      matchedSymbol: null,
      nextLockedSymbol: null,
      nextActiveSymbol: activeSymbol,
      evalResult,
    };
  }

  const evalResult = evaluateTpTAnalysisTick({
    config,
    activeContractType,
    quote,
    previousQuote: prevQuote,
    symbol,
    alreadyTriggered: false,
    currentStreak: curStreak,
  });

  tracker.previousQuotes[symbol] = quote;
  tracker.streaks[symbol] = evalResult.nextStreak;
  if (evalResult.lastDirection) {
    tracker.lastDirections[symbol] = evalResult.lastDirection;
  }

  if (evalResult.justTriggered) {
    const nextLockedSymbol = config.analysisScanAllMarkets ? symbol : null;
    const nextActiveSymbol = config.analysisScanAllMarkets ? symbol : activeSymbol;
    return {
      evaluated: true,
      triggered: true,
      justTriggered: true,
      matchedSymbol: symbol,
      nextLockedSymbol,
      nextActiveSymbol,
      evalResult,
    };
  }

  return {
    evaluated: true,
    triggered: false,
    justTriggered: false,
    matchedSymbol: null,
    nextLockedSymbol: null,
    nextActiveSymbol: activeSymbol,
    evalResult,
  };
}



