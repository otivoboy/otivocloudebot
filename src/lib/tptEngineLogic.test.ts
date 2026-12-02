import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTpTTradingError,
  computeTpTMartingaleStake,
  computeTpTMarketAnalysis,
  countTrailingTpTLosses,
  DEFAULT_TPT_CONFIG,
  evaluateTpTAllMarketsAnalysisTick,
  evaluateTpTAnalysisTick,
  evaluateTpTAutoResetAfterTp,
  evaluateTpTContractOutcome,
  evaluateTpTDueAlarms,
  evaluateTpTStopConditions,
  extractTpTLastDigit,
  extractTpTPocEntrySpot,
  extractTpTPocExitSpot,
  findTpTFirstTickAfterBuy,
  findTpTNextTickAfterEntry,
  formatTpTSpot,
  getTpTContractRuleSummary,
  getTpTDualSyncLegContracts,
  getTpTRequiredTickSymbols,
  isTpT1TickInstantDigitContract,
  isTpTAccumulatorContract,
  isTpTDigitBarrierContract,
  isTpTHardAuthFailure,
  isTpTMartingaleActive,
  MARKET_DECIMALS,
  parseTpTWaitDigitsInput,
  reconcileTpTSettlement,
  resolveNextTpTContractForTick,
  resolveTpT1TickFastSettlement,
  resolveTpTActiveAnalysisCategory,
  resolveTpTContinuousLossMarketLock,
  resolveTpTNextAccumulatorMarket,
  resolveTpTNextMarket,
  resolveTpTOverUnderAnalysisPlan,
  resolveTpTOverUnderAutoDigits,
  resolveTpTPredictionDigit,
  resolveTpTTickDispatchGate,
  resolveTpTTickEndpoints,
  sanitizeTpTConfig,
  shouldAcceptTpTTickEpoch,
  TPT_DATA_APP_ID,
  TPT_MARKETS,
  TPT_ROTATION_MARKETS,
  TPT_UI_CONTRACT_OPTIONS,
  TPT_WS_DEFAULT_APP_ID,
  usesTpTAccumulator,
  type TpTMarketScanTracker,
} from './tptEngineLogic.ts';

test('extractTpTLastDigit formats quote with market decimal precision', () => {
  assert.equal(extractTpTLastDigit(1221.2, 'R_100'), 0);
  assert.equal(extractTpTLastDigit(1221.27, 'R_100'), 7);
  assert.equal(extractTpTLastDigit(500.123, 'R_10'), 3);
  assert.equal(extractTpTLastDigit(100.5, 'R_50'), 0);
  assert.equal(extractTpTLastDigit(100.129, '1HZ15V'), 9);
  assert.equal(extractTpTLastDigit(100.124, '1HZ30V'), 4);
  assert.equal(extractTpTLastDigit(100.128, '1HZ90V'), 8);
  assert.deepEqual(MARKET_DECIMALS, {
    '1HZ10V': 2,
    '1HZ15V': 3,
    '1HZ25V': 2,
    '1HZ30V': 3,
    '1HZ50V': 2,
    '1HZ75V': 2,
    '1HZ90V': 3,
    '1HZ100V': 2,
    R_10: 3,
    R_25: 3,
    R_50: 4,
    R_75: 4,
    R_100: 2,
  });
  assert.equal(TPT_MARKETS.length, 13);
  assert.equal(sanitizeTpTConfig({ symbol: '1HZ15V' }).symbol, '1HZ15V');
  assert.equal(sanitizeTpTConfig({ symbol: '1HZ30V' }).symbol, '1HZ30V');
  assert.equal(sanitizeTpTConfig({ symbol: '1HZ90V' }).symbol, '1HZ90V');
  assert.equal(formatTpTSpot(123.4, '1HZ15V'), '123.400');
  assert.equal(formatTpTSpot(123.4, '1HZ30V'), '123.400');
  assert.equal(formatTpTSpot(123.4, '1HZ90V'), '123.400');
});

test('isTpTDigitBarrierContract detects barrier contracts accurately', () => {
  assert.equal(isTpTDigitBarrierContract('DIGITMATCH'), true);
  assert.equal(isTpTDigitBarrierContract('DIGITDIFF'), true);
  assert.equal(isTpTDigitBarrierContract('DIGITOVER'), true);
  assert.equal(isTpTDigitBarrierContract('DIGITUNDER'), true);
  assert.equal(isTpTDigitBarrierContract('DIGITEVEN'), false);
  assert.equal(isTpTDigitBarrierContract('DIGITODD'), false);
  assert.equal(isTpTDigitBarrierContract('CALL'), false);
  assert.equal(isTpTDigitBarrierContract('PUT'), false);
});

test('sanitizeTpTConfig always fixes duration to 1 tick and clamps stake, prediction, and martingale multiplier', () => {
  const sanitized = sanitizeTpTConfig({
    stake: 0.1,
    duration: 5,
    prediction: 14,
    martingaleValue: 0.5,
    contractType: 'CALL',
    symbol: '1HZ100V',
  });
  assert.equal(sanitized.stake, 0.35);
  assert.equal(sanitized.duration, 1);
  assert.equal(sanitized.prediction, 9);
  assert.equal(sanitized.martingaleValue, 1.1);
  assert.equal(sanitized.contractType, 'CALL');
  assert.equal(sanitized.symbol, '1HZ100V');
});

test('reconcileTpTSettlement scales martingale on loss, resets cleanly on win, and alternates on loss', () => {
  const cfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    contractType: 'CALL',
    stake: 1.0,
    useMartingale: true,
    martingaleValue: 2.0,
    alternateOnLoss: true,
  });

  const loss1 = reconcileTpTSettlement({
    config: cfg,
    profit: -1.0,
    consecutiveLosses: 0,
    activeContractType: 'CALL',
  });
  assert.equal(loss1.won, false);
  assert.equal(loss1.nextConsecutiveLosses, 1);
  assert.equal(loss1.nextStake, 2.0);
  assert.equal(loss1.nextActiveContractType, 'PUT');

  const loss2 = reconcileTpTSettlement({
    config: cfg,
    profit: -2.0,
    consecutiveLosses: loss1.nextConsecutiveLosses,
    activeContractType: loss1.nextActiveContractType,
  });
  assert.equal(loss2.nextConsecutiveLosses, 2);
  assert.equal(loss2.nextStake, 4.0);
  assert.equal(loss2.nextActiveContractType, 'CALL');

  const recoveryWin = reconcileTpTSettlement({
    config: cfg,
    profit: 3.8,
    consecutiveLosses: loss2.nextConsecutiveLosses,
    activeContractType: loss2.nextActiveContractType,
  });
  assert.equal(recoveryWin.won, true);
  assert.equal(recoveryWin.nextConsecutiveLosses, 0);
  assert.equal(recoveryWin.nextStake, 1.0);
  assert.equal(recoveryWin.nextActiveContractType, 'CALL');
});

test('resolveNextTpTContractForTick alternates per tick when Zigzag is enabled', () => {
  const step1 = resolveNextTpTContractForTick({
    activeContractType: 'CALL',
    useZigzag: true,
    dispatchedCount: 0,
  });
  assert.equal(step1.tradeContractType, 'CALL');
  assert.equal(step1.nextActiveContractType, 'PUT');

  const step2 = resolveNextTpTContractForTick({
    activeContractType: step1.nextActiveContractType,
    useZigzag: true,
    dispatchedCount: 1,
  });
  assert.equal(step2.tradeContractType, 'PUT');
  assert.equal(step2.nextActiveContractType, 'CALL');
});

