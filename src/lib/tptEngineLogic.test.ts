import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TPT_CONFIG,
  evaluateTpTContractOutcome,
  evaluateTpTStopConditions,
  extractTpTLastDigit,
  extractTpTPocEntrySpot,
  extractTpTPocExitSpot,
  formatTpTSpot,
  getTpTContractRuleSummary,
  isTpTDigitBarrierContract,
  MARKET_DECIMALS,
  reconcileTpTSettlement,
  resolveNextTpTContractForTick,
  resolveTpTTickEndpoints,
  sanitizeTpTConfig,
  shouldAcceptTpTTickEpoch,
  TPT_DATA_APP_ID,
  TPT_MARKETS,
  TPT_WS_DEFAULT_APP_ID,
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

