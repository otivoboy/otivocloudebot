import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLeaderboard,
  computeAutoBotAutoStake,
  computeCompositeScore,
  computeProportionalBaseStake,
  computeRecoverabilityPlan,
  createEmptyPerformanceRecord,
  createInitialRuntimeState,
  DEFAULT_AICL_CONFIG,
  evaluateCalibrationNeed,
  evaluateStrategySignal,
  evaluateTickContractOutcome,
  formatAiClSpot,
  generateExtraStrategyVariants,
  getBuiltInStrategies,
  matchesStrategyFocus,
  recomputeApprovalsAndRankings,
  runPreTradeSafetyChecks,
  sanitizeAiClConfig,
  settleStrategyTrade,
  shouldTreatAsBlownDemoAccount,
  upsertSavedBestStrategy,
  type AiClTick,
} from './aiclEngineLogic.ts';

function makeTicks(digits: number[], startQuote = 100.0, stepQuote = 0.01): AiClTick[] {
  const now = Date.now();
  return digits.map((d, idx) => {
    const base = startQuote + idx * stepQuote;
    const rounded = Math.floor(base * 10) / 10 + d / 100;
    return {
      epoch: 1700000000 + idx,
      quote: Number(rounded.toFixed(2)),
      lastDigit: d,
      receivedAt: now - (digits.length - idx) * 1000,
    };
  });
}

test('computeProportionalBaseStake matches Hybrid ($20->0.35) and exact AutoBot Differs Auto-Stake', () => {
  assert.equal(computeProportionalBaseStake(20, 'HYBRID'), 0.35);
  assert.equal(computeProportionalBaseStake(10, 'HYBRID'), 0.35);
  assert.equal(computeProportionalBaseStake(100, 'HYBRID'), 1.75);

  // Exact AutoBot Auto-Stake formula: (bal * 0.98) / (1 + m) clamped [0.35, 830]
  assert.equal(computeAutoBotAutoStake(14, 13), 0.98);
  assert.equal(computeAutoBotAutoStake(100, 13), 7);
  assert.equal(computeAutoBotAutoStake(9800, 13), 686);
  assert.equal(computeAutoBotAutoStake(20000, 13), 830);
  assert.equal(computeAutoBotAutoStake(4, 13), 0.35);
  assert.equal(computeProportionalBaseStake(14, 'DIGITDIFF'), 0.98);
  assert.equal(computeProportionalBaseStake(4, 'DIGITDIFF'), 0.35);
  assert.equal(computeProportionalBaseStake(0.2, 'HYBRID'), 0);
  assert.equal(computeProportionalBaseStake(0.2, 'DIGITDIFF'), 0);
});

test('computeRecoverabilityPlan enforces risk cap and computes worstCaseExposure', () => {
  const plan = computeRecoverabilityPlan({
    balance: 20,
    seriesStartBalance: 20,
    family: 'HYBRID',
    config: DEFAULT_AICL_CONFIG,
  });
  assert.equal(plan.canTrade, true);
  assert.equal(plan.baseStake, 0.35);
  assert.equal(plan.multiplier, 2.1);
  assert.ok(plan.worstCaseExposure <= 20);
  assert.ok(plan.chainStakes.length >= 3);

  // Differs with $14 balance and x13 AutoBot Auto-Stake: step 0 = 0.98, step 1 = 12.74 -> sum = 13.72
  const diffPlan = computeRecoverabilityPlan({
    balance: 14,
    seriesStartBalance: 14,
    family: 'DIGITDIFF',
    config: DEFAULT_AICL_CONFIG,
  });
  assert.equal(diffPlan.canTrade, true);
  assert.equal(diffPlan.baseStake, 0.98);
  assert.deepEqual(diffPlan.chainStakes, [0.98, 12.74]);
  assert.equal(diffPlan.worstCaseExposure, 13.72);
});