test('evaluateTpTStopConditions triggers take_profit and stop_loss cleanly', () => {
  assert.equal(
    evaluateTpTStopConditions({ totalProfitLoss: 50, takeProfit: 50, stopLoss: 100 }),
    'take_profit'
  );
  assert.equal(
    evaluateTpTStopConditions({ totalProfitLoss: -100, takeProfit: 50, stopLoss: 100 }),
    'stop_loss'
  );
  assert.equal(
    evaluateTpTStopConditions({ totalProfitLoss: 12.5, takeProfit: 50, stopLoss: 100 }),
    null
  );
});

test('extractTpTPocEntrySpot, extractTpTPocExitSpot, and formatTpTSpot resolve all Deriv spot shapes', () => {
  assert.equal(extractTpTPocEntrySpot({ entry_spot: '354.81' }), 354.81);
  assert.equal(
    extractTpTPocEntrySpot({
      audit_details: { contract_start: [{ tick: 1990.4, flag: 'highlight_tick' }] },
    }),
    1990.4
  );
  assert.equal(
    extractTpTPocExitSpot({ is_sold: 1, exit_tick_display_value: '355.10' }),
    355.1
  );
  assert.equal(
    extractTpTPocExitSpot({ is_sold: 1 }, 354.99),
    354.99
  );
  assert.equal(formatTpTSpot(354.8, 'R_100'), '354.80');
  assert.equal(formatTpTSpot(500.123, 'R_50'), '500.1230');
  assert.equal(formatTpTSpot(undefined, 'R_100'), '—');
});

test('getTpTContractRuleSummary and evaluateTpTContractOutcome cover Over/Under, Match/Diff, Even/Odd, and Rise/Fall', () => {
  const over2 = getTpTContractRuleSummary('DIGITOVER', 2);
  assert.deepEqual(over2.winningDigits, [3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(over2.losingDigits, [0, 1, 2]);
  assert.equal(over2.winLabel, '3–9');
  assert.equal(over2.lossLabel, '0–2');

  // R_100 trailing zero: 354.8 -> 354.80 (digit 0 -> loses Over 2), 354.83 -> digit 3 -> wins Over 2
  assert.equal(
    evaluateTpTContractOutcome({
      contractType: 'DIGITOVER',
      prediction: 2,
      entrySpot: 354.8,
      exitSpot: 354.8,
      symbol: 'R_100',
    })?.won,
    false
  );
  assert.equal(
    evaluateTpTContractOutcome({
      contractType: 'DIGITOVER',
      prediction: 2,
      entrySpot: 354.83,
      exitSpot: 354.83,
      symbol: 'R_100',
    })?.won,
    true
  );

  // 1HZ15V has 3 decimals: 100.12 -> 100.120 (even digit 0)
  assert.equal(
    evaluateTpTContractOutcome({
      contractType: 'DIGITEVEN',
      entrySpot: 100.12,
      exitSpot: 100.12,
      symbol: '1HZ15V',
    })?.won,
    true
  );
  assert.equal(
    evaluateTpTContractOutcome({
      contractType: 'DIGITODD',
      entrySpot: 100.127,
      exitSpot: 100.127,
      symbol: '1HZ15V',
    })?.won,
    true
  );

  // Matches / Differs on R_50 (4 decimals: 500.123 -> 500.1230 -> digit 0)
  assert.equal(
    evaluateTpTContractOutcome({
      contractType: 'DIGITMATCH',
      prediction: 0,
      entrySpot: 500.123,
      exitSpot: 500.123,
      symbol: 'R_50',
    })?.won,
    true
  );
  assert.equal(
    evaluateTpTContractOutcome({
      contractType: 'DIGITDIFF',
      prediction: 0,
      entrySpot: 500.123,
      exitSpot: 500.123,
      symbol: 'R_50',
    })?.won,
    false
  );

  // Rise / Fall compares Entry Spot vs Exit Spot
  assert.equal(
    evaluateTpTContractOutcome({
      contractType: 'CALL',
      entrySpot: 26389.821,
      exitSpot: 26389.822,
      symbol: '1HZ90V',
    })?.won,
    true
  );
  assert.equal(
    evaluateTpTContractOutcome({
      contractType: 'PUT',
      entrySpot: 26389.822,
      exitSpot: 26389.821,
      symbol: '1HZ90V',
    })?.won,
    true
  );
});

test('resolveTpTTickEndpoints uses active appId and Deriv-App-ID headers with public fallback', () => {
  const unauth = resolveTpTTickEndpoints(null);
  assert.equal(unauth.length, 1);
  assert.equal(unauth[0].appId, TPT_DATA_APP_ID);
  assert.deepEqual(unauth[0].headers, { 'Deriv-App-ID': TPT_DATA_APP_ID });

  const customPat = resolveTpTTickEndpoints({ authMode: 'pat', appId: '998877' });
  assert.equal(customPat.length, 2);
  assert.equal(customPat[0].appId, '998877');
  assert.deepEqual(customPat[0].headers, { 'Deriv-App-ID': '998877' });
  assert.equal(customPat[1].appId, TPT_DATA_APP_ID);

  const apiToken = resolveTpTTickEndpoints({ authMode: 'api_token', appId: '' });
  assert.equal(apiToken.length, 2);
  assert.equal(apiToken[0].appId, TPT_WS_DEFAULT_APP_ID);
  assert.ok(apiToken[0].url.includes(`app_id=${TPT_WS_DEFAULT_APP_ID}`));
  assert.equal(apiToken[1].appId, TPT_DATA_APP_ID);
});

test('shouldAcceptTpTTickEpoch prevents duplicate or stale tick epochs', () => {
  assert.equal(shouldAcceptTpTTickEpoch(null, 1796104650), true);
  assert.equal(shouldAcceptTpTTickEpoch(1796104650, 1796104650), false);
  assert.equal(shouldAcceptTpTTickEpoch(1796104650, 1796104648), false);
  assert.equal(shouldAcceptTpTTickEpoch(1796104650, 1796104652), true);
  assert.equal(shouldAcceptTpTTickEpoch(1796104650, undefined), true);
});

test('extractTpTPocEntrySpot and extractTpTPocExitSpot also parse quote fields in tick_stream and audit_details', () => {
  assert.equal(
    extractTpTPocEntrySpot({
      audit_details: { contract_start: [{ quote: '355.14', flag: 'highlight_tick' }] },
    }),
    355.14
  );
  assert.equal(
    extractTpTPocExitSpot({
      is_sold: 1,
      tick_stream: [{ quote: 355.14 }, { quote: 355.29 }],
    }),
    355.29
  );
});

test('computeTpTMartingaleStake scales 8x on consecutive losses and resets to base on step 0 or disabled', () => {
  const cfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    stake: 0.35,
    useMartingale: true,
    martingaleValue: 8,
  });
  assert.equal(computeTpTMartingaleStake(cfg, 0), 0.35);
  assert.equal(computeTpTMartingaleStake(cfg, 1), 2.8);
  assert.equal(computeTpTMartingaleStake(cfg, 2), 22.4);
  assert.equal(computeTpTMartingaleStake(cfg, 3), 179.2);
  assert.equal(
    computeTpTMartingaleStake({ ...cfg, useMartingale: false }, 2),
    0.35
  );
});

test('resolveTpTTickDispatchGate trades every tick without waiting for previous POC settlement', () => {
  assert.equal(
    resolveTpTTickDispatchGate({
      isTrading: false,
      pendingDispatch: false,
    }),
    'ignore'
  );
  assert.equal(
    resolveTpTTickDispatchGate({
      isTrading: true,
      pendingDispatch: true,
    }),
    'queue_after_buy'
  );
  assert.equal(
    resolveTpTTickDispatchGate({
      isTrading: true,
      pendingDispatch: false,
    }),
    'dispatch'
  );
});

