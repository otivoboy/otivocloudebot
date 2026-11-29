import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Blockly from 'blockly';
import 'blockly/blocks';
import { javascriptGenerator, Order } from 'blockly/javascript';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Bell,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Download,
  FolderOpen,
  HelpCircle,
  Layers,
  Layout,
  LayoutGrid,
  LineChart,
  Minus,
  Monitor,
  Package,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  Square,
  Target,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  AccountInfo,
  BotSettings,
  DEFAULT_SETTINGS,
  SessionStats,
  TickPoint,
} from '../types';
import {
  DEFAULT_STRATEGY_XML,
  HIGHER_LOWER_STRATEGY_XML,
  PATTERN_STRATEGY_XML,
  STORAGE_KEY,
  TOOLBOX_XML,
} from '../lib/blockly/strategiesXml';
import {
  applyZelosRoundedHexPatch,
  createDerivDarkTheme,
  registerDerivBlocks,
} from '../lib/blockly/derivBlocks';
import { registerDerivGenerators } from '../lib/blockly/derivGenerators';
import { setDerivWorkspace } from '../lib/blocklyProcedures';
import {
  BuilderEngineState,
  BuilderTradeRecord,
  botEngine,
} from '../lib/blocklyBotEngine';
import {
  computeAccuNoiseSignal,
  computeAccumulatorSignal,
  computeDiffersSignal,
  computeMatchSignal,
  computeOverUnderSignal,
  getAllMarketDifferSignals,
  getStoredTicksForMarket,
} from '../lib/analysisSignalBridge';
import { cn } from '../lib/utils';
import { ContractIcon, MarketLogo } from '../components/ContractIcons';
import AIAssistant from '../components/AIAssistant';

export interface BotBuilderPageProps {
  connected: boolean;
  account?: AccountInfo | null;
  hasVirtualToken: boolean;
  session: SessionStats;
  currency: string;
  multiTicks?: Record<string, TickPoint[]>;
  onSubscribeMarkets?: (symbols: string[]) => Promise<void>;
  onRefreshBalance?: () => Promise<void>;
  onOpenTokenModal?: () => void;
  onStartWithSettings: (settings: BotSettings) => Promise<void>;
  onStopTrading: () => Promise<void>;
  onLoadToTerminal: (settings: BotSettings) => void;
  onSaveStrategy: (name: string, settings: BotSettings) => Promise<void>;
}

type RunPanelTab = 'summary' | 'analysis' | 'transactions' | 'journal';

interface BotBuilderAlarm {
  id: string;
  time: string;
  label: string;
  enabled: boolean;
  triggeredToday?: string;
}

const VOLATILITY_SUBSCRIPTIONS = [
  '1HZ10V',
  'R_10',
  '1HZ25V',
  'R_25',
  '1HZ50V',
  'R_50',
  '1HZ75V',
  'R_75',
  '1HZ100V',
  'R_100',
];

const MARKET_NAMES: Record<string, string> = {
  '1HZ10V': 'Volatility 10 (1s) Index',
  R_10: 'Volatility 10 Index',
  '1HZ15V': 'Volatility 15 (1s) Index',
  '1HZ25V': 'Volatility 25 (1s) Index',
  R_25: 'Volatility 25 Index',
  '1HZ30V': 'Volatility 30 (1s) Index',
  '1HZ50V': 'Volatility 50 (1s) Index',
  R_50: 'Volatility 50 Index',
  '1HZ75V': 'Volatility 75 (1s) Index',
  R_75: 'Volatility 75 Index',
  '1HZ90V': 'Volatility 90 (1s) Index',
  '1HZ100V': 'Volatility 100 (1s) Index',
  R_100: 'Volatility 100 Index',
  JD10: 'Jump 10 Index',
  JD25: 'Jump 25 Index',
  JD50: 'Jump 50 Index',
  JD75: 'Jump 75 Index',
  JD100: 'Jump 100 Index',
  RDBULL: 'Bull Market Index',
  RDBEAR: 'Bear Market Index',
};

const MARKET_PIP_SIZES: Record<string, string> = {
  R_10: '0.001',
  R_25: '0.001',
  R_50: '0.0001',
  R_75: '0.0001',
  R_100: '0.01',
  '1HZ10V': '0.01',
  '1HZ25V': '0.01',
  '1HZ50V': '0.01',
  '1HZ75V': '0.01',
  '1HZ100V': '0.01',
  RDBULL: '0.0001',
  RDBEAR: '0.0001',
};

const TOOLBOX_MENU_ITEMS: Array<{
  label: string;
  index: number;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  subcategories?: Array<{ label: string; targetIndex: number }>;
}> = [
  { label: 'Trade parameters', index: 0, icon: Layout },
  { label: 'Purchase conditions', index: 1, icon: Play },
  { label: 'Sell conditions (optional)', index: 2, icon: Square },
  { label: 'Restart trading conditions', index: 3, icon: RotateCcw },
  {
    label: 'Analysis',
    index: 4,
    icon: LineChart,
    subcategories: [{ label: 'Indicators', targetIndex: 5 }],
  },
  {
    label: 'Utility',
    index: 6,
    icon: Package,
    subcategories: [
      { label: 'Logic', targetIndex: 7 },
      { label: 'Math', targetIndex: 8 },
      { label: 'Text', targetIndex: 9 },
      { label: 'Lists', targetIndex: 10 },
      { label: 'Variables', targetIndex: 11 },
      { label: 'Loops', targetIndex: 12 },
      { label: 'Functions', targetIndex: 13 },
    ],
  },
];

let generatorsInitialized = false;

function ensureBlocklyConfigured(onMarketSync?: (symbol: string) => void) {
  registerDerivBlocks(Blockly, { onMarketSync });
  applyZelosRoundedHexPatch(Blockly);
  createDerivDarkTheme(Blockly);
  if (!generatorsInitialized) {
    registerDerivGenerators(Blockly, javascriptGenerator, Order);
    generatorsInitialized = true;
  }
}

function mapContractToUiType(contractType: string): any {
  const c = String(contractType || '').toUpperCase();
  if (c.includes('DIFF')) return 'Differs';
  if (c.includes('MATCH')) return 'Match';
  if (c.includes('OVER')) return 'Over';
  if (c.includes('UNDER')) return 'Under';
  if (c.includes('EVEN')) return 'Even';
  if (c.includes('ODD')) return 'Odd';
  if (c.includes('ACCU')) return 'Accumulator';
  if (c.includes('HIGH') || c === 'CALL') return c === 'CALL' ? 'Rise' : 'Higher';
  if (c.includes('LOW') || c === 'PUT') return c === 'PUT' ? 'Fall' : 'Lower';
  if (c === 'RISE' || c === 'RISE_E') return 'Rise';
  if (c === 'FALL' || c === 'FALL_E') return 'Fall';
  return 'Rise';
}

function formatSpotDisplay(spot: number | string | undefined): string {
  if (spot === undefined || spot === null || spot === '') return '---';
  if (typeof spot === 'number') return Number.isFinite(spot) ? spot.toString() : '---';
  return String(spot);
}

