import React, { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TopNav, NavTab } from './components/TopNav';
import { TokenModal } from './components/TokenModal';
import { TickChart } from './components/TickChart';
import { StrategyConfigPanel } from './components/StrategyConfigPanel';
import { TradeLedgerTable } from './components/TradeLedgerTable';
import { StrategiesView } from './components/StrategiesView';
import { RunPanel } from './components/RunPanel';
import type { MtClosedTrade } from './pages/MetaTraderPage';
import { useDerivPublicTicks } from './lib/useDerivPublicTicks';
import { resolveDualHlBarriers } from './lib/dualHlBarriers';
import { getInitialStakeForSettings } from './lib/fixedMartingale';

const AutoBotPage = lazy(() =>
  import('./pages/AutoBotPage').then((m) => ({ default: m.AutoBotPage }))
);
const AnalysisPage = lazy(() =>
  import('./pages/AnalysisPage').then((m) => ({ default: m.AnalysisPage }))
);
const BotBuilderPage = lazy(() =>
  import('./pages/BotBuilderPage').then((m) => ({ default: m.BotBuilderPage }))
);
const ReadyBotsPage = lazy(() =>
  import('./pages/ReadyBotsPage').then((m) => ({ default: m.ReadyBotsPage }))
);
const MetaTraderPage = lazy(() =>
  import('./pages/MetaTraderPage').then((m) => ({ default: m.MetaTraderPage }))
);
const TpTPage = lazy(() =>
  import('./pages/TpTPage').then((m) => ({ default: m.TpTPage }))
);
const AiClPage = lazy(() =>
  import('./pages/AiClPage').then((m) => ({ default: m.AiClPage }))
);
import {
  AccountInfo,
  ActiveTrade,
  AppSnapshot,
  BotSettings,
  DEFAULT_SETTINGS,
  LogEntry,
  OpenPosition,
  SavedStrategy,
  SessionStats,
  TickPoint,
  TradeRecord,
  VirtualAccountInfo,
} from './types';
import {
  DEFAULT_TPT_CONFIG,
  sanitizeTpTConfig,
  type TpTSnapshot,
} from './lib/tptEngineLogic';
import { resolveTpTPreferredConfigForRunPanel } from './lib/tptCloudState';
import { mapTpTSnapshotToRunPanelData } from './lib/tptRunPanelAdapter';
import type { AiClSnapshot } from './lib/aiclEngineLogic';
import type { CloudBotsSnapshot } from './types/cloudBots';

type TerminalSubTab = 'terminal' | 'strategies' | 'ledger';

const INITIAL_SESSION: SessionStats = {
  status: 'idle',
  contractStage: 'NOT_RUNNING',
  realTrades: 0,
  realWins: 0,
  realLosses: 0,
  virtualTrades: 0,
  virtualWins: 0,
  virtualLossesStreak: 0,
  vneed: 0,
  inRealPhase: true,
  totalStake: 0,
  totalPayout: 0,
  totalProfit: 0,
  currentStake: 1,
  baseStake: 1,
  martingaleStep: 0,
  currentTicks: 1,
  activeTypeIndex: 0,
  activeType: null,
  currency: 'USD',
  activeMarket: null,
};