test('resolveTpT1TickFastSettlement uses entry point as exit point for 1-tick digit contracts and computes buy price P/L immediately', () => {
  assert.equal(isTpT1TickInstantDigitContract('DIGITOVER'), true);
  assert.equal(isTpT1TickInstantDigitContract('CALL'), false);
  assert.equal(isTpT1TickInstantDigitContract('PUT'), false);

  // Over 1 on R_100: entrySpot 361.33 -> digit 3 -> WIN, payout 0.41, P/L +0.06
  const winDigit = resolveTpT1TickFastSettlement({
    contractType: 'DIGITOVER',
    prediction: 1,
    symbol: 'R_100',
    stake: 0.35,
    potentialPayout: 0.41,
    entrySpot: 361.33,
  });
  assert.deepEqual(winDigit, {
    won: true,
    entrySpot: 361.33,
    exitSpot: 361.33,
    entryDigit: 3,
    exitDigit: 3,
    payout: 0.41,
    profit: 0.06,
  });

  // Over 1 on R_100: entrySpot 361.61 -> digit 1 -> LOSS, payout 0, P/L -0.35
  const lossDigit = resolveTpT1TickFastSettlement({
    contractType: 'DIGITOVER',
    prediction: 1,
    symbol: 'R_100',
    stake: 0.35,
    potentialPayout: 0.41,
    entrySpot: 361.61,
  });
  assert.deepEqual(lossDigit, {
    won: false,
    entrySpot: 361.61,
    exitSpot: 361.61,
    entryDigit: 1,
    exitDigit: 1,
    payout: 0,
    profit: -0.35,
  });

  // CALL waits for exitSpot (next tick after entrySpot)
  assert.equal(
    resolveTpT1TickFastSettlement({
      contractType: 'CALL',
      symbol: 'R_100',
      stake: 1.0,
      potentialPayout: 1.95,
      entrySpot: 361.33,
    }),
    null
  );
  const winCall = resolveTpT1TickFastSettlement({
    contractType: 'CALL',
    symbol: 'R_100',
    stake: 1.0,
    potentialPayout: 1.95,
    entrySpot: 361.33,
    exitSpot: 361.4,
  });
  assert.equal(winCall?.won, true);
  assert.equal(winCall?.payout, 1.95);
  assert.equal(winCall?.profit, 0.95);
});

test('findTpTFirstTickAfterBuy and findTpTNextTickAfterEntry match exact sequential ticks', () => {
  const ticks = [
    { seq: 10, epoch: 1000, symbol: '1HZ100V', quote: 361.49 },
    { seq: 11, epoch: 1001, symbol: '1HZ100V', quote: 361.61 },
    { seq: 12, epoch: 1002, symbol: '1HZ100V', quote: 361.48 },
  ];
  const entry = findTpTFirstTickAfterBuy({
    ticks,
    symbol: '1HZ100V',
    dispatchedTickSeq: 10,
    buyStartTime: 1000,
  });
  assert.equal(entry?.seq, 11);
  assert.equal(entry?.quote, 361.61);

  // If buy happened late at epoch 1001, tick 11 (epoch 1001) is skipped
  const lateEntry = findTpTFirstTickAfterBuy({
    ticks,
    symbol: '1HZ100V',
    dispatchedTickSeq: 10,
    buyStartTime: 1001,
  });
  assert.equal(lateEntry?.seq, 12);

  const exit = findTpTNextTickAfterEntry({
    ticks,
    symbol: '1HZ100V',
    entryTickSeq: 11,
    entryEpoch: 1001,
  });
  assert.equal(exit?.seq, 12);
  assert.equal(exit?.quote, 361.48);

  assert.equal(
    countTrailingTpTLosses([
      { status: 'open' },
      { status: 'lost' },
      { status: 'lost' },
      { status: 'won' },
      { status: 'lost' },
    ]),
    2
  );
});

test('classifyTpTTradingError keeps trading alive on transient disconnects/timeouts and only stops on fatal errors', () => {
  assert.equal(classifyTpTTradingError('WebSocket is not open.'), 'reconnect');
  assert.equal(classifyTpTTradingError('Deriv WebSocket disconnected'), 'reconnect');
  assert.equal(classifyTpTTradingError('Deriv trading connection closed.'), 'reconnect');
  assert.equal(classifyTpTTradingError('AuthorizationRequired: Please log in.'), 'reconnect');

  assert.equal(classifyTpTTradingError('Deriv request timed out (buy)'), 'retry_next_tick');
  assert.equal(classifyTpTTradingError('RateLimit: Too many requests'), 'retry_next_tick');
  assert.equal(classifyTpTTradingError('Proposal failed.'), 'retry_next_tick');

  assert.equal(classifyTpTTradingError('Your account balance is insufficient.'), 'fatal_stop');
  assert.equal(classifyTpTTradingError('MarketIsClosed: This market is closed.'), 'fatal_stop');
  assert.equal(classifyTpTTradingError('InvalidToken: The token is invalid.'), 'fatal_stop');

  assert.equal(isTpTHardAuthFailure('InvalidToken'), true);
  assert.equal(isTpTHardAuthFailure('Deriv PAT authentication failed (401): Unauthorized'), true);
  assert.equal(isTpTHardAuthFailure('Deriv WebSocket disconnected'), false);
});

test('every-tick fast settlement applies Martingale M1 immediately on the very next tick without waiting for POC', () => {
  const cfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    symbol: 'R_100',
    contractType: 'DIGITOVER',
    prediction: 1,
    stake: 0.35,
    takeProfit: 5.0,
    stopLoss: 50.0,
    useMartingale: true,
    martingaleValue: 8,
    alternateOnLoss: false,
  });

  let consecutiveLosses = 0;
  let currentStake = cfg.stake;
  let totalProfitLoss = 0;
  let activeContract = cfg.contractType;
  const dispatchedStakes: number[] = [];

  // T1 (361.33) buys Trade #1 ($0.35) -> T2 (361.61, digit 1 -> LOSS) settles Trade #1 & fires Trade #2 ($2.80 M1)!
  // T3 (361.48, digit 8 -> WIN on M1) settles Trade #2 & fires Trade #3 ($0.35)!
  // T4 (361.58, digit 8 -> WIN) settles Trade #3 & fires Trade #4 ($0.35)!
  const tickQuotes = [361.33, 361.61, 361.48, 361.58];
  const payoutsByStake = (s: number) => Number((s * 1.217).toFixed(2));

  let openTrade: { stake: number; potentialPayout: number } | null = null;
  for (const quote of tickQuotes) {
    if (openTrade) {
      const fast = resolveTpT1TickFastSettlement({
        contractType: activeContract,
        prediction: cfg.prediction,
        symbol: cfg.symbol,
        stake: openTrade.stake,
        potentialPayout: openTrade.potentialPayout,
        entrySpot: quote,
      });
      assert.ok(fast);
      totalProfitLoss = Number((totalProfitLoss + fast.profit).toFixed(2));
      const rec = reconcileTpTSettlement({
        config: cfg,
        profit: fast.won ? Math.max(0.01, fast.profit) : Math.min(-0.01, fast.profit),
        consecutiveLosses,
        activeContractType: activeContract,
      });
      consecutiveLosses = rec.nextConsecutiveLosses;
      currentStake = rec.nextStake;
      activeContract = rec.nextActiveContractType;
    }

    assert.equal(
      resolveTpTTickDispatchGate({ isTrading: true, pendingDispatch: false }),
      'dispatch'
    );
    dispatchedStakes.push(currentStake);
    openTrade = {
      stake: currentStake,
      potentialPayout: payoutsByStake(currentStake),
    };
  }

  assert.deepEqual(dispatchedStakes, [0.35, 2.8, 0.35, 0.35]);
  assert.equal(consecutiveLosses, 0);
  assert.equal(currentStake, 0.35);
});

