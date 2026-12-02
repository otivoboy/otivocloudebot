import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Plus,
  RotateCcw,
  ShieldCheck,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { AccountInfo, VirtualAccountInfo } from '../types';
import { AutoBotAlarmScheduler } from '../components/autobot/AutoBotAlarmScheduler';
import { ContractIcon } from '../components/ContractIcons';
import {
  DEFAULT_DUAL_OU_PREDICTIONS,
  VALID_DUAL_OVER_DIGITS,
  VALID_DUAL_UNDER_DIGITS,
} from '../lib/dualOuPredictions';
import {
  computeTpTMarketAnalysis,
  DEFAULT_TPT_CONFIG,
  DEFAULT_TPT_DIGITS,
  getTpTContractRuleSummary,
  getTpTDualSyncLegContracts,
  isTpTAccumulatorContract,
  isTpTDigitBarrierContract,
  isTpTMartingaleActive,
  parseTpTWaitDigitsInput,
  resolveTpTActiveAnalysisCategory,
  resolveTpTOverUnderAnalysisPlan,
  sanitizeTpTConfig,
  TPT_CONTRACT_OPTIONS,
  TPT_CONTRACT_SHORT_LABELS,
  TPT_DUAL_SYNC_PAIRS,
  TPT_MARKET_DECIMALS,
  TPT_MARKETS,
  TPT_ROTATION_MARKETS,
  TPT_UI_CONTRACT_OPTIONS,
  TPT_VALID_DIGITS,
  usesTpTAccumulator,
  type TpTAlarm,
  type TpTAnalysisTriggerMode,
  type TpTConfig,
  type TpTContractType,
  type TpTDigitBarrierContract,
  type TpTDualSyncPair,
  type TpTEvenOddTarget,
  type TpTMarketSwitchMode,
  type TpTRiseFallTarget,
  type TpTSnapshot,
  type TpTTradingMode,
} from '../lib/tptEngineLogic';
import { shouldClientPushSavedConfigOnMount } from '../lib/tptCloudState';

interface TpTPageProps {
  tptState: TpTSnapshot | null;
  hostAccount: AccountInfo | null;
  hasVirtualToken?: boolean;
  virtualAccount?: VirtualAccountInfo | null;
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
  activeMarket: DEFAULT_TPT_CONFIG.symbol,
  currentPrice: null,
  lastDigit: null,
  totalProfitLoss: 0,
  totalStake: 0,
  totalPayout: 0,
  wins: 0,
  losses: 0,
  virtualTrades: 0,
  virtualWins: 0,
  virtualLossesStreak: 0,
  inRealPhase: true,
  hasVirtualToken: false,
  openContractsCount: 0,
  lastTradeResult: null,
  consecutiveLosses: 0,
  currentStake: DEFAULT_TPT_CONFIG.stake,
  activeContractType: DEFAULT_TPT_CONFIG.contractType,
  inRecovery: false,
  recoveryContractType: null,
  hybridIndex: 0,
  dualSyncLegStakes: null,
  dualSyncLegLosses: null,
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
const TPT_CONFIG_UPDATED_AT_KEY = 'otivo_tpt_config_updated_at';

function readSavedTpTConfig(): { config: TpTConfig; hasSaved: boolean; updatedAt: number } {
  try {
    const raw = localStorage.getItem(TPT_CONFIG_STORAGE_KEY);
    const updatedAtRaw = Number(localStorage.getItem(TPT_CONFIG_UPDATED_AT_KEY) ?? '0');
    const updatedAt = Number.isFinite(updatedAtRaw) && updatedAtRaw > 0 ? updatedAtRaw : 0;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { config: sanitizeTpTConfig(parsed), hasSaved: true, updatedAt };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { config: DEFAULT_TPT_CONFIG, hasSaved: false, updatedAt: 0 };
}

function writeSavedTpTConfig(cfg: TpTConfig, updatedAt: number = Date.now()): void {
  try {
    localStorage.setItem(TPT_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
    localStorage.setItem(TPT_CONFIG_UPDATED_AT_KEY, String(updatedAt));
  } catch {
    // ignore storage errors
  }
}

function formatLocalClockHHMMSS(date: Date = new Date()): string {
  return [
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
    String(date.getSeconds()).padStart(2, '0'),
  ].join(':');
}

export const TpTPage: React.FC<TpTPageProps> = ({
  tptState,
  hasVirtualToken = false,
  virtualAccount = null,
  onStateUpdate,
  onOpenHostTokenModal,
}) => {
  const savedConfigRef = useRef(readSavedTpTConfig());
  const lastLocalPatchAtRef = useRef<number>(0);
  const [syncedWithServer, setSyncedWithServer] = useState(Boolean(tptState));

  const state = tptState ?? {
    ...INITIAL_TPT_STATE,
    symbol: savedConfigRef.current.config.symbol,
    activeMarket: savedConfigRef.current.config.symbol,
    config: savedConfigRef.current.config,
    currentStake:
      savedConfigRef.current.config.tradingMode === 'single' &&
      savedConfigRef.current.config.contractType === 'ACCU'
        ? Math.max(1, savedConfigRef.current.config.stake)
        : savedConfigRef.current.config.stake,
    activeContractType: savedConfigRef.current.config.contractType,
  };
  const config = tptState?.config
    ? tptState.config
    : !syncedWithServer && savedConfigRef.current.hasSaved && !state.isTrading
    ? savedConfigRef.current.config
    : state.config ?? savedConfigRef.current.config;

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [hybridAddType, setHybridAddType] = useState<TpTContractType>('DIGITOVER');

  // Draft values for smooth typing on numeric inputs
  const [stakeDraft, setStakeDraft] = useState(String(config.stake));
  const [tpDraft, setTpDraft] = useState(String(config.takeProfit));
  const [slDraft, setSlDraft] = useState(String(config.stopLoss));
  const [martDraft, setMartDraft] = useState(String(config.martingaleValue));
  const [accuTpDraft, setAccuTpDraft] = useState(
    String(config.accumulatorTakeProfit ?? 1)
  );
  const [vneedDraft, setVneedDraft] = useState(
    String(config.virtualLossTarget ?? 1)
  );
  const [waitDigitsDraft, setWaitDigitsDraft] = useState(
    (config.analysisWaitDigits ?? [0, 1]).join(', ')
  );
  const [ouCountDraft, setOuCountDraft] = useState(
    String(config.analysisOverUnderCount ?? 2)
  );
  const [eoCountDraft, setEoCountDraft] = useState(
    String(config.analysisEvenOddCount ?? 3)
  );
  const [rfCountDraft, setRfCountDraft] = useState(
    String(config.analysisRiseFallCount ?? 3)
  );
  const [overallTpDraft, setOverallTpDraft] = useState(
    String(config.autoRestartMaxTp ?? 50)
  );

  // Scheduled Auto-Start live clock & form state
  const [currentTimeStr, setCurrentTimeStr] = useState(() => formatLocalClockHHMMSS());
  const [newAlarmTime, setNewAlarmTime] = useState('09:00');
  const [newAlarmLabel, setNewAlarmLabel] = useState('');
  const [newAlarmDays, setNewAlarmDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTimeStr(formatLocalClockHHMMSS());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setStakeDraft(String(config.stake));
  }, [config.stake]);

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
    setWaitDigitsDraft((config.analysisWaitDigits ?? []).join(', '));
  }, [config.analysisWaitDigits]);

  useEffect(() => {
    setOuCountDraft(String(config.analysisOverUnderCount ?? 2));
  }, [config.analysisOverUnderCount]);

  useEffect(() => {
    setEoCountDraft(String(config.analysisEvenOddCount ?? 3));
  }, [config.analysisEvenOddCount]);

  useEffect(() => {
    setRfCountDraft(String(config.analysisRiseFallCount ?? 3));
  }, [config.analysisRiseFallCount]);

  useEffect(() => {
    setOverallTpDraft(String(config.autoRestartMaxTp ?? 50));
  }, [config.autoRestartMaxTp]);

  useEffect(() => {
    setAccuTpDraft(String(config.accumulatorTakeProfit ?? 1));
  }, [config.accumulatorTakeProfit]);

  useEffect(() => {
    setVneedDraft(String(config.virtualLossTarget ?? 1));
  }, [config.virtualLossTarget]);