test('Built-in strategies cover H1a-H3 and DF1-DF10 and variant generator respects cap', () => {
  const builtIn = getBuiltInStrategies();
  assert.equal(builtIn.length, 18);
  const ids = new Set(builtIn.map((s) => s.id));
  for (const id of [
    'H1a', 'H1b', 'H1c', 'H1d', 'H2a', 'H2b', 'H2c', 'H3',
    'DF1', 'DF2', 'DF3', 'DF4', 'DF5', 'DF6', 'DF7', 'DF8', 'DF9', 'DF10',
  ]) {
    assert.ok(ids.has(id), `Missing strategy ${id}`);
  }

  const blacklisted = new Set(['DF3']);
  const expanded = generateExtraStrategyVariants({
    existingStrategies: builtIn,
    blacklistedIds: blacklisted,
    cap: 60,
  });
  const activeCount = expanded.filter((s) => !blacklisted.has(s.id)).length;
  assert.equal(activeCount, 60);
  assert.ok(expanded.some((s) => s.id === 'DF11'));
  assert.ok(expanded.some((s) => s.id === 'H4'));
});

test('Strategy rules: DF2 waits until least digit touches; DF7 triggers on repeated digit', () => {
  const strategies = getBuiltInStrategies();
  const df2 = strategies.find((s) => s.id === 'DF2')!;
  const df7 = strategies.find((s) => s.id === 'DF7')!;
  const cfg = DEFAULT_AICL_CONFIG;

  // Digit 9 appears 0 times in first 19 ticks, then appears on tick 20? No, if 9 never appears in 20 ticks, least digit is 9, latest is not 9 -> WAIT
  const waitDigits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1];
  const waitState = createInitialRuntimeState(df2, 'R_100', 100, cfg);
  const waitSig = evaluateStrategySignal({
    strategy: df2,
    state: waitState,
    ticks: makeTicks(waitDigits),
  });
  assert.equal(waitSig.action, 'WAIT');
  assert.equal(waitSig.barrierOrDigit, 9);

  // Now digit 9 touches on tick 20 (count of 9 is 1, others are >= 2)
  const touchDigits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 9];
  const touchSig = evaluateStrategySignal({
    strategy: df2,
    state: waitState,
    ticks: makeTicks(touchDigits),
  });
  assert.equal(touchSig.action, 'TRADE');
  assert.equal(touchSig.contractType, 'DIGITDIFF');
  assert.equal(touchSig.barrierOrDigit, 9);

  // DF7 streak break on repeated 4
  const streakDigits = [0, 1, 2, 3, 5, 6, 7, 8, 9, 0, 1, 2, 3, 5, 6, 7, 8, 9, 4, 4];
  const df7State = createInitialRuntimeState(df7, 'R_100', 100, cfg);
  const df7Sig = evaluateStrategySignal({
    strategy: df7,
    state: df7State,
    ticks: makeTicks(streakDigits),
  });
  assert.equal(df7Sig.action, 'TRADE');
  assert.equal(df7Sig.barrierOrDigit, 4);
});

test('Hybrid H1a alternates EO <-> RF on loss and steps x2.1, then resets on win', () => {
  const strategies = getBuiltInStrategies();
  const h1a = strategies.find((s) => s.id === 'H1a')!;
  const cfg = { ...DEFAULT_AICL_CONFIG, stoplossPctOfSeriesBalance: 50 };
  let record = createEmptyPerformanceRecord({ strategy: h1a, market: 'R_100' });
  let state = createInitialRuntimeState(h1a, 'R_100', 100, cfg);

  assert.equal(state.currentStake, 1.75);
  assert.equal(state.hybridPhase, 'EO');

  // Loss 1 -> switch to RF and step 1 = round2(1.75 * 2.1) = 3.68
  const t1 = settleStrategyTrade({
    strategy: h1a,
    record,
    state,
    contractType: 'DIGITEVEN',
    stake: state.currentStake,
    won: false,
    profit: -1.75,
    balanceAfter: 98.25,
    config: cfg,
  });
  record = t1.updatedRecord;
  state = t1.updatedState;
  assert.equal(state.hybridPhase, 'RF');
  assert.equal(state.currentStep, 1);
  assert.equal(state.currentStake, 3.68);
  assert.equal(record.hasSufficientSample, false);
  assert.equal(record.winRate, null);

  // Win -> resets stake to proportional base & step 0
  const t2 = settleStrategyTrade({
    strategy: h1a,
    record,
    state,
    contractType: 'CALL',
    stake: state.currentStake,
    won: true,
    profit: 3.5,
    balanceAfter: 101.75,
    config: cfg,
  });
  assert.equal(t2.updatedState.currentStep, 0);
  assert.equal(t2.updatedState.currentStake, computeProportionalBaseStake(101.75, 'HYBRID', cfg.maxStakeUser));
});