test('sanitizeTpTConfig handles tradingMode, hybridTypes, dualSyncPair, digits, marketSwitchPool, and recovery', () => {
  const sanitized = sanitizeTpTConfig({
    tradingMode: 'hybrid',
    hybridTypes: ['DIGITOVER', 'DIGITDIFF', 'DIGITEVEN'],
    dualSyncPair: 'over4_under5',
    dualOuPredictions: { over: 9, under: 0 },
    digits: { DIGITOVER: 9, DIGITUNDER: 0, DIGITDIFF: null, DIGITMATCH: 4 },
    marketSwitchMode: 'on_trade',
    marketSwitchPool: ['R_100', '1HZ10V', 'R_100', 'INVALID'],
    recoveryEnabled: true,
    recoveryContractType: 'DIGITUNDER',
    recoveryDigits: { DIGITUNDER: 0, DIGITOVER: null },
  });

  assert.equal(sanitized.tradingMode, 'hybrid');
  assert.deepEqual(sanitized.hybridTypes, ['DIGITOVER', 'DIGITDIFF', 'DIGITEVEN']);
  assert.equal(sanitized.dualSyncPair, 'over4_under5');
  assert.deepEqual(sanitized.dualOuPredictions, { over: 8, under: 1 });
  assert.equal(sanitized.digits.DIGITOVER, 8);
  assert.equal(sanitized.digits.DIGITUNDER, 1);
  assert.equal(sanitized.digits.DIGITDIFF, null);
  assert.equal(sanitized.digits.DIGITMATCH, 4);
  assert.equal(sanitized.marketSwitchMode, 'on_trade');
  assert.deepEqual(sanitized.marketSwitchPool, ['R_100', '1HZ10V']);
  assert.equal(sanitized.recoveryEnabled, true);
  assert.equal(sanitized.recoveryContractType, 'DIGITUNDER');
  assert.equal(sanitized.recoveryDigits.DIGITUNDER, 1);
  assert.equal(sanitized.recoveryDigits.DIGITOVER, null);

  const fallbackPool = sanitizeTpTConfig({
    hybridTypes: ['CALL'],
    marketSwitchPool: ['R_100'],
  });
  assert.deepEqual(fallbackPool.hybridTypes, ['DIGITOVER', 'DIGITUNDER']);
  assert.equal(fallbackPool.marketSwitchPool.length, TPT_ROTATION_MARKETS.length);
});

test('resolveTpTPredictionDigit supports fixed digits, random (null), recoveryDigits, and non-barrier contracts', () => {
  const cfg = sanitizeTpTConfig({
    digits: { DIGITOVER: 3, DIGITDIFF: null },
    recoveryDigits: { DIGITOVER: 1, DIGITUNDER: null },
  });

  assert.equal(resolveTpTPredictionDigit('CALL', cfg, false), undefined);
  assert.equal(resolveTpTPredictionDigit('DIGITEVEN', cfg, true), undefined);
  assert.equal(resolveTpTPredictionDigit('DIGITOVER', cfg, false), 3);
  assert.equal(resolveTpTPredictionDigit('DIGITOVER', cfg, true), 1);

  // Random digit over valid pool [0..9] for DIGITDIFF, rng = 0.72 -> index 7
  assert.equal(resolveTpTPredictionDigit('DIGITDIFF', cfg, false, () => 0.72), 7);
  // Random recovery digit for DIGITUNDER over [1..9] (length 9), rng = 0 -> 1, rng = 0.99 -> 9
  assert.equal(resolveTpTPredictionDigit('DIGITUNDER', cfg, true, () => 0), 1);
  assert.equal(resolveTpTPredictionDigit('DIGITUNDER', cfg, true, () => 0.99), 9);
});

test('resolveTpTNextMarket and getTpTRequiredTickSymbols rotate pools accurately by mode and event', () => {
  const pool = ['R_10', '1HZ10V', 'R_100'];
  assert.equal(
    resolveTpTNextMarket({
      currentSymbol: '1HZ10V',
      defaultSymbol: 'R_10',
      mode: 'off',
      pool,
      event: 'on_dispatch',
    }),
    'R_10'
  );

  // Every Time rotates on dispatch, not on settlement
  assert.equal(
    resolveTpTNextMarket({
      currentSymbol: 'R_10',
      defaultSymbol: 'R_10',
      mode: 'on_trade',
      pool,
      event: 'on_dispatch',
    }),
    '1HZ10V'
  );
  assert.equal(
    resolveTpTNextMarket({
      currentSymbol: '1HZ10V',
      defaultSymbol: 'R_10',
      mode: 'on_trade',
      pool,
      won: false,
      event: 'on_settlement',
    }),
    '1HZ10V'
  );

  // After Loss rotates only on settlement loss
  assert.equal(
    resolveTpTNextMarket({
      currentSymbol: '1HZ10V',
      defaultSymbol: 'R_10',
      mode: 'on_loss',
      pool,
      won: true,
      event: 'on_settlement',
    }),
    '1HZ10V'
  );
  assert.equal(
    resolveTpTNextMarket({
      currentSymbol: '1HZ10V',
      defaultSymbol: 'R_10',
      mode: 'on_loss',
      pool,
      won: false,
      event: 'on_settlement',
    }),
    'R_100'
  );
  // Wraps around
  assert.equal(
    resolveTpTNextMarket({
      currentSymbol: 'R_100',
      defaultSymbol: 'R_10',
      mode: 'on_loss',
      pool,
      won: false,
      event: 'on_settlement',
    }),
    'R_10'
  );

  assert.deepEqual(
    getTpTRequiredTickSymbols({
      symbol: '1HZ25V',
      marketSwitchMode: 'off',
      marketSwitchPool: pool,
    }),
    ['1HZ25V']
  );
  assert.deepEqual(
    getTpTRequiredTickSymbols({
      symbol: '1HZ25V',
      marketSwitchMode: 'on_loss',
      marketSwitchPool: pool,
    }),
    ['1HZ25V', 'R_10', '1HZ10V', 'R_100']
  );
});

test('getTpTDualSyncLegContracts resolves Rise/Fall, Over/Under, and Even/Odd pairs', () => {
  const rf = getTpTDualSyncLegContracts({
    dualSyncPair: 'rise_fall',
    dualOuPredictions: { over: 5, under: 4 },
  });
  assert.equal(rf[0].contractType, 'CALL');
  assert.equal(rf[1].contractType, 'PUT');

  const ou = getTpTDualSyncLegContracts({
    dualSyncPair: 'over4_under5',
    dualOuPredictions: { over: 6, under: 3 },
  });
  assert.equal(ou[0].contractType, 'DIGITOVER');
  assert.equal(ou[0].prediction, 6);
  assert.equal(ou[1].contractType, 'DIGITUNDER');
  assert.equal(ou[1].prediction, 3);

  const eo = getTpTDualSyncLegContracts({
    dualSyncPair: 'even_odd',
    dualOuPredictions: { over: 5, under: 4 },
  });
  assert.equal(eo[0].contractType, 'DIGITEVEN');
  assert.equal(eo[1].contractType, 'DIGITODD');
});

