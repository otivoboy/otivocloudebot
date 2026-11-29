import type * as BlocklyType from 'blockly';
import { registerProcedureGenerators } from '../blocklyProcedures';

export function registerDerivGenerators(
  Blockly: typeof BlocklyType,
  javascriptGenerator: any,
  Order: any
): void {
  const ORDER_ATOMIC = Order?.ATOMIC ?? 0;
  const ORDER_NONE = Order?.NONE ?? 99;
  const ORDER_AWAIT = Order?.AWAIT ?? 4.8;
  const ORDER_LOGICAL_NOT = Order?.LOGICAL_NOT ?? 4.4;
  const ORDER_LOGICAL_AND = Order?.LOGICAL_AND ?? 13;
  const ORDER_LOGICAL_OR = Order?.LOGICAL_OR ?? 14;
  const ORDER_RELATIONAL = Order?.RELATIONAL ?? 9;
  const ORDER_EQUALITY = Order?.EQUALITY ?? 10;
  const ORDER_CONDITIONAL = Order?.CONDITIONAL ?? 15;
  const ORDER_UNARY_NEGATION = Order?.UNARY_NEGATION ?? 4.3;
  const ORDER_MULTIPLICATION = Order?.MULTIPLICATION ?? 5.1;
  const ORDER_DIVISION = Order?.DIVISION ?? 5.2;
  const ORDER_MODULUS = Order?.MODULUS ?? 5.3;
  const ORDER_ADDITION = Order?.ADDITION ?? 6.2;
  const ORDER_SUBTRACTION = Order?.SUBTRACTION ?? 6.1;
  const ORDER_EXPONENTIATION = Order?.EXPONENTIATION ?? 5.0;
  const ORDER_MEMBER = Order?.MEMBER ?? 1.2;
  const ORDER_FUNCTION_CALL = Order?.FUNCTION_CALL ?? 2;

  const getVarName = (block: any, fieldName: string): string => {
    const rawId = block.getFieldValue(fieldName);
    try {
      if (typeof javascriptGenerator.getVariableName === 'function') {
        return javascriptGenerator.getVariableName(rawId);
      }
      if (javascriptGenerator.nameDB_?.getName) {
        return javascriptGenerator.nameDB_.getName(
          rawId,
          (Blockly as any).Names?.NameType?.VARIABLE || 'VARIABLE'
        );
      }
    } catch {
      // fallback below
    }
    const clean = String(rawId || 'item').replace(/[^a-zA-Z0-9_]/g, '_');
    return /^[a-zA-Z_]/.test(clean) ? clean : `v_${clean}`;
  };

  // --- Root / Trade Parameter Blocks ---
  javascriptGenerator.forBlock['trade'] = function (block: any) {
    const market = block.getFieldValue('MARKET_LIST') || 'synthetic_index';
    const submarket = block.getFieldValue('SUBMARKET_LIST') || 'random_index';
    const symbol = block.getFieldValue('SYMBOL_LIST') || '1HZ10V';
    const tradeTypeCat = block.getFieldValue('TRADETYPECAT_LIST') || 'callput';
    const tradeType = block.getFieldValue('TRADETYPE_LIST') || 'risefall';
    const contractType = block.getFieldValue('TYPE_LIST') || 'both';
    const interval = Number(block.getFieldValue('CANDLEINTERVAL_LIST') || 60);
    const restartBuySell = block.getFieldValue('TIME_MACHINE_ENABLED') === 'TRUE';
    const restartOnError = block.getFieldValue('RESTARTONERROR') === 'TRUE';
    const initCode = javascriptGenerator.statementToCode(block, 'INITIALIZATION') || '';

    return (
      `INITIALIZATION = async function() {\n` +
      `  Bot.setMarket(${JSON.stringify(market)}, ${JSON.stringify(submarket)}, ${JSON.stringify(symbol)});\n` +
      `  Bot.setTradeType(${JSON.stringify(tradeTypeCat)}, ${JSON.stringify(tradeType)});\n` +
      `  Bot.setContractType(${JSON.stringify(contractType)});\n` +
      `  Bot.setCandleInterval(${interval});\n` +
      `  Bot.setRestartBuySell(${restartBuySell});\n` +
      `  Bot.setRestartOnError(${restartOnError});\n` +
      `${initCode}` +
      `};\n`
    );
  };

  javascriptGenerator.forBlock['trade_definition'] = function (block: any) {
    const submarket = javascriptGenerator.statementToCode(block, 'SUBMARKET') || '';
    const init = javascriptGenerator.statementToCode(block, 'INITIALIZATION') || '';
    const options = javascriptGenerator.statementToCode(block, 'TRADE_OPTIONS') || '';
    return (
      `INITIALIZATION = async function() {\n${submarket}${init}};\n` +
      `TRADE_OPTIONS = async function() {\n${options}};\n`
    );
  };

  javascriptGenerator.forBlock['trade_definition_market'] = function (block: any) {
    const market = block.getFieldValue('MARKET_LIST') || 'synthetic_index';
    const submarket = block.getFieldValue('SUBMARKET_LIST') || 'random_index';
    const symbol = block.getFieldValue('SYMBOL_LIST') || '1HZ10V';
    return `Bot.setMarket(${JSON.stringify(market)}, ${JSON.stringify(submarket)}, ${JSON.stringify(symbol)});\n`;
  };

  javascriptGenerator.forBlock['trade_definition_tradetype'] = function (block: any) {
    const cat = block.getFieldValue('TRADETYPECAT_LIST') || 'digits';
    const type = block.getFieldValue('TRADETYPE_LIST') || 'matchdiff';
    return `Bot.setTradeType(${JSON.stringify(cat)}, ${JSON.stringify(type)});\n`;
  };

  javascriptGenerator.forBlock['trade_definition_contracttype'] = function (block: any) {
    const type = block.getFieldValue('TYPE_LIST') || 'both';
    return `Bot.setContractType(${JSON.stringify(type)});\n`;
  };

  javascriptGenerator.forBlock['trade_definition_candleinterval'] = function (block: any) {
    const interval = Number(block.getFieldValue('CANDLEINTERVAL_LIST') || 60);
    return `Bot.setCandleInterval(${interval});\n`;
  };

  javascriptGenerator.forBlock['trade_definition_restartbuysell'] = function (block: any) {
    const enabled = block.getFieldValue('TIME_MACHINE_ENABLED') === 'TRUE';
    return `Bot.setRestartBuySell(${enabled});\n`;
  };

  javascriptGenerator.forBlock['trade_definition_restartonerror'] = function (block: any) {
    const enabled = block.getFieldValue('RESTARTONERROR') === 'TRUE';
    return `Bot.setRestartOnError(${enabled});\n`;
  };

  javascriptGenerator.forBlock['trade_definition_tradeoptions'] = function (block: any) {
    const durationType = block.getFieldValue('DURATIONTYPE_LIST') || 't';
    const duration = javascriptGenerator.valueToCode(block, 'DURATION', ORDER_NONE) || '1';
    const amount = javascriptGenerator.valueToCode(block, 'AMOUNT', ORDER_NONE) || '1';
    const takeProfit = javascriptGenerator.valueToCode(block, 'TAKE_PROFIT', ORDER_NONE) || '0';
    const stopLoss = javascriptGenerator.valueToCode(block, 'STOP_LOSS', ORDER_NONE) || '0';
    const prediction = javascriptGenerator.valueToCode(block, 'PREDICTION', ORDER_NONE);
    const barrierType = block.getFieldValue('BARRIER_TYPE') || 'offset_plus';
    const barrier = javascriptGenerator.valueToCode(block, 'BARRIER', ORDER_NONE);

    const optsParts = [
      `durationType: ${JSON.stringify(durationType)}`,
      `durationUnit: ${JSON.stringify(durationType)}`,
      `duration: (${duration})`,
      `amount: (${amount})`,
      `takeProfit: (${takeProfit})`,
      `stopLoss: (${stopLoss})`,
      `barrierType: ${JSON.stringify(barrierType)}`,
    ];
    if (prediction) optsParts.push(`prediction: (${prediction})`);
    if (barrier) optsParts.push(`barrier: (${barrier})`);
    return `Bot.setTradeOptions({ ${optsParts.join(', ')} });\n`;
  };

  javascriptGenerator.forBlock['trade_definition_accumulator'] = function (block: any) {
    const growthRate = Number(block.getFieldValue('GROWTHRATE_LIST') || 0.02);
    const amount = javascriptGenerator.valueToCode(block, 'AMOUNT', ORDER_NONE) || '1';
    const takeProfit = javascriptGenerator.valueToCode(block, 'TAKE_PROFIT', ORDER_NONE) || '0';
    return `Bot.setAccumulatorParams({ growthRate: ${growthRate}, amount: (${amount}), takeProfit: (${takeProfit}) });\n`;
  };

  javascriptGenerator.forBlock['trade_definition_multiplier'] = function (block: any) {
    const mult = Number(block.getFieldValue('MULTIPLIERTYPE_LIST') || 100);
    const currency = block.getFieldValue('CURRENCY_LIST') || 'USD';
    const amount = javascriptGenerator.valueToCode(block, 'AMOUNT', ORDER_NONE) || '10';
    return `Bot.setMultiplierParams({ multiplier: ${mult}, currency: ${JSON.stringify(currency)}, amount: (${amount}) });\n`;
  };

  javascriptGenerator.forBlock['multiplier_take_profit'] = function (block: any) {
    const amount = javascriptGenerator.valueToCode(block, 'AMOUNT', ORDER_NONE) || '0';
    return `Bot.setMultiplierTakeProfit(${amount});\n`;
  };

  javascriptGenerator.forBlock['multiplier_stop_loss'] = function (block: any) {
    const amount = javascriptGenerator.valueToCode(block, 'AMOUNT', ORDER_NONE) || '0';
    return `Bot.setMultiplierStopLoss(${amount});\n`;
  };

  javascriptGenerator.forBlock['accu_tp_limit'] = function (block: any) {
    const pct = javascriptGenerator.valueToCode(block, 'PERCENT', ORDER_NONE) || '50';
    return [`Number(((Bot.getAmount() * (${pct})) / 100).toFixed(2))`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['no_of_runs'] = function (block: any) {
    const runs = javascriptGenerator.valueToCode(block, 'NO_OF_RUNS', ORDER_NONE) || '10';
    return [`Bot.noOfRuns(${runs})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['trade_definition_switch_market'] = function (block: any) {
    const symbol = block.getFieldValue('SYMBOL_LIST') || '1HZ10V';
    return `Bot.switchMarket(${JSON.stringify(symbol)});\n`;
  };

  // --- Market Scanning, Patterns & Virtual Trade Manager ---
  javascriptGenerator.forBlock['scan_volatility_markets'] = function (block: any) {
    const criterion = block.getFieldValue('CRITERION') || 'statistical_edge';
    const autoSwitch = block.getFieldValue('AUTO_SWITCH') === 'TRUE';
    return `await Bot.scanAndSelectBestVolatilityMarket(${JSON.stringify(criterion)}, ${autoSwitch});\n`;
  };

  javascriptGenerator.forBlock['best_volatility_market'] = function () {
    return ['Bot.getBestVolatilityMarket()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['rotate_volatility_market'] = function (block: any) {
    const condition = block.getFieldValue('CONDITION') || 'on_win';
    return `Bot.rotateVolatilityMarket(${JSON.stringify(condition)});\n`;
  };

  javascriptGenerator.forBlock['check_digit_pattern_sequence'] = function (block: any) {
    const pattern = block.getFieldValue('PATTERN') || 'differs9_under9_under8';
    return [`Bot.checkDigitPatternSequence(${JSON.stringify(pattern)})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['set_entry_armed'] = function (block: any) {
    const armed = block.getFieldValue('ARMED') === 'TRUE';
    return `Bot.setEntryArmed(${armed});\n`;
  };

  javascriptGenerator.forBlock['is_entry_armed'] = function () {
    return ['Bot.isEntryArmed()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['virtual_trade_manager'] = function (block: any) {
    const isSeq = block.getFieldValue('SEQUENCE_SWITCH') === 'ON';
    const isCont = block.getFieldValue('CONTINUOUS_SWITCH') === 'ON';
    const isTickLoss = block.getFieldValue('TICK_LOSS_SWITCH') === 'ON';
    const vLosses = javascriptGenerator.valueToCode(block, 'VIRTUAL_LOSSES', ORDER_NONE) || '0';
    const realTrades = javascriptGenerator.valueToCode(block, 'REAL_TRADES', ORDER_NONE) || '1';
    const afterRealLoss = javascriptGenerator.valueToCode(block, 'LOSSES_AFTER_REAL_LOSS', ORDER_NONE) || '0';

    const s1Count = Number(block.getFieldValue('SEQ_1_COUNT') || 2);
    const s1Type = block.getFieldValue('SEQ_1_TYPE') || 'loss';
    const s2Count = Number(block.getFieldValue('SEQ_2_COUNT') || 1);
    const s2Type = block.getFieldValue('SEQ_2_TYPE') || 'win';
    const s3Count = Number(block.getFieldValue('SEQ_3_COUNT') || 1);
    const s3Type = block.getFieldValue('SEQ_3_TYPE') || 'loss';
    const seqSteps = JSON.stringify([
      { count: s1Count, type: s1Type },
      { count: s2Count, type: s2Type },
      { count: s3Count, type: s3Type },
    ]);

    const tickLossCount = Number(block.getFieldValue('TICK_LOSS_COUNT') || 3);
    const tickLossWindow = Number(block.getFieldValue('TICK_LOSS_WINDOW') || 10);
    const tickLastResult = block.getFieldValue('TICK_LAST_RESULT') || 'loss';
    const tickLossCfg = JSON.stringify({
      enabled: isTickLoss,
      countedLosses: tickLossCount,
      tickWindow: tickLossWindow,
      lastTradeResult: tickLastResult,
    });

    return `Bot.setVirtualTradeConfig((${vLosses}), (${realTrades}), (${afterRealLoss}), ${isSeq}, ${seqSteps}, ${isCont}, ${tickLossCfg});\n`;
  };

  javascriptGenerator.forBlock['auto_stake'] = function (block: any) {
    const martingale = javascriptGenerator.valueToCode(block, 'MARTINGALE', ORDER_NONE) || '2';
    const fallback = javascriptGenerator.valueToCode(block, 'FALLBACK', ORDER_NONE) || '1';
    return `Bot.setAutoStakeConfig((${martingale}), (${fallback}));\n`;
  };

  // --- Lifecycle Stages & Purchase Blocks ---
  javascriptGenerator.forBlock['before_purchase'] = function (block: any) {
    const stack = javascriptGenerator.statementToCode(block, 'BEFOREPURCHASE_STACK') || '';
    return `BEFORE_PURCHASE = async function() {\n${stack}};\n`;
  };

  javascriptGenerator.forBlock['during_purchase'] = function (block: any) {
    const stack = javascriptGenerator.statementToCode(block, 'DURING_PURCHASE_STACK') || '';
    return `DURING_PURCHASE = async function() {\n${stack}};\n`;
  };

  javascriptGenerator.forBlock['after_purchase'] = function (block: any) {
    const stack = javascriptGenerator.statementToCode(block, 'AFTERPURCHASE_STACK') || '';
    return `AFTER_PURCHASE = async function() {\n${stack}};\n`;
  };

  javascriptGenerator.forBlock['purchase'] = function (block: any) {
    const type = block.getFieldValue('PURCHASE_LIST') || 'RISE';
    return `await Bot.purchase(${JSON.stringify(type)});\n`;
  };

  javascriptGenerator.forBlock['purchase_dual'] = function (block: any) {
    const t1 = block.getFieldValue('TYPE1') || 'DIGITOVER';
    const t2 = block.getFieldValue('TYPE2') || 'DIGITUNDER';
    return `await Bot.purchaseDual(${JSON.stringify(t1)}, ${JSON.stringify(t2)});\n`;
  };

  javascriptGenerator.forBlock['purchase_over_under_dual'] = function (block: any) {
    const overB = javascriptGenerator.valueToCode(block, 'OVER_BARRIER', ORDER_NONE) || '1';
    const underB = javascriptGenerator.valueToCode(block, 'UNDER_BARRIER', ORDER_NONE) || '8';
    return `await Bot.purchaseDual('DIGITOVER', 'DIGITUNDER', (${overB}), (${underB}));\n`;
  };

  javascriptGenerator.forBlock['purchase_dual_with_barriers'] = function (block: any) {
    const t1 = block.getFieldValue('TYPE1') || 'DIGITOVER';
    const b1 = javascriptGenerator.valueToCode(block, 'BARRIER1', ORDER_NONE) || '1';
    const t2 = block.getFieldValue('TYPE2') || 'DIGITUNDER';
    const b2 = javascriptGenerator.valueToCode(block, 'BARRIER2', ORDER_NONE) || '8';
    return `await Bot.purchaseDualWithBarriers(${JSON.stringify(t1)}, (${b1}), ${JSON.stringify(t2)}, (${b2}));\n`;
  };

  javascriptGenerator.forBlock['set_prediction_single'] = function (block: any) {
    const p = javascriptGenerator.valueToCode(block, 'PREDICTION', ORDER_NONE) || '1';
    return `Bot.setPrediction(${p});\n`;
  };

  javascriptGenerator.forBlock['set_prediction'] = function (block: any) {
    const p1 = javascriptGenerator.valueToCode(block, 'PREDICTION', ORDER_NONE) || '1';
    const p2 = javascriptGenerator.valueToCode(block, 'PREDICTION2', ORDER_NONE) || '8';
    return `Bot.setPredictionDual((${p1}), (${p2}));\n`;
  };

  javascriptGenerator.forBlock['set_barrier_offset'] = function (block: any) {
    const barrier = javascriptGenerator.valueToCode(block, 'BARRIER', ORDER_NONE) || '0.5';
    const barrierType = block.getFieldValue('BARRIER_TYPE') || 'offset_plus';
    return `Bot.setBarrier((${barrier}), ${JSON.stringify(barrierType)});\n`;
  };

  // --- Sell & Restart Control Blocks ---
  javascriptGenerator.forBlock['check_sell'] = function () {
    return ['Bot.checkSell()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['sell_at_market'] = function () {
    return `await Bot.sellAtMarket();\n`;
  };

  javascriptGenerator.forBlock['sell_price'] = function () {
    return ['Bot.getSellPrice()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['payout'] = function () {
    return ['(await Bot.getPayout())', ORDER_AWAIT];
  };

  javascriptGenerator.forBlock['get_payout'] = function () {
    return ['(await Bot.getPayout())', ORDER_AWAIT];
  };

  javascriptGenerator.forBlock['ask_price'] = function () {
    return ['Bot.getAskPrice()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['trade_again'] = function () {
    return `Bot.tradeAgain(true);\n`;
  };

  javascriptGenerator.forBlock['stop_bot'] = function () {
    return `Bot.stop();\n`;
  };

  javascriptGenerator.forBlock['contract_check_result'] = function (block: any) {
    const res = block.getFieldValue('CHECK_RESULT') || 'win';
    return [`Bot.checkResult(${JSON.stringify(res)})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['is_purchasing'] = function () {
    return ['Bot.isPurchasing()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['is_closed'] = function () {
    return ['Bot.isClosed()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['consecutive_loss_count'] = function () {
    return ['Bot.getConsecutiveLosses()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['read_details'] = function (block: any) {
    const detail = block.getFieldValue('DETAIL_INDEX') || 'profit';
    return [`Bot.readDetail(${JSON.stringify(detail)})`, ORDER_FUNCTION_CALL];
  };

  // --- Analysis & Signal Blocks ---
  javascriptGenerator.forBlock['tick_analysis'] = function (block: any) {
    const stack = javascriptGenerator.statementToCode(block, 'TICKANALYSIS_STACK') || '';
    return `TICK_ANALYSIS = async function() {\n${stack}};\n`;
  };

  javascriptGenerator.forBlock['consecutive_digits'] = function (block: any) {
    const count = Number(block.getFieldValue('COUNT') || 3);
    return [`Bot.getConsecutiveDigit(${count})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['last_digit'] = function () {
    return ['Bot.getLastDigit()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['lastDigitList'] = function () {
    return ['Bot.getLastDigitList()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['last_digit_pattern'] = function () {
    return [`(Bot.getLastDigitList().slice(-3).join('-'))`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['digit_signal_pattern'] = function () {
    return [`Bot.getDigitSignalPattern('DIFFERS')`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['digit_pattern'] = function (block: any) {
    const sig = javascriptGenerator.valueToCode(block, 'SIGNAL', ORDER_NONE) || '0';
    return [`Number(${sig})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['least_digit'] = function () {
    return ['Bot.getLeastDigit()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['least_frequent_digit'] = function () {
    return ['Bot.getLeastFrequentDigit()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['most_frequent_digit'] = function () {
    return ['Bot.getMostFrequentDigit()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['rise_fall_signal'] = function () {
    return ['Bot.getRiseFallSignal()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['even_odd_signal'] = function () {
    return ['Bot.getEvenOddSignal()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['over_under_signal'] = function () {
    return ['Bot.getOverUnderSignal()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['differ_signal'] = function () {
    return ['Bot.getDifferSignal()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['accumulator_signal'] = function () {
    return ['Bot.getAccumulatorSignal()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['accu_noise_calm_buy'] = function () {
    return ['Bot.getAccuNoiseSignal()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['match_signal'] = function () {
    return ['Bot.getMatchSignal()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['last_tick'] = function () {
    return ['Bot.getLastTick()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['tick'] = function () {
    return ['Bot.getLastTick()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['ticks'] = function () {
    return ['Bot.getTicks()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['ohlc'] = function () {
    return ['Bot.getOHLC()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['is_candle_black'] = function (block: any) {
    const ohlc = javascriptGenerator.valueToCode(block, 'OHLC', ORDER_NONE) || 'null';
    return [`Bot.isCandleBlack(${ohlc})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['read_ohlc'] = function (block: any) {
    const field = block.getFieldValue('OHLC_FIELD') || 'close';
    const ohlc = javascriptGenerator.valueToCode(block, 'OHLC', ORDER_NONE) || 'null';
    return [`Bot.readOHLC(${ohlc}, ${JSON.stringify(field)})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['read_ohlc_obj'] = function (block: any) {
    const field = block.getFieldValue('OHLCFIELD_LIST') || 'close';
    const obj = javascriptGenerator.valueToCode(block, 'OHLCOBJ', ORDER_NONE) || 'null';
    return [`Bot.readOHLCObj(${obj}, ${JSON.stringify(field)})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['ohlc_values_in_list'] = function (block: any) {
    const field = block.getFieldValue('OHLCFIELD_LIST') || 'close';
    const list = javascriptGenerator.valueToCode(block, 'OHLCLIST', ORDER_NONE) || '[]';
    return [`Bot.getOHLCValuesInList(${list}, ${JSON.stringify(field)})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['get_ohlc'] = function (block: any) {
    const source = block.getFieldValue('SOURCE') || 'candles';
    const idx = javascriptGenerator.valueToCode(block, 'INDEX', ORDER_NONE) || '1';
    return [`Bot.getOHLCFromSource(${JSON.stringify(source)}, (${idx}))`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['check_direction'] = function (block: any) {
    const dir = block.getFieldValue('DIRECTION') || 'rise';
    return [`Bot.checkDirection(${JSON.stringify(dir)})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['direction'] = function () {
    return ['Bot.getDirection()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['balance'] = function (block: any) {
    const fmt = block.getFieldValue('BALANCE_TYPE') || 'NUM';
    return [`Bot.getBalance(${JSON.stringify(fmt)})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['total_profit'] = function () {
    return ['Bot.getTotalProfit()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['total_runs'] = function () {
    return ['Bot.getTotalRuns()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['total_win'] = function () {
    return ['Bot.getTotalWin()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['total_loss'] = function () {
    return ['Bot.getTotalLoss()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['main_account'] = function () {
    return ['Bot.getMainAccount()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['stat'] = function () {
    return ['Bot.getStat(4)', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['stat_list'] = function () {
    return ['Object.values(Bot.getStatList())', ORDER_FUNCTION_CALL];
  };

  // --- Technical Indicators & Statement Parameters ---
  javascriptGenerator.forBlock['sma'] = function (block: any) {
    const input = javascriptGenerator.valueToCode(block, 'INPUT', ORDER_NONE) || 'Bot.getTicks()';
    const period = javascriptGenerator.valueToCode(block, 'PERIOD', ORDER_NONE) || '14';
    return [`Bot.sma(${input}, (${period}))`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['ema'] = function (block: any) {
    const input = javascriptGenerator.valueToCode(block, 'INPUT', ORDER_NONE) || 'Bot.getTicks()';
    const period = javascriptGenerator.valueToCode(block, 'PERIOD', ORDER_NONE) || '14';
    return [`Bot.ema(${input}, (${period}))`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['bb'] = function (block: any) {
    const input = javascriptGenerator.valueToCode(block, 'INPUT', ORDER_NONE) || 'Bot.getTicks()';
    const period = javascriptGenerator.valueToCode(block, 'PERIOD', ORDER_NONE) || '20';
    const upper = javascriptGenerator.valueToCode(block, 'UPPER', ORDER_NONE) || '2';
    const field = block.getFieldValue('BB_FIELD') || '0';
    return [`Bot.bb(${input}, (${period}), (${upper}), ${JSON.stringify(field)})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['sma_statement'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const input = javascriptGenerator.valueToCode(block, 'INPUT', ORDER_NONE) || 'Bot.getTicks()';
    const period = javascriptGenerator.valueToCode(block, 'PERIOD', ORDER_NONE) || '14';
    return `${v} = Bot.sma(${input}, (${period}));\n`;
  };

  javascriptGenerator.forBlock['ema_statement'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const input = javascriptGenerator.valueToCode(block, 'INPUT', ORDER_NONE) || 'Bot.getTicks()';
    const period = javascriptGenerator.valueToCode(block, 'PERIOD', ORDER_NONE) || '14';
    return `${v} = Bot.ema(${input}, (${period}));\n`;
  };

  javascriptGenerator.forBlock['bb_statement'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const field = block.getFieldValue('BB_FIELD') || '0';
    const input = javascriptGenerator.valueToCode(block, 'INPUT', ORDER_NONE) || 'Bot.getTicks()';
    const period = javascriptGenerator.valueToCode(block, 'PERIOD', ORDER_NONE) || '20';
    const upper = javascriptGenerator.valueToCode(block, 'UPPER', ORDER_NONE) || '2';
    return `${v} = Bot.bb(${input}, (${period}), (${upper}), ${JSON.stringify(field)});\n`;
  };

  javascriptGenerator.forBlock['rsi_statement'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const stmt = javascriptGenerator.statementToCode(block, 'STATEMENT') || '';
    return `${v} = Bot.rsi({\n${stmt}});\n`;
  };

  javascriptGenerator.forBlock['smaa_statement'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const stmt = javascriptGenerator.statementToCode(block, 'STATEMENT') || '';
    return `${v} = Bot.smaArray({\n${stmt}});\n`;
  };

  javascriptGenerator.forBlock['bba_statement'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const result = block.getFieldValue('BBRESULT_LIST') || '0';
    const stmt = javascriptGenerator.statementToCode(block, 'STATEMENT') || '';
    return `${v} = Bot.bbArray({\n${stmt}}, ${JSON.stringify(result)});\n`;
  };

  javascriptGenerator.forBlock['emaa_statement'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const stmt = javascriptGenerator.statementToCode(block, 'STATEMENT') || '';
    return `${v} = Bot.emaArray({\n${stmt}});\n`;
  };

  javascriptGenerator.forBlock['rsia_statement'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const stmt = javascriptGenerator.statementToCode(block, 'STATEMENT') || '';
    return `${v} = Bot.rsiArray({\n${stmt}});\n`;
  };

  javascriptGenerator.forBlock['macda_statement'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const field = block.getFieldValue('MACDFIELDS_LIST') || '0';
    const stmt = javascriptGenerator.statementToCode(block, 'STATEMENT') || '';
    return `${v} = Bot.macdArray({\n${stmt}  field: ${JSON.stringify(field)},\n});\n`;
  };

  javascriptGenerator.forBlock['input_list'] = function (block: any) {
    const list = javascriptGenerator.valueToCode(block, 'INPUT_LIST', ORDER_NONE) || 'Bot.getTicks()';
    return `  inputList: (${list}),\n`;
  };

  javascriptGenerator.forBlock['period'] = function (block: any) {
    const period = javascriptGenerator.valueToCode(block, 'PERIOD', ORDER_NONE) || '14';
    return `  period: (${period}),\n`;
  };

  javascriptGenerator.forBlock['std_dev_multiplier_up'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'UPMULTIPLIER', ORDER_NONE) || '2';
    return `  stdDevUp: (${val}),\n`;
  };

  javascriptGenerator.forBlock['std_dev_multiplier_down'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'DOWNMULTIPLIER', ORDER_NONE) || '2';
    return `  stdDevDown: (${val}),\n`;
  };

  javascriptGenerator.forBlock['fast_ema_period'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'FAST_EMA_PERIOD', ORDER_NONE) || '12';
    return `  fastPeriod: (${val}),\n`;
  };

  javascriptGenerator.forBlock['slow_ema_period'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'SLOW_EMA_PERIOD', ORDER_NONE) || '26';
    return `  slowPeriod: (${val}),\n`;
  };

  javascriptGenerator.forBlock['signal_ema_period'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'SIGNAL_EMA_PERIOD', ORDER_NONE) || '9';
    return `  signalPeriod: (${val}),\n`;
  };

  // --- Notifications, Utilities & Timing ---
  javascriptGenerator.forBlock['notify'] = function (block: any) {
    const type = block.getFieldValue('NOTIFICATION_TYPE') || 'info';
    const sound = block.getFieldValue('NOTIFICATION_SOUND') || 'silent';
    const msg = javascriptGenerator.valueToCode(block, 'MESSAGE', ORDER_NONE) || "''";
    return `Bot.notify(${JSON.stringify(type)}, (${msg}), ${JSON.stringify(sound)});\n`;
  };

  javascriptGenerator.forBlock['notify_telegram'] = function (block: any) {
    const token = javascriptGenerator.valueToCode(block, 'TELEGRAM_ACCESS_TOKEN', ORDER_NONE) || "''";
    const chatId = javascriptGenerator.valueToCode(block, 'TELEGRAM_CHAT_ID', ORDER_NONE) || "''";
    const msg = javascriptGenerator.valueToCode(block, 'TELEGRAM_MESSAGE', ORDER_NONE) || "''";
    return `Bot.notifyTelegram((${token}), (${chatId}), (${msg}));\n`;
  };

  javascriptGenerator.forBlock['epoch'] = function () {
    return ['Bot.getEpoch()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['tick_delay'] = function (block: any) {
    const delay = javascriptGenerator.valueToCode(block, 'DELAY', ORDER_NONE) || '1';
    return `await Bot.tickDelay(${delay});\n`;
  };

  javascriptGenerator.forBlock['totimestamp'] = function (block: any) {
    const dt = javascriptGenerator.valueToCode(block, 'DATETIME', ORDER_NONE) || "''";
    return [`Bot.toTimestamp(${dt})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['todatetime'] = function (block: any) {
    const ts = javascriptGenerator.valueToCode(block, 'TIMESTAMP', ORDER_NONE) || 'Bot.getEpoch()';
    return [`Bot.toDateTime(${ts})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['timeout'] = function (block: any) {
    const secs = javascriptGenerator.valueToCode(block, 'SECONDS', ORDER_NONE) || '1';
    const stack = javascriptGenerator.statementToCode(block, 'STACK') || '';
    return `await Bot.sleep((${secs}) * 1000);\n${stack}`;
  };

  javascriptGenerator.forBlock['loader'] = function (block: any) {
    const url = block.getFieldValue('URL') || '';
    return `Bot.loadStrategy(${JSON.stringify(url)});\n`;
  };

  javascriptGenerator.forBlock['totp_code'] = function (block: any) {
    const secret = block.getFieldValue('SECRET') || '';
    return [`(await Bot.getTOTPCode(${JSON.stringify(secret)}))`, ORDER_AWAIT];
  };

  javascriptGenerator.forBlock['block_holder'] = function (block: any) {
    return javascriptGenerator.statementToCode(block, 'STACK') || '';
  };

  javascriptGenerator.forBlock['console'] = function (block: any) {
    const msg = javascriptGenerator.valueToCode(block, 'MESSAGE', ORDER_NONE) || "''";
    return `Bot.print(${msg});\n`;
  };

  // --- Logic Blocks ---
  javascriptGenerator.forBlock['controls_if'] = function (block: any) {
    let n = 0;
    let code = '';
    do {
      const condCode = javascriptGenerator.valueToCode(block, 'IF' + n, ORDER_NONE) || 'false';
      const branchCode = javascriptGenerator.statementToCode(block, 'DO' + n) || '';
      code += (n === 0 ? 'if' : ' else if') + ` (${condCode}) {\n${branchCode}}`;
      n++;
    } while (block.getInput('IF' + n));

    if (block.getInput('ELSE')) {
      const elseBranch = javascriptGenerator.statementToCode(block, 'ELSE') || '';
      code += ` else {\n${elseBranch}}`;
    }
    return code + '\n';
  };

  javascriptGenerator.forBlock['logic_compare'] = function (block: any) {
    const opMap: Record<string, string> = {
      EQ: '==',
      NEQ: '!=',
      LT: '<',
      LTE: '<=',
      GT: '>',
      GTE: '>=',
    };
    const op = opMap[block.getFieldValue('OP')] || '==';
    const order = op === '==' || op === '!=' ? ORDER_EQUALITY : ORDER_RELATIONAL;
    const arg0 = javascriptGenerator.valueToCode(block, 'A', order) || '0';
    const arg1 = javascriptGenerator.valueToCode(block, 'B', order) || '0';
    return [`${arg0} ${op} ${arg1}`, order];
  };

  javascriptGenerator.forBlock['logic_operation'] = function (block: any) {
    const isAnd = block.getFieldValue('OP') === 'AND';
    const op = isAnd ? '&&' : '||';
    const order = isAnd ? ORDER_LOGICAL_AND : ORDER_LOGICAL_OR;
    const arg0 = javascriptGenerator.valueToCode(block, 'A', order) || 'false';
    const arg1 = javascriptGenerator.valueToCode(block, 'B', order) || 'false';
    return [`${arg0} ${op} ${arg1}`, order];
  };

  javascriptGenerator.forBlock['logic_negate'] = function (block: any) {
    const arg0 = javascriptGenerator.valueToCode(block, 'BOOL', ORDER_LOGICAL_NOT) || 'true';
    return [`!${arg0}`, ORDER_LOGICAL_NOT];
  };

  javascriptGenerator.forBlock['logic_boolean'] = function (block: any) {
    return [block.getFieldValue('BOOL') === 'TRUE' ? 'true' : 'false', ORDER_ATOMIC];
  };

  javascriptGenerator.forBlock['logic_null'] = function () {
    return ['null', ORDER_ATOMIC];
  };

  javascriptGenerator.forBlock['logic_ternary'] = function (block: any) {
    const cond = javascriptGenerator.valueToCode(block, 'IF', ORDER_CONDITIONAL) || 'false';
    const thenVal = javascriptGenerator.valueToCode(block, 'THEN', ORDER_CONDITIONAL) || 'null';
    const elseVal = javascriptGenerator.valueToCode(block, 'ELSE', ORDER_CONDITIONAL) || 'null';
    return [`(${cond} ? ${thenVal} : ${elseVal})`, ORDER_CONDITIONAL];
  };

  // --- Math Blocks ---
  javascriptGenerator.forBlock['math_number'] = function (block: any) {
    const num = Number(block.getFieldValue('NUM') ?? 0);
    return [String(Number.isFinite(num) ? num : 0), num < 0 ? ORDER_UNARY_NEGATION : ORDER_ATOMIC];
  };

  javascriptGenerator.forBlock['math_number_positive'] = function (block: any) {
    const num = Math.max(0, Number(block.getFieldValue('NUM') ?? 0));
    return [String(Number.isFinite(num) ? num : 0), ORDER_ATOMIC];
  };

  javascriptGenerator.forBlock['math_arithmetic'] = function (block: any) {
    const op = block.getFieldValue('OP');
    if (op === 'POWER') {
      const a = javascriptGenerator.valueToCode(block, 'A', ORDER_NONE) || '0';
      const b = javascriptGenerator.valueToCode(block, 'B', ORDER_NONE) || '0';
      return [`Math.pow(${a}, ${b})`, ORDER_FUNCTION_CALL];
    }
    const opMap: Record<string, [string, number]> = {
      ADD: ['+', ORDER_ADDITION],
      MINUS: ['-', ORDER_SUBTRACTION],
      MULTIPLY: ['*', ORDER_MULTIPLICATION],
      DIVIDE: ['/', ORDER_DIVISION],
    };
    const [sym, order] = opMap[op] || ['+', ORDER_ADDITION];
    const a = javascriptGenerator.valueToCode(block, 'A', order) || '0';
    const b = javascriptGenerator.valueToCode(block, 'B', order) || '0';
    return [`${a} ${sym} ${b}`, order];
  };

  javascriptGenerator.forBlock['math_single'] = function (block: any) {
    const op = block.getFieldValue('OP');
    const num = javascriptGenerator.valueToCode(block, 'NUM', ORDER_NONE) || '0';
    switch (op) {
      case 'ROOT':
        return [`Math.sqrt(${num})`, ORDER_FUNCTION_CALL];
      case 'ABS':
        return [`Math.abs(${num})`, ORDER_FUNCTION_CALL];
      case 'NEG':
        return [`(-(${num}))`, ORDER_UNARY_NEGATION];
      case 'LN':
        return [`Math.log(${num})`, ORDER_FUNCTION_CALL];
      case 'LOG10':
        return [`Math.log10(${num})`, ORDER_FUNCTION_CALL];
      case 'EXP':
        return [`Math.exp(${num})`, ORDER_FUNCTION_CALL];
      case 'POW10':
        return [`Math.pow(10, ${num})`, ORDER_FUNCTION_CALL];
      default:
        return [`Number(${num})`, ORDER_FUNCTION_CALL];
    }
  };

  javascriptGenerator.forBlock['math_round'] = function (block: any) {
    const op = block.getFieldValue('OP');
    const num = javascriptGenerator.valueToCode(block, 'NUM', ORDER_NONE) || '0';
    if (op === 'ROUNDUP') return [`Math.ceil(${num})`, ORDER_FUNCTION_CALL];
    if (op === 'ROUNDDOWN') return [`Math.floor(${num})`, ORDER_FUNCTION_CALL];
    return [`Math.round(${num})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['math_trig'] = function (block: any) {
    const op = block.getFieldValue('OP');
    const num = javascriptGenerator.valueToCode(block, 'NUM', ORDER_NONE) || '0';
    switch (op) {
      case 'SIN':
        return [`Math.sin((${num}) * Math.PI / 180)`, ORDER_FUNCTION_CALL];
      case 'COS':
        return [`Math.cos((${num}) * Math.PI / 180)`, ORDER_FUNCTION_CALL];
      case 'TAN':
        return [`Math.tan((${num}) * Math.PI / 180)`, ORDER_FUNCTION_CALL];
      case 'ASIN':
        return [`(Math.asin(${num}) * 180 / Math.PI)`, ORDER_DIVISION];
      case 'ACOS':
        return [`(Math.acos(${num}) * 180 / Math.PI)`, ORDER_DIVISION];
      case 'ATAN':
        return [`(Math.atan(${num}) * 180 / Math.PI)`, ORDER_DIVISION];
      default:
        return [`Number(${num})`, ORDER_FUNCTION_CALL];
    }
  };

  javascriptGenerator.forBlock['math_modulo'] = function (block: any) {
    const a = javascriptGenerator.valueToCode(block, 'DIVIDEND', ORDER_MODULUS) || '0';
    const b = javascriptGenerator.valueToCode(block, 'DIVISOR', ORDER_MODULUS) || '1';
    return [`${a} % ${b}`, ORDER_MODULUS];
  };

  javascriptGenerator.forBlock['math_constrain'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || '0';
    const low = javascriptGenerator.valueToCode(block, 'LOW', ORDER_NONE) || '0';
    const high = javascriptGenerator.valueToCode(block, 'HIGH', ORDER_NONE) || '100';
    return [`Math.min(Math.max(${val}, ${low}), ${high})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['math_random_int'] = function (block: any) {
    const from = javascriptGenerator.valueToCode(block, 'FROM', ORDER_NONE) || '1';
    const to = javascriptGenerator.valueToCode(block, 'TO', ORDER_NONE) || '10';
    return [
      `((a, b) => Math.floor(Math.random() * (Math.max(a, b) - Math.min(a, b) + 1) + Math.min(a, b)))(Number(${from}), Number(${to}))`,
      ORDER_FUNCTION_CALL,
    ];
  };

  javascriptGenerator.forBlock['math_number_property'] = function (block: any) {
    const n = javascriptGenerator.valueToCode(block, 'NUMBER_TO_CHECK', ORDER_NONE) || '0';
    const prop = block.getFieldValue('PROPERTY') || 'EVEN';
    switch (prop) {
      case 'EVEN':
        return [`((${n}) % 2 === 0)`, ORDER_EQUALITY];
      case 'ODD':
        return [`(Math.abs(${n}) % 2 === 1)`, ORDER_EQUALITY];
      case 'WHOLE':
        return [`((${n}) % 1 === 0)`, ORDER_EQUALITY];
      case 'POSITIVE':
        return [`((${n}) > 0)`, ORDER_RELATIONAL];
      case 'NEGATIVE':
        return [`((${n}) < 0)`, ORDER_RELATIONAL];
      case 'PRIME':
        return [
          `((num) => { const x = Math.floor(Number(num)); if (x < 2) return false; for (let i = 2; i <= Math.sqrt(x); i++) if (x % i === 0) return false; return true; })(${n})`,
          ORDER_FUNCTION_CALL,
        ];
      case 'DIVISIBLE_BY': {
        const div = javascriptGenerator.valueToCode(block, 'DIVISOR', ORDER_MODULUS) || '1';
        return [`((${n}) % (${div}) === 0)`, ORDER_EQUALITY];
      }
      default:
        return [`Boolean(${n})`, ORDER_FUNCTION_CALL];
    }
  };

  javascriptGenerator.forBlock['math_change'] = function (block: any) {
    const varName = getVarName(block, 'VAR');
    const delta = javascriptGenerator.valueToCode(block, 'DELTA', ORDER_NONE) || '1';
    return `${varName} = (typeof ${varName} === 'number' ? ${varName} : 0) + (${delta});\n`;
  };

  javascriptGenerator.forBlock['math_constant'] = function (block: any) {
    const map: Record<string, string> = {
      PI: 'Math.PI',
      E: 'Math.E',
      GOLDEN_RATIO: '((1 + Math.sqrt(5)) / 2)',
      SQRT2: 'Math.SQRT2',
      SQRT1_2: 'Math.SQRT1_2',
      INFINITY: 'Infinity',
    };
    return [map[block.getFieldValue('CONSTANT')] || 'Math.PI', ORDER_MEMBER];
  };

  javascriptGenerator.forBlock['math_random_float'] = function () {
    return ['Math.random()', ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['math_on_list'] = function (block: any) {
    const op = block.getFieldValue('OP') || 'SUM';
    const list = javascriptGenerator.valueToCode(block, 'LIST', ORDER_NONE) || '[]';
    switch (op) {
      case 'SUM':
        return [`((${list}) || []).reduce((a, b) => a + Number(b || 0), 0)`, ORDER_FUNCTION_CALL];
      case 'MIN':
        return [`((l) => l.length ? Math.min(...l) : 0)(${list} || [])`, ORDER_FUNCTION_CALL];
      case 'MAX':
        return [`((l) => l.length ? Math.max(...l) : 0)(${list} || [])`, ORDER_FUNCTION_CALL];
      case 'AVERAGE':
        return [`((l) => l.length ? l.reduce((a, b) => a + Number(b || 0), 0) / l.length : 0)(${list} || [])`, ORDER_FUNCTION_CALL];
      case 'MEDIAN':
        return [
          `((l) => { if (!l.length) return 0; const s = [...l].map(Number).sort((a,b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m-1] + s[m]) / 2; })(${list} || [])`,
          ORDER_FUNCTION_CALL,
        ];
      case 'MODE':
        return [
          `((l) => { if (!l.length) return 0; const m = new Map(); l.forEach(x => m.set(x, (m.get(x) || 0) + 1)); return [...m.entries()].sort((a,b) => b[1] - a[1])[0][0]; })(${list} || [])`,
          ORDER_FUNCTION_CALL,
        ];
      case 'STD_DEV':
        return [
          `((l) => { if (!l.length) return 0; const nums = l.map(Number); const avg = nums.reduce((a,b)=>a+b,0)/nums.length; return Math.sqrt(nums.reduce((a,b)=>a+Math.pow(b-avg,2),0)/nums.length); })(${list} || [])`,
          ORDER_FUNCTION_CALL,
        ];
      case 'RANDOM':
        return [`((l) => l.length ? l[Math.floor(Math.random() * l.length)] : null)(${list} || [])`, ORDER_FUNCTION_CALL];
      default:
        return ['0', ORDER_ATOMIC];
    }
  };

  // --- Text Blocks ---
  javascriptGenerator.forBlock['text'] = function (block: any) {
    return [JSON.stringify(String(block.getFieldValue('TEXT') ?? '')), ORDER_ATOMIC];
  };

  javascriptGenerator.forBlock['text_statement'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'TEXT', ORDER_NONE) || "''";
    return `String(${val}),\n`;
  };

  javascriptGenerator.forBlock['text_join'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const stmt = javascriptGenerator.statementToCode(block, 'STACK') || '';
    return `${v} = [${stmt}].join('');\n`;
  };

  javascriptGenerator.forBlock['text_append'] = function (block: any) {
    const v = getVarName(block, 'VAR');
    const txt = javascriptGenerator.valueToCode(block, 'TEXT', ORDER_NONE) || "''";
    return `${v} = String(${v} ?? '') + String(${txt});\n`;
  };

  javascriptGenerator.forBlock['text_length'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || "''";
    return [`String(${val} ?? '').length`, ORDER_MEMBER];
  };

  javascriptGenerator.forBlock['text_isEmpty'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || "''";
    return [`(!String(${val} ?? '').length)`, ORDER_LOGICAL_NOT];
  };

  javascriptGenerator.forBlock['text_indexOf'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || "''";
    const find = javascriptGenerator.valueToCode(block, 'FIND', ORDER_NONE) || "''";
    const fn = block.getFieldValue('END') === 'LAST' ? 'lastIndexOf' : 'indexOf';
    return [`(String(${val}).${fn}(String(${find})) + 1)`, ORDER_ADDITION];
  };

  javascriptGenerator.forBlock['text_charAt'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || "''";
    const where = block.getFieldValue('WHERE') || 'FROM_START';
    const at = javascriptGenerator.valueToCode(block, 'AT', ORDER_NONE) || '1';
    if (where === 'FIRST') return [`String(${val}).charAt(0)`, ORDER_FUNCTION_CALL];
    if (where === 'LAST') return [`String(${val}).slice(-1)`, ORDER_FUNCTION_CALL];
    if (where === 'FROM_END') {
      return [`String(${val}).charAt(Math.max(0, String(${val}).length - Number(${at})))`, ORDER_FUNCTION_CALL];
    }
    if (where === 'RANDOM') {
      return [`((s) => s.charAt(Math.floor(Math.random() * s.length)))(String(${val}))`, ORDER_FUNCTION_CALL];
    }
    return [`String(${val}).charAt(Math.max(0, Number(${at}) - 1))`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['text_getSubstring'] = function (block: any) {
    const text = javascriptGenerator.valueToCode(block, 'STRING', ORDER_NONE) || "''";
    const w1 = block.getFieldValue('WHERE1') || 'FROM_START';
    const w2 = block.getFieldValue('WHERE2') || 'LAST';
    const a1 = javascriptGenerator.valueToCode(block, 'AT1', ORDER_NONE) || '1';
    const a2 = javascriptGenerator.valueToCode(block, 'AT2', ORDER_NONE) || '1';
    return [
      `((s) => { const start = ${w1 === 'FIRST' ? '0' : w1 === 'FROM_END' ? `Math.max(0, s.length - Number(${a1}))` : `Math.max(0, Number(${a1}) - 1)`}; const end = ${w2 === 'LAST' ? 's.length' : w2 === 'FROM_END' ? `s.length - Number(${a2}) + 1` : `Number(${a2})`}; return s.slice(start, end); })(String(${text}))`,
      ORDER_FUNCTION_CALL,
    ];
  };

  javascriptGenerator.forBlock['text_changeCase'] = function (block: any) {
    const mode = block.getFieldValue('CASE') || 'UPPERCASE';
    const txt = javascriptGenerator.valueToCode(block, 'TEXT', ORDER_NONE) || "''";
    if (mode === 'UPPERCASE') return [`String(${txt}).toUpperCase()`, ORDER_FUNCTION_CALL];
    if (mode === 'LOWERCASE') return [`String(${txt}).toLowerCase()`, ORDER_FUNCTION_CALL];
    return [
      `String(${txt}).replace(/\\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())`,
      ORDER_FUNCTION_CALL,
    ];
  };

  javascriptGenerator.forBlock['text_trim'] = function (block: any) {
    const mode = block.getFieldValue('MODE') || 'BOTH';
    const txt = javascriptGenerator.valueToCode(block, 'TEXT', ORDER_NONE) || "''";
    if (mode === 'LEFT') return [`String(${txt}).trimStart()`, ORDER_FUNCTION_CALL];
    if (mode === 'RIGHT') return [`String(${txt}).trimEnd()`, ORDER_FUNCTION_CALL];
    return [`String(${txt}).trim()`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['text_print'] = function (block: any) {
    const msg = javascriptGenerator.valueToCode(block, 'TEXT', ORDER_NONE) || "''";
    return `Bot.print(${msg});\n`;
  };

  javascriptGenerator.forBlock['text_prompt_ext'] = function (block: any) {
    const type = block.getFieldValue('TYPE') || 'TEXT';
    const msg = javascriptGenerator.valueToCode(block, 'TEXT', ORDER_NONE) || "'Enter value:'";
    return [`(await Bot.promptUser(${JSON.stringify(type)}, (${msg})))`, ORDER_AWAIT];
  };

  // --- List Blocks ---
  javascriptGenerator.forBlock['lists_statement'] = function (block: any) {
    const val = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || 'null';
    return `${val},\n`;
  };

  javascriptGenerator.forBlock['lists_create_with'] = function (block: any) {
    const v = getVarName(block, 'VARIABLE');
    const stmt = javascriptGenerator.statementToCode(block, 'STACK') || '';
    return `${v} = [${stmt}];\n`;
  };

  javascriptGenerator.forBlock['lists_create_empty'] = function () {
    return ['[]', ORDER_ATOMIC];
  };

  javascriptGenerator.forBlock['lists_repeat'] = function (block: any) {
    const item = javascriptGenerator.valueToCode(block, 'ITEM', ORDER_NONE) || 'null';
    const num = javascriptGenerator.valueToCode(block, 'NUM', ORDER_NONE) || '0';
    return [`Array(Math.max(0, Math.round(Number(${num})))).fill(${item})`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['lists_length'] = function (block: any) {
    const list = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || '[]';
    return [`((${list}) || []).length`, ORDER_MEMBER];
  };

  javascriptGenerator.forBlock['lists_isEmpty'] = function (block: any) {
    const list = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || '[]';
    return [`(!((${list}) || []).length)`, ORDER_LOGICAL_NOT];
  };

  javascriptGenerator.forBlock['lists_indexOf'] = function (block: any) {
    const list = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || '[]';
    const item = javascriptGenerator.valueToCode(block, 'FIND', ORDER_NONE) || 'null';
    const fn = block.getFieldValue('END') === 'LAST' ? 'lastIndexOf' : 'indexOf';
    return [`(((${list}) || []).${fn}(${item}) + 1)`, ORDER_ADDITION];
  };

  javascriptGenerator.forBlock['lists_getIndex'] = function (block: any) {
    const mode = block.getFieldValue('MODE') || 'GET';
    const where = block.getFieldValue('WHERE') || 'FROM_START';
    const list = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || '[]';
    const at = javascriptGenerator.valueToCode(block, 'AT', ORDER_NONE) || '1';

    const idxExpr =
      where === 'FIRST'
        ? '0'
        : where === 'LAST'
        ? 'l.length - 1'
        : where === 'RANDOM'
        ? 'Math.floor(Math.random() * l.length)'
        : where === 'FROM_END'
        ? `Math.max(0, l.length - Number(${at}))`
        : `Math.max(0, Number(${at}) - 1)`;

    if (mode === 'REMOVE') {
      return `((l) => { const idx = ${idxExpr}; if (idx >= 0 && idx < l.length) l.splice(idx, 1); })(${list} || []);\n`;
    }
    if (mode === 'GET_REMOVE') {
      return [
        `((l) => { const idx = ${idxExpr}; return idx >= 0 && idx < l.length ? l.splice(idx, 1)[0] : undefined; })(${list} || [])`,
        ORDER_FUNCTION_CALL,
      ];
    }
    return [`((l) => l[${idxExpr}])(${list} || [])`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['lists_setIndex'] = function (block: any) {
    const mode = block.getFieldValue('MODE') || 'SET';
    const where = block.getFieldValue('WHERE') || 'FROM_START';
    const list = javascriptGenerator.valueToCode(block, 'LIST', ORDER_NONE) || '[]';
    const at = javascriptGenerator.valueToCode(block, 'AT', ORDER_NONE) || '1';
    const to = javascriptGenerator.valueToCode(block, 'TO', ORDER_NONE) || 'null';

    const idxExpr =
      where === 'FIRST'
        ? '0'
        : where === 'LAST'
        ? 'Math.max(0, l.length - 1)'
        : where === 'RANDOM'
        ? 'Math.floor(Math.random() * Math.max(1, l.length))'
        : where === 'FROM_END'
        ? `Math.max(0, l.length - Number(${at}))`
        : `Math.max(0, Number(${at}) - 1)`;

    if (mode === 'INSERT') {
      return `((l) => { l.splice(${where === 'LAST' ? 'l.length' : idxExpr}, 0, ${to}); })(${list} || []);\n`;
    }
    return `((l) => { l[${idxExpr}] = ${to}; })(${list} || []);\n`;
  };

  javascriptGenerator.forBlock['lists_getSublist'] = function (block: any) {
    const list = javascriptGenerator.valueToCode(block, 'LIST', ORDER_NONE) || '[]';
    const w1 = block.getFieldValue('WHERE1') || 'FROM_START';
    const w2 = block.getFieldValue('WHERE2') || 'LAST';
    const a1 = javascriptGenerator.valueToCode(block, 'AT1', ORDER_NONE) || '1';
    const a2 = javascriptGenerator.valueToCode(block, 'AT2', ORDER_NONE) || '1';
    return [
      `((l) => { const s = ${w1 === 'FIRST' ? '0' : w1 === 'FROM_END' ? `Math.max(0, l.length - Number(${a1}))` : `Math.max(0, Number(${a1}) - 1)`}; const e = ${w2 === 'LAST' ? 'l.length' : w2 === 'FROM_END' ? `l.length - Number(${a2}) + 1` : `Number(${a2})`}; return l.slice(s, e); })(${list} || [])`,
      ORDER_FUNCTION_CALL,
    ];
  };

  javascriptGenerator.forBlock['lists_split'] = function (block: any) {
    const mode = block.getFieldValue('MODE') || 'SPLIT';
    const input = javascriptGenerator.valueToCode(block, 'INPUT', ORDER_NONE) || (mode === 'SPLIT' ? "''" : '[]');
    const delim = javascriptGenerator.valueToCode(block, 'DELIM', ORDER_NONE) || "','";
    if (mode === 'JOIN') {
      return [`((${input}) || []).join(String(${delim}))`, ORDER_FUNCTION_CALL];
    }
    return [`String(${input}).split(String(${delim}))`, ORDER_FUNCTION_CALL];
  };

  javascriptGenerator.forBlock['lists_sort'] = function (block: any) {
    const type = block.getFieldValue('TYPE') || 'NUMERIC';
    const order = Number(block.getFieldValue('ORDER') || 1);
    const list = javascriptGenerator.valueToCode(block, 'LIST', ORDER_NONE) || '[]';
    if (type === 'NUMERIC') {
      return [`[...(${list} || [])].sort((a, b) => (Number(a) - Number(b)) * (${order}))`, ORDER_FUNCTION_CALL];
    }
    if (type === 'IGNORE_CASE') {
      return [
        `[...(${list} || [])].sort((a, b) => String(a).toLowerCase().localeCompare(String(b).toLowerCase()) * (${order}))`,
        ORDER_FUNCTION_CALL,
      ];
    }
    return [`[...(${list} || [])].sort((a, b) => String(a).localeCompare(String(b)) * (${order}))`, ORDER_FUNCTION_CALL];
  };

  // --- Variable Blocks ---
  javascriptGenerator.forBlock['variables_set'] = function (block: any) {
    const varName = getVarName(block, 'VAR');
    const val = javascriptGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || '0';
    return `${varName} = ${val};\n`;
  };

  javascriptGenerator.forBlock['variables_get'] = function (block: any) {
    const varName = getVarName(block, 'VAR');
    return [varName, ORDER_ATOMIC];
  };

  javascriptGenerator.forBlock['is_replace_variable'] = function (block: any) {
    const v1 = getVarName(block, 'VAR');
    const v2 = getVarName(block, 'VAR2');
    return `${v1} = ${v2};\n`;
  };

  // --- Loop Blocks ---
  javascriptGenerator.forBlock['controls_repeat'] = function (block: any) {
    const repeats = Number(block.getFieldValue('TIMES') || 10);
    const branch = javascriptGenerator.statementToCode(block, 'DO') || '';
    const idxVar = javascriptGenerator.nameDB_?.getDistinctName?.('count', 'VARIABLE') || '_repeatCount';
    return `for (let ${idxVar} = 0; ${idxVar} < ${repeats}; ${idxVar}++) {\n${branch}}\n`;
  };

  javascriptGenerator.forBlock['controls_repeat_ext'] = function (block: any) {
    const repeats = javascriptGenerator.valueToCode(block, 'TIMES', ORDER_NONE) || '10';
    const branch = javascriptGenerator.statementToCode(block, 'DO') || '';
    const idxVar = javascriptGenerator.nameDB_?.getDistinctName?.('count', 'VARIABLE') || '_repeatExt';
    return `for (let ${idxVar} = 0; ${idxVar} < Number(${repeats}); ${idxVar}++) {\n${branch}}\n`;
  };

  javascriptGenerator.forBlock['controls_whileUntil'] = function (block: any) {
    const until = block.getFieldValue('MODE') === 'UNTIL';
    const cond = javascriptGenerator.valueToCode(block, 'BOOL', ORDER_NONE) || 'false';
    const branch = javascriptGenerator.statementToCode(block, 'DO') || '';
    const guard = until ? `!(${cond})` : `(${cond})`;
    return `let _loopGuard = 0;\nwhile (${guard} && _loopGuard++ < 10000) {\n${branch}}\n`;
  };

  javascriptGenerator.forBlock['controls_for'] = function (block: any) {
    const v = getVarName(block, 'VAR');
    const from = javascriptGenerator.valueToCode(block, 'FROM', ORDER_NONE) || '1';
    const to = javascriptGenerator.valueToCode(block, 'TO', ORDER_NONE) || '10';
    const by = javascriptGenerator.valueToCode(block, 'BY', ORDER_NONE) || '1';
    const branch = javascriptGenerator.statementToCode(block, 'DO') || '';
    return `for (${v} = Number(${from}); Number(${from}) <= Number(${to}) ? ${v} <= Number(${to}) : ${v} >= Number(${to}); ${v} += (Number(${by}) || 1) * (Number(${from}) <= Number(${to}) ? 1 : -1)) {\n${branch}}\n`;
  };

  javascriptGenerator.forBlock['controls_forEach'] = function (block: any) {
    const v = getVarName(block, 'VAR');
    const list = javascriptGenerator.valueToCode(block, 'LIST', ORDER_NONE) || '[]';
    const branch = javascriptGenerator.statementToCode(block, 'DO') || '';
    return `for (const _item of (${list} || [])) {\n  ${v} = _item;\n${branch}}\n`;
  };

  javascriptGenerator.forBlock['controls_flow_statements'] = function (block: any) {
    return block.getFieldValue('FLOW') === 'CONTINUE' ? 'continue;\n' : 'break;\n';
  };

  // --- Procedure / Function Generators ---
  registerProcedureGenerators(javascriptGenerator, Order);
}