test('3-strike permanent disqualification + approval rules & insufficient data guard', () => {
  const strategies = getBuiltInStrategies();
  const df1 = strategies.find((s) => s.id === 'DF1')!;
  const h2a = strategies.find((s) => s.id === 'H2a')!;
  const cfg = { ...DEFAULT_AICL_CONFIG, minTradesBeforeRanking: 100, maxStoplossStrikes: 3 };

  // 3 stop-loss strikes permanently disqualify DF1
  let dfRec = createEmptyPerformanceRecord({ strategy: df1, market: 'R_10' });
  let dfState = createInitialRuntimeState(df1, 'R_10', 14, cfg);
  for (let i = 0; i < 3; i++) {
    // Stake 13 at $14 triggers CHAIN_ABORTED / series SL >= 25%
    const res = settleStrategyTrade({
      strategy: df1,
      record: dfRec,
      state: dfState,
      contractType: 'DIGITDIFF',
      stake: 13,
      won: false,
      profit: -13,
      balanceAfter: 14,
      config: cfg,
    });
    dfRec = res.updatedRecord;
    dfState = res.updatedState;
    assert.equal(res.stoplossTriggered, true);
  }
  assert.equal(dfRec.stoplossHits, 3);
  assert.equal(dfRec.status, 'DISQUALIFIED');

  // Pre-trade check rejects blacklisted strategy
  const blacklisted = new Set([df1.id]);
  const safety = runPreTradeSafetyChecks({
    mode: 'DEMO',
    strategy: df1,
    record: dfRec,
    state: dfState,
    stake: 1,
    balance: 100,
    sessionStartingBalance: 100,
    sessionPnl: 0,
    ticks: makeTicks(Array.from({ length: 25 }, (_, i) => i % 10)),
    nowMs: Date.now(),
    blacklistedIds: blacklisted,
    config: cfg,
    hasActiveAccount: true,
  });
  assert.equal(safety.allowed, false);
  assert.equal(safety.eventType, 'STRATEGY_DISQUALIFIED');

  // Approval requires >= 100 trades, <=1 SL, positive net profit, top 5 in family
  let hRec = createEmptyPerformanceRecord({ strategy: h2a, market: 'R_100' });
  let hState = createInitialRuntimeState(h2a, 'R_100', 100, cfg);
  for (let i = 0; i < 100; i++) {
    const res = settleStrategyTrade({
      strategy: h2a,
      record: hRec,
      state: hState,
      contractType: 'DIGITOVER',
      stake: 1,
      won: i % 5 !== 0, // 80% win rate
      profit: i % 5 !== 0 ? 0.95 : -1.0,
      balanceAfter: 100,
      config: cfg,
    });
    hRec = res.updatedRecord;
    hState = res.updatedState;
  }
  assert.equal(hRec.hasSufficientSample, true);
  assert.equal(hRec.winRate, 80);

  const ranked = recomputeApprovalsAndRankings({
    records: [dfRec, hRec],
    blacklistedIds: blacklisted,
    config: cfg,
  });
  const approvedH = ranked.records.find((r) => r.key === hRec.key)!;
  assert.equal(approvedH.status, 'APPROVED');

  // Disconnected active account blocks pre-trade safety check
  const testingRec = createEmptyPerformanceRecord({ strategy: h2a, market: 'R_25' });
  const disconnectedBlocked = runPreTradeSafetyChecks({
    mode: 'REAL',
    strategy: h2a,
    record: testingRec,
    state: hState,
    stake: 1,
    balance: 100,
    sessionStartingBalance: 100,
    sessionPnl: 0,
    ticks: makeTicks(Array.from({ length: 25 }, (_, i) => i % 10)),
    nowMs: Date.now(),
    blacklistedIds: new Set(),
    config: cfg,
    hasActiveAccount: false,
  });
  assert.equal(disconnectedBlocked.allowed, false);
  assert.equal(disconnectedBlocked.eventType, 'PAUSED');
  assert.equal(formatAiClSpot(74.5588, 'R_50'), '74.5588');
  assert.equal(formatAiClSpot(379.6, 'R_100'), '379.60');

  // Composite score & leaderboard exclude DISQUALIFIED
  const lb = buildLeaderboard({ records: ranked.records });
  assert.equal(lb.length, 1);
  assert.equal(lb[0].strategyId, 'H2a');
  const score = computeCompositeScore({
    winRateFraction: 0.8,
    profitFactor: 3.0,
    maxDrawdown: 0,
    referenceBalance: 100,
    stoplossHits: 0,
  });
  assert.equal(score, 0.92);
});

