import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  RotateCcw,
  Square,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { AccountInfo } from '../types';
import {
  DEFAULT_TPT_CONFIG,
  getTpTContractRuleSummary,
  isTpTDigitBarrierContract,
  sanitizeTpTConfig,
  TPT_CONTRACT_OPTIONS,
  TPT_MARKET_DECIMALS,
  TPT_MARKETS,
  type TpTConfig,
  type TpTSnapshot,
  type TpTToast,
} from '../lib/tptEngineLogic';

interface TpTPageProps {
  tptState: TpTSnapshot | null;
  hostAccount: AccountInfo | null;
  onStateUpdate: (next: TpTSnapshot) => void;
  onOpenHostTokenModal: () => void;
}

const INITIAL_TPT_STATE: TpTSnapshot = {
  connected: false,
  connectionSource: 'none',
  appId: null,
  loginId: null,
  accountType: null,
  isVirtual: false,
  balance: null,
  currency: 'USD',
  isTrading: false,
  symbol: DEFAULT_TPT_CONFIG.symbol,
  currentPrice: null,
  lastDigit: null,
  totalProfitLoss: 0,
  totalStake: 0,
  totalPayout: 0,
  wins: 0,
  losses: 0,
  openContractsCount: 0,
  lastTradeResult: null,
  consecutiveLosses: 0,
  currentStake: DEFAULT_TPT_CONFIG.stake,
  activeContractType: DEFAULT_TPT_CONFIG.contractType,
  stoppedReason: null,
  config: DEFAULT_TPT_CONFIG,
  tradeHistory: [],
  logs: [],
  lastToast: null,
  error: null,
};

const CONTRACT_LABEL_MAP: Record<string, string> = Object.fromEntries(
  TPT_CONTRACT_OPTIONS.map((c) => [c.value, c.label])
);

const TPT_CONFIG_STORAGE_KEY = 'otivo_tpt_config';

