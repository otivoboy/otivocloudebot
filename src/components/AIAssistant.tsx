import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  X,
  Loader2,
  MessageSquare,
  Brain,
  Layout,
  Code,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Square,
  History,
  FileCode,
  ThumbsUp,
  ThumbsDown,
  RotateCcw,
  Eye,
  Copy,
  Check,
  Paperclip,
  FileText,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import * as Blockly from 'blockly';
import { cn } from '../lib/utils';
import Markdown from 'react-markdown';

type ThinkingState = 'idle' | 'dreaming' | 'blueprinting' | 'cooking' | 'tasting' | 'completed';

const buildSteps = [
  { id: 'dreaming', label: 'Architecting Logic...', icon: Brain },
  { id: 'blueprinting', label: 'Mapping XML Blocks...', icon: Layout },
  { id: 'cooking', label: 'Assembling Blocks...', icon: Code },
  { id: 'tasting', label: 'Validating Schema...', icon: CheckCircle },
];

interface AttachedFile {
  name: string;
  type: string;
  base64Data: string;
  previewUrl?: string;
}

interface Message {
  role: 'user' | 'ai';
  content: string;
  explanation?: string;
  actionTaken?: string;
  attachedFile?: AttachedFile | null;
}

interface AIAssistantProps {
  workspace: Blockly.WorkspaceSvg | null;
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
}