test('evaluateTickContractOutcome accurately scores Rise/Fall, Even/Odd, Over/Under, Differs', () => {
  assert.equal(
    evaluateTickContractOutcome({
      contractType: 'CALL',
      barrierOrDigit: null,
      entrySpot: 100.12,
      exitSpot: 100.15,
      symbol: 'R_100',
      stake: 1,
    }).won,
    true
  );
  assert.equal(
    evaluateTickContractOutcome({
      contractType: 'DIGITOVER',
      barrierOrDigit: 4,
      entrySpot: 100.12,
      exitSpot: 100.15,
      symbol: 'R_100',
      stake: 1,
    }).won,
    true
  );
  assert.equal(
    evaluateTickContractOutcome({
      contractType: 'DIGITDIFF',
      barrierOrDigit: 5,
      entrySpot: 100.12,
      exitSpot: 100.15,
      symbol: 'R_100',
      stake: 1,
    }).won,
    false
  );
});

test('Strategy focus matching & test -> retest -> save (>75% WR) verification lifecycle', () => {
  const strategies = getBuiltInStrategies();
  const df1 = strategies.find((s) => s.id === 'DF1')!;
  const h1a = strategies.find((s) => s.id === 'H1a')!;
  const h2a = strategies.find((s) => s.id === 'H2a')!;

  assert.equal(matchesStrategyFocus(df1, 'DIGITDIFF'), true);
  assert.equal(matchesStrategyFocus(h1a, 'DIGITDIFF'), false);
  assert.equal(matchesStrategyFocus(h1a, 'EO'), true);
  assert.equal(matchesStrategyFocus(h2a, 'OU'), true);
  assert.equal(matchesStrategyFocus(df1, 'SAVED_BEST', new Set(['DF1'])), true);

  const cfg = {
    ...DEFAULT_AICL_CONFIG,
    minTradesBeforeRanking: 20,
    retestTradesRequired: 10,
    minSavedWinRatePct: 75,
  };
  let bal = 100;
  let rec = createEmptyPerformanceRecord({ strategy: df1, market: 'R_100' });
  let st = createInitialRuntimeState(df1, 'R_100', bal, cfg);

  // Initial phase: 20 trades at 85% WR (17W / 3L -> wins except idx 2,9,16)
  let enteredRetest = false;
  for (let i = 0; i < 20; i++) {
    const won = i !== 2 && i !== 9 && i !== 16;
    const tradeStake = st.currentStake;
    const profit = won ? Math.round(tradeStake * 0.1 * 100) / 100 : -tradeStake;
    bal = Math.round((bal + profit) * 100) / 100;
    const res = settleStrategyTrade({
      strategy: df1,
      record: rec,
      state: st,
      contractType: 'DIGITDIFF',
      stake: tradeStake,
      won,
      profit,
      balanceAfter: bal,
      config: cfg,
    });
    rec = res.updatedRecord;
    st = res.updatedState;
    if (res.enteredRetestNow) enteredRetest = true;
  }
  assert.equal(enteredRetest, true);
  assert.equal(rec.retestStatus, 'RETESTING');
  assert.equal(rec.status, 'RETESTING');
  assert.equal(rec.initialTestWinRate, 85);

  // Retest phase: 10 more trades at 90% WR (9W / 1L)
  let verifiedNow = false;
  for (let i = 0; i < 10; i++) {
    const won = i !== 4;
    const tradeStake = st.currentStake;
    const profit = won ? Math.round(tradeStake * 0.1 * 100) / 100 : -tradeStake;
    bal = Math.round((bal + profit) * 100) / 100;
    const res = settleStrategyTrade({
      strategy: df1,
      record: rec,
      state: st,
      contractType: 'DIGITDIFF',
      stake: tradeStake,
      won,
      profit,
      balanceAfter: bal,
      config: cfg,
    });
    rec = res.updatedRecord;
    st = res.updatedState;
    if (res.verifiedAndSavedNow) verifiedNow = true;
  }
  assert.equal(verifiedNow, true);
  assert.equal(rec.retestStatus, 'VERIFIED');
  assert.equal(rec.status, 'APPROVED');
  assert.equal(rec.retestWinRate, 90);

  const savedList = upsertSavedBestStrategy({
    existing: [],
    strategy: df1,
    record: rec,
  });
  assert.equal(savedList.length, 1);
  assert.equal(savedList[0].strategyId, 'DF1');
  assert.equal(savedList[0].initialTestWinRate, 85);
  assert.equal(savedList[0].retestWinRate, 90);
  assert.ok(savedList[0].overallWinRate > 75);
});

