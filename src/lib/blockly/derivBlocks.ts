import type * as BlocklyType from 'blockly';
import { registerProcedureBlocks } from '../blocklyProcedures';
import { botEngine } from '../blocklyBotEngine';

export const OTIVO_LOGO_WHITE =
  'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAiIGhlaWdodD0iNDAiIHZpZXdCb3g9IjAgMCA0MCA0MCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KICA8cGF0aCBkPSJNMjAgNUwzNSAxMi41VjI3LjVMMjAgMzVMNSAyNy41VjEyLjVMMjAgNVoiIHN0cm9rZT0id2hpdGUiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPgogIDxwYXRoIGQ9Ik0yMCAxMlYyOCIgc3Ryb2tlPSJ3aGl0ZSIgc3Ryb2tlLXdpZHRoPSIyIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KICA8cGF0aCBkPSJNMTQgMThIMjYiIHN0cm9rZT0id2hpdGUiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+CiAgPHBhdGggZD0iTTE0IDIySDI2IiBzdHJva2U9IndoaXRlIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPgogIDxjaXJjbGUgY3g9IjIwIiBjeT0iMjAiIHI9IjQiIHN0cm9rZT0id2hpdGUiIHN0cm9rZS13aWR0aD0iMiIvPgo8L3N2Zz4=';
export const PLUS_ICON =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9IndoaXRlIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI+PGxpbmUgeDE9IjEyIiB5MT0iNSIgeDI9IjEyIiB5Mj0iMTkiPjwvbGluZT48bGluZSB4MT0iNSIgeTE9IjEyIiB4Mj0iMTkiIHkyPSIxMiI+PC9saW5lPjwvc3ZnPg==';
export const MINUS_ICON =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9IndoaXRlIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI+PGxpbmUgeDE9IjUiIHkxPSIxMiIgeDI9IjE5IiB5Mj0iMTIiPjwvbGluZT48L3N2Zz4=';
export const TRADE_PARAMS_ICON =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9IndoaXRlIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI+PGxpbmUgeDE9IjgiIHkxPSI2IiB4Mj0iMjEiIHkyPSI2Ij48L2xpbmU+PGxpbmUgeDE9IjgiIHkxPSIxMiIgeDI9IjIxIiB5Mj0iMTIiPjwvbGluZT48bGluZSB4MT0iOCIgeTE9IjE4IiB4Mj0iMjEiIHkyPSIxOCI+PC9saW5lPjxsaW5lIHgxPSIzIiB5MT0iNiIgeDI9IjMuMDEiIHkyPSI2Ij48L2xpbmU+PGxpbmUgeDE9IjMiIHkxPSIxMiIgeDI9IjMuMDEiIHkyPSIxMiI+PC9saW5lPjxsaW5lIHgxPSIzIiB5MT0iMTgiIHgyPSIzLjAxIiB5Mj0iMTgiPjwvbGluZT48L3N2Zz4=';
export const PURCHASE_COND_ICON =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9IndoaXRlIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI+PHBhdGggZD0ibTUgMTEgNC03Ij48L3BhdGg+PHBhdGggZD0ibTE5IDExLTQtNyI+PC9wYXRoPjxwYXRoIGQ9Ik0yIDExaDIwIj48L3BhdGggPjxwYXRoIGQ9Im0zLjUgMTEgMS42IDcuNGEyIDIgMCAwIDAgMiAxLjZoOS44YTIgMiAwIDAgMCAyLTEuNmwxLjctNy40Ij48L3BhdGggPjxwYXRoIGQ9Im05IDExIDEgOSI+PC9wYXRoPjxwYXRoIGQ9Im0xNSAxMS0xIDkiPjwvcGF0aD48L3N2Zz4=';
export const SELL_COND_ICON =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9IndoaXRlIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI+PHJlY3Qgd2lkdGg9IjIwIiBoZWlnaHQ9IjEyIiB4PSIyIiB5PSI2IiByeD0iMiI+PC9yZWN0PjxjaXJjbGUgY3g9IjEyIiBjeT0iMTIiIHI9IjIiPjwvY2lyY2xlPjxwYXRoIGQ9Ik02IDEyaC4wMU0xOCAxMmguMDEiPjwvcGF0aD48L3N2Zz4=';
export const RESTART_COND_ICON =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9IndoaXRlIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI+PHBhdGggZD0iTTQgMTVzMS0xIDQtMSA1IDIgOCAyIDQtMSA0LTFWM3MtMSAxLTQgMS01LTItOC0yLTQgMS00IDF6Ij48L3BhdGggPjxsaW5lIHgxPSI0IiB5MT0iMjIiIHgyPSI0IiB5Mj0iMTUiPjwvbGluZT48L3N2Zz4=';

function createXmlElement(Blockly: typeof BlocklyType, tag: string): Element {
  const xmlUtil = (Blockly as any)?.utils?.xml;
  if (xmlUtil && typeof xmlUtil.createElement === 'function') {
    return xmlUtil.createElement(tag);
  }
  const doc = document.implementation.createDocument(null, 'xml', null);
  return doc.createElement(tag);
}

const SYMBOL_OPTIONS: [string, string][] = [
  ['Volatility 10 (1s) Index', '1HZ10V'],
  ['Volatility 10 Index', 'R_10'],
  ['Volatility 15 (1s) Index', '1HZ15V'],
  ['Volatility 25 (1s) Index', '1HZ25V'],
  ['Volatility 25 Index', 'R_25'],
  ['Volatility 30 (1s) Index', '1HZ30V'],
  ['Volatility 50 (1s) Index', '1HZ50V'],
  ['Volatility 50 Index', 'R_50'],
  ['Volatility 75 (1s) Index', '1HZ75V'],
  ['Volatility 75 Index', 'R_75'],
  ['Volatility 90 (1s) Index', '1HZ90V'],
  ['Volatility 100 (1s) Index', '1HZ100V'],
  ['Volatility 100 Index', 'R_100'],
  ['Volatility 150 (1s) Index', '1HZ150V'],
  ['Volatility 200 (1s) Index', '1HZ200V'],
  ['Volatility 250 (1s) Index', '1HZ250V'],
  ['Volatility 300 (1s) Index', '1HZ300V'],
  ['Jump 10 Index', 'JD10'],
  ['Jump 25 Index', 'JD25'],
  ['Jump 50 Index', 'JD50'],
  ['Jump 75 Index', 'JD75'],
  ['Jump 100 Index', 'JD100'],
  ['Bull Market Index', 'RDBULL'],
  ['Bear Market Index', 'RDBEAR'],
];

const LEGACY_SYMBOL_OPTIONS: [string, string][] = [
  ...SYMBOL_OPTIONS,
  ['Boom 300 Index', 'BOOM300N'],
  ['Boom 500 Index', 'BOOM500'],
  ['Boom 600 Index', 'BOOM600'],
  ['Boom 900 Index', 'BOOM900'],
  ['Boom 1000 Index', 'BOOM1000'],
  ['Crash 300 Index', 'CRASH300N'],
  ['Crash 500 Index', 'CRASH500'],
  ['Crash 600 Index', 'CRASH600'],
  ['Crash 900 Index', 'CRASH900'],
  ['Crash 1000 Index', 'CRASH1000'],
  ['Jump 150 Index', 'JD150'],
  ['Jump 200 Index', 'JD200'],
];

export function createDerivDarkTheme(Blockly: typeof BlocklyType) {
  const existing = (Blockly as any).registry?.getObject?.(
    (Blockly as any).registry.Type.THEME,
    'zelos_renderer-theme'
  );
  if (existing) return existing;

  return (Blockly as any).Theme.defineTheme('zelos_renderer-theme', {
    base: (Blockly as any).Themes?.Classic,
    blockStyles: {
      trade_parameters: { colourPrimary: '#065f86' },
      purchase_conditions: { colourPrimary: '#065f86' },
      sell_conditions: { colourPrimary: '#065f86' },
      restart_trading: { colourPrimary: '#065f86' },
      analysis_blocks: { colourPrimary: '#9c27b0' },
      logic_blocks: { colourPrimary: '#334771' },
      math_blocks: { colourPrimary: '#334771' },
      text_blocks: { colourPrimary: '#334771' },
      list_blocks: { colourPrimary: '#334771' },
      variable_blocks: { colourPrimary: '#334771' },
      procedure_blocks: { colourPrimary: '#334771' },
    },
    categoryStyles: {},
    componentStyles: {
      workspaceBackgroundColour: '#0e0e0e',
      toolboxBackgroundColour: '#151717',
      toolboxTextColour: '#aaaaaa',
      flyoutBackgroundColour: '#151717',
      flyoutTextColour: '#aaaaaa',
      scrollbarColour: '#2d2f2f',
      insertionMarkerColour: '#ffffff',
      insertionMarkerOpacity: 0.3,
      scrollbarOpacity: 0.4,
      cursorColour: '#ffffff',
      fieldBackgroundColour: '#ffffff',
      fieldTextColour: '#000000',
    },
  });
}

let zelosPatched = false;
export function applyZelosRoundedHexPatch(Blockly: typeof BlocklyType): void {
  if (zelosPatched) return;
  const zelos = (Blockly as any).zelos;
  if (!zelos?.ConstantProvider || !zelos?.Renderer) return;
  zelosPatched = true;

  class CustomConstantProvider extends zelos.ConstantProvider {
    constructor() {
      super();
    }
    init() {
      super.init();
    }
    makeHexagonal() {
      return this.makeRounded();
    }
  }
  zelos.Renderer.prototype.makeConstants_ = function () {
    return new CustomConstantProvider();
  };
}