  useEffect(() => {
    let cancelled = false;
    const mountStartedAt = Date.now();
    const browserTzOffset = new Date().getTimezoneOffset();
    (async () => {
      try {
        const res = await fetch('/api/tpt/state');
        if (!res.ok) return;
        const data = await res.json();
        const serverState: TpTSnapshot | undefined = data?.tptState;
        if (!serverState || cancelled) return;

        if (lastLocalPatchAtRef.current > mountStartedAt) {
          setSyncedWithServer(true);
          return;
        }

        const serverHasActivity =
          serverState.wins + serverState.losses > 0 ||
          (Array.isArray(serverState.tradeHistory) && serverState.tradeHistory.length > 0) ||
          (Array.isArray(serverState.logs) && serverState.logs.length > 0);

        if (
          shouldClientPushSavedConfigOnMount({
            hasLocalSaved: savedConfigRef.current.hasSaved,
            localUpdatedAt: savedConfigRef.current.updatedAt,
            serverIsTrading: serverState.isTrading,
            serverConfigUpdatedAt: serverState.configUpdatedAt,
            serverHasSessionActivity: serverHasActivity,
          })
        ) {
          const syncRes = await fetch('/api/tpt/config', {
            method: 'PUT',
            keepalive: true,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              config: {
                ...savedConfigRef.current.config,
                timezoneOffsetMinutes: browserTzOffset,
              },
            }),
          });
          if (!cancelled && syncRes.ok) {
            if (lastLocalPatchAtRef.current > mountStartedAt) {
              setSyncedWithServer(true);
              return;
            }
            const syncData = await syncRes.json();
            if (syncData?.tptState) {
              const nextServerState = syncData.tptState as TpTSnapshot;
              const ts = nextServerState.configUpdatedAt || Date.now();
              savedConfigRef.current = {
                config: nextServerState.config,
                hasSaved: true,
                updatedAt: ts,
              };
              writeSavedTpTConfig(nextServerState.config, ts);
              setSyncedWithServer(true);
              onStateUpdate(nextServerState);
              return;
            }
          }
        }

        // Ensure cloud alarm scheduler always uses the user's local timezone offset
        if (serverState.config && serverState.config.timezoneOffsetMinutes !== browserTzOffset) {
          const tzRes = await fetch('/api/tpt/config', {
            method: 'PUT',
            keepalive: true,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ config: { timezoneOffsetMinutes: browserTzOffset } }),
          });
          if (!cancelled && tzRes.ok) {
            if (lastLocalPatchAtRef.current > mountStartedAt) {
              setSyncedWithServer(true);
              return;
            }
            const tzData = await tzRes.json();
            if (tzData?.tptState) {
              const nextServerState = tzData.tptState as TpTSnapshot;
              const ts = nextServerState.configUpdatedAt || Date.now();
              savedConfigRef.current = {
                config: nextServerState.config,
                hasSaved: true,
                updatedAt: ts,
              };
              writeSavedTpTConfig(nextServerState.config, ts);
              setSyncedWithServer(true);
              onStateUpdate(nextServerState);
              return;
            }
          }
        }

        if (!cancelled) {
          if (lastLocalPatchAtRef.current > mountStartedAt) {
            setSyncedWithServer(true);
            return;
          }
          const serverTs = serverState.configUpdatedAt ?? 0;
          const keepLocal =
            !serverState.isTrading &&
            savedConfigRef.current.hasSaved &&
            savedConfigRef.current.updatedAt > serverTs;

          if (keepLocal) {
            setSyncedWithServer(true);
            return;
          }

          if (serverState.config) {
            const ts = serverState.configUpdatedAt || Date.now();
            savedConfigRef.current = {
              config: serverState.config,
              hasSaved: true,
              updatedAt: ts,
            };
            writeSavedTpTConfig(serverState.config, ts);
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

  const patchConfig = async (patch: Partial<TpTConfig>) => {
    setLocalError(null);
    const timezoneOffsetMinutes =
      patch.timezoneOffsetMinutes ?? new Date().getTimezoneOffset();
    const fullPatch = { ...patch, timezoneOffsetMinutes, duration: 1 };
    const optimistic = sanitizeTpTConfig({ ...config, ...fullPatch });
    const nowTs = Date.now();
    lastLocalPatchAtRef.current = nowTs;
    savedConfigRef.current = { config: optimistic, hasSaved: true, updatedAt: nowTs };
    writeSavedTpTConfig(optimistic, nowTs);
    setSyncedWithServer(true);
    onStateUpdate({
      ...state,
      symbol: optimistic.symbol,
      activeMarket: !state.isTrading ? optimistic.symbol : state.activeMarket ?? state.symbol,
      config: optimistic,
      configUpdatedAt: nowTs,
      currentStake:
        !state.isTrading && state.consecutiveLosses === 0
          ? optimistic.tradingMode === 'dual_sync'
            ? Number((optimistic.stake * 2).toFixed(2))
            : optimistic.tradingMode === 'single' && optimistic.contractType === 'ACCU'
            ? Math.max(1, optimistic.stake)
            : optimistic.stake
          : state.currentStake,
      activeContractType: !state.isTrading
        ? optimistic.tradingMode === 'hybrid'
          ? optimistic.hybridTypes[0] ?? optimistic.contractType
          : optimistic.contractType
        : state.activeContractType,
    });
    try {
      const res = await fetch('/api/tpt/config', {
        method: 'PUT',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: fullPatch }),
      });
      const data = await res.json();
      if (res.ok && data?.tptState) {
        if (lastLocalPatchAtRef.current > nowTs) {
          return;
        }
        const nextServerState = data.tptState as TpTSnapshot;
        const ts = nextServerState.configUpdatedAt || nowTs;
        savedConfigRef.current = {
          config: nextServerState.config,
          hasSaved: true,
          updatedAt: ts,
        };
        writeSavedTpTConfig(nextServerState.config, ts);
        onStateUpdate(nextServerState);
      }
    } catch {
      // ignore transient sync error
    }
  };

  const handleSetAlarmSchedulerEnabled = (val: boolean) => {
    void patchConfig({ isAlarmSchedulerEnabled: val });
  };

  const handleAddAlarm = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newAlarmTime) return;
    const nextAlarm: TpTAlarm = {
      id: `tpt_alarm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      time: newAlarmTime,
      label: newAlarmLabel.trim(),
      enabled: true,
      days: newAlarmDays.length > 0 ? [...newAlarmDays] : [0, 1, 2, 3, 4, 5, 6],
    };
    const nextAlarms = [...(config.alarms ?? []), nextAlarm];
    setNewAlarmLabel('');
    void patchConfig({
      alarms: nextAlarms,
      isAlarmSchedulerEnabled: true,
    });
  };

  const handleToggleAlarm = (id: string) => {
    const nextAlarms = (config.alarms ?? []).map((a) =>
      a.id === id ? { ...a, enabled: !a.enabled, triggeredToday: undefined } : a
    );
    void patchConfig({ alarms: nextAlarms });
  };

  const handleDeleteAlarm = (id: string) => {
    const nextAlarms = (config.alarms ?? []).filter((a) => a.id !== id);
    void patchConfig({ alarms: nextAlarms });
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

  const displayedSymbol = state.activeMarket ?? state.symbol ?? config.symbol;
  const decimals = TPT_MARKET_DECIMALS[displayedSymbol] ?? 2;
  const formattedPrice =
    state.currentPrice !== null ? state.currentPrice.toFixed(decimals) : '—';
  const isRunning = state.isTrading;

  const tradingMode: TpTTradingMode = config.tradingMode ?? 'single';
  const isDualSync = tradingMode === 'dual_sync';
  const isHybrid = tradingMode === 'hybrid';
  const isSingleAccu =
    tradingMode === 'single' && isTpTAccumulatorContract(config.contractType);
  const accuActive = usesTpTAccumulator(config);
  const minStake = isSingleAccu ? 1 : 0.35;
  const digitsMap = config.digits ?? DEFAULT_TPT_DIGITS;
  const recoveryDigitsMap = config.recoveryDigits ?? DEFAULT_TPT_DIGITS;
  const hybridTypes =
    Array.isArray(config.hybridTypes) && config.hybridTypes.length >= 2
      ? config.hybridTypes
      : DEFAULT_TPT_CONFIG.hybridTypes;
  const activeDualPair =
    TPT_DUAL_SYNC_PAIRS.find((p) => p.id === config.dualSyncPair) ??
    TPT_DUAL_SYNC_PAIRS[2];
  const dualOu = config.dualOuPredictions ?? DEFAULT_DUAL_OU_PREDICTIONS;

  const selectedDigitContracts: TpTDigitBarrierContract[] = isHybrid
    ? Array.from(
        new Set(hybridTypes.filter((t): t is TpTDigitBarrierContract => isTpTDigitBarrierContract(t)))
      )
    : tradingMode === 'single' && isTpTDigitBarrierContract(config.contractType)
    ? [config.contractType]
    : [];

  const hasDualOu = isDualSync && activeDualPair.id === 'over4_under5';
  const dualLegsPlan = getTpTDualSyncLegContracts(config);

  // Market switch state
  const marketSwitchMode: TpTMarketSwitchMode = config.marketSwitchMode ?? 'off';
  const allMarketSymbols = TPT_ROTATION_MARKETS.map((m) => m.symbol);
  const activePool =
    Array.isArray(config.marketSwitchPool) && config.marketSwitchPool.length >= 2
      ? config.marketSwitchPool
      : allMarketSymbols;
  const liveMarketObj =
    isRunning && displayedSymbol
      ? TPT_ROTATION_MARKETS.find((m) => m.symbol === displayedSymbol)
      : null;

  // Rule summary for header
  const effectiveContract = state.activeContractType ?? config.contractType;
  const effectivePrediction = isTpTDigitBarrierContract(effectiveContract)
    ? typeof (state.inRecovery ? recoveryDigitsMap : digitsMap)[effectiveContract] === 'number'
      ? Number((state.inRecovery ? recoveryDigitsMap : digitsMap)[effectiveContract])
      : config.prediction
    : config.prediction;
  const ruleSummary = getTpTContractRuleSummary(effectiveContract, effectivePrediction);
  const isDigitOutcomeContract =
    effectiveContract !== 'CALL' &&
    effectiveContract !== 'PUT' &&
    !isTpTAccumulatorContract(effectiveContract);

  const handleModeSwitch = (nextMode: TpTTradingMode) => {
    if (isRunning) return;
    patchConfig({ tradingMode: nextMode });
  };

  const handleSelectSingleContract = (ct: TpTContractType) => {
    if (isRunning) return;
    if (isTpTDigitBarrierContract(ct)) {
      const existing = digitsMap[ct];
      const nextPred =
        typeof existing === 'number' ? existing : TPT_VALID_DIGITS[ct][0];
      patchConfig({ contractType: ct, prediction: nextPred });
    } else if (ct === 'ACCU') {
      patchConfig({ contractType: ct, stake: Math.max(1, config.stake) });
    } else {
      patchConfig({ contractType: ct });
    }
  };

  const moveHybridIndex = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= hybridTypes.length) return;
    const next = [...hybridTypes];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    patchConfig({ hybridTypes: next });
  };

  const removeHybridIndex = (idx: number) => {
    if (hybridTypes.length <= 2) return;
    patchConfig({ hybridTypes: hybridTypes.filter((_, i) => i !== idx) });
  };

  const addHybridType = () => {
    patchConfig({ hybridTypes: [...hybridTypes, hybridAddType] });
  };

  const handleSelectDualSyncPair = (pairId: TpTDualSyncPair) => {
    if (isRunning) return;
    patchConfig({ dualSyncPair: pairId });
  };

  const recoveryEnabled = Boolean(config.recoveryEnabled);
  const recoveryContract = config.recoveryContractType ?? 'DIGITOVER';
  const recoveryIsDigit = isTpTDigitBarrierContract(recoveryContract);
  const alarmsList = config.alarms ?? [];
  const enabledAlarmsCount = alarmsList.filter((a) => a.enabled).length;
  const martingaleVisible = isTpTMartingaleActive(config);
  const cumulativeProfitLoss = state.cumulativeProfitLoss ?? state.totalProfitLoss;
  const overallTpLimit = config.autoRestartMaxTp ?? 50;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            TpT
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Independent cloud every-tick algorithmic trading engine
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isRunning ? (
            <div className="flex items-center gap-2 text-xs font-semibold text-[#ff444f]">
              <span className="animate-pulse">CLOUD TRADING ACTIVE</span>
            </div>
          ) : (
            <span className="text-xs font-medium text-emerald-400/90">
              OTIVO Cloud Ready
              {config.isAlarmSchedulerEnabled && enabledAlarmsCount > 0
                ? ` · ${enabledAlarmsCount} Alarm${enabledAlarmsCount === 1 ? '' : 's'} Armed (24/7)`
                : ''}
            </span>
          )}
        </div>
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

      {!isRunning && state.stoppedReason && !localError && !state.error && (
        <div
          role="status"
          className="rounded-xl border border-[#1F2937] bg-[#111827] px-4 py-2.5 text-xs text-slate-300"
        >
          Last session stop: <span className="font-medium text-white">{state.stoppedReason}</span>
        </div>
      )}

      {/* Top Cards: Market Data (with Market Switch Strategy) | Profit & Loss */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Market Data Panel */}
        <section className="lg:col-span-7 rounded-xl border border-[#1F2937] bg-[#111827] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">Market Data</h2>
            {liveMarketObj && (
              <span className="font-mono text-xs font-semibold text-emerald-400">
                Active: {liveMarketObj.shortLabel}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
            <div className="sm:col-span-6 space-y-1.5">
              <label
                htmlFor="tpt-symbol"
                className="block text-xs font-medium text-slate-300"
              >
                Starting Volatility Market
              </label>
              <select
                id="tpt-symbol"
                disabled={isRunning}
                value={config.symbol}
                onChange={(e) => patchConfig({ symbol: e.target.value })}
                className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none disabled:opacity-60"
              >
                {TPT_MARKETS.map((m) => (
                  <option key={m.symbol} value={m.symbol}>
                    {m.label} ({m.symbol})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-6 grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-2.5 text-center">
                <div
                  data-testid="tpt-current-price"
                  className="font-mono text-lg sm:text-xl font-bold text-white tabular-nums"
                >
                  {formattedPrice}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">Current Price</div>
              </div>

              <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-2.5 text-center">
                <div
                  data-testid="tpt-last-digit"
                  className="font-mono text-lg sm:text-xl font-bold text-blue-400 tabular-nums"
                >
                  {state.lastDigit !== null ? state.lastDigit : '—'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">Last Digit</div>
              </div>
            </div>
          </div>

          {/* Market Switch Strategy Card */}
          <div
            className={`rounded-lg border p-3.5 space-y-2.5 transition-colors ${
              marketSwitchMode !== 'off' || accuActive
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
              {liveMarketObj ? (
                <span className="font-mono text-[10px] font-semibold text-emerald-400 whitespace-nowrap">
                  Live: {liveMarketObj.shortLabel}
                </span>
              ) : (
                <span className="font-mono text-[10px] text-slate-400 whitespace-nowrap">
                  {accuActive
                    ? `${activePool.length} Markets (ACCU Multi-Market)`
                    : marketSwitchMode === 'off'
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
                      patchConfig({
                        marketSwitchMode: opt.id,
                        marketSwitchPool:
                          config.marketSwitchPool && config.marketSwitchPool.length >= 2
                            ? config.marketSwitchPool
                            : allMarketSymbols,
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
              {accuActive && marketSwitchMode === 'off'
                ? 'Accumulator permits max 1 open contract per market. TpT rotates across Rotation Markets automatically.'
                : marketSwitchMode === 'off'
                ? 'Maintains all trades on the selected single market.'
                : marketSwitchMode === 'on_loss'
                ? 'Switches to the next market after each real loss; stays on win.'
                : 'Switches to the next market on every trade automatically.'}
            </p>

            {(marketSwitchMode !== 'off' || accuActive) && (
              <div className="pt-2 border-t border-[#1F2937] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-300">
                    Rotation Markets ({activePool.length})
                  </span>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => patchConfig({ marketSwitchPool: allMarketSymbols })}
                    className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 disabled:opacity-40"
                  >
                    Select all
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {TPT_ROTATION_MARKETS.map((m) => {
                    const included = activePool.includes(m.symbol);
                    const isLiveNow = isRunning && displayedSymbol === m.symbol;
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
                            patchConfig({ marketSwitchPool: nextPool });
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
                        {m.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Profit & Loss Panel */}
        <section className="lg:col-span-5 rounded-xl border border-[#1F2937] bg-[#111827] p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">Profit &amp; Loss</h2>
            <span className="text-xs text-slate-400 tabular-nums">
              {(config.virtualEnabled || (state.virtualTrades ?? 0) > 0) && (
                <span className="text-amber-300 mr-2">
                  V:{state.virtualTrades ?? 0} ({state.virtualLossesStreak ?? 0}/
                  {config.virtualLossTarget ?? 1}L) ·
                </span>
              )}
              {state.wins}W · {state.losses}L · Open {state.openContractsCount}
            </span>
          </div>

          <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-5 text-center">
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

      {/* Market Analysis & Entry Trigger Section */}
      {(() => {
        const analysisEnabled = Boolean(config.analysisEnabled);
        const scanAllMarkets = Boolean(config.analysisScanAllMarkets);
        const activeCategory = resolveTpTActiveAnalysisCategory(
          config,
          state.activeContractType
        );
        const analysisTriggerMode: TpTAnalysisTriggerMode =
          config.analysisTriggerMode ?? 'auto';
        const waitDigits = config.analysisWaitDigits ?? DEFAULT_TPT_CONFIG.analysisWaitDigits;
        const ouConsecutiveEnabled = Boolean(config.analysisOverUnderEnabled);
        const ouConsecutiveCount = config.analysisOverUnderCount ?? 2;
        const ouPlan = resolveTpTOverUnderAnalysisPlan(config, state.activeContractType);
        const ouEligible = ouPlan !== null;
        const ouActive = ouEligible && ouConsecutiveEnabled;
        const eoTarget: TpTEvenOddTarget = config.analysisEvenOddTarget ?? 'EVEN';
        const eoCount = config.analysisEvenOddCount ?? 3;
        const rfTarget: TpTRiseFallTarget = config.analysisRiseFallTarget ?? 'RISE';
        const rfCount = config.analysisRiseFallCount ?? 3;
        const summary =
          state.analysisSummary ??
          computeTpTMarketAnalysis({
            quotes: state.currentPrice !== null ? [state.currentPrice] : [],
            symbol: displayedSymbol,
            overDigit:
              isDualSync
                ? dualOu.over
                : typeof digitsMap.DIGITOVER === 'number'
                ? digitsMap.DIGITOVER
                : 1,
            underDigit:
              isDualSync
                ? dualOu.under
                : typeof digitsMap.DIGITUNDER === 'number'
                ? digitsMap.DIGITUNDER
                : 8,
            matchDigit:
              typeof digitsMap.DIGITMATCH === 'number' ? digitsMap.DIGITMATCH : undefined,
            differDigit:
              typeof digitsMap.DIGITDIFF === 'number' ? digitsMap.DIGITDIFF : undefined,
          });
        const runtime = state.analysisRuntime;
        const waitingActive = isRunning && analysisEnabled && runtime && !runtime.triggered;
        const triggeredActive = isRunning && analysisEnabled && runtime && runtime.triggered;
        const lockedSymbol = runtime?.lockedSymbol ?? null;
        const lockedMarketObj = lockedSymbol
          ? TPT_ROTATION_MARKETS.find((m) => m.symbol === lockedSymbol)
          : null;
        const marketStates = runtime?.marketStates ?? [];

        return (
          <section
            aria-label="Market Analysis Section"
            className={`rounded-xl border p-5 space-y-4 transition-colors ${
              analysisEnabled
                ? 'border-cyan-500/45 bg-[#111827]'
                : 'border-[#1F2937] bg-[#111827]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Activity className="h-4 w-4 text-cyan-400 shrink-0" />
                  <h2 className="text-base font-semibold text-white">
                    Market Analysis
                  </h2>
                  <span
                    className={`font-mono text-[10px] font-semibold ${
                      analysisEnabled ? 'text-cyan-300' : 'text-slate-500'
                    }`}
                  >
                    {analysisEnabled ? 'ON' : 'OFF'}
                  </span>
                  {waitingActive && (
                    <span className="font-mono text-[11px] font-semibold text-amber-300">
                      · Waiting ({runtime.waitingLabel})
                    </span>
                  )}
                  {triggeredActive && (
                    <span className="font-mono text-[11px] font-semibold text-emerald-400">
                      {lockedSymbol
                        ? `· Locked: ${lockedMarketObj?.shortLabel ?? lockedSymbol} (${lockedSymbol}) · Trading to TP`
                        : '· Triggered · Immediate Trading to TP'}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Analyzes Over, Under, Matches, Differs, Even/Odd, and Rise/Fall and waits for your entry condition before starting immediate trades until TP.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={analysisEnabled}
                aria-label="Toggle Market Analysis"
                disabled={isRunning}
                onClick={() => patchConfig({ analysisEnabled: !analysisEnabled })}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                  analysisEnabled
                    ? 'border-cyan-400 bg-cyan-500'
                    : 'border-[#334155] bg-[#1E293B]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    analysisEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {analysisEnabled && (
              <div className="space-y-4 pt-3 border-t border-[#1F2937]">
                {/* All Available Markets Scanner Switch */}
                <div
                  className={`rounded-lg border p-3.5 space-y-3 transition-colors ${
                    scanAllMarkets
                      ? lockedSymbol
                        ? 'border-emerald-500/60 bg-emerald-500/5'
                        : 'border-cyan-500/50 bg-cyan-500/5'
                      : 'border-[#1F2937] bg-[#0B0F17]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-white">
                          Scan All Available Markets
                        </span>
                        <span
                          className={`font-mono text-[10px] font-semibold ${
                            scanAllMarkets ? 'text-cyan-300' : 'text-slate-500'
                          }`}
                        >
                          {scanAllMarkets ? 'ON' : 'OFF'}
                        </span>
                        {scanAllMarkets && lockedSymbol && (
                          <span className="font-mono text-[10px] font-semibold text-emerald-400">
                            · LOCKED {lockedSymbol}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400 leading-snug">
                        {!scanAllMarkets
                          ? `Analyzes only the active market (${displayedSymbol}). Turn ON to scan all ${TPT_MARKETS.length} markets and lock onto the first matching market.`
                          : lockedSymbol
                          ? `Signal found on ${lockedMarketObj?.shortLabel ?? lockedSymbol} (${lockedSymbol}) — buying contracts exclusively on this market until TP.`
                          : `Scanning all ${TPT_MARKETS.length} available markets simultaneously for your waited signal; once found, contracts are bought only on that matched market.`}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={scanAllMarkets}
                      aria-label="Toggle Scan All Markets"
                      disabled={isRunning}
                      onClick={() =>
                        patchConfig({ analysisScanAllMarkets: !scanAllMarkets })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                        scanAllMarkets
                          ? 'border-cyan-400 bg-cyan-500'
                          : 'border-[#334155] bg-[#1E293B]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          scanAllMarkets ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {scanAllMarkets && (
                    <div
                      aria-label="All Markets Live Scanner Grid"
                      className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 pt-2 border-t border-[#1F2937]"
                    >
                      {TPT_ROTATION_MARKETS.map((m) => {
                        const ms = marketStates.find((item) => item.symbol === m.symbol);
                        const isLocked = lockedSymbol === m.symbol;
                        const hasProgress = Boolean(
                          waitingActive && ms && ms.targetCount > 1 && ms.streak > 0
                        );
                        return (
                          <div
                            key={`scan-${m.symbol}`}
                            className={`rounded-md border px-2.5 py-1.5 transition-colors ${
                              isLocked
                                ? 'border-emerald-500 bg-emerald-500/15'
                                : hasProgress
                                ? 'border-cyan-400/70 bg-cyan-500/10'
                                : 'border-[#1F2937] bg-[#111827]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span
                                className={`text-[11px] font-medium truncate ${
                                  isLocked ? 'text-emerald-200 font-semibold' : 'text-slate-200'
                                }`}
                              >
                                {m.shortLabel}
                              </span>
                              <span
                                className={`font-mono text-[11px] font-bold tabular-nums ${
                                  isLocked
                                    ? 'text-emerald-300'
                                    : ms?.lastDigit !== null && ms?.lastDigit !== undefined
                                    ? 'text-cyan-300'
                                    : 'text-slate-500'
                                }`}
                              >
                                {ms?.lastDigit !== null && ms?.lastDigit !== undefined
                                  ? `D${ms.lastDigit}`
                                  : '—'}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400">
                              <span>
                                {isLocked
                                  ? 'LOCKED'
                                  : waitingActive && ms && ms.targetCount > 1
                                  ? `${ms.streak}/${ms.targetCount}`
                                  : ms?.lastDirection ?? m.symbol}
                              </span>
                              <span>{ms ? `${ms.sampleCount}t` : '0t'}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Live All-Contracts Analysis Grid */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-300">
                      Live Contract Analysis ({displayedSymbol})
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {summary.sampleCount} ticks · Last Digit:{' '}
                      <strong className="text-cyan-300">
                        {state.lastDigit !== null ? state.lastDigit : '—'}
                      </strong>
                    </span>
                  </div>

                  {/* 0-9 Digit Frequency Bar */}
                  <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                    {summary.digitPercentages.map((pct, d) => {
                      const isHot = summary.sampleCount > 0 && d === summary.hottestDigit;
                      const isCold = summary.sampleCount > 0 && d === summary.coldestDigit;
                      const isLatest = state.lastDigit === d;
                      return (
                        <div
                          key={`ana-d-${d}`}
                          className={`rounded-lg border px-2 py-1.5 text-center transition-colors ${
                            isLatest
                              ? 'border-cyan-400 bg-cyan-500/15'
                              : isHot
                              ? 'border-emerald-500/50 bg-emerald-500/10'
                              : isCold
                              ? 'border-amber-500/40 bg-amber-500/5'
                              : 'border-[#1F2937] bg-[#0B0F17]'
                          }`}
                        >
                          <div className="font-mono text-xs font-bold text-white tabular-nums">
                            {d}
                          </div>
                          <div
                            className={`font-mono text-[10px] tabular-nums ${
                              isHot
                                ? 'text-emerald-300'
                                : isCold
                                ? 'text-amber-300'
                                : 'text-slate-400'
                            }`}
                          >
                            {pct.toFixed(0)}%
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* 6 Contract Type Analysis Summary Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-2.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Over {summary.overDigit}</span>
                        <span className="font-mono text-slate-500">
                          {summary.overDigit + 1}–9
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-emerald-400 tabular-nums">
                        {summary.overWinPct.toFixed(1)}%
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-2.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Under {summary.underDigit}</span>
                        <span className="font-mono text-slate-500">
                          0–{summary.underDigit - 1}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-cyan-400 tabular-nums">
                        {summary.underWinPct.toFixed(1)}%
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-2.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Match {summary.matchDigit}</span>
                        <span className="font-mono text-emerald-400">
                          Hot D{summary.hottestDigit}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-blue-400 tabular-nums">
                        {summary.matchWinPct.toFixed(1)}%
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-2.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Differs {summary.differDigit}</span>
                        <span className="font-mono text-amber-300">
                          Cold D{summary.coldestDigit}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
                        {summary.differWinPct.toFixed(1)}%
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-2.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Even / Odd</span>
                        <span className="font-mono text-cyan-300">
                          {summary.liveEvenStreak > 0
                            ? `${summary.liveEvenStreak}x E`
                            : summary.liveOddStreak > 0
                            ? `${summary.liveOddStreak}x O`
                            : '0'}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-xs font-bold text-white tabular-nums">
                        {summary.evenPct.toFixed(0)}% / {summary.oddPct.toFixed(0)}%
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-2.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Rise / Fall</span>
                        <span className="font-mono text-indigo-300">
                          {summary.liveRiseStreak > 0
                            ? `${summary.liveRiseStreak}x R`
                            : summary.liveFallStreak > 0
                            ? `${summary.liveFallStreak}x F`
                            : '0'}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-xs font-bold text-white tabular-nums">
                        {summary.risePct.toFixed(0)}% / {summary.fallPct.toFixed(0)}%
                      </div>
                    </div>
                  </div>
                </div>

                {/* Trigger Basis Selector */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1F2937]">
                  <span className="text-xs font-medium text-slate-300">
                    Entry Trigger Condition
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Analysis Trigger Condition"
                    className="grid grid-cols-4 gap-1 rounded-lg border border-[#1F2937] bg-[#0B0F17] p-1"
                  >
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'digits', label: 'Digits' },
                        { id: 'even_odd', label: 'Even / Odd' },
                        { id: 'rise_fall', label: 'Rise / Fall' },
                      ] as const
                    ).map((opt) => {
                      const selected = analysisTriggerMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={isRunning}
                          onClick={() => patchConfig({ analysisTriggerMode: opt.id })}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                            selected
                              ? 'bg-cyan-600 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Trigger Inputs Grid: Digits (Over/Under/Match/Differs) | Even/Odd | Rise/Fall */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {/* Card 1: Digit Barrier Trigger */}
                  <div
                    className={`rounded-lg border p-3.5 space-y-3 ${
                      activeCategory === 'digits'
                        ? 'border-cyan-500/60 bg-cyan-500/5'
                        : 'border-[#1F2937] bg-[#0B0F17]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        Digits (Over / Under / Match / Differs)
                      </span>
                      {activeCategory === 'digits' && (
                        <span className="font-mono text-[10px] font-semibold text-cyan-300">
                          ACTIVE
                        </span>
                      )}
                    </div>

                    {/* Over / Under Consecutive Switch (only for Over / Under) */}
                    <div
                      className={`rounded-lg border p-2.5 space-y-2 transition-colors ${
                        ouActive
                          ? 'border-cyan-500/50 bg-[#111827]'
                          : 'border-[#1F2937] bg-[#111827]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-white">
                              Over / Under Consecutive
                            </span>
                            <span
                              className={`font-mono text-[10px] font-semibold ${
                                ouActive
                                  ? 'text-cyan-300'
                                  : ouEligible
                                  ? 'text-slate-500'
                                  : 'text-slate-600'
                              }`}
                            >
                              {ouActive ? 'ON' : ouEligible ? 'OFF' : 'O/U ONLY'}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-400">
                            {ouEligible
                              ? 'Auto-waits for opposite digits on Over or Under.'
                              : 'Available only for Over & Under contracts.'}
                          </p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={ouActive}
                          aria-label="Toggle Over Under Consecutive"
                          disabled={isRunning || !ouEligible}
                          onClick={() =>
                            patchConfig({
                              analysisOverUnderEnabled: !ouConsecutiveEnabled,
                            })
                          }
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            ouActive
                              ? 'border-cyan-400 bg-cyan-500'
                              : 'border-[#334155] bg-[#1E293B]'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                              ouActive ? 'translate-x-4' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </div>

                      {ouActive && ouPlan && ouPlan.hasBothSides && (
                        <div
                          role="radiogroup"
                          aria-label="Choose Over or Under for consecutive wait"
                          className="grid grid-cols-2 gap-1 rounded-md border border-[#1F2937] bg-[#0B0F17] p-0.5"
                        >
                          {(
                            [
                              { id: 'DIGITOVER', label: 'Over' },
                              { id: 'DIGITUNDER', label: 'Under' },
                            ] as const
                          ).map((side) => {
                            const selected = ouPlan.contractType === side.id;
                            return (
                              <button
                                key={side.id}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                disabled={isRunning}
                                onClick={() =>
                                  patchConfig({ analysisOverUnderSide: side.id })
                                }
                                className={`rounded py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                  selected
                                    ? 'bg-cyan-600 text-white'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {side.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {ouActive && ouPlan ? (
                      <>
                        <div className="space-y-1.5">
                          <label
                            htmlFor="tpt-analysis-ou-count"
                            className="block text-[11px] font-medium text-slate-300"
                          >
                            Consecutive{' '}
                            {ouPlan.contractType === 'DIGITOVER' ? 'Over' : 'Under'}{' '}
                            {ouPlan.barrier} Count
                          </label>
                          <input
                            id="tpt-analysis-ou-count"
                            type="number"
                            min={1}
                            max={20}
                            disabled={isRunning}
                            value={ouCountDraft}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setOuCountDraft(raw);
                              if (raw.trim() === '') return;
                              const val = Number(raw);
                              if (Number.isFinite(val) && val >= 1 && val <= 20) {
                                patchConfig({
                                  analysisOverUnderCount: Math.round(val),
                                });
                              }
                            }}
                            onBlur={() => {
                              const raw = ouCountDraft.trim();
                              const val = raw === '' ? NaN : Number(raw);
                              const clamped = Number.isFinite(val)
                                ? Math.max(1, Math.min(20, Math.round(val)))
                                : ouConsecutiveCount;
                              setOuCountDraft(String(clamped));
                              patchConfig({ analysisOverUnderCount: clamped });
                            }}
                            className="w-full rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-cyan-500 focus:outline-none disabled:opacity-60"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-300">Auto-Wait Digits</span>
                            <span className="font-mono font-semibold text-cyan-300">
                              [{ouPlan.waitDigits.join(', ')}]
                            </span>
                          </div>
                          <div className="grid grid-cols-5 gap-1.5">
                            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
                              const autoSelected = ouPlan.waitDigits.includes(d);
                              return (
                                <div
                                  key={`auto-ou-digit-${d}`}
                                  className={`rounded-md border py-1 text-center font-mono text-xs font-semibold tabular-nums ${
                                    autoSelected
                                      ? 'border-cyan-400 bg-cyan-600/80 text-white'
                                      : 'border-[#1F2937] bg-[#111827] text-slate-600'
                                  }`}
                                >
                                  {d}
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-400">
                          Auto-waits for{' '}
                          <strong className="text-slate-200">
                            {ouConsecutiveCount} consecutive
                          </strong>{' '}
                          ticks in{' '}
                          <strong className="text-cyan-300">
                            {ouPlan.waitDigits.join(', ')}
                          </strong>{' '}
                          ({ouPlan.contractType === 'DIGITOVER' ? 'Over' : 'Under'}{' '}
                          {ouPlan.barrier}), then trades until TP.
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="space-y-1.5">
                          <label
                            htmlFor="tpt-analysis-wait-digits"
                            className="block text-[11px] font-medium text-slate-300"
                          >
                            Wait for Digit(s) to Appear (0–9)
                          </label>
                          <input
                            id="tpt-analysis-wait-digits"
                            type="text"
                            disabled={isRunning}
                            placeholder="e.g. 0, 1"
                            value={waitDigitsDraft}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setWaitDigitsDraft(raw);
                              const parsed = parseTpTWaitDigitsInput(raw);
                              patchConfig({ analysisWaitDigits: parsed });
                            }}
                            onBlur={() => {
                              const parsed = parseTpTWaitDigitsInput(waitDigitsDraft);
                              setWaitDigitsDraft(parsed.join(', '));
                              patchConfig({ analysisWaitDigits: parsed });
                            }}
                            className="w-full rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 font-mono text-xs text-white focus:border-cyan-500 focus:outline-none disabled:opacity-60"
                          />
                        </div>

                        <div className="grid grid-cols-5 gap-1.5">
                          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
                            const active = waitDigits.includes(d);
                            return (
                              <button
                                key={`wait-digit-${d}`}
                                type="button"
                                disabled={isRunning}
                                aria-pressed={active}
                                aria-label={`Wait for digit ${d}`}
                                onClick={() => {
                                  const next = active
                                    ? waitDigits.filter((x) => x !== d)
                                    : [...waitDigits, d].sort((a, b) => a - b);
                                  setWaitDigitsDraft(next.join(', '));
                                  patchConfig({ analysisWaitDigits: next });
                                }}
                                className={`rounded-md border py-1 font-mono text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 ${
                                  active
                                    ? 'border-cyan-400 bg-cyan-600 text-white'
                                    : 'border-[#1F2937] bg-[#111827] text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                {d}
                              </button>
                            );
                          })}
                        </div>

                        <p className="text-[11px] text-slate-400">
                          Starts immediate trades until TP when{' '}
                          <strong className="text-slate-200">
                            {waitDigits.length > 0 ? waitDigits.join(', ') : 'none selected'}
                          </strong>{' '}
                          appears.
                        </p>
                      </>
                    )}
                  </div>

                  {/* Card 2: Even / Odd Consecutive Trigger */}
                  <div
                    className={`rounded-lg border p-3.5 space-y-3 ${
                      activeCategory === 'even_odd'
                        ? 'border-cyan-500/60 bg-cyan-500/5'
                        : 'border-[#1F2937] bg-[#0B0F17]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        Even / Odd Trigger
                      </span>
                      {activeCategory === 'even_odd' && (
                        <span className="font-mono text-[10px] font-semibold text-cyan-300">
                          ACTIVE
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium text-slate-300">
                        Target to Count
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="Choose Even or Odd to count"
                        className="grid grid-cols-2 gap-1 rounded-lg border border-[#1F2937] bg-[#111827] p-1"
                      >
                        {(['EVEN', 'ODD'] as const).map((side) => {
                          const selected = eoTarget === side;
                          return (
                            <button
                              key={side}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={isRunning}
                              onClick={() => patchConfig({ analysisEvenOddTarget: side })}
                              className={`rounded-md py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                                selected
                                  ? 'bg-cyan-600 text-white'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {side === 'EVEN' ? 'Even' : 'Odd'}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="tpt-analysis-eo-count"
                        className="block text-[11px] font-medium text-slate-300"
                      >
                        Consecutive {eoTarget === 'EVEN' ? 'Even' : 'Odd'} Count
                      </label>
                      <input
                        id="tpt-analysis-eo-count"
                        type="number"
                        min={1}
                        max={20}
                        disabled={isRunning}
                        value={eoCountDraft}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setEoCountDraft(raw);
                          if (raw.trim() === '') return;
                          const val = Number(raw);
                          if (Number.isFinite(val) && val >= 1 && val <= 20) {
                            patchConfig({ analysisEvenOddCount: Math.round(val) });
                          }
                        }}
                        onBlur={() => {
                          const raw = eoCountDraft.trim();
                          const val = raw === '' ? NaN : Number(raw);
                          const clamped = Number.isFinite(val)
                            ? Math.max(1, Math.min(20, Math.round(val)))
                            : eoCount;
                          setEoCountDraft(String(clamped));
                          patchConfig({ analysisEvenOddCount: clamped });
                        }}
                        className="w-full rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-cyan-500 focus:outline-none disabled:opacity-60"
                      />
                    </div>

                    <p className="text-[11px] text-slate-400">
                      Starts immediate trades until TP after{' '}
                      <strong className="text-slate-200">
                        {eoCount} consecutive {eoTarget}
                      </strong>{' '}
                      ticks.
                    </p>
                  </div>

                  {/* Card 3: Rise / Fall Consecutive Trigger */}
                  <div
                    className={`rounded-lg border p-3.5 space-y-3 ${
                      activeCategory === 'rise_fall'
                        ? 'border-cyan-500/60 bg-cyan-500/5'
                        : 'border-[#1F2937] bg-[#0B0F17]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        Rise / Fall Trigger
                      </span>
                      {activeCategory === 'rise_fall' && (
                        <span className="font-mono text-[10px] font-semibold text-cyan-300">
                          ACTIVE
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium text-slate-300">
                        Direction to Count
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="Choose Rise or Fall to count"
                        className="grid grid-cols-2 gap-1 rounded-lg border border-[#1F2937] bg-[#111827] p-1"
                      >
                        {(['RISE', 'FALL'] as const).map((dir) => {
                          const selected = rfTarget === dir;
                          return (
                            <button
                              key={dir}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={isRunning}
                              onClick={() => patchConfig({ analysisRiseFallTarget: dir })}
                              className={`rounded-md py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                                selected
                                  ? 'bg-cyan-600 text-white'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {dir === 'RISE' ? 'Rise' : 'Fall'}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="tpt-analysis-rf-count"
                        className="block text-[11px] font-medium text-slate-300"
                      >
                        Consecutive {rfTarget === 'RISE' ? 'Rise' : 'Fall'} Count
                      </label>
                      <input
                        id="tpt-analysis-rf-count"
                        type="number"
                        min={1}
                        max={20}
                        disabled={isRunning}
                        value={rfCountDraft}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setRfCountDraft(raw);
                          if (raw.trim() === '') return;
                          const val = Number(raw);
                          if (Number.isFinite(val) && val >= 1 && val <= 20) {
                            patchConfig({ analysisRiseFallCount: Math.round(val) });
                          }
                        }}
                        onBlur={() => {
                          const raw = rfCountDraft.trim();
                          const val = raw === '' ? NaN : Number(raw);
                          const clamped = Number.isFinite(val)
                            ? Math.max(1, Math.min(20, Math.round(val)))
                            : rfCount;
                          setRfCountDraft(String(clamped));
                          patchConfig({ analysisRiseFallCount: clamped });
                        }}
                        className="w-full rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-cyan-500 focus:outline-none disabled:opacity-60"
                      />
                    </div>

                    <p className="text-[11px] text-slate-400">
                      Starts immediate trades until TP after{' '}
                      <strong className="text-slate-200">
                        {rfCount} consecutive {rfTarget}
                      </strong>{' '}
                      ticks.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </section>
        );
      })()}

      {/* Trading Parameters */}
      <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white">Trading Parameters</h2>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
            {isDualSync ? (
              <span>
                Dual Sync:{' '}
                <span className="text-blue-300 font-medium">
                  {dualLegsPlan[0].label} &amp; {dualLegsPlan[1].label}
                </span>
              </span>
            ) : (
              <>
                <span>
                  {state.inRecovery ? 'Recovery Active: ' : 'Active Contract: '}
                  <span
                    className={`font-medium ${
                      state.inRecovery ? 'text-amber-300' : 'text-slate-200'
                    }`}
                  >
                    {CONTRACT_LABEL_MAP[effectiveContract] ?? effectiveContract}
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
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Trading Mode + Contract Grid + Digit Selectors + Recovery Contract Type */}
          <div className="lg:col-span-7 space-y-4">
            {/* Trading Mode Selector */}
            <div className="space-y-3">
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-300">Trading Mode</span>
                <div
                  role="tablist"
                  aria-label="Trading Mode"
                  className="grid grid-cols-3 gap-1 rounded-lg border border-[#1F2937] bg-[#0B0F17] p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tradingMode === 'single'}
                    disabled={isRunning}
                    onClick={() => handleModeSwitch('single')}
                    className={`rounded-md px-2 py-2 text-xs font-medium transition-colors text-center leading-tight disabled:opacity-50 ${
                      tradingMode === 'single'
                        ? 'bg-[#1F2937] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Single Type
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tradingMode === 'hybrid'}
                    disabled={isRunning}
                    onClick={() => handleModeSwitch('hybrid')}
                    className={`rounded-md px-2 py-2 text-xs font-medium transition-colors text-center leading-tight disabled:opacity-50 ${
                      tradingMode === 'hybrid'
                        ? 'bg-[#1F2937] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Hybrid Rotation
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tradingMode === 'dual_sync'}
                    disabled={isRunning}
                    onClick={() => handleModeSwitch('dual_sync')}
                    className={`rounded-md px-2 py-2 text-xs font-medium transition-colors text-center leading-tight disabled:opacity-50 ${
                      tradingMode === 'dual_sync'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Dual Synchronization
                  </button>
                </div>
              </div>

              {tradingMode === 'single' ? (
                <div className="grid grid-cols-2 gap-2">
                  {TPT_UI_CONTRACT_OPTIONS.map((opt) => {
                    const active = config.contractType === opt.value;
                    const isAccuBtn = opt.value === 'ACCU';
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={isRunning}
                        aria-pressed={active}
                        onClick={() => handleSelectSingleContract(opt.value)}
                        className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap truncate touch-manipulation disabled:opacity-45 disabled:cursor-not-allowed ${
                          isAccuBtn ? 'col-span-2' : ''
                        } ${
                          active
                            ? 'border-blue-500 bg-blue-600/15 text-white'
                            : 'border-[#1F2937] bg-[#0B0F17] text-slate-300 hover:border-slate-700 hover:text-white'
                        }`}
                      >
                        <ContractIcon type={opt.shortLabel} className="w-5 h-5 shrink-0" />
                        <span className="truncate">{opt.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              ) : tradingMode === 'hybrid' ? (
                <div className="space-y-2.5">
                  <p className="text-[11px] text-slate-400">
                    Rotates to the next contract type after each real loss; stays on win.
                  </p>
                  <div className="space-y-1.5">
                    {hybridTypes.map((ct, idx) => {
                      const shortLabel = TPT_CONTRACT_SHORT_LABELS[ct] ?? ct;
                      const isActiveSlot = isRunning && (state.hybridIndex ?? 0) === idx;
                      return (
                        <div
                          key={`${ct}-${idx}`}
                          className={`flex items-center justify-between rounded-lg border px-3 py-1.5 ${
                            isActiveSlot
                              ? 'border-blue-500 bg-blue-600/15'
                              : 'border-[#1F2937] bg-[#0B0F17]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-slate-500">
                              {idx + 1}.
                            </span>
                            <ContractIcon type={shortLabel} className="w-4 h-4 shrink-0" />
                            <span className="text-xs font-medium text-white">{shortLabel}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isRunning || idx === 0}
                              onClick={() => moveHybridIndex(idx, -1)}
                              aria-label={`Move ${shortLabel} up`}
                              className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isRunning || idx === hybridTypes.length - 1}
                              onClick={() => moveHybridIndex(idx, 1)}
                              aria-label={`Move ${shortLabel} down`}
                              className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isRunning || hybridTypes.length <= 2}
                              onClick={() => removeHybridIndex(idx)}
                              aria-label={`Remove ${shortLabel}`}
                              className="p-1 text-slate-400 hover:text-red-400 disabled:opacity-30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <select
                      aria-label="Add contract to hybrid rotation"
                      value={hybridAddType}
                      disabled={isRunning}
                      onChange={(e) => setHybridAddType(e.target.value as TpTContractType)}
                      className="flex-1 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                    >
                      {TPT_UI_CONTRACT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.shortLabel}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={addHybridType}
                      className="flex items-center gap-1 rounded-lg border border-[#1F2937] bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-700 disabled:opacity-40"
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
                    Opens both 1-tick sides together every tick. If one side loses, Martingale scales only on the losing side while the winning side resets to base.
                  </p>

                  <div className="space-y-1.5">
                    {TPT_DUAL_SYNC_PAIRS.map((pair) => {
                      const selected = activeDualPair.id === pair.id;
                      return (
                        <button
                          key={pair.id}
                          type="button"
                          disabled={isRunning}
                          aria-pressed={selected}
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

                  {isRunning && state.dualSyncLegStakes && state.dualSyncLegLosses && (
                    <div className="rounded-md border border-[#1F2937] bg-[#0B0F17] px-3 py-2 space-y-1">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                        Active Per-Leg Stakes
                      </div>
                      <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
                        <div className="flex items-center justify-between rounded bg-[#111827] px-2 py-1">
                          <span className="text-slate-300">{dualLegsPlan[0].label}</span>
                          <span className="text-white font-semibold">
                            {state.dualSyncLegStakes[0].toFixed(2)}{' '}
                            <span className="text-blue-300">M{state.dualSyncLegLosses[0]}</span>
                          </span>
                        </div>
                        <div className="flex items-center justify-between rounded bg-[#111827] px-2 py-1">
                          <span className="text-slate-300">{dualLegsPlan[1].label}</span>
                          <span className="text-white font-semibold">
                            {state.dualSyncLegStakes[1].toFixed(2)}{' '}
                            <span className="text-blue-300">M{state.dualSyncLegLosses[1]}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Dynamic Digit Pickers (for Single/Hybrid digit contracts or Dual Over/Under) */}
            {(selectedDigitContracts.length > 0 || hasDualOu) && (
              <div className="space-y-3 border-t border-[#1F2937] pt-4">
                {selectedDigitContracts.map((dt) => {
                  const shortLabel = TPT_CONTRACT_SHORT_LABELS[dt];
                  const currentDigit = digitsMap[dt];
                  return (
                    <div key={dt}>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-medium text-slate-300">
                          {shortLabel} Prediction Digit{' '}
                          <span className="font-mono text-blue-400">
                            {currentDigit === null || currentDigit === undefined
                              ? '(Random)'
                              : `(${currentDigit})`}
                          </span>
                        </span>
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() => {
                            const nextVal =
                              currentDigit === null ? TPT_VALID_DIGITS[dt][0] : null;
                            patchConfig({
                              digits: { ...digitsMap, [dt]: nextVal },
                              ...(dt === config.contractType && nextVal !== null
                                ? { prediction: nextVal }
                                : {}),
                            });
                          }}
                          className={`text-[11px] font-medium disabled:opacity-40 ${
                            currentDigit === null
                              ? 'text-blue-400'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {currentDigit === null ? 'Random each trade (active)' : 'Use random'}
                        </button>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {TPT_VALID_DIGITS[dt].map((d) => {
                          const active = currentDigit === d;
                          return (
                            <button
                              key={d}
                              type="button"
                              disabled={isRunning}
                              aria-pressed={active}
                              aria-label={`${shortLabel} digit ${d}`}
                              onClick={() =>
                                patchConfig({
                                  digits: { ...digitsMap, [dt]: d },
                                  ...(dt === config.contractType ? { prediction: d } : {}),
                                })
                              }
                              className={`rounded-md border py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 ${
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
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        Dual Over / Under Side Predictions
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
                              patchConfig({
                                dualOuPredictions: { ...DEFAULT_DUAL_OU_PREDICTIONS },
                              })
                            }
                            className="text-[10px] font-medium text-slate-400 hover:text-white disabled:opacity-40"
                          >
                            Reset 5/4
                          </button>
                        )}
                      </div>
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
                              key={`tpt-dual-over-${d}`}
                              type="button"
                              disabled={isRunning}
                              aria-pressed={active}
                              aria-label={`Dual Over digit ${d}`}
                              onClick={() =>
                                patchConfig({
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
                              key={`tpt-dual-under-${d}`}
                              type="button"
                              disabled={isRunning}
                              aria-pressed={active}
                              aria-label={`Dual Under digit ${d}`}
                              onClick={() =>
                                patchConfig({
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
              </div>
            )}

            {/* Accumulator Settings Panel */}
            {accuActive && (
              <div className="rounded-lg border border-blue-500/40 bg-blue-500/5 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ContractIcon type="Accumulator" className="w-4 h-4 shrink-0" />
                    <span className="text-xs font-semibold text-white">
                      Accumulator Settings
                    </span>
                  </div>
                  <span className="font-mono text-[10px] font-semibold text-blue-300">
                    Multi-Market Rotation (1 per symbol)
                  </span>
                </div>

                <p className="text-[11px] text-slate-400 leading-snug">
                  Deriv permits at most 1 open Accumulator contract per market. TpT rotates across your Rotation Markets pool automatically ($1.00 min stake).
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-slate-300">
                      Growth Rate
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Accumulator Growth Rate"
                      className="grid grid-cols-5 gap-1"
                    >
                      {[0.01, 0.02, 0.03, 0.04, 0.05].map((rate) => {
                        const selected =
                          Math.round((config.accumulatorGrowthRate ?? 0.02) * 100) ===
                          Math.round(rate * 100);
                        return (
                          <button
                            key={rate}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            disabled={isRunning}
                            onClick={() => patchConfig({ accumulatorGrowthRate: rate })}
                            className={`rounded-md border py-1.5 font-mono text-xs font-semibold transition-colors disabled:opacity-50 ${
                              selected
                                ? 'border-blue-500 bg-blue-600 text-white'
                                : 'border-[#1F2937] bg-[#0B0F17] text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            {Math.round(rate * 100)}%
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="tpt-accu-tp"
                      className="block text-[11px] font-medium text-slate-300"
                    >
                      Limit Order Take Profit ($)
                    </label>
                    <input
                      id="tpt-accu-tp"
                      type="number"
                      step="0.1"
                      min={0.01}
                      disabled={isRunning}
                      value={accuTpDraft}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setAccuTpDraft(raw);
                        if (raw.trim() === '') return;
                        const val = Number(raw);
                        if (Number.isFinite(val) && val >= 0.01) {
                          patchConfig({ accumulatorTakeProfit: val });
                        }
                      }}
                      onBlur={() => {
                        const raw = accuTpDraft.trim();
                        const val = raw === '' ? NaN : Number(raw);
                        const clamped = Number.isFinite(val)
                          ? Math.max(0.01, val)
                          : config.accumulatorTakeProfit ?? 1;
                        setAccuTpDraft(String(clamped));
                        patchConfig({ accumulatorTakeProfit: clamped });
                      }}
                      className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-blue-500 focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Recovery Contract Type Section (hidden in Dual Sync) */}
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
                      {state.inRecovery && recoveryEnabled && (
                        <span className="font-mono text-[10px] font-semibold text-emerald-400">
                          Active: {TPT_CONTRACT_SHORT_LABELS[recoveryContract]}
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
                    onClick={() => patchConfig({ recoveryEnabled: !recoveryEnabled })}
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
                      <div className="grid grid-cols-2 gap-2">
                        {TPT_UI_CONTRACT_OPTIONS.map((opt) => {
                          const active = recoveryContract === opt.value;
                          const isAccuBtn = opt.value === 'ACCU';
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              disabled={isRunning}
                              aria-pressed={active}
                              onClick={() => patchConfig({ recoveryContractType: opt.value })}
                              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap truncate touch-manipulation disabled:opacity-45 ${
                                isAccuBtn ? 'col-span-2' : ''
                              } ${
                                active
                                  ? 'border-amber-500 bg-amber-500/15 text-white'
                                  : 'border-[#1F2937] bg-[#111827] text-slate-300 hover:border-slate-700 hover:text-white'
                              }`}
                            >
                              <ContractIcon type={opt.shortLabel} className="w-4 h-4 shrink-0" />
                              <span className="truncate">{opt.shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {recoveryIsDigit &&
                      (() => {
                        const dt = recoveryContract as TpTDigitBarrierContract;
                        const shortLabel = TPT_CONTRACT_SHORT_LABELS[dt];
                        const currentRecDigit = recoveryDigitsMap[dt];
                        return (
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-medium text-slate-300">
                                Recovery {shortLabel} Digit{' '}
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
                                  patchConfig({
                                    recoveryDigits: {
                                      ...recoveryDigitsMap,
                                      [dt]:
                                        currentRecDigit === null
                                          ? TPT_VALID_DIGITS[dt][0]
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
                              {TPT_VALID_DIGITS[dt].map((d) => {
                                const active = currentRecDigit === d;
                                return (
                                  <button
                                    key={d}
                                    type="button"
                                    disabled={isRunning}
                                    aria-pressed={active}
                                    aria-label={`Recovery ${shortLabel} digit ${d}`}
                                    onClick={() =>
                                      patchConfig({
                                        recoveryDigits: { ...recoveryDigitsMap, [dt]: d },
                                      })
                                    }
                                    className={`rounded-md border py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 ${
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
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column: Duration, Stake, TP/SL & Execution Toggles */}
          <div className="lg:col-span-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                  value={isSingleAccu ? 'Until Limit TP / Barrier' : '1 Tick (Fixed)'}
                  aria-label="Duration"
                  className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17]/70 px-3 py-2 font-mono text-sm text-slate-300 tabular-nums cursor-default focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="tpt-stake"
                  className="block text-xs font-medium text-slate-300"
                >
                  {isDualSync
                    ? 'Stake per Leg ($)'
                    : isSingleAccu
                    ? 'Stake ($1.00 min)'
                    : 'Stake ($)'}
                </label>
                <input
                  id="tpt-stake"
                  type="number"
                  step="0.01"
                  min={minStake}
                  disabled={isRunning}
                  value={stakeDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setStakeDraft(raw);
                    if (raw.trim() === '') return;
                    const val = Number(raw);
                    if (Number.isFinite(val) && val >= minStake) {
                      patchConfig({ stake: val });
                    }
                  }}
                  onBlur={() => {
                    const raw = stakeDraft.trim();
                    const val = raw === '' ? NaN : Number(raw);
                    const clamped = Number.isFinite(val)
                      ? Math.max(minStake, val)
                      : Math.max(minStake, config.stake);
                    setStakeDraft(String(clamped));
                    patchConfig({ stake: clamped });
                  }}
                  className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none disabled:opacity-60"
                />
              </div>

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
                  disabled={isRunning}
                  value={tpDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setTpDraft(raw);
                    if (raw.trim() === '') return;
                    const val = Number(raw);
                    if (Number.isFinite(val) && val >= 0) {
                      patchConfig({ takeProfit: val });
                    }
                  }}
                  onBlur={() => {
                    const raw = tpDraft.trim();
                    const val = raw === '' ? NaN : Number(raw);
                    const clamped = Number.isFinite(val) ? Math.max(0, val) : config.takeProfit;
                    setTpDraft(String(clamped));
                    patchConfig({ takeProfit: clamped });
                  }}
                  className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none disabled:opacity-60"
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
                  disabled={isRunning}
                  value={slDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setSlDraft(raw);
                    if (raw.trim() === '') return;
                    const val = Number(raw);
                    if (Number.isFinite(val) && val >= 0) {
                      patchConfig({ stopLoss: val });
                    }
                  }}
                  onBlur={() => {
                    const raw = slDraft.trim();
                    const val = raw === '' ? NaN : Number(raw);
                    const clamped = Number.isFinite(val) ? Math.max(0, val) : config.stopLoss;
                    setSlDraft(String(clamped));
                    patchConfig({ stopLoss: clamped });
                  }}
                  className="w-full rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            <div className="rounded-lg border border-[#1F2937] bg-[#0B0F17] p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="block text-xs font-medium text-slate-200">Use Zigzag</span>
                  <span className="text-[11px] text-slate-500">
                    {isSingleAccu
                      ? 'Not applicable to Accumulator.'
                      : tradingMode !== 'single'
                      ? 'Only active in Single Type mode.'
                      : 'Alternates paired contracts every tick.'}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="Use Zigzag"
                  aria-checked={config.useZigzag}
                  disabled={isRunning || tradingMode !== 'single' || isSingleAccu}
                  onClick={() => patchConfig({ useZigzag: !config.useZigzag })}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40 ${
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

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#1F2937]">
                <div className="min-w-0">
                  <span className="block text-xs font-medium text-slate-200">
                    Alternate on Loss
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {recoveryEnabled && !isDualSync
                      ? 'Overridden by Recovery Contract Type.'
                      : tradingMode !== 'single'
                      ? 'Only active in Single Type mode.'
                      : 'Flips opposite contract on loss.'}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="Alternate on Loss"
                  aria-checked={config.alternateOnLoss}
                  disabled={isRunning || tradingMode !== 'single' || recoveryEnabled}
                  onClick={() => patchConfig({ alternateOnLoss: !config.alternateOnLoss })}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40 ${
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

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#1F2937]">
                <div className="min-w-0">
                  <span className="block text-xs font-medium text-slate-200">
                    Use Martingale
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {isDualSync
                      ? 'Scales stake independently on the losing leg.'
                      : 'Multiplies stake on loss; resets to base on win.'}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="Use Martingale"
                  aria-checked={config.useMartingale}
                  disabled={isRunning}
                  onClick={() => patchConfig({ useMartingale: !config.useMartingale })}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40 ${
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

              {martingaleVisible && (
                <div className="space-y-1.5 pt-2 border-t border-[#1F2937]">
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
                    disabled={isRunning}
                    value={martDraft}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setMartDraft(raw);
                      if (raw.trim() === '') return;
                      const val = Number(raw);
                      if (Number.isFinite(val) && val >= 1.1) {
                        patchConfig({ martingaleValue: val });
                      }
                    }}
                    onBlur={() => {
                      const raw = martDraft.trim();
                      const val = raw === '' ? NaN : Number(raw);
                      const clamped = Number.isFinite(val)
                        ? Math.max(1.1, val)
                        : config.martingaleValue;
                      setMartDraft(String(clamped));
                      patchConfig({ martingaleValue: clamped });
                    }}
                    className="w-full rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none disabled:opacity-60"
                  />
                </div>
              )}

              {/* Continuous real trades on loss until win */}
              <div className="pt-2.5 border-t border-[#1F2937]">
                <label className="flex items-start justify-between gap-3 cursor-pointer select-none">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      id="tpt-continuous-loss-recovery"
                      type="checkbox"
                      checked={Boolean(config.continuousRealOnLoss)}
                      onChange={(e) =>
                        patchConfig({ continuousRealOnLoss: e.target.checked })
                      }
                      className="mt-0.5 h-4 w-4 rounded border-[#334155] bg-[#111827] text-amber-500 focus:ring-2 focus:ring-amber-500/40 shrink-0 cursor-pointer"
                    />
                    <div className="min-w-0 space-y-1">
                      <span className="block text-xs font-semibold text-white">
                        Continuous real trades on loss until win
                      </span>
                      <span className="block text-[11px] leading-snug text-slate-400">
                        When a real trade loses, immediately keep placing real recovery trades with Martingale on the same market until a win occurs (or TP/SL is hit).
                      </span>
                      {state.continuousLossLockedMarket && (
                        <span className="block font-mono text-[10px] font-semibold text-amber-300">
                          Locked recovery market: {state.continuousLossLockedMarket}
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`mt-1 shrink-0 rounded border px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider ${
                      config.continuousRealOnLoss
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-[#1F2937] bg-[#111827] text-slate-400'
                    }`}
                  >
                    {config.continuousRealOnLoss ? 'ON' : 'OFF'}
                  </span>
                </label>
              </div>
              {/* Virtual Loss Filter */}
              <div className="pt-2.5 border-t border-[#1F2937] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-white">
                        Virtual Loss Filter
                      </span>
                      <span
                        className={`font-mono text-[10px] font-bold ${
                          config.virtualEnabled ? 'text-amber-300' : 'text-slate-500'
                        }`}
                      >
                        {config.virtualEnabled ? 'ON' : 'OFF'}
                      </span>
                      {isRunning && config.virtualEnabled && (
                        <span
                          className={`font-mono text-[10px] font-semibold ${
                            state.inRealPhase ? 'text-emerald-400' : 'text-amber-300'
                          }`}
                        >
                          ·{' '}
                          {state.inRealPhase
                            ? 'REAL ACTIVE'
                            : `Virtual ${state.virtualLossesStreak ?? 0}/${
                                config.virtualLossTarget ?? 1
                              }L`}
                        </span>
                      )}
                    </div>
                    <span className="block text-[11px] text-slate-400 leading-snug">
                      Runs demo/virtual trades first until target consecutive losses occur, then switches to real.
                    </span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-label="Toggle Virtual Loss Filter"
                    aria-checked={Boolean(config.virtualEnabled)}
                    disabled={isRunning}
                    onClick={() =>
                      patchConfig({ virtualEnabled: !config.virtualEnabled })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-40 ${
                      config.virtualEnabled
                        ? 'border-amber-400 bg-amber-500'
                        : 'border-[#334155] bg-[#1E293B]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        config.virtualEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {config.virtualEnabled && (
                  <div className="rounded-lg border border-amber-500/35 bg-amber-500/5 p-3 space-y-2.5">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="tpt-virtual-loss-target"
                        className="block text-[11px] font-medium text-slate-300"
                      >
                        Consecutive Virtual Losses Before Real Trade
                      </label>
                      <input
                        id="tpt-virtual-loss-target"
                        type="number"
                        min={1}
                        max={50}
                        disabled={isRunning}
                        value={vneedDraft}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setVneedDraft(raw);
                          if (raw.trim() === '') return;
                          const val = Number(raw);
                          if (Number.isFinite(val) && val >= 1 && val <= 50) {
                            patchConfig({ virtualLossTarget: Math.round(val) });
                          }
                        }}
                        onBlur={() => {
                          const raw = vneedDraft.trim();
                          const val = raw === '' ? NaN : Number(raw);
                          const clamped = Number.isFinite(val)
                            ? Math.max(1, Math.min(50, Math.round(val)))
                            : config.virtualLossTarget ?? 1;
                          setVneedDraft(String(clamped));
                          patchConfig({ virtualLossTarget: clamped });
                        }}
                        className="w-full rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 font-mono text-xs text-white tabular-nums focus:border-amber-500 focus:outline-none disabled:opacity-60"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#1F2937] text-[11px]">
                      {state.hasVirtualToken || hasVirtualToken ? (
                        <span className="font-mono text-emerald-400">
                          Virtual Account:{' '}
                          {state.virtualLoginId ?? virtualAccount?.loginId ?? 'Connected'} ·{' '}
                          {Number(
                            state.virtualBalance ?? virtualAccount?.balance ?? 0
                          ).toFixed(2)}{' '}
                          {state.virtualCurrency ?? virtualAccount?.currency ?? 'USD'}
                        </span>
                      ) : (
                        <>
                          <span className="text-slate-400">
                            Live-Tick Simulation Fallback
                          </span>
                          <button
                            type="button"
                            onClick={onOpenHostTokenModal}
                            className="font-medium text-amber-300 hover:text-amber-200 underline underline-offset-2"
                          >
                            Connect Virtual Token
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Scheduled Auto-Start (Cloud 24/7) & Auto Reset & Start After Take Profit */}
      <section
        aria-label="Scheduled Auto-Start and Auto Reset Controls"
        className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start"
      >
        {/* Left: Cloud Scheduled Auto-Start */}
        <div className="space-y-2">
          <AutoBotAlarmScheduler
            alarms={alarmsList}
            isAlarmSchedulerEnabled={Boolean(config.isAlarmSchedulerEnabled)}
            setIsAlarmSchedulerEnabled={handleSetAlarmSchedulerEnabled}
            newAlarmTime={newAlarmTime}
            setNewAlarmTime={setNewAlarmTime}
            newAlarmLabel={newAlarmLabel}
            setNewAlarmLabel={setNewAlarmLabel}
            newAlarmDays={newAlarmDays}
            setNewAlarmDays={setNewAlarmDays}
            currentTimeStr={currentTimeStr}
            handleAddAlarm={handleAddAlarm}
            handleToggleAlarm={handleToggleAlarm}
            handleDeleteAlarm={handleDeleteAlarm}
            notify={() => {}}
          />
          <p className="px-1 text-[11px] text-slate-400">
            Alarms run 24/7 on the cloud server using your local time, even when this page is closed.
          </p>
        </div>

        {/* Right: Auto Reset & Start After Take Profit */}
        <div
          className={`rounded-xl border p-5 space-y-4 transition-colors ${
            config.autoRestartAfterTp
              ? 'border-emerald-500/50 bg-[#111827]'
              : 'border-[#1F2937] bg-[#111827]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <button
                type="button"
                onClick={handleResetSession}
                disabled={isRunning || busyAction !== null}
                title="Reset session counters"
                aria-label="Reset session counters"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#1F2937] bg-[#0B0F17] text-slate-300 transition-colors hover:border-slate-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-white">
                    Auto Reset &amp; Start After Take Profit
                  </h3>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider ${
                      config.autoRestartAfterTp
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/40'
                        : 'bg-[#1F2937] text-slate-400'
                    }`}
                  >
                    {config.autoRestartAfterTp ? 'ON' : 'OFF'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  When Take Profit is hit, automatically click reset (↻) &amp; auto-restart until the Auto Start Overall Take Profit Limit is reached
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(config.autoRestartAfterTp)}
              aria-label="Toggle Auto Reset and Start After Take Profit"
              onClick={() =>
                patchConfig({ autoRestartAfterTp: !config.autoRestartAfterTp })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                config.autoRestartAfterTp
                  ? 'border-emerald-400 bg-emerald-500'
                  : 'border-[#334155] bg-[#1E293B]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  config.autoRestartAfterTp ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="space-y-3 border-t border-[#1F2937] pt-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Target className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>Auto Start Overall Take Profit Limit ($ USD):</span>
            </div>

            <div className="text-xs font-semibold text-white tabular-nums">
              Current Session:{' '}
              <span
                data-testid="tpt-cumulative-pl"
                className={`font-mono ${
                  cumulativeProfitLoss < 0 ? 'text-[#ff444f]' : 'text-[#00a79e]'
                }`}
              >
                {cumulativeProfitLoss >= 0 ? '+' : '-'}$
                {Math.abs(cumulativeProfitLoss).toFixed(2)}
              </span>{' '}
              <span className="font-mono text-slate-300">
                / ${overallTpLimit.toFixed(2)} USD
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex items-center rounded-lg border border-[#1F2937] bg-[#0B0F17] px-3 py-1.5 focus-within:border-emerald-500">
                <span className="font-mono text-xs text-slate-400 mr-1.5">$</span>
                <input
                  id="tpt-overall-tp-limit"
                  type="number"
                  min={1}
                  step="1"
                  aria-label="Auto Start Overall Take Profit Limit ($ USD)"
                  value={overallTpDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setOverallTpDraft(raw);
                    if (raw.trim() === '') return;
                    const val = Number(raw);
                    if (Number.isFinite(val) && val >= 1) {
                      patchConfig({ autoRestartMaxTp: val });
                    }
                  }}
                  onBlur={() => {
                    const raw = overallTpDraft.trim();
                    const val = raw === '' ? NaN : Number(raw);
                    const clamped = Number.isFinite(val)
                      ? Math.max(1, val)
                      : overallTpLimit;
                    setOverallTpDraft(String(clamped));
                    patchConfig({ autoRestartMaxTp: clamped });
                  }}
                  className="w-20 bg-transparent font-mono text-sm font-semibold text-emerald-400 tabular-nums focus:outline-none"
                />
              </div>

              {[20, 50, 100, 200].map((preset) => {
                const isSelected = Math.abs(overallTpLimit - preset) < 0.01;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setOverallTpDraft(String(preset));
                      patchConfig({ autoRestartMaxTp: preset });
                    }}
                    className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400'
                        : 'border-[#1F2937] bg-[#0B0F17] text-slate-300 hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    +${preset}
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] leading-snug text-slate-400 tabular-nums">
              When total session profit hits{' '}
              <span className="font-mono text-slate-200">
                +${overallTpLimit.toFixed(2)} USD
              </span>
              , the Auto Start switch turns OFF automatically and the bot stops.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