test('reconcileTpTSettlement supports Recovery Contract switching and Hybrid rotation', () => {
  // Single + Recovery enabled: Loss -> enters recoveryContractType, stays in recovery on second loss, returns to contractType on win
  const recCfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    tradingMode: 'single',
    contractType: 'DIGITDIFF',
    stake: 1.0,
    useMartingale: true,
    martingaleValue: 2.0,
    recoveryEnabled: true,
    recoveryContractType: 'DIGITOVER',
  });

  const s1 = reconcileTpTSettlement({
    config: recCfg,
    profit: -1.0,
    consecutiveLosses: 0,
    activeContractType: 'DIGITDIFF',
    inRecovery: false,
  });
  assert.equal(s1.nextInRecovery, true);
  assert.equal(s1.nextActiveContractType, 'DIGITOVER');
  assert.equal(s1.nextStake, 2.0);

  const s2 = reconcileTpTSettlement({
    config: recCfg,
    profit: -2.0,
    consecutiveLosses: s1.nextConsecutiveLosses,
    activeContractType: s1.nextActiveContractType,
    inRecovery: s1.nextInRecovery,
  });
  assert.equal(s2.nextInRecovery, true);
  assert.equal(s2.nextActiveContractType, 'DIGITOVER');
  assert.equal(s2.nextStake, 4.0);

  const s3 = reconcileTpTSettlement({
    config: recCfg,
    profit: 1.5,
    consecutiveLosses: s2.nextConsecutiveLosses,
    activeContractType: s2.nextActiveContractType,
    inRecovery: s2.nextInRecovery,
  });
  assert.equal(s3.nextInRecovery, false);
  assert.equal(s3.nextActiveContractType, 'DIGITDIFF');
  assert.equal(s3.nextStake, 1.0);

  // Hybrid rotation without recovery: rotates on loss, stays on win
  const hybCfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    tradingMode: 'hybrid',
    hybridTypes: ['DIGITOVER', 'DIGITUNDER', 'DIGITEVEN'],
    recoveryEnabled: false,
    useMartingale: true,
    martingaleValue: 2.0,
    stake: 0.5,
  });

  const h1 = reconcileTpTSettlement({
    config: hybCfg,
    profit: 0.2,
    consecutiveLosses: 0,
    activeContractType: 'DIGITOVER',
    hybridIndex: 0,
  });
  assert.equal(h1.nextHybridIndex, 0);
  assert.equal(h1.nextActiveContractType, 'DIGITOVER');

  const h2 = reconcileTpTSettlement({
    config: hybCfg,
    profit: -0.5,
    consecutiveLosses: 0,
    activeContractType: 'DIGITOVER',
    hybridIndex: 0,
  });
  assert.equal(h2.nextHybridIndex, 1);
  assert.equal(h2.nextActiveContractType, 'DIGITUNDER');
  assert.equal(h2.nextStake, 1.0);
});

test('parseTpTWaitDigitsInput and sanitizeTpTConfig normalize analysis fields cleanly', () => {
  assert.deepEqual(parseTpTWaitDigitsInput('9, 2, 0 2 x 5'), [0, 2, 5, 9]);
  assert.deepEqual(parseTpTWaitDigitsInput('014'), [0, 1, 4]);

  const sanitized = sanitizeTpTConfig({
    analysisEnabled: true,
    analysisTriggerMode: 'even_odd',
    analysisWaitDigits: [9, 1, 1, 12, -1],
    analysisEvenOddTarget: 'ODD',
    analysisEvenOddCount: 25,
    analysisRiseFallTarget: 'FALL',
    analysisRiseFallCount: 0,
  });
  assert.equal(sanitized.analysisEnabled, true);
  assert.equal(sanitized.analysisTriggerMode, 'even_odd');
  assert.deepEqual(sanitized.analysisWaitDigits, [1, 9]);
  assert.equal(sanitized.analysisEvenOddTarget, 'ODD');
  assert.equal(sanitized.analysisEvenOddCount, 20);
  assert.equal(sanitized.analysisRiseFallTarget, 'FALL');
  assert.equal(sanitized.analysisRiseFallCount, 1);
});

test('computeTpTMarketAnalysis computes Over, Under, Match, Differs, Even/Odd, and Rise/Fall metrics', () => {
  // R_100 (2 decimals): trailing digits [0, 2, 5, 2, 4, 8], moves: +,+,-,+,+
  const quotes = [100.1, 100.12, 100.15, 100.12, 100.14, 100.18];
  const summary = computeTpTMarketAnalysis({
    quotes,
    symbol: 'R_100',
    overDigit: 1,
    underDigit: 5,
    matchDigit: 2,
    differDigit: 9,
  });

  assert.equal(summary.sampleCount, 6);
  assert.equal(summary.hottestDigit, 2); // appears twice
  assert.equal(summary.overWinPct, 83.3); // 5/6 (digits > 1: 2,5,2,4,8)
  assert.equal(summary.underWinPct, 66.7); // 4/6 (digits < 5: 0,2,2,4)
  assert.equal(summary.matchWinPct, 33.3); // 2/6
  assert.equal(summary.differWinPct, 100); // 6/6
  assert.equal(summary.evenPct, 83.3); // 0,2,2,4,8 are even (5/6)
  assert.equal(summary.oddPct, 16.7);
  assert.equal(summary.liveEvenStreak, 3); // 2, 4, 8
  assert.equal(summary.liveOddStreak, 0);
  assert.equal(summary.risePct, 80); // 4 of 5 moves rose
  assert.equal(summary.fallPct, 20);
  assert.equal(summary.liveRiseStreak, 2); // 100.12 -> 100.14 -> 100.18
  assert.equal(summary.liveFallStreak, 0);
});

test('resolveTpTActiveAnalysisCategory and evaluateTpTAnalysisTick enforce wait digits, Even/Odd streak, and Rise/Fall streak', () => {
  // Auto resolution across modes
  assert.equal(
    resolveTpTActiveAnalysisCategory({
      analysisTriggerMode: 'auto',
      tradingMode: 'single',
      contractType: 'DIGITOVER',
      hybridTypes: ['DIGITOVER', 'DIGITUNDER'],
      dualSyncPair: 'even_odd',
    }),
    'digits'
  );
  assert.equal(
    resolveTpTActiveAnalysisCategory({
      analysisTriggerMode: 'auto',
      tradingMode: 'single',
      contractType: 'DIGITEVEN',
      hybridTypes: ['DIGITOVER', 'DIGITUNDER'],
      dualSyncPair: 'rise_fall',
    }),
    'even_odd'
  );
  assert.equal(
    resolveTpTActiveAnalysisCategory({
      analysisTriggerMode: 'auto',
      tradingMode: 'dual_sync',
      contractType: 'DIGITOVER',
      hybridTypes: ['DIGITOVER', 'DIGITUNDER'],
      dualSyncPair: 'rise_fall',
    }),
    'rise_fall'
  );

  // 1. Wait for digits [0, 1] -> ignores 4, triggers immediately on 1
  const digitCfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    contractType: 'DIGITOVER',
    analysisEnabled: true,
    analysisWaitDigits: [0, 1],
  });
  const dMiss = evaluateTpTAnalysisTick({
    config: digitCfg,
    activeContractType: 'DIGITOVER',
    quote: 100.24,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: 0,
  });
  assert.equal(dMiss.triggered, false);
  const dHit = evaluateTpTAnalysisTick({
    config: digitCfg,
    activeContractType: 'DIGITOVER',
    quote: 100.21,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: dMiss.nextStreak,
  });
  assert.equal(dHit.triggered, true);
  assert.equal(dHit.justTriggered, true);

  // 2. Even/Odd consecutive count (3x ODD), resets on EVEN
  const eoCfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    contractType: 'DIGITEVEN',
    analysisEnabled: true,
    analysisEvenOddTarget: 'ODD',
    analysisEvenOddCount: 3,
  });
  const eo1 = evaluateTpTAnalysisTick({
    config: eoCfg,
    activeContractType: 'DIGITEVEN',
    quote: 100.13,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: 0,
  });
  assert.equal(eo1.nextStreak, 1);
  assert.equal(eo1.triggered, false);
  const eoReset = evaluateTpTAnalysisTick({
    config: eoCfg,
    activeContractType: 'DIGITEVEN',
    quote: 100.14,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: eo1.nextStreak,
  });
  assert.equal(eoReset.nextStreak, 0);
  const eoA = evaluateTpTAnalysisTick({
    config: eoCfg,
    activeContractType: 'DIGITEVEN',
    quote: 100.15,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: eoReset.nextStreak,
  });
  const eoB = evaluateTpTAnalysisTick({
    config: eoCfg,
    activeContractType: 'DIGITEVEN',
    quote: 100.17,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: eoA.nextStreak,
  });
  const eoC = evaluateTpTAnalysisTick({
    config: eoCfg,
    activeContractType: 'DIGITEVEN',
    quote: 100.19,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: eoB.nextStreak,
  });
  assert.equal(eoC.nextStreak, 3);
  assert.equal(eoC.triggered, true);
  assert.equal(eoC.justTriggered, true);

  // 3. Rise/Fall consecutive count (2x FALL)
  const rfCfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    contractType: 'CALL',
    analysisEnabled: true,
    analysisRiseFallTarget: 'FALL',
    analysisRiseFallCount: 2,
  });
  const rf1 = evaluateTpTAnalysisTick({
    config: rfCfg,
    activeContractType: 'CALL',
    quote: 200.5,
    previousQuote: 200.6,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: 0,
  });
  assert.equal(rf1.lastDirection, 'FALL');
  assert.equal(rf1.nextStreak, 1);
  assert.equal(rf1.triggered, false);

  const rf2 = evaluateTpTAnalysisTick({
    config: rfCfg,
    activeContractType: 'CALL',
    quote: 200.4,
    previousQuote: 200.5,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: rf1.nextStreak,
  });
  assert.equal(rf2.lastDirection, 'FALL');
  assert.equal(rf2.nextStreak, 2);
  assert.equal(rf2.triggered, true);
  assert.equal(rf2.justTriggered, true);
});

