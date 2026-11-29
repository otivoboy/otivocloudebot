import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Blockly from 'blockly';
import 'blockly/blocks';
import { javascriptGenerator, Order } from 'blockly/javascript';
import {
  Activity,
  AlarmClock,
  ArrowRight,
  BarChart3,
  Bell,
  Blocks,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Download,
  FileCode2,
  FileUp,
  FolderOpen,
  HelpCircle,
  LayoutGrid,
  Minimize2,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wallet,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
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
import { ContractIcon, MarketLogo } from '../components/ContractIcons';

interface BotBuilderPageProps {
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

interface BuilderAlarm {
  id: string;
  time: string;
  label: string;
  days: number[];
  enabled: boolean;
}

type RunPanelTab = 'summary' | 'transactions' | 'journal' | 'analysis';

const ALARM_STORAGE_KEY = 'otivo_builder_alarms_v1';
const AUTO_RESET_STOP_KEY = 'otivo_builder_auto_reset_stop';

const TOOLBOX_CATEGORIES: Array<{
  index: number;
  name: string;
  color: string;
  shortLabel: string;
}> = [
  { index: 0, name: 'Trade parameters', color: '#ffc107', shortLabel: 'Trade Params' },
  { index: 1, name: 'Purchase conditions', color: '#4caf50', shortLabel: 'Purchase' },
  { index: 2, name: 'Sell conditions (optional)', color: '#f44336', shortLabel: 'Sell Conds' },
  { index: 3, name: 'Restart trading conditions', color: '#2196f3', shortLabel: 'Restart' },
  { index: 4, name: 'Analysis', color: '#9c27b0', shortLabel: 'Analysis' },
  { index: 5, name: 'Indicators', color: '#ab47bc', shortLabel: 'Indicators' },
  { index: 6, name: 'Utility', color: '#66bb6a', shortLabel: 'Utility' },
  { index: 7, name: 'Logic', color: '#334771', shortLabel: 'Logic' },
  { index: 8, name: 'Math', color: '#3f51b5', shortLabel: 'Math' },
  { index: 9, name: 'Text', color: '#26a69a', shortLabel: 'Text' },
  { index: 10, name: 'Lists', color: '#7e57c2', shortLabel: 'Lists' },
  { index: 11, name: 'Variables', color: '#ec407a', shortLabel: 'Variables' },
  { index: 12, name: 'Loops', color: '#43a047', shortLabel: 'Loops' },
  { index: 13, name: 'Functions', color: '#78909c', shortLabel: 'Functions' },
];

const QUICK_STRATEGIES = [
  {
    id: 'default',
    name: 'Rise / Fall Default',
    description: 'Clean 4-stage Rise contract pipeline on Volatility 10 (1s) with sell & trade-again hooks.',
    xml: DEFAULT_STRATEGY_XML,
  },
  {
    id: 'pattern',
    name: 'Digit Pattern & Market Scanner',
    description: 'Scans Volatility 10 (1s)–100 markets, detects 3-tick digit patterns, and rotates markets on win.',
    xml: PATTERN_STRATEGY_XML,
  },
  {
    id: 'higher_lower',
    name: 'Higher / Lower Barrier + TP/SL',
    description: '5-tick offset barrier contract with conditional win/loss journal notices and risk limits.',
    xml: HIGHER_LOWER_STRATEGY_XML,
  },
];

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

const WEEKDAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const MARKET_NAMES: Record<string, string> = {
  '1HZ10V': 'Vol 10 (1s)',
  R_10: 'Vol 10',
  '1HZ15V': 'Vol 15 (1s)',
  '1HZ25V': 'Vol 25 (1s)',
  R_25: 'Vol 25',
  '1HZ30V': 'Vol 30 (1s)',
  '1HZ50V': 'Vol 50 (1s)',
  R_50: 'Vol 50',
  '1HZ75V': 'Vol 75 (1s)',
  R_75: 'Vol 75',
  '1HZ90V': 'Vol 90 (1s)',
  '1HZ100V': 'Vol 100 (1s)',
  R_100: 'Vol 100',
};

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

export const BotBuilderPage: React.FC<BotBuilderPageProps> = ({
  connected,
  account,
  hasVirtualToken,
  currency,
  multiTicks,
  onSubscribeMarkets,
  onRefreshBalance,
  onOpenTokenModal,
  onLoadToTerminal,
  onSaveStrategy,
}) => {
  const workspaceContainerRef = useRef<HTMLDivElement | null>(null);
  const blocklyHostRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastTriggeredMinuteRef = useRef<string>('');
  const promptResolverRef = useRef<((val: string) => void) | null>(null);

  const [engineState, setEngineState] = useState<BuilderEngineState>(() => botEngine.getState());
  const [strategyName, setStrategyName] = useState<string>('Otivo Custom Bot');
  const [activeCategory, setActiveCategory] = useState<number | null>(null);
  const [isFlyoutOpen, setIsFlyoutOpen] = useState<boolean>(false);
  const [isMenuOpenDesktop, setIsMenuOpenDesktop] = useState<boolean>(true);
  const [isMobileBlocksOpen, setIsMobileBlocksOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isRunPanelOpen, setIsRunPanelOpen] = useState<boolean>(true);
  const [activeRunTab, setActiveRunTab] = useState<RunPanelTab>('summary');
  const [journalFilter, setJournalFilter] = useState<'all' | 'info' | 'success' | 'warn' | 'error'>('all');
  const [collapsedBatches, setCollapsedBatches] = useState<Record<string, boolean>>({});
  const [autoResetOnStop, setAutoResetOnStop] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_RESET_STOP_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Modals & Toasts
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [xmlPasteText, setXmlPasteText] = useState<string>('');
  const [isCodeModalOpen, setIsCodeModalOpen] = useState<boolean>(false);
  const [generatedCodePreview, setGeneratedCodePreview] = useState<string>('');
  const [isTutorialOpen, setIsTutorialOpen] = useState<boolean>(false);
  const [isVariableModalOpen, setIsVariableModalOpen] = useState<boolean>(false);
  const [newVariableName, setNewVariableName] = useState<string>('');
  const [promptModal, setPromptModal] = useState<{
    open: boolean;
    title: string;
    message: string;
    value: string;
  }>({ open: false, title: 'Bot Input', message: '', value: '' });
  const [toast, setToast] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(
    null
  );

  // Alarm Scheduler state
  const [alarmsEnabled, setAlarmsEnabled] = useState<boolean>(true);
  const [alarms, setAlarms] = useState<BuilderAlarm[]>(() => {
    try {
      const raw = localStorage.getItem(ALARM_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [newAlarmTime, setNewAlarmTime] = useState<string>('09:00');
  const [newAlarmLabel, setNewAlarmLabel] = useState<string>('');
  const [newAlarmDays, setNewAlarmDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [clockTick, setClockTick] = useState<number>(() => Date.now());

  const showToast = useCallback((type: 'info' | 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Persist alarms & autoResetOnStop
  useEffect(() => {
    try {
      localStorage.setItem(ALARM_STORAGE_KEY, JSON.stringify(alarms));
    } catch {
      // ignore
    }
  }, [alarms]);

  useEffect(() => {
    try {
      localStorage.setItem(AUTO_RESET_STOP_KEY, String(autoResetOnStop));
    } catch {
      // ignore
    }
  }, [autoResetOnStop]);

  // Subscribe to Volatility markets on mount so Scanner & Signals stay live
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

    return () => {
      unsub();
    };
  }, [onRefreshBalance]);

  // Sync external connection, balance, virtual token, and multiTicks into botEngine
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

  // Generate executable JS code from current workspace
  const compileWorkspaceCode = useCallback((): string => {
    const ws = workspaceRef.current;
    if (!ws) return '';
    try {
      if (typeof javascriptGenerator.init === 'function') {
        javascriptGenerator.init(ws);
      }
      const code = javascriptGenerator.workspaceToCode(ws);
      return code;
    } catch (err: any) {
      showToast('error', err?.message || 'Block code compilation failed.');
      return '';
    }
  }, [showToast]);

  const handleRunBot = useCallback(async () => {
    if (!connected || !account?.connected) {
      showToast('error', 'Connect your Deriv API token first using the top bar button.');
      onOpenTokenModal?.();
      return;
    }
    const code = compileWorkspaceCode();
    if (!code.trim()) {
      showToast('error', 'Add valid trading blocks to the workspace before running.');
      return;
    }
    setIsRunPanelOpen(true);
    void botEngine.runCode(code);
  }, [connected, account, compileWorkspaceCode, onOpenTokenModal, showToast]);

  const handleStopBot = useCallback(() => {
    botEngine.stop();
    if (autoResetOnStop) {
      setTimeout(() => {
        botEngine.resetStats();
      }, 350);
    }
  }, [autoResetOnStop]);

  // Handle Auto Reset & Start After TP event
  useEffect(() => {
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    const onTpReached = (profit: number) => {
      const current = botEngine.getState();
      if (current.isAutoRestartAfterTPEnabled) {
        showToast(
          'success',
          `Overall TP reached (+$${Number(profit).toFixed(2)})! Resetting & restarting bot...`
        );
        restartTimer = setTimeout(() => {
          botEngine.resetStats();
          const code = compileWorkspaceCode();
          if (code.trim()) {
            void botEngine.runCode(code);
          }
        }, 1200);
      } else {
        showToast('success', `Take Profit target reached (+$${Number(profit).toFixed(2)}).`);
      }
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

  // Clock + Scheduled Auto-Start Alarms check
  useEffect(() => {
    const interval = setInterval(() => {
      const now = new Date();
      setClockTick(now.getTime());
      if (!alarmsEnabled || alarms.length === 0) return;
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const curTime = `${hh}:${mm}`;
      const day = now.getDay();
      const triggerKey = `${now.toDateString()}-${curTime}`;

      if (lastTriggeredMinuteRef.current === triggerKey) return;

      const matched = alarms.find(
        (a) => a.enabled && a.time === curTime && a.days.includes(day)
      );
      if (matched) {
        lastTriggeredMinuteRef.current = triggerKey;
        if (!botEngine.getState().isBotRunning) {
          showToast('info', `Alarm "${matched.label || matched.time}" triggered — starting bot.`);
          void handleRunBot();
        }
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [alarmsEnabled, alarms, handleRunBot, showToast]);

  // Helper to load XML string safely into workspace
  const loadXmlIntoWorkspace = useCallback(
    (xmlStr: string, successMessage?: string) => {
      const ws = workspaceRef.current;
      if (!ws) return;
      try {
        const dom = Blockly.utils.xml.textToDom(xmlStr);
        ws.clear();
        Blockly.Xml.domToWorkspace(dom, ws);
        localStorage.setItem(STORAGE_KEY, xmlStr);
        ws.scrollCenter();
        if (successMessage) {
          showToast('success', successMessage);
        }
      } catch (err: any) {
        showToast('error', err?.message || 'Failed to parse strategy XML.');
      }
    },
    [showToast]
  );

  // Initialize Blockly workspace once
  useEffect(() => {
    const host = workspaceContainerRef.current;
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
        colour: '#1f2937',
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
        startScale: 0.85,
        maxScale: 1.5,
        minScale: 0.3,
        scaleSpeed: 1.1,
      },
    });

    workspaceRef.current = workspace;
    setDerivWorkspace(workspace);

    // Override create variable dialog inside Blockly so it uses our dark in-app modal instead of window.prompt
    if (typeof workspace.registerButtonCallback === 'function') {
      workspace.registerButtonCallback('CREATE_VARIABLE', () => {
        setNewVariableName('');
        setIsVariableModalOpen(true);
      });
    }

    // Load saved XML or Default strategy
    let initialXml = DEFAULT_STRATEGY_XML;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && saved.includes('<block')) {
        initialXml = saved;
      }
    } catch {
      // ignore
    }

    try {
      const dom = Blockly.utils.xml.textToDom(initialXml);
      Blockly.Xml.domToWorkspace(dom, workspace);
      workspace.scrollCenter();
    } catch {
      const fallbackDom = Blockly.utils.xml.textToDom(DEFAULT_STRATEGY_XML);
      Blockly.Xml.domToWorkspace(fallbackDom, workspace);
    }

    // Persist changes automatically & close flyout on canvas click
    const onWorkspaceEvent = (event: any) => {
      if (
        event.type === Blockly.Events.CLICK &&
        !event.blockId &&
        event.targetType === 'workspace'
      ) {
        setIsFlyoutOpen(false);
        setActiveCategory(null);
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
        try {
          const dom = Blockly.Xml.workspaceToDom(workspace);
          const xmlText = Blockly.Xml.domToText(dom);
          localStorage.setItem(STORAGE_KEY, xmlText);
        } catch {
          // ignore persistence error
        }
      }
    };

    workspace.addChangeListener(onWorkspaceEvent);

    const resizeObserver = new ResizeObserver(() => {
      Blockly.svgResize(workspace);
    });
    resizeObserver.observe(host);

    return () => {
      resizeObserver.disconnect();
      workspace.removeChangeListener(onWorkspaceEvent);
      workspace.dispose();
      workspaceRef.current = null;
    };
  }, [onSubscribeMarkets]);

  // Resize Blockly smoothly when drawers open/close
  useEffect(() => {
    const timer = setTimeout(() => {
      if (workspaceRef.current) {
        Blockly.svgResize(workspaceRef.current);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [isRunPanelOpen, isMenuOpenDesktop, isFlyoutOpen]);

  // Open toolbox category & populate Blockly flyout
  const handleSelectCategory = useCallback(
    (index: number) => {
      const ws = workspaceRef.current as any;
      if (!ws) return;

      if (activeCategory === index && isFlyoutOpen && !searchQuery.trim()) {
        setIsFlyoutOpen(false);
        setActiveCategory(null);
        return;
      }

      setSearchQuery('');
      setActiveCategory(index);
      setIsFlyoutOpen(true);

      const toolbox = ws.getToolbox?.();
      const items = toolbox?.getToolboxItems?.() || [];
      if (items[index]) {
        toolbox.setSelectedItem(items[index]);
      } else {
        toolbox?.selectItemByPosition?.(index);
      }
    },
    [activeCategory, isFlyoutOpen, searchQuery]
  );

  // Live block search across TOOLBOX_XML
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
      if (flyout && typeof flyout.show === 'function') {
        flyout.show(matched);
        setIsFlyoutOpen(true);
      }
    } catch {
      // ignore search errors
    }
  }, [searchQuery]);

  // Workspace zoom / undo / cleanup controls
  const handleZoom = (delta: number) => {
    const ws = workspaceRef.current as any;
    if (!ws) return;
    ws.zoomCenter?.(delta);
  };

  const handleResetView = () => {
    const ws = workspaceRef.current as any;
    if (!ws) return;
    ws.setScale?.(0.85);
    ws.scrollCenter?.();
  };

  const handleCleanUp = () => {
    const ws = workspaceRef.current as any;
    if (!ws) return;
    ws.cleanUp?.();
    showToast('info', 'Workspace blocks arranged cleanly.');
  };

  const handleToggleCollapseAll = (collapse: boolean) => {
    const ws = workspaceRef.current;
    if (!ws) return;
    const topBlocks = ws.getTopBlocks(false);
    for (const b of topBlocks) {
      b.setCollapsed(collapse);
    }
  };

  const handleExportXml = () => {
    const ws = workspaceRef.current;
    if (!ws) return;
    const dom = Blockly.Xml.workspaceToDom(ws);
    const xmlText = Blockly.Xml.domToPrettyText(dom);
    const blob = new Blob([xmlText], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = strategyName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'otivo-bot';
    a.download = `${slug}.xml`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('success', `Exported "${slug}.xml".`);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      if (content.includes('<xml') || content.includes('<block')) {
        loadXmlIntoWorkspace(content, `Loaded "${file.name}" into workspace.`);
        setStrategyName(file.name.replace(/\.xml$/i, ''));
        setIsImportModalOpen(false);
      } else {
        showToast('error', 'Selected file is not a valid Deriv/Blockly XML strategy.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Extract current block config into BotSettings so user can Save or Open in Terminal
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
      if (durBlock?.type === 'math_number') base.ticks = Math.max(1, Number(durBlock.getFieldValue('NUM')) || 1);
      if (amtBlock?.type === 'math_number') base.stake = Math.max(0.35, Number(amtBlock.getFieldValue('NUM')) || 1);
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
    const martBlk = blocks.find((b) => b.type === 'auto_stake');
    if (martBlk) {
      base.mart = true;
      const mFactor = martBlk.getInputTargetBlock('MARTINGALE');
      if (mFactor?.type === 'math_number') {
        base.mult = Math.max(1.1, Number(mFactor.getFieldValue('NUM')) || 2);
      }
    }
    const vtmBlk = blocks.find((b) => b.type === 'virtual_trade_manager');
    if (vtmBlk && hasVirtualToken) {
      base.virtual = true;
      const vl = vtmBlk.getInputTargetBlock('VIRTUAL_LOSSES');
      if (vl?.type === 'math_number') {
        base.vneed = Math.max(1, Number(vl.getFieldValue('NUM')) || 1);
      }
      base.cont = vtmBlk.getFieldValue('CONTINUOUS_SWITCH') === 'ON';
    }
    return base;
  }, [hasVirtualToken]);

  const handleSaveToLibrary = async () => {
    try {
      const extracted = extractBotSettingsFromBlocks();
      await onSaveStrategy(strategyName.trim() || 'Blockly Bot Strategy', extracted);
      showToast('success', 'Saved strategy settings to Terminal Library.');
    } catch (err: any) {
      showToast('error', err?.message || 'Could not save strategy.');
    }
  };

  const handleCreateVariableSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newVariableName.trim();
    const ws = workspaceRef.current;
    if (!trimmed || !ws) return;
    ws.getVariableMap().createVariable(trimmed);
    setIsVariableModalOpen(false);
    setNewVariableName('');
    showToast('success', `Variable "${trimmed}" created.`);
    // Refresh Variables flyout if open
    if (activeCategory === 11) {
      const toolbox = (ws as any).getToolbox?.();
      const items = toolbox?.getToolboxItems?.() || [];
      if (items[11]) toolbox.setSelectedItem(items[11]);
    }
  };

  const handleExportTransactionsJson = () => {
    const blob = new Blob([JSON.stringify(engineState.trades, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `otivo-bot-transactions-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('success', 'Exported transactions log.');
  };

  const handleAddAlarm = () => {
    if (!newAlarmTime) return;
    const item: BuilderAlarm = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: newAlarmTime,
      label: newAlarmLabel.trim() || `Scheduled Start ${newAlarmTime}`,
      days: newAlarmDays.length > 0 ? [...newAlarmDays] : [0, 1, 2, 3, 4, 5, 6],
      enabled: true,
    };
    setAlarms((prev) => [item, ...prev]);
    setNewAlarmLabel('');
    showToast('success', `Alarm set for ${item.time}.`);
  };

  // Live Signals computed for Analysis / Summary tab
  const liveSignals = useMemo(() => {
    const activeSym = engineState.currentSymbol || '1HZ10V';
    const stored = getStoredTicksForMarket(activeSym);
    const prices =
      stored.length > 0 ? stored.map((t) => t.quote) : engineState.ticks;
    const digits =
      stored.length > 0 ? stored.map((t) => t.lastDigit) : engineState.digits;

    const allDiffers = getAllMarketDifferSignals();
    const activeDiffer =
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

    const bestDiffer = [...allDiffers].sort((a, b) => b.confidence - a.confidence)[0];
    const match = computeMatchSignal(digits);
    const overUnder = computeOverUnderSignal(digits, activeSym, 4, 4);
    const accu = computeAccumulatorSignal(prices, digits, activeSym);
    const accuNoise = computeAccuNoiseSignal(prices, activeSym);

    // Digit frequencies 0-9 over last 100 digits
    const sample = digits.slice(-100);
    const counts = new Array(10).fill(0);
    for (const d of sample) {
      if (d >= 0 && d <= 9) counts[d]++;
    }
    const maxCount = Math.max(1, ...counts);
    const minCount = Math.min(...counts);
    const freqList = counts.map((c, digit) => ({
      digit,
      count: c,
      pct: sample.length > 0 ? Math.round((c / sample.length) * 100) : 0,
      isHot: sample.length >= 10 && c === maxCount,
      isCold: sample.length >= 10 && c === minCount,
    }));

    return {
      activeSym,
      latestPrice: prices.length > 0 ? prices[prices.length - 1] : 0,
      recentDigits: digits.slice(-20),
      activeDiffer,
      bestDiffer,
      match,
      overUnder,
      accu,
      accuNoise,
      freqList,
    };
  }, [engineState.currentSymbol, engineState.ticks, engineState.digits, multiTicks]);

  // Group trades for Synced Dual Order batching
  const groupedTransactions = useMemo(() => {
    const groups: Array<
      | { kind: 'batch'; batchId: string; items: BuilderTradeRecord[] }
      | { kind: 'single'; item: BuilderTradeRecord }
    > = [];
    const seenBatches = new Set<string>();

    for (const trade of engineState.trades) {
      if (trade.batchId) {
        if (seenBatches.has(trade.batchId)) continue;
        seenBatches.add(trade.batchId);
        const batchItems = engineState.trades.filter((t) => t.batchId === trade.batchId);
        groups.push({ kind: 'batch', batchId: trade.batchId, items: batchItems });
      } else {
        groups.push({ kind: 'single', item: trade });
      }
    }
    return groups;
  }, [engineState.trades]);

  const filteredJournals = useMemo(() => {
    if (journalFilter === 'all') return engineState.journals;
    return engineState.journals.filter((j) => j.type === journalFilter);
  }, [engineState.journals, journalFilter]);

  const winRate =
    engineState.stats.noOfRuns > 0
      ? Math.round((engineState.stats.contractsWon / engineState.stats.noOfRuns) * 100)
      : 0;

  const tpProgressPct =
    engineState.overallTP > 0
      ? Math.max(0, Math.min(100, (engineState.currentProfit / engineState.overallTP) * 100))
      : 0;

  return (
    <div
      ref={blocklyHostRef}
      className={`theme--dark flex flex-col h-[calc(100vh-56px)] w-full bg-[#0b0f17] text-slate-100 overflow-hidden select-none ${
        isFlyoutOpen ? 'flyout-open' : ''
      }`}
    >
      {/* Top IDE Action Toolbar */}
      <header className="shrink-0 border-b border-[#1f2937] bg-[#111827] px-3 py-2 flex flex-wrap items-center justify-between gap-2 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              setIsMenuOpenDesktop((v) => !v);
              setIsMobileBlocksOpen((v) => !v);
            }}
            className="flex items-center gap-1.5 rounded-lg border border-[#1f2937] bg-[#0b0f17] px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-600"
            title="Toggle Blocks Menu"
          >
            <Blocks className="w-4 h-4 text-blue-400" />
            <span className="hidden sm:inline">Blocks</span>
          </button>

          <div className="flex items-center gap-2 bg-[#0b0f17] border border-[#1f2937] rounded-lg px-2.5 py-1">
            <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={strategyName}
              onChange={(e) => setStrategyName(e.target.value)}
              maxLength={42}
              className="bg-transparent text-xs font-semibold text-white w-28 sm:w-44 focus:outline-none"
              aria-label="Strategy Name"
            />
          </div>

          <button
            type="button"
            onClick={() => setIsImportModalOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-[#1f2937] bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
            title="Import XML / Quick Templates"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden md:inline">Load / Templates</span>
          </button>

          <button
            type="button"
            onClick={handleExportXml}
            className="hidden sm:flex items-center gap-1.5 rounded-lg border border-[#1f2937] bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
            title="Export Blockly XML"
          >
            <Download className="w-3.5 h-3.5 text-slate-300" />
            <span className="hidden xl:inline">Export XML</span>
          </button>

          <button
            type="button"
            onClick={handleSaveToLibrary}
            className="hidden sm:flex items-center gap-1.5 rounded-lg border border-[#1f2937] bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-blue-400 hover:border-blue-500/50"
            title="Save to Terminal Strategies"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Save</span>
          </button>

          <button
            type="button"
            onClick={() => onLoadToTerminal(extractBotSettingsFromBlocks())}
            className="hidden lg:flex items-center gap-1 rounded-lg border border-[#1f2937] bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-600"
            title="Transfer Config to Trading Terminal"
          >
            <span>Terminal</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Center/Right Canvas Controls + Run Button */}
        <div className="flex items-center gap-1.5">
          <div className="hidden md:flex items-center gap-0.5 rounded-lg border border-[#1f2937] bg-[#0b0f17] p-0.5">
            <button
              type="button"
              onClick={() => workspaceRef.current?.undo(false)}
              className="p-1.5 text-slate-400 hover:text-white rounded"
              title="Undo"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => workspaceRef.current?.undo(true)}
              className="p-1.5 text-slate-400 hover:text-white rounded"
              title="Redo"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <span className="w-px h-4 bg-[#1f2937] mx-0.5" />
            <button
              type="button"
              onClick={() => handleZoom(1)}
              className="p-1.5 text-slate-400 hover:text-white rounded"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleZoom(-1)}
              className="p-1.5 text-slate-400 hover:text-white rounded"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              className="p-1.5 text-slate-400 hover:text-white rounded"
              title="Center Workspace"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCleanUp}
              className="p-1.5 text-slate-400 hover:text-white rounded"
              title="Clean Up Blocks"
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleToggleCollapseAll(true)}
              className="p-1.5 text-slate-400 hover:text-white rounded"
              title="Collapse Top Blocks"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleToggleCollapseAll(false)}
              className="p-1.5 text-slate-400 hover:text-white rounded"
              title="Expand All Blocks"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setGeneratedCodePreview(compileWorkspaceCode());
                setIsCodeModalOpen(true);
              }}
              className="p-1.5 text-slate-400 hover:text-cyan-400 rounded"
              title="Inspect Generated JS"
            >
              <Code2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsTutorialOpen(true)}
            className="p-1.5 rounded-lg border border-[#1f2937] bg-[#0b0f17] text-slate-300 hover:text-white"
            title="Block Builder Quick Guide"
          >
            <HelpCircle className="w-4 h-4" />
          </button>

          {account?.accountType === 'DEMO' && (
            <button
              type="button"
              onClick={async () => {
                const ok = await botEngine.resetDemoBalance();
                showToast(
                  ok ? 'success' : 'error',
                  ok ? 'Demo account topped up to $10,000.' : 'Could not top up Demo account.'
                );
              }}
              className="hidden sm:flex items-center gap-1 rounded-lg border border-[#1f2937] bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-amber-400 hover:border-amber-500/50"
              title="Reset Demo Balance to $10,000"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Refill Demo</span>
            </button>
          )}

          {engineState.isBotRunning ? (
            <button
              type="button"
              onClick={handleStopBot}
              className="flex items-center gap-1.5 rounded-lg bg-[#ff444f] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#e63a44] shadow-sm"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRunBot}
              className="flex items-center gap-1.5 rounded-lg bg-[#00a79e] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#00948c] shadow-sm"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Run</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsRunPanelOpen((v) => !v)}
            className="flex items-center gap-1 rounded-lg border border-[#1f2937] bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
            title="Toggle Bot Run Panel"
          >
            {isRunPanelOpen ? (
              <PanelRightClose className="w-4 h-4 text-slate-300" />
            ) : (
              <PanelRightOpen className="w-4 h-4 text-blue-400" />
            )}
            <span className="hidden sm:inline">Run Panel</span>
          </button>
        </div>
      </header>

      {/* Toast Banner */}
      {toast && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-[120] flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium shadow-xl ${
            toast.type === 'success'
              ? 'border-emerald-700/60 bg-emerald-950/95 text-emerald-200'
              : toast.type === 'error'
              ? 'border-red-700/60 bg-red-950/95 text-red-200'
              : 'border-blue-700/60 bg-slate-900/95 text-blue-200'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Split Body: Left Category Sidebar | Blockly Canvas | Right Run Panel */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Left Blocks Category Menu (Desktop + Mobile Slide-over) */}
        <aside
          className={`${
            isMobileBlocksOpen ? 'flex fixed inset-y-14 left-0 z-[80]' : 'hidden'
          } ${
            isMenuOpenDesktop ? 'lg:flex lg:static lg:z-20' : 'lg:hidden'
          } w-[210px] shrink-0 flex-col border-r border-[#1f2937] bg-[#111827]`}
        >
          <div className="p-2.5 border-b border-[#1f2937]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search blocks..."
                className="w-full rounded-lg border border-[#1f2937] bg-[#0b0f17] pl-8 pr-7 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setIsFlyoutOpen(false);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar p-1.5 space-y-0.5">
            {TOOLBOX_CATEGORIES.map((cat) => {
              const isActive = activeCategory === cat.index && isFlyoutOpen;
              return (
                <button
                  key={cat.index}
                  type="button"
                  onClick={() => handleSelectCategory(cat.index)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
                    isActive
                      ? 'bg-[#1f2937] text-white'
                      : 'text-slate-300 hover:bg-[#161e2e] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="truncate">{cat.name}</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </button>
              );
            })}
          </div>

          <div className="p-2 border-t border-[#1f2937] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setNewVariableName('');
                setIsVariableModalOpen(true);
              }}
              className="flex-1 flex items-center justify-center gap-1 rounded-md border border-[#1f2937] bg-[#0b0f17] px-2 py-1.5 text-[11px] font-medium text-pink-400 hover:border-pink-500/50"
            >
              <Plus className="w-3 h-3" />
              <span>New Variable</span>
            </button>
            <button
              type="button"
              onClick={() => setIsMobileBlocksOpen(false)}
              className="lg:hidden rounded-md border border-[#1f2937] px-2 py-1.5 text-[11px] text-slate-300"
            >
              Close
            </button>
          </div>
        </aside>

        {/* Center Blockly Canvas Area */}
        <div className="flex-1 relative min-w-0 h-full bg-[#0e0e0e]">
          {isFlyoutOpen && (
            <button
              type="button"
              onClick={() => {
                setIsFlyoutOpen(false);
                setActiveCategory(null);
              }}
              className="absolute top-3 right-3 z-[75] flex items-center gap-1 rounded-full border border-[#374151] bg-[#111827]/95 px-2.5 py-1 text-[11px] font-medium text-slate-200 shadow-lg hover:bg-[#1f2937]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Hide Blocks Flyout</span>
            </button>
          )}

          {/* Active Market & Signal Floating Pill on Canvas */}
          <div className="absolute top-3 left-3 z-10 pointer-events-none hidden sm:flex items-center gap-2 rounded-lg border border-[#1f2937] bg-[#111827]/90 backdrop-blur px-2.5 py-1.5 text-[11px]">
            <MarketLogo symbol={engineState.currentSymbol || '1HZ10V'} className="w-5 h-5" />
            <span className="font-semibold text-white">
              {MARKET_NAMES[engineState.currentSymbol] || engineState.currentSymbol}
            </span>
            <span className="text-slate-400 font-mono">
              {liveSignals.latestPrice > 0 ? liveSignals.latestPrice.toFixed(2) : '—'}
            </span>
            {engineState.isBotRunning && (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                  engineState.isVirtualActive
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {engineState.isVirtualActive ? 'Virtual' : 'Live'}
              </span>
            )}
          </div>

          <div ref={workspaceContainerRef} className="w-full h-full" />
        </div>

        {/* Right Run Panel Drawer */}
        {isRunPanelOpen && (
          <aside className="fixed inset-y-14 right-0 z-[75] lg:static lg:z-20 w-full sm:w-[390px] xl:w-[420px] shrink-0 flex flex-col border-l border-[#1f2937] bg-[#111827] shadow-2xl">
            {/* Drawer Header & Status Bar */}
            <div className="shrink-0 border-b border-[#1f2937] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {engineState.isBotRunning ? (
                    <button
                      type="button"
                      onClick={handleStopBot}
                      className="flex items-center gap-1.5 rounded-lg bg-[#ff444f] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#e63a44]"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleRunBot}
                      className="flex items-center gap-1.5 rounded-lg bg-[#00a79e] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#00948c]"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Run</span>
                    </button>
                  )}

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          engineState.isBotRunning
                            ? engineState.isVirtualActive
                              ? 'bg-amber-400 animate-pulse'
                              : 'bg-emerald-400 animate-pulse'
                            : 'bg-slate-500'
                        }`}
                      />
                      <span className="text-xs font-semibold text-white truncate">
                        {engineState.botStatus}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 truncate">
                      {connected && account?.connected
                        ? `${account.accountType} (${account.loginId}) • ${account.balance.toFixed(2)} ${currency}`
                        : 'Not Connected — Connect Token'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsRunPanelOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#1f2937]"
                  title="Close Run Panel"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Execution Progress Bar */}
              <div className="h-1.5 w-full rounded-full bg-[#0b0f17] overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    engineState.isVirtualActive ? 'bg-amber-500' : 'bg-[#00a79e]'
                  }`}
                  style={{ width: `${Math.max(engineState.isBotRunning ? 12 : 0, engineState.progress)}%` }}
                />
              </div>

              {/* 4 Panel Tabs */}
              <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#0b0f17] p-1 border border-[#1f2937]">
                {(
                  [
                    { id: 'summary', label: 'Summary' },
                    { id: 'transactions', label: `Trades (${engineState.trades.length})` },
                    { id: 'journal', label: 'Journal' },
                    { id: 'analysis', label: 'Analysis' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveRunTab(t.id)}
                    className={`rounded-md py-1.5 text-[11px] font-semibold transition-colors ${
                      activeRunTab === t.id
                        ? 'bg-[#1f2937] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tab Content Area */}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-3">
              {/* TAB 1: SUMMARY */}
              {activeRunTab === 'summary' && (
                <div className="space-y-3">
                  {/* Auto Reset & Start After TP */}
                  <div className="rounded-xl border border-[#1f2937] bg-[#0b0f17] p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <RefreshCw className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="text-xs font-semibold text-white">
                          Auto Reset &amp; Start After TP
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          botEngine.setAutoRestartAfterTP(!engineState.isAutoRestartAfterTPEnabled)
                        }
                        className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                          engineState.isAutoRestartAfterTPEnabled ? 'bg-emerald-500' : 'bg-slate-700'
                        }`}
                        aria-label="Toggle Auto Reset After Take Profit"
                      >
                        <div
                          className={`w-4 h-4 rounded-full bg-white transition-transform ${
                            engineState.isAutoRestartAfterTPEnabled
                              ? 'translate-x-5'
                              : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">Overall TP Target ({currency})</span>
                      <span className="font-mono font-semibold text-emerald-400">
                        {engineState.currentProfit >= 0 ? '+' : ''}
                        {engineState.currentProfit.toFixed(2)} / ${engineState.overallTP.toFixed(2)}
                      </span>
                    </div>

                    <div className="h-1.5 rounded-full bg-[#111827] overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${tpProgressPct}%` }}
                      />
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="0.5"
                        step="1"
                        value={engineState.overallTP}
                        onChange={(e) => botEngine.setOverallTP(Number(e.target.value))}
                        className="w-20 rounded-md border border-[#1f2937] bg-[#111827] px-2 py-1 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none"
                      />
                      {[20, 50, 100, 200].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => botEngine.setOverallTP(preset)}
                          className={`flex-1 rounded-md border py-1 text-[10px] font-semibold transition-colors ${
                            engineState.overallTP === preset
                              ? 'border-emerald-500/70 bg-emerald-950/50 text-emerald-300'
                              : 'border-[#1f2937] bg-[#111827] text-slate-400 hover:text-white'
                          }`}
                        >
                          +${preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Scheduled Auto-Start Alarms */}
                  <div className="rounded-xl border border-[#1f2937] bg-[#0b0f17] p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlarmClock className="w-4 h-4 text-[#ff444f]" />
                        <div>
                          <span className="block text-[11px] font-bold uppercase tracking-wide text-white">
                            Scheduled Auto-Start
                          </span>
                          <span className="block text-[10px] font-mono text-slate-400">
                            {new Date(clockTick).toLocaleTimeString()}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAlarmsEnabled((v) => !v)}
                        className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                          alarmsEnabled ? 'bg-[#ff444f]' : 'bg-slate-700'
                        }`}
                        aria-label="Toggle Scheduled Alarms"
                      >
                        <div
                          className={`w-4 h-4 rounded-full bg-white transition-transform ${
                            alarmsEnabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="time"
                        value={newAlarmTime}
                        onChange={(e) => setNewAlarmTime(e.target.value)}
                        className="rounded-md border border-[#1f2937] bg-[#111827] px-2 py-1 text-xs font-mono text-white"
                      />
                      <input
                        type="text"
                        value={newAlarmLabel}
                        onChange={(e) => setNewAlarmLabel(e.target.value)}
                        placeholder="Alarm label (optional)"
                        className="flex-1 min-w-0 rounded-md border border-[#1f2937] bg-[#111827] px-2 py-1 text-xs text-white placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        onClick={handleAddAlarm}
                        className="rounded-md bg-[#ff444f] p-1.5 text-white hover:bg-[#e63a44]"
                        title="Add Alarm"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-7 gap-1">
                      {WEEKDAY_LABELS.map((lbl, idx) => {
                        const selected = newAlarmDays.includes(idx);
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() =>
                              setNewAlarmDays((prev) =>
                                prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx]
                              )
                            }
                            className={`rounded py-1 text-[10px] font-bold border transition-colors ${
                              selected
                                ? 'border-[#ff444f]/60 bg-[#ff444f]/20 text-white'
                                : 'border-[#1f2937] bg-[#111827] text-slate-500'
                            }`}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>

                    {alarms.length === 0 ? (
                      <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                        <Clock className="w-3 h-3" />
                        <span>No scheduled auto-start alarms set</span>
                      </p>
                    ) : (
                      <div className="space-y-1 max-h-32 overflow-y-auto custom-scrollbar">
                        {alarms.map((alarm) => (
                          <div
                            key={alarm.id}
                            className="flex items-center justify-between rounded-md border border-[#1f2937] bg-[#111827] px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="min-w-0">
                              <span className="font-mono font-bold text-white mr-2">{alarm.time}</span>
                              <span className="text-slate-300 truncate">{alarm.label}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <input
                                type="checkbox"
                                checked={alarm.enabled}
                                onChange={(e) =>
                                  setAlarms((prev) =>
                                    prev.map((a) =>
                                      a.id === alarm.id ? { ...a, enabled: e.target.checked } : a
                                    )
                                  )
                                }
                                className="accent-[#ff444f]"
                              />
                              <button
                                type="button"
                                onClick={() => setAlarms((prev) => prev.filter((a) => a.id !== alarm.id))}
                                className="text-slate-500 hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Quick Signal Snapshot Card */}
                  <div className="rounded-xl border border-[#1f2937] bg-[#0b0f17] p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-400" />
                        Live Market Snapshot ({liveSignals.activeSym})
                      </span>
                      <span className="text-[11px] font-mono text-white">
                        Win Rate: {winRate}%
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {liveSignals.recentDigits.slice(-15).map((d, i) => (
                        <span
                          key={i}
                          className={`w-5 h-5 rounded flex items-center justify-center text-[11px] font-mono font-bold ${
                            i === liveSignals.recentDigits.slice(-15).length - 1
                              ? 'bg-blue-600 text-white'
                              : d % 2 === 0
                              ? 'bg-[#161e2e] text-cyan-300'
                              : 'bg-[#1f1624] text-rose-300'
                          }`}
                        >
                          {d}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: TRANSACTIONS */}
              {activeRunTab === 'transactions' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      {engineState.trades.length} executed contract(s)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleExportTransactionsJson}
                        disabled={engineState.trades.length === 0}
                        className="flex items-center gap-1 rounded border border-[#1f2937] bg-[#0b0f17] px-2 py-1 text-[11px] text-slate-300 hover:text-white disabled:opacity-40"
                      >
                        <Download className="w-3 h-3" />
                        <span>JSON</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => botEngine.resetStats()}
                        className="flex items-center gap-1 rounded border border-[#1f2937] bg-[#0b0f17] px-2 py-1 text-[11px] text-slate-300 hover:text-red-400"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>

                  {engineState.hasActiveContract && (
                    <div className="rounded-lg border border-blue-500/40 bg-blue-950/30 px-3 py-2 flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-blue-200 font-medium">
                        <span className="wait-design">
                          <span className="wait-dot" />
                          <span className="wait-dot" />
                          <span className="wait-dot" />
                        </span>
                        Purchasing / Settling Contract...
                      </span>
                      <span className="text-[11px] font-mono text-blue-300">
                        {engineState.currentSymbol}
                      </span>
                    </div>
                  )}

                  {groupedTransactions.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#1f2937] py-10 text-center text-xs text-slate-500">
                      No block trades executed yet. Press Run to start.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {groupedTransactions.map((group) => {
                        if (group.kind === 'batch') {
                          const totalProfit = group.items.reduce((acc, it) => acc + it.profit, 0);
                          const isCollapsed = Boolean(collapsedBatches[group.batchId]);
                          return (
                            <div
                              key={group.batchId}
                              className="rounded-xl border border-[#1f2937] bg-[#0b0f17] overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setCollapsedBatches((prev) => ({
                                    ...prev,
                                    [group.batchId]: !prev[group.batchId],
                                  }))
                                }
                                className="w-full px-3 py-2 bg-[#161e2e] flex items-center justify-between text-xs"
                              >
                                <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                                  <Zap className="w-3.5 h-3.5" />
                                  Synced Dual Order ({group.items.length} legs)
                                </span>
                                <span
                                  className={`font-mono font-bold ${
                                    totalProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
                                  }`}
                                >
                                  {totalProfit >= 0 ? '+' : ''}
                                  {totalProfit.toFixed(2)} {currency}
                                </span>
                              </button>
                              {!isCollapsed && (
                                <div className="divide-y divide-[#1f2937]">
                                  {group.items.map((item) => (
                                    <TransactionRow key={item.id} item={item} currency={currency} />
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        }
                        return (
                          <div
                            key={group.item.id}
                            className="rounded-xl border border-[#1f2937] bg-[#0b0f17] overflow-hidden"
                          >
                            <TransactionRow item={group.item} currency={currency} />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: JOURNAL */}
              {activeRunTab === 'journal' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {(['all', 'info', 'success', 'warn', 'error'] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setJournalFilter(lvl)}
                          className={`rounded px-2 py-1 text-[10px] font-semibold uppercase ${
                            journalFilter === lvl
                              ? 'bg-[#1f2937] text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {lvl}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => botEngine.clearStatsOnly()}
                      className="text-[11px] text-slate-400 hover:text-red-400"
                    >
                      Clear
                    </button>
                  </div>

                  {filteredJournals.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#1f2937] py-10 text-center text-xs text-slate-500">
                      Journal messages and Notify blocks appear here.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {filteredJournals.map((j) => (
                        <div
                          key={j.id}
                          className="rounded-lg border border-[#1f2937] bg-[#0b0f17] px-2.5 py-2 text-[11px] flex items-start gap-2"
                        >
                          <span className="font-mono text-[10px] text-slate-500 shrink-0 mt-0.5">
                            {j.timestamp}
                          </span>
                          <span
                            className={
                              j.type === 'success'
                                ? 'text-emerald-300'
                                : j.type === 'error'
                                ? 'text-red-300'
                                : j.type === 'warn'
                                ? 'text-amber-300'
                                : 'text-slate-200'
                            }
                          >
                            {j.message}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: LIVE ANALYSIS BRIDGE */}
              {activeRunTab === 'analysis' && (
                <div className="space-y-3">
                  {/* Best Differs & Active Differs */}
                  <div className="rounded-xl border border-[#1f2937] bg-[#0b0f17] p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-purple-300 flex items-center gap-1.5">
                        <BarChart3 className="w-3.5 h-3.5" />
                        Live Analysis Bridge ({liveSignals.activeSym})
                      </span>
                      {liveSignals.bestDiffer && (
                        <span className="rounded bg-emerald-950/60 border border-emerald-700/40 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                          Best: {liveSignals.bestDiffer.symbol} (D{liveSignals.bestDiffer.prediction})
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg border border-[#1f2937] bg-[#111827] p-2">
                        <span className="block text-[10px] text-slate-400">Differs Target</span>
                        <span className="font-mono text-sm font-bold text-white">
                          Digit {liveSignals.activeDiffer.prediction}
                        </span>
                        <span className="block text-[10px] text-emerald-400">
                          {liveSignals.activeDiffer.confidence}% conf
                        </span>
                      </div>
                      <div className="rounded-lg border border-[#1f2937] bg-[#111827] p-2">
                        <span className="block text-[10px] text-slate-400">Match Dominant</span>
                        <span className="font-mono text-sm font-bold text-white">
                          Digit {liveSignals.match.prediction}
                        </span>
                        <span className="block text-[10px] text-blue-400">
                          {liveSignals.match.confidence}% conf
                        </span>
                      </div>
                      <div className="rounded-lg border border-[#1f2937] bg-[#111827] p-2">
                        <span className="block text-[10px] text-slate-400">Over/Under Bias</span>
                        <span className="font-mono text-sm font-bold text-white">
                          {liveSignals.overUnder.direction}
                        </span>
                        <span className="block text-[10px] text-slate-400">
                          O {liveSignals.overUnder.overPct}% / U {liveSignals.overUnder.underPct}%
                        </span>
                      </div>
                      <div className="rounded-lg border border-[#1f2937] bg-[#111827] p-2">
                        <span className="block text-[10px] text-slate-400">ACCU Calm Noise</span>
                        <span
                          className={`font-mono text-sm font-bold ${
                            liveSignals.accuNoise.signal === 'BUY_ACCU'
                              ? 'text-emerald-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {liveSignals.accuNoise.signal}
                        </span>
                        <span className="block text-[10px] text-slate-400">
                          Calm {Math.max(0, 100 - liveSignals.accuNoise.metrics.noiseScore)}% • 50/50:{' '}
                          {liveSignals.accu.isNeutral5050 ? 'YES' : `${liveSignals.accu.upPressure}%`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Digit Frequency Distribution 0-9 */}
                  <div className="rounded-xl border border-[#1f2937] bg-[#0b0f17] p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-300">Digit Distribution (0–9)</span>
                      <span className="text-slate-500 font-mono">
                        Last {Math.min(100, engineState.digits.length)} ticks
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {liveSignals.freqList.map((item) => (
                        <div
                          key={item.digit}
                          className={`rounded-lg border p-1.5 text-center ${
                            item.isHot
                              ? 'border-emerald-500/60 bg-emerald-950/30'
                              : item.isCold
                              ? 'border-rose-500/60 bg-rose-950/30'
                              : 'border-[#1f2937] bg-[#111827]'
                          }`}
                        >
                          <div className="font-mono text-xs font-bold text-white">{item.digit}</div>
                          <div className="text-[10px] font-mono text-slate-400">{item.pct}%</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Session Metrics & Auto-Reset on Stop */}
            <div className="shrink-0 border-t border-[#1f2937] bg-[#0b0f17] p-3 space-y-2.5">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-[#1f2937] bg-[#111827] py-1.5 px-2">
                  <span className="block text-[10px] text-slate-400">Total Stake</span>
                  <span className="font-mono text-xs font-bold text-white">
                    {engineState.stats.totalStake.toFixed(2)}
                  </span>
                </div>
                <div className="rounded-lg border border-[#1f2937] bg-[#111827] py-1.5 px-2">
                  <span className="block text-[10px] text-slate-400">Won / Lost</span>
                  <span className="font-mono text-xs font-bold text-white">
                    <span className="text-emerald-400">{engineState.stats.contractsWon}</span> /{' '}
                    <span className="text-red-400">{engineState.stats.contractsLost}</span>
                  </span>
                </div>
                <div className="rounded-lg border border-[#1f2937] bg-[#111827] py-1.5 px-2">
                  <span className="block text-[10px] text-slate-400">Total Profit</span>
                  <span
                    className={`font-mono text-xs font-bold ${
                      engineState.stats.totalProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {engineState.stats.totalProfit >= 0 ? '+' : ''}
                    {engineState.stats.totalProfit.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px]">
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoResetOnStop}
                    onChange={(e) => setAutoResetOnStop(e.target.checked)}
                    className="accent-blue-500"
                  />
                  <span>Auto reset stats on Stop</span>
                </label>
                <button
                  type="button"
                  onClick={() => botEngine.resetStats()}
                  className="rounded-md border border-[#1f2937] bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white"
                >
                  Reset Stats
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Mobile Bottom Controls Strip */}
      <div className="lg:hidden shrink-0 border-t border-[#1f2937] bg-[#111827] px-3 py-2 flex items-center justify-between gap-2 z-30">
        <button
          type="button"
          onClick={() => setIsMobileBlocksOpen((v) => !v)}
          className="flex items-center gap-1.5 rounded-lg border border-[#1f2937] bg-[#0b0f17] px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Blocks className="w-3.5 h-3.5 text-blue-400" />
          <span>Blocks</span>
        </button>

        <div className="text-center font-mono text-xs">
          <span className="text-slate-400 mr-1">P/L:</span>
          <span
            className={`font-bold ${
              engineState.stats.totalProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {engineState.stats.totalProfit >= 0 ? '+' : ''}
            {engineState.stats.totalProfit.toFixed(2)} {currency}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsRunPanelOpen((v) => !v)}
          className="flex items-center gap-1.5 rounded-lg border border-[#1f2937] bg-[#0b0f17] px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Activity className="w-3.5 h-3.5 text-emerald-400" />
          <span>Panel</span>
        </button>
      </div>

      {/* MODAL 1: Load Strategy / XML Import / Quick Templates */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl border border-[#1f2937] bg-[#111827] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#1f2937] px-5 py-3.5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-amber-400" />
                <span>Load XML Strategy or Quick Template</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto custom-scrollbar">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Built-In Blockly Templates
                </h4>
                <div className="grid gap-2">
                  {QUICK_STRATEGIES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setStrategyName(tpl.name);
                        loadXmlIntoWorkspace(tpl.xml, `Loaded "${tpl.name}" template.`);
                        setIsImportModalOpen(false);
                      }}
                      className="rounded-xl border border-[#1f2937] bg-[#0b0f17] p-3 text-left hover:border-blue-500/60 transition-colors"
                    >
                      <div className="text-xs font-bold text-white">{tpl.name}</div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{tpl.description}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#1f2937] pt-4 space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Import Deriv / Blockly XML File
                </h4>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xml"
                  onChange={handleImportFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full rounded-xl border-2 border-dashed border-[#374151] bg-[#0b0f17] py-5 flex flex-col items-center gap-1.5 text-xs text-slate-300 hover:border-blue-500/60"
                >
                  <FileUp className="w-6 h-6 text-blue-400" />
                  <span className="font-semibold">Choose a .xml bot file</span>
                </button>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-400">
                  Or Paste Blockly XML
                </label>
                <textarea
                  rows={4}
                  value={xmlPasteText}
                  onChange={(e) => setXmlPasteText(e.target.value)}
                  placeholder='<xml xmlns="https://developers.google.com/blockly/xml">...</xml>'
                  className="w-full rounded-lg border border-[#1f2937] bg-[#0b0f17] p-2.5 font-mono text-[11px] text-slate-200 focus:border-blue-500 focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!xmlPasteText.includes('<block')) {
                        showToast('error', 'Paste valid Blockly XML first.');
                        return;
                      }
                      loadXmlIntoWorkspace(xmlPasteText, 'Imported pasted XML workspace.');
                      setXmlPasteText('');
                      setIsImportModalOpen(false);
                    }}
                    className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                  >
                    <Upload className="w-3.5 h-3.5 inline mr-1" />
                    Import XML
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Create Variable */}
      {isVariableModalOpen && (
        <div className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateVariableSubmit}
            className="w-full max-w-sm rounded-2xl border border-[#1f2937] bg-[#111827] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Create Variable</h3>
              <button
                type="button"
                onClick={() => setIsVariableModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Variable Name</label>
              <input
                type="text"
                autoFocus
                value={newVariableName}
                onChange={(e) => setNewVariableName(e.target.value)}
                placeholder="e.g. InitialStake"
                className="w-full rounded-lg border border-[#1f2937] bg-[#0b0f17] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsVariableModalOpen(false)}
                className="rounded-lg border border-[#1f2937] px-3 py-1.5 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 3: Bot Prompt Input Modal (replaces native window.prompt) */}
      {promptModal.open && (
        <div className="fixed inset-0 z-[115] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              promptResolverRef.current?.(promptModal.value);
              promptResolverRef.current = null;
              setPromptModal({ open: false, title: 'Bot Input', message: '', value: '' });
            }}
            className="w-full max-w-sm rounded-2xl border border-[#1f2937] bg-[#111827] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-400" />
                <span>{promptModal.title}</span>
              </h3>
            </div>
            <p className="text-xs text-slate-300">{promptModal.message}</p>
            <input
              type="text"
              autoFocus
              value={promptModal.value}
              onChange={(e) => setPromptModal((prev) => ({ ...prev, value: e.target.value }))}
              className="w-full rounded-lg border border-[#1f2937] bg-[#0b0f17] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  promptResolverRef.current?.('');
                  promptResolverRef.current = null;
                  setPromptModal({ open: false, title: 'Bot Input', message: '', value: '' });
                }}
                className="rounded-lg border border-[#1f2937] px-3 py-1.5 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#00a79e] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#00948c]"
              >
                Submit
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 4: Generated JS Code Inspector */}
      {isCodeModalOpen && (
        <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[#1f2937] bg-[#111827] overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1f2937] px-5 py-3.5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Code2 className="w-4 h-4 text-cyan-400" />
                <span>Compiled Strategy Async JavaScript</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsCodeModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-4 bg-[#0b0f17] text-[11px] font-mono text-cyan-200 max-h-[65vh] overflow-auto custom-scrollbar whitespace-pre-wrap">
              {generatedCodePreview || '// Empty workspace'}
            </pre>
          </div>
        </div>
      )}

      {/* MODAL 5: Block Builder Quick Guide / Tutorial */}
      {isTutorialOpen && (
        <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#1f2937] bg-[#111827] overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1f2937] px-5 py-3.5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-blue-400" />
                <span>OTIVO Block Builder Guide</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsTutorialOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-300 leading-relaxed max-h-[75vh] overflow-y-auto custom-scrollbar">
              <p>
                <strong className="text-white">1. Trade parameters:</strong> Configure your market
                (Derived synthetic indices), contract type, tick duration, stake, Take Profit, Stop Loss,{' '}
                <span className="text-blue-300">Virtual Trade Manager</span>, and{' '}
                <span className="text-blue-300">Auto Stake</span> Martingale rules.
              </p>
              <p>
                <strong className="text-white">2. Purchase conditions:</strong> Attach logic,
                digit pattern checks, volatility scanner, single purchases, or{' '}
                <span className="text-amber-300">Synced Dual Orders</span> inside block #2.
              </p>
              <p>
                <strong className="text-white">3. Sell conditions (optional):</strong> Monitor open
                contracts live using <code className="text-cyan-300">Sell is available</code> and{' '}
                <code className="text-cyan-300">Sell at Market</code>.
              </p>
              <p>
                <strong className="text-white">4. Restart trading conditions:</strong> Check{' '}
                <code className="text-cyan-300">Win / Loss</code> results, rotate volatility markets,
                and place <code className="text-cyan-300">Trade again</code> to keep cycling until TP/SL.
              </p>
              <p>
                <strong className="text-white">Cloud &amp; Automation Tools:</strong> Use{' '}
                <span className="text-emerald-300">Auto Reset &amp; Start After TP</span> and{' '}
                <span className="text-[#ff444f]">Scheduled Auto-Start</span> inside the Summary tab
                for hands-free sessions.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const TransactionRow: React.FC<{ item: BuilderTradeRecord; currency: string }> = ({
  item,
  currency,
}) => {
  const uiType = mapContractToUiType(item.contractType);
  return (
    <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2 min-w-0">
        <ContractIcon type={uiType} className="w-5 h-5 shrink-0" />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-white truncate">{item.contractType}</span>
            {item.isVirtual && (
              <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-300">
                VIRTUAL
              </span>
            )}
          </div>
          <div className="text-[10px] text-slate-400 font-mono truncate">
            {item.symbol} • {item.timestamp} • Stake {item.buyPrice.toFixed(2)}
            {item.barrier !== undefined && item.barrier !== '' ? ` • Barrier ${item.barrier}` : ''}
          </div>
          {(item.entrySpot !== undefined || item.exitSpot !== undefined) && (
            <div className="text-[10px] text-slate-500 font-mono">
              Spot: {item.entrySpot ?? '—'} → {item.exitSpot ?? '—'}
            </div>
          )}
        </div>
      </div>

      <div className="text-right shrink-0">
        <div
          className={`font-mono font-bold ${
            item.status === 'won' ? 'text-emerald-400' : 'text-red-400'
          }`}
        >
          {item.profit >= 0 ? '+' : ''}
          {item.profit.toFixed(2)} {currency}
        </div>
        <div className="text-[10px] text-slate-500 font-mono">
          {item.status === 'won' ? `Payout ${item.sellPrice.toFixed(2)}` : 'Lost'}
        </div>
      </div>
    </div>
  );
};
