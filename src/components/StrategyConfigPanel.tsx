import React, { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  BookmarkPlus,
  Activity,
  ShieldCheck,
  ArrowLeftRight,
  ListOrdered,
  RotateCcw,
} from 'lucide-react';
import {
  ALL_TRADE_TYPES,
  BARRIER_TYPES,
  BotSettings,
  DIGIT_TYPES,
  DUAL_SYNC_PAIRS,
  DUAL_TYPES,
  DualSyncPair,
  EVERY_TICK_SUPPORTED_TYPES,
  getDualSyncPairConfig,
  isEveryTickSupportedType,
  MARKETS,
  MarketSwitchMode,
  SessionStats,
  TickPoint,
  TradeType,
  TradingMode,
  VALID_DIGITS,
} from '../types';
import { evaluateAnalysisStrategies } from '../lib/analysisStrategies';
import {
  DUAL_HL_50_50_BARRIERS,
  resolveDualHlBarriers,
} from '../lib/dualHlBarriers';
import {
  DEFAULT_DUAL_OU_PREDICTIONS,
  normalizeDualOuPredictions,
  VALID_DUAL_OVER_DIGITS,
  VALID_DUAL_UNDER_DIGITS,
} from '../lib/dualOuPredictions';
import {
  getTicksBoundsForTypes,
  isRunContractType,
  RUN_MAX_TICKS,
  RUN_MIN_TICKS,
} from '../lib/onlyUpsDowns';
import {
  DEFAULT_FIXED_MART_STAKES,
  MAX_FIXED_MART_ITEMS,
  MAX_FIXED_MART_STAKE,
  normalizeFixedMartStakes,
  roundStake,
} from '../lib/fixedMartingale';
import { ContractIcon, MarketLogo } from './ContractIcons';

interface StrategyConfigPanelProps {
  settings: BotSettings;
  onChange: (next: BotSettings) => void;
  onMarketPreviewChange: (market: string) => void;
  session: SessionStats;
  onSaveStrategy: (name: string) => Promise<void>;
  actionError: string | null;
  hasVirtualToken: boolean;
  ticks?: TickPoint[];
  middleTopSlot?: React.ReactNode;
}