test('Demo Capital Calibration burns $10,000 -> $5,000 -> $4,970 -> $30 and guards REAL accounts', () => {
  // Exact $30 target from $10,000 demo account
  const step1 = evaluateCalibrationNeed({
    mode: 'DEMO',
    balance: 10000,
    targetCapital: 30,
    enabled: true,
    cycleCalibrated: false,
  });
  assert.equal(step1.phase, 'BURN_TRADE');
  assert.equal(step1.burnStake, 5000);

  // After $5,000 loss -> balance $5,000 -> remaining excess $4,970
  const step2 = evaluateCalibrationNeed({
    mode: 'DEMO',
    balance: 5000,
    targetCapital: 30,
    enabled: true,
    cycleCalibrated: false,
  });
  assert.equal(step2.phase, 'BURN_TRADE');
  assert.equal(step2.burnStake, 4970);

  // After $4,970 loss -> balance $30.00 -> READY
  const ready = evaluateCalibrationNeed({
    mode: 'DEMO',
    balance: 30,
    targetCapital: 30,
    enabled: true,
    cycleCalibrated: false,
  });
  assert.equal(ready.phase, 'READY');
  assert.equal(ready.burnStake, null);

  // Once calibrated for the cycle, strategy profits ($30 -> $42) MUST NOT burn!
  const profitStayReady = evaluateCalibrationNeed({
    mode: 'DEMO',
    balance: 42,
    targetCapital: 30,
    enabled: true,
    cycleCalibrated: true,
  });
  assert.equal(profitStayReady.phase, 'READY');
  assert.equal(profitStayReady.burnStake, null);

  // Fallback if calibration WIN pushed balance to $14,750 and Deriv blocks reset > $1,000
  const over10k = evaluateCalibrationNeed({
    mode: 'DEMO',
    balance: 14750,
    targetCapital: 30,
    enabled: true,
    cycleCalibrated: false,
  });
  assert.equal(over10k.phase, 'BURN_TRADE');
  assert.equal(over10k.burnStake, 5000);

  // Custom higher capital ($6,000) burns $4,000 in one Rise/Fall step
  const custom6k = evaluateCalibrationNeed({
    mode: 'DEMO',
    balance: 10000,
    targetCapital: 6000,
    enabled: true,
    cycleCalibrated: false,
  });
  assert.equal(custom6k.phase, 'BURN_TRADE');
  assert.equal(custom6k.burnStake, 4000);

  // Blown account (< $0.35) requires Demo Reset
  const blown = evaluateCalibrationNeed({
    mode: 'DEMO',
    balance: 0.25,
    targetCapital: 30,
    enabled: true,
    cycleCalibrated: true,
  });
  assert.equal(blown.phase, 'RESET_REQUIRED');
  assert.equal(
    shouldTreatAsBlownDemoAccount({ mode: 'DEMO', enabled: true, balance: 0.25 }),
    true
  );

  // REAL account must NEVER run calibration burn or demo reset
  const realGuard = evaluateCalibrationNeed({
    mode: 'REAL',
    balance: 10000,
    targetCapital: 30,
    enabled: true,
    cycleCalibrated: false,
  });
  assert.equal(realGuard.phase, 'NONE');
  assert.equal(realGuard.burnStake, null);
  assert.equal(
    shouldTreatAsBlownDemoAccount({ mode: 'REAL', enabled: true, balance: 0.25 }),
    false
  );

  // Config sanitization clamps target capital cleanly
  const sanitized = sanitizeAiClConfig({ demoCapitalTargetEnabled: true, demoCapitalTarget: 50 });
  assert.equal(sanitized.demoCapitalTargetEnabled, true);
  assert.equal(sanitized.demoCapitalTarget, 50);
  const clampedLow = sanitizeAiClConfig({ demoCapitalTarget: -5 });
  assert.equal(clampedLow.demoCapitalTarget, 1);
  const clampedHigh = sanitizeAiClConfig({ demoCapitalTarget: 50000 });
  assert.equal(clampedHigh.demoCapitalTarget, 9500);
});