export function registerDerivBlocks(
  Blockly: typeof BlocklyType,
  options?: {
    onMarketSync?: (symbol: string) => void;
  }
): void {
  const filterSymbols = (opts: [string, string][]) => opts;
  const FieldImage = (Blockly as any).FieldImage;
  const FieldNumber = (Blockly as any).FieldNumber;

  // --- Trade Definition Root & Legacy Blocks ---
  Blockly.Blocks['trade'] = {
    init: function () {
      this.appendDummyInput().appendField('Trade parameters (Legacy)');
      this.appendDummyInput()
        .appendField('Market:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Derived', 'synthetic_index'],
            ['Forex', 'forex'],
            ['Indices', 'indices'],
            ['Commodities', 'commodities'],
          ]),
          'MARKET_LIST'
        )
        .appendField('Submarket:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Continuous Indices', 'random_index'],
            ['Forex Basket', 'forex_basket'],
            ['Daily Reset Indices', 'daily_reset_indices'],
            ['Crash/Boom Indices', 'crash_boom_indices'],
            ['Commodities Basket', 'commodities_basket'],
            ['Jump Indices', 'jump_indices'],
            ['Range Break Indices', 'range_break_indices'],
            ['Step Indices', 'step_indices'],
          ]),
          'SUBMARKET_LIST'
        )
        .appendField('Symbol:')
        .appendField(new Blockly.FieldDropdown(() => filterSymbols(LEGACY_SYMBOL_OPTIONS)), 'SYMBOL_LIST');
      this.appendDummyInput()
        .appendField('Trade Type Category:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Up/Down', 'callput'],
            ['Higher/Lower', 'higherlower'],
            ['Touch/No Touch', 'touchnotouch'],
            ['In/Out', 'staysinout'],
            ['Asians', 'asian'],
            ['Digits', 'digits'],
            ['Reset Call/Reset Put', 'resetcallput'],
            ['High/Low Ticks', 'highlowticks'],
            ['Only Ups/Only Downs', 'onlyupsonlydowns'],
            ['Multipliers', 'multipliers'],
            ['Accumulators', 'accumulator'],
          ]),
          'TRADETYPECAT_LIST'
        )
        .appendField('Trade Type:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Rise/Fall', 'risefall'],
            ['Match/Diff', 'matchdiff'],
          ]),
          'TRADETYPE_LIST'
        );
      this.appendDummyInput()
        .appendField('Contract Type:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Both', 'both'],
            ['Rise', 'rise'],
            ['Fall', 'fall'],
          ]),
          'TYPE_LIST'
        )
        .appendField('Interval:')
        .appendField(
          new Blockly.FieldDropdown([
            ['1 minute', '60'],
            ['2 minutes', '120'],
            ['5 minutes', '300'],
          ]),
          'CANDLEINTERVAL_LIST'
        );
      this.appendDummyInput()
        .appendField('Restart on Buy/Sell:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Yes', 'TRUE'],
            ['No', 'FALSE'],
          ]),
          'TIME_MACHINE_ENABLED'
        )
        .appendField('Restart on error:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Yes', 'TRUE'],
            ['No', 'FALSE'],
          ]),
          'RESTARTONERROR'
        );
      this.appendStatementInput('INITIALIZATION').setCheck(null).appendField('Run once at start:');
      this.setStyle('trade_parameters');
    },
  };

  Blockly.Blocks['trade_definition'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(TRADE_PARAMS_ICON, 16, 16, '*'))
        .appendField('1. Trade parameters');
      this.appendStatementInput('SUBMARKET').setCheck(null);
      this.appendDummyInput().appendField('Run once at start:');
      this.appendStatementInput('INITIALIZATION').setCheck(null);
      this.appendDummyInput().appendField('Trade options:');
      this.appendStatementInput('TRADE_OPTIONS').setCheck(null);
      this.setColour('#065f86');
      this.setTooltip('Define your trade parameters here.');
    },
  };

  Blockly.Blocks['trade_definition_market'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Market:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Derived', 'synthetic_index'],
            ['Forex', 'forex'],
            ['Indices', 'indices'],
            ['Commodities', 'commodities'],
          ]),
          'MARKET_LIST'
        )
        .appendField('>')
        .appendField(
          new Blockly.FieldDropdown([
            ['Continuous Indices', 'random_index'],
            ['Forex Basket', 'forex_basket'],
            ['Daily Reset Indices', 'daily_reset_indices'],
            ['Crash/Boom Indices', 'crash_boom_indices'],
            ['Commodities Basket', 'commodities_basket'],
            ['Jump Indices', 'jump_indices'],
            ['Range Break Indices', 'range_break_indices'],
            ['Step Indices', 'step_indices'],
          ]),
          'SUBMARKET_LIST'
        )
        .appendField('>')
        .appendField(new Blockly.FieldDropdown(() => filterSymbols(SYMBOL_OPTIONS)), 'SYMBOL_LIST');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
    onchange: function (event: any) {
      if (
        !this.workspace ||
        (event.type !== Blockly.Events.BLOCK_CHANGE && event.type !== Blockly.Events.FINISHED_LOADING)
      ) {
        return;
      }
      if (event.type === Blockly.Events.BLOCK_CHANGE && event.blockId !== this.id) return;
      const symbol = this.getFieldValue('SYMBOL_LIST');
      if (symbol) {
        try {
          localStorage.setItem('analysis_symbol', symbol);
        } catch {
          // ignore
        }
        botEngine.getBotInterface().switchMarket(symbol);
        options?.onMarketSync?.(symbol);
      }
    },
  };

  Blockly.Blocks['trade_definition_tradetype'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Trade Type:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Up/Down', 'callput'],
            ['Higher/Lower', 'higherlower'],
            ['Touch/No Touch', 'touchnotouch'],
            ['In/Out', 'staysinout'],
            ['Asians', 'asian'],
            ['Digits', 'digits'],
            ['Reset Call/Reset Put', 'resetcallput'],
            ['High/Low Ticks', 'highlowticks'],
            ['Only Ups/Only Downs', 'runhighlow'],
            ['Multipliers', 'multipliers'],
            ['Accumulators', 'accumulator'],
          ]),
          'TRADETYPECAT_LIST'
        )
        .appendField('>')
        .appendField(
          new Blockly.FieldDropdown(function () {
            const block = (this as any).getSourceBlock ? (this as any).getSourceBlock() : null;
            const cat = block ? block.getFieldValue('TRADETYPECAT_LIST') : 'callput';
            if (cat === 'callput') {
              return [
                ['Rise/Fall', 'callput'],
                ['Higher/Lower', 'higherlower'],
              ];
            }
            if (cat === 'higherlower') {
              return [['Higher/Lower', 'higherlower']];
            }
            if (cat === 'digits') {
              return [
                ['Matches/Differs', 'matchdiff'],
                ['Over/Under', 'overunder'],
                ['Even/Odd', 'evenodd'],
                ['Rise/Fall', 'callput'],
              ];
            }
            if (cat === 'runhighlow') {
              return [['Only Ups/Only Downs', 'runhighlow']];
            }
            if (cat === 'accumulator') {
              return [['Accumulator', 'accumulator']];
            }
            if (cat === 'multipliers') {
              return [['Multipliers', 'multiplier']];
            }
            return [
              ['Rise/Fall', 'callput'],
              ['Higher/Lower', 'higherlower'],
              ['Matches/Differs', 'matchdiff'],
              ['Over/Under', 'overunder'],
              ['Even/Odd', 'evenodd'],
              ['Only Ups/Only Downs', 'runhighlow'],
              ['Buy', 'buy'],
            ];
          }),
          'TRADETYPE_LIST'
        );
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
    onchange: function () {
      if (!this.workspace || this.workspace.isDragging()) return;
      const cat = this.getFieldValue('TRADETYPECAT_LIST');
      const type = this.getFieldValue('TRADETYPE_LIST');
      if (cat === 'higherlower' && type !== 'higherlower') {
        this.setFieldValue('higherlower', 'TRADETYPE_LIST');
      }
      const allBlocks = this.workspace.getAllBlocks(false);
      const contractBlock = allBlocks.find((b: any) => b.type === 'trade_definition_contracttype');
      if (contractBlock) {
        const cVal = contractBlock.getFieldValue('TYPE_LIST');
        if (
          (type === 'higherlower' || cat === 'higherlower') &&
          cVal !== 'HIGHER' &&
          cVal !== 'LOWER' &&
          cVal !== 'both'
        ) {
          contractBlock.setFieldValue('HIGHER', 'TYPE_LIST');
        }
      }
      const optionsBlock = allBlocks.find((b: any) => b.type === 'trade_definition_tradeoptions');
      if (optionsBlock && optionsBlock.onchange) {
        optionsBlock.onchange({ type: Blockly.Events.BLOCK_CHANGE });
      }
    },
  };

  Blockly.Blocks['trade_definition_contracttype'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Contract Type:')
        .appendField(
          new Blockly.FieldDropdown(function () {
            const block = (this as any).getSourceBlock ? (this as any).getSourceBlock() : null;
            const ws = block?.workspace;
            let tradeType = '';
            let tradeCat = '';
            if (ws) {
              const ttBlock = ws.getAllBlocks(false).find((b: any) => b.type === 'trade_definition_tradetype');
              if (ttBlock) {
                tradeType = ttBlock.getFieldValue('TRADETYPE_LIST') || '';
                tradeCat = ttBlock.getFieldValue('TRADETYPECAT_LIST') || '';
              }
            }
            if (tradeType === 'higherlower' || tradeCat === 'higherlower') {
              return [
                ['Higher', 'HIGHER'],
                ['Lower', 'LOWER'],
                ['Both (Higher & Lower)', 'both'],
              ];
            }
            if (tradeType === 'callput' || tradeCat === 'callput') {
              return [
                ['Both', 'both'],
                ['Rise', 'rise'],
                ['Fall', 'fall'],
                ['Rise (Allow Equals)', 'RISE_E'],
                ['Fall (Allow Equals)', 'FALL_E'],
              ];
            }
            if (tradeType === 'matchdiff') {
              return [
                ['Differs', 'DIGITDIFF'],
                ['Matches', 'DIGITMATCH'],
                ['Both', 'both'],
              ];
            }
            if (tradeType === 'overunder') {
              return [
                ['Over', 'DIGITOVER'],
                ['Under', 'DIGITUNDER'],
                ['Both', 'both'],
              ];
            }
            if (tradeType === 'evenodd') {
              return [
                ['Even', 'DIGITEVEN'],
                ['Odd', 'DIGITODD'],
                ['Both', 'both'],
              ];
            }
            if (tradeType === 'runhighlow' || tradeCat === 'runhighlow') {
              return [
                ['Only Ups', 'RUNHIGH'],
                ['Only Downs', 'RUNLOW'],
                ['Both', 'both'],
              ];
            }
            if (tradeType === 'accumulator' || tradeCat === 'accumulator') {
              return [['Accumulator', 'ACCU']];
            }
            return [
              ['Both', 'both'],
              ['Higher', 'HIGHER'],
              ['Lower', 'LOWER'],
              ['Rise', 'rise'],
              ['Fall', 'fall'],
              ['Rise (Allow Equals)', 'RISE_E'],
              ['Fall (Allow Equals)', 'FALL_E'],
              ['Digit Under', 'DIGITUNDER'],
              ['Digit Over', 'DIGITOVER'],
              ['Digit Even', 'DIGITEVEN'],
              ['Digit Odd', 'DIGITODD'],
              ['Digit Match', 'DIGITMATCH'],
              ['Digit Differ', 'DIGITDIFF'],
              ['Only Ups', 'RUNHIGH'],
              ['Only Downs', 'RUNLOW'],
              ['Accumulator', 'ACCU'],
              ['Buy', 'buy'],
            ];
          }),
          'TYPE_LIST'
        );
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['trade_definition_candleinterval'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Default Candle Interval:')
        .appendField(
          new Blockly.FieldDropdown([
            ['1 minute', '60'],
            ['2 minutes', '120'],
            ['3 minutes', '180'],
            ['5 minutes', '300'],
            ['10 minutes', '600'],
            ['15 minutes', '900'],
            ['30 minutes', '1800'],
            ['1 hour', '3600'],
          ]),
          'CANDLEINTERVAL_LIST'
        );
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['trade_definition_tradeoptions'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Duration:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Ticks', 't'],
            ['Seconds', 's'],
            ['Minutes', 'm'],
            ['Hours', 'h'],
            ['Days', 'd'],
          ]),
          'DURATIONTYPE_LIST'
        );
      this.appendValueInput('DURATION').setCheck('Number');
      this.appendDummyInput().appendField('Stake: USD');
      this.appendValueInput('AMOUNT').setCheck('Number');
      this.appendDummyInput('STAKE_INFO').appendField('(min: 0.35 - max: 50000)');
      this.appendDummyInput().appendField('Take Profit: USD');
      this.appendValueInput('TAKE_PROFIT').setCheck('Number');
      this.appendDummyInput().appendField('Stop Loss: USD');
      this.appendValueInput('STOP_LOSS').setCheck('Number');
      this.appendDummyInput('PREDICTION_LABEL').appendField('Prediction:');
      this.appendValueInput('PREDICTION').setCheck('Number');
      this.appendDummyInput('BARRIER_LABEL').appendField('Barrier Offset:');
      this.appendDummyInput('BARRIER_TYPE').appendField(
        new Blockly.FieldDropdown([
          ['Offset +', 'offset_plus'],
          ['Offset -', 'offset_minus'],
          ['Absolute', 'absolute'],
        ]),
        'BARRIER_TYPE'
      );
      this.appendValueInput('BARRIER').setCheck(['Number', 'String']);
      this.getInput('PREDICTION_LABEL')?.setVisible(false);
      this.getInput('PREDICTION')?.setVisible(false);
      this.getInput('BARRIER_LABEL')?.setVisible(false);
      this.getInput('BARRIER_TYPE')?.setVisible(false);
      this.getInput('BARRIER')?.setVisible(false);
      this.setInputsInline(true);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
    onchange: function (event: any) {
      if (
        !this.workspace ||
        this.workspace.isDragging() ||
        (event.type !== Blockly.Events.BLOCK_MOVE &&
          event.type !== Blockly.Events.BLOCK_CHANGE &&
          event.type !== Blockly.Events.FINISHED_LOADING)
      ) {
        return;
      }

      const allBlocks = this.workspace.getAllBlocks(false);
      const tradeTypeBlock = allBlocks.find((b: any) => b.type === 'trade_definition_tradetype');
      const contractTypeBlock = allBlocks.find((b: any) => b.type === 'trade_definition_contracttype');
      const purchaseBlocks = allBlocks.filter((b: any) => b.type === 'purchase');

      let showPrediction = false;
      let showBarrier = false;
      if (tradeTypeBlock) {
        const tradeType = tradeTypeBlock.getFieldValue('TRADETYPE_LIST');
        const tradeCat = tradeTypeBlock.getFieldValue('TRADETYPECAT_LIST');
        showPrediction =
          tradeType === 'matchdiff' ||
          tradeType === 'overunder' ||
          (tradeCat === 'digits' && tradeType !== 'callput' && tradeType !== 'evenodd');
        showBarrier = tradeType === 'higherlower' || tradeCat === 'higherlower';
      }
      if (contractTypeBlock) {
        const cType = contractTypeBlock.getFieldValue('TYPE_LIST');
        if (cType === 'HIGHER' || cType === 'LOWER' || (showBarrier && cType === 'both')) {
          showBarrier = true;
        }
        if (['DIGITMATCH', 'DIGITDIFF', 'DIGITOVER', 'DIGITUNDER'].includes(cType)) {
          showPrediction = true;
        }
      }
      if (
        !showBarrier &&
        purchaseBlocks.some((b: any) => {
          const p = b.getFieldValue('PURCHASE_LIST');
          return p === 'HIGHER' || p === 'LOWER';
        })
      ) {
        showBarrier = true;
      }

      this.getInput('PREDICTION_LABEL')?.setVisible(showPrediction);
      this.getInput('PREDICTION')?.setVisible(showPrediction);
      this.getInput('BARRIER_LABEL')?.setVisible(showBarrier);
      this.getInput('BARRIER_TYPE')?.setVisible(showBarrier);
      this.getInput('BARRIER')?.setVisible(showBarrier);

      const durationType = this.getFieldValue('DURATIONTYPE_LIST');
      if (showBarrier && durationType === 't') {
        const durBlock = this.getInputTargetBlock('DURATION');
        if (durBlock && durBlock.type === 'math_number') {
          const currentDur = parseFloat(durBlock.getFieldValue('NUM'));
          if (!Number.isNaN(currentDur) && currentDur < 5) {
            durBlock.setFieldValue('5', 'NUM');
          }
        }
      }

      if (this.rendered) {
        this.render();
      }
    },
  };

  Blockly.Blocks['trade_definition_accumulator'] = {
    init: function () {
      this.appendDummyInput().appendField('Accumulator parameters:');
      this.appendDummyInput()
        .appendField('Growth Rate:')
        .appendField(
          new Blockly.FieldDropdown([
            ['1%', '0.01'],
            ['2%', '0.02'],
            ['3%', '0.03'],
            ['4%', '0.04'],
            ['5%', '0.05'],
          ]),
          'GROWTHRATE_LIST'
        );
      this.appendValueInput('AMOUNT').setCheck('Number').appendField('Stake: USD');
      this.appendValueInput('TAKE_PROFIT').setCheck('Number').appendField('Take Profit: USD');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['trade_definition_multiplier'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Multiplier:')
        .appendField(
          new Blockly.FieldDropdown([
            ['10', '10'],
            ['20', '20'],
            ['40', '40'],
            ['100', '100'],
            ['200', '200'],
            ['500', '500'],
            ['1000', '1000'],
          ]),
          'MULTIPLIERTYPE_LIST'
        );
      this.appendDummyInput()
        .appendField('Currency:')
        .appendField(new Blockly.FieldDropdown([['USD', 'USD']]), 'CURRENCY_LIST');
      this.appendValueInput('AMOUNT').setCheck('Number').appendField('Stake:');
      this.appendDummyInput().appendField('Limits:');
      this.setInputsInline(true);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['multiplier_take_profit'] = {
    init: function () {
      this.appendValueInput('AMOUNT').setCheck('Number').appendField('multiplier take profit');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['multiplier_stop_loss'] = {
    init: function () {
      this.appendValueInput('AMOUNT').setCheck('Number').appendField('multiplier stop loss');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['accu_tp_limit'] = {
    init: function () {
      this.appendValueInput('PERCENT').setCheck('Number').appendField('expected_ACC_profit with: % return');
      this.setOutput(true, 'Number');
      this.setColour('#ffc107');
      this.setTooltip('Returns the expected profit amount based on a percentage of the current stake.');
    },
  };

  Blockly.Blocks['no_of_runs'] = {
    init: function () {
      this.appendValueInput('NO_OF_RUNS').setCheck('Number').appendField('No of Runs:');
      this.setOutput(true, 'Number');
      this.setColour('#ffc107');
      this.setTooltip('Limits trading to a target number of runs before stopping.');
    },
  };

  Blockly.Blocks['trade_definition_restartbuysell'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Restart buy/sell on error (disable for better performance):')
        .appendField(new Blockly.FieldCheckbox('FALSE'), 'TIME_MACHINE_ENABLED');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['trade_definition_restartonerror'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Restart last trade on error (bot ignores the unsuccessful trade):')
        .appendField(new Blockly.FieldCheckbox('TRUE'), 'RESTARTONERROR');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['trade_definition_switch_market'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Switch Market to:')
        .appendField(new Blockly.FieldDropdown(() => filterSymbols(SYMBOL_OPTIONS)), 'SYMBOL_LIST');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
      this.setTooltip('Switches the trading market dynamically.');
    },
  };

  // --- Market Scanning & Digit Pattern Blocks ---
  Blockly.Blocks['scan_volatility_markets'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(TRADE_PARAMS_ICON, 16, 16, '*'))
        .appendField('Scan Volatility 10 (1s) to 100 Markets');
      this.appendDummyInput()
        .appendField('Select Best by:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Statistical Edge & Win Rate', 'statistical_edge'],
            ['Pattern Alignment (Differs / Over-Under)', 'pattern_alignment'],
            ['Coldest Digit (Highest Overdue Gap)', 'coldest_digit'],
            ['Dominant High-Frequency Digit', 'dominant_digit'],
          ]),
          'CRITERION'
        );
      this.appendDummyInput()
        .appendField('Auto-Switch to Best Market:')
        .appendField(
          new Blockly.FieldDropdown([
            ['TRUE (Trade on Best Market)', 'TRUE'],
            ['FALSE (Only Find)', 'FALSE'],
          ]),
          'AUTO_SWITCH'
        );
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#ff9800');
      this.setTooltip(
        'Scans Volatility 10 (1s) to 100 synthetic indices, finds the optimal market, and optionally switches active market.'
      );
    },
  };

  Blockly.Blocks['best_volatility_market'] = {
    init: function () {
      this.appendDummyInput().appendField('Best Volatility Market (Symbol)');
      this.setOutput(true, 'String');
      this.setColour('#ff9800');
      this.setTooltip('Returns the symbol of the highest-confidence Volatility market.');
    },
  };

  Blockly.Blocks['rotate_volatility_market'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(TRADE_PARAMS_ICON, 16, 16, '*'))
        .appendField('Rotate to Next Volatility Market');
      this.appendDummyInput()
        .appendField('Condition:')
        .appendField(
          new Blockly.FieldDropdown([
            ['On Win (Shift Focus Across Synthetic Indices)', 'on_win'],
            ['On Loss', 'on_loss'],
            ['Always (Every Run)', 'always'],
          ]),
          'CONDITION'
        );
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#ff9800');
      this.setTooltip('Rotates through Volatility markets upon win, loss, or every run.');
    },
  };

  Blockly.Blocks['check_digit_pattern_sequence'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Digit Sequence Pattern Match:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Differs 9 -> Under 9 -> Under 8', 'differs9_under9_under8'],
            ['Differs 0 -> Over 0 -> Over 1', 'differs0_over0_over1'],
            ['3 Consecutive Even Digits', 'even_even_even'],
            ['3 Consecutive Odd Digits', 'odd_odd_odd'],
            ['Repeating Consecutive Digits', 'repeat_digit'],
            ['Ascending Digits (D1 < D2 < D3)', 'ascending'],
            ['Descending Digits (D1 > D2 > D3)', 'descending'],
          ]),
          'PATTERN'
        );
      this.setOutput(true, 'Boolean');
      this.setColour('#9c27b0');
      this.setTooltip('Returns true when the last 3 ticks match the selected digit pattern.');
    },
  };

  Blockly.Blocks['set_entry_armed'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Set Entry Armed State to:')
        .appendField(
          new Blockly.FieldDropdown([
            ['TRUE (Armed to Purchase)', 'TRUE'],
            ['FALSE (Disarmed)', 'FALSE'],
          ]),
          'ARMED'
        );
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#4caf50');
    },
  };

  Blockly.Blocks['is_entry_armed'] = {
    init: function () {
      this.appendDummyInput().appendField('Is Entry Armed?');
      this.setOutput(true, 'Boolean');
      this.setColour('#4caf50');
    },
  };

  // --- Virtual Trade Manager & Auto Stake ---
  Blockly.Blocks['virtual_trade_manager'] = {
    init: function () {
      const makeTypeDropdown = (countFieldName: string) =>
        new Blockly.FieldDropdown(function (this: any) {
          const rawCount = this.sourceBlock_ ? Number(this.sourceBlock_.getFieldValue(countFieldName)) : 2;
          return rawCount === 1
            ? [
                ['Loss', 'loss'],
                ['Win', 'win'],
              ]
            : [
                ['Losses', 'loss'],
                ['Wins', 'win'],
              ];
        });

      const makeCountField = (defaultVal: number, typeFieldName: string) =>
        new FieldNumber(defaultVal, 0, 100, 1, function (this: any, newVal: number) {
          if (this.sourceBlock_) {
            setTimeout(() => {
              const typeField = this.sourceBlock_?.getField(typeFieldName);
              if (typeField) {
                const curVal = typeField.getValue();
                typeField.getOptions(false);
                typeField.setValue(curVal);
                if (typeof typeField.forceRerender === 'function') {
                  typeField.forceRerender();
                }
              }
              if (this.sourceBlock_?.rendered) {
                this.sourceBlock_.render();
              }
            }, 0);
          }
          return newVal;
        });

      this.appendDummyInput('HEADER')
        .appendField('Virtual Trade Manager')
        .appendField('Sequence Switch:')
        .appendField(
          new Blockly.FieldDropdown(
            [
              ['OFF', 'OFF'],
              ['ON', 'ON'],
            ],
            function (this: any, newVal: string) {
              if (this.sourceBlock_ && typeof this.sourceBlock_.updateShape_ === 'function') {
                const isCont = this.sourceBlock_.getFieldValue('CONTINUOUS_SWITCH') === 'ON';
                const isTickLoss = this.sourceBlock_.getFieldValue('TICK_LOSS_SWITCH') === 'ON';
                if (newVal === 'ON' && isTickLoss) {
                  this.sourceBlock_.setFieldValue('OFF', 'TICK_LOSS_SWITCH');
                }
                this.sourceBlock_.updateShape_(newVal === 'ON', isCont, newVal === 'ON' ? false : isTickLoss);
              }
              return newVal;
            }
          ),
          'SEQUENCE_SWITCH'
        );

      this.appendDummyInput('CONTINUOUS_ROW')
        .appendField('Trading continues until TP/SL after signal:')
        .appendField(
          new Blockly.FieldDropdown(
            [
              ['OFF', 'OFF'],
              ['ON', 'ON'],
            ],
            function (this: any, newVal: string) {
              if (this.sourceBlock_ && typeof this.sourceBlock_.updateShape_ === 'function') {
                const isSeq = this.sourceBlock_.getFieldValue('SEQUENCE_SWITCH') === 'ON';
                const isTickLoss = this.sourceBlock_.getFieldValue('TICK_LOSS_SWITCH') === 'ON';
                this.sourceBlock_.updateShape_(isSeq, newVal === 'ON', isTickLoss);
              }
              return newVal;
            }
          ),
          'CONTINUOUS_SWITCH'
        );

      this.appendDummyInput('TICK_LOSS_ROW')
        .appendField('Counted losses under ticks switch:')
        .appendField(
          new Blockly.FieldDropdown(
            [
              ['OFF', 'OFF'],
              ['ON', 'ON'],
            ],
            function (this: any, newVal: string) {
              if (this.sourceBlock_ && typeof this.sourceBlock_.updateShape_ === 'function') {
                const isSeq = this.sourceBlock_.getFieldValue('SEQUENCE_SWITCH') === 'ON';
                const isCont = this.sourceBlock_.getFieldValue('CONTINUOUS_SWITCH') === 'ON';
                if (newVal === 'ON' && isSeq) {
                  this.sourceBlock_.setFieldValue('OFF', 'SEQUENCE_SWITCH');
                }
                this.sourceBlock_.updateShape_(newVal === 'ON' ? false : isSeq, isCont, newVal === 'ON');
              }
              return newVal;
            }
          ),
          'TICK_LOSS_SWITCH'
        );

      this.appendValueInput('VIRTUAL_LOSSES').setCheck('Number').appendField('Virtual losses threshold:');
      this.appendValueInput('REAL_TRADES').setCheck('Number').appendField('Real trades count:');
      this.appendValueInput('LOSSES_AFTER_REAL_LOSS')
        .setCheck('Number')
        .appendField('Virtual losses after real loss:');

      this.appendDummyInput('SEQ_ROW_1')
        .appendField('1st:')
        .appendField(makeCountField(2, 'SEQ_1_TYPE'), 'SEQ_1_COUNT')
        .appendField(makeTypeDropdown('SEQ_1_COUNT'), 'SEQ_1_TYPE');
      this.appendDummyInput('SEQ_ROW_2')
        .appendField('2nd:')
        .appendField(makeCountField(1, 'SEQ_2_TYPE'), 'SEQ_2_COUNT')
        .appendField(makeTypeDropdown('SEQ_2_COUNT'), 'SEQ_2_TYPE');
      this.appendDummyInput('SEQ_ROW_3')
        .appendField('3rd:')
        .appendField(makeCountField(1, 'SEQ_3_TYPE'), 'SEQ_3_COUNT')
        .appendField(makeTypeDropdown('SEQ_3_COUNT'), 'SEQ_3_TYPE');

      this.appendDummyInput('TICK_LOSS_ROW_1')
        .appendField('Counted losses:')
        .appendField(new FieldNumber(3, 1, 1000, 1), 'TICK_LOSS_COUNT');
      this.appendDummyInput('TICK_LOSS_ROW_2')
        .appendField('Under how many ticks:')
        .appendField(new FieldNumber(10, 1, 10000, 1), 'TICK_LOSS_WINDOW');
      this.appendDummyInput('TICK_LOSS_ROW_3')
        .appendField('Then last virtual trade:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Loss', 'loss'],
            ['Win', 'win'],
          ]),
          'TICK_LAST_RESULT'
        );

      this.setFieldValue('loss', 'SEQ_1_TYPE');
      this.setFieldValue('win', 'SEQ_2_TYPE');
      this.setFieldValue('loss', 'SEQ_3_TYPE');
      this.setFieldValue('OFF', 'CONTINUOUS_SWITCH');
      this.setFieldValue('OFF', 'TICK_LOSS_SWITCH');
      this.setFieldValue('loss', 'TICK_LAST_RESULT');

      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(230);
      this.setTooltip(
        'Automatically switches between virtual simulation and real execution based on losses, sequences, or counted losses.'
      );
      this.updateShape_(false, false, false);
    },
    mutationToDom: function () {
      const container = createXmlElement(Blockly, 'mutation');
      container.setAttribute('sequence_mode', this.getFieldValue('SEQUENCE_SWITCH') === 'ON' ? 'true' : 'false');
      container.setAttribute('continuous_mode', this.getFieldValue('CONTINUOUS_SWITCH') === 'ON' ? 'true' : 'false');
      container.setAttribute('tick_loss_mode', this.getFieldValue('TICK_LOSS_SWITCH') === 'ON' ? 'true' : 'false');
      return container;
    },
    domToMutation: function (xmlElement: Element) {
      const isSequenceOn =
        xmlElement.getAttribute('sequence_mode') === 'true' || this.getFieldValue('SEQUENCE_SWITCH') === 'ON';
      const isContinuousOn =
        xmlElement.getAttribute('continuous_mode') === 'true' || this.getFieldValue('CONTINUOUS_SWITCH') === 'ON';
      const isTickLossOn =
        xmlElement.getAttribute('tick_loss_mode') === 'true' || this.getFieldValue('TICK_LOSS_SWITCH') === 'ON';
      this.updateShape_(isSequenceOn, isContinuousOn, isTickLossOn);
    },
    onchange: function (event: any) {
      if (!this.workspace || this.workspace.isDragging()) return;
      if (
        event.type === Blockly.Events.FINISHED_LOADING ||
        event.type === Blockly.Events.BLOCK_CREATE ||
        (event.type === Blockly.Events.BLOCK_CHANGE && event.blockId === this.id)
      ) {
        this.updateShape_(
          this.getFieldValue('SEQUENCE_SWITCH') === 'ON',
          this.getFieldValue('CONTINUOUS_SWITCH') === 'ON',
          this.getFieldValue('TICK_LOSS_SWITCH') === 'ON'
        );
      }
    },
    updateShape_: function (isSequenceOn?: boolean, isContinuousOn?: boolean, isTickLossOn?: boolean) {
      if (typeof isSequenceOn !== 'boolean') isSequenceOn = this.getFieldValue('SEQUENCE_SWITCH') === 'ON';
      if (typeof isContinuousOn !== 'boolean') isContinuousOn = this.getFieldValue('CONTINUOUS_SWITCH') === 'ON';
      if (typeof isTickLossOn !== 'boolean') isTickLossOn = this.getFieldValue('TICK_LOSS_SWITCH') === 'ON';

      const setInputVisibility = (inputName: string, visible: boolean) => {
        const input = this.getInput(inputName);
        if (!input) return;
        input.setVisible(visible);
        const targetBlock = input.connection?.targetBlock();
        if (targetBlock) {
          if (typeof targetBlock.setVisible === 'function') {
            targetBlock.setVisible(visible);
          }
          const svgRoot = typeof targetBlock.getSvgRoot === 'function' ? targetBlock.getSvgRoot() : null;
          if (svgRoot) {
            svgRoot.style.display = visible ? '' : 'none';
          }
        }
      };

      setInputVisibility('VIRTUAL_LOSSES', !isSequenceOn && !isTickLossOn);
      setInputVisibility('REAL_TRADES', !isContinuousOn);
      setInputVisibility('LOSSES_AFTER_REAL_LOSS', !isContinuousOn && !isSequenceOn && !isTickLossOn);

      ['SEQ_ROW_1', 'SEQ_ROW_2', 'SEQ_ROW_3'].forEach((n) => setInputVisibility(n, Boolean(isSequenceOn)));
      ['TICK_LOSS_ROW_1', 'TICK_LOSS_ROW_2', 'TICK_LOSS_ROW_3'].forEach((n) =>
        setInputVisibility(n, Boolean(isTickLossOn))
      );

      if (this.rendered) {
        this.render();
      }
    },
  };

  Blockly.Blocks['auto_stake'] = {
    init: function () {
      this.appendDummyInput().appendField('Auto Stake');
      this.appendValueInput('MARTINGALE').setCheck('Number').appendField('Martingale Factor:');
      this.appendValueInput('FALLBACK').setCheck('Number').appendField('Fallback / Min Stake:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(230);
      this.setTooltip('Resets stake after wins and multiplies by Martingale factor after losses.');
    },
  };

  // --- Lifecycle Root Blocks: Before Purchase, During Purchase, After Purchase ---
  Blockly.Blocks['before_purchase'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(PURCHASE_COND_ICON, 16, 16, '*'))
        .appendField('2. Purchase conditions');
      this.appendStatementInput('BEFOREPURCHASE_STACK').setCheck(null);
      this.setStyle('purchase_conditions');
    },
  };

  Blockly.Blocks['during_purchase'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(SELL_COND_ICON, 16, 16, '*'))
        .appendField('3. Sell conditions');
      this.appendStatementInput('DURING_PURCHASE_STACK').setCheck(null);
      this.setStyle('sell_conditions');
    },
  };

  Blockly.Blocks['after_purchase'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(RESTART_COND_ICON, 16, 16, '*'))
        .appendField('4. Restart trading conditions');
      this.appendStatementInput('AFTERPURCHASE_STACK').setCheck(null);
      this.setStyle('restart_trading');
    },
  };

  // --- Purchase & Prediction & Barrier Blocks ---
  Blockly.Blocks['purchase'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Purchase')
        .appendField(
          new Blockly.FieldDropdown(function () {
            const block = (this as any).getSourceBlock ? (this as any).getSourceBlock() : null;
            const ws = block?.workspace;
            let tradeType = '';
            let tradeCat = '';
            if (ws) {
              const ttBlock = ws.getAllBlocks(false).find((b: any) => b.type === 'trade_definition_tradetype');
              if (ttBlock) {
                tradeType = ttBlock.getFieldValue('TRADETYPE_LIST') || '';
                tradeCat = ttBlock.getFieldValue('TRADETYPECAT_LIST') || '';
              }
            }
            if (tradeType === 'higherlower' || tradeCat === 'higherlower') {
              return [
                ['Higher', 'HIGHER'],
                ['Lower', 'LOWER'],
              ];
            }
            return [
              ['Rise', 'RISE'],
              ['Fall', 'FALL'],
              ['Higher', 'HIGHER'],
              ['Lower', 'LOWER'],
              ['Differs', 'DIGITDIFF'],
              ['Matches', 'DIGITMATCH'],
              ['Over', 'DIGITOVER'],
              ['Under', 'DIGITUNDER'],
              ['Only Ups', 'RUNHIGH'],
              ['Only Downs', 'RUNLOW'],
              ['Buy', 'ACCU'],
              ['Even', 'DIGITEVEN'],
              ['Odd', 'DIGITODD'],
            ];
          }),
          'PURCHASE_LIST'
        );
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('purchase_conditions');
    },
  };

  Blockly.Blocks['purchase_dual'] = {
    init: function () {
      const types: [string, string][] = [
        ['Digit Over', 'DIGITOVER'],
        ['Digit Under', 'DIGITUNDER'],
        ['Rise', 'RISE'],
        ['Fall', 'FALL'],
        ['Higher', 'HIGHER'],
        ['Lower', 'LOWER'],
        ['Only Ups', 'RUNHIGH'],
        ['Only Downs', 'RUNLOW'],
        ['Digit Even', 'DIGITEVEN'],
        ['Digit Odd', 'DIGITODD'],
        ['Digit Match', 'DIGITMATCH'],
        ['Digit Differ', 'DIGITDIFF'],
        ['Touch', 'ONETOUCH'],
        ['No Touch', 'NOTOUCH'],
      ];
      this.appendDummyInput()
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Purchase Dual')
        .appendField(new Blockly.FieldDropdown(types), 'TYPE1')
        .appendField('and')
        .appendField(new Blockly.FieldDropdown([types[1], types[0], ...types.slice(2)]), 'TYPE2');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('purchase_conditions');
    },
  };

  Blockly.Blocks['purchase_over_under_dual'] = {
    init: function () {
      this.appendValueInput('OVER_BARRIER')
        .setCheck('Number')
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Purchase Dual: Digit Over (Barrier:');
      this.appendValueInput('UNDER_BARRIER').setCheck('Number').appendField(') and Digit Under (Barrier:');
      this.appendDummyInput().appendField(')');
      this.setInputsInline(true);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('purchase_conditions');
    },
  };

  Blockly.Blocks['purchase_dual_with_barriers'] = {
    init: function () {
      const types: [string, string][] = [
        ['Digit Over', 'DIGITOVER'],
        ['Digit Under', 'DIGITUNDER'],
        ['Rise', 'RISE'],
        ['Fall', 'FALL'],
        ['Digit Match', 'DIGITMATCH'],
        ['Digit Differ', 'DIGITDIFF'],
        ['Higher', 'HIGHER'],
        ['Lower', 'LOWER'],
        ['Digit Even', 'DIGITEVEN'],
        ['Digit Odd', 'DIGITODD'],
        ['Only Ups', 'RUNHIGH'],
        ['Only Downs', 'RUNLOW'],
      ];
      this.appendDummyInput()
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Purchase Dual')
        .appendField(new Blockly.FieldDropdown(types), 'TYPE1');
      this.appendValueInput('BARRIER1').setCheck('Number').appendField('Barrier 1:');
      this.appendDummyInput()
        .appendField('and')
        .appendField(new Blockly.FieldDropdown([types[1], types[0], ...types.slice(2)]), 'TYPE2');
      this.appendValueInput('BARRIER2').setCheck('Number').appendField('Barrier 2:');
      this.setInputsInline(true);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('purchase_conditions');
    },
  };

  Blockly.Blocks['set_prediction_single'] = {
    init: function () {
      this.appendValueInput('PREDICTION')
        .setCheck('Number')
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Set Prediction:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#3f51b5');
    },
  };

  Blockly.Blocks['set_prediction'] = {
    init: function () {
      this.appendValueInput('PREDICTION')
        .setCheck('Number')
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Set Prediction 1:');
      this.appendValueInput('PREDICTION2').setCheck('Number').appendField('Prediction 2 (Dual):');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#3f51b5');
    },
  };

  Blockly.Blocks['set_barrier_offset'] = {
    init: function () {
      this.appendValueInput('BARRIER')
        .setCheck(['Number', 'String'])
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Set Barrier Offset:');
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['Offset +', 'offset_plus'],
          ['Offset -', 'offset_minus'],
          ['Absolute', 'absolute'],
        ]),
        'BARRIER_TYPE'
      );
      this.setInputsInline(true);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#3f51b5');
    },
  };

  // --- Sell & Restart Control Blocks ---
  Blockly.Blocks['check_sell'] = {
    init: function () {
      this.appendDummyInput().appendField('Sell is available');
      this.setOutput(true, 'Boolean');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['sell_at_market'] = {
    init: function () {
      this.appendDummyInput().appendField('Sell at Market');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['sell_price'] = {
    init: function () {
      this.appendDummyInput().appendField('Sell Price');
      this.setOutput(true, 'Number');
      this.setColour(160);
    },
  };

  Blockly.Blocks['payout'] = {
    init: function () {
      this.appendDummyInput().appendField('Payout');
      this.setOutput(true, 'Number');
      this.setColour(160);
    },
  };

  Blockly.Blocks['ask_price'] = {
    init: function () {
      this.appendDummyInput().appendField('Ask Price');
      this.setOutput(true, 'Number');
      this.setColour(160);
    },
  };

  Blockly.Blocks['get_payout'] = {
    init: function () {
      this.appendDummyInput().appendField('Get Payout');
      this.setOutput(true, 'Number');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['trade_again'] = {
    init: function () {
      this.appendDummyInput().appendField('Trade again');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['stop_bot'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Stop bot');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('restart_trading');
    },
  };

  Blockly.Blocks['contract_check_result'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Check Contract Result')
        .appendField(
          new Blockly.FieldDropdown([
            ['Win', 'win'],
            ['Loss', 'loss'],
            ['Stalled', 'stalled'],
          ]),
          'CHECK_RESULT'
        );
      this.setOutput(true, 'Boolean');
      this.setColour(200);
    },
  };

  Blockly.Blocks['is_purchasing'] = {
    init: function () {
      this.appendDummyInput().appendField('Is Purchasing');
      this.setOutput(true, 'Boolean');
      this.setColour(200);
    },
  };

  Blockly.Blocks['is_closed'] = {
    init: function () {
      this.appendDummyInput().appendField('Is Closed (from broker)');
      this.setOutput(true, 'Boolean');
      this.setColour(200);
    },
  };

  Blockly.Blocks['consecutive_loss_count'] = {
    init: function () {
      this.appendDummyInput().appendField('Consecutive Loss Count');
      this.setOutput(true, 'Number');
      this.setColour(200);
    },
  };

  Blockly.Blocks['read_details'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Read Detail:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Purchase Price', 'purchase_price'],
            ['Payout', 'payout'],
            ['Profit', 'profit'],
            ['Contract Type', 'contract_type'],
            ['Entry Spot', 'entry_tick'],
            ['Exit Spot', 'exit_tick'],
            ['Barrier', 'barrier'],
            ['Result', 'result'],
          ]),
          'DETAIL_INDEX'
        );
      this.setOutput(true, null);
      this.setColour(160);
      this.setTooltip('Read specific details from the last settled contract');
    },
  };

  // --- Analysis & Signal Blocks ---
  Blockly.Blocks['tick_analysis'] = {
    init: function () {
      this.appendDummyInput().appendField('Tick Analysis');
      this.appendStatementInput('TICKANALYSIS_STACK').setCheck(null).appendField('Actions:');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['consecutive_digits'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Consecutive Digit (Count:')
        .appendField(new FieldNumber(3, 1, 10), 'COUNT')
        .appendField(')');
      this.setOutput(true, 'Number');
      this.setColour('#3f51b5');
    },
  };

  Blockly.Blocks['last_digit'] = {
    init: function () {
      this.appendDummyInput().appendField('Last Digit');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['lastDigitList'] = {
    init: function () {
      this.appendDummyInput().appendField('Last Digit List');
      this.setOutput(true, 'Array');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['last_digit_pattern'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Last 3 Digits Pattern');
      this.setOutput(true, 'String');
      this.setColour('#3f51b5');
    },
  };

  Blockly.Blocks['digit_signal_pattern'] = {
    init: function () {
      this.appendDummyInput()
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Digit Signal Pattern');
      this.setOutput(true, 'Number');
      this.setColour('#3f51b5');
    },
  };

  Blockly.Blocks['digit_pattern'] = {
    init: function () {
      this.appendValueInput('SIGNAL')
        .setCheck('Number')
        .appendField(new FieldImage(OTIVO_LOGO_WHITE, 16, 16, '*'))
        .appendField('Digit Pattern (Signal):');
      this.setOutput(true, 'Number');
      this.setColour('#3f51b5');
    },
  };

  Blockly.Blocks['least_digit'] = {
    init: function () {
      this.appendDummyInput().appendField('Least Digit');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['least_frequent_digit'] = {
    init: function () {
      this.appendDummyInput().appendField('Least Frequent Digit');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['most_frequent_digit'] = {
    init: function () {
      this.appendDummyInput().appendField('Most Frequent Digit');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['rise_fall_signal'] = {
    init: function () {
      this.appendDummyInput().appendField('Rise/Fall Signal');
      this.setOutput(true, 'String');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['even_odd_signal'] = {
    init: function () {
      this.appendDummyInput().appendField('Even/Odd Signal');
      this.setOutput(true, 'String');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['over_under_signal'] = {
    init: function () {
      this.appendDummyInput().appendField('Over/Under Signal (Direction Summary)');
      this.setOutput(true, 'String');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['differ_signal'] = {
    init: function () {
      this.appendDummyInput().appendField('Differ Signal (Missing & Overdue Gaps)');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['accumulator_signal'] = {
    init: function () {
      this.appendDummyInput().appendField('Accumulator Signal (50/50 % Neutral Trigger)');
      this.setOutput(true, 'String');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['accu_noise_calm_buy'] = {
    init: function () {
      this.appendDummyInput().appendField('ACCU NOISE — CALM BUY');
      this.setOutput(true, 'String');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['match_signal'] = {
    init: function () {
      this.appendDummyInput().appendField('Match Signal (Prediction)');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['last_tick'] = {
    init: function () {
      this.appendDummyInput().appendField('Last Tick');
      this.setOutput(true, 'Number');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['tick'] = {
    init: function () {
      this.appendDummyInput().appendField('Current Tick');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['ticks'] = {
    init: function () {
      this.appendDummyInput().appendField('Ticks List');
      this.setOutput(true, 'Array');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['ohlc'] = {
    init: function () {
      this.appendDummyInput().appendField('OHLC List');
      this.setOutput(true, 'Array');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['is_candle_black'] = {
    init: function () {
      this.appendDummyInput().appendField('Is Candle Black?');
      this.appendValueInput('OHLC').setCheck('Object').appendField('OHLC:');
      this.setOutput(true, 'Boolean');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['read_ohlc'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Read OHLC:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Open', 'open'],
            ['High', 'high'],
            ['Low', 'low'],
            ['Close', 'close'],
          ]),
          'OHLC_FIELD'
        );
      this.appendValueInput('OHLC').setCheck('Object').appendField('OHLC:');
      this.setOutput(true, 'Number');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['read_ohlc_obj'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Read OHLC Field:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Open', 'open'],
            ['High', 'high'],
            ['Low', 'low'],
            ['Close', 'close'],
            ['Epoch', 'epoch'],
          ]),
          'OHLCFIELD_LIST'
        );
      this.appendValueInput('OHLCOBJ').setCheck(null).appendField('from OHLC Object:');
      this.setInputsInline(true);
      this.setOutput(true, null);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['ohlc_values_in_list'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('OHLC Values List:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Open', 'open'],
            ['High', 'high'],
            ['Low', 'low'],
            ['Close', 'close'],
            ['Epoch', 'epoch'],
          ]),
          'OHLCFIELD_LIST'
        );
      this.appendValueInput('OHLCLIST').setCheck('Array').appendField('from OHLC List:');
      this.setInputsInline(true);
      this.setOutput(true, 'Array');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['get_ohlc'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Get OHLC from')
        .appendField(
          new Blockly.FieldDropdown([
            ['Ticks', 'ticks'],
            ['Candles', 'candles'],
          ]),
          'SOURCE'
        )
        .appendField('at index');
      this.appendValueInput('INDEX').setCheck('Number');
      this.setOutput(true, 'Object');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['check_direction'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Direction is')
        .appendField(
          new Blockly.FieldDropdown([
            ['Rise', 'rise'],
            ['Fall', 'fall'],
            ['No Change', 'flat'],
          ]),
          'DIRECTION'
        );
      this.setOutput(true, 'Boolean');
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['direction'] = {
    init: function () {
      this.appendDummyInput().appendField('Direction');
      this.setOutput(true, 'String');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['balance'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Balance:')
        .appendField(
          new Blockly.FieldDropdown([
            ['String', 'STR'],
            ['Number', 'NUM'],
          ]),
          'BALANCE_TYPE'
        );
      this.setOutput(true, null);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['total_profit'] = {
    init: function () {
      this.appendDummyInput().appendField('Total Profit/Loss');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['total_runs'] = {
    init: function () {
      this.appendDummyInput().appendField('Total Runs');
      this.setOutput(true, 'Number');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['total_win'] = {
    init: function () {
      this.appendDummyInput().appendField('Total Win');
      this.setOutput(true, 'Number');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['total_loss'] = {
    init: function () {
      this.appendDummyInput().appendField('Total Loss');
      this.setOutput(true, 'Number');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['main_account'] = {
    init: function () {
      this.appendDummyInput().appendField('Main Account');
      this.setOutput(true, 'String');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['stat'] = {
    init: function () {
      this.appendDummyInput().appendField('Stat');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['stat_list'] = {
    init: function () {
      this.appendDummyInput().appendField('Stat List');
      this.setOutput(true, 'Array');
      this.setStyle('analysis_blocks');
    },
  };

  // --- Technical Indicators & Statement Parameters ---
  Blockly.Blocks['sma'] = {
    init: function () {
      this.appendValueInput('INPUT').setCheck('Array').appendField('SMA Input:');
      this.appendValueInput('PERIOD').setCheck('Number').appendField('Period:');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['ema'] = {
    init: function () {
      this.appendValueInput('INPUT').setCheck('Array').appendField('EMA Input:');
      this.appendValueInput('PERIOD').setCheck('Number').appendField('Period:');
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['bb'] = {
    init: function () {
      this.appendValueInput('INPUT').setCheck('Array').appendField('Bollinger Bands Input:');
      this.appendValueInput('PERIOD').setCheck('Number').appendField('Period:');
      this.appendValueInput('UPPER').setCheck('Number').appendField('Std Dev:');
      this.appendDummyInput()
        .appendField('Field:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Upper', '0'],
            ['Middle', '1'],
            ['Lower', '2'],
          ]),
          'BB_FIELD'
        );
      this.setOutput(true, 'Number');
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['sma_statement'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('SMA Statement ->')
        .appendField(new Blockly.FieldVariable('sma'), 'VARIABLE');
      this.appendValueInput('INPUT').setCheck('Array').appendField('Input:');
      this.appendValueInput('PERIOD').setCheck('Number').appendField('Period:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['ema_statement'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('EMA Statement ->')
        .appendField(new Blockly.FieldVariable('ema'), 'VARIABLE');
      this.appendValueInput('INPUT').setCheck('Array').appendField('Input:');
      this.appendValueInput('PERIOD').setCheck('Number').appendField('Period:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['bb_statement'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('BB Statement ->')
        .appendField(new Blockly.FieldVariable('bb'), 'VARIABLE')
        .appendField(
          new Blockly.FieldDropdown([
            ['Upper', '0'],
            ['Middle', '1'],
            ['Lower', '2'],
          ]),
          'BB_FIELD'
        );
      this.appendValueInput('INPUT').setCheck('Array').appendField('Input:');
      this.appendValueInput('PERIOD').setCheck('Number').appendField('Period:');
      this.appendValueInput('UPPER').setCheck('Number').appendField('Std Dev:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['rsi_statement'] = {
    init: function () {
      this.appendDummyInput().appendField('RSI Indicator');
      this.appendDummyInput().appendField('Variable:').appendField(new Blockly.FieldVariable('rsi'), 'VARIABLE');
      this.appendStatementInput('STATEMENT').setCheck(null).appendField('Input:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['smaa_statement'] = {
    init: function () {
      this.appendDummyInput().appendField('SMA Array Indicator');
      this.appendDummyInput().appendField('Variable:').appendField(new Blockly.FieldVariable('smaa'), 'VARIABLE');
      this.appendStatementInput('STATEMENT').setCheck(null).appendField('Input:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['bba_statement'] = {
    init: function () {
      this.appendDummyInput().appendField('BB Array Indicator');
      this.appendDummyInput().appendField('Variable:').appendField(new Blockly.FieldVariable('bba'), 'VARIABLE');
      this.appendDummyInput()
        .appendField('Result:')
        .appendField(
          new Blockly.FieldDropdown([
            ['Upper', '0'],
            ['Middle', '1'],
            ['Lower', '2'],
          ]),
          'BBRESULT_LIST'
        );
      this.appendStatementInput('STATEMENT').setCheck(null).appendField('Input:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['emaa_statement'] = {
    init: function () {
      this.appendDummyInput().appendField('EMA Array Indicator');
      this.appendDummyInput().appendField('Variable:').appendField(new Blockly.FieldVariable('emaa'), 'VARIABLE');
      this.appendStatementInput('STATEMENT').setCheck(null).appendField('Input:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['rsia_statement'] = {
    init: function () {
      this.appendDummyInput().appendField('RSI Array Indicator');
      this.appendDummyInput().appendField('Variable:').appendField(new Blockly.FieldVariable('rsia'), 'VARIABLE');
      this.appendStatementInput('STATEMENT').setCheck(null).appendField('Input:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['macda_statement'] = {
    init: function () {
      this.appendDummyInput().appendField('MACD Array Indicator');
      this.appendDummyInput().appendField('Variable:').appendField(new Blockly.FieldVariable('macda'), 'VARIABLE');
      this.appendDummyInput()
        .appendField('Field:')
        .appendField(
          new Blockly.FieldDropdown([
            ['MACD', '0'],
            ['Signal', '1'],
            ['Histogram', '2'],
          ]),
          'MACDFIELDS_LIST'
        );
      this.appendStatementInput('STATEMENT').setCheck(null).appendField('Input:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('analysis_blocks');
    },
  };

  Blockly.Blocks['input_list'] = {
    init: function () {
      this.appendValueInput('INPUT_LIST').setCheck('Array').appendField('Input List:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  Blockly.Blocks['period'] = {
    init: function () {
      this.appendValueInput('PERIOD').setCheck('Number').appendField('Period:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  Blockly.Blocks['std_dev_multiplier_up'] = {
    init: function () {
      this.appendValueInput('UPMULTIPLIER').setCheck('Number').appendField('Std Dev Multiplier Up:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  Blockly.Blocks['std_dev_multiplier_down'] = {
    init: function () {
      this.appendValueInput('DOWNMULTIPLIER').setCheck('Number').appendField('Std Dev Multiplier Down:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  Blockly.Blocks['fast_ema_period'] = {
    init: function () {
      this.appendValueInput('FAST_EMA_PERIOD').setCheck('Number').appendField('Fast EMA Period:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  Blockly.Blocks['slow_ema_period'] = {
    init: function () {
      this.appendValueInput('SLOW_EMA_PERIOD').setCheck('Number').appendField('Slow EMA Period:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  Blockly.Blocks['signal_ema_period'] = {
    init: function () {
      this.appendValueInput('SIGNAL_EMA_PERIOD').setCheck('Number').appendField('Signal EMA Period:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  // --- Notifications, Timing & Utility Blocks ---
  Blockly.Blocks['notify'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Notify')
        .appendField(
          new Blockly.FieldDropdown([
            ['Success', 'success'],
            ['Warning', 'warn'],
            ['Info', 'info'],
            ['Error', 'error'],
          ]),
          'NOTIFICATION_TYPE'
        )
        .appendField('sound')
        .appendField(
          new Blockly.FieldDropdown([
            ['Silent', 'silent'],
            ['Announcement', 'announcement'],
            ['Win', 'win'],
            ['Loss', 'loss'],
            ['Earned', 'earned'],
          ]),
          'NOTIFICATION_SOUND'
        );
      this.appendValueInput('MESSAGE').setCheck(null).appendField('Message:');
      this.setInputsInline(true);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#4caf50');
    },
  };

  Blockly.Blocks['notify_telegram'] = {
    init: function () {
      this.appendDummyInput().appendField('Notify Telegram');
      this.appendValueInput('TELEGRAM_ACCESS_TOKEN').setCheck('String').appendField('Access Token:');
      this.appendValueInput('TELEGRAM_CHAT_ID').setCheck('String').appendField('Chat ID:');
      this.appendValueInput('TELEGRAM_MESSAGE').setCheck(null).appendField('Message:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#4caf50');
    },
  };

  Blockly.Blocks['epoch'] = {
    init: function () {
      this.appendDummyInput().appendField('Current Epoch');
      this.setOutput(true, 'Number');
      this.setColour(160);
    },
  };

  Blockly.Blocks['tick_delay'] = {
    init: function () {
      this.appendValueInput('DELAY').setCheck('Number').appendField('Tick Delay:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  Blockly.Blocks['totimestamp'] = {
    init: function () {
      this.appendValueInput('DATETIME').setCheck('String').appendField('To Timestamp:');
      this.setOutput(true, 'Number');
      this.setColour(160);
    },
  };

  Blockly.Blocks['todatetime'] = {
    init: function () {
      this.appendValueInput('TIMESTAMP').setCheck('Number').appendField('To Date/Time:');
      this.setOutput(true, 'String');
      this.setColour(160);
    },
  };

  Blockly.Blocks['timeout'] = {
    init: function () {
      this.appendValueInput('SECONDS').setCheck('Number').appendField('Run after');
      this.appendDummyInput().appendField('second(s)');
      this.appendStatementInput('STACK');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['loader'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Load Strategy from URL:')
        .appendField(new Blockly.FieldTextInput('https://...'), 'URL');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(290);
    },
  };

  Blockly.Blocks['totp_code'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('TOTP Code for Secret:')
        .appendField(new Blockly.FieldTextInput(''), 'SECRET');
      this.setOutput(true, 'String');
      this.setColour('#ffffff');
    },
  };

  Blockly.Blocks['block_holder'] = {
    init: function () {
      this.appendDummyInput().appendField('Block Holder');
      this.appendStatementInput('STACK').setCheck(null);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['console'] = {
    init: function () {
      this.appendValueInput('MESSAGE').setCheck(null).appendField('Log to Console:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour('#4caf50');
    },
  };

  // --- Logic Blocks (with Mutator & + / - UI on controls_if) ---
  Blockly.Blocks['controls_if_if'] = {
    init: function () {
      this.appendDummyInput().appendField('if');
      this.appendStatementInput('STACK');
      this.setColour(210);
      this.contextMenu = false;
    },
  };

  Blockly.Blocks['controls_if_elseif'] = {
    init: function () {
      this.appendDummyInput().appendField('else if');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.contextMenu = false;
    },
  };

  Blockly.Blocks['controls_if_else'] = {
    init: function () {
      this.appendDummyInput().appendField('else');
      this.setPreviousStatement(true);
      this.setColour(210);
      this.contextMenu = false;
    },
  };

  Blockly.Blocks['controls_if'] = {
    init: function () {
      this.setStyle('logic_blocks');
      this.elseifCount_ = 0;
      this.elseCount_ = 0;
      this.updateShape_();
      this.setNextStatement(true);
      this.setPreviousStatement(true);
    },
    mutationToDom: function () {
      if (!this.elseifCount_ && !this.elseCount_) return null;
      const container = createXmlElement(Blockly, 'mutation');
      if (this.elseifCount_) container.setAttribute('elseif', String(this.elseifCount_));
      if (this.elseCount_) container.setAttribute('else', '1');
      return container;
    },
    domToMutation: function (xmlElement: Element) {
      this.elseifCount_ = parseInt(xmlElement.getAttribute('elseif') || '0', 10);
      this.elseCount_ = parseInt(xmlElement.getAttribute('else') || '0', 10);
      this.updateShape_();
    },
    decompose: function (workspace: BlocklyType.Workspace) {
      const containerBlock = workspace.newBlock('controls_if_if') as any;
      if (containerBlock.initSvg) containerBlock.initSvg();
      let connection = containerBlock.getInput('STACK').connection;
      for (let i = 1; i <= this.elseifCount_; i++) {
        const elseifBlock = workspace.newBlock('controls_if_elseif') as any;
        if (elseifBlock.initSvg) elseifBlock.initSvg();
        connection.connect(elseifBlock.previousConnection);
        connection = elseifBlock.nextConnection;
      }
      if (this.elseCount_) {
        const elseBlock = workspace.newBlock('controls_if_else') as any;
        if (elseBlock.initSvg) elseBlock.initSvg();
        connection.connect(elseBlock.previousConnection);
      }
      return containerBlock;
    },
    compose: function (containerBlock: any) {
      let clauseBlock = containerBlock.getInputTargetBlock('STACK');
      this.elseifCount_ = 0;
      this.elseCount_ = 0;
      const valueConnections: any[] = [null];
      const statementConnections: any[] = [null];
      let elseStatementConnection: any = null;
      while (clauseBlock) {
        if (clauseBlock.type === 'controls_if_elseif') {
          this.elseifCount_++;
          valueConnections.push(clauseBlock.valueConnection_);
          statementConnections.push(clauseBlock.statementConnection_);
        } else if (clauseBlock.type === 'controls_if_else') {
          this.elseCount_++;
          elseStatementConnection = clauseBlock.statementConnection_;
        }
        clauseBlock = clauseBlock.nextConnection && clauseBlock.nextConnection.targetBlock();
      }
      this.updateShape_();
      const MutatorIcon = (Blockly as any).icons?.MutatorIcon;
      if (MutatorIcon && typeof MutatorIcon.reconnect === 'function') {
        for (let i = 1; i <= this.elseifCount_; i++) {
          MutatorIcon.reconnect(valueConnections[i], this, 'IF' + i);
          MutatorIcon.reconnect(statementConnections[i], this, 'DO' + i);
        }
        MutatorIcon.reconnect(elseStatementConnection, this, 'ELSE');
      }
    },
    saveConnections: function (containerBlock: any) {
      let clauseBlock = containerBlock.getInputTargetBlock('STACK');
      let i = 1;
      while (clauseBlock) {
        if (clauseBlock.type === 'controls_if_elseif') {
          const inputIf = this.getInput('IF' + i);
          const inputDo = this.getInput('DO' + i);
          clauseBlock.valueConnection_ = inputIf && inputIf.connection.targetConnection;
          clauseBlock.statementConnection_ = inputDo && inputDo.connection.targetConnection;
          i++;
        } else if (clauseBlock.type === 'controls_if_else') {
          const inputElse = this.getInput('ELSE');
          clauseBlock.statementConnection_ = inputElse && inputElse.connection.targetConnection;
        }
        clauseBlock = clauseBlock.nextConnection && clauseBlock.nextConnection.targetBlock();
      }
    },
    updateShape_: function () {
      const block = this;
      if (this.getInput('ELSE')) this.removeInput('ELSE');
      let i = 1;
      while (this.getInput('IF' + i)) {
        this.removeInput('IF' + i);
        this.removeInput('DO' + i);
        i++;
      }
      if (this.getInput('ADD')) this.removeInput('ADD');

      if (!this.getInput('IF0')) {
        this.appendValueInput('IF0').setCheck('Boolean').appendField('if');
        this.appendStatementInput('DO0').appendField('then');
      }

      for (let k = 1; k <= this.elseifCount_; k++) {
        const m = this.appendValueInput('IF' + k).setCheck('Boolean');
        const minus = new FieldImage(MINUS_ICON, 14, 14, '-', () => {
          block.elseifCount_--;
          block.updateShape_();
        });
        m.appendField(minus).appendField('else if');
        this.appendStatementInput('DO' + k).appendField('then');
      }

      if (this.elseCount_) {
        const m = this.appendStatementInput('ELSE');
        const minus = new FieldImage(MINUS_ICON, 14, 14, '-', () => {
          block.elseCount_ = 0;
          block.updateShape_();
        });
        m.appendField(minus).appendField('else');
      }

      const addInput = this.appendDummyInput('ADD');
      addInput.appendField(
        new FieldImage(PLUS_ICON, 14, 14, '+', () => {
          block.elseifCount_++;
          block.updateShape_();
        })
      );
      if (!this.elseCount_) {
        addInput.appendField(
          new FieldImage(PLUS_ICON, 14, 14, '+else', () => {
            block.elseCount_ = 1;
            block.updateShape_();
          })
        );
      }
    },
  };

  Blockly.Blocks['logic_compare'] = {
    init: function () {
      this.appendValueInput('A');
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['=', 'EQ'],
          ['\u2260', 'NEQ'],
          ['<', 'LT'],
          ['\u2264', 'LTE'],
          ['>', 'GT'],
          ['\u2265', 'GTE'],
        ]),
        'OP'
      );
      this.appendValueInput('B');
      this.setInputsInline(true);
      this.setOutput(true, 'Boolean');
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['logic_operation'] = {
    init: function () {
      this.appendValueInput('A').setCheck('Boolean');
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['and', 'AND'],
          ['or', 'OR'],
        ]),
        'OP'
      );
      this.appendValueInput('B').setCheck('Boolean');
      this.setInputsInline(true);
      this.setOutput(true, 'Boolean');
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['logic_negate'] = {
    init: function () {
      this.appendValueInput('BOOL').setCheck('Boolean').appendField('not');
      this.setOutput(true, 'Boolean');
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['logic_boolean'] = {
    init: function () {
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['true', 'TRUE'],
          ['false', 'FALSE'],
        ]),
        'BOOL'
      );
      this.setOutput(true, 'Boolean');
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['logic_null'] = {
    init: function () {
      this.appendDummyInput().appendField('null');
      this.setOutput(true, null);
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['logic_ternary'] = {
    init: function () {
      this.appendValueInput('IF').setCheck('Boolean').appendField('test');
      this.appendValueInput('THEN').setCheck(null).appendField('if true');
      this.appendValueInput('ELSE').setCheck(null).appendField('if false');
      this.setOutput(true, null);
      this.setColour('#eeeeee');
      this.setInputsInline(true);
    },
  };

  // --- Math Blocks ---
  Blockly.Blocks['math_number'] = {
    init: function () {
      this.appendDummyInput().appendField(new FieldNumber(0), 'NUM');
      this.setOutput(true, 'Number');
      this.setColour('#1a1a1a');
    },
  };

  Blockly.Blocks['math_number_positive'] = {
    init: function () {
      this.appendDummyInput().appendField(new FieldNumber(0, 0), 'NUM');
      this.setOutput(true, 'Number');
      this.setColour('#1a1a1a');
    },
  };

  Blockly.Blocks['math_arithmetic'] = {
    init: function () {
      this.appendValueInput('A').setCheck('Number');
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['+', 'ADD'],
          ['-', 'MINUS'],
          ['*', 'MULTIPLY'],
          ['/', 'DIVIDE'],
          ['^', 'POWER'],
        ]),
        'OP'
      );
      this.appendValueInput('B').setCheck('Number');
      this.setInputsInline(true);
      this.setOutput(true, 'Number');
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['math_single'] = {
    init: function () {
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['square root', 'ROOT'],
          ['absolute', 'ABS'],
          ['negate', 'NEG'],
          ['natural log', 'LN'],
          ['log 10', 'LOG10'],
          ['exp', 'EXP'],
          ['10^', 'POW10'],
        ]),
        'OP'
      );
      this.appendValueInput('NUM').setCheck(null);
      this.setOutput(true, ['Number', 'Boolean']);
      this.setColour('#eeeeee');
      this.setInputsInline(true);
    },
  };

  Blockly.Blocks['math_round'] = {
    init: function () {
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['round', 'ROUND'],
          ['round up', 'ROUNDUP'],
          ['round down', 'ROUNDDOWN'],
        ]),
        'OP'
      );
      this.appendValueInput('NUM').setCheck('Number');
      this.setOutput(true, 'Number');
      this.setColour('#eeeeee');
      this.setInputsInline(true);
    },
  };

  Blockly.Blocks['math_trig'] = {
    init: function () {
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['sin', 'SIN'],
          ['cos', 'COS'],
          ['tan', 'TAN'],
          ['asin', 'ASIN'],
          ['acos', 'ACOS'],
          ['atan', 'ATAN'],
        ]),
        'OP'
      );
      this.appendValueInput('NUM').setCheck('Number');
      this.setInputsInline(true);
      this.setOutput(true, 'Number');
      this.setColour(230);
    },
  };

  Blockly.Blocks['math_modulo'] = {
    init: function () {
      this.appendValueInput('DIVIDEND').setCheck('Number').appendField('remainder of');
      this.appendValueInput('DIVISOR').setCheck('Number').appendField('÷');
      this.setInputsInline(true);
      this.setOutput(true, 'Number');
      this.setColour(230);
    },
  };

  Blockly.Blocks['math_constrain'] = {
    init: function () {
      this.appendValueInput('VALUE').setCheck('Number').appendField('constrain');
      this.appendValueInput('LOW').setCheck('Number').appendField('low');
      this.appendValueInput('HIGH').setCheck('Number').appendField('high');
      this.setInputsInline(true);
      this.setOutput(true, 'Number');
      this.setColour(230);
    },
  };

  Blockly.Blocks['math_random_int'] = {
    init: function () {
      this.appendValueInput('FROM').setCheck('Number').appendField('random integer from');
      this.appendValueInput('TO').setCheck('Number').appendField('to');
      this.setInputsInline(true);
      this.setOutput(true, 'Number');
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['math_number_property'] = {
    init: function () {
      this.appendValueInput('NUMBER_TO_CHECK').setCheck('Number');
      this.appendDummyInput()
        .appendField('is')
        .appendField(
          new Blockly.FieldDropdown([
            ['Even', 'EVEN'],
            ['Odd', 'ODD'],
            ['Prime', 'PRIME'],
            ['Whole', 'WHOLE'],
            ['Positive', 'POSITIVE'],
            ['Negative', 'NEGATIVE'],
            ['Divisible By', 'DIVISIBLE_BY'],
          ]),
          'PROPERTY'
        );
      this.setOutput(true, 'Boolean');
      this.setColour(230);
    },
  };

  Blockly.Blocks['math_change'] = {
    init: function () {
      this.appendValueInput('DELTA')
        .setCheck('Number')
        .appendField('Change')
        .appendField(new Blockly.FieldVariable('item'), 'VAR')
        .appendField('by');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(230);
    },
  };

  Blockly.Blocks['math_constant'] = {
    init: function () {
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['\u03c0', 'PI'],
          ['e', 'E'],
          ['\u03c6', 'GOLDEN_RATIO'],
          ['sqrt(2)', 'SQRT2'],
          ['sqrt(\u00bd)', 'SQRT1_2'],
          ['\u221e', 'INFINITY'],
        ]),
        'CONSTANT'
      );
      this.setOutput(true, 'Number');
      this.setColour('#eeeeee');
    },
  };

  Blockly.Blocks['math_random_float'] = {
    init: function () {
      this.appendDummyInput().appendField('random fraction');
      this.setOutput(true, 'Number');
      this.setColour(230);
    },
  };

  Blockly.Blocks['math_on_list'] = {
    init: function () {
      this.appendValueInput('LIST')
        .setCheck('Array')
        .appendField(
          new Blockly.FieldDropdown([
            ['sum', 'SUM'],
            ['min', 'MIN'],
            ['max', 'MAX'],
            ['average', 'AVERAGE'],
            ['median', 'MEDIAN'],
            ['mode', 'MODE'],
            ['standard deviation', 'STD_DEV'],
            ['random item', 'RANDOM'],
          ]),
          'OP'
        )
        .appendField('of list');
      this.setOutput(true, 'Number');
      this.setColour('#eeeeee');
    },
  };

  // --- Text Blocks ---
  Blockly.Blocks['text'] = {
    init: function () {
      this.appendDummyInput().appendField(new Blockly.FieldTextInput(''), 'TEXT');
      this.setOutput(true, 'String');
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_join'] = {
    init: function () {
      const block = this;
      this.appendDummyInput()
        .appendField('create text with')
        .appendField(new Blockly.FieldVariable('text'), 'VARIABLE')
        .appendField(
          new FieldImage(PLUS_ICON, 16, 16, '+', () => {
            const newItem = block.workspace.newBlock('text_statement');
            if (newItem) {
              newItem.initSvg();
              newItem.render();
              const connection = block.getInput('STACK').connection;
              if (connection.targetConnection) {
                let lastBlock = connection.targetBlock();
                while (lastBlock.getNextBlock()) lastBlock = lastBlock.getNextBlock();
                lastBlock.nextConnection.connect(newItem.previousConnection);
              } else {
                connection.connect(newItem.previousConnection);
              }
            }
          })
        );
      this.appendStatementInput('STACK').setCheck('text_statement');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_statement'] = {
    init: function () {
      const block = this;
      this.appendValueInput('TEXT').setCheck(null).appendField('Text:');
      this.appendDummyInput().appendField(
        new FieldImage(MINUS_ICON, 16, 16, '-', () => {
          block.dispose(true);
        })
      );
      this.setInputsInline(true);
      this.setPreviousStatement(true, 'text_statement');
      this.setNextStatement(true, 'text_statement');
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_append'] = {
    init: function () {
      this.appendDummyInput().appendField('append to').appendField(new Blockly.FieldVariable('text'), 'VAR');
      this.appendValueInput('TEXT').setCheck('String').appendField('text');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_length'] = {
    init: function () {
      this.appendValueInput('VALUE').setCheck('String').appendField('length of');
      this.setOutput(true, 'Number');
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_isEmpty'] = {
    init: function () {
      this.appendValueInput('VALUE').setCheck('String').appendField('is empty');
      this.setOutput(true, 'Boolean');
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_indexOf'] = {
    init: function () {
      this.appendValueInput('VALUE').setCheck('String').appendField('in text');
      this.appendDummyInput()
        .appendField('find')
        .appendField(
          new Blockly.FieldDropdown([
            ['first', 'FIRST'],
            ['last', 'LAST'],
          ]),
          'END'
        )
        .appendField('occurrence of');
      this.appendValueInput('FIND').setCheck('String');
      this.setInputsInline(true);
      this.setOutput(true, 'Number');
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_charAt'] = {
    init: function () {
      this.appendValueInput('VALUE').setCheck('String').appendField('in text');
      this.appendDummyInput()
        .appendField('get letter #')
        .appendField(
          new Blockly.FieldDropdown([
            ['from start', 'FROM_START'],
            ['from end', 'FROM_END'],
            ['first', 'FIRST'],
            ['last', 'LAST'],
            ['random', 'RANDOM'],
          ]),
          'WHERE'
        );
      this.appendValueInput('AT').setCheck('Number');
      this.setInputsInline(true);
      this.setOutput(true, 'String');
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_getSubstring'] = {
    init: function () {
      this.appendValueInput('STRING').setCheck('String').appendField('in text');
      this.appendDummyInput()
        .appendField('get substring from')
        .appendField(
          new Blockly.FieldDropdown([
            ['letter #', 'FROM_START'],
            ['# from end', 'FROM_END'],
            ['first', 'FIRST'],
          ]),
          'WHERE1'
        );
      this.appendValueInput('AT1').setCheck('Number');
      this.appendDummyInput()
        .appendField('to')
        .appendField(
          new Blockly.FieldDropdown([
            ['letter #', 'FROM_START'],
            ['# from end', 'FROM_END'],
            ['last', 'LAST'],
          ]),
          'WHERE2'
        );
      this.appendValueInput('AT2').setCheck('Number');
      this.setInputsInline(true);
      this.setOutput(true, 'String');
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_changeCase'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('to')
        .appendField(
          new Blockly.FieldDropdown([
            ['UPPER CASE', 'UPPERCASE'],
            ['lower case', 'LOWERCASE'],
            ['Title Case', 'TITLECASE'],
          ]),
          'CASE'
        );
      this.appendValueInput('TEXT').setCheck('String');
      this.setInputsInline(true);
      this.setOutput(true, 'String');
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_trim'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('trim spaces from')
        .appendField(
          new Blockly.FieldDropdown([
            ['both sides', 'BOTH'],
            ['left side', 'LEFT'],
            ['right side', 'RIGHT'],
          ]),
          'MODE'
        );
      this.appendValueInput('TEXT').setCheck('String');
      this.setInputsInline(true);
      this.setOutput(true, 'String');
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_print'] = {
    init: function () {
      this.appendValueInput('TEXT').setCheck(null).appendField('Print:');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(160);
    },
  };

  Blockly.Blocks['text_prompt_ext'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Prompt for')
        .appendField(
          new Blockly.FieldDropdown([
            ['Text', 'TEXT'],
            ['Number', 'NUMBER'],
          ]),
          'TYPE'
        );
      this.appendValueInput('TEXT').setCheck('String').appendField('Message:');
      this.setOutput(true, null);
      this.setColour(160);
    },
  };

  // --- List Blocks ---
  Blockly.Blocks['lists_create_with'] = {
    init: function () {
      const block = this;
      this.appendDummyInput()
        .appendField('set')
        .appendField(new Blockly.FieldVariable('list'), 'VARIABLE')
        .appendField('to create list with')
        .appendField(
          new FieldImage(PLUS_ICON, 16, 16, '+', () => {
            const newItem = block.workspace.newBlock('lists_statement');
            if (newItem) {
              newItem.initSvg();
              newItem.render();
              const connection = block.getInput('STACK').connection;
              if (connection.targetConnection) {
                let lastBlock = connection.targetBlock();
                while (lastBlock.getNextBlock()) lastBlock = lastBlock.getNextBlock();
                lastBlock.nextConnection.connect(newItem.previousConnection);
              } else {
                connection.connect(newItem.previousConnection);
              }
            }
          })
        );
      this.appendStatementInput('STACK').setCheck('lists_statement');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(260);
    },
  };

  Blockly.Blocks['lists_statement'] = {
    init: function () {
      const block = this;
      this.appendValueInput('VALUE').setCheck(null).appendField('Item:');
      this.appendDummyInput().appendField(
        new FieldImage(MINUS_ICON, 16, 16, '-', () => {
          block.dispose(true);
        })
      );
      this.setInputsInline(true);
      this.setPreviousStatement(true, 'lists_statement');
      this.setNextStatement(true, 'lists_statement');
      this.setColour(260);
    },
  };

  Blockly.Blocks['lists_repeat'] = {
    init: function () {
      this.appendValueInput('ITEM').appendField('create list with item');
      this.appendValueInput('NUM').setCheck('Number').appendField('repeated');
      this.appendDummyInput().appendField('times');
      this.setInputsInline(true);
      this.setOutput(true, 'Array');
      this.setColour(260);
    },
  };

  Blockly.Blocks['lists_getIndex'] = {
    init: function () {
      this.appendValueInput('VALUE').setCheck('Array').appendField('in list');
      this.appendDummyInput()
        .appendField(
          new Blockly.FieldDropdown([
            ['get', 'GET'],
            ['get and remove', 'GET_REMOVE'],
            ['remove', 'REMOVE'],
          ]),
          'MODE'
        )
        .appendField(
          new Blockly.FieldDropdown([
            ['from start', 'FROM_START'],
            ['from end', 'FROM_END'],
            ['first', 'FIRST'],
            ['last', 'LAST'],
            ['random', 'RANDOM'],
          ]),
          'WHERE'
        );
      this.setOutput(true);
      this.setColour(260);
      this.setInputsInline(true);
      this.updateShape_(false, true);
    },
    onchange: function () {
      if (!this.workspace) return;
      const mode = this.getFieldValue('MODE');
      const where = this.getFieldValue('WHERE');
      this.updateShape_(mode === 'REMOVE', where === 'FROM_START' || where === 'FROM_END');
    },
    mutationToDom: function () {
      const container = createXmlElement(Blockly, 'mutation');
      container.setAttribute('statement', String(!this.outputConnection));
      container.setAttribute('at', String(!!this.getInput('AT')));
      return container;
    },
    domToMutation: function (xmlElement: Element) {
      this.updateShape_(
        xmlElement.getAttribute('statement') === 'true',
        xmlElement.getAttribute('at') !== 'false'
      );
    },
    updateShape_: function (isStatement: boolean, isAt: boolean) {
      if (isAt && !this.getInput('AT')) {
        this.appendValueInput('AT').setCheck('Number');
      } else if (!isAt && this.getInput('AT')) {
        this.removeInput('AT');
      }
      if (isStatement) {
        this.setOutput(false);
        this.setPreviousStatement(true);
        this.setNextStatement(true);
      } else {
        this.setOutput(true);
        this.setPreviousStatement(false);
        this.setNextStatement(false);
      }
    },
  };

  Blockly.Blocks['lists_setIndex'] = {
    init: function () {
      this.appendValueInput('LIST').setCheck('Array').appendField('in list');
      this.appendDummyInput()
        .appendField(
          new Blockly.FieldDropdown([
            ['set', 'SET'],
            ['insert at', 'INSERT'],
          ]),
          'MODE'
        )
        .appendField(
          new Blockly.FieldDropdown([
            ['from start', 'FROM_START'],
            ['from end', 'FROM_END'],
            ['first', 'FIRST'],
            ['last', 'LAST'],
            ['random', 'RANDOM'],
          ]),
          'WHERE'
        );
      this.appendValueInput('TO').appendField('as');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(260);
      this.setInputsInline(true);
      this.updateShape_(true);
    },
    onchange: function () {
      if (!this.workspace) return;
      const where = this.getFieldValue('WHERE');
      this.updateShape_(where === 'FROM_START' || where === 'FROM_END');
    },
    mutationToDom: function () {
      const container = createXmlElement(Blockly, 'mutation');
      container.setAttribute('at', String(!!this.getInput('AT')));
      return container;
    },
    domToMutation: function (xmlElement: Element) {
      this.updateShape_(xmlElement.getAttribute('at') !== 'false');
    },
    updateShape_: function (isAt: boolean) {
      if (isAt && !this.getInput('AT')) {
        this.appendValueInput('AT').setCheck('Number');
        this.moveInputBefore('AT', 'TO');
      } else if (!isAt && this.getInput('AT')) {
        this.removeInput('AT');
      }
    },
  };

  Blockly.Blocks['lists_indexOf'] = {
    init: function () {
      this.appendValueInput('VALUE').setCheck('Array').appendField('in list');
      this.appendDummyInput()
        .appendField('find')
        .appendField(
          new Blockly.FieldDropdown([
            ['first', 'FIRST'],
            ['last', 'LAST'],
          ]),
          'END'
        )
        .appendField('occurrence of');
      this.appendValueInput('FIND');
      this.setInputsInline(true);
      this.setOutput(true, 'Number');
      this.setColour(260);
    },
  };

  Blockly.Blocks['lists_getSublist'] = {
    init: function () {
      this.appendValueInput('LIST').setCheck('Array').appendField('in list');
      this.appendDummyInput()
        .appendField('get sub-list from')
        .appendField(
          new Blockly.FieldDropdown([
            ['#', 'FROM_START'],
            ['# from end', 'FROM_END'],
            ['first', 'FIRST'],
          ]),
          'WHERE1'
        );
      this.appendValueInput('AT1').setCheck('Number');
      this.appendDummyInput()
        .appendField('to')
        .appendField(
          new Blockly.FieldDropdown([
            ['#', 'FROM_START'],
            ['# from end', 'FROM_END'],
            ['last', 'LAST'],
          ]),
          'WHERE2'
        );
      this.appendValueInput('AT2').setCheck('Number');
      this.setInputsInline(true);
      this.setOutput(true, 'Array');
      this.setColour(260);
    },
  };

  Blockly.Blocks['lists_split'] = {
    init: function () {
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['make list from text', 'SPLIT'],
          ['make text from list', 'JOIN'],
        ]),
        'MODE'
      );
      this.appendValueInput('INPUT').setCheck(null);
      this.appendValueInput('DELIM').setCheck('String').appendField('with delimiter');
      this.setInputsInline(true);
      this.setOutput(true, null);
      this.setColour(260);
    },
  };

  Blockly.Blocks['lists_sort'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('sort')
        .appendField(
          new Blockly.FieldDropdown([
            ['numeric', 'NUMERIC'],
            ['alphabetic', 'ALPHABETIC'],
            ['alphabetic, ignore case', 'IGNORE_CASE'],
          ]),
          'TYPE'
        )
        .appendField(
          new Blockly.FieldDropdown([
            ['ascending', '1'],
            ['descending', '-1'],
          ]),
          'ORDER'
        );
      this.appendValueInput('LIST').setCheck('Array');
      this.setInputsInline(true);
      this.setOutput(true, 'Array');
      this.setColour(260);
    },
  };

  Blockly.Blocks['lists_length'] = {
    init: function () {
      this.appendValueInput('VALUE').setCheck('Array').appendField('length of');
      this.setOutput(true, 'Number');
      this.setColour(260);
    },
  };

  Blockly.Blocks['lists_isEmpty'] = {
    init: function () {
      this.appendValueInput('VALUE').setCheck('Array').appendField('is empty');
      this.setOutput(true, 'Boolean');
      this.setColour(260);
    },
  };

  Blockly.Blocks['lists_create_empty'] = {
    init: function () {
      this.appendDummyInput().appendField('create empty list');
      this.setOutput(true, 'Array');
      this.setColour(260);
    },
  };

  // --- Variable Blocks ---
  Blockly.Blocks['variables_set'] = {
    init: function () {
      this.appendValueInput('VALUE')
        .appendField('Set')
        .appendField(new Blockly.FieldVariable('item'), 'VAR')
        .appendField('to');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(330);
    },
  };

  Blockly.Blocks['variables_get'] = {
    init: function () {
      this.appendDummyInput().appendField(new Blockly.FieldVariable('item'), 'VAR');
      this.setOutput(true, null);
      this.setColour(330);
    },
  };

  Blockly.Blocks['is_replace_variable'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('Replace Variable')
        .appendField(new Blockly.FieldVariable('item'), 'VAR')
        .appendField('with')
        .appendField(new Blockly.FieldVariable('item2'), 'VAR2');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(330);
    },
  };

  // --- Loop Blocks ---
  Blockly.Blocks['controls_repeat'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('repeat')
        .appendField(
          new Blockly.FieldDropdown([
            ['10', '10'],
            ['20', '20'],
            ['50', '50'],
            ['100', '100'],
          ]),
          'TIMES'
        )
        .appendField('times');
      this.appendStatementInput('DO').setCheck(null).appendField('do');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(120);
    },
  };

  Blockly.Blocks['controls_repeat_ext'] = {
    init: function () {
      this.appendValueInput('TIMES').setCheck('Number').appendField('repeat');
      this.appendDummyInput().appendField('times');
      this.appendStatementInput('DO').setCheck(null).appendField('do');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(120);
    },
  };

  Blockly.Blocks['controls_whileUntil'] = {
    init: function () {
      this.appendValueInput('BOOL').setCheck('Boolean').appendField('repeat');
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['while', 'WHILE'],
          ['until', 'UNTIL'],
        ]),
        'MODE'
      );
      this.appendStatementInput('DO').appendField('do');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(120);
    },
  };

  Blockly.Blocks['controls_for'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('count with')
        .appendField(new Blockly.FieldVariable('i'), 'VAR')
        .appendField('from');
      this.appendValueInput('FROM').setCheck('Number');
      this.appendValueInput('TO').setCheck('Number').appendField('to');
      this.appendValueInput('BY').setCheck('Number').appendField('by');
      this.appendStatementInput('DO').appendField('do');
      this.setInputsInline(true);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(120);
    },
  };

  Blockly.Blocks['controls_forEach'] = {
    init: function () {
      this.appendDummyInput()
        .appendField('for each item')
        .appendField(new Blockly.FieldVariable('j'), 'VAR')
        .appendField('in list');
      this.appendValueInput('LIST').setCheck('Array');
      this.appendStatementInput('DO').appendField('do');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(120);
    },
  };

  Blockly.Blocks['controls_flow_statements'] = {
    init: function () {
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ['break out of loop', 'BREAK'],
          ['continue with next iteration', 'CONTINUE'],
        ]),
        'FLOW'
      );
      this.setPreviousStatement(true);
      this.setColour(120);
    },
  };

  // --- Procedure Blocks ---
  registerProcedureBlocks(Blockly);
}
