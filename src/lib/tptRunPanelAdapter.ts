import {
  DEFAULT_SETTINGS,
  type ActiveTrade,
  type BotSettings,
  type LogEntry,
  type SessionStats,
  type TradeRecord,
  type TradeType,
} from '../types.ts';
import {
  isTpTDigitBarrierContract,
  roundTpTCurrency,
  TPT_MARKETS,
  type TpTContractType,
  type TpTSnapshot,
} from './tptEngineLogic.ts';

const TPT_MARKET_LABEL_MAP: Record<string, string> = Object.fromEntries(
  TPT_MARKETS.map((m) => [m.symbol, m.label])
);

export function mapTpTContractToTradeType(contractType: TpTContractType): TradeType {
  switch (contractType) {
    case 'DIGITMATCH':
      return 'Match';
    case 'DIGITDIFF':
      return 'Differs';
    case 'DIGITOVER':
      return 'Over';
    case 'DIGITUNDER':
      return 'Under';
    case 'DIGITEVEN':
      return 'Even';
    case 'DIGITODD':
      return 'Odd';
    case 'CALL':
      return 'Rise';
    case 'PUT':
      return 'Fall';
    case 'ACCU':
      return 'Accumulator';
  }
}

export function formatTpTContractLabel(
  contractType: TpTContractType,
  prediction?: number
): string {
  const tradeType = mapTpTContractToTradeType(contractType);
  if (isTpTDigitBarrierContract(contractType) && prediction !== undefined) {
    return `${tradeType} ${prediction}`;
  }
  return tradeType;
}