function readSavedTpTConfig(): { config: TpTConfig; hasSaved: boolean } {
  try {
    const raw = localStorage.getItem(TPT_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { config: sanitizeTpTConfig(parsed), hasSaved: true };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { config: DEFAULT_TPT_CONFIG, hasSaved: false };
}

function writeSavedTpTConfig(cfg: TpTConfig): void {
  try {
    localStorage.setItem(TPT_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

export const TpTPage: React.FC<TpTPageProps> = ({
  tptState,
  hostAccount,
  onStateUpdate,
  onOpenHostTokenModal,
}) => {
  const savedConfigRef = useRef(readSavedTpTConfig());
  const [syncedWithServer, setSyncedWithServer] = useState(false);

  const state = tptState ?? {
    ...INITIAL_TPT_STATE,
    symbol: savedConfigRef.current.config.symbol,
    config: savedConfigRef.current.config,
    currentStake: savedConfigRef.current.config.stake,
    activeContractType: savedConfigRef.current.config.contractType,
  };
  const config =
    !syncedWithServer && savedConfigRef.current.hasSaved && !state.isTrading
      ? savedConfigRef.current.config
      : state.config ?? savedConfigRef.current.config;

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [visibleToast, setVisibleToast] = useState<TpTToast | null>(null);
  const lastSeenToastIdRef = useRef<number>(0);

  // Draft values for smooth typing on numeric inputs
  const [stakeDraft, setStakeDraft] = useState(String(config.stake));
  const [predictionDraft, setPredictionDraft] = useState(String(config.prediction));
  const [tpDraft, setTpDraft] = useState(String(config.takeProfit));
  const [slDraft, setSlDraft] = useState(String(config.stopLoss));
  const [martDraft, setMartDraft] = useState(String(config.martingaleValue));

  useEffect(() => {
    setStakeDraft(String(config.stake));
  }, [config.stake]);

  useEffect(() => {
    setPredictionDraft(String(config.prediction));
  }, [config.prediction]);

  useEffect(() => {
    setTpDraft(String(config.takeProfit));
  }, [config.takeProfit]);

  useEffect(() => {
    setSlDraft(String(config.stopLoss));
  }, [config.stopLoss]);

  useEffect(() => {
    setMartDraft(String(config.martingaleValue));
  }, [config.martingaleValue]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/tpt/state');
        if (!res.ok) return;
        const data = await res.json();
        const serverState: TpTSnapshot | undefined = data?.tptState;
        if (!serverState || cancelled) return;

        if (savedConfigRef.current.hasSaved && !serverState.isTrading) {
          const syncRes = await fetch('/api/tpt/config', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ config: savedConfigRef.current.config }),
          });
          if (!cancelled && syncRes.ok) {
            const syncData = await syncRes.json();
            if (syncData?.tptState) {
              setSyncedWithServer(true);
              onStateUpdate(syncData.tptState);
              return;
            }
          }
        }

        if (!cancelled) {
          if (serverState.config) {
            savedConfigRef.current = { config: serverState.config, hasSaved: true };
            writeSavedTpTConfig(serverState.config);
          }
          setSyncedWithServer(true);
          onStateUpdate(serverState);
        }
      } catch {
        if (!cancelled) setSyncedWithServer(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onStateUpdate]);

  useEffect(() => {
    if (state.lastToast && state.lastToast.id !== lastSeenToastIdRef.current) {
      lastSeenToastIdRef.current = state.lastToast.id;
      setVisibleToast(state.lastToast);
      const timer = setTimeout(() => {
        setVisibleToast((cur) => (cur?.id === state.lastToast?.id ? null : cur));
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [state.lastToast]);

  const patchConfig = async (patch: Partial<TpTConfig>) => {
    setLocalError(null);
    const optimistic = sanitizeTpTConfig({ ...config, ...patch, duration: 1 });
    savedConfigRef.current = { config: optimistic, hasSaved: true };
    writeSavedTpTConfig(optimistic);
    setSyncedWithServer(true);
    onStateUpdate({
      ...state,
      symbol: optimistic.symbol,
      config: optimistic,
      currentStake:
        !state.isTrading && state.consecutiveLosses === 0
          ? optimistic.stake
          : state.currentStake,
      activeContractType: !state.isTrading
        ? optimistic.contractType
        : state.activeContractType,
    });
    try {
      const res = await fetch('/api/tpt/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: { ...patch, duration: 1 } }),
      });
      const data = await res.json();
      if (res.ok && data?.tptState) {
        onStateUpdate(data.tptState);
      }
    } catch {
      // ignore transient sync error
    }
  };

  const handleStartTrading = async () => {
    setLocalError(null);
    setBusyAction('start');
    try {
      const sanitized = sanitizeTpTConfig({
        ...config,
        duration: 1,
        stake: Number(stakeDraft),
        prediction: Number(predictionDraft),
        takeProfit: Number(tpDraft),
        stopLoss: Number(slDraft),
        martingaleValue: Number(martDraft),
      });
      savedConfigRef.current = { config: sanitized, hasSaved: true };
      writeSavedTpTConfig(sanitized);
      setSyncedWithServer(true);
      const res = await fetch('/api/tpt/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: sanitized }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to start TpT trading.');
      }
      if (data?.tptState) onStateUpdate(data.tptState);
    } catch (err: any) {
      setLocalError(err?.message || 'Could not start TpT trading.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleStopTrading = async () => {
    setLocalError(null);
    setBusyAction('stop');
    try {
      const res = await fetch('/api/tpt/stop', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data?.tptState) onStateUpdate(data.tptState);
    } catch (err: any) {
      setLocalError(err?.message || 'Failed to stop TpT trading.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetSession = async () => {
    setLocalError(null);
    setBusyAction('reset');
    try {
      const res = await fetch('/api/tpt/reset', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data?.tptState) onStateUpdate(data.tptState);
    } catch {
      // ignore
    } finally {
      setBusyAction(null);
    }
  };

  const decimals = TPT_MARKET_DECIMALS[config.symbol] ?? 2;
  const formattedPrice =
    state.currentPrice !== null ? state.currentPrice.toFixed(decimals) : '—';
  const showPredictionField = isTpTDigitBarrierContract(config.contractType);
  const canStart = state.connected || Boolean(hostAccount?.connected);
  const ruleSummary = getTpTContractRuleSummary(
    config.contractType,
    config.prediction
  );
  const isDigitOutcomeContract =
    config.contractType !== 'CALL' && config.contractType !== 'PUT';

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            TpT
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Independent fast every-tick algorithmic trading engine
          </p>
        </div>

        {state.isTrading && (
          <div className="flex items-center gap-2 text-xs font-semibold text-[#ff444f]">
            <span className="animate-pulse">TRADING ACTIVE</span>
          </div>
        )}
      </div>

      {(localError || state.error) && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-[#ff444f]/40 bg-[#ff444f]/10 px-4 py-3 text-xs sm:text-sm text-red-300"
        >
          <span>{localError || state.error}</span>
          <button
            type="button"
            onClick={() => setLocalError(null)}
            className="text-red-300 hover:text-white"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Top Cards: Market Data | Profit & Loss */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

        {/* Market Data Panel */}
        <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 flex flex-col justify-between space-y-4">
          <h2 className="text-base font-semibold text-white">Market Data</h2>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="tpt-symbol"
                className="block text-xs font-medium text-slate-300"
              >
                Symbol
              </label>
              <select
                id="tpt-symbol"
                value={config.symbol}
                onChange={(e) => patchConfig({ symbol: e.target.value })}
                className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
              >
                {TPT_MARKETS.map((m) => (
                  <option key={m.symbol} value={m.symbol}>
                    {m.label} ({m.symbol})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-3 text-center">
                <div
                  data-testid="tpt-current-price"
                  className="font-mono text-xl sm:text-2xl font-bold text-white tabular-nums"
                >
                  {formattedPrice}
                </div>
                <div className="mt-1 text-xs text-slate-400">Current Price</div>
              </div>

              <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-3 text-center">
                <div
                  data-testid="tpt-last-digit"
                  className="font-mono text-xl sm:text-2xl font-bold text-blue-400 tabular-nums"
                >
                  {state.lastDigit !== null ? state.lastDigit : '—'}
                </div>
                <div className="mt-1 text-xs text-slate-400">Last Digit</div>
              </div>
            </div>
          </div>
        </section>

        {/* Profit & Loss Panel */}
        <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">Profit &amp; Loss</h2>
            <span className="text-xs text-slate-400 tabular-nums">
              {state.wins}W · {state.losses}L · Open {state.openContractsCount}
            </span>
          </div>

          <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-4 text-center">
            <div
              data-testid="tpt-total-pl"
              className={`font-mono text-2xl sm:text-3xl font-bold tabular-nums ${
                state.totalProfitLoss > 0
                  ? 'text-[#00a79e]'
                  : state.totalProfitLoss < 0
                  ? 'text-[#ff444f]'
                  : 'text-white'
              }`}
            >
              {state.totalProfitLoss < 0 ? '-' : ''}$
              {Math.abs(state.totalProfitLoss).toFixed(2)}
            </div>
            <div className="mt-1 text-xs text-slate-400">Total P&amp;L</div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              Next Stake: ${state.currentStake.toFixed(2)}
              {state.consecutiveLosses > 0 ? ` (M${state.consecutiveLosses})` : ''}
            </span>

            {state.lastTradeResult ? (
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  state.lastTradeResult === 'win' ? 'text-[#00a79e]' : 'text-[#ff444f]'
                }`}
              >
                {state.lastTradeResult === 'win' ? (
                  <TrendingUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <TrendingDown className="h-4 w-4" aria-hidden="true" />
                )}
                Last: {state.lastTradeResult.toUpperCase()}
              </span>
            ) : (
              <span>Ready</span>
            )}
          </div>
        </section>
      </div>

      {/* Trading Parameters */}
      <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white">Trading Parameters</h2>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
            <span>
              Active Contract:{' '}
              <span className="text-slate-200 font-medium">
                {CONTRACT_LABEL_MAP[state.activeContractType] ?? state.activeContractType}
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>
              {isDigitOutcomeContract ? 'Win Digits: ' : 'Win: '}
              <span className="font-mono font-semibold text-[#00a79e] tabular-nums">
                {ruleSummary.winLabel}
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>
              {isDigitOutcomeContract ? 'Loss Digits: ' : 'Loss: '}
              <span className="font-mono font-semibold text-[#ff444f] tabular-nums">
                {ruleSummary.lossLabel}
              </span>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {/* Column 1: Contract Type + Prediction */}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="tpt-contract-type"
                className="block text-xs font-medium text-slate-300"
              >
                Contract Type
              </label>
              <select
                id="tpt-contract-type"
                value={config.contractType}
                onChange={(e) =>
                  patchConfig({ contractType: e.target.value as TpTConfig['contractType'] })
                }
                className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
              >
                {TPT_CONTRACT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {showPredictionField && (
              <div className="space-y-1.5">
                <label
                  htmlFor="tpt-prediction"
                  className="block text-xs font-medium text-slate-300"
                >
                  Prediction (0-9)
                </label>
                <input
                  id="tpt-prediction"
                  type="number"
                  min={0}
                  max={9}
                  value={predictionDraft}
                  onChange={(e) => {
                    setPredictionDraft(e.target.value);
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val >= 0 && val <= 9) {
                      patchConfig({ prediction: Math.round(val) });
                    }
                  }}
                  onBlur={() => {
                    const val = Number(predictionDraft);
                    const clamped = Number.isFinite(val)
                      ? Math.max(0, Math.min(9, Math.round(val)))
                      : config.prediction;
                    setPredictionDraft(String(clamped));
                    patchConfig({ prediction: clamped });
                  }}
                  className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Column 2: Duration + Stake */}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="tpt-duration"
                className="block text-xs font-medium text-slate-300"
              >
                Duration
              </label>
              <input
                id="tpt-duration"
                type="text"
                readOnly
                value="1 Tick (Fixed)"
                aria-label="Duration fixed at 1 tick"
                className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17]/70 px-3 py-2 font-mono text-sm text-slate-300 tabular-nums cursor-default focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="tpt-stake"
                className="block text-xs font-medium text-slate-300"
              >
                Stake ($)
              </label>
              <input
                id="tpt-stake"
                type="number"
                step="0.01"
                min={0.35}
                value={stakeDraft}
                onChange={(e) => {
                  setStakeDraft(e.target.value);
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 0.35) {
                    patchConfig({ stake: val });
                  }
                }}
                onBlur={() => {
                  const val = Number(stakeDraft);
                  const clamped = Number.isFinite(val) ? Math.max(0.35, val) : 0.35;
                  setStakeDraft(String(clamped));
                  patchConfig({ stake: clamped });
                }}
                className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Column 3: Take Profit + Stop Loss */}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="tpt-take-profit"
                className="block text-xs font-medium text-slate-300"
              >
                Take Profit ($)
              </label>
              <input
                id="tpt-take-profit"
                type="number"
                min={0}
                step="0.01"
                value={tpDraft}
                onChange={(e) => {
                  setTpDraft(e.target.value);
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 0) {
                    patchConfig({ takeProfit: val });
                  }
                }}
                onBlur={() => {
                  const val = Number(tpDraft);
                  const clamped = Number.isFinite(val) ? Math.max(0, val) : config.takeProfit;
                  setTpDraft(String(clamped));
                  patchConfig({ takeProfit: clamped });
                }}
                className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="tpt-stop-loss"
                className="block text-xs font-medium text-slate-300"
              >
                Stop Loss ($)
              </label>
              <input
                id="tpt-stop-loss"
                type="number"
                min={0}
                step="0.01"
                value={slDraft}
                onChange={(e) => {
                  setSlDraft(e.target.value);
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 0) {
                    patchConfig({ stopLoss: val });
                  }
                }}
                onBlur={() => {
                  const val = Number(slDraft);
                  const clamped = Number.isFinite(val) ? Math.max(0, val) : config.stopLoss;
                  setSlDraft(String(clamped));
                  patchConfig({ stopLoss: clamped });
                }}
                className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Column 4: Toggles + Martingale Multiplier */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-300">Use Zigzag</span>
              <button
                type="button"
                role="switch"
                aria-label="Use Zigzag"
                aria-checked={config.useZigzag}
                onClick={() => patchConfig({ useZigzag: !config.useZigzag })}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  config.useZigzag ? 'bg-blue-600' : 'bg-[#1F2937]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    config.useZigzag ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-300">
                Alternate on Loss
              </span>
              <button
                type="button"
                role="switch"
                aria-label="Alternate on Loss"
                aria-checked={config.alternateOnLoss}
                onClick={() => patchConfig({ alternateOnLoss: !config.alternateOnLoss })}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  config.alternateOnLoss ? 'bg-blue-600' : 'bg-[#1F2937]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    config.alternateOnLoss ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-300">
                Use Martingale
              </span>
              <button
                type="button"
                role="switch"
                aria-label="Use Martingale"
                aria-checked={config.useMartingale}
                onClick={() => patchConfig({ useMartingale: !config.useMartingale })}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  config.useMartingale ? 'bg-blue-600' : 'bg-[#1F2937]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    config.useMartingale ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {config.useMartingale && (
              <div className="space-y-1.5">
                <label
                  htmlFor="tpt-martingale-value"
                  className="block text-xs font-medium text-slate-300"
                >
                  Martingale Multiplier
                </label>
                <input
                  id="tpt-martingale-value"
                  type="number"
                  step="0.1"
                  min={1.1}
                  value={martDraft}
                  onChange={(e) => {
                    setMartDraft(e.target.value);
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val >= 1.1) {
                      patchConfig({ martingaleValue: val });
                    }
                  }}
                  onBlur={() => {
                    const val = Number(martDraft);
                    const clamped = Number.isFinite(val) ? Math.max(1.1, val) : 2.0;
                    setMartDraft(String(clamped));
                    patchConfig({ martingaleValue: clamped });
                  }}
                  className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none"
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Trading Controls */}
      <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5">
        <div className="flex flex-wrap items-center justify-center gap-3">
          {!state.isTrading ? (
            <button
              type="button"
              onClick={handleStartTrading}
              disabled={!canStart || busyAction !== null}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-8 py-3 text-base font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="h-5 w-5 fill-current" aria-hidden="true" />
              {busyAction === 'start' ? 'STARTING…' : 'START TRADING'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopTrading}
              disabled={busyAction !== null}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#ff444f] px-8 py-3 text-base font-semibold text-white transition-colors hover:bg-[#e63a44] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Square className="h-5 w-5 fill-current" aria-hidden="true" />
              {busyAction === 'stop' ? 'STOPPING…' : 'STOP TRADING'}
            </button>
          )}

          <button
            type="button"
            onClick={handleResetSession}
            disabled={state.isTrading || busyAction !== null}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-5 py-3 text-sm font-medium text-slate-300 transition-colors hover:bg-[#1F2937] hover:text-white disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset
          </button>

          {!canStart && (
            <button
              type="button"
              onClick={onOpenHostTokenModal}
              className="inline-flex items-center justify-center rounded-lg border border-[#1F2937] bg-[#0B0F17] px-5 py-3 text-sm font-medium text-slate-200 transition-colors hover:bg-[#1F2937] hover:text-white whitespace-nowrap"
            >
              Connect Account
            </button>
          )}
        </div>
      </section>

      {/* Toast Notification */}
      {visibleToast && (
        <div
          role="status"
          className={`fixed bottom-20 right-4 md:bottom-5 z-50 max-w-sm rounded-xl border p-4 shadow-lg backdrop-blur-md ${
            visibleToast.variant === 'destructive'
              ? 'border-[#ff444f]/50 bg-[#1B1218]/95 text-red-100'
              : 'border-[#1F2937] bg-[#111827]/95 text-slate-100'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold">{visibleToast.title}</div>
              <div className="mt-0.5 text-xs text-slate-300">{visibleToast.description}</div>
            </div>
            <button
              type="button"
              onClick={() => setVisibleToast(null)}
              aria-label="Close notification"
              className="text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
