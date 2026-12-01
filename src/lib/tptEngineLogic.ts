export type TpTContractType =
  | 'DIGITMATCH'
  | 'DIGITDIFF'
  | 'DIGITOVER'
  | 'DIGITUNDER'
  | 'DIGITEVEN'
  | 'DIGITODD'
  | 'CALL'
  | 'PUT';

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

export const TPT_CONTRACT_OPTIONS: { value: TpTContractType; label: string }[] = [
  { value: 'DIGITMATCH', label: 'Digit Matches' },
  { value: 'DIGITDIFF', label: 'Digit Differs' },
  { value: 'DIGITOVER', label: 'Digit Over' },
  { value: 'DIGITUNDER', label: 'Digit Under' },
  { value: 'DIGITEVEN', label: 'Digit Even' },
  { value: 'DIGITODD', label: 'Digit Odd' },
  { value: 'CALL', label: 'Rise' },
  { value: 'PUT', label: 'Fall' },
];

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
  currentPrice: number | null;
  lastDigit: number | null;
  totalProfitLoss: number;
  totalStake: number;
  totalPayout: number;
  wins: number;
  losses: number;
  openContractsCount: number;
  lastTradeResult: 'win' | 'loss' | null;
  consecutiveLosses: number;
  currentStake: number;
  activeContractType: TpTContractType;
  stoppedReason: string | null;
  config: TpTConfig;
  tradeHistory: TpTTradeRecord[];
  logs: TpTLogEntry[];
  lastToast: TpTToast | null;
  error: string | null;
}

export function roundTpTCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isTpTDigitBarrierContract(contractType: TpTContractType): boolean {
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

export function sanitizeTpTConfig(raw?: Partial<TpTConfig> | null): TpTConfig {
  const validContracts = new Set<TpTContractType>(
    TPT_CONTRACT_OPTIONS.map((c) => c.value)
  );
  const validSymbols = new Set<string>(TPT_MARKETS.map((m) => m.symbol));

  const symbol =
    raw?.symbol && validSymbols.has(raw.symbol)
      ? raw.symbol
      : DEFAULT_TPT_CONFIG.symbol;
  const contractType =
    raw?.contractType && validContracts.has(raw.contractType)
      ? raw.contractType
      : DEFAULT_TPT_CONFIG.contractType;

  const predRaw = Number(raw?.prediction ?? DEFAULT_TPT_CONFIG.prediction);
  const prediction = Number.isFinite(predRaw)
    ? Math.max(0, Math.min(9, Math.round(predRaw)))
    : DEFAULT_TPT_CONFIG.prediction;

  // Duration on TpT is always fixed to 1 tick
  const duration = 1;

  const stakeRaw = Number(raw?.stake ?? DEFAULT_TPT_CONFIG.stake);
  const stake = Number.isFinite(stakeRaw)
    ? roundTpTCurrency(Math.max(0.35, stakeRaw))
    : DEFAULT_TPT_CONFIG.stake;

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
  };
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
  if (!useZigzag) {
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

export function reconcileTpTSettlement(params: {
  config: TpTConfig;
  profit: number;
  consecutiveLosses: number;
  activeContractType: TpTContractType;
}): {
  won: boolean;
  nextConsecutiveLosses: number;
  nextStake: number;
  nextActiveContractType: TpTContractType;
} {
  const { config, profit, consecutiveLosses, activeContractType } = params;
  const baseStake = roundTpTCurrency(Math.max(0.35, config.stake));
  const won = profit > 0;
  const nextConsecutiveLosses = won ? 0 : consecutiveLosses + 1;

  let nextStake = baseStake;
  if (config.useMartingale) {
    if (won) {
      nextStake = baseStake;
    } else {
      const mult = Math.max(1.1, config.martingaleValue);
      nextStake = roundTpTCurrency(
        Math.min(1_000_000, baseStake * Math.pow(mult, nextConsecutiveLosses))
      );
    }
  }

  const nextActiveContractType =
    !won && config.alternateOnLoss
      ? toggleAlternatingTpTContract(activeContractType)
      : activeContractType;

  return {
    won,
    nextConsecutiveLosses,
    nextStake,
    nextActiveContractType,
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