test('Over/Under consecutive analysis automatically waits for opposite digits only on Over and Under contracts', () => {
  assert.deepEqual(resolveTpTOverUnderAutoDigits('DIGITOVER', 0), [0]);
  assert.deepEqual(resolveTpTOverUnderAutoDigits('DIGITOVER', 1), [0, 1]);
  assert.deepEqual(resolveTpTOverUnderAutoDigits('DIGITOVER', 4), [0, 1, 2, 3, 4]);
  assert.deepEqual(resolveTpTOverUnderAutoDigits('DIGITUNDER', 8), [8, 9]);
  assert.deepEqual(resolveTpTOverUnderAutoDigits('DIGITUNDER', 9), [9]);

  // Only eligible for Over and Under (not Match or Differs)
  const matchCfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    contractType: 'DIGITMATCH',
    analysisEnabled: true,
    analysisOverUnderEnabled: true,
    analysisOverUnderCount: 2,
    analysisWaitDigits: [7],
  });
  assert.equal(resolveTpTOverUnderAnalysisPlan(matchCfg, 'DIGITMATCH'), null);
  const matchMiss = evaluateTpTAnalysisTick({
    config: matchCfg,
    activeContractType: 'DIGITMATCH',
    quote: 100.1,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: 0,
  });
  assert.equal(matchMiss.triggered, false);
  const matchHit = evaluateTpTAnalysisTick({
    config: matchCfg,
    activeContractType: 'DIGITMATCH',
    quote: 100.17,
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: 0,
  });
  assert.equal(matchHit.triggered, true);

  // Over 1 with consecutive count 2 -> automatically waits for [0, 1] consecutively
  const over1Cfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    contractType: 'DIGITOVER',
    digits: { ...DEFAULT_TPT_CONFIG.digits, DIGITOVER: 1 },
    analysisEnabled: true,
    analysisOverUnderEnabled: true,
    analysisOverUnderCount: 2,
  });
  const over1Plan = resolveTpTOverUnderAnalysisPlan(over1Cfg, 'DIGITOVER');
  assert.ok(over1Plan);
  assert.deepEqual(over1Plan.waitDigits, [0, 1]);
  assert.equal(over1Plan.consecutiveCount, 2);

  const t1 = evaluateTpTAnalysisTick({
    config: over1Cfg,
    activeContractType: 'DIGITOVER',
    quote: 100.1, // digit 0 -> match [0,1], streak 1
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: 0,
  });
  assert.equal(t1.nextStreak, 1);
  assert.equal(t1.triggered, false);

  const tReset = evaluateTpTAnalysisTick({
    config: over1Cfg,
    activeContractType: 'DIGITOVER',
    quote: 100.15, // digit 5 -> breaks streak -> 0
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: t1.nextStreak,
  });
  assert.equal(tReset.nextStreak, 0);
  assert.equal(tReset.triggered, false);

  const t2 = evaluateTpTAnalysisTick({
    config: over1Cfg,
    activeContractType: 'DIGITOVER',
    quote: 100.1, // digit 0 -> streak 1
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: tReset.nextStreak,
  });
  assert.equal(t2.nextStreak, 1);
  assert.equal(t2.triggered, false);

  const t3 = evaluateTpTAnalysisTick({
    config: over1Cfg,
    activeContractType: 'DIGITOVER',
    quote: 100.11, // digit 1 -> streak 2 -> triggers!
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: t2.nextStreak,
  });
  assert.equal(t3.nextStreak, 2);
  assert.equal(t3.triggered, true);
  assert.equal(t3.justTriggered, true);

  // Under 8 with consecutive count 2 -> automatically waits for [8, 9] consecutively
  const under8Cfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    contractType: 'DIGITUNDER',
    digits: { ...DEFAULT_TPT_CONFIG.digits, DIGITUNDER: 8 },
    analysisEnabled: true,
    analysisOverUnderEnabled: true,
    analysisOverUnderCount: 2,
  });
  const u1 = evaluateTpTAnalysisTick({
    config: under8Cfg,
    activeContractType: 'DIGITUNDER',
    quote: 100.18, // digit 8 -> streak 1
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: 0,
  });
  assert.equal(u1.nextStreak, 1);
  assert.equal(u1.triggered, false);
  const u2 = evaluateTpTAnalysisTick({
    config: under8Cfg,
    activeContractType: 'DIGITUNDER',
    quote: 100.19, // digit 9 -> streak 2 -> triggers!
    symbol: 'R_100',
    alreadyTriggered: false,
    currentStreak: u1.nextStreak,
  });
  assert.equal(u2.nextStreak, 2);
  assert.equal(u2.triggered, true);
});