export function mapTpTSnapshotToRunPanelData(params: {
  tptState: TpTSnapshot;
  hostSettings: BotSettings;
  hostConnected?: boolean;
}): {
  session: SessionStats;
  settings: BotSettings;
  activeTrade: ActiveTrade | null;
  activeTrades: ActiveTrade[];
  trades: TradeRecord[];
  logs: LogEntry[];
  currency: string;
  connected: boolean;
} {
  const { tptState, hostSettings, hostConnected = false } = params;
  const { config } = tptState;
  const currency = tptState.currency || 'USD';
  const tradeType = mapTpTContractToTradeType(tptState.activeContractType ?? config.contractType);
  const configTradeType = mapTpTContractToTradeType(config.contractType);
  const history = Array.isArray(tptState.tradeHistory) ? tptState.tradeHistory : [];

  const activeTrades: ActiveTrade[] = [];
  const settledTrades: TradeRecord[] = [];

  for (let i = 0; i < history.length; i++) {
    const row = history[i];
    const rowTradeType = mapTpTContractToTradeType(row.contractType);
    const label = formatTpTContractLabel(row.contractType, row.prediction);
    const marketLabel = TPT_MARKET_LABEL_MAP[row.symbol] ?? row.symbol;

    const rowIsVirtual = Boolean(row.isVirtual);
    const rowCurrency =
      rowIsVirtual && tptState.virtualCurrency ? tptState.virtualCurrency : currency;
    const isAccu = row.contractType === 'ACCU';

    if (row.status === 'open') {
      activeTrades.push({
        id: row.id,
        isVirtual: rowIsVirtual,
        market: row.symbol,
        marketLabel,
        contractType: rowTradeType,
        label: isAccu ? `Accumulator ${Math.round((config.accumulatorGrowthRate ?? 0.02) * 100)}%` : label,
        contractIds: row.contractId ? [row.contractId] : ['PENDING'],
        stake: row.stake,
        currency: rowCurrency,
        ticks: isAccu ? 0 : 1,
        entrySpot: row.entrySpot,
        currentSpot: row.currentSpot ?? tptState.currentPrice ?? undefined,
        profit: row.liveProfit,
        timestamp: row.startedAt ?? row.timestamp ?? new Date().toISOString(),
        everyTick: !isAccu,
        martingaleStep: row.martingaleStep ?? 0,
        isValidToSell: Boolean(row.isValidToSell),
        sellPrice: row.sellPrice,
      });
    } else {
      const won = row.status === 'won';
      const digit = row.exitDigit ?? row.entryDigit;
      const tickReason = isAccu
        ? `${won ? 'Won' : 'Lost'} · ${Math.round((config.accumulatorGrowthRate ?? 0.02) * 100)}%`
        : row.contractType === 'CALL' || row.contractType === 'PUT'
        ? `${won ? 'Won' : 'Lost'} · 1t`
        : digit !== undefined
        ? `D${digit} · ${label}`
        : label;

      settledTrades.push({
        id: row.id,
        seq: row.seq ?? history.length - i,
        timestamp: row.timestamp ?? new Date().toISOString(),
        isVirtual: rowIsVirtual,
        market: row.symbol,
        marketLabel,
        contractType: rowTradeType,
        label: isAccu ? `Accumulator ${Math.round((config.accumulatorGrowthRate ?? 0.02) * 100)}%` : label,
        contractIds: row.contractId ? [row.contractId] : [],
        stake: row.stake,
        payout: row.payout,
        currency: rowCurrency,
        ticks: isAccu ? 0 : 1,
        entrySpot: row.entrySpot,
        exitSpot: row.exitSpot,
        profit: row.pnl,
        won,
        martingaleStep: row.martingaleStep ?? 0,
        sessionTotalAfter: tptState.totalProfitLoss,
        everyTick: !isAccu,
        tickReason,
      });
    }
  }

  const latestSettled = settledTrades[0];
  const realTradesOnly = settledTrades.filter((t) => !t.isVirtual);
  const computedTotalStake =
    tptState.totalStake > 0 || realTradesOnly.length === 0
      ? tptState.totalStake
      : roundTpTCurrency(realTradesOnly.reduce((sum, t) => sum + Number(t.stake || 0), 0));
  const computedTotalPayout =
    tptState.totalPayout > 0 || realTradesOnly.length === 0
      ? tptState.totalPayout
      : roundTpTCurrency(
          realTradesOnly.reduce((sum, t) => sum + (t.won ? Number(t.payout || 0) : 0), 0)
        );

  let contractStage: SessionStats['contractStage'] = 'NOT_RUNNING';
  if (tptState.isTrading) {
    if (activeTrades.length > 0) {
      contractStage = 'CONTRACT_OPEN';
    } else if (latestSettled) {
      contractStage = 'CONTRACT_CLOSED';
    } else {
      contractStage = 'STARTING';
    }
  }

  const dualSyncPairTradeType =
    config.dualSyncPair === 'rise_fall'
      ? 'Dual Rise/Fall'
      : config.dualSyncPair === 'over4_under5'
      ? 'Dual O4/U5'
      : 'Dual Even/Odd';

  const mappedTypes: TradeType[] =
    config.tradingMode === 'hybrid' && Array.isArray(config.hybridTypes) && config.hybridTypes.length >= 2
      ? config.hybridTypes.map(mapTpTContractToTradeType)
      : config.tradingMode === 'dual_sync'
      ? [dualSyncPairTradeType]
      : [configTradeType];

  const isAccuActive =
    (tptState.activeContractType ?? config.contractType) === 'ACCU' &&
    config.tradingMode !== 'dual_sync';

  const session: SessionStats = {
    status: tptState.isTrading ? 'running' : 'idle',
    contractStage,
    stoppedReason: tptState.stoppedReason ?? undefined,
    errorMessage: tptState.error ?? undefined,
    realTrades: tptState.wins + tptState.losses,
    realWins: tptState.wins,
    realLosses: tptState.losses,
    virtualTrades: tptState.virtualTrades ?? 0,
    virtualWins: tptState.virtualWins ?? 0,
    virtualLossesStreak: tptState.virtualLossesStreak ?? 0,
    vneed: config.virtualLossTarget ?? 1,
    inRealPhase: !config.virtualEnabled || Boolean(tptState.inRealPhase),
    totalStake: computedTotalStake,
    totalPayout: computedTotalPayout,
    totalProfit: tptState.totalProfitLoss,
    currentStake: tptState.currentStake,
    baseStake: config.stake,
    martingaleStep: tptState.consecutiveLosses,
    fixedMart: false,
    currentTicks: isAccuActive ? 0 : 1,
    activeTypeIndex: tptState.hybridIndex ?? 0,
    activeType: tradeType,
    currency,
    everyTick: !isAccuActive,
    openTradesCount: activeTrades.length,
    lastTickId: latestSettled?.id,
    lastTickWon: latestSettled?.won,
    lastTickReason: latestSettled?.tickReason,
    inRecovery: Boolean(tptState.inRecovery),
    recoveryType:
      tptState.inRecovery && config.recoveryEnabled
        ? mapTpTContractToTradeType(config.recoveryContractType)
        : null,
    activeMarket: tptState.activeMarket ?? tptState.symbol ?? config.symbol,
    dualSyncLegStakes: tptState.dualSyncLegStakes ?? undefined,
    dualSyncLegSteps: tptState.dualSyncLegLosses ?? undefined,
  };

  const settings: BotSettings = {
    ...DEFAULT_SETTINGS,
    ...hostSettings,
    market: config.symbol,
    types: mappedTypes,
    ticks: mappedTypes.every((t) => t === 'Accumulator') ? 0 : 1,
    stake: config.stake,
    growth: config.accumulatorGrowthRate ?? 0.02,
    atp: config.accumulatorTakeProfit ?? 1.0,
    recoveryGrowth: config.accumulatorGrowthRate ?? 0.02,
    recoveryAtp: config.accumulatorTakeProfit ?? 1.0,
    tp: config.takeProfit,
    sl: config.stopLoss,
    mart: config.useMartingale,
    mult: config.martingaleValue,
    fixedMart: false,
    virtual: Boolean(config.virtualEnabled),
    vneed: config.virtualLossTarget ?? 1,
    cont: Boolean(config.continuousRealOnLoss),
    everyTick: true,
    mode: config.tradingMode ?? 'single',
    dualSyncPair: config.dualSyncPair ?? 'even_odd',
    dualOuPredictions: config.dualOuPredictions ?? DEFAULT_SETTINGS.dualOuPredictions,
    marketSwitchMode: config.marketSwitchMode ?? 'off',
    marketSwitchPool: config.marketSwitchPool,
    recoveryEnabled: Boolean(config.recoveryEnabled),
    recoveryType: config.recoveryContractType
      ? mapTpTContractToTradeType(config.recoveryContractType)
      : undefined,
    digits: {
      ...DEFAULT_SETTINGS.digits,
      Match:
        config.digits?.DIGITMATCH !== undefined
          ? config.digits.DIGITMATCH
          : config.prediction,
      Differs:
        config.digits?.DIGITDIFF !== undefined
          ? config.digits.DIGITDIFF
          : config.prediction,
      Over:
        config.digits?.DIGITOVER !== undefined
          ? config.digits.DIGITOVER
          : config.prediction,
      Under:
        config.digits?.DIGITUNDER !== undefined
          ? config.digits.DIGITUNDER
          : config.prediction,
    },
  };

  const logs: LogEntry[] = Array.isArray(tptState.logs) ? tptState.logs : [];

  return {
    session,
    settings,
    activeTrade: activeTrades[0] ?? null,
    activeTrades,
    trades: settledTrades,
    logs,
    currency,
    connected: tptState.connected || hostConnected,
  };
}