export const BotBuilderPage: React.FC<BotBuilderPageProps> = ({
  connected,
  account,
  hasVirtualToken,
  currency,
  multiTicks,
  onSubscribeMarkets,
  onRefreshBalance,
  onOpenTokenModal,
  onSaveStrategy,
}) => {
  const blocklyDiv = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const promptResolverRef = useRef<((val: string) => void) | null>(null);

  const [workspaceInstance, setWorkspaceInstance] = useState<Blockly.WorkspaceSvg | null>(null);
  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState<boolean>(true);
  const [engineState, setEngineState] = useState<BuilderEngineState>(() => botEngine.getState());

  // Layout & Sidebar States
  const [windowWidth, setWindowWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const isMobile = windowWidth < 1024;
  const [isToolboxVisible, setIsToolboxVisible] = useState<boolean>(true);
  const [isRunPanelOpen, setIsRunPanelOpen] = useState<boolean>(true);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [expandedCategories, setExpandedCategories] = useState<string[]>(['Analysis', 'Utility']);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeTab, setActiveTab] = useState<RunPanelTab>('transactions');
  const [isAIAssistantOpen, setIsAIAssistantOpen] = useState<boolean>(false);
  const [showWhatsThis, setShowWhatsThis] = useState<boolean>(false);

  // Modals & Notifications
  const [isSaveModalOpen, setIsSaveModalOpen] = useState<boolean>(false);
  const [saveLocation, setSaveLocation] = useState<'local' | 'ready_bots'>('local');
  const [botName, setBotName] = useState<string>('otivo-strategy');
  const [showNameError, setShowNameError] = useState<boolean>(false);
  const [isQuickStrategyModalOpen, setIsQuickStrategyModalOpen] = useState<boolean>(false);
  const [isVariableModalOpen, setIsVariableModalOpen] = useState<boolean>(false);
  const [newVariableName, setNewVariableName] = useState<string>('');
  const [variableModalCallback, setVariableModalCallback] = useState<
    ((name: string | null) => void) | null
  >(null);
  const [isResetModalOpen, setIsResetModalOpen] = useState<boolean>(false);
  const [isDemoResetModalOpen, setIsDemoResetModalOpen] = useState<boolean>(false);
  const [isWorkspaceResetModalOpen, setIsWorkspaceResetModalOpen] = useState<boolean>(false);
  const [isTutorialModalOpen, setIsTutorialModalOpen] = useState<boolean>(false);
  const [printMessage, setPrintMessage] = useState<string | null>(null);
  const [promptModal, setPromptModal] = useState<{
    open: boolean;
    title: string;
    message: string;
    value: string;
  }>({ open: false, title: 'Bot Input', message: '', value: '' });
  const [toast, setToast] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(
    null
  );

  // Summary Trade Limits
  const [takeProfit, setTakeProfit] = useState<number>(0);
  const [stopLoss, setStopLoss] = useState<number>(0);

  // Real-Time Alarm Scheduler & Auto-Reset States
  const [alarms, setAlarms] = useState<BotBuilderAlarm[]>(() => {
    try {
      const saved = localStorage.getItem('autobot_scheduled_alarms');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isAlarmSchedulerEnabled, setIsAlarmSchedulerEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('autobot_alarm_scheduler_enabled');
      return saved !== null ? saved === 'true' : true;
    } catch {
      return true;
    }
  });
  const [isAutoResetEnabled, setIsAutoResetEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('botbuilder_auto_reset_enabled');
      return saved !== null ? saved === 'true' : false;
    } catch {
      return false;
    }
  });
  const [isAutoConfirmingReset, setIsAutoConfirmingReset] = useState<boolean>(false);
  const [newAlarmTime, setNewAlarmTime] = useState<string>('09:00:00');
  const [newAlarmLabel, setNewAlarmLabel] = useState<string>('');
  const [currentTimeStr, setCurrentTimeStr] = useState<string>('');

  // Auto Reset & Start After Take Profit States
  const [autoRestartAfterTp, setAutoRestartAfterTp] = useState<boolean>(() => {
    try {
      return localStorage.getItem('botbuilder_auto_restart_after_tp') === 'true';
    } catch {
      return false;
    }
  });
  const [autoRestartMaxTp, setAutoRestartMaxTp] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('botbuilder_auto_restart_max_tp');
      return saved !== null ? Math.max(1, parseFloat(saved) || 50) : 50;
    } catch {
      return 50;
    }
  });
  const [cumulativeSessionProfit, setCumulativeSessionProfit] = useState<number>(() => {
    try {
      const saved = sessionStorage.getItem('botbuilder_cumulative_session_profit');
      return saved !== null ? parseFloat(saved) || 0 : 0;
    } catch {
      return 0;
    }
  });

  const isAutoResetEnabledRef = useRef(isAutoResetEnabled);
  const isAlarmSchedulerEnabledRef = useRef(isAlarmSchedulerEnabled);
  const autoRestartAfterTpRef = useRef(autoRestartAfterTp);
  const autoRestartMaxTpRef = useRef(autoRestartMaxTp);
  const cumulativeSessionProfitRef = useRef(cumulativeSessionProfit);
  const tpRestartPendingRef = useRef(false);
  const autoResetTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoConfirmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: 'info' | 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Responsive check
  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (isRunPanelOpen && isMobile) {
      setIsToolboxVisible(false);
      setIsAIAssistantOpen(false);
    }
  }, [isRunPanelOpen, isMobile]);

  useEffect(() => {
    if (isToolboxVisible && isMobile) {
      setIsRunPanelOpen(false);
      setIsAIAssistantOpen(false);
    }
  }, [isToolboxVisible, isMobile]);

  useEffect(() => {
    if (isAIAssistantOpen && isMobile) {
      setIsToolboxVisible(false);
      setIsRunPanelOpen(false);
    }
  }, [isAIAssistantOpen, isMobile]);

  // Sync panel Trade Limits -> botEngine
  useEffect(() => {
    botEngine.setPanelLimits(takeProfit, stopLoss);
  }, [takeProfit, stopLoss]);

  // Sync Auto-Restart TP settings -> botEngine + storage
  useEffect(() => {
    autoRestartAfterTpRef.current = autoRestartAfterTp;
    botEngine.setAutoRestartAfterTP(autoRestartAfterTp);
    try {
      localStorage.setItem('botbuilder_auto_restart_after_tp', autoRestartAfterTp ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, [autoRestartAfterTp]);

  useEffect(() => {
    autoRestartMaxTpRef.current = autoRestartMaxTp;
    botEngine.setOverallTP(autoRestartMaxTp);
    try {
      localStorage.setItem('botbuilder_auto_restart_max_tp', autoRestartMaxTp.toString());
    } catch {
      // ignore
    }
  }, [autoRestartMaxTp]);

  useEffect(() => {
    cumulativeSessionProfitRef.current = cumulativeSessionProfit;
    try {
      sessionStorage.setItem('botbuilder_cumulative_session_profit', cumulativeSessionProfit.toString());
    } catch {
      // ignore
    }
  }, [cumulativeSessionProfit]);

  useEffect(() => {
    isAutoResetEnabledRef.current = isAutoResetEnabled;
    try {
      localStorage.setItem('botbuilder_auto_reset_enabled', String(isAutoResetEnabled));
    } catch {
      // ignore
    }
  }, [isAutoResetEnabled]);

  useEffect(() => {
    isAlarmSchedulerEnabledRef.current = isAlarmSchedulerEnabled;
    try {
      localStorage.setItem('autobot_alarm_scheduler_enabled', String(isAlarmSchedulerEnabled));
    } catch {
      // ignore
    }
  }, [isAlarmSchedulerEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem('autobot_scheduled_alarms', JSON.stringify(alarms));
    } catch {
      // ignore
    }
  }, [alarms]);

  // Subscribe to Volatility markets for Scanner & Signals
  useEffect(() => {
    onSubscribeMarkets?.(VOLATILITY_SUBSCRIPTIONS).catch(() => {});
  }, [onSubscribeMarkets]);

  // Subscribe to botEngine state
  useEffect(() => {
    const unsub = botEngine.subscribe(setEngineState);

    botEngine.setPromptHandler(async (title, message) => {
      return new Promise<string>((resolve) => {
        promptResolverRef.current = resolve;
        setPromptModal({ open: true, title, message, value: '' });
      });
    });

    botEngine.setOnBalanceRefresh(() => {
      void onRefreshBalance?.();
    });

    const handleInsufficientBalance = () => {
      setActiveTab('journal');
    };

    const handlePrint = (message: string) => {
      setPrintMessage(String(message || ''));
    };

    botEngine.on('insufficient_balance', handleInsufficientBalance);
    botEngine.on('print', handlePrint);

    return () => {
      unsub();
      botEngine.off('insufficient_balance', handleInsufficientBalance);
      botEngine.off('print', handlePrint);
    };
  }, [onRefreshBalance]);

  // Sync Deriv account + live multiTicks into botEngine
  useEffect(() => {
    botEngine.syncExternalContext({
      isConnected: Boolean(connected && account?.connected),
      balance: Number(account?.balance ?? 0),
      currency: account?.currency || currency || 'USD',
      accountType: account?.accountType || 'DEMO',
      loginId: account?.loginId || '',
      hasVirtualToken,
      multiTicks,
    });
  }, [connected, account, hasVirtualToken, currency, multiTicks]);

  const compileWorkspaceCode = useCallback((): string => {
    const ws = workspaceRef.current;
    if (!ws) return '';
    try {
      if (typeof javascriptGenerator.init === 'function') {
        javascriptGenerator.init(ws);
      }
      return javascriptGenerator.workspaceToCode(ws);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to generate code from blocks.');
      return '';
    }
  }, [showToast]);

  const handleRunBot = useCallback(async () => {
    if (botEngine.getState().isBotRunning) {
      botEngine.stop();
      return;
    }
    if (!connected || !account?.connected) {
      showToast('error', 'Please connect your Deriv account first.');
      onOpenTokenModal?.();
      return;
    }
    const code = compileWorkspaceCode();
    if (!code || !code.trim()) {
      showToast(
        'error',
        'Workspace is empty. Ensure your blocks are connected to a Trade parameters block.'
      );
      return;
    }
    setIsRunPanelOpen(true);
    void botEngine.runCode(code);
  }, [connected, account, compileWorkspaceCode, onOpenTokenModal, showToast]);

  const handleRunBotRef = useRef(handleRunBot);
  useEffect(() => {
    handleRunBotRef.current = handleRunBot;
  }, [handleRunBot]);

  // Handle Auto Reset & Start After Take Profit
  useEffect(() => {
    let restartTimer: ReturnType<typeof setTimeout> | null = null;

    const onTpReached = (profit: number) => {
      if (!autoRestartAfterTpRef.current) {
        showToast('success', `Take Profit reached (+$${Number(profit).toFixed(2)}).`);
        return;
      }

      const nextCumulative = Number(
        (cumulativeSessionProfitRef.current + Number(profit || 0)).toFixed(2)
      );
      setCumulativeSessionProfit(nextCumulative);
      cumulativeSessionProfitRef.current = nextCumulative;

      if (nextCumulative >= autoRestartMaxTpRef.current) {
        setAutoRestartAfterTp(false);
        autoRestartAfterTpRef.current = false;
        showToast(
          'success',
          `Overall Take Profit Limit (+$${nextCumulative.toFixed(2)}) reached! Auto-Restart turned OFF.`
        );
        return;
      }

      tpRestartPendingRef.current = true;
      showToast(
        'success',
        `Take Profit hit (+$${Number(profit).toFixed(2)}). Session +$${nextCumulative.toFixed(
          2
        )} / $${autoRestartMaxTpRef.current.toFixed(2)} — Resetting & restarting...`
      );

      restartTimer = setTimeout(() => {
        tpRestartPendingRef.current = false;
        botEngine.resetStats();
        const code = compileWorkspaceCode();
        if (code.trim()) {
          void botEngine.runCode(code);
        }
      }, 1200);
    };

    const onSlReached = (profit: number) => {
      showToast('error', `Stop Loss limit hit (${Number(profit).toFixed(2)}). Bot stopped.`);
    };

    botEngine.on('tp_reached', onTpReached);
    botEngine.on('sl_reached', onSlReached);
    return () => {
      if (restartTimer) clearTimeout(restartTimer);
      botEngine.off('tp_reached', onTpReached);
      botEngine.off('sl_reached', onSlReached);
    };
  }, [compileWorkspaceCode, showToast]);

  // Real-Time Alarm Scheduler Clock & Trigger Engine
  useEffect(() => {
    const alarmTimer = setInterval(() => {
      const now = new Date();
      const hours = String(now.getHours()).padStart(2, '0');
      const minutes = String(now.getMinutes()).padStart(2, '0');
      const seconds = String(now.getSeconds()).padStart(2, '0');

      const timeHHMM = `${hours}:${minutes}`;
      const timeHHMMSS = `${hours}:${minutes}:${seconds}`;
      const dateTodayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(now.getDate()).padStart(2, '0')}`;

      setCurrentTimeStr(timeHHMMSS);

      setAlarms((prevAlarms) => {
        if (!isAlarmSchedulerEnabledRef.current || prevAlarms.length === 0) return prevAlarms;

        let hasTriggeredAny = false;
        const updated = prevAlarms.map((alarm) => {
          if (!alarm.enabled) return alarm;
          const matchesTime = alarm.time === timeHHMM || alarm.time === timeHHMMSS;
          const triggerKey = `${dateTodayStr} ${alarm.time}`;

          if (matchesTime && alarm.triggeredToday !== triggerKey) {
            hasTriggeredAny = true;
            const alarmTitle = alarm.label ? `${alarm.label} (${alarm.time})` : alarm.time;
            if (!botEngine.getState().isBotRunning) {
              botEngine.addJournal(
                'info',
                `Alarm Triggered (${alarmTitle}) — Starting Bot Builder automatically...`
              );
              setTimeout(() => {
                void handleRunBotRef.current?.();
              }, 100);
            }
            return { ...alarm, triggeredToday: triggerKey };
          }
          return alarm;
        });

        return hasTriggeredAny ? updated : prevAlarms;
      });
    }, 1000);

    return () => clearInterval(alarmTimer);
  }, []);

  const clearAutoResetTimers = useCallback(() => {
    if (autoResetTimeoutRef.current) {
      clearTimeout(autoResetTimeoutRef.current);
      autoResetTimeoutRef.current = null;
    }
    if (autoConfirmTimeoutRef.current) {
      clearTimeout(autoConfirmTimeoutRef.current);
      autoConfirmTimeoutRef.current = null;
    }
    setIsAutoConfirmingReset(false);
  }, []);

  // Auto Reset after Stop Engine
  const prevIsRunningRef = useRef(engineState.isBotRunning);
  useEffect(() => {
    if (prevIsRunningRef.current && !engineState.isBotRunning) {
      if (isAutoResetEnabledRef.current && !tpRestartPendingRef.current) {
        clearAutoResetTimers();
        autoResetTimeoutRef.current = setTimeout(() => {
          setIsResetModalOpen(true);
          setIsAutoConfirmingReset(true);
          botEngine.addJournal('info', 'Auto Reset modal opened.');

          autoConfirmTimeoutRef.current = setTimeout(() => {
            botEngine.resetStats();
            setPrintMessage(null);
            setIsResetModalOpen(false);
            setIsAutoConfirmingReset(false);
            botEngine.addJournal('success', 'Auto Reset & Ok executed. All counters cleared.');
          }, 900);
        }, 1200);
      }
    }
    prevIsRunningRef.current = engineState.isBotRunning;
  }, [engineState.isBotRunning, clearAutoResetTimers]);

  useEffect(() => {
    return () => clearAutoResetTimers();
  }, [clearAutoResetTimers]);

  // Helper to safely parse XML into workspace (variables first)
  const loadXmlIntoWorkspace = useCallback(
    (xmlString: string, successMessage?: string) => {
      const ws = workspaceRef.current;
      if (!ws) return;
      try {
        const trimmed = xmlString.trim();
        const xml =
          (Blockly as any).utils?.xml?.textToDom?.(trimmed) ||
          (Blockly as any).Xml?.textToDom?.(trimmed);
        if (!xml) throw new Error('Invalid XML document');

        ws.clear();

        if (xml.tagName.toLowerCase() === 'block') {
          const wrapper = Blockly.utils.xml.createElement('xml');
          wrapper.appendChild(xml);
          Blockly.Xml.domToWorkspace(wrapper, ws);
        } else {
          const variables = xml.getElementsByTagName('variables')[0];
          if (variables) {
            Blockly.Xml.domToVariables(variables, ws);
          }
          Blockly.Xml.domToWorkspace(xml, ws);
        }

        ws.getAllBlocks(false).forEach((b: any) => {
          if (b.initSvg) b.initSvg();
          if (b.render) b.render();
        });
        Blockly.svgResize(ws);
        ws.scrollCenter();

        try {
          const savedDom = Blockly.Xml.workspaceToDom(ws);
          localStorage.setItem(STORAGE_KEY, Blockly.Xml.domToText(savedDom));
        } catch {
          // ignore
        }

        if (successMessage) {
          showToast('success', successMessage);
        }
      } catch (err: any) {
        showToast('error', err?.message || 'Failed to parse Blockly XML.');
      }
    },
    [showToast]
  );

  // Initialize Blockly workspace once
  useEffect(() => {
    const host = blocklyDiv.current;
    if (!host || workspaceRef.current) return;

    ensureBlocklyConfigured((symbol) => {
      onSubscribeMarkets?.([symbol]).catch(() => {});
    });

    const theme = createDerivDarkTheme(Blockly);

    const workspace = Blockly.inject(host, {
      toolbox: TOOLBOX_XML,
      theme,
      renderer: 'zelos',
      trashcan: false,
      grid: {
        spacing: 25,
        length: 2,
        colour: '#1b1d1f',
        snap: true,
      },
      move: {
        scrollbars: { horizontal: true, vertical: true },
        drag: true,
        wheel: true,
      },
      zoom: {
        controls: false,
        wheel: true,
        startScale: 0.9,
        maxScale: 2.5,
        minScale: 0.3,
        scaleSpeed: 1.15,
      },
    });

    workspaceRef.current = workspace;
    setWorkspaceInstance(workspace);
    setDerivWorkspace(workspace);

    // Override Blockly prompt & variable button so it uses dark in-app modal
    try {
      (Blockly as any).dialog?.setPrompt?.(
        (_message: string, defaultValue: string, callback: (name: string | null) => void) => {
          setNewVariableName(defaultValue || '');
          setVariableModalCallback(() => callback);
          setIsVariableModalOpen(true);
        }
      );
    } catch {
      // ignore if dialog API unavailable
    }

    if (typeof workspace.registerButtonCallback === 'function') {
      workspace.registerButtonCallback('CREATE_VARIABLE', () => {
        setNewVariableName('');
        setVariableModalCallback(() => (name: string | null) => {
          if (name && name.trim()) {
            workspace.getVariableMap().createVariable(name.trim());
          }
        });
        setIsVariableModalOpen(true);
      });
    }

    // Hide default Blockly toolbox sidebar permanently (driven by custom left sidebar)
    const toolboxDiv = host.querySelector('.blocklyToolboxDiv') as HTMLElement | null;
    if (toolboxDiv) {
      toolboxDiv.style.display = 'none';
    }

    // Load initial XML (pending_bot_xml -> load_bot_xml -> STORAGE_KEY -> DEFAULT_STRATEGY_XML)
    let pendingXml: string | null = null;
    let loadBotXml: string | null = null;
    let storedXml: string | null = null;
    try {
      pendingXml = localStorage.getItem('pending_bot_xml');
      const pendingName = localStorage.getItem('pending_bot_name');
      loadBotXml = localStorage.getItem('load_bot_xml');
      storedXml = localStorage.getItem(STORAGE_KEY);
      if (pendingName) setBotName(pendingName);
      if (pendingXml) {
        localStorage.removeItem('pending_bot_xml');
        localStorage.removeItem('pending_bot_name');
      }
      if (loadBotXml) {
        localStorage.removeItem('load_bot_xml');
        localStorage.removeItem('load_bot_name');
      }
    } catch {
      // ignore
    }

    const finalInitialXml =
      (pendingXml && pendingXml.includes('<block') ? pendingXml : null) ||
      (loadBotXml && loadBotXml.includes('<block') ? loadBotXml : null) ||
      (storedXml && storedXml.includes('<block') ? storedXml : null) ||
      DEFAULT_STRATEGY_XML;

    const loadTimer = setTimeout(() => {
      try {
        const xmlText = finalInitialXml.trim();
        const xml =
          (Blockly as any).utils?.xml?.textToDom?.(xmlText) ||
          (Blockly as any).Xml?.textToDom?.(xmlText);
        if (workspaceRef.current && xml) {
          workspaceRef.current.clear();
          const variables = xml.getElementsByTagName('variables')[0];
          if (variables) {
            Blockly.Xml.domToVariables(variables, workspaceRef.current);
          }
          Blockly.Xml.domToWorkspace(xml, workspaceRef.current);

          setTimeout(() => {
            if (workspaceRef.current) {
              workspaceRef.current.getAllBlocks(false).forEach((b: any) => {
                if (b.initSvg) b.initSvg();
                if (b.render) b.render();
              });
              Blockly.svgResize(workspaceRef.current);
              workspaceRef.current.scrollCenter();
            }
            setIsWorkspaceLoading(false);
          }, 80);
        } else {
          setIsWorkspaceLoading(false);
        }
      } catch {
        try {
          const fallbackDom = Blockly.utils.xml.textToDom(DEFAULT_STRATEGY_XML.trim());
          workspace.clear();
          Blockly.Xml.domToWorkspace(fallbackDom, workspace);
          workspace.scrollCenter();
        } catch {
          // ignore
        }
        setIsWorkspaceLoading(false);
      }
    }, 150);

    // Sync workspace changes (auto-save XML, close flyout on canvas click, sync active market)
    let saveTimeout: ReturnType<typeof setTimeout> | null = null;
    const onWorkspaceEvent = (event: any) => {
      if (
        event.type === Blockly.Events.CLICK &&
        !event.blockId &&
        event.targetType === 'workspace'
      ) {
        const toolbox = (workspace as any).getToolbox?.();
        toolbox?.clearSelection?.();
        setActiveCategory(null);
      }

      if (event.type === Blockly.Events.UI && (event.element === 'category' || event.element === 'click')) {
        const toolbox = (workspace as any).getToolbox?.();
        if (toolbox && !toolbox.getSelectedItem?.()) {
          setActiveCategory(null);
        }
      }

      if (
        event.type === Blockly.Events.BLOCK_CHANGE ||
        event.type === Blockly.Events.BLOCK_CREATE ||
        event.type === Blockly.Events.BLOCK_MOVE
      ) {
        const marketBlock = workspace
          .getAllBlocks(false)
          .find((b) => b.type === 'trade_definition_market' || b.type === 'trade');
        if (marketBlock) {
          const symbol = marketBlock.getFieldValue('SYMBOL_LIST');
          if (symbol) {
            botEngine.getBotInterface().switchMarket(symbol);
            onSubscribeMarkets?.([symbol]).catch(() => {});
          }
        }
      }

      if (
        !workspace.isDragging() &&
        (event.type === Blockly.Events.BLOCK_MOVE ||
          event.type === Blockly.Events.BLOCK_CHANGE ||
          event.type === Blockly.Events.BLOCK_CREATE ||
          event.type === Blockly.Events.BLOCK_DELETE ||
          event.type === Blockly.Events.VAR_CREATE ||
          event.type === Blockly.Events.VAR_DELETE ||
          event.type === Blockly.Events.VAR_RENAME)
      ) {
        if (saveTimeout) clearTimeout(saveTimeout);
        saveTimeout = setTimeout(() => {
          try {
            const dom = Blockly.Xml.workspaceToDom(workspace);
            localStorage.setItem(STORAGE_KEY, Blockly.Xml.domToText(dom));
          } catch {
            // ignore
          }
        }, 600);
      }
    };

    workspace.addChangeListener(onWorkspaceEvent);

    const resizeObserver = new ResizeObserver(() => {
      Blockly.svgResize(workspace);
    });
    resizeObserver.observe(host);

    return () => {
      clearTimeout(loadTimer);
      if (saveTimeout) clearTimeout(saveTimeout);
      resizeObserver.disconnect();
      workspace.removeChangeListener(onWorkspaceEvent);
      workspace.dispose();
      workspaceRef.current = null;
      setWorkspaceInstance(null);
    };
  }, [onSubscribeMarkets]);

  // Smooth Blockly SVG resize on panel toggles
  useEffect(() => {
    const timer = setTimeout(() => {
      if (workspaceRef.current) {
        Blockly.svgResize(workspaceRef.current);
        const toolboxDiv = blocklyDiv.current?.querySelector('.blocklyToolboxDiv') as HTMLElement | null;
        if (toolboxDiv) toolboxDiv.style.display = 'none';
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [isToolboxVisible, isRunPanelOpen, activeCategory]);

  // Left sidebar category selection -> opens Blockly flyout
  const handleCategoryClick = useCallback(
    (categoryLabel: string, index: number, isSubcategory = false, subTargetIndex?: number) => {
      const ws = workspaceRef.current as any;
      if (!ws) return;
      const toolbox = ws.getToolbox?.();
      if (!toolbox) return;

      if (activeCategory === categoryLabel && !searchQuery.trim()) {
        toolbox.clearSelection?.();
        setActiveCategory(null);
        return;
      }

      const targetIndex = isSubcategory && subTargetIndex !== undefined ? subTargetIndex : index;
      setSearchQuery('');
      toolbox.selectItemByPosition?.(targetIndex);
      setActiveCategory(categoryLabel);
    },
    [activeCategory, searchQuery]
  );

  // Live block search inside flyout
  useEffect(() => {
    const ws = workspaceRef.current as any;
    if (!ws) return;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;

    try {
      const toolboxDom = Blockly.utils.xml.textToDom(TOOLBOX_XML);
      const allBlocks = Array.from(toolboxDom.getElementsByTagName('block'));
      const matched: Element[] = [];
      const seen = new Set<string>();

      for (const blk of allBlocks) {
        const type = blk.getAttribute('type') || '';
        if (!type || seen.has(type)) continue;
        const readable = type.replace(/_/g, ' ').toLowerCase();
        if (type.toLowerCase().includes(q) || readable.includes(q)) {
          seen.add(type);
          matched.push(blk.cloneNode(true) as Element);
        }
      }

      const flyout = ws.getFlyout?.();
      if (flyout && typeof flyout.show === 'function' && matched.length > 0) {
        flyout.show(matched);
        setActiveCategory('Search');
      }
    } catch {
      // ignore search parse errors
    }
  }, [searchQuery]);

  const toggleExpand = (label: string) => {
    setExpandedCategories((prev) =>
      prev.includes(label) ? prev.filter((c) => c !== label) : [...prev, label]
    );
  };

  // Toolbar actions
  const handleZoomIn = () => workspaceRef.current?.zoomCenter?.(1);
  const handleZoomOut = () => workspaceRef.current?.zoomCenter?.(-1);
  const handleResetZoom = () => {
    if (!workspaceRef.current) return;
    workspaceRef.current.setScale(0.9);
    workspaceRef.current.scrollCenter();
  };

  const confirmResetWorkspace = () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem('load_bot_xml');
      localStorage.removeItem('loaded_bot_info');
    } catch {
      // ignore
    }
    loadXmlIntoWorkspace(DEFAULT_STRATEGY_XML, 'Workspace reset to default Rise/Fall template.');
    setIsWorkspaceResetModalOpen(false);
  };

  const loadStrategyTemplate = (templateType: 'pattern_scanning' | 'higher_lower' | 'default') => {
    if (templateType === 'pattern_scanning') {
      loadXmlIntoWorkspace(
        PATTERN_STRATEGY_XML,
        'Volatility Scanner & Digit Pattern Strategy loaded!'
      );
    } else if (templateType === 'higher_lower') {
      loadXmlIntoWorkspace(
        HIGHER_LOWER_STRATEGY_XML,
        'Higher / Lower (Barrier Offset) Strategy loaded!'
      );
    } else {
      loadXmlIntoWorkspace(DEFAULT_STRATEGY_XML, 'Standard Default Rise/Fall Strategy loaded.');
    }
    setIsQuickStrategyModalOpen(false);
  };

  // Extract BotSettings for Ready Bots library sync
  const extractBotSettingsFromBlocks = useCallback((): BotSettings => {
    const ws = workspaceRef.current;
    const base: BotSettings = { ...DEFAULT_SETTINGS };
    if (!ws) return base;
    const blocks = ws.getAllBlocks(false);
    const marketBlk = blocks.find((b) => b.type === 'trade_definition_market');
    if (marketBlk) {
      base.market = marketBlk.getFieldValue('SYMBOL_LIST') || base.market;
    }
    const contractBlk = blocks.find((b) => b.type === 'trade_definition_contracttype');
    if (contractBlk) {
      const cVal = contractBlk.getFieldValue('TYPE_LIST') || 'both';
      if (cVal !== 'both') {
        base.types = [mapContractToUiType(cVal)];
      }
    }
    const purchaseBlk = blocks.find((b) => b.type === 'purchase');
    if (purchaseBlk) {
      base.types = [mapContractToUiType(purchaseBlk.getFieldValue('PURCHASE_LIST'))];
    }
    const optsBlk = blocks.find((b) => b.type === 'trade_definition_tradeoptions');
    if (optsBlk) {
      const durBlock = optsBlk.getInputTargetBlock('DURATION');
      const amtBlock = optsBlk.getInputTargetBlock('AMOUNT');
      const predBlock = optsBlk.getInputTargetBlock('PREDICTION');
      const tpBlock = optsBlk.getInputTargetBlock('TAKE_PROFIT');
      const slBlock = optsBlk.getInputTargetBlock('STOP_LOSS');
      if (durBlock?.type === 'math_number') {
        base.ticks = Math.max(1, Number(durBlock.getFieldValue('NUM')) || 1);
      }
      if (amtBlock?.type === 'math_number') {
        base.stake = Math.max(0.35, Number(amtBlock.getFieldValue('NUM')) || 1);
      }
      if (tpBlock?.type === 'math_number' && Number(tpBlock.getFieldValue('NUM')) > 0) {
        base.tp = Number(tpBlock.getFieldValue('NUM'));
      }
      if (slBlock?.type === 'math_number' && Number(slBlock.getFieldValue('NUM')) > 0) {
        base.sl = Number(slBlock.getFieldValue('NUM'));
      }
      if (predBlock?.type === 'math_number') {
        const d = Number(predBlock.getFieldValue('NUM'));
        const t = base.types[0];
        if (t === 'Differs' || t === 'Match' || t === 'Over' || t === 'Under') {
          base.digits = { ...base.digits, [t]: d };
        }
      }
    }
    return base;
  }, []);

  const confirmSave = async () => {
    if (!botName.trim()) {
      setShowNameError(true);
      return;
    }
    const ws = workspaceRef.current;
    if (!ws) return;
    const xml = Blockly.Xml.workspaceToDom(ws);
    const xmlText = Blockly.Xml.domToPrettyText(xml);

    if (saveLocation === 'ready_bots') {
      try {
        const existing = localStorage.getItem('user_ready_bots');
        const list = existing ? JSON.parse(existing) : [];
        list.unshift({
          id: `user-bot-${Date.now()}`,
          name: botName.trim(),
          description: 'User saved Blockly strategy',
          xml: xmlText,
          timestamp: Date.now(),
        });
        localStorage.setItem('user_ready_bots', JSON.stringify(list));
        await onSaveStrategy(botName.trim(), extractBotSettingsFromBlocks());
        showToast('success', `Saved "${botName.trim()}" to Ready Bots!`);
      } catch (err: any) {
        showToast('error', err?.message || 'Could not save strategy.');
      }
    } else {
      const blob = new Blob([xmlText], { type: 'text/xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${botName.trim()}.xml`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('success', `Downloaded "${botName.trim()}.xml".`);
    }

    setIsSaveModalOpen(false);
  };

  const handleFileImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const xmlText = String(e.target?.result || '');
      if (xmlText.includes('<xml') || xmlText.includes('<block')) {
        loadXmlIntoWorkspace(xmlText, `Loaded "${file.name}" into workspace.`);
        setBotName(file.name.replace(/\.xml$/i, ''));
      } else {
        showToast('error', 'Selected file is not a valid Blockly XML strategy.');
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const confirmVariableCreation = () => {
    const trimmed = newVariableName.trim();
    if (!trimmed) return;
    if (variableModalCallback) {
      variableModalCallback(trimmed);
    } else if (workspaceRef.current) {
      workspaceRef.current.getVariableMap().createVariable(trimmed);
    }
    setIsVariableModalOpen(false);
    setNewVariableName('');
    setVariableModalCallback(null);
    showToast('success', `Variable "${trimmed}" created.`);
  };

  const cancelVariableCreation = () => {
    if (variableModalCallback) {
      variableModalCallback(null);
    }
    setIsVariableModalOpen(false);
    setNewVariableName('');
    setVariableModalCallback(null);
  };

  const handleAddAlarm = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newAlarmTime) {
      showToast('error', 'Please enter a valid alarm time.');
      return;
    }
    let formattedTime = newAlarmTime.trim();
    if (formattedTime.length === 5) formattedTime = `${formattedTime}:00`;
    const item: BotBuilderAlarm = {
      id: `alarm-${Date.now()}`,
      time: formattedTime,
      label: newAlarmLabel.trim() || `Alarm ${formattedTime}`,
      enabled: true,
    };
    setAlarms((prev) => [...prev, item]);
    setNewAlarmLabel('');
    showToast('success', `Scheduled Alarm added for ${formattedTime}`);
  };

  const handleToggleAlarm = (id: string) => {
    setAlarms((prev) =>
      prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a))
    );
  };

  const handleDeleteAlarm = (id: string) => {
    setAlarms((prev) => prev.filter((a) => a.id !== id));
  };

  const handleResetSessionProfit = () => {
    cumulativeSessionProfitRef.current = 0;
    setCumulativeSessionProfit(0);
    try {
      sessionStorage.removeItem('botbuilder_cumulative_session_profit');
    } catch {
      // ignore
    }
    botEngine.resetStats();
    showToast('info', 'Auto Start session profit counter reset to $0.00.');
  };

  // Live Analysis Memo
  const analysisData = useMemo(() => {
    const activeSym = engineState.currentSymbol || '1HZ10V';
    const stored = getStoredTicksForMarket(activeSym);
    const ticks = stored.length > 0 ? stored.map((t) => t.quote) : engineState.ticks;
    const digits = stored.length > 0 ? stored.map((t) => t.lastDigit) : engineState.digits;

    const digitStats = new Array(10).fill(0);
    for (const d of digits) {
      if (d >= 0 && d <= 9) digitStats[d]++;
    }

    const recent50 = digits.slice(-50);
    const evens = recent50.filter((d) => d % 2 === 0).length;
    const odds = recent50.length - evens;
    const evenOddLabel =
      recent50.length === 0 ? 'NEUTRAL' : evens >= odds ? 'EVEN' : 'ODD';

    let ups = 0;
    let downs = 0;
    const recentTicks = ticks.slice(-15);
    for (let i = 1; i < recentTicks.length; i++) {
      if (recentTicks[i] > recentTicks[i - 1]) ups++;
      else if (recentTicks[i] < recentTicks[i - 1]) downs++;
    }
    const riseFallLabel =
      recentTicks.length < 2 ? 'NEUTRAL' : ups >= downs ? 'RISE' : 'FALL';

    let mostFrequent = 0;
    let leastFrequent = 0;
    let maxCount = -1;
    let minCount = Infinity;
    digitStats.forEach((cnt, d) => {
      if (cnt > maxCount) {
        maxCount = cnt;
        mostFrequent = d;
      }
      if (cnt < minCount) {
        minCount = cnt;
        leastFrequent = d;
      }
    });

    const allDiffers = getAllMarketDifferSignals();
    const differSig =
      allDiffers.find((s) => s.symbol === activeSym) ||
      (() => {
        const d = computeDiffersSignal(digits, activeSym);
        return {
          symbol: activeSym,
          label: MARKET_NAMES[activeSym] || activeSym,
          prediction: d.prediction,
          confidence: d.confidence,
          pct: d.pct,
        };
      })();
    const ouSig = computeOverUnderSignal(digits, activeSym, 4, 4);
    const accuSig = computeAccumulatorSignal(ticks, digits, activeSym);
    const accuNoiseSig = computeAccuNoiseSignal(ticks, activeSym);
    const matchSig = computeMatchSignal(digits);

    return {
      symbol: activeSym,
      symbolName: MARKET_NAMES[activeSym] || activeSym,
      pipSize: MARKET_PIP_SIZES[activeSym] || '0.01',
      ticks,
      digits,
      digitStats,
      lastTick: ticks.length > 0 ? ticks[ticks.length - 1] : 0,
      lastDigit: digits.length > 0 ? digits[digits.length - 1] : null,
      differSig,
      ouSig,
      accuSig,
      accuNoiseSig,
      matchSig,
      evenOddLabel,
      riseFallLabel,
      mostFrequent,
      leastFrequent,
    };
  }, [engineState.currentSymbol, engineState.ticks, engineState.digits, multiTicks]);

  const stats = engineState.stats;
  const activeSessionProfit = Number(
    (cumulativeSessionProfit + (stats.totalProfit || 0)).toFixed(2)
  );
  const displayBalance =
    connected && account?.connected ? Number(account.balance ?? 0) : Number(engineState.balance ?? 0);
  const displayCurrency = account?.currency || engineState.currency || currency || 'USD';
  const accountIsDemo = (account?.accountType || engineState.accountType) === 'DEMO';

  // Session transactions filtered by sessionStartTime
  const sessionTxs = useMemo(
    () =>
      engineState.trades
        .filter((t) => (t.createdAt || 0) >= botEngine.sessionStartTime)
        .slice(0, 60),
    [engineState.trades]
  );

  // Transaction Row renderer matching reference design
  const renderTransactionRow = (
    tx: BuilderTradeRecord,
    isSubRow = false,
    legIndex = 0
  ) => {
    const isPending = tx.status === 'pending';
    return (
      <div
        key={tx.id}
        className={cn(
          'grid grid-cols-3 px-3 py-3.5 border-b border-[#2d2f2f]/30 hover:bg-[#1a1c1c] items-center relative overflow-hidden',
          isPending && 'bg-[#1a1c1c]/30',
          isSubRow && 'pl-8 py-2 bg-[#0e0e0e]/20'
        )}
      >
        {isPending && (
          <div className="absolute inset-x-0 bottom-0 h-[1px] bg-gradient-to-r from-transparent via-[#00a79e]/50 to-transparent animate-shimmer" />
        )}

        {/* Left: Market + Contract Icons */}
        <div className="flex items-center space-x-2 mr-3">
          <MarketLogo
            symbol={tx.symbol}
            className={cn(isSubRow ? 'w-6 h-6' : 'w-8 h-8', 'rounded-lg shadow-lg')}
          />
          <div
            className={cn(
              isSubRow ? 'w-6 h-6' : 'w-8 h-8',
              'bg-[#2d2f2f]/30 rounded-lg flex items-center justify-center border border-[#3d3f3f]/30 overflow-hidden'
            )}
          >
            <div className="flex items-center justify-center backdrop-blur-sm w-full h-full p-1 text-[#818cf8]">
              {tx.contractType ? (
                <ContractIcon type={tx.contractType} className="w-full h-full" />
              ) : (
                <LayoutGrid size={isSubRow ? 12 : 18} />
              )}
            </div>
          </div>
        </div>

        {/* Middle: Entry / Exit Spots */}
        <div className="flex flex-col items-center space-y-1 overflow-hidden">
          <div className="flex items-center space-x-2">
            {isSubRow ? (
              <div
                className={cn(
                  'w-2.5 h-2.5 rounded-full shrink-0',
                  legIndex === 0 ? 'bg-[#ff444f]' : 'border border-[#aaaaaa]'
                )}
              />
            ) : (
              <div className="w-[12px] h-[12px] rounded-full bg-[#ff444f] flex items-center justify-center p-[2px] shadow-[0_0_8px_rgba(255,68,79,0.25)] shrink-0">
                <div className="w-full h-full rounded-full bg-white" />
              </div>
            )}
            {isPending && !tx.entrySpot && !tx.isVirtual ? (
              <div className="h-3 w-16 bg-[#0a0b0d] rounded animate-pulse" />
            ) : (
              <span
                className={cn(
                  isSubRow ? 'text-[10px]' : 'text-[12px]',
                  'font-black text-white tracking-widest truncate'
                )}
              >
                {formatSpotDisplay(tx.entrySpot)}
              </span>
            )}
          </div>
          <div className="flex items-center space-x-2">
            <div className="w-[12px] h-[12px] rounded-full border-2 border-[#444444] shrink-0 overflow-hidden relative">
              {isPending && (
                <motion.div
                  className="absolute inset-0 bg-[#00a79e]"
                  animate={{ opacity: [0.2, 0.8, 0.2] }}
                  transition={{ duration: 0.8, repeat: Infinity }}
                />
              )}
            </div>
            {isPending && !tx.exitSpot ? (
              <div className="h-3 w-14 bg-[#0a0b0d] rounded animate-pulse opacity-50" />
            ) : (
              <span
                className={cn(
                  isSubRow ? 'text-[9px]' : 'text-[11px]',
                  'font-bold tracking-tight truncate',
                  isPending ? 'text-[#00a79e]/70' : 'text-[#888888]'
                )}
              >
                {formatSpotDisplay(tx.exitSpot)}
              </span>
            )}
          </div>
        </div>

        {/* Right: Stake + P/L */}
        <div className="flex flex-col items-end space-y-1">
          <div
            className={cn(
              isSubRow ? 'text-[11px]' : 'text-[13px]',
              'font-black text-white flex items-center gap-1.5'
            )}
          >
            {Number(tx.buyPrice || 0).toFixed(2)}{' '}
            <span className="text-[9px] text-[#888] font-bold opacity-70">{displayCurrency}</span>
            {tx.isVirtual && (
              <span className="text-[8px] bg-amber-500/10 text-amber-500 px-1.5 py-0.5 rounded uppercase font-black tracking-wider leading-none">
                Virtual
              </span>
            )}
          </div>

          {isPending ? (
            <div
              className={cn(
                isSubRow ? 'text-[12px]' : 'text-[14px]',
                'font-black tracking-tighter flex items-baseline gap-0.5 opacity-60 animate-[pulse_0.8s_ease-in-out_infinite]',
                tx.profit >= 0 ? 'text-[#00a79e]' : 'text-[#ff444f]'
              )}
            >
              <span>
                {tx.profit >= 0 ? '+' : ''}
                {Number(tx.profit || 0).toFixed(2)}
              </span>
              <span className="text-[9px] font-bold">{displayCurrency}</span>
            </div>
          ) : (
            <div className="flex flex-col items-end">
              <div
                className={cn(
                  isSubRow ? 'text-[12px]' : 'text-[14px]',
                  'font-black tracking-tighter flex items-baseline gap-0.5',
                  tx.profit >= 0 ? 'text-[#00a79e]' : 'text-[#ff444f]'
                )}
              >
                <span>
                  {tx.profit >= 0 ? '+' : ''}
                  {Number(tx.profit || 0).toFixed(2)}
                </span>
                <span className="text-[9px] font-bold">{displayCurrency}</span>
              </div>
              {tx.isVirtual && (
                <span className="text-[8px] text-[#aaaaaa]/60 uppercase font-black tracking-wider mt-0.5">
                  Virtual Trade
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-[calc(100dvh-122px)] md:h-[calc(100dvh-64px)] bg-[#0e0e0e] text-white overflow-hidden font-sans relative select-none">
      {/* Subtle Toast Banner */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className={cn(
              'fixed top-16 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-lg border text-xs font-bold shadow-2xl flex items-center gap-2',
              toast.type === 'error'
                ? 'bg-[#2a0f14] border-[#ff444f]/60 text-[#ff9aa2]'
                : toast.type === 'success'
                ? 'bg-[#082422] border-[#00a79e]/60 text-[#5eead4]'
                : 'bg-[#151717] border-[#2d2f2f] text-white'
            )}
          >
            <span>{toast.text}</span>
            <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Left Sidebar (Blocks Menu) */}
        <AnimatePresence>
          {isToolboxVisible && (
            <motion.aside
              key="sidebar-toolbox"
              initial={isMobile ? { x: -64 } : { width: 0 }}
              animate={isMobile ? { x: 0 } : { width: 256 }}
              exit={isMobile ? { x: -64 } : { width: 0 }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
              className={cn(
                'border-r border-[#2d2f2f] bg-[#151717] flex flex-col shrink-0 overflow-hidden shadow-2xl lg:shadow-none',
                'fixed top-16 bottom-[58px] md:bottom-0 left-0 w-16 z-30 lg:w-64 lg:static lg:inset-auto lg:h-full'
              )}
            >
              <div className="p-2 lg:p-4 shrink-0">
                <div className="flex items-center justify-center mb-4 lg:hidden">
                  <button
                    onClick={() => setIsToolboxVisible(false)}
                    className="p-1 text-[#aaaaaa] hover:text-white"
                  >
                    <X size={20} />
                  </button>
                </div>
                <button
                  onClick={() => setIsQuickStrategyModalOpen(true)}
                  className="w-full bg-[#ff444f] hover:bg-[#ff444f]/90 text-white font-bold py-2 lg:py-2.5 rounded transition-colors mb-4 flex items-center justify-center shadow-md active:scale-95 cursor-pointer"
                >
                  <Zap size={18} className="lg:mr-2" />
                  <span className="hidden lg:inline">Quick strategy</span>
                </button>

                <div className="hidden lg:flex items-center justify-between text-sm font-bold mb-2 px-1 text-[#aaaaaa]">
                  <span>Blocks menu</span>
                  <ChevronRight size={16} className="rotate-90" />
                </div>

                <div className="relative mb-2 hidden lg:block">
                  <Search
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[#aaaaaa]"
                    size={16}
                  />
                  <input
                    type="text"
                    placeholder="Search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-[#0e0e0e] border border-[#2d2f2f] rounded py-2 pl-10 pr-4 text-sm text-white focus:outline-none focus:border-[#ff444f] transition-colors"
                  />
                </div>
              </div>

              <nav className="flex-1 overflow-y-auto custom-scrollbar">
                {TOOLBOX_MENU_ITEMS.filter(
                  (item) =>
                    item.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
                    item.subcategories?.some((sub) =>
                      sub.label.toLowerCase().includes(searchQuery.toLowerCase())
                    )
                ).map((item) => {
                  const isExpanded = expandedCategories.includes(item.label);
                  const hasSubcategories = Boolean(item.subcategories);
                  const Icon = item.icon;

                  return (
                    <div key={item.label} className="border-b border-[#2d2f2f]/50">
                      <button
                        onClick={() => {
                          handleCategoryClick(item.label, item.index);
                          if (hasSubcategories) {
                            toggleExpand(item.label);
                          }
                        }}
                        className={cn(
                          'w-full flex items-center justify-center lg:justify-between px-2 lg:px-4 py-3 text-sm transition-colors hover:bg-[#1a1c1c] cursor-pointer',
                          activeCategory === item.label
                            ? 'text-white bg-[#1a1c1c]'
                            : 'text-[#aaaaaa] hover:text-white'
                        )}
                        title={item.label}
                      >
                        <div className="flex items-center">
                          <Icon size={18} className="lg:mr-3 shrink-0" />
                          <span className="hidden lg:inline truncate max-w-[140px]">
                            {item.label}
                          </span>
                        </div>
                        {hasSubcategories && (
                          <ChevronRight
                            size={16}
                            className={cn(
                              'hidden lg:block transition-transform',
                              isExpanded && 'rotate-90'
                            )}
                          />
                        )}
                      </button>

                      {hasSubcategories && isExpanded && item.subcategories && (
                        <div className="bg-[#0e0e0e]/50 py-1 hidden lg:block">
                          {item.subcategories.map((sub) => (
                            <button
                              key={sub.label}
                              onClick={() =>
                                handleCategoryClick(sub.label, sub.targetIndex, true, sub.targetIndex)
                              }
                              className={cn(
                                'w-full text-left px-10 py-2 text-xs transition-colors hover:text-white cursor-pointer',
                                activeCategory === sub.label
                                  ? 'text-white font-bold'
                                  : 'text-[#888888]'
                              )}
                            >
                              {sub.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </nav>
            </motion.aside>
          )}
        </AnimatePresence>

        {/* Blocks Sidebar Mobile Overlay */}
        <AnimatePresence>
          {isToolboxVisible && isMobile && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed top-16 bottom-[58px] md:bottom-0 inset-x-0 bg-black/60 backdrop-blur-sm z-[28] lg:hidden"
              onClick={() => setIsToolboxVisible(false)}
            />
          )}
        </AnimatePresence>

        {/* Workspace Area */}
        <main className="flex-1 flex flex-col relative bg-[#0e0e0e] min-w-0">
          {/* Top Toolbar */}
          <div className="h-12 border-b border-[#2d2f2f] flex items-center px-2 lg:px-4 space-x-2 lg:space-x-4 bg-[#151717] shrink-0 overflow-x-auto no-scrollbar">
            <div className="flex items-center space-x-2 border-r border-[#2d2f2f] pr-2 lg:pr-4">
              <button
                onClick={() => setIsToolboxVisible((v) => !v)}
                className={cn(
                  'flex items-center space-x-2 px-2 lg:px-3 py-1.5 rounded text-sm font-bold transition-colors cursor-pointer',
                  isToolboxVisible
                    ? 'bg-[#ff444f] text-white'
                    : 'text-[#aaaaaa] hover:text-white hover:bg-[#2d2f2f]'
                )}
              >
                <Layout size={18} />
                <span className="hidden lg:inline">Blocks</span>
              </button>
              <button
                onClick={() => setIsRunPanelOpen((v) => !v)}
                className={cn(
                  'hidden md:flex items-center space-x-2 px-2 lg:px-3 py-1.5 rounded text-sm font-bold transition-colors cursor-pointer',
                  isRunPanelOpen
                    ? 'bg-[#ff444f] text-white'
                    : 'text-[#aaaaaa] hover:text-white hover:bg-[#2d2f2f]'
                )}
              >
                <Activity size={18} />
                <span className="hidden lg:inline">Run Panel</span>
              </button>
            </div>

            <div className="flex items-center space-x-1 border-r border-[#2d2f2f] pr-2 lg:pr-4">
              <button
                onClick={() => {
                  setIsSaveModalOpen(true);
                  setShowNameError(false);
                }}
                className="p-2 text-[#aaaaaa] hover:text-white hover:bg-[#2d2f2f] rounded transition-colors cursor-pointer"
                title="Save"
              >
                <Save size={18} />
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="p-2 text-[#aaaaaa] hover:text-white hover:bg-[#2d2f2f] rounded transition-colors cursor-pointer"
                title="Import XML"
              >
                <FolderOpen size={18} />
              </button>
              <button
                onClick={() => setIsQuickStrategyModalOpen(true)}
                className="p-2 text-[#aaaaaa] hover:text-white hover:bg-[#2d2f2f] rounded transition-colors cursor-pointer"
                title="Quick Strategy"
              >
                <Zap size={18} />
              </button>
              <button
                onClick={() => setIsTutorialModalOpen(true)}
                className="p-2 text-[#aaaaaa] hover:text-white hover:bg-[#2d2f2f] rounded transition-colors hidden lg:block cursor-pointer"
                title="Tutorial"
              >
                <HelpCircle size={18} />
              </button>
            </div>

            <div className="flex items-center space-x-1">
              <button
                onClick={handleZoomIn}
                className="p-2 text-[#aaaaaa] hover:text-white hover:bg-[#2d2f2f] rounded transition-colors cursor-pointer"
                title="Zoom In"
              >
                <Plus size={18} />
              </button>
              <button
                onClick={handleZoomOut}
                className="p-2 text-[#aaaaaa] hover:text-white hover:bg-[#2d2f2f] rounded transition-colors cursor-pointer"
                title="Zoom Out"
              >
                <Minus size={18} />
              </button>
              <button
                onClick={handleResetZoom}
                className="p-2 text-[#aaaaaa] hover:text-white hover:bg-[#2d2f2f] rounded transition-colors cursor-pointer"
                title="Reset Zoom"
              >
                <RotateCcw size={18} />
              </button>
              <button
                onClick={() => setIsWorkspaceResetModalOpen(true)}
                className="p-2 text-[#ff444f] hover:bg-[#ff444f]/10 rounded transition-colors cursor-pointer"
                title="Reset Workspace"
              >
                <RotateCw size={18} />
              </button>
            </div>
          </div>

          {isWorkspaceLoading && (
            <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#0e1117]/80 backdrop-blur-sm">
              <div className="w-12 h-12 border-4 border-[#00a79e] border-t-transparent rounded-full animate-spin mb-4" />
              <p className="text-white font-bold animate-pulse">Initializing Workspace...</p>
              <p className="text-[#888888] text-xs mt-2">Loading blocks and strategy...</p>
            </div>
          )}

          {/* Blockly Canvas */}
          <div className="flex-1 flex flex-col min-h-0 relative overflow-hidden">
            <div
              ref={blocklyDiv}
              className={cn(
                'flex-1 w-full theme--dark',
                activeCategory && 'flyout-open',
                isMobile && !isRunPanelOpen && 'pb-24'
              )}
            />

            {/* Mobile Bottom Bar */}
            {isMobile && !isRunPanelOpen && !isAIAssistantOpen && (
              <div className="fixed bottom-[58px] md:bottom-0 left-0 right-0 z-30 bg-[#0e0e0e] border-t border-[#2d2f2f] p-3 flex flex-col items-center gap-1 shadow-[0_-4px_20px_rgba(0,0,0,0.5)]">
                <button
                  onClick={() => setIsRunPanelOpen(true)}
                  className="text-[#aaaaaa] hover:text-white transition-colors p-1"
                >
                  <ChevronUp size={24} />
                </button>
                <div className="flex w-full gap-2 items-center pr-[68px] md:pr-0">
                  <button
                    onClick={handleRunBot}
                    className={cn(
                      'flex items-center justify-center px-4 h-12 rounded font-bold text-sm transition-all min-w-[100px] cursor-pointer',
                      engineState.isBotRunning
                        ? 'bg-[#ff444f] text-white'
                        : 'bg-[#00a79e] text-white'
                    )}
                  >
                    {engineState.isBotRunning ? (
                      <Square size={18} fill="currentColor" className="mr-2" />
                    ) : (
                      <Play size={18} fill="currentColor" className="mr-2" />
                    )}
                    <span>{engineState.isBotRunning ? 'Stop' : 'Run'}</span>
                  </button>

                  <div className="flex-1 h-12 border border-[#2d2f2f] rounded bg-[#151717] flex flex-col items-center justify-center relative overflow-hidden">
                    <span className="text-[11px] text-white font-black z-10 uppercase tracking-widest px-2 truncate">
                      {engineState.botStatus}
                    </span>
                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/40">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${engineState.progress}%` }}
                        className="h-full bg-[#00a79e]"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileImport}
            accept=".xml"
            className="hidden"
          />
        </main>

        {/* Right Sidebar (Run Panel) */}
        <AnimatePresence>
          {isRunPanelOpen && (
            <motion.aside
              key={isMobile ? 'sidebar-run-panel-mobile' : 'sidebar-run-panel-desktop'}
              initial={isMobile ? { y: '100%', width: '100%' } : { width: 0 }}
              animate={isMobile ? { y: 0, width: '100%' } : { width: 320 }}
              exit={isMobile ? { y: '100%', width: '100%' } : { width: 0 }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
              className={cn(
                'border-[#2d2f2f] bg-[#151717] flex flex-col shrink-0 overflow-hidden',
                isMobile
                  ? 'fixed top-16 bottom-[58px] md:bottom-0 left-0 right-0 w-full z-30 shadow-2xl'
                  : 'lg:static lg:h-full lg:border-l shadow-none'
              )}
            >
              {/* Header */}
              {isMobile ? (
                <button
                  type="button"
                  onClick={() => setIsRunPanelOpen(false)}
                  aria-label="Collapse Run Panel"
                  className="flex items-center justify-center w-full h-10 border-b border-[#2d2f2f] bg-[#0e0e0e] text-[#aaaaaa] hover:text-white hover:bg-[#151717] transition-colors shrink-0 cursor-pointer"
                >
                  <ChevronDown size={22} />
                </button>
              ) : (
                <div className="flex items-center h-14 border-b border-[#2d2f2f] bg-[#0e0e0e] p-2 space-x-2 shrink-0">
                  <button
                    onClick={handleRunBot}
                    className={cn(
                      'flex items-center justify-center px-4 h-10 rounded font-bold text-sm transition-all min-w-[100px] cursor-pointer',
                      engineState.isBotRunning
                        ? 'bg-[#ff444f] hover:bg-[#ff444f]/90 text-white'
                        : 'bg-[#00a79e] hover:bg-[#00a79e]/90 text-white'
                    )}
                  >
                    {engineState.isBotRunning ? (
                      <Square size={16} fill="currentColor" className="mr-2" />
                    ) : (
                      <Play size={16} fill="currentColor" className="mr-2" />
                    )}
                    <span>{engineState.isBotRunning ? 'Stop' : 'Run'}</span>
                  </button>
                  <div className="flex-1 h-10 border border-[#2d2f2f] rounded bg-[#0e0e0e] flex flex-col items-center justify-center relative overflow-hidden group">
                    <div className="flex items-center space-x-2 z-10 px-2 max-w-full">
                      <span
                        className={cn(
                          'text-[11px] text-white font-black flex items-center tracking-[0.1em] uppercase transition-all duration-300 truncate',
                          engineState.isBotRunning && 'opacity-90'
                        )}
                        style={{
                          textShadow: '1.5px 0 #ff444f, -1.5px 0 #00a79e',
                        }}
                      >
                        {engineState.botStatus}
                      </span>
                    </div>

                    {engineState.isBotRunning && (
                      <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-[#1a1c1c]">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${engineState.progress}%` }}
                          transition={{ duration: 0.3, ease: 'easeOut' }}
                          className="h-full bg-[#00a79e] relative"
                        >
                          {engineState.progress > 0 && engineState.progress < 100 && (
                            <motion.div
                              animate={{ scale: [1, 1.25, 1] }}
                              transition={{ repeat: Infinity, duration: 1 }}
                              className="absolute right-0 top-1/2 -translate-y-1/2 w-2.5 h-2.5 bg-[#ff444f] rounded-full shadow-[0_0_10px_rgba(255,68,79,0.8)] z-20"
                            />
                          )}
                        </motion.div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* RunPanel Tabs */}
              <div className="flex border-b border-[#2d2f2f] h-12 bg-[#151717] shrink-0">
                {(
                  [
                    { id: 'summary', label: 'Summary' },
                    { id: 'analysis', label: 'Analysis' },
                    { id: 'transactions', label: 'Transactions' },
                    { id: 'journal', label: 'Journal' },
                  ] as Array<{ id: RunPanelTab; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'flex-1 flex items-center justify-center text-xs sm:text-sm font-bold transition-colors relative cursor-pointer',
                      activeTab === tab.id ? 'text-white' : 'text-[#aaaaaa] hover:text-white'
                    )}
                  >
                    {tab.label}
                    {activeTab === tab.id && (
                      <div className="absolute bottom-0 left-3 right-3 h-0.5 bg-[#ff444f]" />
                    )}
                  </button>
                ))}
              </div>

              {/* RunPanel Tab Content */}
              <div className="flex-1 overflow-y-auto custom-scrollbar bg-[#151717] min-h-0">
                {activeTab === 'summary' && (
                  <div className="p-4 space-y-4">
                    <div className="bg-[#0e0e0e] p-4 rounded border border-[#2d2f2f]">
                      <h4 className="text-xs font-bold text-[#aaaaaa] mb-3 uppercase tracking-wider">
                        Account Summary
                      </h4>
                      <div className="space-y-2">
                        <div className="flex justify-between">
                          <span className="text-xs text-[#888888]">Active Market</span>
                          <span className="text-xs font-bold text-white truncate max-w-[160px]">
                            {analysisData.symbolName}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-xs text-[#888888]">Total Runs</span>
                          <span className="text-xs font-bold text-white">{stats.noOfRuns}</span>
                        </div>
                        <div className="flex justify-between items-center h-4">
                          <span className="text-xs text-[#888888]">Trading Mode</span>
                          <div className="flex items-center gap-1.5">
                            {botEngine.isContinuousTradingActive() && (
                              <span
                                className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                title="Continuous Real Trading after signal is active"
                              >
                                CONT AFTER SIGNAL
                              </span>
                            )}
                            <span
                              className={cn(
                                'text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider',
                                botEngine.getVirtualMode() === 'virtual'
                                  ? 'bg-[#818cf8]/20 text-[#818cf8]'
                                  : 'bg-[#ff444f]/20 text-[#ff444f]'
                              )}
                            >
                              {botEngine.getVirtualMode()}
                            </span>
                          </div>
                        </div>
                        <div className="flex justify-between items-center h-4">
                          <span className="text-xs text-[#888888]">Current Balance</span>
                          <div className="flex items-center space-x-2">
                            {accountIsDemo && connected && (
                              <button
                                onClick={() => setIsDemoResetModalOpen(true)}
                                className="text-[10px] bg-[#2d2f2f] hover:bg-[#3d3f3f] text-[#aaaaaa] hover:text-white px-2 py-0.5 rounded transition-colors cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                            {!connected && !engineState.isBotRunning ? (
                              <div className="h-3 w-16 bg-[#1f2121] rounded relative overflow-hidden">
                                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[rgba(212,175,55,0.25)] to-transparent bg-[length:200%_100%] animate-[moveShimmer_1.5s_infinite_linear]" />
                              </div>
                            ) : (
                              <span className="text-xs font-bold text-white">
                                {displayBalance.toFixed(2)} {displayCurrency}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex justify-between items-center">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs text-[#888888]">Total Profit/Loss</span>
                            <button
                              type="button"
                              onClick={() => botEngine.resetStats()}
                              title="Clear Total Profit & Stats"
                              className="p-0.5 text-[#888888] hover:text-[#ff444f] transition-colors cursor-pointer"
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                          <span
                            className={cn(
                              'text-xs font-bold',
                              stats.totalProfit > 0
                                ? 'text-[#00a79e]'
                                : stats.totalProfit < 0
                                ? 'text-[#ff444f]'
                                : 'text-white'
                            )}
                          >
                            {Number(stats.totalProfit || 0).toFixed(2)} {displayCurrency}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-xs text-[#888888]">Total Payout</span>
                          <span className="text-xs font-bold text-white">
                            {Number(stats.totalPayout || 0).toFixed(2)} {displayCurrency}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-xs text-[#888888]">Win Rate</span>
                          <span className="text-xs font-bold text-white">
                            {stats.noOfRuns > 0
                              ? ((stats.contractsWon / stats.noOfRuns) * 100).toFixed(1)
                              : 0}
                            %
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="bg-[#0e0e0e] p-4 rounded border border-[#2d2f2f]">
                      <h4 className="text-xs font-bold text-[#aaaaaa] mb-3 uppercase tracking-wider">
                        Trade Limits
                      </h4>
                      <div className="space-y-4">
                        <div className="space-y-1.5">
                          <label className="text-[10px] text-[#888888] uppercase font-bold">
                            Take Profit ({displayCurrency})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={Number.isNaN(takeProfit) ? '' : takeProfit}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setTakeProfit(Number.isNaN(val) ? 0 : Math.max(0, val));
                            }}
                            placeholder="0 (Disabled)"
                            className="w-full bg-[#151717] border border-[#2d2f2f] rounded p-2 text-xs text-white outline-none focus:border-[#00a79e] transition-colors"
                            disabled={engineState.isBotRunning}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[10px] text-[#888888] uppercase font-bold">
                            Stop Loss ({displayCurrency})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={Number.isNaN(stopLoss) ? '' : stopLoss}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setStopLoss(Number.isNaN(val) ? 0 : Math.max(0, val));
                            }}
                            placeholder="0 (Disabled)"
                            className="w-full bg-[#151717] border border-[#2d2f2f] rounded p-2 text-xs text-white outline-none focus:border-[#ff444f] transition-colors"
                            disabled={engineState.isBotRunning}
                          />
                        </div>
                        <p className="text-[9px] text-[#555555] italic">
                          Set above 0 to automatically stop when these limits are reached.
                        </p>
                      </div>
                    </div>

                    <div className="bg-[#0e0e0e] p-4 rounded border border-[#2d2f2f]">
                      <h4 className="text-xs font-bold text-[#aaaaaa] mb-3 uppercase tracking-wider">
                        Last Contract
                      </h4>
                      {engineState.trades.length > 0 ? (
                        <div className="space-y-2">
                          <div className="flex justify-between">
                            <span className="text-xs text-[#888888]">Result</span>
                            <span
                              className={cn(
                                'text-xs font-bold',
                                engineState.trades[0].status === 'won'
                                  ? 'text-[#00a79e]'
                                  : engineState.trades[0].status === 'lost'
                                  ? 'text-[#ff444f]'
                                  : 'text-amber-400'
                              )}
                            >
                              {engineState.trades[0].status.toUpperCase()}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-xs text-[#888888]">Profit</span>
                            <span
                              className={cn(
                                'text-xs font-bold',
                                engineState.trades[0].profit >= 0
                                  ? 'text-[#00a79e]'
                                  : 'text-[#ff444f]'
                              )}
                            >
                              {Number(engineState.trades[0].profit || 0).toFixed(2)}{' '}
                              {displayCurrency}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[10px] text-[#555] italic">No contracts yet</p>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'analysis' && (
                  <div className="p-4 space-y-4">
                    {/* Auto Reset & Start After Take Profit */}
                    <div
                      className={cn(
                        'p-3.5 rounded-xl border flex flex-col gap-3 transition-all',
                        autoRestartAfterTp
                          ? 'border-emerald-500/40 bg-emerald-950/20 shadow-lg shadow-emerald-500/5'
                          : 'bg-[#0e0e0e] border-[#2d2f2f]'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            disabled={engineState.isBotRunning}
                            onClick={() => {
                              if (!engineState.isBotRunning && activeSessionProfit !== 0) {
                                handleResetSessionProfit();
                              }
                            }}
                            className={cn(
                              'w-8 h-8 rounded-lg flex items-center justify-center border shrink-0 transition-all',
                              autoRestartAfterTp
                                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                                : 'bg-[#141622] border-[#292c3d] text-slate-400',
                              !engineState.isBotRunning &&
                                activeSessionProfit !== 0 &&
                                'cursor-pointer hover:border-emerald-400 hover:text-white'
                            )}
                            title={
                              !engineState.isBotRunning && activeSessionProfit !== 0
                                ? 'Click to reset session profit counter'
                                : undefined
                            }
                          >
                            <RotateCcw size={15} />
                          </button>
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold font-mono text-white">
                                Auto Reset & Start After TP
                              </span>
                              <span
                                className={cn(
                                  'px-1.5 py-0.2 rounded text-[9px] font-mono font-bold uppercase',
                                  autoRestartAfterTp
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                    : 'bg-slate-800 text-slate-400'
                                )}
                              >
                                {autoRestartAfterTp ? 'ENABLED' : 'OFF'}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              Automatically resets & restarts after Take Profit until Overall TP is reached
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={engineState.isBotRunning}
                          onClick={() => setAutoRestartAfterTp((v) => !v)}
                          className={cn(
                            'relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-50',
                            autoRestartAfterTp ? 'bg-emerald-500' : 'bg-zinc-700'
                          )}
                        >
                          <span
                            className={cn(
                              'pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out mt-0.5 ml-0.5',
                              autoRestartAfterTp ? 'translate-x-4' : 'translate-x-0'
                            )}
                          />
                        </button>
                      </div>

                      <div className="pt-2 border-t border-[#2d2f2f] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <label className="text-[10px] font-mono font-semibold text-slate-300 flex items-center gap-1">
                            <Target size={12} className="text-emerald-400" />
                            <span>Overall TP Limit ($):</span>
                          </label>
                          <span
                            className={cn(
                              'text-[10px] font-mono font-semibold',
                              activeSessionProfit > 0
                                ? 'text-emerald-300'
                                : activeSessionProfit < 0
                                ? 'text-rose-400'
                                : 'text-slate-300'
                            )}
                          >
                            {activeSessionProfit >= 0
                              ? `+$${activeSessionProfit.toFixed(2)}`
                              : `-$${Math.abs(activeSessionProfit).toFixed(2)}`}{' '}
                            / ${autoRestartMaxTp.toFixed(2)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <div className="relative flex-1">
                            <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-mono font-bold">
                              $
                            </span>
                            <input
                              type="number"
                              step="1"
                              min="1"
                              disabled={engineState.isBotRunning}
                              value={autoRestartMaxTp}
                              onChange={(e) =>
                                setAutoRestartMaxTp(
                                  Math.max(1, parseFloat(e.target.value) || 50)
                                )
                              }
                              className="w-full pl-5 pr-2 py-1 bg-[#12141f] border border-[#232638] rounded-lg text-xs font-mono text-emerald-300 font-bold focus:outline-none focus:border-emerald-500/60 disabled:opacity-50"
                            />
                          </div>
                          {[20, 50, 100, 200].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              disabled={engineState.isBotRunning}
                              onClick={() => setAutoRestartMaxTp(preset)}
                              className={cn(
                                'px-1.5 py-1 rounded border text-[9px] font-mono font-semibold transition-all disabled:opacity-50 cursor-pointer',
                                autoRestartMaxTp === preset
                                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 font-bold'
                                  : 'bg-[#141622] border-[#292c3d] text-slate-400 hover:text-white'
                              )}
                            >
                              +${preset}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Real-Time Alarm Scheduler */}
                    <div className="bg-[#0e0e0e] p-4 rounded border border-[#2d2f2f] space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Bell
                            className={cn(
                              'w-4 h-4',
                              isAlarmSchedulerEnabled
                                ? 'text-[#ff444f] animate-pulse'
                                : 'text-slate-500'
                            )}
                          />
                          <span className="text-[11px] font-bold text-[#aaaaaa] uppercase tracking-wider">
                            Alarm Scheduler
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {isAlarmSchedulerEnabled ? (
                            <span className="font-mono text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded font-bold">
                              {currentTimeStr || '00:00:00'}
                            </span>
                          ) : (
                            <span className="text-[9px] text-slate-500 bg-slate-800/60 px-1.5 py-0.5 rounded font-bold uppercase">
                              Off
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setIsAlarmSchedulerEnabled((v) => !v)}
                            className={cn(
                              'relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none',
                              isAlarmSchedulerEnabled ? 'bg-[#ff444f]' : 'bg-[#2d2f2f]'
                            )}
                          >
                            <span
                              className={cn(
                                'pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out',
                                isAlarmSchedulerEnabled ? 'translate-x-4' : 'translate-x-0'
                              )}
                            />
                          </button>
                        </div>
                      </div>

                      {isAlarmSchedulerEnabled && (
                        <div className="space-y-3 pt-2 border-t border-[#2d2f2f]">
                          <form onSubmit={handleAddAlarm} className="space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="time"
                                step="1"
                                value={newAlarmTime}
                                onChange={(e) => setNewAlarmTime(e.target.value)}
                                className="w-full bg-[#151717] border border-[#2d2f2f] text-white text-xs font-mono font-bold rounded px-2 py-1.5 outline-none focus:border-[#ff444f]"
                              />
                              <input
                                type="text"
                                placeholder="Label"
                                value={newAlarmLabel}
                                onChange={(e) => setNewAlarmLabel(e.target.value)}
                                className="w-full bg-[#151717] border border-[#2d2f2f] text-white text-xs font-bold rounded px-2 py-1.5 outline-none focus:border-[#ff444f]"
                              />
                            </div>
                            <button
                              type="submit"
                              className="w-full py-1.5 bg-[#ff444f]/10 hover:bg-[#ff444f]/20 border border-[#ff444f]/30 text-[#ff444f] font-bold text-[11px] uppercase tracking-wider rounded transition-all flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Plus size={13} />
                              <span>Add Alarm Schedule</span>
                            </button>
                          </form>

                          <div className="space-y-1.5 max-h-[150px] overflow-y-auto custom-scrollbar">
                            {alarms.length === 0 ? (
                              <div className="text-center py-2 text-[10px] text-[#555555] italic">
                                No alarms set.
                              </div>
                            ) : (
                              alarms.map((alarm) => (
                                <div
                                  key={alarm.id}
                                  className={cn(
                                    'flex items-center justify-between p-2 rounded border text-xs',
                                    alarm.enabled
                                      ? 'bg-[#151717] border-[#2d2f2f] text-white'
                                      : 'bg-[#0e0e0e] border-[#222428] text-slate-500 opacity-60'
                                  )}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <Clock
                                      size={13}
                                      className={
                                        alarm.enabled
                                          ? 'text-[#ff444f] shrink-0'
                                          : 'text-slate-600 shrink-0'
                                      }
                                    />
                                    <div className="min-w-0">
                                      <div className="font-mono font-bold text-xs">
                                        {alarm.time}
                                      </div>
                                      {alarm.label && (
                                        <div className="text-[9px] text-[#888888] truncate">
                                          {alarm.label}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleAlarm(alarm.id)}
                                      className={cn(
                                        'px-2 py-0.5 text-[9px] font-bold uppercase rounded border cursor-pointer',
                                        alarm.enabled
                                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                          : 'bg-slate-800/50 border-slate-700 text-slate-400'
                                      )}
                                    >
                                      {alarm.enabled ? 'ON' : 'OFF'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteAlarm(alarm.id)}
                                      className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Tick Analysis & Live Tool Signals */}
                    <div className="bg-[#0e0e0e] p-4 rounded border border-[#2d2f2f]">
                      <h4 className="text-xs font-bold text-[#aaaaaa] mb-3 uppercase tracking-wider">
                        Tick Analysis
                      </h4>
                      <div className="space-y-3">
                        <div className="flex justify-between items-center">
                          <span className="text-[11px] text-[#888888]">Symbol</span>
                          <div className="flex items-center space-x-2">
                            <div className="scale-75 origin-right">
                              <MarketLogo symbol={analysisData.symbol} />
                            </div>
                            <span className="text-xs font-bold text-white truncate max-w-[140px]">
                              {analysisData.symbolName}
                            </span>
                          </div>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-[11px] text-[#888888]">Pip Size</span>
                          <span className="text-xs font-bold text-white">
                            {analysisData.pipSize}
                          </span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-[11px] text-[#888888]">Last Tick</span>
                          <span className="text-xs font-bold text-[#00a79e]">
                            {analysisData.lastTick ? analysisData.lastTick.toFixed(2) : '0.00'}
                          </span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-[11px] text-[#888888]">Last Digit</span>
                          <div className="w-8 h-8 rounded-full bg-[#2d2f2f] flex items-center justify-center border border-[#ff444f]/30">
                            <span className="text-sm font-bold text-[#ff444f]">
                              {analysisData.lastDigit ?? '-'}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-2.5 pt-3 border-t border-[#2d2f2f] mt-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-[#aaaaaa] uppercase tracking-wider">
                              Analysis Tool Signals
                            </span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded font-mono font-bold bg-[#00a79e]/15 text-[#00a79e] border border-[#00a79e]/30">
                              Live Sync
                            </span>
                          </div>

                          {/* Over/Under Signal */}
                          <div className="p-2.5 rounded-lg bg-[#141617] border border-[#262829] space-y-1.5">
                            <div className="flex justify-between items-center">
                              <div className="flex items-center space-x-1.5">
                                <Compass className="w-3.5 h-3.5 text-[#00a79e]" />
                                <span className="text-[10px] text-white font-bold uppercase tracking-wider">
                                  Over / Under
                                </span>
                              </div>
                              <span
                                className={cn(
                                  'text-[10px] font-black px-2 py-0.5 rounded font-mono',
                                  analysisData.ouSig.direction === 'OVER'
                                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                    : analysisData.ouSig.direction === 'UNDER'
                                    ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                                    : 'bg-[#2d2f2f] text-[#888888]'
                                )}
                              >
                                {analysisData.ouSig.direction === 'OVER'
                                  ? 'BUY OVER 1'
                                  : analysisData.ouSig.direction === 'UNDER'
                                  ? 'BUY UNDER 8'
                                  : 'NEUTRAL'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[9px] text-[#777777] font-mono pt-1 border-t border-[#222425]">
                              <span>
                                O: {Math.round(analysisData.ouSig.overPct)}% | U:{' '}
                                {Math.round(analysisData.ouSig.underPct)}%
                              </span>
                              <span className="text-[#00a79e] font-semibold">
                                Net: {analysisData.ouSig.netConfidence}%
                              </span>
                            </div>
                          </div>

                          {/* Differ Signal */}
                          <div className="p-2.5 rounded-lg bg-[#141617] border border-[#262829] space-y-1.5">
                            <div className="flex justify-between items-center">
                              <div className="flex items-center space-x-1.5">
                                <Target className="w-3.5 h-3.5 text-purple-400" />
                                <span className="text-[10px] text-white font-bold uppercase tracking-wider">
                                  Differs Target
                                </span>
                              </div>
                              <span className="text-[10px] font-black px-2 py-0.5 rounded font-mono bg-purple-500/20 text-purple-300 border border-purple-500/30">
                                Avoid {analysisData.differSig.prediction}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[9px] text-[#777777] font-mono pt-1 border-t border-[#222425]">
                              <span>Freq: {analysisData.differSig.pct.toFixed(1)}%</span>
                              <span className="text-emerald-400 font-semibold">
                                {analysisData.differSig.confidence}% Conf
                              </span>
                            </div>
                          </div>

                          {/* Accumulator */}
                          <div className="p-2.5 rounded-lg bg-[#141617] border border-[#262829] space-y-1.5">
                            <div className="flex justify-between items-center">
                              <div className="flex items-center space-x-1.5">
                                <Activity className="w-3.5 h-3.5 text-blue-400" />
                                <span className="text-[10px] text-white font-bold uppercase tracking-wider">
                                  Accumulator
                                </span>
                              </div>
                              <span
                                className={cn(
                                  'text-[10px] font-black px-2 py-0.5 rounded font-mono',
                                  analysisData.accuSig.isNeutral5050
                                    ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/50 animate-pulse'
                                    : 'bg-[#2d2f2f] text-slate-400'
                                )}
                              >
                                {analysisData.accuSig.isNeutral5050
                                  ? 'BUY ACCU (50/50)'
                                  : analysisData.accuSig.action}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[9px] text-[#777777] font-mono pt-1 border-t border-[#222425]">
                              <span>
                                Up: {analysisData.accuSig.upPressure}% | Down:{' '}
                                {analysisData.accuSig.downPressure}%
                              </span>
                              <span className="text-amber-400 font-bold">
                                Noise: {analysisData.accuNoiseSig.metrics.noiseScore}
                              </span>
                            </div>
                          </div>

                          {/* Trend & Classic Digits */}
                          <div className="pt-2 border-t border-[#222425] space-y-2">
                            <div className="flex justify-between items-center">
                              <span className="text-[10px] text-[#888888] uppercase font-bold">
                                Trend Signal
                              </span>
                              <span
                                className={cn(
                                  'text-[10px] font-bold px-2 py-0.5 rounded',
                                  analysisData.riseFallLabel === 'RISE'
                                    ? 'bg-[#00a79e]/20 text-[#00a79e]'
                                    : analysisData.riseFallLabel === 'FALL'
                                    ? 'bg-[#ff444f]/20 text-[#ff444f]'
                                    : 'bg-[#2d2f2f] text-[#aaaaaa]'
                                )}
                              >
                                {analysisData.riseFallLabel}
                              </span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-[10px] text-[#888888] uppercase font-bold">
                                Even/Odd Balance
                              </span>
                              <span
                                className={cn(
                                  'text-[10px] font-bold px-2 py-0.5 rounded',
                                  analysisData.evenOddLabel === 'EVEN'
                                    ? 'bg-[#00a79e]/20 text-[#00a79e]'
                                    : analysisData.evenOddLabel === 'ODD'
                                    ? 'bg-[#ff444f]/20 text-[#ff444f]'
                                    : 'bg-[#2d2f2f] text-[#aaaaaa]'
                                )}
                              >
                                {analysisData.evenOddLabel}
                              </span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-[10px] text-[#888888] uppercase font-bold">
                                Most Frequent Digit
                              </span>
                              <span className="text-xs font-bold text-white bg-[#2d2f2f] w-6 h-6 flex items-center justify-center rounded-full">
                                {analysisData.mostFrequent}
                              </span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-[10px] text-[#888888] uppercase font-bold">
                                Least Frequent Digit
                              </span>
                              <span className="text-xs font-bold text-white bg-[#ff444f]/20 w-6 h-6 flex items-center justify-center rounded-full border border-[#ff444f]/30">
                                {analysisData.leastFrequent}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Digit Distribution Circles */}
                    <div className="bg-[#0e0e0e] p-4 rounded border border-[#2d2f2f]">
                      <h4 className="text-xs font-bold text-[#aaaaaa] mb-4 uppercase tracking-wider">
                        Digit Distribution (Last 200)
                      </h4>
                      <div className="grid grid-cols-5 gap-y-6 gap-x-2 mt-2 pb-2">
                        {(() => {
                          const total = analysisData.digitStats.reduce((a, b) => a + b, 0);
                          if (total === 0) {
                            return (
                              <div className="col-span-5 text-center py-4 text-[#555] text-xs italic">
                                Waiting for tick data...
                              </div>
                            );
                          }
                          const sorted = analysisData.digitStats
                            .map((c, i) => ({ digit: i, count: c }))
                            .sort((a, b) => a.count - b.count);
                          const leastDigit = sorted[0].digit;
                          const secondLeastDigit = sorted[1].digit;
                          const mostDigit = sorted[9].digit;
                          const secondMostDigit = sorted[8].digit;

                          return analysisData.digitStats.map((count, digit) => {
                            const pct = total > 0 ? (count / total) * 100 : 0;
                            const isLeast = digit === leastDigit;
                            const isSecondLeast = digit === secondLeastDigit;
                            const isMost = digit === mostDigit;
                            const isSecondMost = digit === secondMostDigit;
                            const isLatest = analysisData.lastDigit === digit;

                            return (
                              <div key={digit} className="flex flex-col items-center relative">
                                <div
                                  className={cn(
                                    'w-11 h-11 rounded-full border-[2.5px] flex flex-col items-center justify-center bg-[#111213] transition-colors relative z-10 shadow-lg',
                                    isLeast
                                      ? 'border-[#ff444f]'
                                      : isSecondLeast
                                      ? 'border-[#f59e0b]'
                                      : isMost
                                      ? 'border-[#00a79e]'
                                      : isSecondMost
                                      ? 'border-[#3b82f6]'
                                      : 'border-[#2d2f2f]'
                                  )}
                                >
                                  <span className="text-[12px] font-black text-white leading-none">
                                    {digit}
                                  </span>
                                  <span className="text-[8px] text-slate-400 font-medium leading-none mt-1">
                                    {pct.toFixed(1)}%
                                  </span>
                                </div>
                                {isLatest && (
                                  <motion.div
                                    initial={{ opacity: 0, y: -5 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    className="absolute -bottom-4 text-[#ff444f] text-[10px]"
                                  >
                                    ▲
                                  </motion.div>
                                )}
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    {/* Recent Ticks */}
                    <div className="bg-[#0e0e0e] p-4 rounded border border-[#2d2f2f]">
                      <h4 className="text-xs font-bold text-[#aaaaaa] mb-3 uppercase tracking-wider">
                        Recent Ticks
                      </h4>
                      <div className="h-24 flex items-end space-x-0.5">
                        {(() => {
                          const displayTicks = analysisData.ticks.slice(-80);
                          if (displayTicks.length === 0) return null;
                          const min = Math.min(...displayTicks);
                          const max = Math.max(...displayTicks);
                          const range = max - min;
                          return displayTicks.map((tick, i) => {
                            const height = range > 0 ? ((tick - min) / range) * 100 : 50;
                            return (
                              <div
                                key={i}
                                className="flex-1 bg-[#00a79e]/30 hover:bg-[#00a79e] transition-colors rounded-t-sm"
                                style={{ height: `${Math.max(5, height)}%` }}
                                title={tick.toString()}
                              />
                            );
                          });
                        })()}
                      </div>
                      <div className="flex justify-between mt-2">
                        <span className="text-[9px] text-[#555]">
                          {analysisData.ticks[0]?.toFixed(2) || '--'}
                        </span>
                        <span className="text-[9px] text-[#555]">
                          {analysisData.ticks[analysisData.ticks.length - 1]?.toFixed(2) || '--'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'transactions' && (
                  <div className="flex flex-col h-full">
                    <div className="p-4 flex justify-between items-center bg-[#151717]/50 border-b border-[#2d2f2f] shrink-0">
                      <button
                        onClick={() => {
                          const data = JSON.stringify(engineState.trades, null, 2);
                          const blob = new Blob([data], { type: 'application/json' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `transactions-${Date.now()}.json`;
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                        className="flex items-center space-x-2 px-3 py-1.5 border border-[#2d2f2f] rounded text-[10px] font-bold text-[#aaaaaa] hover:text-white hover:bg-[#2d2f2f] transition-colors cursor-pointer"
                      >
                        <Download size={12} />
                        <span>Export All</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-3 px-4 py-2 text-[10px] uppercase tracking-wider font-bold text-[#aaaaaa] border-b border-[#2d2f2f] shrink-0">
                      <span>Type</span>
                      <span className="text-center">Entry/Exit spot</span>
                      <span className="text-right">Buy price and P/L</span>
                    </div>

                    <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar">
                      <AnimatePresence initial={false}>
                        {(() => {
                          if (sessionTxs.length === 0) {
                            return (
                              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center mt-10">
                                <Package size={64} className="text-[#2d2f2f] mb-4" />
                                <h3 className="text-sm font-bold text-[#aaaaaa] mb-2">
                                  There are no transactions to display
                                </h3>
                                <p className="text-xs text-[#555]">Here are the possible reasons:</p>
                                <ul className="text-xs text-[#555] list-disc list-inside mt-2 space-y-0.5">
                                  <li>The bot is not running</li>
                                  <li>The stats are cleared</li>
                                </ul>
                              </div>
                            );
                          }

                          const items: (BuilderTradeRecord | BuilderTradeRecord[])[] = [];
                          const batchMap = new Map<string, BuilderTradeRecord[]>();

                          sessionTxs.forEach((tx) => {
                            if (tx.batchId) {
                              if (!batchMap.has(tx.batchId)) {
                                const batch = [tx];
                                batchMap.set(tx.batchId, batch);
                                items.push(batch);
                              } else {
                                batchMap.get(tx.batchId)!.push(tx);
                              }
                            } else {
                              items.push(tx);
                            }
                          });

                          return items.map((item) => {
                            const isBatch = Array.isArray(item);
                            const firstTx = isBatch ? item[0] : item;
                            const itemId = (isBatch ? firstTx.batchId : firstTx.id) || firstTx.timestamp;

                            if (isBatch) {
                              const totalBatchProfit = item.reduce(
                                (sum, t) => sum + Number(t.profit || 0),
                                0
                              );
                              const allFinished = item.every((t) => t.status !== 'pending');
                              return (
                                <motion.div
                                  key={itemId}
                                  initial={{ x: 320, opacity: 0 }}
                                  animate={{ x: 0, opacity: 1 }}
                                  className="border-b border-[#2d2f2f]/30"
                                >
                                  <div className="px-3 py-1 flex items-center justify-between bg-[#1a1c1c]/80 border-y border-[#2d2f2f]/20">
                                    <div className="flex items-center space-x-2">
                                      <div className="flex -space-x-1 items-center">
                                        <Layers size={10} className="text-[#00a79e] relative z-10" />
                                        <Layers
                                          size={10}
                                          className="text-[#00a79e] opacity-40 translate-x-0.5 translate-y-0.5"
                                        />
                                      </div>
                                      <span className="text-[9px] font-black text-[#00a79e] uppercase tracking-tighter">
                                        Synced Dual Order
                                      </span>
                                    </div>
                                    {allFinished ? (
                                      <div
                                        className={cn(
                                          'flex items-center space-x-1.5',
                                          totalBatchProfit >= 0 ? 'text-[#00a79e]' : 'text-[#ff444f]'
                                        )}
                                      >
                                        <span className="text-[8px] font-bold uppercase opacity-50">
                                          Combined:
                                        </span>
                                        <span className="text-[11px] font-black tracking-tight">
                                          {totalBatchProfit >= 0 ? '+' : ''}
                                          {totalBatchProfit.toFixed(2)}
                                          <span className="text-[8px] ml-0.5 opacity-70">
                                            {displayCurrency}
                                          </span>
                                        </span>
                                      </div>
                                    ) : (
                                      <div className="flex items-center space-x-1.5">
                                        <span className="text-[8px] font-black text-[#00a79e] uppercase animate-pulse">
                                          Purchasing...
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                  {item.map((subTx, idx) =>
                                    renderTransactionRow(subTx, true, idx)
                                  )}
                                </motion.div>
                              );
                            }

                            return (
                              <motion.div
                                key={itemId}
                                initial={{ x: 320, opacity: 0 }}
                                animate={{ x: 0, opacity: 1 }}
                                exit={{ x: -320, opacity: 0 }}
                                transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                              >
                                {renderTransactionRow(item)}
                              </motion.div>
                            );
                          });
                        })()}
                      </AnimatePresence>
                    </div>
                  </div>
                )}

                {activeTab === 'journal' && (
                  <div className="flex flex-col h-full">
                    <div className="flex-1 overflow-y-auto p-2 space-y-1 custom-scrollbar">
                      {engineState.journals.length > 0 ? (
                        engineState.journals.slice(0, 100).map((msg) => (
                          <div
                            key={msg.id}
                            className="text-[11px] p-2 rounded bg-[#0e0e0e] border-l-2 border-[#2d2f2f]"
                            style={{
                              borderLeftColor:
                                msg.type === 'error'
                                  ? '#ff444f'
                                  : msg.type === 'success'
                                  ? '#00a79e'
                                  : msg.type === 'warn'
                                  ? '#ffc107'
                                  : '#2196F3',
                            }}
                          >
                            <div className="flex justify-between mb-1">
                              <span className="text-[9px] text-[#555]">{msg.timestamp}</span>
                              <span className="text-[9px] uppercase font-bold opacity-70">
                                {msg.type}
                              </span>
                            </div>
                            <p className="text-white break-words">{msg.message}</p>
                          </div>
                        ))
                      ) : (
                        <div className="p-4 text-center text-[#aaaaaa] text-sm">
                          Journal is empty.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Stats Footer */}
              <div className="p-4 border-t border-[#2d2f2f] bg-[#0e0e0e] shrink-0">
                <div className="flex justify-end mb-2 relative">
                  <button
                    onClick={() => setShowWhatsThis((v) => !v)}
                    className="text-[10px] text-[#aaaaaa] hover:text-white underline decoration-dotted cursor-pointer"
                  >
                    What&apos;s this?
                  </button>
                  {showWhatsThis && (
                    <div className="absolute bottom-5 right-0 w-60 bg-[#151717] border border-[#2d2f2f] rounded-lg p-3 text-[10px] text-[#aaaaaa] shadow-2xl z-30 leading-relaxed">
                      Live execution metrics for the currently running Blockly strategy. Reset clears session counters without affecting your Deriv account balance.
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-y-4 mb-5">
                  <div className="text-center">
                    <p className="text-[11px] text-[#aaaaaa] font-bold mb-1">Total stake</p>
                    <p className="text-xs font-bold text-white">
                      {Number(stats.totalStake || 0).toFixed(2)} {displayCurrency}
                    </p>
                  </div>
                  <div className="text-center">
                    <p className="text-[11px] text-[#aaaaaa] font-bold mb-1">Total payout</p>
                    <p className="text-xs font-bold text-white">
                      {Number(stats.totalPayout || 0).toFixed(2)} {displayCurrency}
                    </p>
                  </div>
                  <div className="text-center">
                    <p className="text-[11px] text-[#aaaaaa] font-bold mb-1">No. of runs</p>
                    <p className="text-xs font-bold text-white">{stats.noOfRuns}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-[11px] text-[#aaaaaa] font-bold mb-1">Contracts lost</p>
                    <p className="text-xs font-bold text-white">{stats.contractsLost}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-[11px] text-[#aaaaaa] font-bold mb-1">Contracts won</p>
                    <p className="text-xs font-bold text-white">{stats.contractsWon}</p>
                  </div>
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-1 mb-1">
                      <p className="text-[11px] text-[#aaaaaa] font-bold">Total profit/loss</p>
                      <button
                        type="button"
                        onClick={() => botEngine.resetStats()}
                        title="Clear Total Profit & Stats"
                        className="p-0.5 text-[#aaaaaa] hover:text-[#ff444f] transition-colors cursor-pointer"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                    <p
                      className={cn(
                        'text-xs font-bold',
                        stats.totalProfit > 0
                          ? 'text-[#00a79e]'
                          : stats.totalProfit < 0
                          ? 'text-[#ff444f]'
                          : 'text-white'
                      )}
                    >
                      {Number(stats.totalProfit || 0).toFixed(2)} {displayCurrency}
                    </p>
                  </div>
                </div>

                {/* Auto Reset Quick Switch */}
                <div className="flex items-center justify-between mb-2 px-2.5 py-1.5 bg-[#151717] rounded border border-[#2d2f2f]">
                  <div className="flex items-center gap-2">
                    <div
                      className={cn(
                        'w-1.5 h-1.5 rounded-full',
                        isAutoResetEnabled ? 'bg-[#00a79e] animate-pulse' : 'bg-slate-600'
                      )}
                    />
                    <span className="text-[10px] font-bold text-[#aaaaaa] uppercase tracking-wider">
                      Auto Reset on Stop
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !isAutoResetEnabled;
                      setIsAutoResetEnabled(next);
                      botEngine.addJournal(
                        'info',
                        `Auto Reset on Stop ${next ? 'ACTIVATED' : 'DEACTIVATED'}`
                      );
                    }}
                    className={cn(
                      'relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors duration-200 ease-in-out focus:outline-none',
                      isAutoResetEnabled ? 'bg-[#ff444f]' : 'bg-[#2d2f2f]'
                    )}
                    title="Automatically trigger Reset & Ok dialog when bot stops"
                  >
                    <span
                      className={cn(
                        'pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out',
                        isAutoResetEnabled ? 'translate-x-3' : 'translate-x-0'
                      )}
                    />
                  </button>
                </div>

                <button
                  onClick={() => {
                    clearAutoResetTimers();
                    setIsAutoConfirmingReset(false);
                    setIsResetModalOpen(true);
                  }}
                  disabled={engineState.isBotRunning}
                  className={cn(
                    'w-full border border-[#2d2f2f] text-white font-bold py-2 rounded transition-colors text-sm cursor-pointer',
                    engineState.isBotRunning ? 'opacity-50 cursor-not-allowed' : 'hover:bg-[#2d2f2f]'
                  )}
                >
                  Reset
                </button>
              </div>

              {/* Mobile Run Controls Footer */}
              {isMobile && (
                <div className="p-4 bg-[#0e0e0e] border-t border-[#2d2f2f] shrink-0">
                  <div className="flex gap-2 items-center pr-[68px] md:pr-0">
                    <button
                      onClick={handleRunBot}
                      className={cn(
                        'flex items-center justify-center h-12 px-8 rounded-lg font-black text-base transition-all cursor-pointer',
                        engineState.isBotRunning
                          ? 'bg-[#ff444f] text-white'
                          : 'bg-[#00a79e] text-white'
                      )}
                    >
                      {engineState.isBotRunning ? (
                        <Square size={18} fill="currentColor" className="mr-2" />
                      ) : (
                        <Play size={18} fill="currentColor" className="mr-2" />
                      )}
                      <span>{engineState.isBotRunning ? 'Stop' : 'Run'}</span>
                    </button>
                    <div className="flex-1 h-12 border border-[#2d2f2f] rounded-lg bg-[#151717] flex flex-col items-center justify-center relative overflow-hidden">
                      <span className="text-[11px] text-white font-black z-10 uppercase tracking-widest px-2 text-center truncate">
                        {engineState.botStatus}
                      </span>
                      <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/40">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${engineState.progress}%` }}
                          className="h-full bg-[#00a79e]"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {/* Save Strategy Modal */}
      <AnimatePresence>
        {isSaveModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#151717] w-full max-w-md rounded-lg overflow-hidden border border-[#2d2f2f] shadow-2xl"
            >
              <div className="flex items-center justify-between p-4 border-b border-[#2d2f2f]">
                <h2 className="text-white font-bold text-lg">Save strategy</h2>
                <button
                  onClick={() => setIsSaveModalOpen(false)}
                  className="text-[#aaaaaa] hover:text-white transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-6">
                <p className="text-[#aaaaaa] text-sm leading-relaxed">
                  Enter your bot name, choose to save locally as XML or to Ready Bots, and hit{' '}
                  <span className="font-bold text-white">Save</span>.
                </p>
                <div className="space-y-2">
                  <div
                    className={cn(
                      'relative rounded border transition-all duration-200',
                      showNameError
                        ? 'border-[#ff444f]'
                        : 'border-[#2d2f2f] focus-within:border-[#00a79e]'
                    )}
                  >
                    <input
                      type="text"
                      value={botName}
                      onChange={(e) => {
                        setBotName(e.target.value);
                        if (e.target.value.trim()) setShowNameError(false);
                      }}
                      placeholder="Bot name"
                      className="w-full bg-transparent p-3 text-white outline-none placeholder:text-[#555555]"
                      autoFocus
                    />
                  </div>
                  {showNameError && (
                    <p className="text-[#ff444f] text-xs">Strategy name cannot be empty</p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <button
                    onClick={() => setSaveLocation('local')}
                    className={cn(
                      'flex flex-col items-center justify-center p-6 rounded-lg border-2 transition-all duration-200 space-y-3 cursor-pointer',
                      saveLocation === 'local'
                        ? 'border-[#00a79e] bg-[#00a79e]/5'
                        : 'border-[#2d2f2f] hover:border-[#3d3f3f] text-[#555555]'
                    )}
                  >
                    <div
                      className={cn(
                        'w-16 h-12 flex items-center justify-center rounded bg-[#0e1117]',
                        saveLocation === 'local' ? 'text-[#00a79e]' : 'text-[#555555]'
                      )}
                    >
                      <Monitor size={32} />
                    </div>
                    <span
                      className={cn(
                        'font-bold text-sm',
                        saveLocation === 'local' ? 'text-white' : 'text-[#555555]'
                      )}
                    >
                      Local XML
                    </span>
                  </button>
                  <button
                    onClick={() => setSaveLocation('ready_bots')}
                    className={cn(
                      'flex flex-col items-center justify-center p-6 rounded-lg border-2 transition-all duration-200 space-y-3 cursor-pointer',
                      saveLocation === 'ready_bots'
                        ? 'border-[#00a79e] bg-[#00a79e]/5'
                        : 'border-[#2d2f2f] hover:border-[#3d3f3f] text-[#555555]'
                    )}
                  >
                    <div
                      className={cn(
                        'w-16 h-12 flex items-center justify-center rounded bg-[#0e1117]',
                        saveLocation === 'ready_bots' ? 'text-[#00a79e]' : 'text-[#555555]'
                      )}
                    >
                      <Zap size={32} />
                    </div>
                    <span
                      className={cn(
                        'font-bold text-sm',
                        saveLocation === 'ready_bots' ? 'text-white' : 'text-[#555555]'
                      )}
                    >
                      Ready Bots
                    </span>
                  </button>
                </div>
              </div>
              <div className="p-4 bg-[#0e1117] flex justify-end space-x-3">
                <button
                  onClick={() => setIsSaveModalOpen(false)}
                  className="px-6 py-2 rounded border border-[#2d2f2f] text-white font-bold hover:bg-[#2d2f2f] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmSave}
                  className="px-8 py-2 rounded bg-[#ff444f] text-white font-bold hover:bg-[#ff444f]/90 transition-colors cursor-pointer"
                >
                  Save
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Quick Strategy Modal */}
      <AnimatePresence>
        {isQuickStrategyModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#151717] w-full max-w-lg rounded-xl overflow-hidden border border-[#2d2f2f] shadow-2xl"
            >
              <div className="flex items-center justify-between p-4 border-b border-[#2d2f2f] bg-[#121414]">
                <div className="flex items-center space-x-2">
                  <Zap className="text-[#ff444f]" size={20} />
                  <h2 className="text-white font-bold text-lg">Quick Strategy Templates</h2>
                </div>
                <button
                  onClick={() => setIsQuickStrategyModalOpen(false)}
                  className="text-[#aaaaaa] hover:text-white transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto custom-scrollbar">
                <p className="text-[#aaaaaa] text-xs leading-relaxed">
                  Select a ready-to-run strategy to instantly load onto your workspace.
                </p>

                <div className="p-4 rounded-xl border border-purple-500/30 bg-purple-950/20 hover:border-purple-500/60 transition-all space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">
                      Volatility 10 (1s) to 100 Multi-Market Scanner
                    </span>
                    <span className="text-[10px] font-mono bg-purple-500/20 text-purple-300 border border-purple-500/30 px-1.5 py-0.5 rounded font-bold">
                      NEW
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Scans synthetic indices for statistical digit patterns (Differs 9 → Under 9 → Under 8) with market rotation after win.
                  </p>
                  <button
                    onClick={() => loadStrategyTemplate('pattern_scanning')}
                    className="w-full py-2.5 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Zap size={15} />
                    <span>Load Volatility Scanner & Digit Pattern Strategy</span>
                  </button>
                </div>

                <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-950/20 hover:border-amber-500/60 transition-all space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">
                      Higher / Lower (Barrier Offset) Strategy
                    </span>
                    <span className="text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-bold">
                      5 TICKS
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Offset +0.37 target barrier contract with conditional win/loss journal updates and TP/SL controls.
                  </p>
                  <button
                    onClick={() => loadStrategyTemplate('higher_lower')}
                    className="w-full py-2.5 rounded-lg bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Zap size={15} />
                    <span>Load Higher / Lower Strategy</span>
                  </button>
                </div>

                <div className="p-4 rounded-xl border border-[#2d2f2f] bg-[#121414] hover:border-[#3d3f3f] transition-all space-y-3">
                  <div>
                    <span className="text-sm font-bold text-white">
                      Standard Default Rise / Fall Strategy
                    </span>
                    <p className="text-xs text-[#888888] mt-1">
                      Baseline Rise/Fall block setup on Volatility 10 (1s) with sell and trade-again loops.
                    </p>
                  </div>
                  <button
                    onClick={() => loadStrategyTemplate('default')}
                    className="w-full py-2.5 rounded-lg bg-[#2d2f2f] hover:bg-[#3d3f3f] text-slate-200 font-bold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    Load Standard Default Strategy
                  </button>
                </div>
              </div>

              <div className="p-4 bg-[#0e1117] flex justify-end">
                <button
                  onClick={() => setIsQuickStrategyModalOpen(false)}
                  className="px-6 py-2 rounded border border-[#2d2f2f] text-white font-bold hover:bg-[#2d2f2f] transition-colors text-xs cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* New Variable Modal */}
      <AnimatePresence>
        {isVariableModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#151717] w-full max-w-md rounded-lg overflow-hidden border border-[#2d2f2f] shadow-2xl"
            >
              <div className="flex items-center justify-between p-4 border-b border-[#2d2f2f]">
                <h2 className="text-white font-bold text-lg">New variable</h2>
                <button
                  onClick={cancelVariableCreation}
                  className="text-[#aaaaaa] hover:text-white transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <p className="text-[#aaaaaa] text-sm">Enter the name for your new variable.</p>
                <input
                  type="text"
                  value={newVariableName}
                  onChange={(e) => setNewVariableName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') confirmVariableCreation();
                    if (e.key === 'Escape') cancelVariableCreation();
                  }}
                  placeholder="Variable name"
                  className="w-full bg-transparent border border-[#2d2f2f] focus:border-[#00a79e] rounded p-3 text-white outline-none placeholder:text-[#555555]"
                  autoFocus
                />
              </div>
              <div className="p-4 bg-[#0e1117] flex justify-end space-x-3">
                <button
                  onClick={cancelVariableCreation}
                  className="px-6 py-2 rounded border border-[#2d2f2f] text-white font-bold hover:bg-[#2d2f2f] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmVariableCreation}
                  className="px-8 py-2 rounded bg-[#ff444f] text-white font-bold hover:bg-[#ff444f]/90 transition-colors cursor-pointer"
                >
                  Create
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Bot Input Prompt Modal */}
      <AnimatePresence>
        {promptModal.open && (
          <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#151717] w-full max-w-md rounded-lg border border-[#2d2f2f] shadow-2xl overflow-hidden"
            >
              <div className="p-4 border-b border-[#2d2f2f] flex items-center justify-between">
                <h3 className="text-base font-bold text-white">{promptModal.title}</h3>
              </div>
              <div className="p-5 space-y-4">
                <p className="text-xs text-[#aaaaaa]">{promptModal.message}</p>
                <input
                  type="text"
                  value={promptModal.value}
                  onChange={(e) =>
                    setPromptModal((prev) => ({ ...prev, value: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      promptResolverRef.current?.(promptModal.value);
                      promptResolverRef.current = null;
                      setPromptModal((prev) => ({ ...prev, open: false }));
                    }
                  }}
                  className="w-full bg-[#0e0e0e] border border-[#2d2f2f] focus:border-[#00a79e] rounded p-3 text-sm text-white outline-none"
                  autoFocus
                />
              </div>
              <div className="p-4 bg-[#0e1117] flex justify-end gap-2">
                <button
                  onClick={() => {
                    promptResolverRef.current?.('');
                    promptResolverRef.current = null;
                    setPromptModal((prev) => ({ ...prev, open: false }));
                  }}
                  className="px-4 py-2 rounded border border-[#2d2f2f] text-xs font-bold text-white hover:bg-[#2d2f2f]"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    promptResolverRef.current?.(promptModal.value);
                    promptResolverRef.current = null;
                    setPromptModal((prev) => ({ ...prev, open: false }));
                  }}
                  className="px-6 py-2 rounded bg-[#00a79e] text-xs font-bold text-white hover:bg-[#00a79e]/90"
                >
                  Submit
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Reset Stats Confirmation Modal */}
      <AnimatePresence>
        {isResetModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
              onClick={() => {
                clearAutoResetTimers();
                setIsResetModalOpen(false);
              }}
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="relative w-full max-w-md bg-[#151717] border border-[#2d2f2f] rounded-lg shadow-2xl overflow-hidden"
            >
              <div className="p-6">
                <div className="flex justify-between items-start mb-4">
                  <h3 className="text-lg font-bold text-white">Are you sure?</h3>
                  <button
                    onClick={() => {
                      clearAutoResetTimers();
                      setIsResetModalOpen(false);
                    }}
                    className="text-[#aaaaaa] hover:text-white transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>
                <p className="text-sm text-[#aaaaaa] leading-relaxed mb-6">
                  This will clear all data in the summary, transactions, and journal panels. All counters will be reset to zero.
                </p>
                {isAutoConfirmingReset && (
                  <div className="flex items-center gap-2 text-xs text-[#ff444f] font-bold mb-6 bg-[#ff444f]/10 border border-[#ff444f]/30 px-3 py-2 rounded-md animate-pulse">
                    <RefreshCw size={13} className="animate-spin" />
                    <span>Auto Reset: Pressing Ok automatically...</span>
                  </div>
                )}
                <div className="flex justify-end space-x-3">
                  <button
                    onClick={() => {
                      clearAutoResetTimers();
                      setIsResetModalOpen(false);
                    }}
                    className="px-6 py-2 rounded border border-[#2d2f2f] text-white font-bold text-sm hover:bg-[#2d2f2f] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      clearAutoResetTimers();
                      botEngine.resetStats();
                      setPrintMessage(null);
                      setIsResetModalOpen(false);
                    }}
                    className={cn(
                      'px-8 py-2 rounded bg-[#ff444f] text-white font-bold text-sm hover:bg-[#ff444f]/90 transition-all flex items-center gap-2 cursor-pointer',
                      isAutoConfirmingReset &&
                        'ring-2 ring-white ring-offset-2 ring-offset-[#151717] scale-105'
                    )}
                  >
                    {isAutoConfirmingReset && <RefreshCw size={14} className="animate-spin" />}
                    <span>Ok</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Reset Demo Balance Modal */}
      <AnimatePresence>
        {isDemoResetModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
              onClick={() => setIsDemoResetModalOpen(false)}
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="relative w-full max-w-md bg-[#151717] border border-[#2d2f2f] rounded-lg shadow-2xl overflow-hidden"
            >
              <div className="p-6">
                <div className="flex justify-between items-start mb-4">
                  <h3 className="text-lg font-bold text-white">Reset Demo Balance?</h3>
                  <button
                    onClick={() => setIsDemoResetModalOpen(false)}
                    className="text-[#aaaaaa] hover:text-white transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>
                <p className="text-sm text-[#aaaaaa] leading-relaxed mb-8">
                  This will reset your demo account balance to $10,000 USD. Are you sure you want to proceed?
                </p>
                <div className="flex justify-end space-x-3">
                  <button
                    onClick={() => setIsDemoResetModalOpen(false)}
                    className="px-6 py-2 rounded border border-[#2d2f2f] text-white font-bold text-sm hover:bg-[#2d2f2f] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={async () => {
                      const ok = await botEngine.resetDemoBalance();
                      if (ok) showToast('success', 'Demo balance topped up to $10,000 USD.');
                      setIsDemoResetModalOpen(false);
                    }}
                    className="px-8 py-2 rounded bg-[#ff444f] text-white font-bold text-sm hover:bg-[#ff444f]/90 transition-colors cursor-pointer"
                  >
                    Reset Balance
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Workspace Reset Confirmation Modal */}
      <AnimatePresence>
        {isWorkspaceResetModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
              onClick={() => setIsWorkspaceResetModalOpen(false)}
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="relative w-full max-w-[400px] bg-[#151717] border border-[#2d2f2f] rounded-lg shadow-2xl overflow-hidden"
            >
              <div className="p-6">
                <div className="flex justify-between items-start mb-2">
                  <h3 className="text-xl font-bold text-white">Are you sure?</h3>
                  <button
                    onClick={() => setIsWorkspaceResetModalOpen(false)}
                    className="p-1 text-[#aaaaaa] hover:text-white transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>
                <p className="text-[#999999] text-base mb-8">Any unsaved changes will be lost.</p>
                <div className="flex justify-end gap-3">
                  <button
                    onClick={() => setIsWorkspaceResetModalOpen(false)}
                    className="flex-1 sm:flex-none px-6 py-2.5 rounded-lg border border-[#3e3e3e] text-white font-bold text-sm hover:bg-[#2d2f2f] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={confirmResetWorkspace}
                    className="flex-1 sm:flex-none px-8 py-2.5 rounded-lg bg-[#ff444f] text-white font-bold text-sm hover:bg-[#ff444f]/90 transition-colors cursor-pointer"
                  >
                    OK
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Tutorial Modal (in-app guide instead of window.open) */}
      <AnimatePresence>
        {isTutorialModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#151717] border border-[#2d2f2f] rounded-xl max-w-lg w-full overflow-hidden shadow-2xl"
            >
              <div className="p-4 border-b border-[#2d2f2f] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <HelpCircle className="text-[#00a79e]" size={20} />
                  <h3 className="text-white font-bold text-base">Bot Builder Quick Guide</h3>
                </div>
                <button
                  onClick={() => setIsTutorialModalOpen(false)}
                  className="text-[#aaaaaa] hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-5 space-y-3 text-xs text-[#aaaaaa] leading-relaxed">
                <p>
                  <strong className="text-white">1. Trade parameters:</strong> Configure market, trade type, contract duration, stake, and optional TP/SL inside block #1.
                </p>
                <p>
                  <strong className="text-white">2. Purchase conditions:</strong> Place conditions and a <span className="text-white font-semibold">Purchase</span> block inside block #2 to trigger trades.
                </p>
                <p>
                  <strong className="text-white">3. Sell & Restart conditions:</strong> Use block #3 to sell open contracts early when available, and block #4 with <span className="text-white font-semibold">Trade again</span> to loop continuously.
                </p>
                <p>
                  <strong className="text-white">4. OTIVO AI Architect:</strong> Click the floating hexagonal logo at the bottom-right corner to describe any bot in plain text and generate blocks directly onto the canvas.
                </p>
              </div>
              <div className="p-4 bg-[#0e1117] flex justify-end">
                <button
                  onClick={() => setIsTutorialModalOpen(false)}
                  className="px-6 py-2 rounded bg-[#00a79e] text-white font-bold text-xs cursor-pointer"
                >
                  Got it
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Mobile Run Panel Overlay */}
      <AnimatePresence>
        {isRunPanelOpen && isMobile && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed top-16 bottom-[58px] md:bottom-0 inset-x-0 bg-black/60 backdrop-blur-sm z-[28]"
            onClick={() => setIsRunPanelOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Floating Bottom-Right OTIVO AI Assistant */}
      <AIAssistant
        workspace={workspaceInstance}
        isOpen={isAIAssistantOpen}
        setIsOpen={setIsAIAssistantOpen}
      />

      {/* Bot Notification Modal */}
      <AnimatePresence>
        {printMessage && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-[#151717] border border-[#2d2f2f] rounded-xl p-8 max-w-md w-full shadow-2xl"
            >
              <div className="flex flex-col items-center text-center">
                <div className="w-16 h-16 bg-[#ff444f]/10 rounded-full flex items-center justify-center mb-6">
                  <Bell className="text-[#ff444f]" size={32} />
                </div>
                <h3 className="text-2xl font-bold mb-4 text-white">Bot Notification</h3>
                <p className="text-[#aaaaaa] mb-8 text-base leading-relaxed">{printMessage}</p>
                <button
                  onClick={() => setPrintMessage(null)}
                  className="w-full py-3 bg-[#4682b4] text-white font-bold rounded-lg hover:bg-[#4682b4]/90 transition-all text-base cursor-pointer"
                >
                  OK
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