test('All-markets analysis scans all available markets independently and locks trading onto the matched market', () => {
  const cfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    symbol: 'R_100',
    contractType: 'DIGITOVER',
    digits: { ...DEFAULT_TPT_CONFIG.digits, DIGITOVER: 1 },
    analysisEnabled: true,
    analysisScanAllMarkets: true,
    analysisOverUnderEnabled: true,
    analysisOverUnderCount: 2,
    marketSwitchMode: 'on_trade',
    marketSwitchPool: ['R_100', '1HZ10V', 'R_50'],
  });

  // Subscribes to all 13 markets when both analysisEnabled and analysisScanAllMarkets are ON
  const requiredAll = getTpTRequiredTickSymbols(cfg);
  assert.equal(requiredAll.length, TPT_MARKETS.length);
  for (const m of TPT_MARKETS) {
    assert.ok(requiredAll.includes(m.symbol));
  }

  // When scanAllMarkets is OFF, respects single/switch pool
  const offCfg = sanitizeTpTConfig({
    ...cfg,
    analysisScanAllMarkets: false,
    marketSwitchMode: 'off',
  });
  assert.deepEqual(getTpTRequiredTickSymbols(offCfg), ['R_100']);

  // Interleaved ticks across 1HZ10V, R_50, and R_100 maintain separate streaks per symbol
  const tracker: TpTMarketScanTracker = { streaks: {}, previousQuotes: {}, lastDirections: {} };

  // 1HZ10V gets digit 0 (matches [0,1]) -> streak 1
  const s1 = evaluateTpTAllMarketsAnalysisTick({
    config: cfg,
    activeContractType: 'DIGITOVER',
    symbol: '1HZ10V',
    quote: 100.1, // 2 decimals -> 100.10 -> digit 0
    alreadyTriggered: false,
    lockedSymbol: null,
    activeSymbol: 'R_100',
    tracker,
  });
  assert.equal(s1.triggered, false);
  assert.equal(tracker.streaks['1HZ10V'], 1);

  // R_50 gets digit 5 (miss) -> R_50 streak 0, 1HZ10V streak still 1
  const s2 = evaluateTpTAllMarketsAnalysisTick({
    config: cfg,
    activeContractType: 'DIGITOVER',
    symbol: 'R_50',
    quote: 200.1235, // 4 decimals -> digit 5
    alreadyTriggered: false,
    lockedSymbol: null,
    activeSymbol: 'R_100',
    tracker,
  });
  assert.equal(s2.triggered, false);
  assert.equal(tracker.streaks['R_50'], 0);
  assert.equal(tracker.streaks['1HZ10V'], 1);

  // R_100 gets digit 1 -> R_100 streak 1, 1HZ10V streak still 1
  const s3 = evaluateTpTAllMarketsAnalysisTick({
    config: cfg,
    activeContractType: 'DIGITOVER',
    symbol: 'R_100',
    quote: 300.11, // digit 1
    alreadyTriggered: false,
    lockedSymbol: null,
    activeSymbol: 'R_100',
    tracker,
  });
  assert.equal(s3.triggered, false);
  assert.equal(tracker.streaks['R_100'], 1);

  // 1HZ10V gets second consecutive digit 1 -> triggers and locks on 1HZ10V!
  const s4 = evaluateTpTAllMarketsAnalysisTick({
    config: cfg,
    activeContractType: 'DIGITOVER',
    symbol: '1HZ10V',
    quote: 100.11, // digit 1 -> streak 2
    alreadyTriggered: false,
    lockedSymbol: null,
    activeSymbol: 'R_100',
    tracker,
  });
  assert.equal(s4.triggered, true);
  assert.equal(s4.justTriggered, true);
  assert.equal(s4.matchedSymbol, '1HZ10V');
  assert.equal(s4.nextLockedSymbol, '1HZ10V');
  assert.equal(s4.nextActiveSymbol, '1HZ10V');

  // Even when Market Switch Strategy is 'on_trade' or 'on_loss', lockedSymbol prevents switching away!
  assert.equal(
    resolveTpTNextMarket({
      currentSymbol: '1HZ10V',
      defaultSymbol: 'R_100',
      mode: 'on_trade',
      pool: ['R_100', '1HZ10V', 'R_50'],
      event: 'on_dispatch',
      lockedSymbol: s4.nextLockedSymbol,
    }),
    '1HZ10V'
  );
  assert.equal(
    resolveTpTNextMarket({
      currentSymbol: '1HZ10V',
      defaultSymbol: 'R_100',
      mode: 'on_loss',
      pool: ['R_100', '1HZ10V', 'R_50'],
      won: false,
      event: 'on_settlement',
      lockedSymbol: s4.nextLockedSymbol,
    }),
    '1HZ10V'
  );

  // When scanAllMarkets is OFF, ticks from non-active markets are ignored
  const singleScanTracker = { streaks: {}, previousQuotes: {}, lastDirections: {} };
  const ignored = evaluateTpTAllMarketsAnalysisTick({
    config: offCfg,
    activeContractType: 'DIGITOVER',
    symbol: '1HZ10V',
    quote: 100.1,
    alreadyTriggered: false,
    lockedSymbol: null,
    activeSymbol: 'R_100',
    tracker: singleScanTracker,
  });
  assert.equal(ignored.evaluated, false);
  assert.equal(ignored.triggered, false);
});

test('sanitizeTpTConfig validates alarms, scheduler toggle, timezoneOffsetMinutes, autoRestartAfterTp, and continuousRealOnLoss', () => {
  const sanitized = sanitizeTpTConfig({
    continuousRealOnLoss: true,
    autoRestartAfterTp: true,
    autoRestartMaxTp: 0,
    isAlarmSchedulerEnabled: false,
    timezoneOffsetMinutes: -180,
    alarms: [
      {
        id: 'a1',
        time: '9:5', // invalid single-digit minute -> rejected
        label: 'Bad',
        enabled: true,
      },
      {
        id: 'a2',
        time: '9:05',
        label: '  Morning Session  ',
        enabled: true,
        days: [5, 1, 1, 9, -2],
        triggeredToday: '2026-12-01',
      },
    ],
  });

  assert.equal(sanitized.continuousRealOnLoss, true);
  assert.equal(sanitized.autoRestartAfterTp, true);
  assert.equal(sanitized.autoRestartMaxTp, 1); // clamped min 1
  assert.equal(sanitized.isAlarmSchedulerEnabled, false);
  assert.equal(sanitized.timezoneOffsetMinutes, -180);
  assert.equal(sanitized.alarms.length, 1);
  assert.deepEqual(sanitized.alarms[0], {
    id: 'a2',
    time: '09:05',
    label: 'Morning Session',
    enabled: true,
    days: [1, 5],
    triggeredToday: '2026-12-01',
  });
});

test('continuousRealOnLoss activates Martingale automatically and locks trading onto losing market until win', () => {
  const cfg = sanitizeTpTConfig({
    ...DEFAULT_TPT_CONFIG,
    stake: 1.0,
    useMartingale: false,
    continuousRealOnLoss: true,
    martingaleValue: 3.0,
    marketSwitchMode: 'on_trade',
    marketSwitchPool: ['R_10', '1HZ10V', 'R_100'],
  });

  assert.equal(isTpTMartingaleActive(cfg), true);
  assert.equal(computeTpTMartingaleStake(cfg, 1), 3.0);
  assert.equal(computeTpTMartingaleStake(cfg, 2), 9.0);

  // Real loss locks onto tradeSymbol
  const lock1 = resolveTpTContinuousLossMarketLock({
    continuousRealOnLoss: true,
    won: false,
    tradeSymbol: '1HZ10V',
    currentLockedSymbol: null,
  });
  assert.equal(lock1, '1HZ10V');

  // Market Switch Strategy must NOT rotate away while recovering a loss
  assert.equal(
    resolveTpTNextMarket({
      currentSymbol: '1HZ10V',
      defaultSymbol: 'R_10',
      mode: 'on_trade',
      pool: ['R_10', '1HZ10V', 'R_100'],
      event: 'on_dispatch',
      continuousLossLockedSymbol: lock1,
    }),
    '1HZ10V'
  );

  // Subsequent win clears lock, allowing rotation to resume
  const lockCleared = resolveTpTContinuousLossMarketLock({
    continuousRealOnLoss: true,
    won: true,
    tradeSymbol: '1HZ10V',
    currentLockedSymbol: lock1,
  });
  assert.equal(lockCleared, null);
  assert.equal(
    resolveTpTNextMarket({
      currentSymbol: '1HZ10V',
      defaultSymbol: 'R_10',
      mode: 'on_trade',
      pool: ['R_10', '1HZ10V', 'R_100'],
      event: 'on_dispatch',
      continuousLossLockedSymbol: lockCleared,
    }),
    'R_100'
  );
});

