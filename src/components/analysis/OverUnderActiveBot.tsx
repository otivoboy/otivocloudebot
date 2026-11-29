import React, { useEffect, useRef, useState } from 'react';
import { Play, Square, Zap, ShieldCheck, Activity, RotateCcw, Target } from 'lucide-react';
import { TickData } from './types';
import { cn } from '../../lib/utils';
import type { CloudBotsSnapshot, GridMasterCloudState } from '../../types/cloudBots';

interface MarketStream {
  symbol: string;
  name: string;
  ticks: TickData[];
}

interface OverUnderActiveBotProps {
  markets: MarketStream[];
  isMultiMarketMode?: boolean;
  connected?: boolean;
  hasVirtualToken?: boolean;
  cloudState?: GridMasterCloudState;
  onCloudBotsUpdate?: (snap: CloudBotsSnapshot) => void;
}

export const OverUnderActiveBot: React.FC<OverUnderActiveBotProps> = ({
  markets,
  isMultiMarketMode = false,
  connected = false,
  hasVirtualToken = false,
  cloudState,
  onCloudBotsUpdate,
}) => {
  const [stake, setStake] = useState<number>(1.0);
  const [martingale, setMartingale] = useState<number>(2.1);
  const [duration, setDuration] = useState<number>(1);
  const [tp, setTp] = useState<number>(5.0);
  const [sl, setSl] = useState<number>(15.0);
  const [strategyMode, setStrategyMode] = useState<'over1_under8' | 'over4_under5' | 'pattern_consecutive'>(() => {
    const saved = localStorage.getItem('grid_master_strategy_mode');
    if (saved === 'over4_under5' || saved === 'pattern_consecutive') return saved;
    return 'over1_under8';
  });
  const [patternDirection, setPatternDirection] = useState<'over' | 'under'>(() =>
    localStorage.getItem('grid_master_pattern_direction') === 'under' ? 'under' : 'over'
  );
  const [patternBarrier, setPatternBarrier] = useState<number>(() => {
    const raw = parseInt(localStorage.getItem('grid_master_pattern_barrier') || '1', 10);
    return isNaN(raw) ? 1 : Math.max(0, Math.min(9, raw));
  });
  const [consecutiveCount, setConsecutiveCount] = useState<number>(() => {
    const raw = parseInt(localStorage.getItem('grid_master_consecutive_count') || '5', 10);
    return isNaN(raw) ? 5 : Math.max(1, Math.min(20, raw));
  });
  const [useVirtual, setUseVirtual] = useState<boolean>(false);
  const [virtualLossTarget, setVirtualLossTarget] = useState<number>(1);
  const [continuousRealOnLoss, setContinuousRealOnLoss] = useState<boolean>(
    () => localStorage.getItem('grid_master_continuous_real_on_loss') === 'true'
  );
  const [autoRestartAfterTp, setAutoRestartAfterTp] = useState<boolean>(
    () => localStorage.getItem('grid_master_auto_restart_after_tp') === 'true'
  );
  const [autoRestartMaxTp, setAutoRestartMaxTp] = useState<number>(() => {
    const val = parseFloat(localStorage.getItem('grid_master_auto_restart_max_tp') || '50');
    return isNaN(val) || val < 1 ? 50 : val;
  });
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const running = Boolean(cloudState?.running);
  const wins = cloudState?.wins ?? 0;
  const losses = cloudState?.losses ?? 0;
  const virtualWins = cloudState?.virtualWins ?? 0;
  const virtualLosses = cloudState?.virtualLosses ?? 0;
  const profit = cloudState?.profit ?? 0;
  const cumulativeProfit = cloudState?.cumulativeProfit ?? 0;
  const activeSessionProfit = autoRestartAfterTp
    ? cumulativeProfit
    : cumulativeProfit !== 0
    ? cumulativeProfit
    : profit;
  const currentStake = cloudState?.currentStake ?? stake;
  const statusLog =
    cloudState?.statusLog ??
    'Standby — monitors all open grid markets for Over/Under pressure signals.';
  const errorMsg = localError || cloudState?.errorMsg || null;

  useEffect(() => {
    if (!hasVirtualToken && useVirtual) {
      setUseVirtual(false);
    }
  }, [hasVirtualToken, useVirtual]);

  useEffect(() => {
    localStorage.setItem('grid_master_strategy_mode', strategyMode);
  }, [strategyMode]);

  useEffect(() => {
    localStorage.setItem('grid_master_pattern_direction', patternDirection);
  }, [patternDirection]);

  useEffect(() => {
    localStorage.setItem('grid_master_pattern_barrier', String(patternBarrier));
  }, [patternBarrier]);

  useEffect(() => {
    localStorage.setItem('grid_master_consecutive_count', String(consecutiveCount));
  }, [consecutiveCount]);

  useEffect(() => {
    localStorage.setItem('grid_master_continuous_real_on_loss', String(continuousRealOnLoss));
  }, [continuousRealOnLoss]);

  useEffect(() => {
    localStorage.setItem('grid_master_auto_restart_after_tp', String(autoRestartAfterTp));
  }, [autoRestartAfterTp]);

  useEffect(() => {
    localStorage.setItem('grid_master_auto_restart_max_tp', String(autoRestartMaxTp));
  }, [autoRestartMaxTp]);

  const prevCloudAutoRestartRef = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (!cloudState) return;
    const prev = prevCloudAutoRestartRef.current;
    const next = cloudState.autoRestartAfterTp;
    prevCloudAutoRestartRef.current = next;
    if (prev === true && next === false && !cloudState.running) {
      setAutoRestartAfterTp(false);
    }
  }, [cloudState]);

  const effectiveBarrier =
    patternDirection === 'under'
      ? Math.max(1, Math.min(9, patternBarrier))
      : Math.max(0, Math.min(8, patternBarrier));

  const syncGridConfigNow = (patch: {
    strategyMode?: 'over1_under8' | 'over4_under5' | 'pattern_consecutive';
    patternDirection?: 'over' | 'under';
    patternBarrier?: number;
    consecutiveCount?: number;
    continuousRealOnLoss?: boolean;
    autoRestartAfterTp?: boolean;
    autoRestartMaxTp?: number;
  }) => {
    fetch('/api/cloud-bots/grid-master/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.cloudBots && onCloudBotsUpdate) {
          onCloudBotsUpdate(data.cloudBots);
        }
      })
      .catch(() => {});
  };

  const resetGridStats = async () => {
    if (running || busy) return;
    setLocalError(null);
    try {
      const res = await fetch('/api/cloud-bots/grid-master/reset', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setLocalError(data?.error || 'Failed to reset Grid Master session.');
      } else if (data?.cloudBots && onCloudBotsUpdate) {
        onCloudBotsUpdate(data.cloudBots);
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Failed to reset Grid Master session.');
    }
  };

  const stopBot = async () => {
    setLocalError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/cloud-bots/grid-master/stop', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setLocalError(data?.error || 'Failed to stop Master Bot.');
      } else if (data?.cloudBots && onCloudBotsUpdate) {
        onCloudBotsUpdate(data.cloudBots);
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Failed to stop Master Bot.');
    } finally {
      setBusy(false);
    }
  };

  const startBot = async () => {
    setLocalError(null);
    if (!connected) {
      setLocalError('Connect your Deriv API token via Deriv API Connection first.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/cloud-bots/grid-master/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          markets: markets.map((m) => m.symbol),
          strategyMode,
          patternDirection,
          patternBarrier: effectiveBarrier,
          consecutiveCount: Math.max(1, Math.min(20, Number(consecutiveCount) || 5)),
          stake: Math.max(0.35, Number(stake) || 1),
          martingale: Math.max(1, Number(martingale) || 1),
          duration: Math.max(1, Math.min(10, Number(duration) || 1)),
          tp: Math.max(0.5, Number(tp) || 5),
          sl: Math.max(1, Number(sl) || 15),
          useVirtual: Boolean(hasVirtualToken && useVirtual),
          virtualLossTarget: Math.max(0, Math.min(10, Number(virtualLossTarget) || 0)),
          continuousRealOnLoss,
          autoRestartAfterTp,
          autoRestartMaxTp: Math.max(1, Number(autoRestartMaxTp) || 50),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLocalError(data?.error || 'Failed to start Master Bot.');
      } else if (data?.cloudBots && onCloudBotsUpdate) {
        onCloudBotsUpdate(data.cloudBots);
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Failed to start Master Bot.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-indigo-500/30 bg-[#111217] p-4 shadow-xl space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
            <Zap size={16} />
          </div>
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-2">
              <span>Master Over/Under Grid Bot</span>
              {isMultiMarketMode && (
                <span className="text-[9px] px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  {markets.length} Markets
                </span>
              )}
            </h3>
            <p className="text-[10px] text-slate-400 font-mono">{statusLog}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="px-3 py-1.5 rounded-xl bg-[#0a0b0d] border border-[#2d2f36] text-[11px] font-mono font-bold">
            <span className="text-emerald-400">W:{wins}</span>
            <span className="text-slate-600 mx-1">/</span>
            <span className="text-rose-400">L:{losses}</span>
            {hasVirtualToken && useVirtual && (
              <>
                <span className="text-slate-600 mx-1.5">|</span>
                <span className="text-purple-300">V:{virtualWins}W/{virtualLosses}L</span>
              </>
            )}
            <span className="text-slate-600 mx-2">|</span>
            <span className={profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              {profit >= 0 ? '+' : ''}${profit.toFixed(2)}
            </span>
          </div>

          {!running ? (
            <button
              type="button"
              disabled={busy}
              onClick={startBot}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-black uppercase tracking-wider cursor-pointer"
            >
              <Play size={13} fill="currentColor" />
              {busy ? 'Starting...' : 'Start Master Bot'}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={stopBot}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-black uppercase tracking-wider cursor-pointer animate-pulse"
            >
              <Square size={13} fill="currentColor" />
              {busy ? 'Stopping...' : 'Stop Bot'}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-end pt-1">
        <div>
          <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
            Signal Preset
          </label>
          <select
            disabled={running}
            value={strategyMode}
            onChange={(e) => {
              const nextMode = e.target.value as 'over1_under8' | 'over4_under5' | 'pattern_consecutive';
              setStrategyMode(nextMode);
              syncGridConfigNow({ strategyMode: nextMode });
            }}
            className="w-full rounded-lg border border-[#2d2f36] bg-[#0a0b0d] px-2.5 py-1.5 text-xs font-bold text-white"
          >
            <option value="over1_under8">Over 1 / Under 8</option>
            <option value="over4_under5">Over 4 / Under 5</option>
            <option value="pattern_consecutive">Pattern / Consecutive (O/U)</option>
          </select>
        </div>

        <div>
          <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
            Stake (${currentStake.toFixed(2)})
          </label>
          <input
            type="number"
            min="0.35"
            step="0.1"
            disabled={running}
            value={stake}
            onChange={(e) => setStake(Math.max(0.35, parseFloat(e.target.value) || 0.35))}
            className="w-full rounded-lg border border-[#2d2f36] bg-[#0a0b0d] px-2.5 py-1.5 text-xs font-mono font-bold text-white"
          />
        </div>

        <div>
          <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
            Martingale (x)
          </label>
          <input
            type="number"
            min="1"
            step="0.1"
            disabled={running}
            value={martingale}
            onChange={(e) => setMartingale(Math.max(1, parseFloat(e.target.value) || 1))}
            className="w-full rounded-lg border border-[#2d2f36] bg-[#0a0b0d] px-2.5 py-1.5 text-xs font-mono font-bold text-white"
          />
        </div>

        <div>
          <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
            Ticks (1-10)
          </label>
          <input
            type="number"
            min="1"
            max="10"
            disabled={running}
            value={duration}
            onChange={(e) => setDuration(Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 1)))}
            className="w-full rounded-lg border border-[#2d2f36] bg-[#0a0b0d] px-2.5 py-1.5 text-xs font-mono font-bold text-white"
          />
        </div>

        <div>
          <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
            TP / SL ($)
          </label>
          <div className="flex gap-1">
            <input
              type="number"
              min="0.5"
              step="0.5"
              disabled={running}
              value={tp}
              onChange={(e) => setTp(Math.max(0.5, parseFloat(e.target.value) || 1))}
              className="w-1/2 rounded-lg border border-[#2d2f36] bg-[#0a0b0d] px-2 py-1.5 text-xs font-mono font-bold text-emerald-400"
              title="Take Profit"
            />
            <input
              type="number"
              min="1"
              step="1"
              disabled={running}
              value={sl}
              onChange={(e) => setSl(Math.max(1, parseFloat(e.target.value) || 5))}
              className="w-1/2 rounded-lg border border-[#2d2f36] bg-[#0a0b0d] px-2 py-1.5 text-xs font-mono font-bold text-rose-400"
              title="Stop Loss"
            />
          </div>
        </div>

        {hasVirtualToken ? (
          <div>
            <label className="block text-[9px] font-black uppercase tracking-wider text-purple-400 mb-1">
              Virtual ($0.35) / Target
            </label>
            <div className="flex gap-1">
              <button
                type="button"
                disabled={running}
                onClick={() => setUseVirtual(!useVirtual)}
                className={cn(
                  'flex-1 rounded-lg border px-2 py-1.5 text-xs font-black uppercase flex items-center justify-center gap-1 cursor-pointer',
                  useVirtual
                    ? 'border-purple-500/40 bg-purple-500/15 text-purple-300'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                )}
              >
                {useVirtual ? <Activity size={12} /> : <ShieldCheck size={12} />}
                {useVirtual ? 'Virt' : 'Real'}
              </button>
              {useVirtual && (
                <input
                  type="number"
                  min="0"
                  max="10"
                  disabled={running}
                  value={virtualLossTarget}
                  onChange={(e) => setVirtualLossTarget(Math.max(0, Math.min(10, parseInt(e.target.value, 10) || 0)))}
                  title="Virtual losses before switching to Real (0 = Virtual Only)"
                  className="w-11 rounded-lg border border-purple-500/40 bg-[#0a0b0d] px-1.5 py-1.5 text-xs font-mono font-bold text-purple-300 text-center"
                />
              )}
            </div>
          </div>
        ) : (
          <div className="text-[10px] font-mono text-slate-500 pb-2">
            Direct Deriv Execution
          </div>
        )}
      </div>

      {strategyMode === 'pattern_consecutive' && (
        <div className="rounded-xl border border-[#00a79e]/35 bg-[#0a0b0d] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-300">
                Pattern Switch:
              </span>
              <div className="inline-flex rounded-lg border border-[#2d2f36] bg-[#111217] p-0.5">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => {
                    const nextBarrier = patternBarrier === 8 || patternBarrier > 8 ? 1 : Math.max(0, Math.min(8, patternBarrier));
                    setPatternDirection('over');
                    setPatternBarrier(nextBarrier);
                    syncGridConfigNow({ patternDirection: 'over', patternBarrier: nextBarrier });
                  }}
                  className={cn(
                    'px-3 py-1 rounded-md text-[10px] font-black uppercase transition-all cursor-pointer',
                    patternDirection === 'over'
                      ? 'bg-[#00a79e] text-black shadow'
                      : 'text-slate-400 hover:text-white'
                  )}
                >
                  OVER
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => {
                    const nextBarrier = patternBarrier === 1 || patternBarrier < 1 ? 8 : Math.max(1, Math.min(9, patternBarrier));
                    setPatternDirection('under');
                    setPatternBarrier(nextBarrier);
                    syncGridConfigNow({ patternDirection: 'under', patternBarrier: nextBarrier });
                  }}
                  className={cn(
                    'px-3 py-1 rounded-md text-[10px] font-black uppercase transition-all cursor-pointer',
                    patternDirection === 'under'
                      ? 'bg-[#ff444f] text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  )}
                >
                  UNDER
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Barrier:
              </span>
              <div className="flex items-center gap-1">
                {(patternDirection === 'over'
                  ? [0, 1, 2, 3, 4, 5, 6, 7, 8]
                  : [1, 2, 3, 4, 5, 6, 7, 8, 9]
                ).map((d) => (
                  <button
                    key={d}
                    type="button"
                    disabled={running}
                    onClick={() => {
                      setPatternBarrier(d);
                      syncGridConfigNow({ patternBarrier: d });
                    }}
                    className={cn(
                      'w-6 h-6 rounded-md text-[10px] font-mono font-black border transition-all cursor-pointer',
                      effectiveBarrier === d
                        ? patternDirection === 'over'
                          ? 'bg-[#00a79e] border-[#00a79e] text-black'
                          : 'bg-[#ff444f] border-[#ff444f] text-white'
                        : 'bg-[#111217] border-[#2d2f36] text-slate-300 hover:text-white'
                    )}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="grid-master-consecutive-input"
                className="text-[10px] font-black uppercase tracking-wider text-slate-400"
              >
                Consecutive:
              </label>
              <input
                id="grid-master-consecutive-input"
                type="number"
                min={1}
                max={20}
                disabled={running}
                value={consecutiveCount > 0 ? consecutiveCount : ''}
                onChange={(e) => {
                  if (e.target.value === '') {
                    setConsecutiveCount(0);
                    return;
                  }
                  const val = Math.max(1, Math.min(20, parseInt(e.target.value, 10) || 1));
                  setConsecutiveCount(val);
                  syncGridConfigNow({ consecutiveCount: val });
                }}
                onBlur={() => {
                  if (!consecutiveCount || consecutiveCount < 1) {
                    setConsecutiveCount(5);
                    syncGridConfigNow({ consecutiveCount: 5 });
                  }
                }}
                className="w-16 rounded-lg border border-[#2d2f36] bg-[#111217] px-2 py-1 text-xs font-mono font-bold text-white text-center"
              />
            </div>
          </div>

          <p className="text-[11px] font-mono text-slate-300">
            {patternDirection === 'over' ? (
              <>
                Trading <strong className="text-[#00a79e]">DIGIT OVER {effectiveBarrier}</strong>: waits for{' '}
                <strong className="text-white">{consecutiveCount}</strong> consecutive opposing digits ≤ {effectiveBarrier} (
                {Array.from({ length: effectiveBarrier + 1 }, (_, i) => i).join(', ')}) before executing.
              </>
            ) : (
              <>
                Trading <strong className="text-[#ff444f]">DIGIT UNDER {effectiveBarrier}</strong>: waits for{' '}
                <strong className="text-white">{consecutiveCount}</strong> consecutive opposing digits ≥ {effectiveBarrier} (
                {Array.from({ length: 10 - effectiveBarrier }, (_, i) => effectiveBarrier + i).join(', ')}) before executing.
              </>
            )}
          </p>
        </div>
      )}

      {/* Continuous Real Trades & Auto Reset & Start After Take Profit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
        {/* Continuous real trades on loss until win */}
        <div className="rounded-xl border border-[#2d2f36] bg-[#0a0b0d] px-3.5 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <label
              htmlFor="grid-master-continuous-real"
              className="flex items-center gap-2 text-xs font-bold text-slate-200 cursor-pointer"
            >
              <input
                id="grid-master-continuous-real"
                type="checkbox"
                checked={continuousRealOnLoss}
                onChange={(e) => {
                  const next = e.target.checked;
                  setContinuousRealOnLoss(next);
                  syncGridConfigNow({ continuousRealOnLoss: next });
                }}
                className="h-3.5 w-3.5 accent-emerald-500 cursor-pointer shrink-0"
              />
              <span>Continuous real trades on loss until win</span>
            </label>
            <p className="text-[11px] text-slate-400 mt-1 pl-5 leading-relaxed">
              When a real trade loses, immediately keep placing real recovery trades with Martingale on the same market until a win occurs (or TP/SL is hit).
            </p>
          </div>
          <span
            className={cn(
              'text-[10px] font-bold px-2 py-0.5 rounded font-mono uppercase shrink-0',
              continuousRealOnLoss
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'bg-white/10 text-slate-400'
            )}
          >
            {continuousRealOnLoss ? 'ON' : 'OFF'}
          </span>
        </div>

        {/* Auto Reset & Start After Take Profit */}
        <div className="rounded-2xl border border-[#292c3d] bg-[#0a0b0d] p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <button
                type="button"
                disabled={running}
                onClick={resetGridStats}
                title="Reset cumulative profit counter"
                className="p-2 rounded-xl bg-[#141622] border border-[#292c3d] text-slate-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0 mt-0.5"
              >
                <RotateCcw size={15} />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-black text-white leading-snug">
                    Auto Reset &amp; Start After Take Profit
                  </span>
                  <span
                    className={cn(
                      'text-[10px] font-bold px-2 py-0.5 rounded font-mono uppercase',
                      autoRestartAfterTp
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : 'bg-white/10 text-slate-300'
                    )}
                  >
                    {autoRestartAfterTp ? 'ON' : 'OFF'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-1">
                  When Take Profit is hit, automatically click reset (↻) &amp; auto-restart until the Auto Start Overall Take Profit Limit is reached
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={autoRestartAfterTp}
              aria-label="Auto Reset & Start After Take Profit"
              onClick={() => {
                const next = !autoRestartAfterTp;
                setAutoRestartAfterTp(next);
                syncGridConfigNow({ autoRestartAfterTp: next });
              }}
              className={cn(
                'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none mt-0.5',
                autoRestartAfterTp ? 'bg-emerald-500' : 'bg-slate-600'
              )}
            >
              <span
                className={cn(
                  'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out',
                  autoRestartAfterTp ? 'translate-x-5' : 'translate-x-0'
                )}
              />
            </button>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-white/10">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <Target size={14} className="text-emerald-400 shrink-0" />
              <span>Auto Start Overall Take Profit Limit ($ USD):</span>
            </div>

            <div className="text-xs font-mono font-bold text-slate-200">
              Current Session:{' '}
              <span
                className={cn(
                  activeSessionProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'
                )}
              >
                {activeSessionProfit >= 0 ? '+' : '-'}$
                {Math.abs(activeSessionProfit).toFixed(2)}
              </span>{' '}
              / ${autoRestartMaxTp.toFixed(2)} USD
            </div>

            <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
              <div className="flex items-center gap-1.5 bg-[#12141f] border border-[#292c3d] rounded-xl px-2.5 py-1.5 shrink-0">
                <span className="text-xs font-mono font-bold text-slate-400">$</span>
                <input
                  type="number"
                  min={1}
                  step="1"
                  aria-label="Auto Start Overall Take Profit Limit ($ USD)"
                  value={autoRestartMaxTp}
                  onChange={(e) => {
                    const val = Math.max(1, parseFloat(e.target.value) || 50);
                    setAutoRestartMaxTp(val);
                    syncGridConfigNow({ autoRestartMaxTp: val });
                  }}
                  className="w-16 bg-transparent text-xs font-mono text-emerald-300 font-bold focus:outline-none tabular-nums"
                />
              </div>

              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                {[20, 50, 100, 200].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setAutoRestartMaxTp(preset);
                      syncGridConfigNow({ autoRestartMaxTp: preset });
                    }}
                    className={cn(
                      'flex-1 py-1.5 px-1.5 rounded-xl border text-[10px] font-mono font-bold cursor-pointer transition-colors whitespace-nowrap',
                      autoRestartMaxTp === preset
                        ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                        : 'bg-[#141622] border-[#292c3d] text-slate-300 hover:border-slate-500'
                    )}
                  >
                    +${preset}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-[11px] font-mono text-slate-400 leading-relaxed">
              When total session profit hits +${autoRestartMaxTp.toFixed(2)} USD, the Auto Start switch turns OFF automatically and the bot stops.
            </p>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-1.5 text-xs text-red-300">
          {errorMsg}
        </div>
      )}
    </div>
  );
};
