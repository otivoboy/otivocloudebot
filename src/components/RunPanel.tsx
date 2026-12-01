import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  Download,
  SlidersHorizontal,
  ChevronsRight,
  ChevronsLeft,
  ChevronDown,
  ChevronUp,
  PackageOpen,
  X,
  HelpCircle,
} from 'lucide-react';
import {
  ActiveTrade,
  AUTOBOT_MARKETS,
  BotSettings,
  ContractStage,
  LogEntry,
  MARKETS,
  MT5_SYMBOLS,
  SessionStats,
  TradeRecord,
} from '../types';
import { resolveDualHlBarriers } from '../lib/dualHlBarriers';
import { formatDualOuShortLabel } from '../lib/dualOuPredictions';
import { getInitialStakeForSettings, normalizeFixedMartStakes } from '../lib/fixedMartingale';
import { TPT_MARKET_DECIMALS, TPT_MARKETS } from '../lib/tptEngineLogic';
import { ContractIcon, MarketLogo } from './ContractIcons';

export type RunPanelTab = 'summary' | 'transactions' | 'journal';

interface RunPanelProps {
  open: boolean;
  onToggleOpen: () => void;
  session: SessionStats;
  settings: BotSettings;
  activeTrade: ActiveTrade | null;
  activeTrades?: ActiveTrade[];
  trades: TradeRecord[];
  logs: LogEntry[];
  currency: string;
  connected: boolean;
  hasVirtualToken?: boolean;
  showRunButton?: boolean;
  onToggleFastExec?: (fast: boolean) => void;
  onStartTrading: () => void;
  onStopTrading: () => void;
  onResetStats: () => Promise<void>;
}

const AUTO_RESET_STORAGE_KEY = 'otivo_auto_reset_on_stop';

const STAGE_LABEL: Record<ContractStage, string> = {
  NOT_RUNNING: 'Bot is not running',
  STARTING: 'Bot is starting...',
  PURCHASE_SENT: 'Buying contract...',
  CONTRACT_OPEN: 'Contract bought',
  CONTRACT_CLOSED: 'Contract settled',
  IS_STOPPING: 'Stopping bot...',
};

function getStageProgress(stage: ContractStage): number {
  switch (stage) {
    case 'STARTING':
      return 1;
    case 'PURCHASE_SENT':
    case 'CONTRACT_OPEN':
      return 2;
    case 'CONTRACT_CLOSED':
      return 3;
    case 'IS_STOPPING':
      return 2;
    default:
      return 0;
  }
}

function formatGmtTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' GMT';
}

const SPOT_DECIMALS: Record<string, number> = {
  ...Object.fromEntries(MT5_SYMBOLS.map((m) => [m.symbol, m.decimals])),
  ...Object.fromEntries(AUTOBOT_MARKETS.map((m) => [m.symbol, m.decimals])),
  ...Object.fromEntries(MARKETS.map((m) => [m.symbol, m.decimals])),
  ...TPT_MARKET_DECIMALS,
};

function formatSpot(spot: number | undefined | null, market: string): string {
  if (spot === undefined || spot === null || !Number.isFinite(Number(spot))) {
    return '—';
  }
  const num = Number(spot);
  const decimals = SPOT_DECIMALS[market];
  return decimals !== undefined ? num.toFixed(decimals) : String(num);
}

