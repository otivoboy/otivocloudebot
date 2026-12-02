import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  Download,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Square,
  Trash2,
} from 'lucide-react';
import {
  AICL_ALL_MARKETS,
  AICL_MARKET_DECIMALS,
  buildLeaderboard,
  computeAutoBotAutoStake,
  DEFAULT_AICL_CONFIG,
  formatAiClSpot,
  getBuiltInStrategies,
  INSUFFICIENT_DATA_LABEL,
  matchesStrategyFocus,
  type AiClConfig,
  type AiClContractFamily,
  type AiClContractType,
  type AiClEventType,
  type AiClSnapshot,
  type AiClStrategyFocus,
} from '../lib/aiclEngineLogic';

interface AiClPageProps {
  aiclState: AiClSnapshot | null;
  onStateUpdate: (next: AiClSnapshot) => void;
  onOpenTokenModal: () => void;
}

type AiClSubView =
  | 'live'
  | 'saved'
  | 'leaderboard'
  | 'library'
  | 'disqualified'
  | 'report'
  | 'settings';

const STRATEGY_FOCUS_OPTIONS: Array<{ value: AiClStrategyFocus; label: string }> = [
  { value: 'DIGITDIFF', label: 'Best Differs Strategies (Digit Differs · Auto-Stake)' },
  { value: 'HYBRID', label: 'Best Hybrid Strategies (EO / RF / Over-Under)' },
  { value: 'EO', label: 'Even / Odd Strategies Only' },
  { value: 'RF', label: 'Rise / Fall Strategies Only' },
  { value: 'OU', label: 'Over 4 / Under 5 Strategies Only' },
  { value: 'SAVED_BEST', label: 'Verified >75% Saved Strategies Only' },
];

function formatContractTaken(
  contractType: AiClContractType | null | undefined,
  barrierOrDigit: number | null | undefined
): string {
  if (!contractType) return '-';
  switch (contractType) {
    case 'DIGITEVEN':
      return 'Even (DIGITEVEN)';
    case 'DIGITODD':
      return 'Odd (DIGITODD)';
    case 'CALL':
      return 'Rise (CALL)';
    case 'PUT':
      return 'Fall (PUT)';
    case 'DIGITOVER':
      return `Over ${barrierOrDigit ?? ''} (DIGITOVER)`;
    case 'DIGITUNDER':
      return `Under ${barrierOrDigit ?? ''} (DIGITUNDER)`;
    case 'DIGITDIFF':
      return `Differs ${barrierOrDigit ?? ''} (DIGITDIFF)`;
    default:
      return contractType;
  }
}

function createFallbackSnapshot(): AiClSnapshot {
  const builtIns = getBuiltInStrategies();
  return {
    running: false,
    pausedReason: null,
    config: DEFAULT_AICL_CONFIG,
    mode: 'DEMO',
    executionSource: 'DISCONNECTED',
    connected: false,
    hasActiveAccount: false,
    accountLoginId: null,
    accountType: 'NONE',
    balance: 0,
    currency: 'USD',
    sessionStartingBalance: 0,
    sessionPnl: 0,
    sessionMaxDrawdown: 0,
    dailyLossUsedPct: 0,
    activeStrategyId: 'H1a',
    activeMarket: 'R_100',
    activeRecoverability: null,
    calibrationStatus: {
      enabled: true,
      phase: 'IDLE',
      targetCapital: DEFAULT_AICL_CONFIG.demoCapitalTarget,
      resetCount: 0,
      burnTradesCount: 0,
      lastMessage: null,
    },
    openTrade: null,
    latestMarketQuotes: {},
    strategies: builtIns,
    strategyStates: {},
    records: [],
    savedBestStrategies: [],
    disqualified: [],
    permanentlyBlacklistedIds: [],
    events: [],
    report: {
      generatedAt: new Date().toISOString(),
      mode: 'DEMO',
      activeStrategyId: 'H1a',
      activeMarket: 'R_100',
      activeMartingaleStep: 0,
      activeWorstCaseExposure: 0,
      balance: 0,
      sessionPnl: 0,
      maxSessionDrawdown: 0,
      dailyLossRemaining: 0,
      leaderboard: [],
      disqualified: [],
    },
  };
}

