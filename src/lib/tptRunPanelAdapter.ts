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

    if (row.status === 'open') {
      activeTrades.push({
        id: row.id,
        isVirtual: false,
        market: row.symbol,
        marketLabel,
        contractType: rowTradeType,
        label,
        contractIds: row.contractId ? [row.contractId] : ['PENDING'],
        stake: row.stake,
        currency,
        ticks: 1,
        entrySpot: row.entrySpot,
        currentSpot: row.currentSpot ?? tptState.currentPrice ?? undefined,
        profit: row.liveProfit,
        timestamp: row.startedAt ?? row.timestamp ?? new Date().toISOString(),
        everyTick: true,
        martingaleStep: row.martingaleStep ?? 0,
        isValidToSell: Boolean(row.isValidToSell),
        sellPrice: row.sellPrice,
      });
    } else {
      const won = row.status === 'won';
      const digit = row.exitDigit ?? row.entryDigit;
      const tickReason =
        row.contractType === 'CALL' || row.contractType === 'PUT'
          ? `${won ? 'Won' : 'Lost'} · 1t`
          : digit !== undefined
          ? `D${digit} · ${label}`
          : label;

      settledTrades.push({
        id: row.id,
        seq: row.seq ?? history.length - i,
        timestamp: row.timestamp ?? new Date().toISOString(),
        isVirtual: false,
        market: row.symbol,
        marketLabel,
        contractType: rowTradeType,
        label,
        contractIds: row.contractId ? [row.contractId] : [],
        stake: row.stake,
        payout: row.payout,
        currency,
        ticks: 1,
        entrySpot: row.entrySpot,
        exitSpot: row.exitSpot,
        profit: row.pnl,
        won,
        martingaleStep: row.martingaleStep ?? 0,
        sessionTotalAfter: tptState.totalProfitLoss,
        everyTick: true,
        tickReason,
      });
    }
  }

  const latestSettled = settledTrades[0];
  const computedTotalStake =
    tptState.totalStake > 0 || settledTrades.length === 0
      ? tptState.totalStake
      : roundTpTCurrency(settledTrades.reduce((sum, t) => sum + Number(t.stake || 0), 0));
  const computedTotalPayout =
    tptState.totalPayout > 0 || settledTrades.length === 0
      ? tptState.totalPayout
      : roundTpTCurrency(
          settledTrades.reduce((sum, t) => sum + (t.won ? Number(t.payout || 0) : 0), 0)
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

  const session: SessionStats = {
    status: tptState.isTrading ? 'running' : 'idle',
    contractStage,
    stoppedReason: tptState.stoppedReason ?? undefined,
    errorMessage: tptState.error ?? undefined,
    realTrades: tptState.wins + tptState.losses,
    realWins: tptState.wins,
    realLosses: tptState.losses,
    virtualTrades: 0,
    virtualWins: 0,
    virtualLossesStreak: 0,
    vneed: 0,
    inRealPhase: true,
    totalStake: computedTotalStake,
    totalPayout: computedTotalPayout,
    totalProfit: tptState.totalProfitLoss,
    currentStake: tptState.currentStake,
    baseStake: config.stake,
    martingaleStep: tptState.consecutiveLosses,
    fixedMart: false,
    currentTicks: 1,
    activeTypeIndex: 0,
    activeType: tradeType,
    currency,
    everyTick: true,
    openTradesCount: activeTrades.length,
    lastTickId: latestSettled?.id,
    lastTickWon: latestSettled?.won,
    lastTickReason: latestSettled?.tickReason,
    inRecovery: tptState.consecutiveLosses > 0,
    recoveryType: null,
    activeMarket: config.symbol,
  };

  const settings: BotSettings = {
    ...DEFAULT_SETTINGS,
    ...hostSettings,
    market: config.symbol,
    types: [configTradeType],
    ticks: 1,
    stake: config.stake,
    tp: config.takeProfit,
    sl: config.stopLoss,
    mart: config.useMartingale,
    mult: config.martingaleValue,
    fixedMart: false,
    virtual: false,
    everyTick: true,
    mode: 'single',
    digits: {
      ...DEFAULT_SETTINGS.digits,
      Match: config.prediction,
      Differs: config.prediction,
      Over: config.prediction,
      Under: config.prediction,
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