export const StrategyConfigPanel: React.FC<StrategyConfigPanelProps> = ({
  settings,
  onChange,
  onMarketPreviewChange,
  session,
  onSaveStrategy,
  actionError,
  hasVirtualToken,
  ticks = [],
  middleTopSlot,
}) => {
  const [saveOpen, setSaveOpen] = useState(false);
  const [strategyName, setStrategyName] = useState('');
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [hybridAddType, setHybridAddType] = useState<TradeType>('Under');
  const [analysisTypeFilter, setAnalysisTypeFilter] = useState<TradeType | 'ALL'>('ALL');
  const [editingFixedIdx, setEditingFixedIdx] = useState<number | null>(null);
  const [editingFixedVal, setEditingFixedVal] = useState<string>('');

  const isRunning = session.status === 'running' || session.status === 'stopping';
  const isDualSync = settings.mode === 'dual_sync';
  const activeDualSyncPair = getDualSyncPairConfig(settings.dualSyncPair);
  const everyTick = !isDualSync && Boolean(settings.everyTick);
  const recoveryEnabled = Boolean(settings.recoveryEnabled);
  const recoveryType: TradeType = settings.recoveryType || 'Over';
  const recoveryDigits = settings.recoveryDigits || { Over: 1, Under: 8, Differs: 0, Match: 0 };
  const recoveryBarriers = settings.recoveryBarriers || { Higher: '+0.5', Lower: '-0.5' };
  const recoveryGrowth = settings.recoveryGrowth ?? settings.growth ?? 0.02;
  const recoveryAtp = settings.recoveryAtp ?? settings.atp ?? 1.0;
  const analysisStreamEnabled = !isDualSync && Boolean(settings.analysisStreamEnabled);
  const hasAccumulator = !isDualSync && settings.types.includes('Accumulator');
  const needsDuration = isDualSync || settings.types.some((t) => t !== 'Accumulator');
  const hasBarrierType =
    !isDualSync &&
    settings.types.some((t) => BARRIER_TYPES.includes(t) || t === 'Dual H/L');
  const activeTypesForBounds = isDualSync ? [activeDualSyncPair.tradeType] : settings.types;
  const hasRunType = activeTypesForBounds.some((t) => isRunContractType(t));
  const { minTicks, maxTicks } = getTicksBoundsForTypes(activeTypesForBounds, hasBarrierType);
  const minStake = hasAccumulator ? 1 : 0.01;
  const fixedMart = Boolean(settings.fixedMart);
  const fixedMartStakes = useMemo(
    () => normalizeFixedMartStakes(settings.fixedMartStakes, minStake),
    [settings.fixedMartStakes, minStake]
  );
  const hasDual = isDualSync || settings.types.some((t) => DUAL_TYPES.includes(t));

  const selectedDigitTypes = isDualSync
    ? []
    : (Array.from(
        new Set(settings.types.filter((t) => DIGIT_TYPES.includes(t)))
      ) as ('Differs' | 'Match' | 'Over' | 'Under')[]);

  const neededBarriers: ('Higher' | 'Lower')[] = [];
  if (!isDualSync && (settings.types.includes('Higher') || settings.types.includes('Dual H/L'))) {
    neededBarriers.push('Higher');
  }
  if (!isDualSync && (settings.types.includes('Lower') || settings.types.includes('Dual H/L'))) {
    neededBarriers.push('Lower');
  }

  const recoveryIsDigit = DIGIT_TYPES.includes(recoveryType);
  const recoveryIsAccumulator = recoveryType === 'Accumulator';
  const recoveryIsDual = DUAL_TYPES.includes(recoveryType);
  const hasDualOu = !isDualSync && settings.types.includes('Dual O5/U4');
  const dualOu = normalizeDualOuPredictions(settings.dualOuPredictions);
  const recDualOu = normalizeDualOuPredictions(
    settings.recoveryDualOuPredictions ?? settings.dualOuPredictions
  );
  const hasDualHl = !isDualSync && settings.types.includes('Dual H/L');
  const activeMarketSym =
    isRunning && session.activeMarket ? session.activeMarket : settings.market;
  const activeMarketLabel =
    MARKETS.find((m) => m.symbol === activeMarketSym)?.label ?? activeMarketSym;
  const dualHlAutoPercent = Boolean(settings.dualHlAutoPercent);
  const dualHlBarrier5050 = Boolean(settings.dualHlBarrier5050);
  const dualHlTargetPercent = settings.dualHlTargetPercent ?? 50;
  const primaryDualResolved = useMemo(
    () =>
      resolveDualHlBarriers({
        market: activeMarketSym,
        ticks,
        barrier5050: dualHlBarrier5050,
        autoPercent: dualHlAutoPercent,
        targetPercent: dualHlTargetPercent,
        manualBarriers: settings.barriers,
      }),
    [
      activeMarketSym,
      ticks,
      dualHlBarrier5050,
      dualHlAutoPercent,
      dualHlTargetPercent,
      settings.barriers,
    ]
  );

  const recDualHlAutoPercent = Boolean(settings.recoveryDualHlAutoPercent);
  const recDualHlBarrier5050 = Boolean(settings.recoveryDualHlBarrier5050);
  const recDualHlTargetPercent = settings.recoveryDualHlTargetPercent ?? 50;
  const recoveryDualResolved = useMemo(
    () =>
      resolveDualHlBarriers({
        market: activeMarketSym,
        ticks,
        barrier5050: recDualHlBarrier5050,
        autoPercent: recDualHlAutoPercent,
        targetPercent: recDualHlTargetPercent,
        manualBarriers: recoveryBarriers,
      }),
    [
      activeMarketSym,
      ticks,
      recDualHlBarrier5050,
      recDualHlAutoPercent,
      recDualHlTargetPercent,
      recoveryBarriers,
    ]
  );

  const recoveryNeedsBarriers: ('Higher' | 'Lower')[] = [];
  if (recoveryType === 'Higher' || recoveryType === 'Dual H/L') {
    recoveryNeedsBarriers.push('Higher');
  }
  if (recoveryType === 'Lower' || recoveryType === 'Dual H/L') {
    recoveryNeedsBarriers.push('Lower');
  }
  const recoveryIsRun = isRunContractType(recoveryType);
  const { minTicks: recoveryMinTicks, maxTicks: recoveryMaxTicks } = getTicksBoundsForTypes(
    [recoveryType],
    recoveryNeedsBarriers.length > 0
  );

  const watchedContractTypes = useMemo(() => {
    const base = [...settings.types];
    if (recoveryEnabled && recoveryType && !base.includes(recoveryType)) {
      base.push(recoveryType);
    }
    return Array.from(new Set(base));
  }, [settings.types, recoveryEnabled, recoveryType]);

  const effectiveFilter =
    analysisTypeFilter !== 'ALL' && !watchedContractTypes.includes(analysisTypeFilter)
      ? 'ALL'
      : analysisTypeFilter;

  const streamingStrategies = useMemo(() => {
    if (!analysisStreamEnabled) return [];
    const primaryTypes = settings.types;
    const primaryBarriers = hasDualHl
      ? { Higher: primaryDualResolved.Higher, Lower: primaryDualResolved.Lower }
      : settings.barriers;
    const primaryList = evaluateAnalysisStrategies(ticks, settings.market, primaryTypes, {
      growth: settings.growth,
      barriers: primaryBarriers,
      dualOuPredictions: dualOu,
    });
    if (recoveryEnabled && recoveryType && !primaryTypes.includes(recoveryType)) {
      const recBarriersEval =
        recoveryType === 'Dual H/L'
          ? { Higher: recoveryDualResolved.Higher, Lower: recoveryDualResolved.Lower }
          : recoveryBarriers;
      const recList = evaluateAnalysisStrategies(ticks, settings.market, [recoveryType], {
        growth: recoveryGrowth,
        barriers: recBarriersEval,
        dualOuPredictions: recDualOu,
      });
      return [...primaryList, ...recList];
    }
    return primaryList;
  }, [
    analysisStreamEnabled,
    ticks,
    settings.market,
    settings.types,
    settings.growth,
    settings.barriers,
    hasDualHl,
    primaryDualResolved,
    dualOu,
    recDualOu,
    recoveryEnabled,
    recoveryType,
    recoveryGrowth,
    recoveryBarriers,
    recoveryDualResolved,
  ]);

  const filteredStreamingStrategies = useMemo(() => {
    if (effectiveFilter === 'ALL') return streamingStrategies;
    return streamingStrategies.filter((item) => item.contractType === effectiveFilter);
  }, [streamingStrategies, effectiveFilter]);

  const update = (patch: Partial<BotSettings>) => {
    const next = { ...settings, ...patch };
    next.fixedMart = Boolean(next.fixedMart);
    if (next.fixedMart) {
      next.mart = false;
      const nextMinStake = next.types.includes('Accumulator') ? 1 : 0.01;
      next.fixedMartStakes = normalizeFixedMartStakes(next.fixedMartStakes, nextMinStake);
    }
    if (next.mode === 'dual_sync') {
      const pairCfg = getDualSyncPairConfig(next.dualSyncPair);
      next.dualSyncPair = pairCfg.id;
      next.types = [pairCfg.tradeType];
      next.everyTick = false;
      next.mart = !next.fixedMart;
    } else if (next.everyTick) {
      next.ticks = 1;
      next.martTickStep = 0;
      const filtered = next.types.filter((t) => isEveryTickSupportedType(t));
      if (next.mode === 'hybrid') {
        if (filtered.length >= 2) {
          next.types = filtered;
        } else {
          const fallbackPool: TradeType[] = ['Rise', 'Fall', 'Differs', 'Over', 'Under'];
          const seeded = [...filtered];
          for (const candidate of fallbackPool) {
            if (seeded.length >= 2) break;
            if (!seeded.includes(candidate)) seeded.push(candidate);
          }
          next.types = seeded;
        }
      } else {
        next.types = [filtered[0] ?? 'Differs'];
      }
      if (!isEveryTickSupportedType(hybridAddType)) {
        setHybridAddType('Differs');
      }
      if (next.recoveryType && !isEveryTickSupportedType(next.recoveryType)) {
        next.recoveryType = 'Over';
      }
    }
    // Auto-adjust min/max ticks if Higher/Lower, Dual H/L, or Only Ups/Downs are selected
    const nextHasBarrier = next.types.some(
      (t) => BARRIER_TYPES.includes(t) || t === 'Dual H/L'
    );
    const { minTicks: nextMinTicks, maxTicks: nextMaxTicks } = getTicksBoundsForTypes(
      next.types,
      nextHasBarrier
    );
    if (!next.everyTick) {
      const parsedTicks = Number.isFinite(Number(next.ticks)) ? Math.round(Number(next.ticks)) : nextMinTicks;
      next.ticks = Math.max(nextMinTicks, Math.min(nextMaxTicks, parsedTicks));
      if (nextMinTicks >= nextMaxTicks) {
        next.martTickStep = 0;
      } else {
        const parsedMartTicks = Number.isFinite(Number(next.martTicks))
          ? Math.round(Number(next.martTicks))
          : nextMinTicks;
        next.martTicks = Math.max(nextMinTicks, Math.min(nextMaxTicks, parsedMartTicks));
      }
    }
    if (next.recoveryType) {
      const recBounds = getTicksBoundsForTypes(
        [next.recoveryType],
        BARRIER_TYPES.includes(next.recoveryType) || next.recoveryType === 'Dual H/L'
      );
      if (next.recoveryTicks !== undefined) {
        next.recoveryTicks = Math.max(
          recBounds.minTicks,
          Math.min(recBounds.maxTicks, Math.round(Number(next.recoveryTicks) || recBounds.minTicks))
        );
      }
    }
    if (
      next.types.includes('Dual H/L') &&
      (next.dualHlBarrier5050 || next.dualHlAutoPercent)
    ) {
      const resolvedNext = resolveDualHlBarriers({
        market: next.market,
        ticks,
        barrier5050: next.dualHlBarrier5050,
        autoPercent: next.dualHlAutoPercent,
        targetPercent: next.dualHlTargetPercent,
        manualBarriers: next.barriers,
      });
      next.barriers = { ...next.barriers, Higher: resolvedNext.Higher, Lower: resolvedNext.Lower };
    }
    if (
      next.recoveryType === 'Dual H/L' &&
      (next.recoveryDualHlBarrier5050 || next.recoveryDualHlAutoPercent)
    ) {
      const resolvedRecNext = resolveDualHlBarriers({
        market: next.market,
        ticks,
        barrier5050: next.recoveryDualHlBarrier5050,
        autoPercent: next.recoveryDualHlAutoPercent,
        targetPercent: next.recoveryDualHlTargetPercent,
        manualBarriers: next.recoveryBarriers || next.barriers,
      });
      next.recoveryBarriers = {
        ...(next.recoveryBarriers || {}),
        Higher: resolvedRecNext.Higher,
        Lower: resolvedRecNext.Lower,
      };
    }
    if (next.types.includes('Accumulator') && next.stake < 1) {
      next.stake = 1;
    }
    onChange(next);
  };

  const handleSelectSingleType = (t: TradeType) => {
    update({ types: [t] });
  };

  const handleModeSwitch = (mode: TradingMode) => {
    const dualSyncTradeTypes: TradeType[] = DUAL_SYNC_PAIRS.map((p) => p.tradeType);
    if (mode === 'single') {
      const candidate = settings.types[0];
      const safeType =
        candidate && !dualSyncTradeTypes.includes(candidate) ? candidate : 'Over';
      update({ mode: 'single', types: [safeType] });
    } else if (mode === 'hybrid') {
      const cleanTypes = settings.types.filter((t) => !dualSyncTradeTypes.includes(t));
      const base: TradeType[] = cleanTypes.length >= 2 ? cleanTypes : ['Over', 'Under'];
      update({ mode: 'hybrid', types: base });
    } else {
      const pairCfg = getDualSyncPairConfig(settings.dualSyncPair);
      update({
        mode: 'dual_sync',
        everyTick: false,
        mart: !Boolean(settings.fixedMart),
        dualSyncPair: pairCfg.id,
        types: [pairCfg.tradeType],
      });
    }
  };

  const handleSelectDualSyncPair = (pair: DualSyncPair) => {
    const pairCfg = getDualSyncPairConfig(pair);
    update({
      mode: 'dual_sync',
      dualSyncPair: pair,
      types: [pairCfg.tradeType],
      everyTick: false,
      mart: !Boolean(settings.fixedMart),
    });
  };

  const addHybridType = () => {
    update({ types: [...settings.types, hybridAddType] });
  };

  const removeHybridIndex = (idx: number) => {
    if (settings.types.length <= 2) return;
    update({ types: settings.types.filter((_, i) => i !== idx) });
  };

  const moveHybridIndex = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= settings.types.length) return;
    const copy = [...settings.types];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    update({ types: copy });
  };

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveErr(null);
    if (!strategyName.trim()) {
      setSaveErr('Enter a strategy name.');
      return;
    }
    setSaving(true);
    try {
      await onSaveStrategy(strategyName.trim());
      setStrategyName('');
      setSaveOpen(false);
    } catch (err: any) {
      setSaveErr(err?.message || 'Failed to save strategy.');
    } finally {
      setSaving(false);
    }
  };

  const headerSection = (
    <>
      <div className="flex items-center justify-between border-b border-[#1F2937] px-5 py-4">
        <h2 className="text-sm font-semibold text-white">Strategy Configuration</h2>
        <button
          type="button"
          onClick={() => setSaveOpen(!saveOpen)}
          disabled={isRunning}
          className="flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300 disabled:opacity-40 whitespace-nowrap"
        >
          <BookmarkPlus className="h-3.5 w-3.5" />
          <span>Save Strategy</span>
        </button>
      </div>

      {saveOpen && (
        <form
          onSubmit={handleSaveSubmit}
          className="border-b border-[#1F2937] bg-[#0B0F17] px-5 py-3.5 space-y-2.5"
        >
          <div className="flex gap-2">
            <input
              type="text"
              value={strategyName}
              onChange={(e) => setStrategyName(e.target.value)}
              maxLength={40}
              placeholder="Strategy name (max 40 chars)"
              className="flex-1 rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
          {saveErr && <p className="text-xs text-red-400">{saveErr}</p>}
        </form>
      )}
    </>
  );

  const marketExecutionSection = (
    /* Market & Execution */
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
          <div>
            <label htmlFor="market-select" className="block text-xs font-medium text-slate-400 mb-1.5">
              {settings.marketSwitchMode && settings.marketSwitchMode !== 'off'
                ? 'Starting Volatility Market'
                : 'Volatility Market'}
            </label>
            <div className="flex items-center gap-2.5">
              <MarketLogo
                symbol={
                  isRunning && session.activeMarket
                    ? session.activeMarket
                    : settings.market
                }
              />
              <select
                id="market-select"
                value={settings.market}
                disabled={isRunning}
                onChange={(e) => {
                  update({ market: e.target.value });
                  onMarketPreviewChange(e.target.value);
                }}
                className="flex-1 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none disabled:opacity-60"
              >
                {MARKETS.map((m) => (
                  <option key={m.symbol} value={m.symbol}>
                    {m.label} ({m.symbol})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {(() => {
            const marketSwitchMode: MarketSwitchMode = settings.marketSwitchMode ?? 'off';
            const allMarketSyms = MARKETS.map((m) => m.symbol);
            const activePool =
              settings.marketSwitchPool && settings.marketSwitchPool.length >= 2
                ? settings.marketSwitchPool
                : allMarketSyms;
            const activeMarketObj =
              isRunning && session.activeMarket
                ? MARKETS.find((m) => m.symbol === session.activeMarket)
                : null;

            return (
              <div
                className={`rounded-lg border p-3 space-y-2.5 transition-colors sm:col-span-2 lg:col-span-1 ${
                  marketSwitchMode !== 'off'
                    ? 'border-indigo-500/50 bg-indigo-500/5'
                    : 'border-[#1F2937] bg-[#0B0F17]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ArrowLeftRight className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                    <span className="text-xs font-semibold text-white truncate">
                      Market Switch Strategy
                    </span>
                  </div>
                  {activeMarketObj ? (
                    <span className="font-mono text-[10px] font-semibold text-emerald-400 whitespace-nowrap">
                      Live: {activeMarketObj.label}
                    </span>
                  ) : (
                    <span className="font-mono text-[10px] text-slate-400 whitespace-nowrap">
                      {marketSwitchMode === 'off'
                        ? '1 Market'
                        : `${activePool.length} Markets`}
                    </span>
                  )}
                </div>

                <div
                  role="radiogroup"
                  aria-label="Market Switch Strategy"
                  className="grid grid-cols-3 gap-1 rounded-lg border border-[#1F2937] bg-[#111827] p-1"
                >
                  {(
                    [
                      { id: 'off', label: 'Maintain' },
                      { id: 'on_loss', label: 'After Loss' },
                      { id: 'on_trade', label: 'Every Time' },
                    ] as const
                  ).map((opt) => {
                    const selected = marketSwitchMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={isRunning}
                        onClick={() =>
                          update({
                            marketSwitchMode: opt.id,
                            marketSwitchPool:
                              settings.marketSwitchPool && settings.marketSwitchPool.length >= 2
                                ? settings.marketSwitchPool
                                : allMarketSyms,
                          })
                        }
                        className={`rounded-md py-1.5 px-1.5 text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                          selected
                            ? opt.id === 'off'
                              ? 'bg-[#1F2937] text-white'
                              : 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <p className="text-[11px] text-slate-400 leading-snug">
                  {marketSwitchMode === 'off'
                    ? 'Maintains all trades on the selected single market.'
                    : marketSwitchMode === 'on_loss'
                    ? 'Switches to the next market after each real loss; stays on win.'
                    : 'Switches to the next market on every trade automatically.'}
                </p>

                {marketSwitchMode !== 'off' && (
                  <div className="pt-2 border-t border-[#1F2937] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-300">
                        Rotation Markets ({activePool.length})
                      </span>
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => update({ marketSwitchPool: allMarketSyms })}
                        className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 disabled:opacity-40"
                      >
                        Select all
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {MARKETS.map((m) => {
                        const included = activePool.includes(m.symbol);
                        const isLiveNow = isRunning && session.activeMarket === m.symbol;
                        return (
                          <button
                            key={m.symbol}
                            type="button"
                            disabled={isRunning || (included && activePool.length <= 2)}
                            onClick={() => {
                              const nextPool = included
                                ? activePool.filter((sym) => sym !== m.symbol)
                                : [...activePool, m.symbol];
                              if (nextPool.length >= 2) {
                                update({ marketSwitchPool: nextPool });
                              }
                            }}
                            className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors truncate whitespace-nowrap disabled:opacity-60 ${
                              isLiveNow
                                ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                                : included
                                ? 'border-indigo-500/60 bg-indigo-600/20 text-white'
                                : 'border-[#1F2937] bg-[#111827] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          <div>
            <span className="block text-xs font-medium text-slate-400 mb-1.5">
              Execution Speed
            </span>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#1F2937] bg-[#0B0F17] p-1">
              {(['normal', 'fast'] as const).map((speed) => (
                <button
                  key={speed}
                  type="button"
                  disabled={isRunning || everyTick}
                  onClick={() => update({ exec: speed })}
                  className={`rounded-md py-1.5 text-xs font-medium capitalize transition-colors disabled:opacity-50 ${
                    settings.exec === speed
                      ? 'bg-[#1F2937] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {speed}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {everyTick
                ? 'Overridden by Trade on Every Tick (direct 1-tick purchase per tick).'
                : settings.exec === 'fast'
                ? 'Opens next contract immediately after close with zero pause.'
                : 'One contract at a time with a 1s pause and balance sync.'}
            </p>
          </div>

          <div
            className={`rounded-lg border p-3 transition-colors ${
              everyTick
                ? 'border-blue-500/60 bg-blue-600/10'
                : 'border-[#1F2937] bg-[#0B0F17]'
            }`}
          >
            <label
              className={`flex items-center justify-between gap-2 ${
                isDualSync ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-white">Trade on Every Tick</span>
                <span className="rounded bg-blue-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-300">
                  1t
                </span>
              </div>
              <input
                type="checkbox"
                disabled={isRunning || isDualSync}
                checked={everyTick}
                onChange={(e) => update({ everyTick: e.target.checked })}
                className="h-4 w-4 rounded border-[#1F2937] bg-[#111827] accent-blue-600 shrink-0"
              />
            </label>
            <p className="mt-1.5 text-[11px] text-slate-400 leading-relaxed">
              {isDualSync
                ? 'Dual Synchronization settles both legs each cycle before applying per-leg Martingale.'
                : 'Executes 1-tick contracts gently 1-by-1 on incoming ticks using direct fast purchase, settling each contract before dispatching the next so Martingale and recovery always reset cleanly to base stake on a win.'}
            </p>
          </div>
        </div>
  );

  const contractModeSection = (
    <div className="space-y-4">
      {/* Trading Mode & Contract Types */}
      <div className="space-y-3">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-400">Trading Mode</span>
            <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#1F2937] bg-[#0B0F17] p-1">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => handleModeSwitch('single')}
                className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors text-center leading-tight ${
                  settings.mode === 'single'
                    ? 'bg-[#1F2937] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Single Type
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => handleModeSwitch('hybrid')}
                className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors text-center leading-tight ${
                  settings.mode === 'hybrid'
                    ? 'bg-[#1F2937] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Hybrid Rotation
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => handleModeSwitch('dual_sync')}
                className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors text-center leading-tight ${
                  settings.mode === 'dual_sync'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Dual Synchronization
              </button>
            </div>
          </div>

          {settings.mode === 'single' ? (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-1.5">
                {(everyTick ? EVERY_TICK_SUPPORTED_TYPES : ALL_TRADE_TYPES).map((t) => {
                  const active = settings.types[0] === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      disabled={isRunning}
                      onClick={() => handleSelectSingleType(t)}
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap truncate touch-manipulation disabled:opacity-35 disabled:cursor-not-allowed ${
                        t === 'Dual Only Ups/Downs' || (everyTick && t === 'Dual O5/U4')
                          ? 'col-span-full'
                          : t === 'Accumulator'
                          ? 'col-span-2 sm:col-span-1 lg:col-span-2 xl:col-span-1'
                          : ''
                      } ${
                        active
                          ? 'border-blue-500 bg-blue-600/15 text-white'
                          : 'border-[#1F2937] bg-[#0B0F17] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      <ContractIcon type={t} className="w-5 h-5" />
                      <span className="truncate">{t}</span>
                    </button>
                  );
                })}
              </div>
              {everyTick && (
                <p className="text-[11px] text-slate-500">
                  Showing 1-tick contract types for Trade on Every Tick mode.
                </p>
              )}
            </div>
          ) : settings.mode === 'hybrid' ? (
            <div className="space-y-2.5">
              <p className="text-[11px] text-slate-500">
                Rotates to the next contract type after each real loss; stays on win.
              </p>
              <div className="space-y-1.5">
                {settings.types.map((t, idx) => (
                  <div
                    key={`${t}-${idx}`}
                    className="flex items-center justify-between rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-1.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-500">
                        {idx + 1}.
                      </span>
                      <ContractIcon type={t} className="w-4 h-4" />
                      <span className="text-xs font-medium text-white">{t}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isRunning || idx === 0}
                        onClick={() => moveHybridIndex(idx, -1)}
                        aria-label="Move up"
                        className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isRunning || idx === settings.types.length - 1}
                        onClick={() => moveHybridIndex(idx, 1)}
                        aria-label="Move down"
                        className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isRunning || settings.types.length <= 2}
                        onClick={() => removeHybridIndex(idx)}
                        aria-label="Remove type"
                        className="p-1 text-slate-400 hover:text-red-400 disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <select
                  value={hybridAddType}
                  disabled={isRunning}
                  onChange={(e) => setHybridAddType(e.target.value as TradeType)}
                  className="flex-1 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                >
                  {(everyTick ? EVERY_TICK_SUPPORTED_TYPES : ALL_TRADE_TYPES).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={addHybridType}
                  className="flex items-center gap-1 rounded-lg border border-[#1F2937] bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5 rounded-lg border border-blue-500/35 bg-blue-500/5 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">
                  Dual Synchronization Contracts
                </span>
                <span className="font-mono text-[10px] font-semibold text-blue-300">
                  Asymmetric Martingale
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                Opens both sides together each cycle. If one side loses, Martingale increases only on the losing side while the winning side resets to base until Take Profit.
              </p>

              <div className="space-y-1.5">
                {DUAL_SYNC_PAIRS.map((pair) => {
                  const selected = activeDualSyncPair.id === pair.id;
                  return (
                    <button
                      key={pair.id}
                      type="button"
                      disabled={isRunning}
                      onClick={() => handleSelectDualSyncPair(pair.id)}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors disabled:opacity-50 ${
                        selected
                          ? 'border-blue-500 bg-blue-600/20 text-white'
                          : 'border-[#1F2937] bg-[#0B0F17] text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ContractIcon type={pair.tradeType} className="w-5 h-5 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {pair.label}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">
                            Leg 1: {pair.legLabels[0]} · Leg 2: {pair.legLabels[1]}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`font-mono text-[10px] font-semibold shrink-0 ${
                          selected ? 'text-blue-300' : 'text-slate-500'
                        }`}
                      >
                        {selected ? 'SELECTED' : 'SELECT'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {isRunning && session.dualSyncLegStakes && session.dualSyncLegSteps && (
                <div className="rounded-md border border-[#1F2937] bg-[#0B0F17] px-3 py-2 space-y-1">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                    Active Per-Leg Stakes
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
                    <div className="flex items-center justify-between rounded bg-[#111827] px-2 py-1">
                      <span className="text-slate-300">{activeDualSyncPair.legLabels[0]}</span>
                      <span className="text-white font-semibold">
                        {session.dualSyncLegStakes[0].toFixed(2)}{' '}
                        <span className="text-blue-300">M{session.dualSyncLegSteps[0]}</span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded bg-[#111827] px-2 py-1">
                      <span className="text-slate-300">{activeDualSyncPair.legLabels[1]}</span>
                      <span className="text-white font-semibold">
                        {session.dualSyncLegStakes[1].toFixed(2)}{' '}
                        <span className="text-blue-300">M{session.dualSyncLegSteps[1]}</span>
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Dynamic Contract Parameters */}
        {(selectedDigitTypes.length > 0 || neededBarriers.length > 0 || hasAccumulator || hasDualOu || hasRunType) && (
          <div className="space-y-3 border-t border-[#1F2937] pt-4">
            {hasRunType && (
              <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">
                    {isDualSync || settings.types.includes('Dual Only Ups/Downs')
                      ? 'Dual Only Ups / Only Downs (RUNHIGH + RUNLOW)'
                      : settings.types.includes('Only Ups') && settings.types.includes('Only Downs')
                      ? 'Only Ups / Only Downs (RUNHIGH / RUNLOW)'
                      : settings.types.includes('Only Ups')
                      ? 'Only Ups (RUNHIGH)'
                      : 'Only Downs (RUNLOW)'}
                  </span>
                  <span className="font-mono text-[10px] font-semibold text-blue-300 shrink-0">
                    {RUN_MIN_TICKS}–{RUN_MAX_TICKS} ticks
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Consecutive ticks must{' '}
                  {settings.types.includes('Only Ups') && !settings.types.includes('Only Downs') && !isDualSync
                    ? 'rise strictly successively after the entry spot'
                    : settings.types.includes('Only Downs') && !settings.types.includes('Only Ups') && !isDualSync
                    ? 'fall strictly successively after the entry spot'
                    : 'move strictly in one direction after the entry spot (RUNHIGH rises, RUNLOW falls)'}
                  . Any equal or opposite tick breaks the run with no payout.
                </p>
              </div>
            )}
            {selectedDigitTypes.map((dt) => {
              const currentDigit = settings.digits[dt];
              return (
                <div key={dt}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      {dt} Prediction Digit{' '}
                      <span className="font-mono text-blue-400">
                        {currentDigit === null || currentDigit === undefined ? '(Random)' : `(${currentDigit})`}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() =>
                        update({
                          digits: {
                            ...settings.digits,
                            [dt]: currentDigit === null ? VALID_DIGITS[dt][0] : null,
                          },
                        })
                      }
                      className={`text-[11px] font-medium ${
                        currentDigit === null ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {currentDigit === null ? 'Random each trade (active)' : 'Use random'}
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {VALID_DIGITS[dt].map((d) => {
                      const active = currentDigit === d;
                      return (
                        <button
                          key={d}
                          type="button"
                          disabled={isRunning}
                          onClick={() =>
                            update({ digits: { ...settings.digits, [dt]: d } })
                          }
                          className={`rounded-md border py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                            active
                              ? 'border-blue-500 bg-blue-600 text-white'
                              : 'border-[#1F2937] bg-[#0B0F17] text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          {d}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {hasDualOu && (
              <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-3 space-y-3">
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      Dual O5/U4 Side Predictions
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[10px] font-semibold text-blue-300">
                        Over {dualOu.over} / Under {dualOu.under}
                      </span>
                      {(dualOu.over !== DEFAULT_DUAL_OU_PREDICTIONS.over ||
                        dualOu.under !== DEFAULT_DUAL_OU_PREDICTIONS.under) && (
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() =>
                            update({ dualOuPredictions: { ...DEFAULT_DUAL_OU_PREDICTIONS } })
                          }
                          className="text-[10px] font-medium text-slate-400 hover:text-white disabled:opacity-40"
                        >
                          Reset 5/4
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Edit both Over and Under digit predictions independently
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      Over Prediction{' '}
                      <span className="font-mono text-blue-400">({dualOu.over})</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      Wins on {dualOu.over + 1}–9
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label="Dual Over Prediction Digit"
                    className="grid grid-cols-5 gap-1.5"
                  >
                    {VALID_DUAL_OVER_DIGITS.map((d) => {
                      const active = dualOu.over === d;
                      return (
                        <button
                          key={`dual-over-${d}`}
                          type="button"
                          disabled={isRunning}
                          aria-pressed={active}
                          aria-label={`Dual Over digit ${d}`}
                          onClick={() =>
                            update({
                              dualOuPredictions: { ...dualOu, over: d },
                            })
                          }
                          className={`rounded-md border py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                            active
                              ? 'border-blue-500 bg-blue-600 text-white'
                              : 'border-[#1F2937] bg-[#111827] text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          {d}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2 border-t border-[#1F2937]">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      Under Prediction{' '}
                      <span className="font-mono text-emerald-400">({dualOu.under})</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      Wins on 0–{dualOu.under - 1}
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label="Dual Under Prediction Digit"
                    className="grid grid-cols-5 gap-1.5"
                  >
                    {VALID_DUAL_UNDER_DIGITS.map((d) => {
                      const active = dualOu.under === d;
                      return (
                        <button
                          key={`dual-under-${d}`}
                          type="button"
                          disabled={isRunning}
                          aria-pressed={active}
                          aria-label={`Dual Under digit ${d}`}
                          onClick={() =>
                            update({
                              dualOuPredictions: { ...dualOu, under: d },
                            })
                          }
                          className={`rounded-md border py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                            active
                              ? 'border-emerald-500 bg-emerald-600 text-white'
                              : 'border-[#1F2937] bg-[#111827] text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          {d}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {hasDualHl && (
              <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-white block">
                      Dual H/L Auto Percentage &amp; Barrier 50/50%
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Auto-adjusts barriers for {activeMarketLabel} ({activeMarketSym})
                    </span>
                  </div>
                  <span className="font-mono text-[10px] font-semibold text-blue-300 shrink-0">
                    {dualHlBarrier5050
                      ? '50/50% ON'
                      : dualHlAutoPercent
                      ? `AUTO ${dualHlTargetPercent}%`
                      : 'MANUAL'}
                  </span>
                </div>

                {/* Auto Percentage Switch */}
                <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#1F2937]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-slate-200">Auto Percentage</span>
                      <span className="font-mono text-[10px] font-semibold text-blue-400">
                        {dualHlAutoPercent ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Adapts Higher &amp; Lower barriers to live market volatility &amp; target %.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={dualHlAutoPercent}
                    aria-label="Toggle Dual H/L Auto Percentage"
                    disabled={isRunning}
                    onClick={() => update({ dualHlAutoPercent: !dualHlAutoPercent })}
                    className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                      dualHlAutoPercent
                        ? 'border-blue-400 bg-blue-600'
                        : 'border-[#334155] bg-[#1E293B]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        dualHlAutoPercent ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {dualHlAutoPercent && !dualHlBarrier5050 && (
                  <div className="space-y-1.5 pl-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-400">Target % (10–90%)</span>
                      <input
                        type="number"
                        min={10}
                        max={90}
                        step={5}
                        disabled={isRunning}
                        value={dualHlTargetPercent}
                        onChange={(e) =>
                          update({
                            dualHlTargetPercent: Math.max(
                              10,
                              Math.min(90, Number(e.target.value) || 50)
                            ),
                          })
                        }
                        className="w-16 rounded border border-[#1F2937] bg-[#111827] px-2 py-1 text-right font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {[30, 40, 50, 60, 70].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          disabled={isRunning}
                          onClick={() => update({ dualHlTargetPercent: pct })}
                          className={`rounded border py-1 font-mono text-[11px] font-medium transition-colors ${
                            dualHlTargetPercent === pct
                              ? 'border-blue-500 bg-blue-600/20 text-white'
                              : 'border-[#1F2937] bg-[#111827] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Barrier 50/50% Switch */}
                <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#1F2937]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-slate-200">Barrier 50/50%</span>
                      <span className="font-mono text-[10px] font-semibold text-emerald-400">
                        {dualHlBarrier5050 ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Detects active market and locks its calibrated 50% Lower / Higher barrier.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={dualHlBarrier5050}
                    aria-label="Toggle Dual H/L Barrier 50/50%"
                    disabled={isRunning}
                    onClick={() =>
                      update({
                        dualHlBarrier5050: !dualHlBarrier5050,
                        ...(!dualHlBarrier5050 ? { dualHlAutoPercent: true } : {}),
                      })
                    }
                    className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                      dualHlBarrier5050
                        ? 'border-emerald-400 bg-emerald-600'
                        : 'border-[#334155] bg-[#1E293B]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        dualHlBarrier5050 ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {(dualHlBarrier5050 || dualHlAutoPercent) && (
                  <div className="rounded-md border border-[#1F2937] bg-[#111827] px-2.5 py-2 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">
                        Market Detected:{' '}
                        <strong className="text-white">{activeMarketLabel}</strong>
                      </span>
                      <span className="font-mono font-semibold text-emerald-300 tabular-nums">
                        L {primaryDualResolved.Lower} / H {primaryDualResolved.Higher}
                      </span>
                    </div>
                    {dualHlBarrier5050 && (
                      <details className="text-[11px] text-slate-400">
                        <summary className="cursor-pointer text-blue-400 hover:text-blue-300 select-none">
                          View 13-market 50/50% barriers
                        </summary>
                        <div className="mt-1.5 grid grid-cols-2 gap-1 max-h-36 overflow-y-auto pr-1">
                          {MARKETS.map((m) => {
                            const p = DUAL_HL_50_50_BARRIERS[m.symbol];
                            const isCur = m.symbol === activeMarketSym;
                            return (
                              <div
                                key={m.symbol}
                                className={`flex items-center justify-between rounded px-1.5 py-0.5 font-mono text-[10px] ${
                                  isCur
                                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                                    : 'bg-[#0B0F17] text-slate-400'
                                }`}
                              >
                                <span className="truncate mr-1">{m.label}</span>
                                <span className="shrink-0">
                                  {p?.Lower}/{p?.Higher}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </details>
                    )}
                  </div>
                )}
              </div>
            )}

            {neededBarriers.map((bt) => {
              const autoLocked = hasDualHl && (dualHlBarrier5050 || dualHlAutoPercent);
              const displayedVal = autoLocked
                ? primaryDualResolved[bt]
                : settings.barriers[bt] ?? (bt === 'Higher' ? '+0.5' : '-0.5');
              return (
                <div key={bt}>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-300">
                      {bt} Barrier Offset (signed, e.g. +0.5 or -0.5)
                    </label>
                    {autoLocked && (
                      <span className="font-mono text-[10px] text-emerald-400">
                        {dualHlBarrier5050 ? '50/50% Auto' : `Auto ${dualHlTargetPercent}%`}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      disabled={isRunning || autoLocked}
                      value={displayedVal}
                      onChange={(e) =>
                        update({
                          barriers: { ...settings.barriers, [bt]: e.target.value },
                        })
                      }
                      className="w-28 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none disabled:opacity-65"
                    />
                    <div className="flex flex-wrap gap-1">
                      {(bt === 'Higher'
                        ? ['+0.1', '+0.5', '+1']
                        : ['-0.1', '-0.5', '-1']
                      ).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={isRunning || autoLocked}
                          onClick={() =>
                            update({
                              barriers: { ...settings.barriers, [bt]: preset },
                            })
                          }
                          className="rounded border border-[#1F2937] bg-[#0B0F17] px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-slate-700 disabled:opacity-40"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}

            {hasAccumulator && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-xs font-medium text-slate-300 mb-1.5">
                    Growth Rate
                  </span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((pct) => {
                      const val = pct / 100;
                      const active = Math.round(settings.growth * 100) === pct;
                      return (
                        <button
                          key={pct}
                          type="button"
                          disabled={isRunning}
                          onClick={() => update({ growth: val })}
                          className={`flex-1 rounded border py-1.5 font-mono text-xs font-medium ${
                            active
                              ? 'border-blue-500 bg-blue-600/20 text-white'
                              : 'border-[#1F2937] bg-[#0B0F17] text-slate-400'
                          }`}
                        >
                          {pct}%
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label htmlFor="accu-tp" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Limit Order TP
                  </label>
                  <input
                    id="accu-tp"
                    type="number"
                    step="0.01"
                    min="0.01"
                    disabled={isRunning}
                    value={settings.atp}
                    onChange={(e) => update({ atp: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Analysis Tool Strategies Stream (Switch ON/OFF) */}
        {!isDualSync && (
        <div
          className={`rounded-lg border p-3.5 space-y-3 transition-colors ${
            analysisStreamEnabled
              ? 'border-indigo-500/50 bg-indigo-500/5'
              : 'border-[#1F2937] bg-[#0B0F17]'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-indigo-400 shrink-0" />
                <span className="text-xs font-semibold text-white">
                  Analysis Tool Strategies
                </span>
                <span className="font-mono text-[10px] font-semibold text-indigo-300">
                  {analysisStreamEnabled ? 'ON' : 'OFF'}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Streams live strategies from Analysis Tool for all selected contract types.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={analysisStreamEnabled}
              aria-label="Toggle Analysis Tool Strategies Stream"
              disabled={isRunning}
              onClick={() => update({ analysisStreamEnabled: !analysisStreamEnabled })}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                analysisStreamEnabled
                  ? 'border-indigo-400 bg-indigo-600'
                  : 'border-[#334155] bg-[#1E293B]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  analysisStreamEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {analysisStreamEnabled && (
            <div className="space-y-2.5 pt-1 border-t border-[#1F2937]">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="font-mono tabular-nums">
                  {settings.market} · {ticks.length} ticks buffered
                  {ticks.length > 0 ? ` · Digit ${ticks[ticks.length - 1].lastDigit}` : ''}
                </span>
                {session.activeAnalysisStrategy && (
                  <span className="font-mono text-indigo-300 truncate max-w-[150px]">
                    Active: {session.activeAnalysisStrategy}
                  </span>
                )}
              </div>

              {watchedContractTypes.length > 1 && (
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setAnalysisTypeFilter('ALL')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      effectiveFilter === 'ALL'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-[#111827] text-slate-400 hover:text-white'
                    }`}
                  >
                    All ({streamingStrategies.length})
                  </button>
                  {watchedContractTypes.map((wt) => (
                    <button
                      key={wt}
                      type="button"
                      onClick={() => setAnalysisTypeFilter(wt)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        effectiveFilter === wt
                          ? 'bg-indigo-600 text-white'
                          : 'bg-[#111827] text-slate-400 hover:text-white'
                      }`}
                    >
                      {wt}
                    </button>
                  ))}
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={Boolean(settings.analysisSignalGate)}
                  onChange={(e) => update({ analysisSignalGate: e.target.checked })}
                  className="h-3.5 w-3.5 accent-indigo-500"
                />
                <span>Wait for ENTER signal before opening trade</span>
              </label>

              {filteredStreamingStrategies.length === 0 ? (
                <div className="rounded-lg border border-[#1F2937] bg-[#111827] p-3 text-center text-xs text-slate-400">
                  Streaming market ticks to evaluate Analysis Tool strategies…
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-[#1F2937] rounded-lg border border-[#1F2937] bg-[#111827]">
                  {filteredStreamingStrategies.map((strat) => {
                    const pinnedId = settings.analysisStrategyByType?.[strat.contractType];
                    const isPinned = pinnedId === strat.id;
                    const isRecOnly =
                      recoveryEnabled &&
                      recoveryType === strat.contractType &&
                      !settings.types.includes(strat.contractType);
                    const signalColor =
                      strat.signal === 'ENTER'
                        ? 'text-emerald-400'
                        : strat.signal === 'WATCH'
                        ? 'text-amber-400'
                        : 'text-slate-400';

                    return (
                      <button
                        key={strat.id}
                        type="button"
                        disabled={isRunning}
                        onClick={() => {
                          const nextMap = { ...(settings.analysisStrategyByType || {}) };
                          if (isPinned) {
                            delete nextMap[strat.contractType];
                          } else {
                            nextMap[strat.contractType] = strat.id;
                          }
                          update({ analysisStrategyByType: nextMap });
                        }}
                        className={`w-full text-left px-3 py-2.5 transition-colors hover:bg-[#161E2E] disabled:cursor-not-allowed ${
                          isPinned ? 'bg-indigo-600/15' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                              <span className="font-semibold text-indigo-300">
                                {strat.contractType}
                              </span>
                              {isRecOnly && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-300">Recovery</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{strat.source}</span>
                            </div>
                            <p className="text-xs font-semibold text-white truncate">
                              {strat.name}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span
                              className={`block font-mono text-[11px] font-bold uppercase ${signalColor}`}
                            >
                              {strat.signal} · {strat.confidence}%
                            </span>
                            <span className="block font-mono text-[11px] text-slate-200 tabular-nums">
                              {strat.recommendation}
                            </span>
                          </div>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                          <span className="font-mono truncate">{strat.summary}</span>
                          <span className="shrink-0 font-medium text-indigo-300">
                            {isPinned ? 'Pinned' : pinnedId ? 'Select' : 'Auto'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
        )}
    </div>
  );

  const stakeDurationSection = (
    /* Stake & Duration */
    <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="stake-input" className="block text-xs font-medium text-slate-400 mb-1.5">
              {fixedMart ? 'Stake (Fixed #1)' : 'Stake'} {hasDual ? '(per leg)' : ''}
            </label>
            <input
              id="stake-input"
              type="number"
              step="0.01"
              min={minStake}
              max={5000}
              disabled={isRunning || fixedMart}
              value={fixedMart ? fixedMartStakes[0] : settings.stake}
              onChange={(e) => update({ stake: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none disabled:opacity-60"
            />
          </div>

          {needsDuration ? (
            <div>
              <label htmlFor="ticks-input" className="block text-xs font-medium text-slate-400 mb-1.5">
                {everyTick ? 'Duration (1 tick locked)' : `Duration (${minTicks}-${maxTicks} ticks)`}
              </label>
              <input
                id="ticks-input"
                type="number"
                step="1"
                min={minTicks}
                max={maxTicks}
                disabled={isRunning || everyTick}
                value={everyTick ? 1 : settings.ticks}
                onChange={(e) => update({ ticks: Number(e.target.value) })}
                className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none disabled:opacity-60"
              />
            </div>
          ) : (
            <div className="flex items-end pb-2 text-xs text-slate-500">
              Accumulator uses limit TP
            </div>
          )}
    </div>
  );

  const martingaleRiskSection = (
    <div className="space-y-4">
      {/* Martingale */}
      <div className="space-y-3">
        <div className={`space-y-3 transition-opacity ${fixedMart ? 'opacity-50' : ''}`}>
            <label
              className={`flex items-center justify-between ${
                isRunning || isDualSync || fixedMart ? 'cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <div>
                <span className="text-xs font-medium text-slate-200 block">
                  {isDualSync ? 'Per-Leg Martingale Multiplier' : 'Martingale Recovery'}
                </span>
                {fixedMart ? (
                  <span className="text-[11px] text-purple-300">
                    Disabled while Fixed Martingale is ON
                  </span>
                ) : (
                  isDualSync && (
                    <span className="text-[11px] text-slate-400">
                      Active automatically for losing side only until TP
                    </span>
                  )
                )}
              </div>
              <input
                type="checkbox"
                aria-label="Toggle Normal Martingale"
                disabled={isRunning || isDualSync || fixedMart}
                checked={fixedMart ? false : isDualSync ? true : settings.mart}
                onChange={(e) => update({ mart: e.target.checked })}
                className="h-4 w-4 rounded border-[#1F2937] bg-[#0B0F17] accent-blue-600 disabled:cursor-not-allowed"
              />
            </label>

            {!fixedMart && (settings.mart || isDualSync) && (
              <div className="space-y-3 pl-1">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="mult-input" className="block text-[11px] text-slate-400 mb-1">
                      Multiplier (1.1-100)
                    </label>
                    <input
                      id="mult-input"
                      type="number"
                      step="0.1"
                      min="1.1"
                      max="100"
                      disabled={isRunning || fixedMart}
                      value={settings.mult}
                      onChange={(e) => update({ mult: Number(e.target.value) })}
                      className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-blue-500 focus:outline-none disabled:opacity-50"
                    />
                  </div>
                  {needsDuration && !everyTick && minTicks < maxTicks && (
                    <div className="flex items-end">
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pb-1.5">
                        <input
                          type="checkbox"
                          disabled={isRunning}
                          checked={settings.martTickStep > 0}
                          onChange={(e) =>
                            update({
                              martTickStep: e.target.checked ? 2 : 0,
                              martTicks:
                                settings.ticks === minTicks ? minTicks + 1 : minTicks,
                            })
                          }
                          className="h-3.5 w-3.5 accent-blue-600"
                        />
                        <span>Switch ticks on step</span>
                      </label>
                    </div>
                  )}
                </div>

                {needsDuration && !everyTick && minTicks < maxTicks && settings.martTickStep > 0 && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="mart-step" className="block text-[11px] text-slate-400 mb-1">
                        From Step (1-50)
                      </label>
                      <input
                        id="mart-step"
                        type="number"
                        min="1"
                        max="50"
                        disabled={isRunning}
                        value={settings.martTickStep}
                        onChange={(e) =>
                          update({ martTickStep: Math.max(1, Number(e.target.value)) })
                        }
                        className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="mart-ticks" className="block text-[11px] text-slate-400 mb-1">
                        New Ticks ({minTicks}-{maxTicks})
                      </label>
                      <input
                        id="mart-ticks"
                        type="number"
                        min={minTicks}
                        max={maxTicks}
                        disabled={isRunning}
                        value={settings.martTicks}
                        onChange={(e) =>
                          update({ martTicks: Number(e.target.value) })
                        }
                        className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Fixed Martingale Card */}
          <div
            className={`rounded-lg border p-3.5 space-y-3 transition-colors ${
              fixedMart
                ? 'border-purple-500/55 bg-purple-500/5'
                : 'border-[#1F2937] bg-[#0B0F17]'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <ListOrdered className="h-4 w-4 text-purple-400 shrink-0" />
                  <span className="text-xs font-semibold text-white">Fixed Martingale</span>
                  <span className="font-mono text-[10px] font-semibold text-purple-300">
                    {fixedMart ? 'ON' : 'OFF'}
                  </span>
                  <span className="rounded bg-purple-500/15 px-1.5 py-0.5 font-mono text-[10px] text-purple-200 tabular-nums">
                    {fixedMartStakes.length} items
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400 leading-snug">
                  Uses editable fixed stake items per step (Item #1 initial, Item #2+ on losses) and disables normal multiplier Martingale when ON.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={fixedMart}
                aria-label="Toggle Fixed Martingale"
                disabled={isRunning}
                onClick={() => {
                  const nextOn = !fixedMart;
                  setEditingFixedIdx(null);
                  update({
                    fixedMart: nextOn,
                    mart: nextOn ? false : isDualSync ? true : settings.mart,
                    fixedMartStakes: normalizeFixedMartStakes(
                      settings.fixedMartStakes,
                      minStake
                    ),
                  });
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                  fixedMart
                    ? 'border-purple-400 bg-purple-600'
                    : 'border-[#334155] bg-[#1E293B]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    fixedMart ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {fixedMart && (
              <div className="space-y-2.5 pt-2 border-t border-[#1F2937]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-300">
                    Stake Sequence ({fixedMartStakes.length}/{MAX_FIXED_MART_ITEMS})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => {
                        setEditingFixedIdx(null);
                        update({
                          fixedMartStakes: normalizeFixedMartStakes(
                            DEFAULT_FIXED_MART_STAKES,
                            minStake
                          ),
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded border border-[#1F2937] bg-[#111827] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-700 hover:text-white disabled:opacity-40"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset</span>
                    </button>
                    <button
                      type="button"
                      disabled={isRunning || fixedMartStakes.length >= MAX_FIXED_MART_ITEMS}
                      onClick={() => {
                        const last = fixedMartStakes[fixedMartStakes.length - 1] ?? minStake;
                        const nextVal = Math.max(
                          minStake,
                          Math.min(MAX_FIXED_MART_STAKE, roundStake(last * 2))
                        );
                        setEditingFixedIdx(null);
                        update({ fixedMartStakes: [...fixedMartStakes, nextVal] });
                      }}
                      className="inline-flex items-center gap-1 rounded border border-purple-500/40 bg-purple-600/20 px-2 py-1 text-[11px] font-medium text-purple-200 hover:bg-purple-600/30 disabled:opacity-40"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add Item</span>
                    </button>
                  </div>
                </div>

                <div className="max-h-72 overflow-y-auto space-y-1.5 pr-0.5">
                  {fixedMartStakes.map((val, idx) => {
                    const isEditing = editingFixedIdx === idx;
                    const displayVal = isEditing ? editingFixedVal : String(val);
                    const isCurrentStep =
                      isRunning && session.fixedMart && session.martingaleStep === idx;
                    return (
                      <div
                        key={`fixed-item-${idx}`}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors ${
                          isCurrentStep
                            ? 'border-purple-400 bg-purple-600/15'
                            : 'border-[#1F2937] bg-[#111827]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-[92px] shrink-0">
                          <span className="font-mono text-[11px] font-semibold text-slate-200">
                            Item {idx + 1}:
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              idx === 0
                                ? 'bg-blue-500/15 text-blue-300'
                                : 'bg-purple-500/15 text-purple-300'
                            }`}
                          >
                            {idx === 0 ? 'Base' : `M${idx}`}
                          </span>
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          min={minStake}
                          max={MAX_FIXED_MART_STAKE}
                          aria-label={`Fixed Martingale Item ${idx + 1}`}
                          disabled={isRunning}
                          value={displayVal}
                          onFocus={() => {
                            setEditingFixedIdx(idx);
                            setEditingFixedVal(String(val));
                          }}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setEditingFixedIdx(idx);
                            setEditingFixedVal(raw);
                            const parsed = Number(raw);
                            if (
                              raw.trim() !== '' &&
                              Number.isFinite(parsed) &&
                              parsed >= minStake &&
                              parsed <= MAX_FIXED_MART_STAKE
                            ) {
                              const nextList = [...fixedMartStakes];
                              nextList[idx] = roundStake(parsed);
                              update({ fixedMartStakes: nextList });
                            }
                          }}
                          onBlur={() => {
                            const parsed = Number(editingFixedVal);
                            const safeVal = Number.isFinite(parsed)
                              ? Math.max(
                                  minStake,
                                  Math.min(MAX_FIXED_MART_STAKE, roundStake(parsed))
                                )
                              : val;
                            const nextList = [...fixedMartStakes];
                            nextList[idx] = safeVal;
                            setEditingFixedIdx(null);
                            update({ fixedMartStakes: nextList });
                          }}
                          className="flex-1 min-w-0 rounded-md border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1 font-mono text-xs text-white tabular-nums focus:border-purple-400 focus:outline-none disabled:opacity-60"
                        />
                        <button
                          type="button"
                          disabled={isRunning || fixedMartStakes.length <= 2}
                          aria-label={`Remove Fixed Martingale Item ${idx + 1}`}
                          onClick={() => {
                            if (fixedMartStakes.length <= 2) return;
                            setEditingFixedIdx(null);
                            update({
                              fixedMartStakes: fixedMartStakes.filter((_, i) => i !== idx),
                            });
                          }}
                          className="p-1 text-slate-400 hover:text-red-400 disabled:opacity-30 shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {needsDuration && !everyTick && minTicks < maxTicks && (
                  <div className="space-y-2 pt-2 border-t border-[#1F2937]">
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isRunning}
                        checked={settings.martTickStep > 0}
                        onChange={(e) =>
                          update({
                            martTickStep: e.target.checked ? 2 : 0,
                            martTicks:
                              settings.ticks === minTicks ? minTicks + 1 : minTicks,
                          })
                        }
                        className="h-3.5 w-3.5 accent-purple-500"
                      />
                      <span>Switch ticks on step</span>
                    </label>
                    {settings.martTickStep > 0 && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="fixed-mart-step" className="block text-[11px] text-slate-400 mb-1">
                            From Step (1-50)
                          </label>
                          <input
                            id="fixed-mart-step"
                            type="number"
                            min="1"
                            max="50"
                            disabled={isRunning}
                            value={settings.martTickStep}
                            onChange={(e) =>
                              update({ martTickStep: Math.max(1, Number(e.target.value)) })
                            }
                            className="w-full rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-purple-400 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label htmlFor="fixed-mart-ticks" className="block text-[11px] text-slate-400 mb-1">
                            New Ticks ({minTicks}-{maxTicks})
                          </label>
                          <input
                            id="fixed-mart-ticks"
                            type="number"
                            min={minTicks}
                            max={maxTicks}
                            disabled={isRunning}
                            value={settings.martTicks}
                            onChange={(e) =>
                              update({ martTicks: Number(e.target.value) })
                            }
                            className="w-full rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-purple-400 focus:outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Recovery Contract Type Section (Switch ON/OFF) */}
        {!isDualSync && (
        <div
          className={`rounded-lg border p-3.5 space-y-3 transition-colors ${
            recoveryEnabled
              ? 'border-amber-500/50 bg-amber-500/5'
              : 'border-[#1F2937] bg-[#0B0F17]'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
                <span className="text-xs font-semibold text-white">
                  Recovery Contract Type
                </span>
                <span className="font-mono text-[10px] font-semibold text-amber-300">
                  {recoveryEnabled ? 'ON' : 'OFF'}
                </span>
                {session.inRecovery && session.recoveryType && (
                  <span className="font-mono text-[10px] font-semibold text-emerald-400">
                    Active: {session.recoveryType}
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Switches to a recovery contract on real loss until a real win confirms.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={recoveryEnabled}
              aria-label="Toggle Recovery Contract Type"
              disabled={isRunning}
              onClick={() => update({ recoveryEnabled: !recoveryEnabled })}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                recoveryEnabled
                  ? 'border-amber-400 bg-amber-500'
                  : 'border-[#334155] bg-[#1E293B]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  recoveryEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {recoveryEnabled && (
            <div className="space-y-3 pt-2 border-t border-[#1F2937]">
              <div>
                <span className="block text-[11px] font-medium text-slate-300 mb-1.5">
                  Select Recovery Contract
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-1.5">
                  {(everyTick ? EVERY_TICK_SUPPORTED_TYPES : ALL_TRADE_TYPES).map((t) => {
                    const active = recoveryType === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={isRunning}
                        onClick={() => update({ recoveryType: t })}
                        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap truncate touch-manipulation disabled:opacity-35 ${
                          t === 'Dual Only Ups/Downs' || (everyTick && t === 'Dual O5/U4')
                            ? 'col-span-full'
                            : t === 'Accumulator'
                            ? 'col-span-2 sm:col-span-1 lg:col-span-2 xl:col-span-1'
                            : ''
                        } ${
                          active
                            ? 'border-amber-500 bg-amber-500/15 text-white'
                            : 'border-[#1F2937] bg-[#111827] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                        }`}
                      >
                        <ContractIcon type={t} className="w-4 h-4 shrink-0" />
                        <span className="truncate">{t}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {recoveryIsDigit && (() => {
                const dt = recoveryType as 'Differs' | 'Match' | 'Over' | 'Under';
                const currentRecDigit = recoveryDigits[dt];
                return (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-medium text-slate-300">
                        Recovery {dt} Digit{' '}
                        <span className="font-mono text-amber-300">
                          {currentRecDigit === null || currentRecDigit === undefined
                            ? '(Random)'
                            : `(${currentRecDigit})`}
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() =>
                          update({
                            recoveryDigits: {
                              ...recoveryDigits,
                              [dt]:
                                currentRecDigit === null
                                  ? VALID_DIGITS[dt][0]
                                  : null,
                            },
                          })
                        }
                        className={`text-[11px] font-medium ${
                          currentRecDigit === null
                            ? 'text-amber-300'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {currentRecDigit === null ? 'Random (active)' : 'Use random'}
                      </button>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {VALID_DIGITS[dt].map((d) => {
                        const active = currentRecDigit === d;
                        return (
                          <button
                            key={d}
                            type="button"
                            disabled={isRunning}
                            onClick={() =>
                              update({
                                recoveryDigits: { ...recoveryDigits, [dt]: d },
                              })
                            }
                            className={`rounded-md border py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                              active
                                ? 'border-amber-500 bg-amber-500 text-black'
                                : 'border-[#1F2937] bg-[#111827] text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            {d}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {recoveryType === 'Dual H/L' && (
                <div className="rounded-lg border border-[#1F2937] bg-[#111827] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      Recovery Dual H/L Auto &amp; 50/50%
                    </span>
                    <span className="font-mono text-[10px] font-semibold text-amber-300">
                      {recDualHlBarrier5050
                        ? '50/50% ON'
                        : recDualHlAutoPercent
                        ? `AUTO ${recDualHlTargetPercent}%`
                        : 'MANUAL'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-[#1F2937]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-slate-200">Auto Percentage</span>
                        <span className="font-mono text-[10px] font-semibold text-amber-300">
                          {recDualHlAutoPercent ? 'ON' : 'OFF'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Adapts recovery Higher/Lower barriers to market volatility &amp; target %.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={recDualHlAutoPercent}
                      aria-label="Toggle Recovery Dual H/L Auto Percentage"
                      disabled={isRunning}
                      onClick={() =>
                        update({ recoveryDualHlAutoPercent: !recDualHlAutoPercent })
                      }
                      className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                        recDualHlAutoPercent
                          ? 'border-amber-400 bg-amber-500'
                          : 'border-[#334155] bg-[#1E293B]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          recDualHlAutoPercent ? 'translate-x-5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {recDualHlAutoPercent && !recDualHlBarrier5050 && (
                    <div className="space-y-1.5 pl-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400">Target % (10–90%)</span>
                        <input
                          type="number"
                          min={10}
                          max={90}
                          step={5}
                          disabled={isRunning}
                          value={recDualHlTargetPercent}
                          onChange={(e) =>
                            update({
                              recoveryDualHlTargetPercent: Math.max(
                                10,
                                Math.min(90, Number(e.target.value) || 50)
                              ),
                            })
                          }
                          className="w-16 rounded border border-[#1F2937] bg-[#0B0F17] px-2 py-1 text-right font-mono text-xs text-white focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        {[30, 40, 50, 60, 70].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            disabled={isRunning}
                            onClick={() => update({ recoveryDualHlTargetPercent: pct })}
                            className={`rounded border py-1 font-mono text-[11px] font-medium transition-colors ${
                              recDualHlTargetPercent === pct
                                ? 'border-amber-500 bg-amber-500/20 text-white'
                                : 'border-[#1F2937] bg-[#0B0F17] text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-[#1F2937]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-slate-200">Barrier 50/50%</span>
                        <span className="font-mono text-[10px] font-semibold text-emerald-400">
                          {recDualHlBarrier5050 ? 'ON' : 'OFF'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Detects active market and locks its 50% Lower / Higher barrier.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={recDualHlBarrier5050}
                      aria-label="Toggle Recovery Dual H/L Barrier 50/50%"
                      disabled={isRunning}
                      onClick={() =>
                        update({
                          recoveryDualHlBarrier5050: !recDualHlBarrier5050,
                          ...(!recDualHlBarrier5050 ? { recoveryDualHlAutoPercent: true } : {}),
                        })
                      }
                      className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                        recDualHlBarrier5050
                          ? 'border-emerald-400 bg-emerald-600'
                          : 'border-[#334155] bg-[#1E293B]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          recDualHlBarrier5050 ? 'translate-x-5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {(recDualHlBarrier5050 || recDualHlAutoPercent) && (
                    <div className="flex items-center justify-between rounded border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1.5 text-[11px]">
                      <span className="text-slate-400">
                        Detected: <strong className="text-white">{activeMarketLabel}</strong>
                      </span>
                      <span className="font-mono font-semibold text-emerald-300 tabular-nums">
                        L {recoveryDualResolved.Lower} / H {recoveryDualResolved.Higher}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {recoveryNeedsBarriers.map((bt) => {
                const recAutoLocked =
                  recoveryType === 'Dual H/L' && (recDualHlBarrier5050 || recDualHlAutoPercent);
                const displayedRecVal = recAutoLocked
                  ? recoveryDualResolved[bt]
                  : recoveryBarriers[bt] ?? (bt === 'Higher' ? '+0.5' : '-0.5');
                return (
                  <div key={`rec-${bt}`}>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-medium text-slate-300">
                        Recovery {bt} Barrier Offset (signed, e.g. +0.5 or -0.5)
                      </label>
                      {recAutoLocked && (
                        <span className="font-mono text-[10px] text-emerald-400">
                          {recDualHlBarrier5050 ? '50/50% Auto' : `Auto ${recDualHlTargetPercent}%`}
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        disabled={isRunning || recAutoLocked}
                        value={displayedRecVal}
                        onChange={(e) =>
                          update({
                            recoveryBarriers: {
                              ...recoveryBarriers,
                              [bt]: e.target.value,
                            },
                          })
                        }
                        className="w-28 rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 font-mono text-xs text-white focus:border-amber-500 focus:outline-none disabled:opacity-65"
                      />
                      <div className="flex flex-wrap gap-1">
                        {(bt === 'Higher'
                          ? ['+0.1', '+0.5', '+1']
                          : ['-0.1', '-0.5', '-1']
                        ).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            disabled={isRunning || recAutoLocked}
                            onClick={() =>
                              update({
                                recoveryBarriers: {
                                  ...recoveryBarriers,
                                  [bt]: preset,
                                },
                              })
                            }
                            className="rounded border border-[#1F2937] bg-[#111827] px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-slate-700 disabled:opacity-40"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}

              {recoveryIsAccumulator && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="block text-xs font-medium text-slate-300 mb-1.5">
                        Recovery Growth Rate
                      </span>
                      <div className="flex gap-1">
                        {[1, 2, 3, 4, 5].map((pct) => {
                          const val = pct / 100;
                          const active = Math.round(recoveryGrowth * 100) === pct;
                          return (
                            <button
                              key={pct}
                              type="button"
                              disabled={isRunning}
                              onClick={() => update({ recoveryGrowth: val })}
                              className={`flex-1 rounded border py-1.5 font-mono text-xs font-medium transition-colors ${
                                active
                                  ? 'border-amber-500 bg-amber-500/20 text-white'
                                  : 'border-[#1F2937] bg-[#111827] text-slate-400 hover:border-slate-700'
                              }`}
                            >
                              {pct}%
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="rec-accu-tp"
                        className="block text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Recovery Limit Order TP
                      </label>
                      <input
                        id="rec-accu-tp"
                        type="number"
                        step="0.01"
                        min="0.01"
                        disabled={isRunning}
                        value={recoveryAtp}
                        onChange={(e) => update({ recoveryAtp: Number(e.target.value) })}
                        className="w-full rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    Closes automatically when Limit Order Take Profit is reached (no tick duration).
                    {settings.stake < 1
                      ? ' Base stake is under $1.00 — Accumulator recovery auto-floors stake to $1.00 min.'
                      : ' Uses current stake ($1.00 min).'}
                  </p>
                </div>
              )}

              {recoveryIsDual && (
                <div className="rounded-md border border-[#1F2937] bg-[#111827] px-3 py-2.5 text-[11px] text-slate-300 space-y-2.5">
                  <div className="flex items-center justify-between font-medium">
                    <span>
                      {recoveryType === 'Dual O5/U4'
                        ? `Dual Legs: Over ${recDualOu.over} & Under ${recDualOu.under}`
                        : recoveryType === 'Dual Only Ups/Downs'
                        ? 'Dual Legs: Only Ups (RUNHIGH) & Only Downs (RUNLOW)'
                        : `Dual Legs: Higher (${recoveryDualResolved.Higher}) & Lower (${recoveryDualResolved.Lower})`}
                    </span>
                    <span className="font-mono text-amber-300">2x Stake</span>
                  </div>
                  {recoveryType === 'Dual O5/U4' && (
                    <div className="space-y-2 pt-2 border-t border-[#1F2937]">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[11px] font-medium text-slate-300">
                            Recovery Over Prediction{' '}
                            <span className="font-mono text-amber-300">({recDualOu.over})</span>
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            Wins on {recDualOu.over + 1}–9
                          </span>
                        </div>
                        <div
                          role="group"
                          aria-label="Recovery Dual Over Prediction Digit"
                          className="grid grid-cols-5 gap-1"
                        >
                          {VALID_DUAL_OVER_DIGITS.map((d) => {
                            const active = recDualOu.over === d;
                            return (
                              <button
                                key={`rec-dual-over-${d}`}
                                type="button"
                                disabled={isRunning}
                                aria-pressed={active}
                                aria-label={`Recovery Dual Over digit ${d}`}
                                onClick={() =>
                                  update({
                                    recoveryDualOuPredictions: { ...recDualOu, over: d },
                                  })
                                }
                                className={`rounded border py-1 font-mono text-xs font-semibold tabular-nums transition-colors ${
                                  active
                                    ? 'border-amber-500 bg-amber-500 text-black'
                                    : 'border-[#1F2937] bg-[#0B0F17] text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                {d}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[11px] font-medium text-slate-300">
                            Recovery Under Prediction{' '}
                            <span className="font-mono text-amber-300">({recDualOu.under})</span>
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            Wins on 0–{recDualOu.under - 1}
                          </span>
                        </div>
                        <div
                          role="group"
                          aria-label="Recovery Dual Under Prediction Digit"
                          className="grid grid-cols-5 gap-1"
                        >
                          {VALID_DUAL_UNDER_DIGITS.map((d) => {
                            const active = recDualOu.under === d;
                            return (
                              <button
                                key={`rec-dual-under-${d}`}
                                type="button"
                                disabled={isRunning}
                                aria-pressed={active}
                                aria-label={`Recovery Dual Under digit ${d}`}
                                onClick={() =>
                                  update({
                                    recoveryDualOuPredictions: { ...recDualOu, under: d },
                                  })
                                }
                                className={`rounded border py-1 font-mono text-xs font-semibold tabular-nums transition-colors ${
                                  active
                                    ? 'border-amber-500 bg-amber-500 text-black'
                                    : 'border-[#1F2937] bg-[#0B0F17] text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                {d}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                  <p className="text-slate-400">
                    Opens both legs simultaneously on recovery; current stake applies per leg.
                  </p>
                </div>
              )}

              {(recoveryType === 'Even' ||
                recoveryType === 'Odd' ||
                recoveryType === 'Rise' ||
                recoveryType === 'Fall' ||
                (recoveryIsRun && !recoveryIsDual)) && (
                <div className="rounded-md border border-[#1F2937] bg-[#111827] px-3 py-2 text-[11px] text-slate-400">
                  {recoveryType === 'Even' &&
                    'Digit parity recovery: wins when exit last digit is even (0, 2, 4, 6, 8).'}
                  {recoveryType === 'Odd' &&
                    'Digit parity recovery: wins when exit last digit is odd (1, 3, 5, 7, 9).'}
                  {recoveryType === 'Rise' &&
                    'Direction recovery: wins when exit spot finishes strictly higher than entry spot.'}
                  {recoveryType === 'Fall' &&
                    'Direction recovery: wins when exit spot finishes strictly lower than entry spot.'}
                  {recoveryType === 'Only Ups' &&
                    'Only Ups (RUNHIGH) recovery: wins if all 2–5 consecutive ticks rise strictly; equal or falling tick loses.'}
                  {recoveryType === 'Only Downs' &&
                    'Only Downs (RUNLOW) recovery: wins if all 2–5 consecutive ticks fall strictly; equal or rising tick loses.'}
                </div>
              )}

              {!recoveryIsAccumulator && (
                <div>
                  <label
                    htmlFor="rec-ticks-input"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    {everyTick
                      ? 'Recovery Duration (1 tick locked)'
                      : `Recovery Duration (${recoveryMinTicks}-${recoveryMaxTicks} ticks)`}
                  </label>
                  <input
                    id="rec-ticks-input"
                    type="number"
                    min={recoveryMinTicks}
                    max={recoveryMaxTicks}
                    disabled={isRunning || everyTick}
                    value={
                      everyTick
                        ? 1
                        : Math.max(
                            recoveryMinTicks,
                            Math.min(recoveryMaxTicks, settings.recoveryTicks ?? recoveryMinTicks)
                          )
                    }
                    onChange={(e) =>
                      update({
                        recoveryTicks: Math.max(
                          recoveryMinTicks,
                          Math.min(
                            recoveryMaxTicks,
                            Number(e.target.value) || recoveryMinTicks
                          )
                        ),
                      })
                    }
                    className="w-full rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-amber-500 focus:outline-none disabled:opacity-60"
                  />
                </div>
              )}
            </div>
          )}
        </div>
        )}

        {/* Gated Virtual Strategies (Unlocked only when Virtual API Token is configured in Deriv API Connection) */}
        {hasVirtualToken && (
          <div className="space-y-3 border-t border-[#1F2937] pt-4">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-xs font-medium text-slate-200">Virtual Loss Filter</span>
              <input
                type="checkbox"
                disabled={isRunning}
                checked={settings.virtual}
                onChange={(e) => update({ virtual: e.target.checked })}
                className="h-4 w-4 rounded border-[#1F2937] bg-[#0B0F17] accent-blue-600"
              />
            </label>

            {settings.virtual && (
              <div className="space-y-2.5 pl-1">
                <div>
                  <label htmlFor="vneed-input" className="block text-[11px] text-slate-400 mb-1">
                    Consecutive virtual losses before real trade (1-50)
                  </label>
                  <input
                    id="vneed-input"
                    type="number"
                    min="1"
                    max="50"
                    disabled={isRunning}
                    value={settings.vneed}
                    onChange={(e) => update({ vneed: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={isRunning}
                    checked={settings.cont}
                    onChange={(e) => update({ cont: e.target.checked })}
                    className="h-3.5 w-3.5 accent-blue-600"
                  />
                  <span>Continuous real trades on loss until win</span>
                </label>
              </div>
            )}
          </div>
        )}
    </div>
  );

  const tpSlSection = (
    <>
      {/* Take Profit & Stop Loss */}
      <div className="grid grid-cols-2 gap-3 border-t border-[#1F2937] pt-4">
          <div>
            <label htmlFor="tp-input" className="block text-xs font-medium text-slate-400 mb-1.5">
              Take Profit
            </label>
            <input
              id="tp-input"
              type="number"
              step="0.01"
              min="0.01"
              disabled={isRunning}
              value={settings.tp}
              onChange={(e) => update({ tp: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-emerald-400 tabular-nums focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="sl-input" className="block text-xs font-medium text-slate-400 mb-1.5">
              Stop Loss
            </label>
            <input
              id="sl-input"
              type="number"
              step="0.01"
              min="0.01"
              disabled={isRunning}
              value={settings.sl}
              onChange={(e) => update({ sl: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-red-400 tabular-nums focus:border-blue-500 focus:outline-none"
            />
          </div>
      </div>

      {actionError && (
        <div className="rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-xs text-red-300">
          {actionError}
        </div>
      )}
    </>
  );

  if (middleTopSlot) {
    return (
      <div className="flex flex-col lg:flex-row items-start gap-5">
        <aside className="w-full lg:w-[340px] xl:w-[360px] shrink-0 rounded-xl border border-[#1F2937] bg-[#111827] flex flex-col">
          {headerSection}
          <div className="p-5 space-y-5 flex-1">
            {marketExecutionSection}
            <div className="border-t border-[#1F2937] pt-4 space-y-4">
              {stakeDurationSection}
              {tpSlSection}
            </div>
          </div>
        </aside>

        <div className="flex-1 min-w-0 w-full space-y-5">
          {middleTopSlot}

          <div className="grid grid-cols-1 2xl:grid-cols-2 gap-5 items-start">
            <section className="rounded-xl border border-[#1F2937] bg-[#111827] flex flex-col">
              <div className="flex items-center justify-between border-b border-[#1F2937] px-5 py-3.5">
                <h3 className="text-sm font-semibold text-white">Contract &amp; Signal Setup</h3>
                <span className="font-mono text-[11px] text-slate-400 capitalize">
                  {settings.mode.replace('_', ' ')}
                </span>
              </div>
              <div className="p-5">{contractModeSection}</div>
            </section>

            <section className="rounded-xl border border-[#1F2937] bg-[#111827] flex flex-col">
              <div className="flex items-center justify-between border-b border-[#1F2937] px-5 py-3.5">
                <h3 className="text-sm font-semibold text-white">Martingale &amp; Risk Management</h3>
                <span className="font-mono text-[11px] text-slate-400">
                  {fixedMart
                    ? 'Fixed Sequence'
                    : settings.mart || isDualSync
                    ? `${settings.mult}x Martingale`
                    : 'Flat Stake'}
                </span>
              </div>
              <div className="p-5">{martingaleRiskSection}</div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  return (
    <aside className="rounded-xl border border-[#1F2937] bg-[#111827] flex flex-col">
      {headerSection}
      <div className="p-5 space-y-5 flex-1">
        {marketExecutionSection}
        <hr className="border-[#1F2937]" />
        {contractModeSection}
        <hr className="border-[#1F2937]" />
        {stakeDurationSection}
        <div className="border-t border-[#1F2937] pt-4">{martingaleRiskSection}</div>
        {tpSlSection}
      </div>
    </aside>
  );
};