export const AiClPage: React.FC<AiClPageProps> = ({
  aiclState,
  onStateUpdate,
  onOpenTokenModal,
}) => {
  const state = aiclState ?? createFallbackSnapshot();
  const [subView, setSubView] = useState<AiClSubView>('live');
  const [busy, setBusy] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Filters & Stream View Mode
  const [streamViewMode, setStreamViewMode] = useState<'trades' | 'table' | 'raw'>('trades');
  const [tradeOutcomeFilter, setTradeOutcomeFilter] = useState<'ALL' | 'WIN' | 'LOSS'>('ALL');
  const [eventFilter, setEventFilter] = useState<AiClEventType | 'TRADES' | 'ALL'>('TRADES');
  const [lbFamily, setLbFamily] = useState<AiClContractFamily | 'ALL'>('ALL');
  const [lbMarket, setLbMarket] = useState<string>('ALL');
  const [libSearch, setLibSearch] = useState('');
  const [libFamily, setLibFamily] = useState<AiClContractFamily | 'ALL'>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Local settings draft & testing capital input
  const [draftConfig, setDraftConfig] = useState<AiClConfig | null>(null);
  const [capitalInput, setCapitalInput] = useState<string>(
    String(state.config.demoCapitalTarget ?? 30)
  );
  useEffect(() => {
    setCapitalInput(String(state.config.demoCapitalTarget ?? 30));
  }, [state.config.demoCapitalTarget]);
  const effectiveConfig = draftConfig ?? state.config;

  const approvedCount = useMemo(
    () => state.records.filter((r) => r.status === 'APPROVED').length,
    [state.records]
  );

  const activeStrategyCount = useMemo(() => {
    const bl = new Set(state.permanentlyBlacklistedIds);
    return state.strategies.filter((s) => !bl.has(s.id)).length;
  }, [state.strategies, state.permanentlyBlacklistedIds]);

  const activeKey =
    state.activeStrategyId && state.activeMarket
      ? `${state.activeStrategyId}::${state.activeMarket}`
      : null;
  const activeRuntime = activeKey ? state.strategyStates[activeKey] ?? null : null;

  const settledTradeEvents = useMemo(
    () => state.events.filter((e) => e.event === 'TRADE_SETTLED'),
    [state.events]
  );

  const filteredTrades = useMemo(() => {
    if (tradeOutcomeFilter === 'ALL') return settledTradeEvents;
    return settledTradeEvents.filter((e) => e.outcome === tradeOutcomeFilter);
  }, [settledTradeEvents, tradeOutcomeFilter]);

  const tradeSummary = useMemo(() => {
    let wins = 0;
    let losses = 0;
    let netPnl = 0;
    for (const t of settledTradeEvents) {
      if (t.outcome === 'WIN') wins++;
      else if (t.outcome === 'LOSS') losses++;
      if (typeof t.profit_loss === 'number') netPnl += t.profit_loss;
    }
    const total = settledTradeEvents.length;
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    return { total, wins, losses, winRate, netPnl };
  }, [settledTradeEvents]);

  const filteredEvents = useMemo(() => {
    if (eventFilter === 'ALL') return state.events;
    if (eventFilter === 'TRADES') {
      return state.events.filter(
        (e) => e.event === 'TRADE_PLACED' || e.event === 'TRADE_SETTLED'
      );
    }
    return state.events.filter((e) => e.event === eventFilter);
  }, [state.events, eventFilter]);

  const leaderboardRows = useMemo(
    () =>
      buildLeaderboard({
        records: state.records,
        family: lbFamily,
        market: lbMarket,
        limit: 10,
      }),
    [state.records, lbFamily, lbMarket]
  );

  const filteredLibrary = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return state.strategies.filter((s) => {
      if (libFamily !== 'ALL' && s.family !== libFamily) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
      );
    });
  }, [state.strategies, libFamily, libSearch]);

  const postAction = async (url: string, body?: unknown, label = 'action') => {
    setBusy(label);
    setErrorBanner(null);
    try {
      const res = await fetch(url, {
        method: body !== undefined ? 'POST' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Request failed');
      }
      if (data?.aiclState) onStateUpdate(data.aiclState);
    } catch (err: any) {
      setErrorBanner(err?.message || 'Operation failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleSaveConfig = async (nextCfg: AiClConfig) => {
    setBusy('save');
    setErrorBanner(null);
    try {
      const res = await fetch('/api/aicl/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: nextCfg }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to save configuration');
      if (data?.aiclState) onStateUpdate(data.aiclState);
      setDraftConfig(null);
    } catch (err: any) {
      setErrorBanner(err?.message || 'Failed to save settings.');
    } finally {
      setBusy(null);
    }
  };

  const handleCopy = (key: string, payload: unknown) => {
    const txt = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopiedId(key);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
  };

  const blacklistedSet = useMemo(
    () => new Set(state.permanentlyBlacklistedIds),
    [state.permanentlyBlacklistedIds]
  );

  const savedStrategyIds = useMemo(
    () => new Set(state.savedBestStrategies.map((s) => s.strategyId)),
    [state.savedBestStrategies]
  );

  const retestingCandidates = useMemo(
    () => state.records.filter((r) => r.retestStatus === 'RETESTING' && r.status !== 'DISQUALIFIED'),
    [state.records]
  );

  const displayedMarkets = useMemo(
    () =>
      state.config.autoScanAllMarkets
        ? AICL_ALL_MARKETS.map((m) => m.symbol)
        : state.config.markets,
    [state.config.autoScanAllMarkets, state.config.markets]
  );

  const schedulerStrategies = useMemo(() => {
    const nonBlacklisted = state.strategies.filter((s) => !blacklistedSet.has(s.id));
    if (!state.config.strategyFocusEnabled) return nonBlacklisted;
    return nonBlacklisted.filter((s) =>
      matchesStrategyFocus(s, state.config.strategyFocus, savedStrategyIds)
    );
  }, [
    state.strategies,
    blacklistedSet,
    state.config.strategyFocusEnabled,
    state.config.strategyFocus,
    savedStrategyIds,
  ]);

  const activeStrategyDef = useMemo(
    () => state.strategies.find((s) => s.id === state.activeStrategyId) ?? null,
    [state.strategies, state.activeStrategyId]
  );

  const differsAutoStakePreview = useMemo(
    () =>
      computeAutoBotAutoStake(
        state.balance > 0 ? state.balance : 100,
        state.config.differsMartingaleMultiplier
      ),
    [state.balance, state.config.differsMartingaleMultiplier]
  );

  const sourceLabel =
    state.executionSource === 'DERIV_ACTIVE_REAL'
      ? 'Active Real Account'
      : state.executionSource === 'DERIV_ACTIVE_DEMO'
      ? 'Active Demo Account'
      : 'No Active Account Connected';

  const dailyRemainingAmt = state.report.dailyLossRemaining;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Action Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#1F2937] pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">
              OTIVO AI · AI.CL
            </h1>
            <span className="text-xs text-slate-400">
              Autonomous Strategy Tester &amp; Trader · {sourceLabel}
              {state.accountLoginId ? ` (${state.accountLoginId})` : ''}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Trades directly on your active Deriv account, tracks {state.config.minTradesBeforeRanking}+
            trade approval benchmarks, and permanently blacklists any 3-strike strategy.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!state.hasActiveAccount && (
            <button
              type="button"
              onClick={onOpenTokenModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#ff444f]/60 bg-[#ff444f]/15 px-3 py-2 text-xs font-semibold text-[#ff444f] hover:bg-[#ff444f]/25 whitespace-nowrap shrink-0"
            >
              Connect Account
            </button>
          )}

          {!state.running ? (
            <button
              type="button"
              disabled={busy !== null || !state.hasActiveAccount}
              onClick={() => postAction('/api/aicl/start', undefined, 'start')}
              title={
                !state.hasActiveAccount
                  ? 'Connect an active Deriv account first'
                  : 'Start autonomous strategy trading on your active account'
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#00a79e] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#009189] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              Start Engine
            </button>
          ) : (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => postAction('/api/aicl/stop', undefined, 'stop')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#ff444f] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#e63a44] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Engine
            </button>
          )}

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => postAction('/api/aicl/reset', undefined, 'reset')}
            title="Reset session counters and unapproved tests (permanent blacklist stays locked)"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-[#1F2937] hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Session
          </button>
        </div>
      </div>

      {/* Notices / Errors */}
      {(errorBanner || state.pausedReason || !state.hasActiveAccount) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1F2937] bg-[#111827] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-amber-300">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              {errorBanner ||
                state.pausedReason ||
                'No active Deriv account connected. Connect your account from the header to run AI.CL.'}
            </span>
          </div>
          {!state.hasActiveAccount && (
            <button
              type="button"
              onClick={onOpenTokenModal}
              className="text-xs font-semibold text-[#ff444f] hover:underline whitespace-nowrap shrink-0"
            >
              Connect Deriv Account
            </button>
          )}
        </div>
      )}

      {/* 4-Column Flat Telemetry Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#1F2937] rounded-xl border border-[#1F2937] bg-[#111827]">
        <div className="p-3.5 sm:p-4">
          <span className="block text-xs text-slate-400">
            {state.hasActiveAccount
              ? `Active Account · ${state.accountType}`
              : 'Active Account · Disconnected'}
          </span>
          <span className="mt-1 block font-mono text-lg sm:text-xl font-semibold text-white tabular-nums">
            {state.hasActiveAccount ? (
              <>
                {state.balance.toFixed(2)}{' '}
                <span className="text-xs font-normal text-slate-400">{state.currency}</span>
              </>
            ) : (
              <span className="text-slate-400">Not connected</span>
            )}
          </span>
          <span
            className={`mt-0.5 block font-mono text-xs tabular-nums ${
              state.sessionPnl > 0
                ? 'text-[#00a79e]'
                : state.sessionPnl < 0
                ? 'text-[#ff444f]'
                : 'text-slate-400'
            }`}
          >
            Session {state.sessionPnl >= 0 ? '+' : ''}
            {state.sessionPnl.toFixed(2)} {state.currency}
          </span>
        </div>

        <div className="p-3.5 sm:p-4">
          <span className="block text-xs text-slate-400">Active Strategy &amp; Step</span>
          <span className="mt-1 block font-mono text-lg sm:text-xl font-semibold text-white truncate">
            {state.activeStrategyId || 'None'}{' '}
            <span className="text-xs font-normal text-slate-400">
              {state.activeMarket ? `· ${state.activeMarket}` : ''}
            </span>
          </span>
          <span className="mt-0.5 block font-mono text-xs text-slate-400 tabular-nums">
            Step {activeRuntime?.currentStep ?? 0}
            {state.activeRecoverability && state.activeRecoverability.maxStep >= 0
              ? `/${state.activeRecoverability.maxStep}`
              : ''}{' '}
            · Worst-case ${(state.activeRecoverability?.worstCaseExposure ?? 0).toFixed(2)}
          </span>
        </div>

        <div className="p-3.5 sm:p-4">
          <span className="block text-xs text-slate-400">
            {state.accountType === 'DEMO' && state.config.demoCapitalTargetEnabled
              ? 'Demo Testing Capital · Auto-Reset'
              : 'Drawdown & Daily Limit'}
          </span>
          <span className="mt-1 block font-mono text-lg sm:text-xl font-semibold text-white tabular-nums">
            {state.accountType === 'DEMO' && state.config.demoCapitalTargetEnabled ? (
              <>
                ${state.config.demoCapitalTarget.toFixed(2)}{' '}
                <span className="text-xs font-normal text-slate-400">
                  · {state.calibrationStatus?.phase ?? 'IDLE'}
                </span>
              </>
            ) : (
              <>
                {state.sessionMaxDrawdown > 0 ? `-${state.sessionMaxDrawdown.toFixed(2)}` : '0.00'}{' '}
                <span className="text-xs font-normal text-slate-400">{state.currency} max DD</span>
              </>
            )}
          </span>
          <span className="mt-0.5 block font-mono text-xs text-slate-400 tabular-nums">
            {state.accountType === 'DEMO' && state.config.demoCapitalTargetEnabled
              ? `Resets: ${state.calibrationStatus?.resetCount ?? 0} · Burn: ${
                  state.calibrationStatus?.burnTradesCount ?? 0
                } · Max DD -${state.sessionMaxDrawdown.toFixed(2)}`
              : `${state.dailyLossUsedPct.toFixed(1)}% / ${state.config.dailyLossLimitPct}% used · $${dailyRemainingAmt.toFixed(
                  2
                )} left`}
          </span>
        </div>

        <div className="p-3.5 sm:p-4">
          <span className="block text-xs text-slate-400">Strategy Registry</span>
          <span className="mt-1 block font-mono text-lg sm:text-xl font-semibold text-white tabular-nums">
            {activeStrategyCount}/{state.config.activeStrategyCap}{' '}
            <span className="text-xs font-normal text-slate-400">active</span>
          </span>
          <span className="mt-0.5 block font-mono text-xs tabular-nums">
            <span className="text-[#00a79e]">{state.savedBestStrategies.length} saved &gt;75%</span>
            <span className="text-slate-500"> · </span>
            <span className="text-slate-300">{approvedCount} approved</span>
            <span className="text-slate-500"> · </span>
            <span className="text-[#ff444f]">
              {state.permanentlyBlacklistedIds.length} disqualified
            </span>
          </span>
        </div>
      </section>

      {/* Sub-view Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#1F2937] bg-[#111827] p-1">
          {(
            [
              { id: 'live', label: `Live Stream (${tradeSummary.total} trades)` },
              { id: 'saved', label: `Saved >75% (${state.savedBestStrategies.length})` },
              { id: 'leaderboard', label: 'Leaderboard' },
              { id: 'library', label: `Library (${activeStrategyCount})` },
              { id: 'disqualified', label: `Disqualified (${state.permanentlyBlacklistedIds.length})` },
              { id: 'report', label: 'Report' },
              { id: 'settings', label: 'Settings' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubView(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subView === tab.id
                  ? 'bg-[#1F2937] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={busy !== null}
          onClick={() => postAction('/api/aicl/generate-variants', undefined, 'variants')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1F2937] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5 text-[#00a79e]" />
          Generate Variants (Cap {state.config.activeStrategyCap})
        </button>
      </div>

      {/* SUBVIEW 1: LIVE STREAM & RECOVERABILITY */}
      {subView === 'live' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Left 4 cols: Live Market Feed + Recoverability Matrix + Pin Control */}
          <div className="xl:col-span-4 space-y-4">
            <div className="rounded-xl border border-[#1F2937] bg-[#111827]">
              <div className="flex items-center justify-between gap-2 border-b border-[#1F2937] px-4 py-3">
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Markets List
                  </h2>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {Object.keys(state.latestMarketQuotes).length}/{displayedMarkets.length} feeds
                    {state.config.autoScanAllMarkets ? ' · All-Market Auto-Scan' : ''}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={state.config.autoScanAllMarkets}
                  aria-label="Analyze all available markets"
                  disabled={busy !== null}
                  onClick={() =>
                    handleSaveConfig({
                      ...state.config,
                      autoScanAllMarkets: !state.config.autoScanAllMarkets,
                    })
                  }
                  className="inline-flex items-center gap-2 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-200 hover:border-slate-600 whitespace-nowrap shrink-0"
                >
                  <span className="text-[11px] text-slate-300">All Markets</span>
                  <span
                    className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                      state.config.autoScanAllMarkets ? 'bg-[#00a79e]' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                        state.config.autoScanAllMarkets ? 'translate-x-3.5' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>
              </div>
              <div className="divide-y divide-[#1F2937] max-h-64 overflow-y-auto">
                {displayedMarkets.map((sym) => {
                  const q = state.latestMarketQuotes[sym];
                  const dec = AICL_MARKET_DECIMALS[sym] ?? 2;
                  const isActive = state.activeMarket === sym;
                  return (
                    <div
                      key={sym}
                      className={`flex items-center justify-between px-4 py-2 text-xs ${
                        isActive ? 'bg-[#1F2937]/40' : ''
                      }`}
                    >
                      <span className="font-mono font-medium text-slate-200 truncate">
                        {sym}
                        {isActive ? ' · ACTIVE' : ''}
                        {q?.conditionMet && (
                          <span className="text-[#00a79e]"> · MATCH</span>
                        )}
                      </span>
                      {q ? (
                        <span className="font-mono tabular-nums text-slate-300 shrink-0">
                          {q.quote.toFixed(dec)}{' '}
                          <span className="text-slate-500">· d{q.lastDigit}</span>
                        </span>
                      ) : (
                        <span className="text-slate-500 shrink-0">Connecting…</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Recoverability Check & Pinning */}
            <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4 space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Recoverability &amp; Strategy Target
              </h2>

              <div className="space-y-3 text-xs">
                {/* Demo Capital Calibration & Endless Blown-Account Reset Loop */}
                <div className="space-y-2 border-b border-[#1F2937] pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-300 font-medium">
                      Demo Testing Capital &amp; Auto-Reset
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={state.config.demoCapitalTargetEnabled}
                      aria-label="Enable demo capital calibration and endless auto-reset"
                      disabled={busy !== null}
                      onClick={() =>
                        handleSaveConfig({
                          ...state.config,
                          demoCapitalTargetEnabled: !state.config.demoCapitalTargetEnabled,
                        })
                      }
                      className="inline-flex items-center gap-2 text-xs text-slate-200 whitespace-nowrap shrink-0"
                    >
                      <span className="text-[11px] font-mono text-slate-400">
                        {state.config.demoCapitalTargetEnabled ? 'ON' : 'OFF'}
                      </span>
                      <span
                        className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                          state.config.demoCapitalTargetEnabled ? 'bg-[#00a79e]' : 'bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                            state.config.demoCapitalTargetEnabled
                              ? 'translate-x-3.5'
                              : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input
                        type="number"
                        min={1}
                        max={9500}
                        step={1}
                        aria-label="Testing capital in USD"
                        value={capitalInput}
                        onChange={(e) => setCapitalInput(e.target.value)}
                        className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] pl-3 pr-11 py-1.5 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-slate-500"
                      />
                      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[11px] text-slate-400">
                        USD
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        const parsed = Number(capitalInput);
                        if (!Number.isFinite(parsed) || parsed < 1) return;
                        handleSaveConfig({
                          ...state.config,
                          demoCapitalTargetEnabled: true,
                          demoCapitalTarget: parsed,
                        });
                      }}
                      className="rounded-lg bg-[#00a79e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#009189] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      Set
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null || state.accountType !== 'DEMO'}
                      onClick={() =>
                        postAction('/api/aicl/calibrate-reset', undefined, 'calibrate-reset')
                      }
                      title="Reset Demo account to $10,000 and calibrate down to your testing capital"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1F2937] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset Demo
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {state.accountType === 'REAL'
                      ? 'Active account is REAL — Demo calibration and auto-reset stay inactive.'
                      : state.config.demoCapitalTargetEnabled
                      ? `Calibrates $10,000 → $5,000 Rise/Fall (1t) → exact $${state.config.demoCapitalTarget.toFixed(
                          2
                        )}. When blown, auto-resets Demo & switches strategy endlessly.`
                      : 'Calibration OFF — trades with full Demo balance.'}
                  </p>
                  {state.accountType === 'DEMO' &&
                    state.config.demoCapitalTargetEnabled &&
                    state.calibrationStatus?.lastMessage && (
                      <div className="font-mono text-[11px] text-[#00a79e] tabular-nums break-words">
                        {state.calibrationStatus.phase}: {state.calibrationStatus.lastMessage}
                      </div>
                    )}
                </div>

                {/* Choosable Strategy Focus List with Switch */}
                <div className="space-y-1.5 border-b border-[#1F2937] pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Strategy Focus Filter</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={state.config.strategyFocusEnabled}
                      aria-label="Enable strategy focus filter"
                      disabled={busy !== null}
                      onClick={() =>
                        handleSaveConfig({
                          ...state.config,
                          strategyFocusEnabled: !state.config.strategyFocusEnabled,
                        })
                      }
                      className="inline-flex items-center gap-2 text-xs text-slate-200 whitespace-nowrap shrink-0"
                    >
                      <span className="text-[11px] font-mono text-slate-400">
                        {state.config.strategyFocusEnabled ? 'ON' : 'OFF'}
                      </span>
                      <span
                        className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                          state.config.strategyFocusEnabled ? 'bg-[#00a79e]' : 'bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                            state.config.strategyFocusEnabled
                              ? 'translate-x-3.5'
                              : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                    </button>
                  </div>
                  <select
                    aria-label="Strategy focus category"
                    value={state.config.strategyFocus}
                    disabled={busy !== null}
                    onChange={(e) =>
                      handleSaveConfig({
                        ...state.config,
                        strategyFocus: e.target.value as AiClStrategyFocus,
                        strategyFocusEnabled: true,
                      })
                    }
                    className={`w-full rounded-lg border bg-[#0B0F17] px-3 py-2 text-xs focus:outline-none focus:border-slate-500 ${
                      state.config.strategyFocusEnabled
                        ? 'border-[#00a79e]/60 text-white'
                        : 'border-[#1F2937] text-slate-400'
                    }`}
                  >
                    {STRATEGY_FOCUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="block">
                  <span className="text-slate-400">Scheduler Target</span>
                  <select
                    value={state.config.pinnedStrategyId ?? ''}
                    onChange={(e) =>
                      handleSaveConfig({
                        ...state.config,
                        pinnedStrategyId: e.target.value || null,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-slate-500"
                  >
                    <option value="">
                      {state.config.strategyFocusEnabled
                        ? `Auto Best (${state.config.strategyFocus} · ${schedulerStrategies.length})`
                        : 'Auto Round-Robin (Test All)'}
                    </option>
                    {schedulerStrategies.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id} · {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-slate-400">Target Market</span>
                  <select
                    value={state.config.autoScanAllMarkets ? '' : state.config.pinnedMarket ?? ''}
                    disabled={state.config.autoScanAllMarkets}
                    onChange={(e) =>
                      handleSaveConfig({
                        ...state.config,
                        pinnedMarket: e.target.value || null,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-slate-500 disabled:opacity-60"
                  >
                    <option value="">
                      {state.config.autoScanAllMarkets
                        ? 'Auto-Analyzing All 17 Markets (Condition Match)'
                        : 'Auto Rotate Configured Markets'}
                    </option>
                    {displayedMarkets.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {state.activeRecoverability && (
                <div className="border-t border-[#1F2937] pt-3 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      {activeStrategyDef?.family === 'DIGITDIFF' ||
                      (state.config.strategyFocusEnabled &&
                        state.config.strategyFocus === 'DIGITDIFF')
                        ? 'Differs Auto-Stake (AutoBot)'
                        : 'Base Stake'}
                    </span>
                    <span className="font-mono text-white tabular-nums">
                      ${state.activeRecoverability.baseStake.toFixed(2)} (×
                      {state.activeRecoverability.multiplier})
                    </span>
                  </div>
                  {(state.config.strategyFocus === 'DIGITDIFF' ||
                    activeStrategyDef?.family === 'DIGITDIFF') && (
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-500">AutoBot Formula Preview</span>
                      <span className="font-mono text-[#00a79e] tabular-nums">
                        ${differsAutoStakePreview.toFixed(2)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-400">Max Recoverable Step</span>
                    <span className="font-mono text-white tabular-nums">
                      Step {state.activeRecoverability.maxStep} (
                      {state.activeRecoverability.chainStakes.length} trades)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Worst-Case Chain Exposure</span>
                    <span className="font-mono text-amber-300 tabular-nums">
                      ${state.activeRecoverability.worstCaseExposure.toFixed(2)} / $
                      {state.activeRecoverability.riskCapAmount.toFixed(2)}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 break-words">
                    Chain:{' '}
                    {state.activeRecoverability.chainStakes
                      .map((s, idx) => `S${idx}:$${s.toFixed(2)}`)
                      .join(' → ')}
                  </div>
                </div>
              )}

              {state.openTrade && (
                <div className="border-t border-[#1F2937] pt-3 space-y-1 text-xs">
                  <div className="text-slate-400">Open Contract (Single Non-Overlapping)</div>
                  <div className="font-mono text-white">
                    {state.openTrade.strategyId} · {state.openTrade.contractType}
                    {state.openTrade.barrierOrDigit !== null
                      ? ` ${state.openTrade.barrierOrDigit}`
                      : ''}{' '}
                    on {state.openTrade.market}
                  </div>
                  <div className="font-mono text-slate-400 tabular-nums">
                    Stake ${state.openTrade.stake.toFixed(2)} · Step{' '}
                    {state.openTrade.martingaleStep} · ID {state.openTrade.contractId}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right 8 cols: Structured JSON Event Stream — Clear Trades Taken */}
          <div className="xl:col-span-8 rounded-xl border border-[#1F2937] bg-[#111827] flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] px-4 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Structured JSON Event Stream
                </h2>
                {streamViewMode === 'trades' ? (
                  <select
                    aria-label="Filter trades by outcome"
                    value={tradeOutcomeFilter}
                    onChange={(e) =>
                      setTradeOutcomeFilter(e.target.value as 'ALL' | 'WIN' | 'LOSS')
                    }
                    className="rounded border border-[#1F2937] bg-[#0B0F17] px-2 py-1 text-xs text-slate-300"
                  >
                    <option value="ALL">All Trades ({tradeSummary.total})</option>
                    <option value="WIN">Wins ({tradeSummary.wins})</option>
                    <option value="LOSS">Losses ({tradeSummary.losses})</option>
                  </select>
                ) : (
                  <select
                    aria-label="Filter events"
                    value={eventFilter}
                    onChange={(e) =>
                      setEventFilter(e.target.value as AiClEventType | 'TRADES' | 'ALL')
                    }
                    className="rounded border border-[#1F2937] bg-[#0B0F17] px-2 py-1 text-xs text-slate-300"
                  >
                    <option value="TRADES">Trades Only (Placed &amp; Settled)</option>
                    <option value="ALL">All Events</option>
                    <option value="TRADE_PLACED">TRADE_PLACED</option>
                    <option value="TRADE_SETTLED">TRADE_SETTLED</option>
                    <option value="CALIBRATION_TRADE">CALIBRATION_TRADE</option>
                    <option value="ACCOUNT_RESET">ACCOUNT_RESET</option>
                    <option value="STRATEGY_SAVED">STRATEGY_SAVED</option>
                    <option value="STRATEGY_APPROVED">STRATEGY_APPROVED</option>
                    <option value="STRATEGY_DISQUALIFIED">STRATEGY_DISQUALIFIED</option>
                    <option value="STRATEGY_SWITCHED">STRATEGY_SWITCHED</option>
                    <option value="CHAIN_ABORTED">CHAIN_ABORTED</option>
                    <option value="WAIT">WAIT</option>
                    <option value="PAUSED">PAUSED</option>
                    <option value="ERROR">ERROR</option>
                  </select>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded border border-[#1F2937] bg-[#0B0F17] p-0.5">
                  <button
                    type="button"
                    onClick={() => setStreamViewMode('trades')}
                    className={`rounded px-2.5 py-1 text-xs whitespace-nowrap shrink-0 ${
                      streamViewMode === 'trades' ? 'bg-[#1F2937] text-white' : 'text-slate-400'
                    }`}
                  >
                    Trades
                  </button>
                  <button
                    type="button"
                    onClick={() => setStreamViewMode('table')}
                    className={`rounded px-2.5 py-1 text-xs whitespace-nowrap shrink-0 ${
                      streamViewMode === 'table' ? 'bg-[#1F2937] text-white' : 'text-slate-400'
                    }`}
                  >
                    Events
                  </button>
                  <button
                    type="button"
                    onClick={() => setStreamViewMode('raw')}
                    className={`rounded px-2.5 py-1 text-xs whitespace-nowrap shrink-0 ${
                      streamViewMode === 'raw' ? 'bg-[#1F2937] text-white' : 'text-slate-400'
                    }`}
                  >
                    JSON
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      'events',
                      (streamViewMode === 'trades' ? filteredTrades : filteredEvents).slice(0, 50)
                    )
                  }
                  className="inline-flex items-center gap-1 rounded border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1 text-xs text-slate-300 hover:bg-[#1F2937] whitespace-nowrap shrink-0"
                >
                  {copiedId === 'events' ? (
                    <Check className="h-3 w-3 text-[#00a79e]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  Copy
                </button>
              </div>
            </div>

            {/* Summary Strip for Trades Taken */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] bg-[#0B0F17]/60 px-4 py-2 text-xs font-mono tabular-nums">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-300">
                <span>Trades: {tradeSummary.total}</span>
                <span className="text-slate-600">·</span>
                <span className="text-[#00a79e]">Won: {tradeSummary.wins}</span>
                <span className="text-slate-600">·</span>
                <span className="text-[#ff444f]">Lost: {tradeSummary.losses}</span>
                <span className="text-slate-600">·</span>
                <span>Win Rate: {tradeSummary.total > 0 ? `${tradeSummary.winRate.toFixed(1)}%` : '—'}</span>
              </div>
              <div
                className={
                  tradeSummary.netPnl > 0
                    ? 'text-[#00a79e]'
                    : tradeSummary.netPnl < 0
                    ? 'text-[#ff444f]'
                    : 'text-slate-400'
                }
              >
                Net P&amp;L: {tradeSummary.netPnl >= 0 ? '+' : ''}
                {tradeSummary.netPnl.toFixed(2)} {state.currency}
              </div>
            </div>

            {state.accountType === 'DEMO' &&
              state.config.demoCapitalTargetEnabled &&
              (state.calibrationStatus?.lastMessage || state.calibrationStatus?.resetCount > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] bg-[#0B0F17]/40 px-4 py-1.5 text-[11px] font-mono tabular-nums text-slate-300">
                  <span className="truncate">
                    [{state.calibrationStatus?.phase ?? 'IDLE'}] Target $
                    {state.config.demoCapitalTarget.toFixed(2)} ·{' '}
                    {state.calibrationStatus?.lastMessage || 'Endless Demo loop active'}
                  </span>
                  <span className="text-slate-400 shrink-0">
                    Resets: {state.calibrationStatus?.resetCount ?? 0} · Burns:{' '}
                    {state.calibrationStatus?.burnTradesCount ?? 0}
                  </span>
                </div>
              )}

            {streamViewMode === 'trades' ? (
              filteredTrades.length === 0 && !state.openTrade ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-300">No trades taken yet</p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    {state.hasActiveAccount
                      ? `Live contracts taken on your ${state.accountType} account (${state.accountLoginId}) will stream here automatically.`
                      : 'Connect your active Deriv account from the top header to run autonomous AI.CL trading.'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-[#0B0F17] text-slate-400 border-b border-[#1F2937]">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">Result</th>
                        <th className="px-3 py-2.5 font-medium">Strategy · Market</th>
                        <th className="px-3 py-2.5 font-medium">Contract Taken</th>
                        <th className="px-3 py-2.5 font-medium">Entry → Exit Spot</th>
                        <th className="px-3 py-2.5 font-medium text-right">Stake / Step</th>
                        <th className="px-3 py-2.5 font-medium text-right">P&amp;L · Bal</th>
                        <th className="px-3 py-2.5 font-medium text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2937]">
                      {state.openTrade && (
                        <tr className="bg-amber-500/5">
                          <td className="px-3 py-2.5 font-mono font-semibold text-amber-300 whitespace-nowrap">
                            OPEN
                          </td>
                          <td className="px-3 py-2.5 font-mono text-white whitespace-nowrap">
                            {state.openTrade.strategyId} · {state.openTrade.market}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className="font-mono font-medium text-slate-100 block">
                              {formatContractTaken(
                                state.openTrade.contractType,
                                state.openTrade.barrierOrDigit
                              )}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">
                              #{state.openTrade.contractId}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono tabular-nums text-slate-200 whitespace-nowrap">
                            {formatAiClSpot(state.openTrade.entrySpot, state.openTrade.market)}
                            {state.openTrade.entryDigit !== null &&
                            state.openTrade.entryDigit !== undefined
                              ? ` (d${state.openTrade.entryDigit})`
                              : ''}{' '}
                            → <span className="text-amber-300">Settling…</span>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-200 whitespace-nowrap">
                            ${state.openTrade.stake.toFixed(2)} · M{state.openTrade.martingaleStep}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-400 whitespace-nowrap">
                            Pending
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-400 whitespace-nowrap">
                            {new Date(state.openTrade.openedAt).toLocaleTimeString()}
                          </td>
                        </tr>
                      )}
                      {filteredTrades.slice(0, 120).map((ev) => (
                        <tr key={ev.id} className="hover:bg-[#1F2937]/30">
                          <td
                            className={`px-3 py-2.5 font-mono font-semibold whitespace-nowrap ${
                              ev.outcome === 'WIN' ? 'text-[#00a79e]' : 'text-[#ff444f]'
                            }`}
                          >
                            {ev.outcome ?? '-'}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-200 whitespace-nowrap">
                            {ev.strategy_id ?? '-'} · {ev.market ?? '-'}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className="font-mono font-medium text-white block">
                              {formatContractTaken(ev.contract_type, ev.barrier_or_digit)}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">
                              {ev.contract_id ? `#${ev.contract_id}` : ev.reason}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                            {ev.entry_spot !== undefined && ev.entry_spot !== null ? (
                              <>
                                <span>
                                  {formatAiClSpot(ev.entry_spot, ev.market)}
                                  {ev.entry_digit !== undefined && ev.entry_digit !== null
                                    ? ` (d${ev.entry_digit})`
                                    : ''}
                                </span>
                                <span className="text-slate-500"> → </span>
                                <span className="text-white">
                                  {formatAiClSpot(ev.exit_spot, ev.market)}
                                  {ev.exit_digit !== undefined && ev.exit_digit !== null
                                    ? ` (d${ev.exit_digit})`
                                    : ''}
                                </span>
                              </>
                            ) : (
                              <span className="text-slate-400">{ev.reason}</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-300 whitespace-nowrap">
                            {ev.stake !== null ? `$${ev.stake.toFixed(2)}` : '-'}
                            {ev.martingale_step !== null ? ` · M${ev.martingale_step}` : ''}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums whitespace-nowrap">
                            <span
                              className={`block font-semibold ${
                                (ev.profit_loss ?? 0) > 0
                                  ? 'text-[#00a79e]'
                                  : (ev.profit_loss ?? 0) < 0
                                  ? 'text-[#ff444f]'
                                  : 'text-slate-400'
                              }`}
                            >
                              {ev.profit_loss !== null
                                ? `${ev.profit_loss >= 0 ? '+' : ''}${ev.profit_loss.toFixed(2)}`
                                : '-'}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              {ev.balance_after !== null ? `$${ev.balance_after.toFixed(2)}` : ''}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-400 whitespace-nowrap">
                            {new Date(ev.timestamp).toLocaleTimeString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredEvents.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm font-medium text-slate-300">
                  No matching events recorded yet
                </p>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Structured JSON events for every trade, verified strategy save, and stop-loss audit
                  will appear here once trading begins.
                </p>
              </div>
            ) : streamViewMode === 'raw' ? (
              <div className="divide-y divide-[#1F2937] max-h-[520px] overflow-y-auto font-mono text-xs">
                {filteredEvents.slice(0, 80).map((ev) => {
                  const { id: _id, ...schemaPayload } = ev;
                  const tone =
                    ev.outcome === 'WIN' ||
                    ev.event === 'STRATEGY_APPROVED' ||
                    ev.event === 'STRATEGY_SAVED'
                      ? 'text-[#00a79e]'
                      : ev.event === 'ACCOUNT_RESET'
                      ? 'text-sky-400'
                      : ev.event === 'CALIBRATION_TRADE'
                      ? 'text-amber-300'
                      : ev.outcome === 'LOSS' ||
                        ev.event === 'STRATEGY_DISQUALIFIED' ||
                        ev.event === 'CHAIN_ABORTED' ||
                        ev.event === 'ERROR'
                      ? 'text-[#ff444f]'
                      : 'text-slate-300';
                  return (
                    <pre
                      key={ev.id}
                      className={`px-4 py-2.5 whitespace-pre-wrap break-words leading-relaxed ${tone}`}
                    >
                      {JSON.stringify(schemaPayload)}
                    </pre>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#0B0F17] text-slate-400 border-b border-[#1F2937]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Time</th>
                      <th className="px-3 py-2.5 font-medium">Event</th>
                      <th className="px-3 py-2.5 font-medium">Strategy / Market</th>
                      <th className="px-3 py-2.5 font-medium">Contract</th>
                      <th className="px-3 py-2.5 font-medium">Entry → Exit</th>
                      <th className="px-3 py-2.5 font-medium text-right">Stake / Step</th>
                      <th className="px-3 py-2.5 font-medium text-right">P&amp;L</th>
                      <th className="px-3 py-2.5 font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F2937]">
                    {filteredEvents.slice(0, 100).map((ev) => (
                      <tr key={ev.id} className="hover:bg-[#1F2937]/30">
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {new Date(ev.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="px-3 py-2 font-mono font-semibold text-slate-200 whitespace-nowrap">
                          {ev.event}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-300 whitespace-nowrap">
                          {ev.strategy_id ?? '-'} · {ev.market ?? '-'}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-300 whitespace-nowrap">
                          {formatContractTaken(ev.contract_type, ev.barrier_or_digit)}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                          {ev.entry_spot !== undefined && ev.entry_spot !== null
                            ? `${formatAiClSpot(ev.entry_spot, ev.market)}${
                                ev.exit_spot !== undefined && ev.exit_spot !== null
                                  ? ` → ${formatAiClSpot(ev.exit_spot, ev.market)}`
                                  : ''
                              }`
                            : '-'}
                        </td>
                        <td className="px-3 py-2 font-mono text-right tabular-nums text-slate-300 whitespace-nowrap">
                          {ev.stake !== null ? `$${ev.stake.toFixed(2)}` : '-'}
                          {ev.martingale_step !== null ? ` · M${ev.martingale_step}` : ''}
                        </td>
                        <td
                          className={`px-3 py-2 font-mono text-right tabular-nums whitespace-nowrap ${
                            (ev.profit_loss ?? 0) > 0
                              ? 'text-[#00a79e]'
                              : (ev.profit_loss ?? 0) < 0
                              ? 'text-[#ff444f]'
                              : 'text-slate-400'
                          }`}
                        >
                          {ev.profit_loss !== null
                            ? `${ev.profit_loss >= 0 ? '+' : ''}${ev.profit_loss.toFixed(2)}`
                            : ev.outcome ?? '-'}
                        </td>
                        <td className="px-3 py-2 text-slate-400 max-w-xs truncate" title={ev.reason}>
                          {ev.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBVIEW 1B: SAVED VERIFIED STRATEGIES (>75% WIN RATE) */}
      {subView === 'saved' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#1F2937] bg-[#111827]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2937] px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Saved Best Strategies (&gt; {state.config.minSavedWinRatePct}% Verified Win Rate)
                </h2>
                <p className="text-xs text-slate-400">
                  Strategies must exceed {state.config.minSavedWinRatePct}% win rate across{' '}
                  {state.config.minTradesBeforeRanking}+ initial trades and re-prove &gt;{' '}
                  {state.config.minSavedWinRatePct}% over {state.config.retestTradesRequired}{' '}
                  retest trades before saving here.
                </p>
              </div>
              <span className="font-mono text-xs text-[#00a79e] tabular-nums whitespace-nowrap">
                {state.savedBestStrategies.length} verified
              </span>
            </div>

            {state.savedBestStrategies.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <p className="text-sm font-medium text-slate-300">
                  No verified &gt;{state.config.minSavedWinRatePct}% strategies saved yet
                </p>
                <p className="text-xs text-slate-400 max-w-lg mx-auto">
                  When a strategy completes its initial {state.config.minTradesBeforeRanking}-trade
                  sample above {state.config.minSavedWinRatePct}% win rate, it enters retesting for{' '}
                  {state.config.retestTradesRequired} additional trades and saves here once
                  confirmed.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0B0F17] text-slate-400 border-b border-[#1F2937]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Strategy</th>
                      <th className="px-3 py-2.5 font-medium">Market / Family</th>
                      <th className="px-3 py-2.5 font-medium text-right">Initial Test</th>
                      <th className="px-3 py-2.5 font-medium text-right">Retest</th>
                      <th className="px-3 py-2.5 font-medium text-right">Overall</th>
                      <th className="px-3 py-2.5 font-medium text-right">Net P&amp;L</th>
                      <th className="px-3 py-2.5 font-medium text-right">PF / Max DD / SL</th>
                      <th className="px-3 py-2.5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F2937]">
                    {state.savedBestStrategies.map((entry) => {
                      const isPinnedTarget =
                        state.config.pinnedStrategyId === entry.strategyId &&
                        ((entry.market === 'MULTI-MARKET' && state.config.autoScanAllMarkets) ||
                          state.config.pinnedMarket === entry.market);
                      return (
                        <tr key={entry.key} className="hover:bg-[#1F2937]/30">
                          <td className="px-3 py-2.5">
                            <div className="font-mono font-semibold text-white">
                              {entry.strategyId} · {entry.strategyName}
                            </div>
                            <div className="text-[11px] text-slate-400 max-w-xs truncate">
                              {entry.description}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-200 whitespace-nowrap">
                            <div>{entry.market}</div>
                            <div className="text-[11px] text-slate-400">
                              {entry.family} · {entry.contractType}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-200 whitespace-nowrap">
                            <span className="text-[#00a79e] font-semibold">
                              {entry.initialTestWinRate.toFixed(1)}%
                            </span>
                            <span className="block text-[11px] text-slate-400">
                              {entry.initialTestTrades}t
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-200 whitespace-nowrap">
                            <span className="text-[#00a79e] font-semibold">
                              {entry.retestWinRate.toFixed(1)}%
                            </span>
                            <span className="block text-[11px] text-slate-400">
                              {entry.retestTrades}t
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-200 whitespace-nowrap">
                            <span className="text-white font-semibold">
                              {entry.overallWinRate.toFixed(1)}%
                            </span>
                            <span className="block text-[11px] text-slate-400">
                              {entry.overallWins}/{entry.overallTrades}
                            </span>
                          </td>
                          <td
                            className={`px-3 py-2.5 font-mono text-right tabular-nums font-semibold whitespace-nowrap ${
                              entry.netProfitLoss >= 0 ? 'text-[#00a79e]' : 'text-[#ff444f]'
                            }`}
                          >
                            {entry.netProfitLoss >= 0 ? '+' : ''}
                            {entry.netProfitLoss.toFixed(2)}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-300 whitespace-nowrap">
                            PF {entry.profitFactor.toFixed(2)} · DD ${entry.maxDrawdown.toFixed(2)} ·
                            SL {entry.stoplossHits}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy !== null}
                                onClick={async () => {
                                  await handleSaveConfig({
                                    ...state.config,
                                    pinnedStrategyId: entry.strategyId,
                                    autoScanAllMarkets:
                                      entry.market === 'MULTI-MARKET'
                                        ? true
                                        : state.config.autoScanAllMarkets,
                                    pinnedMarket:
                                      entry.market === 'MULTI-MARKET' ? null : entry.market,
                                  });
                                  setSubView('live');
                                }}
                                className={`rounded px-2.5 py-1 text-xs font-medium border transition-colors ${
                                  isPinnedTarget
                                    ? 'border-[#00a79e] bg-[#00a79e]/20 text-[#00a79e]'
                                    : 'border-[#1F2937] bg-[#0B0F17] text-slate-200 hover:bg-[#1F2937]'
                                }`}
                              >
                                {isPinnedTarget ? 'Active Target' : 'Trade This'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopy(`saved:${entry.key}`, entry)}
                                title="Copy verified strategy JSON"
                                className="inline-flex items-center justify-center rounded border border-[#1F2937] bg-[#0B0F17] p-1 text-slate-300 hover:bg-[#1F2937] hover:text-white"
                              >
                                {copiedId === `saved:${entry.key}` ? (
                                  <Check className="h-3.5 w-3.5 text-[#00a79e]" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={busy !== null}
                                onClick={() =>
                                  postAction(
                                    '/api/aicl/saved/remove',
                                    { key: entry.key },
                                    'remove-saved'
                                  )
                                }
                                title="Remove from saved vault"
                                className="inline-flex items-center justify-center rounded border border-[#1F2937] bg-[#0B0F17] p-1 text-slate-400 hover:border-[#ff444f]/60 hover:text-[#ff444f]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {retestingCandidates.length > 0 && (
            <div className="rounded-xl border border-[#1F2937] bg-[#111827]">
              <div className="border-b border-[#1F2937] px-4 py-3">
                <h3 className="text-sm font-semibold text-white">
                  Currently Retesting (&gt; {state.config.minSavedWinRatePct}% Candidates)
                </h3>
                <p className="text-xs text-slate-400">
                  Verifying stability over a second rolling sample before saving to the vault.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0B0F17] text-slate-400 border-b border-[#1F2937]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Strategy</th>
                      <th className="px-3 py-2.5 font-medium">Market / Family</th>
                      <th className="px-3 py-2.5 font-medium text-right">Initial Win Rate</th>
                      <th className="px-3 py-2.5 font-medium text-right">Retest Progress</th>
                      <th className="px-3 py-2.5 font-medium text-right">Retest Win Rate</th>
                      <th className="px-3 py-2.5 font-medium text-right">Net P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F2937]">
                    {retestingCandidates.map((cand) => {
                      const retestDone = Math.max(
                        0,
                        cand.tradesTotal - (cand.retestStartTrades ?? cand.tradesTotal)
                      );
                      const retestWins = Math.max(
                        0,
                        cand.wins - (cand.retestStartWins ?? cand.wins)
                      );
                      const liveRetestWinRate =
                        retestDone > 0 ? (retestWins / retestDone) * 100 : cand.retestWinRate ?? 0;
                      return (
                        <tr key={cand.key} className="hover:bg-[#1F2937]/30">
                          <td className="px-3 py-2.5 font-mono font-semibold text-white">
                            {cand.strategyId}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-300">
                            {cand.market} · {cand.family}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-[#00a79e]">
                            {(cand.initialTestWinRate ?? cand.winRate ?? 0).toFixed(1)}%
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-200">
                            {retestDone}/{cand.retestTargetTrades}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-right tabular-nums text-white">
                            {retestDone > 0 ? `${liveRetestWinRate.toFixed(1)}%` : '0.0%'}
                          </td>
                          <td
                            className={`px-3 py-2.5 font-mono text-right tabular-nums ${
                              cand.netProfitLoss >= 0 ? 'text-[#00a79e]' : 'text-[#ff444f]'
                            }`}
                          >
                            {cand.netProfitLoss >= 0 ? '+' : ''}
                            {cand.netProfitLoss.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 2: TOP-10 LEADERBOARD */}
      {subView === 'leaderboard' && (
        <div className="rounded-xl border border-[#1F2937] bg-[#111827]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2937] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Top-10 Strategy Leaderboard
              </h2>
              <p className="text-xs text-slate-400">
                Requires &ge; {state.config.minTradesBeforeRanking} trades, &le; 1 SL strike, positive
                net P&amp;L, and Top 5 in family to earn APPROVED status.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={lbFamily}
                onChange={(e) => setLbFamily(e.target.value as AiClContractFamily | 'ALL')}
                className="rounded-lg border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="ALL">All Families</option>
                <option value="HYBRID">Hybrid (×2.1)</option>
                <option value="DIGITDIFF">Digit Differs (×13)</option>
              </select>
              <select
                value={lbMarket}
                onChange={(e) => setLbMarket(e.target.value)}
                className="rounded-lg border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="ALL">All Markets</option>
                {state.config.markets.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {leaderboardRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No settled trades recorded for the selected filter yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0B0F17] text-slate-400 border-b border-[#1F2937]">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">#</th>
                    <th className="px-3 py-2.5 font-medium">Strategy</th>
                    <th className="px-3 py-2.5 font-medium">Market</th>
                    <th className="px-3 py-2.5 font-medium">Family</th>
                    <th className="px-3 py-2.5 font-medium text-right">Sample</th>
                    <th className="px-3 py-2.5 font-medium text-right">Win Rate</th>
                    <th className="px-3 py-2.5 font-medium text-right">Net P&amp;L</th>
                    <th className="px-3 py-2.5 font-medium text-right">PF</th>
                    <th className="px-3 py-2.5 font-medium text-right">Max DD</th>
                    <th className="px-3 py-2.5 font-medium text-right">SL Strikes</th>
                    <th className="px-3 py-2.5 font-medium text-right">Score</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F2937]">
                  {leaderboardRows.map((row, idx) => (
                    <tr key={row.key} className="hover:bg-[#1F2937]/30">
                      <td className="px-3 py-2.5 font-mono text-slate-400">{idx + 1}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono font-semibold text-white">{row.strategyId}</div>
                        <div className="text-[11px] text-slate-400 max-w-xs truncate">
                          {row.description}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-200">{row.market}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-300">{row.family}</td>
                      <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-200">
                        {row.wins}/{row.tradesTotal}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-right tabular-nums">
                        {row.hasSufficientSample && row.winRate !== null ? (
                          <span className="text-white">{row.winRate.toFixed(1)}%</span>
                        ) : (
                          <span className="text-amber-300">
                            {INSUFFICIENT_DATA_LABEL} ({row.tradesTotal}/{state.config.minTradesBeforeRanking})
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-3 py-2.5 font-mono text-right tabular-nums ${
                          row.netProfitLoss > 0
                            ? 'text-[#00a79e]'
                            : row.netProfitLoss < 0
                            ? 'text-[#ff444f]'
                            : 'text-slate-300'
                        }`}
                      >
                        {row.netProfitLoss >= 0 ? '+' : ''}
                        {row.netProfitLoss.toFixed(2)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-300">
                        {row.profitFactor.toFixed(2)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-300">
                        {row.maxDrawdown.toFixed(2)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-300">
                        {row.stoplossHits}/{state.config.maxStoplossStrikes}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-right tabular-nums font-semibold text-white">
                        {row.hasSufficientSample ? row.compositeScore.toFixed(3) : '—'}
                      </td>
                      <td
                        className={`px-3 py-2.5 font-mono text-xs font-semibold ${
                          row.status === 'APPROVED' ? 'text-[#00a79e]' : 'text-slate-300'
                        }`}
                      >
                        {row.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 3: STRATEGY LIBRARY */}
      {subView === 'library' && (
        <div className="rounded-xl border border-[#1F2937] bg-[#111827]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2937] px-4 py-3">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={libSearch}
                onChange={(e) => setLibSearch(e.target.value)}
                placeholder="Search strategy ID or rule…"
                className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-slate-500"
              />
            </div>

            <select
              value={libFamily}
              onChange={(e) => setLibFamily(e.target.value as AiClContractFamily | 'ALL')}
              className="rounded-lg border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="ALL">All Families ({state.strategies.length})</option>
              <option value="HYBRID">Hybrid (×2.1)</option>
              <option value="DIGITDIFF">Digit Differs (×13)</option>
            </select>
          </div>

          <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[#0B0F17] text-slate-400 border-b border-[#1F2937]">
                <tr>
                  <th className="px-3 py-2.5 font-medium">ID</th>
                  <th className="px-3 py-2.5 font-medium">Rule &amp; Description</th>
                  <th className="px-3 py-2.5 font-medium">Family</th>
                  <th className="px-3 py-2.5 font-medium">Params</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2937]">
                {filteredLibrary.map((strat) => {
                  const isBlacklisted = blacklistedSet.has(strat.id);
                  const isPinned = state.config.pinnedStrategyId === strat.id;
                  const stratRecs = state.records.filter((r) => r.strategyId === strat.id);
                  const totalTrades = stratRecs.reduce((acc, r) => acc + r.tradesTotal, 0);
                  const hasApproved = stratRecs.some((r) => r.status === 'APPROVED');

                  return (
                    <tr key={strat.id} className="hover:bg-[#1F2937]/30">
                      <td className="px-3 py-2.5 font-mono font-semibold text-white whitespace-nowrap">
                        {strat.id}
                        <span className="block text-[10px] font-normal text-slate-500">
                          {strat.isBuiltIn ? 'Built-in' : 'Generated'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-200">{strat.name}</div>
                        <div className="text-[11px] text-slate-400">{strat.description}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-300 whitespace-nowrap">
                        {strat.family}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-400 whitespace-nowrap">
                        N={strat.rule.windowN} · gap&ge;{strat.rule.gapThreshold} · {strat.rule.filter}
                      </td>
                      <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                        {isBlacklisted ? (
                          <span className="font-semibold text-[#ff444f]">DISQUALIFIED</span>
                        ) : hasApproved ? (
                          <span className="font-semibold text-[#00a79e]">
                            APPROVED · {totalTrades}t
                          </span>
                        ) : (
                          <span className="text-slate-300">TESTING · {totalTrades}t</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {isBlacklisted ? (
                          <span className="text-xs text-slate-500">Blacklisted</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              handleSaveConfig({
                                ...state.config,
                                pinnedStrategyId: isPinned ? null : strat.id,
                              })
                            }
                            className={`rounded px-2.5 py-1 text-xs font-medium border transition-colors ${
                              isPinned
                                ? 'border-[#00a79e] bg-[#00a79e]/20 text-[#00a79e]'
                                : 'border-[#1F2937] bg-[#0B0F17] text-slate-300 hover:bg-[#1F2937]'
                            }`}
                          >
                            {isPinned ? 'Pinned' : 'Pin Test'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBVIEW 4: DISQUALIFIED BLACKLIST */}
      {subView === 'disqualified' && (
        <div className="rounded-xl border border-[#1F2937] bg-[#111827]">
          <div className="border-b border-[#1F2937] px-4 py-3">
            <h2 className="text-sm font-semibold text-white">
              Permanently Disqualified Strategies (NOT LEGIT)
            </h2>
            <p className="text-xs text-slate-400">
              Any strategy hitting {state.config.maxStoplossStrikes} stop-loss events is permanently
              blacklisted across all markets and sessions.
            </p>
          </div>
          {state.disqualified.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No strategies have been permanently disqualified yet.
            </div>
          ) : (
            <div className="divide-y divide-[#1F2937]">
              {state.disqualified.map((d) => (
                <div key={`${d.strategyId}:${d.disqualifiedAt}`} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Ban className="h-4 w-4 text-[#ff444f] shrink-0" />
                      <span className="font-mono text-sm font-semibold text-white">
                        {d.strategyId}
                      </span>
                      <span className="font-mono text-xs text-slate-400">
                        · {d.family} · {d.market}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#ff444f]">{d.reason}</p>
                    <p className="mt-0.5 text-xs text-slate-400">{d.description}</p>
                  </div>
                  <div className="font-mono text-xs text-right tabular-nums text-slate-300 shrink-0">
                    <div>
                      {d.stoplossHits} strikes · {d.tradesTotal} trades
                    </div>
                    <div className="text-[#ff444f]">Net ${d.netProfitLoss.toFixed(2)}</div>
                    <div className="text-[11px] text-slate-500">
                      {new Date(d.disqualifiedAt).toLocaleString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 5: SECTION 10 REPORT */}
      {subView === 'report' && (
        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4 sm:p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-white">
                OTIVO AI Performance &amp; Audit Report
              </h2>
              <p className="text-xs text-slate-400">
                Generated {new Date(state.report.generatedAt).toLocaleString()} · Mode{' '}
                {state.report.mode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('report', state.report)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1F2937]"
            >
              {copiedId === 'report' ? (
                <Check className="h-3.5 w-3.5 text-[#00a79e]" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Copy JSON Report
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="text-slate-400 block">Current Balance</span>
              <span className="font-mono text-base font-semibold text-white tabular-nums">
                ${state.report.balance.toFixed(2)}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Session P&amp;L</span>
              <span
                className={`font-mono text-base font-semibold tabular-nums ${
                  state.report.sessionPnl >= 0 ? 'text-[#00a79e]' : 'text-[#ff444f]'
                }`}
              >
                {state.report.sessionPnl >= 0 ? '+' : ''}
                {state.report.sessionPnl.toFixed(2)}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Max Session Drawdown</span>
              <span className="font-mono text-base font-semibold text-white tabular-nums">
                {state.report.maxSessionDrawdown > 0
                  ? `-$${state.report.maxSessionDrawdown.toFixed(2)}`
                  : '$0.00'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Daily Loss Limit Remaining</span>
              <span className="font-mono text-base font-semibold text-white tabular-nums">
                ${state.report.dailyLossRemaining.toFixed(2)}
              </span>
            </div>
          </div>

          <div className="border-t border-[#1F2937] pt-4 text-xs">
            <span className="text-slate-400 block mb-1">Active Strategy &amp; Martingale</span>
            <span className="font-mono text-slate-200">
              {state.report.activeStrategyId ?? 'None'} · {state.report.activeMarket ?? '-'} · Step{' '}
              {state.report.activeMartingaleStep} · Worst-Case Exposure $
              {state.report.activeWorstCaseExposure.toFixed(2)}
            </span>
          </div>

          <div className="border-t border-[#1F2937] pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
              Leaderboard Summary ({state.report.leaderboard.length})
            </h3>
            {state.report.leaderboard.length === 0 ? (
              <p className="text-xs text-slate-400">
                {INSUFFICIENT_DATA_LABEL} — no strategy trades settled yet.
              </p>
            ) : (
              <div className="space-y-1.5 font-mono text-xs">
                {state.report.leaderboard.map((r, i) => (
                  <div key={r.key} className="flex flex-wrap justify-between gap-2 text-slate-300">
                    <span>
                      #{i + 1} {r.strategyId}@{r.market} [{r.status}]
                    </span>
                    <span className="tabular-nums">
                      {r.wins}/{r.tradesTotal} (
                      {r.hasSufficientSample && r.winRate !== null
                        ? `${r.winRate.toFixed(1)}%`
                        : INSUFFICIENT_DATA_LABEL}
                      ) · Net {r.netProfitLoss >= 0 ? '+' : ''}
                      {r.netProfitLoss.toFixed(2)} · Score {r.compositeScore.toFixed(3)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBVIEW 6: SECTION 12 CONFIGURABLE DEFAULTS */}
      {subView === 'settings' && (
        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4 sm:p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Configurable Risk &amp; Testing Parameters
              </h2>
              <p className="text-xs text-slate-400">
                Defaults follow Section 12 of the OTIVO AI specification and persist atomically to
                disk.
              </p>
            </div>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleSaveConfig(effectiveConfig)}
              className="rounded-lg bg-[#00a79e] px-4 py-2 text-xs font-semibold text-white hover:bg-[#009189] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Save Parameters
            </button>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-2">
              Enabled Synthetic Markets ({effectiveConfig.markets.length} selected)
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
              {AICL_ALL_MARKETS.map((m) => {
                const selected = effectiveConfig.markets.includes(m.symbol);
                return (
                  <button
                    key={m.symbol}
                    type="button"
                    onClick={() => {
                      const next = selected
                        ? effectiveConfig.markets.filter((x) => x !== m.symbol)
                        : [...effectiveConfig.markets, m.symbol];
                      if (next.length > 0) {
                        setDraftConfig({ ...effectiveConfig, markets: next });
                      }
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      selected
                        ? 'border-[#00a79e] bg-[#00a79e]/15 text-white'
                        : 'border-[#1F2937] bg-[#0B0F17] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span className="font-mono font-semibold block">{m.symbol}</span>
                    <span className="text-[10px] text-slate-400">{m.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-b border-[#1F2937] py-4 text-xs">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2.5">
              <div>
                <div className="font-medium text-white">All-Markets Auto-Scan</div>
                <div className="text-[11px] text-slate-400">
                  Analyze all {AICL_ALL_MARKETS.length} synthetic markets live and trade any matching
                  signal.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={effectiveConfig.autoScanAllMarkets}
                onClick={() =>
                  setDraftConfig({
                    ...effectiveConfig,
                    autoScanAllMarkets: !effectiveConfig.autoScanAllMarkets,
                    pinnedMarket: !effectiveConfig.autoScanAllMarkets
                      ? null
                      : effectiveConfig.pinnedMarket,
                  })
                }
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  effectiveConfig.autoScanAllMarkets
                    ? 'border-[#00a79e] bg-[#00a79e]'
                    : 'border-[#1F2937] bg-[#111827]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    effectiveConfig.autoScanAllMarkets ? 'translate-x-4' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2.5">
              <div>
                <div className="font-medium text-white">Differs Auto-Stake (AutoBot)</div>
                <div className="text-[11px] text-slate-400">
                  Compute Digit Differs stake via (bal × 0.98) / (1 + m), clamped $0.35–$830.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={effectiveConfig.differsAutoStake}
                onClick={() =>
                  setDraftConfig({
                    ...effectiveConfig,
                    differsAutoStake: !effectiveConfig.differsAutoStake,
                  })
                }
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  effectiveConfig.differsAutoStake
                    ? 'border-[#00a79e] bg-[#00a79e]'
                    : 'border-[#1F2937] bg-[#111827]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    effectiveConfig.differsAutoStake ? 'translate-x-4' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2.5 md:col-span-2">
              <div>
                <div className="font-medium text-white">
                  Demo Capital Calibration &amp; Endless Auto-Reset Loop
                </div>
                <div className="text-[11px] text-slate-400">
                  Burns $10,000 demo via $5,000 Rise/Fall (1t) down to your exact testing capital,
                  resets when blown, switches strategy, and never stops on its own.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={effectiveConfig.demoCapitalTargetEnabled}
                onClick={() =>
                  setDraftConfig({
                    ...effectiveConfig,
                    demoCapitalTargetEnabled: !effectiveConfig.demoCapitalTargetEnabled,
                  })
                }
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  effectiveConfig.demoCapitalTargetEnabled
                    ? 'border-[#00a79e] bg-[#00a79e]'
                    : 'border-[#1F2937] bg-[#111827]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    effectiveConfig.demoCapitalTargetEnabled ? 'translate-x-4' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {[
              {
                key: 'demoCapitalTarget',
                label: 'Demo Testing Capital Target ($ USD)',
                step: 1,
              },
              {
                key: 'minTradesBeforeRanking',
                label: 'Min Trades Before Ranking / Approval',
                step: 10,
              },
              {
                key: 'minSavedWinRatePct',
                label: 'Min Win Rate % to Save Strategy',
                step: 1,
              },
              {
                key: 'retestTradesRequired',
                label: 'Retest Trades Required Before Saving',
                step: 5,
              },
              {
                key: 'stoplossPctOfSeriesBalance',
                label: 'Stop-Loss (% of Series Starting Balance)',
                step: 1,
              },
              {
                key: 'maxStoplossStrikes',
                label: 'Max Stop-Loss Strikes (Disqualify)',
                step: 1,
              },
              {
                key: 'dailyLossLimitPct',
                label: 'Daily Loss Limit (% of Session Balance)',
                step: 1,
              },
              {
                key: 'dailyProfitTarget',
                label: 'Optional Daily Profit Target (0 = Off)',
                step: 5,
              },
              {
                key: 'hybridMartingaleMultiplier',
                label: 'Hybrid Martingale Multiplier',
                step: 0.1,
              },
              {
                key: 'differsMartingaleMultiplier',
                label: 'Digit Differs Martingale Multiplier',
                step: 1,
              },
              {
                key: 'riskCapPctOfSeriesBalance',
                label: 'Recoverability Risk Cap (% of Balance)',
                step: 5,
              },
              {
                key: 'maxStakeUser',
                label: 'Max Single Stake Cap ($)',
                step: 10,
              },
              {
                key: 'cooldownTicksAfterAbort',
                label: 'Cooldown After Abort / SL (Ticks)',
                step: 5,
              },
              {
                key: 'activeStrategyCap',
                label: 'Active Strategy Library Cap',
                step: 5,
              },
              {
                key: 'tradesPerRotation',
                label: 'Trades Per Strategy Rotation Cycle',
                step: 5,
              },
            ].map((field) => (
              <label key={field.key} className="block">
                <span className="text-slate-400">{field.label}</span>
                <input
                  type="number"
                  step={field.step}
                  value={Number((effectiveConfig as any)[field.key])}
                  onChange={(e) =>
                    setDraftConfig({
                      ...effectiveConfig,
                      [field.key]: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-slate-500"
                />
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