function readAutoResetPref(): boolean {
  try {
    return localStorage.getItem(AUTO_RESET_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export const RunPanel: React.FC<RunPanelProps> = ({
  open,
  onToggleOpen,
  session,
  settings,
  activeTrade,
  activeTrades,
  trades,
  logs,
  currency,
  connected,
  hasVirtualToken = false,
  showRunButton = true,
  onToggleFastExec,
  onStartTrading,
  onStopTrading,
  onResetStats,
}) => {
  const [activeTab, setActiveTab] = useState<RunPanelTab>('transactions');
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [viewDetail, setViewDetail] = useState(false);
  const [journalFilter, setJournalFilter] = useState<'all' | 'info' | 'win' | 'loss' | 'error'>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [statsInfoOpen, setStatsInfoOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [autoResetOnStop, setAutoResetOnStop] = useState<boolean>(readAutoResetPref);
  const [resultFlash, setResultFlash] = useState<'won' | 'lost' | null>(null);

  const prevStatusRef = useRef<SessionStats['status']>(session.status);
  const prevTopTradeIdRef = useRef<string | null>(trades[0]?.id ?? null);
  const prevTickIdRef = useRef<string | undefined>(session.lastTickId);
  const knownRowIdsRef = useRef<Set<string> | null>(null);
  const slideAnimatedIdsRef = useRef<Set<string>>(new Set());

  const isFastExec = settings.exec === 'fast';
  const isRunning = session.status === 'running' || session.status === 'stopping';
  const isStopping = session.status === 'stopping';
  const clearDisabled =
    isRunning || (trades.length === 0 && logs.length === 0 && session.realTrades === 0);
  const stageStep = getStageProgress(session.contractStage);

  const openTradesList = useMemo(() => {
    if (activeTrades && activeTrades.length > 0) return activeTrades;
    return activeTrade ? [activeTrade] : [];
  }, [activeTrades, activeTrade]);

  const displayRows = useMemo(() => {
    type DisplayRow =
      | { kind: 'active'; id: string; trade: ActiveTrade }
      | { kind: 'settled'; id: string; trade: TradeRecord };
    const list: DisplayRow[] = [];
    const settledIds = new Set(trades.map((t) => t.id));
    for (const item of openTradesList) {
      if (!settledIds.has(item.id)) {
        list.push({ kind: 'active', id: item.id, trade: item });
      }
    }
    for (const t of trades.slice(0, 50)) {
      list.push({ kind: 'settled', id: t.id, trade: t });
    }
    return list;
  }, [openTradesList, trades]);

  if (knownRowIdsRef.current === null) {
    const initial = new Set<string>();
    for (const row of displayRows) initial.add(row.id);
    knownRowIdsRef.current = initial;
  }

  useEffect(() => {
    const known = knownRowIdsRef.current;
    if (!known) return;
    if (displayRows.length === 0) {
      known.clear();
      slideAnimatedIdsRef.current.clear();
      return;
    }
    for (const row of displayRows) {
      if (!known.has(row.id)) {
        known.add(row.id);
        slideAnimatedIdsRef.current.add(row.id);
      }
    }
  }, [displayRows]);

  // Flash Won / Lost briefly when a new trade settles OR an Every-Tick signal lands
  useEffect(() => {
    if (session.everyTick && session.lastTickId && session.lastTickId !== prevTickIdRef.current) {
      prevTickIdRef.current = session.lastTickId;
      if (session.lastTickWon !== undefined) {
        setResultFlash(session.lastTickWon ? 'won' : 'lost');
        const timer = setTimeout(() => setResultFlash(null), 950);
        return () => clearTimeout(timer);
      }
    }
    if (!session.lastTickId) {
      prevTickIdRef.current = undefined;
    }
  }, [session.everyTick, session.lastTickId, session.lastTickWon]);

  useEffect(() => {
    const top = trades[0];
    if (top && top.id !== prevTopTradeIdRef.current) {
      prevTopTradeIdRef.current = top.id;
      setResultFlash(top.won ? 'won' : 'lost');
      const timer = setTimeout(() => setResultFlash(null), 1300);
      return () => clearTimeout(timer);
    }
    if (!top) {
      prevTopTradeIdRef.current = null;
    }
  }, [trades]);

  // Persist Auto Reset On Stop preference
  useEffect(() => {
    try {
      localStorage.setItem(AUTO_RESET_STORAGE_KEY, String(autoResetOnStop));
    } catch {
      // ignore
    }
  }, [autoResetOnStop]);

  // Execute auto reset when transitioning from running/stopping -> idle
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = session.status;
    if (
      autoResetOnStop &&
      (prev === 'running' || prev === 'stopping') &&
      session.status === 'idle' &&
      (trades.length > 0 || session.realTrades > 0 || session.virtualTrades > 0)
    ) {
      onResetStats().catch(() => {});
    }
  }, [session.status, autoResetOnStop, trades.length, session.realTrades, session.virtualTrades, onResetStats]);

  const filteredLogs = useMemo(() => {
    if (journalFilter === 'all') return logs;
    if (journalFilter === 'error') {
      return logs.filter((l) => l.level === 'error' || l.level === 'warn');
    }
    return logs.filter((l) => l.level === journalFilter);
  }, [logs, journalFilter]);

  // Synchronized stats from session, with automatic derivation fallback from real trades
  const stats = useMemo(() => {
    const realList = trades.filter((t) => !t.isVirtual);
    if (session.realTrades === 0 && realList.length > 0) {
      const totalStake = realList.reduce((acc, t) => acc + Number(t.stake || 0), 0);
      const totalPayout = realList.reduce((acc, t) => acc + (t.won ? Number(t.payout || 0) : 0), 0);
      const totalProfit = realList.reduce((acc, t) => acc + Number(t.profit || 0), 0);
      const realWins = realList.filter((t) => t.won).length;
      const realLosses = realList.length - realWins;
      return {
        totalStake,
        totalPayout,
        realTrades: realList.length,
        realLosses,
        realWins,
        totalProfit,
      };
    }
    return {
      totalStake: session.totalStake,
      totalPayout: session.totalPayout,
      realTrades: session.realTrades,
      realLosses: session.realLosses,
      realWins: session.realWins,
      totalProfit: session.totalProfit,
    };
  }, [session, trades]);

  const activeMarketSymbol =
    session.status === 'running' && session.activeMarket
      ? session.activeMarket
      : settings.market;
  const activeMarketLabel =
    MARKETS.find((m) => m.symbol === activeMarketSymbol)?.label ??
    TPT_MARKETS.find((m) => m.symbol === activeMarketSymbol)?.label ??
    activeMarketSymbol;

  const handleDownloadTransactions = () => {
    if (trades.length === 0) return;
    const headers = [
      'Seq',
      'Timestamp',
      'Phase',
      'Market',
      'Contract',
      'EntrySpot',
      'ExitSpot',
      'Stake',
      'Payout',
      'Profit',
      'Currency',
      'ContractIDs',
    ];
    const rows = trades.map((t) => [
      t.seq,
      t.timestamp,
      t.isVirtual ? 'VIRTUAL' : 'REAL',
      t.marketLabel,
      t.label,
      t.entrySpot ?? '',
      t.exitSpot ?? '',
      t.stake.toFixed(2),
      t.payout.toFixed(2),
      t.profit.toFixed(2),
      t.currency,
      t.contractIds.join(';'),
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `otivo-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadJournal = () => {
    if (filteredLogs.length === 0) return;
    const content = filteredLogs
      .map((l) => `[${formatGmtTimestamp(l.timestamp)}] [${l.level.toUpperCase()}] ${l.message}`)
      .join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `otivo-journal-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmReset = async () => {
    setResetting(true);
    try {
      await onResetStats();
      setConfirmResetOpen(false);
    } finally {
      setResetting(false);
    }
  };

  const renderRunButton = () => {
    if (!connected) {
      return (
        <button
          type="button"
          disabled
          title="Connect API Token in the top navigation bar first"
          className="flex items-center justify-center gap-1.5 rounded-md bg-[#1F2937] px-4 py-2 text-xs font-semibold text-slate-400 cursor-not-allowed whitespace-nowrap shrink-0"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          <span>Run</span>
        </button>
      );
    }
    if (isRunning) {
      return (
        <button
          type="button"
          onClick={onStopTrading}
          disabled={isStopping}
          className="flex items-center justify-center gap-1.5 rounded-md bg-[#ff444f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#e63a44] disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <Square className="h-3.5 w-3.5 fill-current" />
          <span>{isStopping ? 'Stopping' : 'Stop'}</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={onStartTrading}
        className="flex items-center justify-center gap-1.5 rounded-md bg-[#00a79e] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#00948c] whitespace-nowrap shrink-0"
      >
        <Play className="h-3.5 w-3.5 fill-current" />
        <span>Run</span>
      </button>
    );
  };

  const activeTargetSummary = (() => {
    const t = session.activeType ?? settings.types[0];
    if (!t) return '';
    if (t === 'Differs' || t === 'Match' || t === 'Over' || t === 'Under') {
      const d = session.inRecovery ? settings.recoveryDigits?.[t] : settings.digits[t];
      return d !== null && d !== undefined ? `${t} ${d}` : `${t} (Rnd)`;
    }
    if (t === 'Accumulator') {
      const g = session.inRecovery ? (settings.recoveryGrowth ?? settings.growth) : settings.growth;
      return `${t} ${Math.round(g * 100)}%`;
    }
    if (t === 'Dual H/L') {
      const resolved = resolveDualHlBarriers({
        market: session.activeMarket || settings.market,
        barrier5050: session.inRecovery
          ? settings.recoveryDualHlBarrier5050
          : settings.dualHlBarrier5050,
        autoPercent: session.inRecovery
          ? settings.recoveryDualHlAutoPercent
          : settings.dualHlAutoPercent,
        targetPercent: session.inRecovery
          ? settings.recoveryDualHlTargetPercent
          : settings.dualHlTargetPercent,
        manualBarriers: session.inRecovery
          ? settings.recoveryBarriers ?? settings.barriers
          : settings.barriers,
      });
      return `Dual H${resolved.Higher}/L${resolved.Lower}`;
    }
    if (t === 'Dual O5/U4') {
      return formatDualOuShortLabel(
        session.inRecovery
          ? settings.recoveryDualOuPredictions ?? settings.dualOuPredictions
          : settings.dualOuPredictions
      );
    }
    return t;
  })();

  const renderStageProgress = (desktopBoxed = false) => {
    const tickTag =
      session.everyTick && session.lastTickReason
        ? ` · ${session.lastTickReason}`
        : '';
    const labelText =
      resultFlash === 'won'
        ? `Won${tickTag}`
        : resultFlash === 'lost'
        ? `Lost${tickTag}`
        : session.everyTick && session.status === 'running'
        ? hasVirtualToken && settings.virtual && !session.inRealPhase
          ? `Every Tick · V(${session.virtualLossesStreak}/${session.vneed}L) · ${activeTargetSummary}`
          : `Every Tick · ${activeTargetSummary}${openTradesList.length > 0 ? ` (${openTradesList.length})` : ''}`
        : session.status === 'idle' && activeTargetSummary
        ? `Ready · ${activeTargetSummary}`
        : STAGE_LABEL[session.contractStage];

    const flashBg =
      resultFlash === 'won'
        ? 'bg-[#00a79e]/20 border-[#00a79e]/50 text-[#00a79e]'
        : resultFlash === 'lost'
        ? 'bg-[#ff444f]/20 border-[#ff444f]/50 text-[#ff444f]'
        : 'bg-[#0B0F17] border-[#252C37] text-slate-200';

    if (desktopBoxed) {
      return (
        <div className={`flex-1 min-w-0 rounded-md border px-3 py-1.5 transition-colors ${flashBg}`}>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide truncate">
              {labelText}
            </span>
          </div>
          <div className="relative flex items-center justify-between">
            <div className="absolute left-1 right-1 top-1/2 h-[2px] -translate-y-1/2 bg-[#252C37]" />
            <div
              className={`absolute left-1 top-1/2 h-[2px] -translate-y-1/2 transition-all duration-200 ${
                resultFlash === 'lost' ? 'bg-[#ff444f]' : 'bg-[#00a79e]'
              }`}
              style={{
                width:
                  stageStep === 0
                    ? '0%'
                    : stageStep === 1
                    ? '25%'
                    : stageStep === 2
                    ? '62%'
                    : '96%',
              }}
            />
            {[1, 2, 3].map((dot) => {
              const active = stageStep >= dot;
              return (
                <span
                  key={dot}
                  className={`relative z-10 h-2 w-2 rounded-full border transition-colors ${
                    active
                      ? resultFlash === 'lost'
                        ? 'border-[#ff444f] bg-[#ff444f]'
                        : 'border-[#00a79e] bg-[#00a79e]'
                      : 'border-[#333C4A] bg-[#131820]'
                  }`}
                />
              );
            })}
          </div>
        </div>
      );
    }

    return (
      <div className="flex-1 min-w-0">
        <div className="relative flex items-center justify-between gap-2 mb-1.5">
          <span
            className={`text-xs font-semibold truncate transition-colors ${
              resultFlash === 'won'
                ? 'text-[#00a79e]'
                : resultFlash === 'lost'
                ? 'text-[#ff444f]'
                : 'text-slate-200'
            }`}
          >
            {labelText}
          </span>
        </div>
        <div className="relative flex items-center justify-between">
          <div className="absolute left-1 right-1 top-1/2 h-[2px] -translate-y-1/2 bg-[#252C37]" />
          <div
            className={`absolute left-1 top-1/2 h-[2px] -translate-y-1/2 transition-all duration-200 ${
              resultFlash === 'lost' ? 'bg-[#ff444f]' : 'bg-[#00a79e]'
            }`}
            style={{
              width:
                stageStep === 0
                  ? '0%'
                  : stageStep === 1
                  ? '25%'
                  : stageStep === 2
                  ? '62%'
                  : '96%',
            }}
          />
          {[1, 2, 3].map((dot) => {
            const active = stageStep >= dot;
            return (
              <span
                key={dot}
                className={`relative z-10 h-2.5 w-2.5 rounded-full border transition-colors ${
                  active
                    ? resultFlash === 'lost'
                      ? 'border-[#ff444f] bg-[#ff444f]'
                      : 'border-[#00a79e] bg-[#00a79e]'
                    : 'border-[#333C4A] bg-[#131820]'
                }`}
              />
            );
          })}
        </div>
      </div>
    );
  };

  const renderTabContent = (isMobile = false) => (
    <>
      {activeTab === 'summary' && (
        <div className="space-y-3.5">
          {isMobile && trades.length === 0 && !activeTrade && session.status === 'idle' && (
            <p className="py-4 text-center text-xs text-slate-300 leading-relaxed">
              {showRunButton ? (
                <>
                  When you&apos;re ready to trade, hit <strong className="text-white">Run</strong>.
                  You&apos;ll be able to track your bot&apos;s performance here.
                </>
              ) : (
                <>
                  Track live trades and journal updates here, or switch to{' '}
                  <strong className="text-white">Terminal</strong> to run a Terminal strategy.
                </>
              )}
            </p>
          )}

          <div className="rounded-lg border border-[#1F2937] bg-[#141923] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-400">Active Market</span>
              <div className="flex items-center gap-2">
                <MarketLogo symbol={settings.market} className="w-6 h-6" />
                <span className="text-xs font-semibold text-white">{activeMarketLabel}</span>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[#1F2937] pt-2.5">
              <span className="text-[11px] font-medium text-slate-400">Contract Type</span>
              <div className="flex items-center gap-2">
                <ContractIcon
                  type={session.activeType ?? settings.types[0]}
                  className="w-5 h-5"
                />
                <span className="text-xs font-semibold text-white">
                  {(() => {
                    const activeT = session.activeType ?? settings.types[0];
                    if (
                      activeT === 'Differs' ||
                      activeT === 'Match' ||
                      activeT === 'Over' ||
                      activeT === 'Under'
                    ) {
                      const d = session.inRecovery
                        ? settings.recoveryDigits?.[activeT]
                        : settings.digits[activeT];
                      return d !== null && d !== undefined
                        ? `${activeT} ${d}`
                        : `${activeT} (Random)`;
                    }
                    if (activeT === 'Accumulator') {
                      const g = session.inRecovery
                        ? (settings.recoveryGrowth ?? settings.growth)
                        : settings.growth;
                      return `${activeT} ${Math.round(g * 100)}%`;
                    }
                    if (activeT === 'Dual H/L') {
                      const resolved = resolveDualHlBarriers({
                        market: session.activeMarket || settings.market,
                        barrier5050: session.inRecovery
                          ? settings.recoveryDualHlBarrier5050
                          : settings.dualHlBarrier5050,
                        autoPercent: session.inRecovery
                          ? settings.recoveryDualHlAutoPercent
                          : settings.dualHlAutoPercent,
                        targetPercent: session.inRecovery
                          ? settings.recoveryDualHlTargetPercent
                          : settings.dualHlTargetPercent,
                        manualBarriers: session.inRecovery
                          ? settings.recoveryBarriers ?? settings.barriers
                          : settings.barriers,
                      });
                      return `Dual H${resolved.Higher}/L${resolved.Lower}`;
                    }
                    if (activeT === 'Dual O5/U4') {
                      return formatDualOuShortLabel(
                        session.inRecovery
                          ? settings.recoveryDualOuPredictions ?? settings.dualOuPredictions
                          : settings.dualOuPredictions
                      );
                    }
                    if (
                      activeT === 'Dual Rise/Fall' ||
                      activeT === 'Dual O4/U5' ||
                      activeT === 'Dual Even/Odd' ||
                      activeT === 'Dual Only Ups/Downs'
                    ) {
                      return activeT.replace('Dual ', 'Dual Sync · ');
                    }
                    return session.activeType ?? settings.types.join(' > ');
                  })()}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[#1F2937] pt-2.5 text-xs">
              <span className="text-slate-400">Execution Mode</span>
              <span className="font-mono font-medium text-slate-200">
                {settings.everyTick
                  ? 'EVERY TICK (1t)'
                  : settings.exec === 'fast'
                  ? 'FAST'
                  : 'NORMAL'}{' '}
                ·{' '}
                {settings.mode === 'dual_sync'
                  ? 'Dual Sync'
                  : settings.mode === 'hybrid'
                  ? 'Hybrid'
                  : 'Single'}
              </span>
            </div>

            <div className="flex items-center justify-between border-t border-[#1F2937] pt-2.5 text-xs">
              <span className="text-slate-400">Stake / Martingale</span>
              <span className="font-mono font-medium text-white tabular-nums text-right">
                {(() => {
                  const baseIdleStake = getInitialStakeForSettings(settings);
                  const minStake = settings.types.includes('Accumulator') ? 1 : 0.01;
                  const fixedCount = normalizeFixedMartStakes(
                    settings.fixedMartStakes,
                    minStake
                  ).length;
                  if (settings.mode === 'dual_sync') {
                    return (
                      <>
                        {(session.status === 'idle'
                          ? baseIdleStake * 2
                          : session.currentStake
                        ).toFixed(2)}{' '}
                        {currency}
                        {session.dualSyncLegStakes && session.dualSyncLegSteps
                          ? ` (${session.dualSyncLegStakes[0].toFixed(2)} M${session.dualSyncLegSteps[0]} / ${session.dualSyncLegStakes[1].toFixed(2)} M${session.dualSyncLegSteps[1]}${settings.fixedMart ? ' · Fixed' : ''})`
                          : settings.fixedMart
                          ? ` (Fixed · ${fixedCount} items)`
                          : ` (x${settings.mult})`}
                      </>
                    );
                  }
                  return (
                    <>
                      {(session.status === 'idle' ? baseIdleStake : session.currentStake).toFixed(
                        2
                      )}{' '}
                      {currency}
                      {settings.fixedMart
                        ? ` (Fixed · Step ${session.martingaleStep}/${fixedCount})`
                        : settings.mart
                        ? ` (x${settings.mult} · Step ${session.martingaleStep})`
                        : ''}
                    </>
                  );
                })()}
              </span>
            </div>

            {hasVirtualToken && settings.virtual && (
              <div className="flex items-center justify-between border-t border-[#1F2937] pt-2.5 text-xs">
                <span className="text-slate-400">Virtual Filter</span>
                <span className="font-mono font-medium text-amber-400 tabular-nums">
                  {session.virtualLossesStreak}/{settings.vneed} losses ·{' '}
                  {session.inRealPhase ? 'REAL ACTIVE' : 'VIRTUAL'}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-[#1F2937] pt-2.5 text-xs">
              <span className="text-slate-400">Targets (TP / SL)</span>
              <span className="font-mono font-medium tabular-nums">
                <span className="text-emerald-400">+{settings.tp}</span> /{' '}
                <span className="text-red-400">-{settings.sl}</span> {currency}
              </span>
            </div>
          </div>

          {session.stoppedReason && session.status !== 'running' && (
            <div className="rounded-lg border border-[#1F2937] bg-[#141923] px-3 py-2 text-xs text-slate-300">
              Last stop: <span className="font-medium text-white">{session.stoppedReason}</span>
            </div>
          )}
        </div>
      )}

      {activeTab === 'transactions' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleDownloadTransactions}
              disabled={trades.length === 0}
              className="flex items-center gap-1.5 rounded border border-[#2A313D] bg-[#181E29] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1F2633] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={() => setViewDetail(!viewDetail)}
              className={`rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
                viewDetail
                  ? 'border-blue-500 bg-blue-600/15 text-white'
                  : 'border-[#2A313D] bg-[#181E29] text-slate-300 hover:bg-[#1F2633]'
              }`}
            >
              View Detail
            </button>
          </div>

          {trades.length === 0 && openTradesList.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <PackageOpen className="h-11 w-11 text-slate-600 mb-3" strokeWidth={1.5} />
              <p className="text-xs font-semibold text-slate-200">
                There are no transactions to display
              </p>
              <p className="mt-1.5 text-[11px] text-slate-400">
                Here are the possible reasons:
              </p>
              <ul className="mt-1 text-[11px] text-slate-500 space-y-0.5">
                <li>• {isRunning ? 'Waiting for first contract purchase' : 'The bot is not running'}</li>
                <li>• The stats are cleared</li>
              </ul>
            </div>
          ) : (
            <div>
              <div className="grid grid-cols-12 border-b border-[#1F2937] pb-2 text-[11px] font-medium text-slate-400">
                <span className="col-span-4">Type</span>
                <span className="col-span-4">Entry/Exit spot</span>
                <span className="col-span-4 text-right">Buy price and P/L</span>
              </div>

              <div className="divide-y divide-[#1F2937]/70">
                {displayRows.map((row) => {
                  const shouldSlide =
                    slideAnimatedIdsRef.current.has(row.id) ||
                    !(knownRowIdsRef.current?.has(row.id) ?? true);

                  if (row.kind === 'active') {
                    const liveTrade = row.trade;
                    const hasEntry =
                      liveTrade.entrySpot !== undefined &&
                      Number.isFinite(Number(liveTrade.entrySpot));
                    const hasCurrent =
                      liveTrade.currentSpot !== undefined &&
                      Number.isFinite(Number(liveTrade.currentSpot));
                    const hasProfit =
                      liveTrade.profit !== undefined &&
                      Number.isFinite(Number(liveTrade.profit));

                    return (
                      <div
                        key={row.id}
                        className={shouldSlide ? 'runpanel-row-slide' : undefined}
                      >
                        <div className="runpanel-row-inner">
                          <div className="py-2.5 text-xs bg-[#141A24]/60">
                            <div className="grid grid-cols-12 items-center gap-1">
                              <div className="col-span-4 min-w-0 space-y-1">
                                <div className="flex items-center gap-1 min-w-0">
                                  <MarketLogo symbol={liveTrade.market} className="w-5 h-5 shrink-0" />
                                  <ContractIcon type={liveTrade.contractType} className="w-4 h-4 shrink-0" />
                                  {liveTrade.isVirtual && (
                                    <span className="rounded bg-amber-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-400">
                                      V
                                    </span>
                                  )}
                                  {liveTrade.everyTick && (
                                    <span className="rounded bg-blue-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-blue-300">
                                      1t
                                    </span>
                                  )}
                                  {Boolean(liveTrade.martingaleStep && liveTrade.martingaleStep > 0) && (
                                    <span className="rounded bg-purple-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-purple-300">
                                      M{liveTrade.martingaleStep}
                                    </span>
                                  )}
                                </div>
                                <div className="truncate font-mono text-[10px] text-slate-400">
                                  {liveTrade.label}
                                </div>
                              </div>

                              <div className="col-span-4 space-y-1 font-mono text-[11px] tabular-nums">
                                <div className="flex items-center gap-1.5 text-slate-200">
                                  <span className="h-2 w-2 rounded-full bg-[#ff444f] shrink-0" />
                                  {hasEntry ? (
                                    <span>{formatSpot(liveTrade.entrySpot, liveTrade.market)}</span>
                                  ) : (
                                    <span className="h-2.5 w-12 rounded bg-slate-700 animate-pulse" />
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 text-slate-300">
                                  <span className="h-2 w-2 rounded-full border-[1.5px] border-slate-400 shrink-0" />
                                  {hasCurrent ? (
                                    <span>{formatSpot(liveTrade.currentSpot, liveTrade.market)}</span>
                                  ) : (
                                    <span className="h-2.5 w-12 rounded bg-slate-700/80 animate-pulse" />
                                  )}
                                </div>
                              </div>

                              <div className="col-span-4 text-right space-y-1 font-mono text-[11px] tabular-nums">
                                <div className="text-slate-200">
                                  {liveTrade.stake.toFixed(2)} {liveTrade.currency}
                                </div>
                                {hasProfit ? (
                                  <div
                                    className={`font-semibold ${
                                      Number(liveTrade.profit) >= 0
                                        ? 'text-[#00a79e]'
                                        : 'text-[#ff444f]'
                                    }`}
                                  >
                                    {Number(liveTrade.profit) >= 0 ? '+' : ''}
                                    {Number(liveTrade.profit).toFixed(2)} {liveTrade.currency}
                                  </div>
                                ) : liveTrade.tickOutcome ? (
                                  <div
                                    className={`text-[10px] font-semibold ${
                                      liveTrade.tickOutcome === 'WIN'
                                        ? 'text-[#00a79e]'
                                        : 'text-[#ff444f]'
                                    }`}
                                  >
                                    {liveTrade.tickReason || liveTrade.tickOutcome}
                                  </div>
                                ) : (
                                  <div className="flex justify-end">
                                    <span className="h-2.5 w-14 rounded bg-[#00a79e]/30 animate-pulse" />
                                  </div>
                                )}
                                {!liveTrade.isVirtual &&
                                  liveTrade.isValidToSell &&
                                  liveTrade.contractIds.some((id) => id && id !== 'PENDING') && (
                                    <div className="flex justify-end pt-0.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const cid = liveTrade.contractIds.find(
                                            (id) => id && id !== 'PENDING'
                                          );
                                          if (!cid) return;
                                          fetch('/api/contract/sell', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({ contractId: cid }),
                                          }).catch(() => {});
                                        }}
                                        className="rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
                                      >
                                        Sell
                                        {liveTrade.sellPrice !== undefined
                                          ? ` (${liveTrade.sellPrice.toFixed(2)})`
                                          : ''}
                                      </button>
                                    </div>
                                  )}
                              </div>
                            </div>

                            {(viewDetail || (liveTrade.everyTick && liveTrade.tickReason)) && (
                              <div className="mt-1.5 rounded bg-[#0B0F17] px-2.5 py-1.5 font-mono text-[10px] text-slate-400 flex flex-wrap justify-between gap-2">
                                <span>
                                  {liveTrade.label} · ID: {liveTrade.contractIds.join(', ')}
                                </span>
                                <span
                                  className={
                                    liveTrade.tickOutcome === 'WIN'
                                      ? 'text-[#00a79e]'
                                      : liveTrade.tickOutcome === 'LOSS'
                                      ? 'text-[#ff444f]'
                                      : undefined
                                  }
                                >
                                  {liveTrade.tickReason
                                    ? `${liveTrade.tickReason} · ${liveTrade.ticks}t`
                                    : `${liveTrade.ticks}t · Open`}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const t = row.trade;
                  return (
                    <div
                      key={row.id}
                      className={shouldSlide ? 'runpanel-row-slide' : undefined}
                    >
                      <div className="runpanel-row-inner">
                        <div className="py-2.5 text-xs">
                          <div className="grid grid-cols-12 items-center gap-1">
                            <div className="col-span-4 min-w-0 space-y-1">
                              <div className="flex items-center gap-1 min-w-0">
                                <MarketLogo symbol={t.market} className="w-5 h-5 shrink-0" />
                                <ContractIcon type={t.contractType} className="w-4 h-4 shrink-0" />
                                {t.isVirtual && (
                                  <span className="rounded bg-amber-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-400">
                                    V
                                  </span>
                                )}
                                {t.everyTick && (
                                  <span className="rounded bg-blue-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-blue-300">
                                    1t
                                  </span>
                                )}
                                {t.martingaleStep > 0 && (
                                  <span className="rounded bg-purple-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-purple-300">
                                    M{t.martingaleStep}
                                  </span>
                                )}
                              </div>
                              <div className="truncate font-mono text-[10px] text-slate-400">
                                {t.label}
                              </div>
                            </div>

                            <div className="col-span-4 space-y-1 font-mono text-[11px] tabular-nums">
                              <div className="flex items-center gap-1.5 text-slate-200">
                                <span className="h-2 w-2 rounded-full bg-[#ff444f] shrink-0" />
                                <span>{formatSpot(t.entrySpot, t.market)}</span>
                              </div>
                              <div className="flex items-center gap-1.5 text-slate-300">
                                <span className="h-2 w-2 rounded-full border-[1.5px] border-slate-400 shrink-0" />
                                <span>{formatSpot(t.exitSpot, t.market)}</span>
                              </div>
                            </div>

                            <div className="col-span-4 text-right space-y-1 font-mono text-[11px] tabular-nums">
                              <div className="text-slate-200">
                                {t.stake.toFixed(2)} {t.currency}
                              </div>
                              <div
                                className={`font-semibold ${
                                  t.won ? 'text-[#00a79e]' : 'text-[#ff444f]'
                                }`}
                              >
                                {t.profit >= 0 ? '+' : ''}
                                {t.profit.toFixed(2)} {t.currency}
                              </div>
                            </div>
                          </div>

                          {(viewDetail || (t.legs && t.legs.length > 0)) && (
                            <div className="mt-1.5 rounded bg-[#0B0F17] px-2.5 py-1.5 font-mono text-[10px] text-slate-400 flex flex-wrap justify-between gap-2">
                              <span>
                                {t.legs && t.legs.length >= 2
                                  ? `Legs: ${t.legs[0] >= 0 ? '+' : ''}${t.legs[0].toFixed(2)} / ${t.legs[1] >= 0 ? '+' : ''}${t.legs[1].toFixed(2)}${
                                      t.legStakes
                                        ? ` · Stakes ${t.legStakes[0].toFixed(2)}/${t.legStakes[1].toFixed(2)}`
                                        : ''
                                    }`
                                  : `${t.label} · ${t.isVirtual ? 'VIRTUAL' : `#${t.seq}`} · ID: ${t.contractIds.join(', ')}`}
                              </span>
                              <span>
                                {viewDetail
                                  ? `${t.tickReason ? `${t.tickReason} · ` : ''}${t.ticks}t · ${formatGmtTimestamp(t.timestamp)}`
                                  : `${t.isVirtual ? 'VIRTUAL' : `#${t.seq}`} · ${t.ticks}t`}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'journal' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleDownloadJournal}
              disabled={filteredLogs.length === 0}
              className="flex items-center gap-1.5 rounded border border-[#2A313D] bg-[#181E29] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1F2633] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download</span>
            </button>

            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              className="flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#181E29]"
            >
              <span>Filters</span>
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          </div>

          {showFilters && (
            <div className="flex flex-wrap gap-1 rounded-lg border border-[#1F2937] bg-[#0B0F17] p-1">
              {(['all', 'info', 'win', 'loss', 'error'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setJournalFilter(f)}
                  className={`flex-1 rounded px-2 py-1 text-[11px] font-medium capitalize ${
                    journalFilter === f
                      ? 'bg-[#1F2937] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          )}

          <div className="divide-y divide-[#1F2937]/60">
            {filteredLogs.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                {connected
                  ? `You are using your ${currency} account.`
                  : 'Connect your Deriv API token to start logging journal events.'}
              </p>
            ) : (
              filteredLogs.slice(0, 80).map((entry) => (
                <div key={entry.id} className="py-2.5 space-y-1">
                  <p
                    className={`text-xs leading-relaxed ${
                      entry.level === 'win'
                        ? 'text-[#00a79e]'
                        : entry.level === 'loss' || entry.level === 'error'
                        ? 'text-[#ff444f]'
                        : entry.level === 'warn'
                        ? 'text-amber-400'
                        : 'text-slate-200'
                    }`}
                  >
                    {entry.message}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                    {formatGmtTimestamp(entry.timestamp)}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </>
  );

  const renderStatsGrid = () => (
    <div className="space-y-2.5">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setStatsInfoOpen(true)}
          className="flex items-center gap-1 text-[11px] font-medium text-slate-400 underline underline-offset-2 hover:text-white"
        >
          <HelpCircle className="h-3 w-3" />
          <span>What&apos;s this?</span>
        </button>
      </div>

      <div className="grid grid-cols-3 gap-y-3 gap-x-2 text-center">
        <div>
          <span className="block text-[11px] text-slate-400">Total stake</span>
          <span className="mt-0.5 block font-mono text-xs font-semibold text-white tabular-nums">
            {stats.totalStake.toFixed(2)} {currency}
          </span>
        </div>
        <div>
          <span className="block text-[11px] text-slate-400">Total payout</span>
          <span className="mt-0.5 block font-mono text-xs font-semibold text-white tabular-nums">
            {stats.totalPayout.toFixed(2)} {currency}
          </span>
        </div>
        <div>
          <span className="block text-[11px] text-slate-400">No. of runs</span>
          <span className="mt-0.5 block font-mono text-xs font-semibold text-white tabular-nums">
            {stats.realTrades}
          </span>
        </div>
        <div>
          <span className="block text-[11px] text-slate-400">Contracts lost</span>
          <span className="mt-0.5 block font-mono text-xs font-semibold text-[#ff444f] tabular-nums">
            {stats.realLosses}
          </span>
        </div>
        <div>
          <span className="block text-[11px] text-slate-400">Contracts won</span>
          <span className="mt-0.5 block font-mono text-xs font-semibold text-[#00a79e] tabular-nums">
            {stats.realWins}
          </span>
        </div>
        <div>
          <span className="block text-[11px] text-slate-400">Total profit/loss</span>
          <span
            className={`mt-0.5 block font-mono text-xs font-semibold tabular-nums ${
              stats.totalProfit > 0
                ? 'text-[#00a79e]'
                : stats.totalProfit < 0
                ? 'text-[#ff444f]'
                : 'text-white'
            }`}
          >
            {stats.totalProfit >= 0 ? '+' : ''}
            {stats.totalProfit.toFixed(2)} {currency}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* ==================== DESKTOP DOCKED SIDE RUN PANEL (lg+) ==================== */}
      {!open ? (
        <button
          type="button"
          onClick={onToggleOpen}
          className="hidden lg:flex fixed top-20 right-4 z-30 items-center gap-2 rounded-lg border border-[#1F2937] bg-[#131820]/95 backdrop-blur-sm px-3.5 py-2 text-xs font-semibold text-slate-200 shadow-lg hover:border-slate-600 hover:bg-[#181E29]"
          title="Open Run Panel"
        >
          <ChevronsLeft className="h-4 w-4 text-[#00a79e]" />
          <span>Run Panel</span>
        </button>
      ) : (
        <aside className="hidden lg:flex w-[360px] xl:w-[385px] shrink-0 sticky top-16 h-[calc(100vh-4rem)] border-l border-[#1F2937] bg-[#0F131A] flex-col overflow-hidden">
          {/* Top Run / Stop + Status Box + Contract Stage Progress */}
          <div className="border-b border-[#1F2937] bg-[#131820] p-3.5 shrink-0">
            <div className="flex items-center gap-2.5">
              {showRunButton && renderRunButton()}
              {renderStageProgress(true)}
              <button
                type="button"
                onClick={onToggleOpen}
                aria-label="Collapse Run Panel"
                title="Collapse Run Panel"
                className="rounded p-1.5 text-slate-400 hover:bg-[#1F2937] hover:text-white shrink-0"
              >
                <ChevronsRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Run Panel Tabs */}
          <div className="grid grid-cols-3 border-b border-[#1F2937] bg-[#131820] shrink-0">
            {(['summary', 'transactions', 'journal'] as const).map((tab) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`relative py-2.5 text-center text-xs font-medium capitalize transition-colors ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#ff444f]" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Scrollable Tab Body filling full viewport height */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5">
            {renderTabContent(false)}
          </div>

          {/* Pinned Bottom Statistics Grid, Speed Switch, Auto Reset Toggle & Reset Button */}
          <div className="border-t border-[#1F2937] bg-[#131820] p-3.5 space-y-3 shrink-0">
            {renderStatsGrid()}

            <div className="flex items-center justify-between border-t border-[#1F2937] pt-2.5">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Speed
                </span>
                <span
                  className={`font-mono text-[10px] font-semibold uppercase ${
                    isFastExec ? 'text-[#00a79e]' : 'text-slate-400'
                  }`}
                >
                  {isFastExec ? 'Fast' : 'Normal'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isFastExec}
                aria-label="Toggle fast execution speed"
                title={
                  isFastExec
                    ? 'Fast execution ON (applies to bots on all pages)'
                    : 'Normal execution speed (switch on for Fast)'
                }
                onClick={() => onToggleFastExec?.(!isFastExec)}
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
                  isFastExec
                    ? 'border-[#00a79e] bg-[#00a79e]'
                    : 'border-[#2A313D] bg-[#0B0F17]'
                }`}
              >
                <span
                  className={`inline-block h-2.5 w-2.5 rounded-full bg-white transition-transform ${
                    isFastExec ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-[#1F2937] pt-2.5">
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Auto reset on stop
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={autoResetOnStop}
                onClick={() => setAutoResetOnStop(!autoResetOnStop)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  autoResetOnStop
                    ? 'border-[#00a79e] bg-[#00a79e]'
                    : 'border-[#2A313D] bg-[#0B0F17]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    autoResetOnStop ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            <button
              type="button"
              disabled={clearDisabled}
              onClick={() => setConfirmResetOpen(true)}
              className="w-full rounded-md border border-[#2A313D] bg-[#181E29] py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-[#1F2633] disabled:opacity-40"
            >
              Reset
            </button>
          </div>
        </aside>
      )}

      {/* ==================== MOBILE BOTTOM DRAWER RUN PANEL (< lg) ==================== */}
      <div className="lg:hidden">
        {mobileExpanded ? (
          <div
            className="fixed inset-x-0 top-16 bottom-[58px] md:bottom-0 z-30 flex flex-col bg-[#0F131A] border-t border-[#1F2937]"
            role="region"
            aria-label="Mobile Run Panel"
          >
            {/* Drag / Collapse Handle + Speed Toggle + Reset Button */}
            <div className="relative flex items-center justify-between border-b border-[#1F2937] bg-[#131820] px-3 py-2.5">
              <button
                type="button"
                role="switch"
                aria-checked={isFastExec}
                aria-label="Toggle fast execution speed"
                onClick={() => onToggleFastExec?.(!isFastExec)}
                className="relative z-10 flex items-center gap-1.5 rounded border border-[#2A313D] bg-[#181E29] px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-300 hover:bg-[#1F2633]"
              >
                <span className={isFastExec ? 'text-[#00a79e]' : 'text-slate-400'}>
                  {isFastExec ? 'Fast' : 'Norm'}
                </span>
                <span
                  className={`relative inline-flex h-3.5 w-6 shrink-0 items-center rounded-full border transition-colors ${
                    isFastExec
                      ? 'border-[#00a79e] bg-[#00a79e]'
                      : 'border-[#2A313D] bg-[#0B0F17]'
                  }`}
                >
                  <span
                    className={`inline-block h-2 w-2 rounded-full bg-white transition-transform ${
                      isFastExec ? 'translate-x-3' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMobileExpanded(false)}
                aria-label="Collapse Run Panel"
                className="absolute inset-x-24 inset-y-0 flex items-center justify-center text-slate-300 hover:text-white"
              >
                <ChevronDown className="h-5 w-5" />
              </button>

              <div className="relative z-10 flex items-center gap-1.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoResetOnStop}
                  aria-label="Toggle auto reset on stop"
                  onClick={() => setAutoResetOnStop(!autoResetOnStop)}
                  className="flex items-center gap-1.5 rounded border border-[#2A313D] bg-[#181E29] px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-300 hover:bg-[#1F2633]"
                >
                  <span className={autoResetOnStop ? 'text-[#00a79e]' : 'text-slate-400'}>
                    Auto Reset
                  </span>
                  <span
                    className={`relative inline-flex h-3.5 w-6 shrink-0 items-center rounded-full border transition-colors ${
                      autoResetOnStop
                        ? 'border-[#00a79e] bg-[#00a79e]'
                        : 'border-[#2A313D] bg-[#0B0F17]'
                    }`}
                  >
                    <span
                      className={`inline-block h-2 w-2 rounded-full bg-white transition-transform ${
                        autoResetOnStop ? 'translate-x-3' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>
                <button
                  type="button"
                  disabled={clearDisabled}
                  onClick={() => setConfirmResetOpen(true)}
                  className="rounded border border-[#2A313D] bg-[#181E29] px-3 py-1 text-xs font-semibold text-slate-200 hover:bg-[#1F2633] disabled:opacity-40"
                >
                  Reset
                </button>
              </div>
            </div>

            {/* Tabs */}
            <div className="grid grid-cols-3 border-b border-[#1F2937] bg-[#131820] shrink-0">
              {(['summary', 'transactions', 'journal'] as const).map((tab) => {
                const active = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`relative py-2.5 text-center text-xs font-medium capitalize transition-colors ${
                      active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab}
                    {active && (
                      <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#ff444f]" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3.5">
              {renderTabContent(true)}
            </div>

            {/* Pinned 6-Metric Stats Grid + Run Bar */}
            <div className="border-t border-[#1F2937] bg-[#131820] px-3.5 pt-2.5 pb-3 space-y-3 shrink-0">
              {renderStatsGrid()}
              <div className="flex items-center gap-3 border-t border-[#1F2937] pt-2.5">
                {showRunButton && renderRunButton()}
                {renderStageProgress(false)}
              </div>
            </div>
          </div>
        ) : (
          /* Docked Compact Mobile Run Bar above Bottom Navigation */
          <div className="fixed inset-x-0 bottom-[58px] md:bottom-0 z-30 border-t border-[#1F2937] bg-[#131820]/95 backdrop-blur-md px-3 py-2 shadow-[0_-6px_20px_rgba(0,0,0,0.45)] space-y-1.5">
            {(trades.length > 0 || stats.realTrades > 0) && (
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono border-b border-[#1F2937]/80 pb-1">
                <span className="text-slate-400">
                  Runs <strong className="text-white">{stats.realTrades}</strong>
                </span>
                <span className="text-slate-400">
                  W/L <strong className="text-[#00a79e]">{stats.realWins}</strong>/
                  <strong className="text-[#ff444f]">{stats.realLosses}</strong>
                </span>
                <span className="text-slate-400">
                  Stake <strong className="text-white">{stats.totalStake.toFixed(2)}</strong>
                </span>
                <span className="text-slate-400">
                  Pay <strong className="text-white">{stats.totalPayout.toFixed(2)}</strong>
                </span>
                <span
                  className={`font-bold ${
                    stats.totalProfit >= 0 ? 'text-[#00a79e]' : 'text-[#ff444f]'
                  }`}
                >
                  {stats.totalProfit >= 0 ? '+' : ''}
                  {stats.totalProfit.toFixed(2)}
                </span>
              </div>
            )}
            <div className="flex items-center gap-2.5">
              {showRunButton && renderRunButton()}
              <button
                type="button"
                onClick={() => setMobileExpanded(true)}
                className="flex flex-1 min-w-0 items-center gap-2 text-left"
                aria-label="Open Run Panel"
              >
                {renderStageProgress(false)}
                <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={isFastExec}
                aria-label="Toggle fast execution speed"
                onClick={() => onToggleFastExec?.(!isFastExec)}
                className="flex items-center gap-1 rounded border border-[#2A313D] bg-[#181E29] px-1.5 py-1 text-[9px] font-semibold uppercase tracking-wide shrink-0"
                title={isFastExec ? 'Fast Execution ON' : 'Normal Execution Speed'}
              >
                <span className={isFastExec ? 'text-[#00a79e]' : 'text-slate-400'}>
                  {isFastExec ? 'Fast' : 'Norm'}
                </span>
                <span
                  className={`relative inline-flex h-3 w-5 shrink-0 items-center rounded-full border transition-colors ${
                    isFastExec
                      ? 'border-[#00a79e] bg-[#00a79e]'
                      : 'border-[#2A313D] bg-[#0B0F17]'
                  }`}
                >
                  <span
                    className={`inline-block h-1.5 w-1.5 rounded-full bg-white transition-transform ${
                      isFastExec ? 'translate-x-2.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Reset Confirmation Dialog */}
      {confirmResetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#1F2937] bg-[#111827] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Reset statistics?</h3>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              This will clear the current session counters, transaction history, and journal entries.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="rounded-lg border border-[#1F2937] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#161E2E]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={handleConfirmReset}
                className="rounded-lg bg-[#ff444f] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#e63a44] disabled:opacity-50"
              >
                {resetting ? 'Clearing...' : 'Reset'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Statistics Explanation Modal */}
      {statsInfoOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#1F2937] bg-[#111827] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Run Panel Statistics</h3>
              <button
                type="button"
                onClick={() => setStatsInfoOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="space-y-2 text-xs text-slate-300">
              <div>
                <dt className="font-semibold text-white">Total stake</dt>
                <dd className="text-slate-400">Total real capital staked across all contracts in this session.</dd>
              </div>
              <div>
                <dt className="font-semibold text-white">Total payout</dt>
                <dd className="text-slate-400">Total gross payout returned from winning real contracts.</dd>
              </div>
              <div>
                <dt className="font-semibold text-white">No. of runs / Won / Lost</dt>
                <dd className="text-slate-400">Count of real contracts settled, broken down by winning and losing outcomes.</dd>
              </div>
              <div>
                <dt className="font-semibold text-white">Total profit/loss</dt>
                <dd className="text-slate-400">Net session profit or loss (Total payout minus Total stake).</dd>
              </div>
            </dl>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setStatsInfoOpen(false)}
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