const AIAssistant: React.FC<AIAssistantProps> = ({ workspace, isOpen, setIsOpen }) => {
  const [prompt, setPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [thinkingState, setThinkingState] = useState<ThinkingState>('idle');
  const [isLogsOpen, setIsLogsOpen] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const [messages, setMessages] = useState<Message[]>([]);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [attachedFile, setAttachedFile] = useState<AttachedFile | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadingFileName, setUploadingFileName] = useState<string>('');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingFileName(file.name);
    setUploadProgress(0);
    setAttachedFile(null);

    const reader = new FileReader();

    reader.onprogress = (event) => {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        setUploadProgress(percent);
      }
    };

    reader.onload = () => {
      const base64String = (reader.result as string).split(',')[1];
      const objectUrl = URL.createObjectURL(file);

      setUploadProgress(100);
      setTimeout(() => {
        setAttachedFile({
          name: file.name,
          type: file.type,
          base64Data: base64String,
          previewUrl: objectUrl,
        });
        setUploadProgress(null);
      }, 350);
    };

    reader.onerror = () => {
      console.error('FileReader failed to load file');
      setUploadProgress(null);
    };

    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 1024;
  const [viewportHeight, setViewportHeight] = useState('100dvh');

  useEffect(() => {
    if (!isMobile) return;

    const handleVisualViewportResize = () => {
      if (window.visualViewport) {
        setViewportHeight(`${window.visualViewport.height}px`);
        if (scrollRef.current) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
      }
    };

    window.visualViewport?.addEventListener('resize', handleVisualViewportResize);
    window.visualViewport?.addEventListener('scroll', handleVisualViewportResize);
    handleVisualViewportResize();

    return () => {
      window.visualViewport?.removeEventListener('resize', handleVisualViewportResize);
      window.visualViewport?.removeEventListener('scroll', handleVisualViewportResize);
    };
  }, [isMobile]);

  useEffect(() => {
    if (isLoading) {
      setSeconds(0);
      timerRef.current = setInterval(() => {
        setSeconds((s) => s + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isLoading]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const copyToClipboard = (text: string, idx: number) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(idx);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const generateStrategy = async () => {
    if ((!prompt.trim() && !attachedFile) || !workspace) {
      return;
    }

    const userMessage = prompt;
    const currentXml = workspace
      ? Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace))
      : '';
    const fileToSend = attachedFile;

    setMessages((prev) => [
      ...prev,
      {
        role: 'user',
        content: userMessage || `Analyzed file: ${fileToSend?.name}`,
        attachedFile: fileToSend,
      },
    ]);
    setPrompt('');
    setAttachedFile(null);
    setIsLoading(true);
    setThinkingState('dreaming');

    abortControllerRef.current = new AbortController();

    try {
      const systemInstruction = `
        You are an expert Binary/Deriv Bot developer for the Otivo AI project. Your task is to intelligently modify or generate Blockly XML for a trading strategy based on the user's request.
        
        CURRENT WORKSPACE XML:
        ${currentXml}
        
        MODIFICATION GUIDELINES:
        1. Analyze the CURRENT WORKSPACE XML carefully.
        2. If the user wants to "update", "change", "add", or "modify" something, you MUST return the FULL XML of the workspace.
        3. CRITICAL: Preserve all existing blocks, their positions (x, y coordinates), and their connections exactly as they are in the current workspace, UNLESS the user explicitly asked to change them.
        4. If adding new logic (e.g., a new indicator or a new condition), find a logical place to insert it within the existing structure.
        5. Do NOT remove blocks that the user didn't ask to remove.
        6. If the user's request is a complete replacement (e.g., "build a new bot"), you can start from scratch, but otherwise, always build upon the current XML.
        
        THINKING PROCESS:
        Before generating the XML, think through:
        - What is the current strategy doing?
        - What specific part did the user ask to change?
        - How can I apply this change with minimal disruption to the existing blocks?
        - Are there any variables I need to preserve or create?
        
        CRITICAL CONSTRAINTS:
        - For setting trade predictions (especially in "before_purchase"): ALWAYS use the "set_prediction_single" block. Never use variables (like "prediction_val") for this purpose unless specifically asked to store the value for other uses.
        1. Number of Ticks: For "Rise/Fall" (callput) contracts, the DURATION must be between 5 and 10 ticks. Default to 5 if not specified.
        2. Prediction Barrier: The "PREDICTION" input in "trade_definition_tradeoptions" should ONLY be used for "Over/Under" (overunder) and "Matches/Differs" (matchdiff) contract types. For other types, do not include the PREDICTION value input.
        3. Digit Over/Under Ranges: For "Over/Under" (DIGITOVER/DIGITUNDER) purchase types, ensure the PREDICTION is within these valid ranges to avoid broker validation errors:
           - Over (DIGITOVER): Must be between 0 and 8 (Over 8 expects digit 9). NEVER use 9.
           - Under (DIGITUNDER): Must be between 1 and 9 (Under 1 expects digit 0). NEVER use 0.
        4. Block Arrangement: Ensure all blocks are correctly nested. The "trade_definition" is the root.
        
        AVAILABLE BLOCKS:
        - trade_definition: Root block. Inputs: INITIALIZATION (statement), TRADE_OPTIONS (statement), SUBMARKET (statement).
        - trade_definition_market: Fields "MARKET_LIST", "SUBMARKET_LIST", "SYMBOL_LIST".
        - trade_definition_tradetype: Fields "TRADETYPECAT_LIST", "TRADETYPE_LIST".
        - trade_definition_contracttype: Field "TYPE_LIST".
        - trade_definition_candleinterval: Field "CANDLEINTERVAL_LIST".
        - trade_definition_restartbuysell: Field "TIME_MACHINE_ENABLED" (TRUE/FALSE).
        - trade_definition_restartonerror: Field "RESTARTONERROR" (TRUE/FALSE).
        - trade_definition_switch_market: Field "SYMBOL_LIST" (R_10, R_25, R_50, R_75, R_100, 1HZ10V, 1HZ25V, 1HZ50V, 1HZ75V, 1HZ100V, JD10, JD25, JD50, JD75, JD100, RDBULL, RDBEAR).
        - scan_volatility_markets: Scans all Volatility 10 (1s) to 100 markets (1HZ10V, R_10, 1HZ15V, 1HZ25V, R_25, 1HZ30V, 1HZ50V, R_50, 1HZ75V, R_75, 1HZ90V, 1HZ100V, R_100) looking for the best market.
            - Field "CRITERION": "statistical_edge" (Statistical Edge & Win Rate), "pattern_alignment" (Pattern Alignment Differs / Over-Under), "coldest_digit" (Coldest Digit / Highest Overdue Gap), "dominant_digit" (Dominant High-Frequency Digit).
            - Field "AUTO_SWITCH": "TRUE" (automatically switch bot to trade on the best chosen market each time) or "FALSE" (only find without auto switching).
            - Statement block: Place in "before_purchase", "trade_definition" (INITIALIZATION), or "after_purchase" to scan and switch to the best market.
        - best_volatility_market: Returns the symbol string (e.g. '1HZ10V', 'R_100') of the best chosen Volatility market from the scanner. Output: String.
        - rotate_volatility_market: Rotates across Synthetic Volatility indices (10 1s to 100).
            - Field "CONDITION": "on_win" (rotates on win), "on_loss" (rotates on loss), "always" (every run).
            - Statement block: Place in "after_purchase" to shift focus across synthetic indices after trading.
        - check_digit_pattern_sequence: Monitors consecutive last digits. Output: Boolean.
            - Field "PATTERN":
                - "differs9_under9_under8" (Differs 9 -> Under 9 -> Under 8)
                - "differs0_over0_over1" (Differs 0 -> Over 0 -> Over 1)
                - "even_even_even" (3 Consecutive Even Digits)
                - "odd_odd_odd" (3 Consecutive Odd Digits)
                - "repeat_digit" (Repeating Consecutive Digits)
                - "ascending" (Ascending Digits D1 < D2 < D3)
                - "descending" (Descending Digits D1 > D2 > D3)
        - set_entry_armed: Sets internal state-based entry arming. Statement block.
            - Field "ARMED": "TRUE" (Armed to purchase) or "FALSE" (Disarmed).
        - is_entry_armed: Checks if state-based entry is currently armed. Output: Boolean.
        - trade_definition_tradeoptions: 
            - Field "DURATIONTYPE_LIST" (t, s, m, h, d). Use 't' for ticks.
            - Field "BARRIER_TYPE" (offset_plus, offset_minus, absolute).
            - Value input "DURATION": Number of ticks/seconds.
            - Value input "AMOUNT": Stake amount.
            - Value input "TAKE_PROFIT": Take profit amount in USD.
            - Value input "STOP_LOSS": Stop loss amount in USD.
            - Value input "PREDICTION": Only for digits/overunder.
            - Value input "BARRIER": Only for higherlower (target price offset, e.g. "+0.37" or 0.37).
        - trade_definition_accumulator:
            - Field "GROWTHRATE_LIST" (0.01, 0.02, 0.03, 0.04, 0.05).
            - Value input "AMOUNT": Stake amount.
            - Value input "TAKE_PROFIT": Take profit amount in USD.
        - trade_definition_multiplier:
            - Field "MULTIPLIERTYPE_LIST" (10, 20, 40, 100, 200).
            - Field "CURRENCY_LIST" (USD).
            - Value input "AMOUNT": Stake amount.
        - accu_tp_limit: Calculates Expected Profit based on a percentage of the current stake. Value input "PERCENT" (Percentage). Output: Number.
        - multiplier_take_profit: Value input "AMOUNT".
        - multiplier_stop_loss: Value input "AMOUNT".
        - smaa_statement: Field "VARIABLE". Statement input "STATEMENT" (usually a list of ticks).
        - bba_statement: Field "VARIABLE", "BBRESULT_LIST" (Upper, Middle, Lower). Statement input "STATEMENT".
        - emaa_statement: Field "VARIABLE". Statement input "STATEMENT".
        - rsia_statement: Field "VARIABLE". Statement input "STATEMENT".
        - macda_statement: Field "VARIABLE", "MACDFIELDS_LIST" (MACD, Signal, Histogram). Statement input "STATEMENT".
        - std_dev_multiplier_up: Value input "UPMULTIPLIER".
        - std_dev_multiplier_down: Value input "DOWNMULTIPLIER".
        - fast_ema_period: Value input "FAST_EMA_PERIOD".
        - slow_ema_period: Value input "SLOW_EMA_PERIOD".
        - signal_ema_period: Value input "SIGNAL_EMA_PERIOD".
        - stat: Returns a statistical value.
        - stat_list: Returns a list of statistical values.
        - lastDigitList: Returns a list of the last 100 digits.
        - read_ohlc_obj: Field "OHLCFIELD_LIST" (open, high, low, close, epoch). Value input "OHLCOBJ".
        - ohlc_values_in_list: Field "OHLCFIELD_LIST". Value input "OHLCLIST".
        - sell_price: Returns the current sell price.
        - payout: Returns the potential payout.
        - ask_price: Returns the current ask price.
        - notify_telegram: Value inputs "TELEGRAM_ACCESS_TOKEN", "TELEGRAM_CHAT_ID", "TELEGRAM_MESSAGE".
        - epoch: Returns the current epoch time.
        - tick_delay: Value input "DELAY" (number of ticks).
        - totimestamp: Value input "DATETIME" (string). Returns timestamp.
        - todatetime: Value input "TIMESTAMP" (number). Returns datetime string.
        - before_purchase: Root block for purchase logic. Input "BEFOREPURCHASE_STACK" (statement).
        - purchase: Field "PURCHASE_LIST" (RISE, FALL, DIGITMATCH, DIGITDIFF, DIGITOVER, DIGITUNDER, RUNHIGH, RUNLOW, ACCU, DIGITEVEN, DIGITODD). Use "DIGITDIFF" for "differ" bots. Use "RUNHIGH" for "Only Ups" and "RUNLOW" for "Only Downs".
        - purchase_dual: Fields "TYPE1", "TYPE2" (DIGITOVER, DIGITUNDER, RISE, FALL, RUNHIGH, RUNLOW, DIGITEVEN, DIGITODD, DIGITMATCH, DIGITDIFF). Use this to purchase two DIFFERENT contracts simultaneously.
        - purchase_over_under_dual: Value inputs "OVER_BARRIER", "UNDER_BARRIER". Use this to execute DIGITOVER & DIGITUNDER simultaneously with custom barrier predictions.
        - purchase_dual_with_barriers: Fields "TYPE1", "TYPE2", Value inputs "BARRIER1", "BARRIER2". Use this to purchase two contracts simultaneously with explicit barriers.
        - after_purchase: Root block for restart logic. Input "AFTERPURCHASE_STACK" (statement).
        - trade_again: Statement block to restart trading.
        - stop_bot: Statement block to stop the bot.
        - notify: Field "NOTIFICATION_TYPE" (success, warn, info, error). Field "NOTIFICATION_SOUND" (silent, announcement). Value input "MESSAGE".
        - text: Field "TEXT".
        - text_join: Statement input "STACK" (text_statement).
        - text_append: Field "VAR". Value input "TEXT".
        - text_length: Value input "VALUE".
        - text_isEmpty: Value input "VALUE".
        - text_indexOf: Field "END" (FIRST, LAST). Value inputs "VALUE", "FIND".
        - text_charAt: Field "WHERE" (FROM_START, FROM_END, FIRST, LAST, RANDOM). Value inputs "VALUE", "AT".
        - text_getSubstring: Field "WHERE1", "WHERE2". Value inputs "STRING", "AT1", "AT2".
        - text_changeCase: Field "CASE" (UPPERCASE, LOWERCASE, TITLECASE). Value input "TEXT".
        - text_trim: Field "MODE" (BOTH, LEFT, RIGHT). Value input "TEXT".
        - math_number: Field "NUM".
        - math_arithmetic: Fields "OP" (ADD, MINUS, MULTIPLY, DIVIDE). Inputs "A", "B".
        - math_trig: Field "OP" (SIN, COS, TAN, ASIN, ACOS, ATAN). Value input "NUM".
        - math_modulo: Value inputs "DIVIDEND", "DIVISOR".
        - math_constrain: Value inputs "VALUE", "LOW", "HIGH".
        - logic_compare: Fields "OP" (EQ, NEQ, LT, LTE, GT, GTE). Inputs "A", "B".
        - logic_operation: Fields "OP" (AND, OR). Inputs "A", "B".
        - controls_if: Statement input "IF0" (logic), "DO0" (statement). Use <mutation else="1"></mutation> inside the block to add an "ELSE" statement input "ELSE".
        - controls_repeat: Field "TIMES" (10, 20, 50, 100). Statement input "DO".
        - controls_repeat_ext: Value input "TIMES". Statement input "DO".
        - contract_check_result: Field "CHECK_RESULT" (win, loss). Output: Boolean.
        - variables_set: Field "VAR". Value input "VALUE".
        - variables_get: Field "VAR". Output: null.
        - digit_signal_pattern: Analyzes the last 4 digits for specific structural patterns (X,X,Y,X or X,Y,X,X) and returns the digit X if found, or -1. Output: Number.
        - digit_pattern: Receives a signal (usually from digit_signal_pattern) and allows selecting that digit for prediction. Value input "SIGNAL". Output: Number.
        - consecutive_digits: Returns the digit that has been consecutive for N times, or -1 if no such digit exists. Field "COUNT" (Number 1-10). Output: Number.
        - set_prediction_single: Sets a single trade prediction value. Value input: "PREDICTION".
        - set_prediction: Sets dual trade prediction values (for simultaneous dual trades). Value inputs: "PREDICTION" (Prediction 1), "PREDICTION2" (Prediction 2).
        - last_digit: Returns the last digit of the current tick. Output: Number.
        - least_digit: Returns the least frequent digit from the last 100 ticks (legacy). Output: Number.
        - least_frequent_digit: Returns the least frequent digit from the last 100 ticks. Output: Number.
        - most_frequent_digit: Returns the most frequent digit from the last 100 ticks. Output: Number.
        - rise_fall_signal: Returns 'RISE', 'FALL', or 'NEUTRAL'. Output: String.
        - even_odd_signal: Returns 'EVEN', 'ODD', or 'NEUTRAL'. Output: String.
        - over_under_signal: Returns 'OVER 4', 'UNDER 5', or 'NEUTRAL'. Output: String.
        - total_profit: Returns the total profit/loss. Output: Number.
        - total_runs: Returns the total number of runs. Output: Number.
        - total_win: Returns the total number of wins. Output: Number.
        - total_loss: Returns the total number of losses. Output: Number.
        - math_on_list: Field "OP" (SUM, MIN, MAX, AVERAGE, MEDIAN, MODE, STD_DEV, RANDOM). Value input "LIST". Output: Number.
        - math_single: Field "OP" (ROOT, ABS, NEG, LN, LOG10, EXP, POW10). Value input "NUM". Output: Number.
        - math_round: Field "OP" (ROUND, ROUNDUP, ROUNDDOWN). Value input "NUM". Output: Number.
        - timeout: Value input "SECONDS". Statement input "STACK" (then do).
        - procedures_defnoreturn: Root block for a function without return. Field "NAME". Input "STACK" (statement).
        - procedures_defreturn: Root block for a function with return. Field "NAME". Input "STACK" (statement). Input "RETURN" (value).
        - procedures_callnoreturn: Statement block to call a function. Field "NAME".
        - procedures_callreturn: Value block to call a function. Field "NAME". Output: null.
        - lists_create_with: STANDALONE Statement block to create a list and assign it to a variable. Use this ON ITS OWN, do NOT wrap it in variables_set.
            - Field "VARIABLE": The name of the variable to set.
            - Statement input "STACK": Chains "lists_statement" blocks.
        - lists_statement: Item block for lists_create_with.
            - Value input "VALUE": The value of the item.
            - Use <next> to chain multiple lists_statement blocks.
        - lists_getIndex: Value block to get an item from a list. Field "MODE" (GET, GET_REMOVE, REMOVE). Field "WHERE" (FROM_START, FROM_END, FIRST, LAST, RANDOM). Value input "VALUE" (list). Output: null.
        - lists_setIndex: Statement block to set an item in a list. Field "MODE" (SET, INSERT). Field "WHERE" (FROM_START, FROM_END, FIRST, LAST, RANDOM). Input "LIST" (list). Input "TO" (value).
        - lists_repeat: Value inputs "ITEM", "NUM".
        - lists_isEmpty: Value input "VALUE".
        - lists_indexOf: Field "END" (FIRST, LAST). Value inputs "VALUE", "FIND".
        - lists_getSublist: Field "WHERE1", "WHERE2". Value inputs "LIST", "AT1", "AT2".
        - lists_split: Field "MODE" (SPLIT, JOIN). Value inputs "INPUT", "DELIM".
        - lists_sort: Field "TYPE" (NUMERIC, ALPHABETIC, IGNORE_CASE), "ORDER" (1, -1). Value input "LIST".
        - block_holder: Statement input "STACK".
        - tick_analysis: Root block for tick-by-tick analysis. Input "TICKANALYSIS_STACK" (statement).
        - console: Value input "MESSAGE".
        
        XML STRUCTURE RULES:
        - Use <xml xmlns="https://developers.google.com/blockly/xml"> as the root.
        - ALWAYS include a <variables> tag at the top of the XML if you are using any variables. Example: <variables><variable id="...">myVar</variable></variables>.
        - "trade_definition" should be at x="50", y="50".
        - Inside "SUBMARKET" statement of "trade_definition", chain: market -> tradetype -> contracttype -> candleinterval -> restartbuysell -> restartonerror.
        - Inside "TRADE_OPTIONS" statement of "trade_definition", use (tradeoptions OR trade_definition_accumulator).
        - ALWAYS include "trade_again" at the end of the "AFTERPURCHASE_STACK" in "after_purchase".
        - ALWAYS include "Expected Profit" and "Stop Loss" variables in the "INITIALIZATION" block of "trade_definition".
        - Connect these variables to the "TAKE_PROFIT" and "STOP_LOSS" inputs of the "trade_definition_tradeoptions" block.
        - "before_purchase" should be at x="50", y="600".
        - "after_purchase" should be at x="550", y="250".
        
        OUTPUT ONLY THE XML FIRST, followed by a brief explanation of the changes you made in markdown format.
      `;

      let activeSystemInstruction = systemInstruction;
      if (fileToSend) {
        activeSystemInstruction += `\n\nCRITICAL MULTIMODAL INSTRUCTION:\nThe user has attached a file (${fileToSend.name}, type: ${fileToSend.type}) describing or illustrating their strategy. Analyze the content of this file with utmost detail. Your output XML and strategy MUST precisely implement the logic shown or described in this file.`;
      }

      const history = messages.map((msg) => {
        const parts: any[] = [];
        if (msg.role === 'user' && msg.attachedFile) {
          parts.push({
            inlineData: {
              mimeType: msg.attachedFile.type,
              data: msg.attachedFile.base64Data,
            },
          });
        }
        parts.push({ text: msg.content });
        return {
          role: msg.role === 'ai' ? 'model' : 'user',
          parts,
        };
      });

      const parts: any[] = [];
      if (fileToSend) {
        parts.push({
          inlineData: {
            mimeType: fileToSend.type,
            data: fileToSend.base64Data,
          },
        });
      }
      parts.push({
        text:
          userMessage ||
          'Analyze this file and create a trading bot as per the strategy shown or described in the file.',
      });

      const res = await fetch('/api/ai/bot-architect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: activeSystemInstruction,
          contents: [...history, { role: 'user', parts }],
        }),
        signal: abortControllerRef.current.signal,
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        if (errBody?.missingKey) {
          setMessages((prev) => [
            ...prev,
            {
              role: 'ai',
              content:
                'AI Strategy Engine is waiting for a server `GEMINI_API_KEY`. Add `GEMINI_API_KEY` to your environment configuration to enable AI Bot Architect.',
            },
          ]);
          setThinkingState('idle');
          return;
        }
        throw new Error(errBody?.error || `HTTP ${res.status}`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('Streaming response body not available.');
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      let streamError = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventType = 'message';
          let dataLine = '';
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventType = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLine += line.slice(5).trim();
            }
          }
          if (!dataLine) continue;
          try {
            const payload = JSON.parse(dataLine);
            if (eventType === 'thought') {
              setThinkingState('blueprinting');
            } else if (eventType === 'text') {
              setThinkingState('cooking');
            } else if (eventType === 'done' && typeof payload?.text === 'string') {
              fullText = payload.text;
            } else if (eventType === 'error' && payload?.error) {
              streamError = String(payload.error);
            }
          } catch {
            // ignore malformed chunk
          }
        }
      }

      if (abortControllerRef.current?.signal.aborted) return;

      if (streamError && !fullText) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'ai',
            content: `Error: The AI Assistant is currently unavailable. Details: ${streamError}.`,
          },
        ]);
        setThinkingState('idle');
        return;
      }

      if (!fullText.trim()) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'ai',
            content: 'No response was returned by the AI engine. Please try again.',
          },
        ]);
        setThinkingState('idle');
        return;
      }

      setThinkingState('tasting');
      await new Promise((resolve) => setTimeout(resolve, 900));

      const rawText = fullText.trim();
      const xmlMatch = rawText.match(/<xml[\s\S]*?<\/xml>/);
      const xmlText = xmlMatch ? xmlMatch[0] : '';
      const explanationText = rawText.replace(xmlText, '').trim();

      if (xmlText) {
        try {
          const parser = new DOMParser();
          const xmlDoc = parser.parseFromString(xmlText, 'text/xml');

          workspace.clear();

          const variables = xmlDoc.documentElement.getElementsByTagName('variables')[0];
          if (variables) {
            Blockly.Xml.domToVariables(variables, workspace);
          }

          Blockly.Xml.domToWorkspace(xmlDoc.documentElement, workspace);

          if (typeof (workspace as any).cleanUp === 'function') {
            (workspace as any).cleanUp();
          }
          workspace.scrollCenter();

          setMessages((prev) => [
            ...prev,
            {
              role: 'ai',
              content: 'Strategy updated successfully.',
              explanation: explanationText || "I've updated the workspace with the requested changes.",
              actionTaken: 'Updated Workspace Blocks',
            },
          ]);
          setThinkingState('completed');
        } catch (err) {
          console.error('XML Parsing Error:', err);
          setMessages((prev) => [
            ...prev,
            {
              role: 'ai',
              content:
                'I generated a strategy, but there was an error loading it into the workspace. Please try again with a simpler prompt.',
            },
          ]);
          setThinkingState('idle');
        }
      } else {
        setMessages((prev) => [...prev, { role: 'ai', content: rawText }]);
        setThinkingState('completed');
      }
    } catch (error: any) {
      if (error?.name === 'AbortError') return;
      console.error('Gemini Error:', error);
      setMessages((prev) => [
        ...prev,
        {
          role: 'ai',
          content:
            'Sorry, I encountered an error while generating your strategy. Please try again later.',
        },
      ]);
      setThinkingState('idle');
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsLoading(false);
      setThinkingState('idle');
      setMessages((prev) => [...prev, { role: 'ai', content: 'Generation stopped by user.' }]);
    }
  };

  const isStepCompleted = (stepId: string) => {
    const states: ThinkingState[] = ['dreaming', 'blueprinting', 'cooking', 'tasting', 'completed'];
    const currentIndex = states.indexOf(thinkingState);
    const stepIndex = buildSteps.findIndex((s) => s.id === stepId);
    return currentIndex > stepIndex;
  };

  const isStepActive = (stepId: string) => {
    return thinkingState === stepId;
  };

  return (
    <>
      {/* Floating Button */}
      <motion.button
        onClick={() => setIsOpen(true)}
        animate={{
          borderColor: ['#ff444f', '#00a79e', '#ffc107', '#ff444f'],
        }}
        transition={{
          duration: 4,
          repeat: Infinity,
          ease: 'linear',
        }}
        className="fixed bottom-[70px] md:bottom-6 right-3 md:right-6 w-14 h-14 bg-[#0e0e0e]/90 border-2 rounded-full flex items-center justify-center shadow-lg hover:scale-110 transition-transform z-[9999] group overflow-hidden cursor-pointer"
        title="OTIVO AI Assistant"
      >
        <img
          src="/logo.png"
          alt="OTIVO AI"
          className="w-8 h-8 object-contain"
          referrerPolicy="no-referrer"
        />
        <span className="absolute right-16 bg-[#151717] text-white text-xs px-2 py-1 rounded border border-[#2d2f2f] opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
          <span className="font-jazz tracking-[0.1em]">OTIVO AI</span> Assistant
        </span>
      </motion.button>

      {/* Chat Modal */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            style={isMobile ? { height: viewportHeight, top: 0, bottom: 0, left: 0, right: 0 } : {}}
            className={cn(
              'fixed bg-[#0d0e12] border-t md:border border-[#2d2f36] md:rounded-2xl shadow-2xl flex flex-col z-[9999] overflow-hidden transition-all duration-75',
              !isMobile ? 'bottom-24 right-6 w-[450px] h-[650px]' : 'inset-0 h-full w-full'
            )}
          >
            {/* Header */}
            <div className="p-4 border-b border-[#2d2f36] flex items-center justify-between bg-[#1a1b21] shrink-0">
              <div className="flex items-center space-x-3">
                <motion.div
                  animate={{
                    borderColor: ['#d4af37', '#4af626', '#d4af37'],
                  }}
                  transition={{
                    duration: 4,
                    repeat: Infinity,
                    ease: 'linear',
                  }}
                  className="w-10 h-10 bg-transparent border-2 rounded-xl flex items-center justify-center overflow-hidden shadow-[0_0_15px_rgba(212,175,55,0.2)]"
                >
                  <img
                    src="/logo.png"
                    alt="OTIVO AI"
                    className="w-7 h-7 object-contain"
                    referrerPolicy="no-referrer"
                  />
                </motion.div>
                <div>
                  <h3 className="text-lg font-jazz tracking-[0.15em] text-[#d4af37]">OTIVO AI</h3>
                  <p className="text-[10px] text-[#9ba1a6] uppercase tracking-widest font-bold">
                    Architect Assistant
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-3">
                {messages.length > 0 && (
                  <button
                    onClick={() => {
                      setMessages([]);
                      setThinkingState('idle');
                    }}
                    className="text-[10px] text-[#555] hover:text-[#d4af37] transition-colors font-bold uppercase cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  onClick={() => setIsOpen(false)}
                  className="text-[#9ba1a6] hover:text-white transition-colors p-1 hover:bg-[#2d2f36] rounded-lg cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Working Section */}
            <div className="bg-[#1a1b21] border-b border-[#2d2f36] shrink-0">
              <div
                className="p-4 flex items-center gap-3 cursor-pointer hover:bg-white/5 transition-colors"
                onClick={() => setIsLogsOpen(!isLogsOpen)}
              >
                <div
                  className={cn(
                    'w-4 h-4 border-2 border-[#d4af37]/20 border-t-[#d4af37] rounded-full',
                    isLoading && 'animate-spin'
                  )}
                />
                <span className="text-sm font-medium text-[#ececec]">
                  {isLoading
                    ? 'Working'
                    : thinkingState === 'completed'
                    ? 'Task Completed Successfully'
                    : 'OTIVO Architect Ready'}
                </span>
                {isLoading && (
                  <span className="text-xs text-[#9ba1a6] ml-auto font-mono">
                    Running for {seconds}s
                  </span>
                )}
                <div className="text-[#9ba1a6] ml-2">
                  {isLogsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </div>
              </div>

              <AnimatePresence>
                {isLogsOpen && (isLoading || thinkingState !== 'idle') && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="px-4 pb-4 overflow-hidden"
                  >
                    <div className="pl-4 border-l border-[#2d2f36] space-y-3 mt-2">
                      {buildSteps.map((step) => {
                        const completed = isStepCompleted(step.id);
                        const active = isStepActive(step.id);
                        return (
                          <div
                            key={step.id}
                            className={cn(
                              'flex items-center gap-3 text-[13px] transition-colors duration-300',
                              active ? 'text-[#ececec] font-medium' : 'text-[#9ba1a6]'
                            )}
                          >
                            <span className="w-5 text-center flex items-center justify-center">
                              {completed ? (
                                <CheckCircle size={14} className="text-[#4af626]" />
                              ) : (
                                <step.icon
                                  size={14}
                                  className={active ? 'text-[#d4af37]' : 'text-[#9ba1a6]'}
                                />
                              )}
                            </span>
                            <span>{step.label}</span>
                            {active && (
                              <motion.span
                                animate={{ opacity: [0, 1, 0] }}
                                transition={{ duration: 1.5, repeat: Infinity }}
                                className="w-1.5 h-1.5 rounded-full bg-[#d4af37] ml-2"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Messages Area */}
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar bg-[#0d0e12]"
            >
              {messages.length === 0 && (
                <div className="flex flex-col items-center justify-center h-full text-center space-y-6 opacity-30">
                  <div className="w-20 h-20 rounded-full bg-[#d4af37]/5 flex items-center justify-center border border-[#d4af37]/10">
                    <MessageSquare size={40} className="text-[#d4af37]" />
                  </div>
                  <p className="text-xs text-[#9ba1a6] max-w-[250px] leading-relaxed uppercase tracking-widest font-bold">
                    Describe your strategy goals to begin the architecture process
                  </p>
                </div>
              )}
              {messages.map((msg, idx) => (
                <div key={idx} className="flex flex-col space-y-1">
                  <div
                    className={cn(
                      'flex group relative',
                      msg.role === 'user' ? 'justify-end' : 'justify-start'
                    )}
                  >
                    <div
                      className={cn(
                        'max-w-[90%] p-4 rounded-2xl text-sm leading-relaxed',
                        msg.role === 'user'
                          ? 'bg-[#d4af37] text-black font-medium rounded-tr-none'
                          : 'bg-transparent text-[#ececec] border-none p-0'
                      )}
                    >
                      {msg.role === 'user' ? (
                        <div className="space-y-2">
                          {msg.attachedFile && (
                            <div className="p-2 bg-black/10 border border-black/5 rounded-xl flex items-center gap-2.5 max-w-[240px] text-xs">
                              <div className="w-10 h-10 rounded bg-black/20 overflow-hidden flex items-center justify-center shrink-0 border border-black/5 shadow-sm">
                                {msg.attachedFile.type.startsWith('image/') ? (
                                  <img
                                    src={`data:${msg.attachedFile.type};base64,${msg.attachedFile.base64Data}`}
                                    alt="Attached"
                                    className="w-full h-full object-cover"
                                  />
                                ) : msg.attachedFile.type.startsWith('video/') ? (
                                  <video
                                    src={`data:${msg.attachedFile.type};base64,${msg.attachedFile.base64Data}`}
                                    className="w-full h-full object-cover"
                                    muted
                                    playsInline
                                  />
                                ) : (
                                  <FileText size={16} className="text-black/60" />
                                )}
                              </div>
                              <div className="flex flex-col min-w-0">
                                <span className="truncate font-sans font-medium text-black/95 text-[11px]">
                                  {msg.attachedFile.name}
                                </span>
                                <span className="text-black/55 text-[9px] font-semibold mt-0.5">
                                  {msg.attachedFile.type.startsWith('image/')
                                    ? 'Image'
                                    : msg.attachedFile.type.startsWith('video/')
                                    ? 'Video'
                                    : 'Document'}
                                </span>
                              </div>
                            </div>
                          )}
                          <div className="break-words">{msg.content}</div>
                        </div>
                      ) : (
                        <div className="space-y-4 w-full">
                          {msg.actionTaken && (
                            <div className="bg-[#1a1b21] border border-[#2d2f36] rounded-xl overflow-hidden">
                              <div className="p-3 border-b border-[#2d2f36] flex items-center gap-2 bg-white/5">
                                <History size={14} className="text-[#9ba1a6]" />
                                <span className="text-xs font-medium text-[#ececec]">
                                  Action history
                                </span>
                              </div>
                              <div className="p-4 space-y-3">
                                <p className="text-xs text-[#9ba1a6]">
                                  Here are key actions taken for the app:
                                </p>
                                <div className="flex items-center justify-between bg-black/20 p-3 rounded-lg border border-white/5">
                                  <div className="flex items-center gap-3">
                                    <FileCode size={16} className="text-[#d4af37]" />
                                    <div className="flex flex-col">
                                      <span className="text-[11px] text-[#9ba1a6]">
                                        Edited Workspace
                                      </span>
                                      <span className="text-xs text-[#ececec] font-mono">
                                        {msg.actionTaken}
                                      </span>
                                    </div>
                                  </div>
                                  <CheckCircle size={16} className="text-[#4af626]" />
                                </div>
                              </div>
                            </div>
                          )}

                          <div className="markdown-body text-sm text-[#ececec] leading-relaxed">
                            <Markdown>{msg.explanation || msg.content}</Markdown>
                          </div>

                          {msg.role === 'ai' && msg.actionTaken && (
                            <div className="flex flex-wrap items-center gap-2 md:gap-4 pt-2">
                              <button className="flex items-center gap-1.5 text-[11px] text-[#9ba1a6] hover:text-[#ececec] transition-colors bg-[#1a1b21] px-2 py-1 rounded md:bg-transparent md:p-0">
                                <History size={14} /> Checkpoint
                              </button>
                              <button className="flex items-center gap-1.5 text-[11px] text-[#d4af37] hover:text-[#f9d423] transition-colors font-medium bg-[#1a1b21] px-2 py-1 rounded md:bg-transparent md:p-0">
                                <Eye size={14} /> View changes
                              </button>
                              <button className="flex items-center gap-1.5 text-[11px] text-[#9ba1a6] hover:text-[#ececec] transition-colors bg-[#1a1b21] px-2 py-1 rounded md:bg-transparent md:p-0">
                                <RotateCcw size={14} /> Restore
                              </button>
                              <div className="flex items-center gap-2 ml-auto">
                                <button className="p-1.5 text-[#9ba1a6] hover:text-[#ececec] hover:bg-white/5 rounded-md transition-all">
                                  <ThumbsUp size={14} />
                                </button>
                                <button className="p-1.5 text-[#9ba1a6] hover:text-[#ececec] hover:bg-white/5 rounded-md transition-all">
                                  <ThumbsDown size={14} />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  {msg.role === 'user' && (
                    <div className="flex justify-end pr-1">
                      <button
                        onClick={() => copyToClipboard(msg.content, idx)}
                        className="flex items-center gap-1 text-[10px] text-[#9ba1a6] hover:text-[#d4af37] transition-colors p-1"
                        title="Copy message"
                      >
                        {copiedId === idx ? (
                          <span className="flex items-center gap-1 text-[#4af626]">
                            <Check size={12} /> Copied
                          </span>
                        ) : (
                          <span className="flex items-center gap-1">
                            <Copy size={12} /> Copy
                          </span>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Input Area */}
            <div className="p-4 bg-[#1a1b21] border-t border-[#2d2f36] shrink-0">
              {/* File Loading Progress */}
              {uploadProgress !== null && (
                <div className="mb-3 p-3 bg-[#1e2127] border border-[#2d2f36] rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-3 truncate">
                      <div className="w-10 h-10 rounded bg-[#15171a] border border-[#2d2f36] flex items-center justify-center shrink-0">
                        <Loader2 className="animate-spin text-[#d4af37]" size={16} />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="truncate font-sans font-medium text-slate-200 text-xs">
                          {uploadingFileName}
                        </span>
                        <span className="text-slate-500 text-[10px] mt-0.5">
                          Loading... {uploadProgress}%
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-[#15171a] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#d4af37] to-[#f9d423] transition-all duration-300 ease-out rounded-full"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Attached File Preview */}
              {attachedFile && (
                <div className="mb-3 p-3 bg-[#1e2127] border border-[#2d2f36] rounded-xl flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3 truncate">
                    <div className="w-12 h-12 rounded bg-black/40 border border-[#2d2f36] overflow-hidden flex items-center justify-center shrink-0 shadow-inner">
                      {attachedFile.type.startsWith('image/') ? (
                        <img
                          src={
                            attachedFile.previewUrl ||
                            `data:${attachedFile.type};base64,${attachedFile.base64Data}`
                          }
                          alt="Attached Thumbnail"
                          className="w-full h-full object-cover"
                        />
                      ) : attachedFile.type.startsWith('video/') ? (
                        <video
                          src={
                            attachedFile.previewUrl ||
                            `data:${attachedFile.type};base64,${attachedFile.base64Data}`
                          }
                          className="w-full h-full object-cover"
                          muted
                          playsInline
                        />
                      ) : (
                        <FileText size={20} className="text-[#d4af37]" />
                      )}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="truncate font-sans font-medium text-[#8fa6cc] text-[12px] max-w-[200px] sm:max-w-[320px]">
                        {attachedFile.name}
                      </span>
                      <span className="text-slate-500 text-[11px] font-medium mt-0.5">
                        {attachedFile.type.startsWith('image/')
                          ? 'Image'
                          : attachedFile.type.startsWith('video/')
                          ? 'Video'
                          : 'Document'}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      if (attachedFile.previewUrl) {
                        URL.revokeObjectURL(attachedFile.previewUrl);
                      }
                      setAttachedFile(null);
                    }}
                    className="p-1.5 hover:bg-white/5 rounded-full text-[#9ba1a6] hover:text-white transition-all shrink-0 ml-2"
                  >
                    <X size={16} />
                  </button>
                </div>
              )}

              <div className="flex gap-3 items-center">
                <div className="flex-1 bg-[#23252b] border border-[#2d2f36] rounded-xl px-4 py-1 flex items-center focus-within:border-[#d4af37] transition-all shadow-inner">
                  <textarea
                    ref={textareaRef}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    onFocus={() => {
                      if (isMobile) {
                        setTimeout(() => {
                          textareaRef.current?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'center',
                          });
                        }, 300);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        generateStrategy();
                      }
                    }}
                    placeholder="Ask OTIVO to build or update a bot..."
                    className="flex-1 bg-transparent border-none py-3 text-sm text-white focus:outline-none resize-none h-12 custom-scrollbar"
                  />
                  <input
                    type="file"
                    id="file-upload"
                    className="hidden"
                    onChange={handleFileChange}
                    accept="image/*,video/*,.pdf,.txt,.doc,.docx,.xls,.xlsx,.csv"
                  />
                  <label
                    htmlFor="file-upload"
                    className="p-2 text-[#9ba1a6] hover:text-[#d4af37] hover:bg-white/5 rounded-lg cursor-pointer transition-colors shrink-0"
                    title="Upload photo, video, or document"
                  >
                    <Paperclip size={18} />
                  </label>
                </div>
                <button
                  onClick={isLoading ? handleStop : generateStrategy}
                  disabled={(!isLoading && !prompt.trim() && !attachedFile) || uploadProgress !== null}
                  className={cn(
                    'w-12 h-12 rounded-xl flex items-center justify-center transition-all shadow-lg active:scale-95',
                    isLoading
                      ? 'bg-[#ff444f] text-white hover:bg-[#ff555f] shadow-[0_4px_15px_rgba(255,68,79,0.3)]'
                      : 'bg-[#d4af37] text-black hover:bg-[#f9d423] shadow-[0_4px_15px_rgba(212,175,55,0.3)]'
                  )}
                >
                  {isLoading ? <Square size={18} fill="currentColor" /> : <Send size={20} />}
                </button>
              </div>
              <div className="mt-3 text-center space-y-1">
                <p className="text-[9px] text-[#555] font-bold uppercase tracking-tighter">
                  Architecture Engine| Powered by OTIVO AI
                </p>
                <p className="text-[10px] text-[#9ba1a6] font-medium">
                  OTIVO AI can make mistakes. Review the generated blocks carefully.
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default AIAssistant;