function readSavedTpTConfigForPanel(): { config: ReturnType<typeof sanitizeTpTConfig>; updatedAt: number } | null {
  try {
    const raw = localStorage.getItem('otivo_tpt_config');
    const updatedAtRaw = Number(localStorage.getItem('otivo_tpt_config_updated_at') ?? '0');
    const updatedAt = Number.isFinite(updatedAtRaw) && updatedAtRaw > 0 ? updatedAtRaw : 0;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { config: sanitizeTpTConfig(parsed), updatedAt };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function getFallbackTpTSnapshot(): TpTSnapshot {
  const saved = readSavedTpTConfigForPanel();
  const cfg = saved?.config ?? DEFAULT_TPT_CONFIG;
  return {
    connected: false,
    connectionSource: 'none',
    appId: null,
    loginId: null,
    accountType: null,
    isVirtual: false,
    balance: null,
    currency: 'USD',
    isTrading: false,
    symbol: cfg.symbol,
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
    currentStake:
      cfg.tradingMode === 'single' && cfg.contractType === 'ACCU'
        ? Math.max(1, cfg.stake)
        : cfg.stake,
    activeContractType: cfg.contractType,
    stoppedReason: null,
    config: cfg,
    tradeHistory: [],
    logs: [],
    lastToast: null,
    error: null,
  };
}

const VALID_TABS: NavTab[] = [
  'terminal',
  'tpt',
  'aicl',
  'autobot',
  'analysis',
  'builder',
  'readybots',
  'metatrader',
];
const VALID_SUBTABS: TerminalSubTab[] = ['terminal', 'strategies', 'ledger'];

function readInitialTab(): NavTab {
  try {
    const raw = localStorage.getItem('otivo_active_tab') as NavTab | null;
    if (raw && VALID_TABS.includes(raw)) return raw;
  } catch {
    // ignore
  }
  return 'terminal';
}

function readInitialSubTab(): TerminalSubTab {
  try {
    const raw = localStorage.getItem('otivo_terminal_subtab') as TerminalSubTab | null;
    if (raw && VALID_SUBTABS.includes(raw)) return raw;
  } catch {
    // ignore
  }
  return 'terminal';
}

function readInitialRunPanelOpen(): boolean {
  try {
    const raw = localStorage.getItem('otivo_run_panel_open');
    if (raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

function readInitialSettings(): { settings: BotSettings; hadLocal: boolean } {
  try {
    const raw = localStorage.getItem('otivo_bot_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { settings: { ...DEFAULT_SETTINGS, ...parsed }, hadLocal: true };
      }
    }
  } catch {
    // ignore
  }
  return { settings: DEFAULT_SETTINGS, hadLocal: false };
}

interface TabErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class TabErrorBoundary extends Component<
  { tabKey: string; children: React.ReactNode },
  TabErrorBoundaryState
> {
  state: TabErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error' };
  }

  componentDidUpdate(prevProps: { tabKey: string }) {
    if (prevProps.tabKey !== this.props.tabKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-red-900/50 bg-[#111827] p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-red-400">Unable to display this module</p>
          <p className="text-xs text-slate-400">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="rounded-lg bg-[#1F2937] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151]"
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const initialSettingsState = useRef(readInitialSettings());
  const [activeTab, setActiveTab] = useState<NavTab>(readInitialTab);
  const [terminalSubTab, setTerminalSubTab] = useState<TerminalSubTab>(readInitialSubTab);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [runPanelOpen, setRunPanelOpen] = useState<boolean>(readInitialRunPanelOpen);
  const [settings, setSettings] = useState<BotSettings>(initialSettingsState.current.settings);

  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [virtualAccount, setVirtualAccount] = useState<VirtualAccountInfo | null>(null);
  const hasVirtualToken = Boolean(virtualAccount?.connected);
  const [session, setSession] = useState<SessionStats>(INITIAL_SESSION);
  const [activeTrade, setActiveTrade] = useState<ActiveTrade | null>(null);
  const [activeTrades, setActiveTrades] = useState<ActiveTrade[]>([]);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [strategies, setStrategies] = useState<SavedStrategy[]>([]);
  const [ticks, setTicks] = useState<TickPoint[]>([]);
  const [tickMarket, setTickMarket] = useState<string>(initialSettingsState.current.settings.market);
  const [multiTicks, setMultiTicks] = useState<Record<string, TickPoint[]>>({});
  const [watchedMultiSymbols, setWatchedMultiSymbols] = useState<string[]>([]);
  const [positions, setPositions] = useState<OpenPosition[]>([]);
  const [lastClosedMtTrade, setLastClosedMtTrade] = useState<MtClosedTrade | null>(null);
  const [cloudBots, setCloudBots] = useState<CloudBotsSnapshot | null>(null);
  const [tptState, setTptState] = useState<TpTSnapshot | null>(null);
  const [aiclState, setAiclState] = useState<AiClSnapshot | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);
  const autoReconnectAttemptedRef = useRef(false);
  const virtualAutoReconnectAttemptedRef = useRef(false);

  const clientPublicTicks = useDerivPublicTicks(
    watchedMultiSymbols,
    activeTab !== 'terminal' && watchedMultiSymbols.length > 0
  );

  const mergedMultiTicks = useMemo(() => {
    const merged: Record<string, TickPoint[]> = { ...multiTicks };
    for (const [sym, pts] of Object.entries(clientPublicTicks)) {
      const serverPts = merged[sym] ?? [];
      if (pts.length >= serverPts.length) {
        merged[sym] = pts;
      } else if (pts.length > 0) {
        const lastClient = pts[pts.length - 1];
        const lastServer = serverPts[serverPts.length - 1];
        if (!lastServer || lastClient.epoch > lastServer.epoch) {
          merged[sym] = [...serverPts, lastClient].slice(-200);
        }
      }
    }
    return merged;
  }, [multiTicks, clientPublicTicks]);

  // Persist layout & active tabs
  useEffect(() => {
    try {
      localStorage.setItem('otivo_active_tab', activeTab);
    } catch {
      // ignore
    }
  }, [activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem('otivo_terminal_subtab', terminalSubTab);
    } catch {
      // ignore
    }
  }, [terminalSubTab]);

  useEffect(() => {
    try {
      localStorage.setItem('otivo_run_panel_open', String(runPanelOpen));
    } catch {
      // ignore
    }
  }, [runPanelOpen]);

  const lastLocalSettingsChangeAtRef = useRef<number>(0);
  const settingsRef = useRef<BotSettings>(settings);
  settingsRef.current = settings;

  // Persist bot settings in localStorage and sync to server
  const handleSettingsChange = (next: BotSettings) => {
    lastLocalSettingsChangeAtRef.current = Date.now();
    initialSettingsState.current.hadLocal = true;
    settingsRef.current = next;
    setSettings(next);
    try {
      localStorage.setItem('otivo_bot_settings', JSON.stringify(next));
    } catch {
      // ignore
    }
    fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: next }),
    }).catch(() => {});
  };

  const tryAutoReconnect = () => {
    if (autoReconnectAttemptedRef.current) return;
    autoReconnectAttemptedRef.current = true;
    try {
      const raw = localStorage.getItem('otivo_saved_connection');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved && typeof saved.token === 'string' && saved.token.trim()) {
        fetch('/api/account/connect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(saved),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.account) setAccount(data.account);
          })
          .catch(() => {});
      }
    } catch {
      // ignore
    }
  };

  const tryAutoReconnectVirtual = () => {
    if (virtualAutoReconnectAttemptedRef.current) return;
    virtualAutoReconnectAttemptedRef.current = true;
    try {
      const raw = localStorage.getItem('otivo_saved_virtual_connection');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved && typeof saved.token === 'string' && saved.token.trim()) {
        fetch('/api/account/virtual-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(saved),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.virtualAccount) setVirtualAccount(data.virtualAccount);
          })
          .catch(() => {});
      }
    } catch {
      // ignore
    }
  };

  const lastLocalTpTConfigChangeAtRef = useRef<number>(0);
  const bootTpTPushedRef = useRef<boolean>(false);

  const syncIncomingTpTState = useCallback((nextTpt: TpTSnapshot) => {
    const saved = readSavedTpTConfigForPanel();
    const serverTs = typeof nextTpt.configUpdatedAt === 'number' ? nextTpt.configUpdatedAt : 0;
    const withinLocalGrace = Date.now() - lastLocalTpTConfigChangeAtRef.current < 3000;
    const preferLocal =
      !nextTpt.isTrading &&
      saved !== null &&
      (saved.updatedAt > serverTs || withinLocalGrace);

    if (preferLocal && saved) {
      const cfg = saved.config;
      const merged: TpTSnapshot = {
        ...nextTpt,
        symbol: cfg.symbol,
        activeMarket: cfg.symbol,
        config: cfg,
        configUpdatedAt: saved.updatedAt,
        currentStake:
          cfg.tradingMode === 'dual_sync'
            ? Number((cfg.stake * 2).toFixed(2))
            : cfg.tradingMode === 'single' && cfg.contractType === 'ACCU'
            ? Math.max(1, cfg.stake)
            : cfg.stake,
        activeContractType:
          cfg.tradingMode === 'hybrid'
            ? cfg.hybridTypes[0] ?? cfg.contractType
            : cfg.contractType,
      };
      setTptState(merged);
      if (!bootTpTPushedRef.current && saved.updatedAt > serverTs) {
        bootTpTPushedRef.current = true;
        fetch('/api/tpt/config', {
          method: 'PUT',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            config: {
              ...cfg,
              timezoneOffsetMinutes: new Date().getTimezoneOffset(),
            },
          }),
        }).catch(() => {});
      }
      return;
    }

    setTptState(nextTpt);
    if (nextTpt?.config) {
      try {
        localStorage.setItem('otivo_tpt_config', JSON.stringify(nextTpt.config));
        if (serverTs > 0) {
          localStorage.setItem('otivo_tpt_config_updated_at', String(serverTs));
        }
      } catch {
        // ignore storage quota errors
      }
    }
  }, []);

  const handleTpTStateUpdate = useCallback((next: TpTSnapshot) => {
    lastLocalTpTConfigChangeAtRef.current = Date.now();
    setTptState(next);
  }, []);

  const applySnapshot = (snap: AppSnapshot) => {
    setAccount(snap.account);
    if (!snap.account?.connected) {
      tryAutoReconnect();
    }
    setVirtualAccount(snap.virtualAccount ?? null);
    if (!snap.hasVirtualToken) {
      tryAutoReconnectVirtual();
    }
    setSession(snap.session);
    const snapActiveList =
      snap.activeTrades ?? (snap.activeTrade ? [snap.activeTrade] : []);
    setActiveTrades(snapActiveList);
    setActiveTrade(snap.activeTrade ?? snapActiveList[0] ?? null);
    setTrades(snap.trades ?? []);
    setLogs(snap.logs ?? []);
    setStrategies(snap.strategies ?? []);
    setTicks(snap.ticks ?? []);
    if (snap.tickMarket) setTickMarket(snap.tickMarket);
    if (snap.multiTicks) setMultiTicks(snap.multiTicks);
    if (snap.positions) setPositions(snap.positions);
    if (snap.cloudBots) setCloudBots(snap.cloudBots);
    if (snap.tptState) syncIncomingTpTState(snap.tptState);
    if (snap.aiclState) setAiclState(snap.aiclState);

    // Only adopt server settings if client had no local saved settings yet
    if (
      !initialSettingsState.current.hadLocal &&
      Date.now() - lastLocalSettingsChangeAtRef.current >= 5000 &&
      snap.settings
    ) {
      const nextSettings = snap.hasVirtualToken ? snap.settings : { ...snap.settings, virtual: false };
      settingsRef.current = nextSettings;
      setSettings(nextSettings);
      try {
        localStorage.setItem('otivo_bot_settings', JSON.stringify(nextSettings));
      } catch {
        // ignore
      }
    }
  };

  useEffect(() => {
    // If client had local settings, ensure server preview & settings stay synced
    if (initialSettingsState.current.hadLocal) {
      const localSettings = initialSettingsState.current.settings;
      fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: localSettings }),
      }).catch(() => {});
      fetch('/api/market/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ market: localSettings.market }),
      }).catch(() => {});
    }

    fetch('/api/snapshot')
      .then((r) => (r.ok ? r.json() : null))
      .then((snap) => {
        if (snap) applySnapshot(snap);
      })
      .catch(() => {});

    const es = new EventSource('/api/events');

    es.addEventListener('snapshot', (e) => {
      try {
        applySnapshot(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('account', (e) => {
      try {
        setAccount(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('virtual_account', (e) => {
      try {
        setVirtualAccount(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('session', (e) => {
      try {
        setSession(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('active_trade', (e) => {
      try {
        setActiveTrade(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('active_trades', (e) => {
      try {
        const list: ActiveTrade[] = JSON.parse((e as MessageEvent).data);
        setActiveTrades(Array.isArray(list) ? list : []);
      } catch {
        // ignore
      }
    });

    es.addEventListener('trade', (e) => {
      try {
        const record: TradeRecord = JSON.parse((e as MessageEvent).data);
        setTrades((prev) =>
          prev.some((t) => t.id === record.id) ? prev : [record, ...prev].slice(0, 500)
        );
        setActiveTrade((prev) => (prev?.id === record.id ? null : prev));
        setActiveTrades((prev) => prev.filter((item) => item.id !== record.id));
      } catch {
        // ignore
      }
    });

    es.addEventListener('settings', (e) => {
      try {
        if (Date.now() - lastLocalSettingsChangeAtRef.current < 3000) {
          return;
        }
        const next: BotSettings = JSON.parse((e as MessageEvent).data);
        if (next && typeof next === 'object') {
          setSettings(next);
          try {
            localStorage.setItem('otivo_bot_settings', JSON.stringify(next));
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('trades_reset', () => {
      setActiveTrade(null);
      setActiveTrades([]);
      setTrades([]);
    });

    es.addEventListener('logs_reset', (e) => {
      try {
        setLogs(JSON.parse((e as MessageEvent).data));
      } catch {
        setLogs([]);
      }
    });

    es.addEventListener('log', (e) => {
      try {
        const entry: LogEntry = JSON.parse((e as MessageEvent).data);
        setLogs((prev) => [entry, ...prev].slice(0, 250));
      } catch {
        // ignore
      }
    });

    es.addEventListener('strategies', (e) => {
      try {
        setStrategies(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('ticks_reset', (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data);
        setTickMarket(data.market);
        setTicks([]);
      } catch {
        // ignore
      }
    });

    es.addEventListener('ticks', (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data);
        setTickMarket(data.market);
        setTicks(data.ticks ?? []);
      } catch {
        // ignore
      }
    });

    es.addEventListener('tick', (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data);
        setTickMarket(data.market);
        setTicks((prev) => [...prev, data.tick].slice(-60));
      } catch {
        // ignore
      }
    });

    es.addEventListener('multi_ticks', (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data);
        setMultiTicks((prev) => ({ ...prev, [data.symbol]: data.ticks ?? [] }));
      } catch {
        // ignore
      }
    });

    es.addEventListener('multi_tick', (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data);
        setMultiTicks((prev) => {
          const existing = prev[data.symbol] ?? [];
          return { ...prev, [data.symbol]: [...existing, data.tick].slice(-200) };
        });
      } catch {
        // ignore
      }
    });

    es.addEventListener('positions', (e) => {
      try {
        setPositions(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('mt_closed', (e) => {
      try {
        setLastClosedMtTrade(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('cloud_bots', (e) => {
      try {
        setCloudBots(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('tpt_state', (e) => {
      try {
        const nextTpt = JSON.parse((e as MessageEvent).data) as TpTSnapshot;
        if (nextTpt) {
          syncIncomingTpTState(nextTpt);
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('aicl_state', (e) => {
      try {
        const nextAicl = JSON.parse((e as MessageEvent).data) as AiClSnapshot;
        if (nextAicl) {
          setAiclState(nextAicl);
        }
      } catch {
        // ignore
      }
    });

    const syncSnapshot = () => {
      fetch('/api/snapshot')
        .then((r) => (r.ok ? r.json() : null))
        .then((snap) => {
          if (snap) applySnapshot(snap);
        })
        .catch(() => {});
    };

    let hasOpenedOnce = false;
    es.onopen = () => {
      if (hasOpenedOnce) {
        syncSnapshot();
      }
      hasOpenedOnce = true;
    };

    const handleOnline = () => syncSnapshot();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncSnapshot();
      }
    };
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
      es.close();
    };
  }, []);

  const handleRefreshBalance = async () => {
    const res = await fetch('/api/account/refresh', { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.account) {
      setAccount(data.account);
    } else if (!res.ok) {
      throw new Error(data?.error || 'Could not refresh balance.');
    }
  };

  const handleResetDemoBalance = async (
    target: 'primary' | 'virtual' = 'primary'
  ): Promise<{ balance: number; currency: string }> => {
    const res = await fetch('/api/account/topup-virtual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'Failed to reset Deriv demo balance.');
    }
    if (data.account) {
      setAccount(data.account);
    }
    if (data.virtualAccount !== undefined) {
      handleVirtualUpdated(data.virtualAccount);
    }
    return {
      balance: Number(data.balance ?? 10000),
      currency: String(data.currency ?? account?.currency ?? 'USD'),
    };
  };

  const handleMarketPreviewChange = async (market: string) => {
    setTickMarket(market);
    setTicks([]);
    await fetch('/api/market/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ market }),
    }).catch(() => {});
  };

  const handleSubscribeMultiMarkets = useCallback(async (symbols: string[]) => {
    if (symbols.length === 0) return;
    setWatchedMultiSymbols((prev) => {
      if (symbols.every((s) => prev.includes(s))) {
        return prev;
      }
      return Array.from(new Set([...prev, ...symbols])).slice(-20);
    });
    await fetch('/api/markets/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbols }),
    }).catch(() => {});
  }, []);

  const startWithSettings = async (overrideSettings: BotSettings) => {
    setActionError(null);
    const mergedSettings: BotSettings = {
      ...overrideSettings,
      exec: settingsRef.current.exec,
    };
    handleSettingsChange(mergedSettings);
    setRunPanelOpen(true);
    const res = await fetch('/api/session/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: mergedSettings }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not start trading session.');
    }
  };

  const handleStartTrading = async () => {
    try {
      await startWithSettings(settingsRef.current);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to start trading.');
    }
  };

  const handleStopTrading = async () => {
    setActionError(null);
    try {
      const res = await fetch('/api/session/stop', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not stop session.');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to stop trading.');
    }
  };

  const handleResetStats = async () => {
    const res = await fetch('/api/session/reset', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not reset stats.');
  };

  const handleStartTpTTrading = async () => {
    setActionError(null);
    setRunPanelOpen(true);
    try {
      const saved = readSavedTpTConfigForPanel();
      const cfg = resolveTpTPreferredConfigForRunPanel({
        serverConfig: tptState?.config,
        serverConfigUpdatedAt: tptState?.configUpdatedAt,
        localConfig: saved?.config,
        localUpdatedAt: saved?.updatedAt,
        isTrading: tptState?.isTrading,
      });
      const res = await fetch('/api/tpt/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: cfg }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not start TpT trading.');
      }
      if (data?.tptState) setTptState(data.tptState);
    } catch (err: any) {
      const msg = err?.message || 'Failed to start TpT trading.';
      setTptState((prev) => ({ ...(prev ?? getFallbackTpTSnapshot()), error: msg }));
    }
  };

  const handleStopTpTTrading = async () => {
    try {
      const res = await fetch('/api/tpt/stop', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data?.tptState) {
        setTptState(data.tptState);
      }
    } catch {
      // ignore
    }
  };

  const handleResetTpTStats = async () => {
    const res = await fetch('/api/tpt/reset', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not reset TpT stats.');
    if (data?.tptState) setTptState(data.tptState);
  };

  const tptRunPanelData = useMemo(() => {
    if (activeTab !== 'tpt') return null;
    return mapTpTSnapshotToRunPanelData({
      tptState: tptState ?? getFallbackTpTSnapshot(),
      hostSettings: settings,
      hostConnected: Boolean(account?.connected),
    });
  }, [activeTab, tptState, settings, account?.connected]);

  const handleSaveStrategy = async (name: string, customSettings?: BotSettings) => {
    const res = await fetch('/api/strategies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, settings: customSettings ?? settings }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save strategy.');
  };

  const handleUpdateStrategy = async (
    id: string,
    patch: { name?: string; settings?: Partial<BotSettings> }
  ) => {
    const res = await fetch(`/api/strategies/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update strategy.');
  };

  const handleDeleteStrategy = async (id: string) => {
    await fetch(`/api/strategies/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  };

  const handleLoadStrategy = (loaded: BotSettings) => {
    handleSettingsChange({ ...DEFAULT_SETTINGS, ...loaded });
    handleMarketPreviewChange(loaded.market);
    setActiveTab('terminal');
    setTerminalSubTab('terminal');
  };

  const handleVirtualUpdated = (v: VirtualAccountInfo | null) => {
    setVirtualAccount(v);
    if (!v?.connected && settings.virtual) {
      handleSettingsChange({ ...settings, virtual: false });
    }
  };

  const winRate =
    session.realTrades > 0
      ? Math.round((session.realWins / session.realTrades) * 100)
      : 0;

  const currency = account?.currency || session.currency || 'USD';

  const activeTypeWithTarget = (() => {
    const t = session.activeType;
    if (!t) return null;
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
        ticks,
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
    if (t === 'Dual Only Ups/Downs') {
      return 'Dual Only Ups / Downs';
    }
    return t;
  })();

  const statusLabel = (() => {
    if (session.status === 'stopping') return 'Stopping';
    if (session.status === 'error') return 'Halted (Error)';
    if (session.status === 'idle') return 'Idle';
    if (hasVirtualToken && !session.inRealPhase) {
      return session.everyTick
        ? `Every Tick · Virtual (${session.virtualLossesStreak}/${session.vneed}L)`
        : `Virtual (${session.virtualLossesStreak}/${session.vneed}L)`;
    }
    const prefix = session.inRecovery
      ? 'Recovery'
      : session.everyTick
      ? 'Every Tick'
      : 'Real';
    const activeMktLabel =
      settings.marketSwitchMode && settings.marketSwitchMode !== 'off' && session.activeMarket
        ? ` · ${session.activeMarket}`
        : '';
    return activeTypeWithTarget
      ? `${prefix} · ${activeTypeWithTarget}${activeMktLabel}`
      : session.everyTick
      ? `Every Tick (1t)${activeMktLabel}`
      : `Real Trading${activeMktLabel}`;
  })();

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      <TopNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        account={account}
        onOpenTokenModal={() => setTokenModalOpen(true)}
        onRefreshBalance={handleRefreshBalance}
        onResetDemoBalance={() => handleResetDemoBalance('primary')}
      />

      <div className="flex flex-1 min-h-0 w-full relative">
        <main
          className={
            activeTab === 'builder'
              ? 'flex-1 min-w-0 overflow-hidden'
              : 'flex-1 min-w-0 px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-36 md:pb-20 lg:pb-8 overflow-x-hidden'
          }
        >
        {activeTab === 'terminal' && (
          <div className="space-y-4 sm:space-y-5">
            {/* Terminal Sub-Tabs: Trading Terminal | Saved Strategies | Trade Ledger */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-lg border border-[#1F2937] bg-[#111827] p-1">
                {(
                  [
                    { id: 'terminal', label: 'Trading Terminal' },
                    { id: 'strategies', label: `Strategies (${strategies.length})` },
                    { id: 'ledger', label: `Ledger (${trades.length})` },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setTerminalSubTab(sub.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      terminalSubTab === sub.id
                        ? 'bg-[#1F2937] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>
            </div>

            {terminalSubTab === 'terminal' && (
              <>
                {(!account || !account.connected) && (
                  <div className="rounded-xl border border-[#1F2937] bg-[#111827] px-4 py-3 text-xs text-slate-300">
                    Use the red <strong className="text-[#ff444f]">Connect API Token</strong> button in the top navigation bar to authorize your Real or Demo Deriv account.
                  </div>
                )}

                {/* Main 3-Pane Trading Terminal: Strategy Config | Live Market + Metrics | Run Panel */}
                <StrategyConfigPanel
                  settings={settings}
                  onChange={handleSettingsChange}
                  onMarketPreviewChange={handleMarketPreviewChange}
                  session={session}
                  onSaveStrategy={(name) => handleSaveStrategy(name)}
                  actionError={actionError}
                  hasVirtualToken={hasVirtualToken}
                  ticks={(() => {
                    const targetMkt =
                      session.status === 'running' && session.activeMarket
                        ? session.activeMarket
                        : settings.market;
                    return tickMarket === targetMkt
                      ? ticks
                      : (mergedMultiTicks[targetMkt] ?? ticks);
                  })()}
                  middleTopSlot={
                    <>
                      <section className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#1F2937] rounded-xl border border-[#1F2937] bg-[#111827]">
                        <div className="p-3.5 sm:p-4">
                          <span className="block text-xs text-slate-400">Session P/L</span>
                          <span
                            className={`mt-1 block font-mono text-lg sm:text-xl font-semibold tabular-nums ${
                              session.totalProfit > 0
                                ? 'text-[#00a79e]'
                                : session.totalProfit < 0
                                ? 'text-[#ff444f]'
                                : 'text-white'
                            }`}
                          >
                            {session.totalProfit >= 0 ? '+' : ''}
                            {session.totalProfit.toFixed(2)}{' '}
                            <span className="text-xs font-normal text-slate-400">{currency}</span>
                          </span>
                        </div>

                        <div className="p-3.5 sm:p-4">
                          <span className="block text-xs text-slate-400">Real Win / Loss</span>
                          <span className="mt-1 block font-mono text-lg sm:text-xl font-semibold text-white tabular-nums">
                            {session.realWins}W · {session.realLosses}L{' '}
                            <span className="text-xs font-normal text-slate-400">
                              ({winRate}%)
                            </span>
                          </span>
                        </div>

                        <div className="p-3.5 sm:p-4">
                          <span className="block text-xs text-slate-400">Active Stake</span>
                          <span className="mt-1 block font-mono text-lg sm:text-xl font-semibold text-white tabular-nums">
                            {(session.status === 'idle'
                              ? getInitialStakeForSettings(settings)
                              : session.currentStake
                            ).toFixed(2)}{' '}
                            <span className="text-xs font-normal text-slate-400">
                              {session.martingaleStep > 0
                                ? `${currency} · Step ${session.martingaleStep}`
                                : settings.fixedMart
                                ? `${currency} · Fixed`
                                : currency}
                            </span>
                          </span>
                        </div>

                        <div className="p-3.5 sm:p-4">
                          <span className="block text-xs text-slate-400">Bot Status</span>
                          <span
                            className={`mt-1 block text-sm sm:text-base font-semibold truncate ${
                              session.status === 'running'
                                ? session.inRealPhase
                                  ? 'text-[#00a79e]'
                                  : 'text-[#f59e0b]'
                                : session.status === 'error'
                                ? 'text-[#ff444f]'
                                : 'text-slate-200'
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                      </section>

                      <TickChart market={tickMarket} ticks={ticks} />
                    </>
                  }
                />
              </>
            )}

            {terminalSubTab === 'strategies' && (
              <StrategiesView
                strategies={strategies}
                onLoadStrategy={handleLoadStrategy}
                onUpdateStrategy={handleUpdateStrategy}
                onDeleteStrategy={handleDeleteStrategy}
                sessionRunning={
                  session.status === 'running' || session.status === 'stopping'
                }
                hasVirtualToken={hasVirtualToken}
              />
            )}

            {terminalSubTab === 'ledger' && <TradeLedgerTable trades={trades} />}
          </div>
        )}

        <TabErrorBoundary tabKey={activeTab}>
          <Suspense
            fallback={
              <div className="flex min-h-[320px] items-center justify-center rounded-xl border border-[#232A38] bg-[#111722] text-sm text-slate-400">
                Loading module…
              </div>
            }
          >
            {activeTab === 'tpt' && (
              <TpTPage
                tptState={tptState}
                hostAccount={account}
                hasVirtualToken={hasVirtualToken}
                virtualAccount={virtualAccount}
                onStateUpdate={handleTpTStateUpdate}
                onOpenHostTokenModal={() => setTokenModalOpen(true)}
              />
            )}

            {activeTab === 'aicl' && (
              <AiClPage
                aiclState={aiclState}
                onStateUpdate={setAiclState}
                onOpenTokenModal={() => setTokenModalOpen(true)}
              />
            )}

            {activeTab === 'autobot' && (
              <AutoBotPage
                multiTicks={mergedMultiTicks}
                session={session}
                connected={Boolean(account?.connected)}
                currency={currency}
                accountBalance={account?.balance ?? 0}
                accountType={account?.accountType ?? 'DEMO'}
                hasVirtualToken={hasVirtualToken}
                cloudAutoBot={cloudBots?.autobot}
                onCloudBotsUpdate={setCloudBots}
                onSubscribeMarkets={handleSubscribeMultiMarkets}
                onStartWithSettings={startWithSettings}
                onStopTrading={handleStopTrading}
                onLoadToTerminal={handleLoadStrategy}
              />
            )}

            {activeTab === 'analysis' && (
              <AnalysisPage
                multiTicks={mergedMultiTicks}
                connected={Boolean(account?.connected)}
                accountBalance={account?.balance ?? 0}
                currency={currency}
                hasVirtualToken={hasVirtualToken}
                session={session}
                currentSettings={settings}
                cloudBots={cloudBots}
                onCloudBotsUpdate={setCloudBots}
                onSubscribeMarkets={handleSubscribeMultiMarkets}
                onLoadToTerminal={handleLoadStrategy}
                onStartWithSettings={startWithSettings}
              />
            )}

            {activeTab === 'builder' && (
              <BotBuilderPage
                connected={Boolean(account?.connected)}
                account={account}
                hasVirtualToken={hasVirtualToken}
                session={session}
                currency={currency}
                multiTicks={mergedMultiTicks}
                onSubscribeMarkets={handleSubscribeMultiMarkets}
                onRefreshBalance={handleRefreshBalance}
                onOpenTokenModal={() => setTokenModalOpen(true)}
                onStartWithSettings={startWithSettings}
                onStopTrading={handleStopTrading}
                onLoadToTerminal={handleLoadStrategy}
                onSaveStrategy={handleSaveStrategy}
              />
            )}

            {activeTab === 'readybots' && (
              <ReadyBotsPage onImportToBuilder={() => setActiveTab('builder')} />
            )}

            {activeTab === 'metatrader' && (
              <MetaTraderPage
                account={account}
                positions={positions}
                multiTicks={mergedMultiTicks}
                lastClosedTrade={lastClosedMtTrade}
                onSubscribeMarkets={handleSubscribeMultiMarkets}
              />
            )}
          </Suspense>
        </TabErrorBoundary>
        </main>

        {/* Global Run Panel across non-builder/readybots/aicl pages (Full-height Docked Sidebar on lg+, Expandable Bottom Drawer on mobile) */}
        {activeTab !== 'builder' && activeTab !== 'readybots' && activeTab !== 'aicl' && (
          <RunPanel
            open={runPanelOpen}
            onToggleOpen={() => setRunPanelOpen(!runPanelOpen)}
            session={tptRunPanelData ? tptRunPanelData.session : session}
            settings={tptRunPanelData ? tptRunPanelData.settings : settings}
            activeTrade={tptRunPanelData ? tptRunPanelData.activeTrade : activeTrade}
            activeTrades={tptRunPanelData ? tptRunPanelData.activeTrades : activeTrades}
            trades={tptRunPanelData ? tptRunPanelData.trades : trades}
            logs={tptRunPanelData ? tptRunPanelData.logs : logs}
            currency={tptRunPanelData ? tptRunPanelData.currency : currency}
            connected={tptRunPanelData ? tptRunPanelData.connected : Boolean(account?.connected)}
            hasVirtualToken={
              tptRunPanelData
                ? Boolean(tptState?.hasVirtualToken || hasVirtualToken)
                : hasVirtualToken
            }
            showRunButton={activeTab === 'terminal' || activeTab === 'tpt'}
            onToggleFastExec={(fast) =>
              handleSettingsChange({ ...settingsRef.current, exec: fast ? 'fast' : 'normal' })
            }
            onStartTrading={activeTab === 'tpt' ? handleStartTpTTrading : handleStartTrading}
            onStopTrading={activeTab === 'tpt' ? handleStopTpTTrading : handleStopTrading}
            onResetStats={activeTab === 'tpt' ? handleResetTpTStats : handleResetStats}
          />
        )}
      </div>

      <TokenModal
        open={tokenModalOpen}
        onClose={() => setTokenModalOpen(false)}
        account={account}
        virtualAccount={virtualAccount}
        hasVirtualToken={hasVirtualToken}
        onConnected={(acc) => setAccount(acc)}
        onDisconnected={() => setAccount(null)}
        onVirtualUpdated={handleVirtualUpdated}
        onRefreshBalance={handleRefreshBalance}
        onResetDemoBalance={() => handleResetDemoBalance('primary')}
        sessionRunning={
          session.status === 'running' || session.status === 'stopping'
        }
      />
    </div>
  );
}