test('evaluateTpTAutoResetAfterTp restarts sub-session below overall TP and stops cleanly when overall limit reached', () => {
  assert.deepEqual(
    evaluateTpTAutoResetAfterTp({
      autoRestartAfterTp: true,
      autoRestartMaxTp: 50,
      cumulativeProfitLoss: 10,
      totalProfitLoss: 5,
      takeProfit: 5,
      stopLoss: 20,
    }),
    { action: 'auto_reset_restart', nextAutoRestartAfterTp: true }
  );

  assert.deepEqual(
    evaluateTpTAutoResetAfterTp({
      autoRestartAfterTp: true,
      autoRestartMaxTp: 50,
      cumulativeProfitLoss: 50,
      totalProfitLoss: 5,
      takeProfit: 5,
      stopLoss: 20,
    }),
    { action: 'stop_overall_tp', nextAutoRestartAfterTp: false }
  );

  assert.deepEqual(
    evaluateTpTAutoResetAfterTp({
      autoRestartAfterTp: true,
      autoRestartMaxTp: 50,
      cumulativeProfitLoss: -10,
      totalProfitLoss: -20,
      takeProfit: 5,
      stopLoss: 20,
    }),
    { action: 'stop_stop_loss', nextAutoRestartAfterTp: true }
  );

  assert.deepEqual(
    evaluateTpTAutoResetAfterTp({
      autoRestartAfterTp: false,
      autoRestartMaxTp: 50,
      cumulativeProfitLoss: 5,
      totalProfitLoss: 5,
      takeProfit: 5,
      stopLoss: 20,
    }),
    { action: 'stop_take_profit', nextAutoRestartAfterTp: false }
  );
});

test('evaluateTpTDueAlarms matches local timezone, day-of-week, and prevents duplicate fires same day', () => {
  // 2026-12-01 is Tuesday (dayOfWeek = 2). 06:15 UTC + 180 min (tzOffset = -180, EAT UTC+3) = 09:15 local
  const utcMs = Date.UTC(2026, 11, 1, 6, 15, 20);
  const alarms = [
    {
      id: 'morning',
      time: '09:15',
      label: 'EAT Open',
      enabled: true,
      days: [2],
    },
  ];

  const due = evaluateTpTDueAlarms({
    alarms,
    isAlarmSchedulerEnabled: true,
    isTrading: false,
    timezoneOffsetMinutes: -180,
    nowUtcMs: utcMs,
  });
  assert.equal(due.hm, '09:15');
  assert.equal(due.todayKey, '2026-12-01');
  assert.equal(due.dayOfWeek, 2);
  assert.equal(due.dueAlarm?.id, 'morning');

  // Already triggered today -> must not re-trigger
  const alreadyFired = evaluateTpTDueAlarms({
    alarms: [{ ...alarms[0], triggeredToday: '2026-12-01' }],
    isAlarmSchedulerEnabled: true,
    isTrading: false,
    timezoneOffsetMinutes: -180,
    nowUtcMs: utcMs,
  });
  assert.equal(alreadyFired.dueAlarm, null);

  // Wrong day of week -> skipped
  const wrongDay = evaluateTpTDueAlarms({
    alarms: [{ ...alarms[0], days: [1, 3] }],
    isAlarmSchedulerEnabled: true,
    isTrading: false,
    timezoneOffsetMinutes: -180,
    nowUtcMs: utcMs,
  });
  assert.equal(wrongDay.dueAlarm, null);

  // Scheduler disabled or already trading -> skipped
  assert.equal(
    evaluateTpTDueAlarms({
      alarms,
      isAlarmSchedulerEnabled: false,
      isTrading: false,
      timezoneOffsetMinutes: -180,
      nowUtcMs: utcMs,
    }).dueAlarm,
    null
  );
  assert.equal(
    evaluateTpTDueAlarms({
      alarms,
      isAlarmSchedulerEnabled: true,
      isTrading: true,
      timezoneOffsetMinutes: -180,
      nowUtcMs: utcMs,
    }).dueAlarm,
    null
  );
});

test('ACCU contract type sanitization, stake floor, multi-market subscription, and rotation helper', () => {
  assert.ok(TPT_UI_CONTRACT_OPTIONS.some((o) => o.value === 'ACCU' && o.shortLabel === 'Accumulator'));
  assert.equal(isTpTAccumulatorContract('ACCU'), true);
  assert.equal(isTpT1TickInstantDigitContract('ACCU'), false);
  assert.equal(
    evaluateTpTContractOutcome({
      contractType: 'ACCU',
      entrySpot: 100.12,
      exitSpot: 100.14,
      symbol: 'R_100',
    }),
    null
  );
  assert.deepEqual(getTpTContractRuleSummary('ACCU'), {
    winLabel: 'Stays in Range / Limit TP',
    lossLabel: 'Touches Barrier',
  });

  // Single ACCU enforces $1.00 minimum stake, clamps growth rate 1%-5%, and subscribes to multi-market pool
  const accuCfg = sanitizeTpTConfig({
    symbol: 'R_100',
    contractType: 'ACCU',
    stake: 0.35,
    accumulatorGrowthRate: 0.09,
    accumulatorTakeProfit: -2,
    marketSwitchMode: 'off',
    marketSwitchPool: ['R_10', '1HZ10V', 'R_100'],
    virtualEnabled: true,
    virtualLossTarget: 99,
  });

  assert.equal(accuCfg.contractType, 'ACCU');
  assert.equal(accuCfg.stake, 1.0);
  assert.equal(accuCfg.accumulatorGrowthRate, 0.05);
  assert.equal(accuCfg.accumulatorTakeProfit, 0.01);
  assert.equal(accuCfg.virtualEnabled, true);
  assert.equal(accuCfg.virtualLossTarget, 50);
  assert.equal(usesTpTAccumulator(accuCfg), true);

  // Even with marketSwitchMode = 'off', ACCU forces multi-market tick subscriptions
  const reqSymbols = getTpTRequiredTickSymbols(accuCfg);
  assert.deepEqual(reqSymbols, ['R_100', 'R_10', '1HZ10V']);

  // Martingale floor respects ACCU $1.00 min even when recovery uses ACCU from a $0.35 base strategy
  const recoveryAccuCfg = sanitizeTpTConfig({
    contractType: 'DIGITDIFF',
    stake: 0.35,
    useMartingale: true,
    martingaleValue: 2,
    recoveryEnabled: true,
    recoveryContractType: 'ACCU',
  });
  assert.equal(recoveryAccuCfg.stake, 0.35);
  assert.equal(computeTpTMartingaleStake(recoveryAccuCfg, 0, 'DIGITDIFF'), 0.35);
  assert.equal(computeTpTMartingaleStake(recoveryAccuCfg, 0, 'ACCU'), 1.0);
  assert.equal(computeTpTMartingaleStake(recoveryAccuCfg, 1, 'ACCU'), 2.0);

  // resolveTpTNextAccumulatorMarket never selects the same symbol or any market with an open ACCU
  const pool = ['R_10', '1HZ10V', 'R_100'];
  assert.equal(
    resolveTpTNextAccumulatorMarket({
      currentSymbol: 'R_10',
      pool,
      openAccuSymbols: ['R_10'],
    }),
    '1HZ10V'
  );
  assert.equal(
    resolveTpTNextAccumulatorMarket({
      currentSymbol: 'R_10',
      pool,
      openAccuSymbols: ['R_10', '1HZ10V'],
    }),
    'R_100'
  );
  assert.equal(
    resolveTpTNextAccumulatorMarket({
      currentSymbol: 'R_10',
      pool,
      openAccuSymbols: ['R_10', '1HZ10V', 'R_100'],
    }),
    null
  );
});


