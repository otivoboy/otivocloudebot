import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextEveryTickMartingaleStake,
  evaluateAutoBotEveryTickOutcome,
  isAutoBotEveryTickSupportedContract,
  reconcileEveryTickSettlement,
  resolveAutoBotTradeDuration,
  shouldSerializeEveryTickRecovery,
} from './autobotEveryTick.ts';
import { CloudBotsManager } from '../../server/cloudBots.ts';

function isolateTestManager(mgr: CloudBotsManager): void {
  (mgr as any).syncPublicWebSocket = () => {};
  (mgr as any).savePersistedConfigs = () => {};
  mgr.updateAutoBotConfig({
    isAutoStakeEnabled: false,
    patternOuSwitchEnabled: false,
    isRecoveryStreakModeEnabled: false,
    isCirclesMode: false,
    circleEntryModeEnabled: false,
    analysisOppositeSignalEnabled: false,
  });
}

test('isAutoBotEveryTickSupportedContract rejects Accumulators and allows 1-tick digit contracts', () => {
  assert.equal(isAutoBotEveryTickSupportedContract('accumulator'), false);
  assert.equal(isAutoBotEveryTickSupportedContract('ACCU'), false);
  assert.equal(isAutoBotEveryTickSupportedContract('digitdiff'), true);
  assert.equal(isAutoBotEveryTickSupportedContract('digitmatch'), true);
  assert.equal(isAutoBotEveryTickSupportedContract('digitover'), true);
  assert.equal(isAutoBotEveryTickSupportedContract('digitunder'), true);
  assert.equal(isAutoBotEveryTickSupportedContract('dual_ou'), true);
  assert.equal(isAutoBotEveryTickSupportedContract('over_under'), true);
});

test('resolveAutoBotTradeDuration forces 1 tick when tradeOnEveryTick is enabled for supported contracts', () => {
  assert.equal(
    resolveAutoBotTradeDuration({
      tradeOnEveryTick: true,
      tradeDuration: 5,
      isRandomTicks: true,
      contractType: 'digitdiff',
    }),
    1
  );

  assert.equal(
    resolveAutoBotTradeDuration({
      tradeOnEveryTick: true,
      tradeDuration: 4,
      isRandomTicks: false,
      contractType: 'accumulator',
    }),
    undefined
  );

  assert.equal(
    resolveAutoBotTradeDuration({
      tradeOnEveryTick: false,
      tradeDuration: 4,
      isRandomTicks: false,
      contractType: 'digitover',
    }),
    4
  );

  assert.equal(
    resolveAutoBotTradeDuration({
      tradeOnEveryTick: false,
      tradeDuration: 4,
      isRandomTicks: true,
      contractType: 'digitover',
      randomFn: () => 0.72,
    }),
    8
  );
});

test('evaluateAutoBotEveryTickOutcome accurately evaluates digit contracts', () => {
  assert.equal(evaluateAutoBotEveryTickOutcome('DIGITDIFF', 4, undefined, 4).won, false);
  assert.equal(evaluateAutoBotEveryTickOutcome('DIGITDIFF', 4, undefined, 7).won, true);

  assert.equal(evaluateAutoBotEveryTickOutcome('DIGITMATCH', 6, undefined, 6).won, true);
  assert.equal(evaluateAutoBotEveryTickOutcome('DIGITMATCH', 6, undefined, 2).won, false);

  assert.equal(evaluateAutoBotEveryTickOutcome('DIGITOVER', 3, undefined, 4).won, true);
  assert.equal(evaluateAutoBotEveryTickOutcome('DIGITOVER', 3, undefined, 3).won, false);

  assert.equal(evaluateAutoBotEveryTickOutcome('DIGITUNDER', 5, undefined, 4).won, true);
  assert.equal(evaluateAutoBotEveryTickOutcome('DIGITUNDER', 5, undefined, 5).won, false);

  assert.equal(evaluateAutoBotEveryTickOutcome('DUAL_OU', 5, 4, 6).won, true);
  assert.equal(evaluateAutoBotEveryTickOutcome('DUAL_OU', 5, 4, 3).won, true);
  assert.equal(evaluateAutoBotEveryTickOutcome('DUAL_OU', 5, 4, 4).won, false);
  assert.equal(evaluateAutoBotEveryTickOutcome('DUAL_OU', 5, 4, 5).won, false);
});

test('computeNextEveryTickMartingaleStake scales on loss, resets on win, and honors cap', () => {
  assert.deepEqual(
    computeNextEveryTickMartingaleStake({
      currentStake: 1,
      baseStake: 1,
      won: false,
      martingaleMultiplier: 2.1,
    }),
    { nextStake: 2.1, capped: false }
  );

  assert.deepEqual(
    computeNextEveryTickMartingaleStake({
      currentStake: 2.1,
      baseStake: 1,
      won: true,
      martingaleMultiplier: 2.1,
    }),
    { nextStake: 1, capped: false }
  );

  assert.deepEqual(
    computeNextEveryTickMartingaleStake({
      currentStake: 5000,
      baseStake: 1,
      won: false,
      martingaleMultiplier: 2,
      maxStake: 9130,
    }),
    { nextStake: 1, capped: true }
  );
});

test('reconcileEveryTickSettlement preserves Martingale on stale base wins and escalates accurately', () => {
  // Stale base-stake (gen 0) win must NOT erase active gen 1 ($2.80) recovery
  const staleWin = reconcileEveryTickSettlement({
    won: true,
    tradeStep: 0,
    tradeMartGen: 0,
    currentStep: 1,
    currentGen: 1,
    currentStake: 2.8,
    baseStake: 0.35,
    consecLosses: 1,
    martingaleMultiplier: 8,
    hasDispatchedCurrentGen: false,
  });
  assert.equal(staleWin.action, 'ignore_stale_win');
  assert.equal(staleWin.nextStep, 1);
  assert.equal(staleWin.nextStake, 2.8);
  assert.equal(staleWin.shouldClearRecoveryLocks, false);

  // Genuine active recovery win (gen 1, step 1) resets cleanly to $0.35
  const recoveryWin = reconcileEveryTickSettlement({
    won: true,
    tradeStep: 1,
    tradeMartGen: 1,
    currentStep: 1,
    currentGen: 1,
    currentStake: 2.8,
    baseStake: 0.35,
    consecLosses: 1,
    martingaleMultiplier: 8,
    hasDispatchedCurrentGen: true,
  });
  assert.equal(recoveryWin.action, 'reset_to_base');
  assert.equal(recoveryWin.nextStep, 0);
  assert.equal(recoveryWin.nextGen, 2);
  assert.equal(recoveryWin.nextStake, 0.35);
  assert.equal(recoveryWin.shouldClearRecoveryLocks, true);

  // False-alarm immediate tick loss reverted if actual Deriv settlement won before gen 1 was dispatched
  const falseAlarmRevert = reconcileEveryTickSettlement({
    won: true,
    tradeStep: 0,
    tradeMartGen: 0,
    escalatedToGen: 1,
    currentStep: 1,
    currentGen: 1,
    currentStake: 2.8,
    baseStake: 0.35,
    consecLosses: 1,
    martingaleMultiplier: 8,
    hasDispatchedCurrentGen: false,
  });
  assert.equal(falseAlarmRevert.action, 'reset_to_base');
  assert.equal(falseAlarmRevert.nextStake, 0.35);

  // Concurrent gen 0 loss arriving after gen 1 is already armed must not skip step 1 ($2.80 -> $22.40)
  const concurrentLoss = reconcileEveryTickSettlement({
    won: false,
    tradeStep: 0,
    tradeMartGen: 0,
    currentStep: 1,
    currentGen: 1,
    currentStake: 2.8,
    baseStake: 0.35,
    consecLosses: 1,
    martingaleMultiplier: 8,
    hasDispatchedCurrentGen: false,
  });
  assert.equal(concurrentLoss.action, 'concurrent_loss_recorded');
  assert.equal(concurrentLoss.nextStep, 1);
  assert.equal(concurrentLoss.nextStake, 2.8);

  // Recovery gen 1 ($2.80) loss escalates cleanly to step 2 ($22.40)
  const recoveryLoss = reconcileEveryTickSettlement({
    won: false,
    tradeStep: 1,
    tradeMartGen: 1,
    currentStep: 1,
    currentGen: 1,
    currentStake: 2.8,
    baseStake: 0.35,
    consecLosses: 1,
    martingaleMultiplier: 8,
    hasDispatchedCurrentGen: true,
  });
  assert.equal(recoveryLoss.action, 'escalate');
  assert.equal(recoveryLoss.nextStep, 2);
  assert.equal(recoveryLoss.nextGen, 2);
  assert.equal(recoveryLoss.nextStake, 22.4);

  assert.equal(
    shouldSerializeEveryTickRecovery({
      everyTickStep: 1,
      martingaleMultiplier: 8,
      isRecoveryStreakModeEnabled: false,
      inFlightMartGen: 1,
      currentMartGen: 1,
    }),
    true
  );
  assert.equal(
    shouldSerializeEveryTickRecovery({
      everyTickStep: 0,
      martingaleMultiplier: 8,
      isRecoveryStreakModeEnabled: false,
      inFlightMartGen: null,
      currentMartGen: 0,
    }),
    false
  );
});

test('CloudBotsManager dispatches strictly 1-by-1 1-tick trades, applies Martingale on loss, and resets on settled win', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{
    symbol: string;
    contractType: string;
    stake: number;
    duration?: number;
    everyTick?: boolean;
    forceDirectBuy?: boolean;
    martingaleStep?: number;
  }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => false,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        contractType: params.contractType,
        stake: params.stake,
        duration: params.duration,
        everyTick: params.everyTick,
        forceDirectBuy: params.forceDirectBuy,
        martingaleStep: params.martingaleStep,
      });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  // Prevent real WS attempts and disk writes during unit test
  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  const accState = mgr.updateAutoBotConfig({
    contractType: 'accumulator',
    tradeOnEveryTick: true,
    checkedMarkets: ['R_50'],
  });
  assert.equal(accState.tradeOnEveryTick, false);

  const started = mgr.startAutoBot({
    contractType: 'digitdiff',
    targetDigit: 4,
    streakMode: 'consecutive',
    streakThreshold: 1,
    tradeDuration: 5,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: true,
    alternateMarketRecovery: false,
    checkedMarkets: ['R_50'],
    stake: 1,
    martingale: 2,
    takeProfit: 1.5,
    stopLoss: 20,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: false,
  });
  assert.equal(started.tradeOnEveryTick, true);

  // Tick 1: digit 4 triggers DIGITDIFF (target 4) -> opens Trade #1 with duration 1t, stake 1, M0
  (mgr as any).onAutoBotTick('R_50', 100.0004, 4, 4, [4], [100.0004]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].duration, 1);
  assert.equal(calls[0].everyTick, true);
  assert.equal(calls[0].forceDirectBuy, true);
  assert.equal(calls[0].stake, 1);
  assert.equal(calls[0].martingaleStep, 0);

  // Tick 2: arrives BEFORE Trade #1 settles -> MUST wait (strictly 1-by-1, never opens a 2nd contract)
  (mgr as any).onAutoBotTick('R_50', 100.0004, 4, 4, [4, 4], [100.0004, 100.0004]);
  assert.equal(calls.length, 1);
  assert.equal(mgr.getSnapshot().autobot.currentStake, 1);

  // Settle Trade #1 as loss (-1): escalates stake to 2 (M1)
  pendingResolvers[0]({ won: false, profit: -1 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 2);
  assert.equal(mgr.getSnapshot().autobot.losses, 1);

  // Tick 3: next tick dispatches Trade #2 (M1, $2)
  (mgr as any).onAutoBotTick('R_50', 100.0007, 7, 4, [4, 4, 7], [100.0004, 100.0004, 100.0007]);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].stake, 2);
  assert.equal(calls[1].martingaleStep, 1);

  // Tick 4: arrives while Trade #2 ($2 recovery) is still in flight -> must NOT fire duplicate $2 trade
  (mgr as any).onAutoBotTick('R_50', 100.0004, 4, 4, [4, 4, 7, 4], [100.0004, 100.0004, 100.0007, 100.0004]);
  assert.equal(mgr.getSnapshot().autobot.currentStake, 2);
  assert.equal(calls.length, 2);

  // Settle Trade #2 as big win (+3.0) -> resets stake to 1, session profit +2.0 >= TP 1.5 -> AutoBot stops cleanly
  pendingResolvers[1]({ won: true, profit: 3.0 });
  await new Promise((r) => setTimeout(r, 15));
  const finalSnap = mgr.getSnapshot().autobot;
  assert.equal(finalSnap.running, false);
  assert.equal(finalSnap.sessionProfit, 2.0);
  assert.equal(finalSnap.wins, 1);
  assert.equal(finalSnap.currentStake, 1);

  mgr.stopAutoBot();
});

test('CloudBotsManager never opens 2 or 3 contracts simultaneously across multiple markets and steps M1 -> M2 -> Win 1-by-1', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{ symbol: string; stake: number; martingaleStep?: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => false,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        stake: params.stake,
        martingaleStep: params.martingaleStep,
      });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'over_under',
    streakMode: 'consecutive',
    streakThreshold: 1,
    targetDigit: 1,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: false,
    alternateMarketRecovery: false,
    checkedMarkets: ['1HZ90V', '1HZ25V', 'RDBEAR'],
    stake: 0.35,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: false,
  });

  // Signals fire on ALL 3 markets back-to-back: MUST open ONLY 1 contract (1HZ90V), ignoring 1HZ25V and RDBEAR while active!
  (mgr as any).onAutoBotTick('1HZ90V', 100.0, 0, 2, [0], [100.0]);
  (mgr as any).onAutoBotTick('1HZ25V', 200.1, 1, 2, [1], [200.1]);
  (mgr as any).onAutoBotTick('RDBEAR', 300.0, 0, 2, [0], [300.0]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].symbol, '1HZ90V');
  assert.equal(calls[0].stake, 0.35);

  // Market 1 (1HZ90V) settles as LOSS (-0.35) -> Martingale escalates to 2.80 (M1)
  pendingResolvers[0]({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 2.8);

  // Next triggered ticks across multiple markets dispatch ONLY 1 recovery trade (2.80 USD M1)
  (mgr as any).onAutoBotTick('1HZ25V', 200.0, 0, 2, [1, 0], [200.1, 200.0]);
  (mgr as any).onAutoBotTick('RDBEAR', 300.1, 1, 2, [0, 1], [300.0, 300.1]);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].symbol, '1HZ25V');
  assert.equal(calls[1].stake, 2.8);
  assert.equal(calls[1].martingaleStep, 1);

  // If M1 (2.80) settles as LOSS (-2.80), stake escalates cleanly to 22.40 (M2)
  pendingResolvers[1]({ won: false, profit: -2.8 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 22.4);

  // Next triggered tick dispatches ONLY 1 M2 contract at 22.40 USD
  (mgr as any).onAutoBotTick('1HZ90V', 100.1, 1, 2, [0, 1], [100.0, 100.1]);
  (mgr as any).onAutoBotTick('RDBEAR', 300.0, 0, 2, [0, 1, 0], [300.0, 300.1, 300.0]);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].symbol, '1HZ90V');
  assert.equal(calls[2].stake, 22.4);
  assert.equal(calls[2].martingaleStep, 2);

  // Once M2 (22.40) settles as WIN (+5.20), stake resets cleanly back to 0.35 (M0)
  pendingResolvers[2]({ won: true, profit: 5.2 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 0.35);

  mgr.stopAutoBot();
});

test('CloudBotsManager locks recovery market on Deriv loss and blocks other markets until 1-by-1 recovery wins', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{ symbol: string; stake: number; martingaleStep?: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => false,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        stake: params.stake,
        martingaleStep: params.martingaleStep,
      });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'over_under',
    streakMode: 'consecutive',
    streakThreshold: 1,
    targetDigit: 1,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: true,
    alternateMarketRecovery: false,
    checkedMarkets: ['1HZ90V', '1HZ25V'],
    stake: 0.35,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: false,
  });

  // Market A opens 0.35; Market B signal while Market A is open is blocked (1-by-1)
  (mgr as any).onAutoBotTick('1HZ90V', 100.1, 1, 2, [1], [100.1]);
  (mgr as any).onAutoBotTick('1HZ25V', 200.1, 1, 2, [1], [200.1]);
  assert.equal(calls.length, 1);

  // Market A settles as LOSS -> locks 1HZ90V, escalates stake to 2.80 (M1), and IMMEDIATELY dispatches M1 without waiting for a new tick!
  pendingResolvers[0]({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 2.8);
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedMarket, '1HZ90V');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].symbol, '1HZ90V');
  assert.equal(calls[1].stake, 2.8);
  assert.equal(calls[1].martingaleStep, 1);

  // Market B tick must NOT trade while locked / recovering on 1HZ90V
  (mgr as any).onAutoBotTick('1HZ25V', 200.0, 0, 2, [1, 0], [200.1, 200.0]);
  assert.equal(calls.length, 2);

  mgr.stopAutoBot();
});

test('CloudBotsManager evicts stalled >22s 1t recovery slot, ignores orphaned settlement, and resumes trading', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{ symbol: string; stake: number; martingaleStep?: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => false,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        stake: params.stake,
        martingaleStep: params.martingaleStep,
      });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'over_under',
    streakMode: 'consecutive',
    streakThreshold: 1,
    targetDigit: 1,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: false,
    alternateMarketRecovery: false,
    checkedMarkets: ['1HZ90V', '1HZ25V'],
    stake: 0.35,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: false,
  });

  // Base trade #1 opens and settles as LOSS -> arms M1 (2.80)
  (mgr as any).onAutoBotTick('1HZ90V', 100.1, 1, 2, [1], [100.1]);
  assert.equal(calls.length, 1);
  pendingResolvers[0]({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 2.8);

  // Recovery M1 (#2) dispatches and HANGS (never settles)
  (mgr as any).onAutoBotTick('1HZ25V', 200.0, 0, 2, [0], [200.0]);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].stake, 2.8);

  // While hung <22s, another signal is serialized
  (mgr as any).onAutoBotTick('1HZ90V', 100.0, 0, 2, [1, 0], [100.1, 100.0]);
  assert.equal(calls.length, 2);

  // Backdate the in-flight timestamp (>22s stale) to simulate hung Deriv WS call
  const staleAt = Date.now() - 25_000;
  for (const k of (mgr as any).autoBotInFlightRealMap.keys()) {
    (mgr as any).autoBotInFlightRealMap.set(k, staleAt);
  }
  (mgr as any).autoBotInFlightMartGenAt = staleAt;

  // Next signal automatically evicts the hung lock and dispatches retry M1 at 2.80
  (mgr as any).onAutoBotTick('1HZ90V', 100.1, 1, 2, [1, 0, 1], [100.1, 100.0, 100.1]);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].stake, 2.8);
  assert.equal(calls[2].martingaleStep, 1);

  // Late orphaned resolution of the hung trade (#2) arrives as a loss — MUST be ignored safely!
  pendingResolvers[1]({ won: false, profit: -2.8 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 2.8);
  assert.equal(mgr.getSnapshot().autobot.losses, 1);

  // Genuine retry M1 (#3) wins (+0.65) -> resets stake back to 0.35
  pendingResolvers[2]({ won: true, profit: 0.65 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 0.35);
  assert.equal(mgr.getSnapshot().autobot.wins, 1);

  mgr.stopAutoBot();
});

test('CloudBotsManager clears lockedVirtualMarket when virtualAfterRealLoss switches back to virtual after real loss', async (t) => {
  const pendingResolvers: Array<{ isVirtual?: boolean; resolve: (res: { won: boolean; profit: number }) => void }> = [];
  const calls: Array<{ symbol: string; isVirtual?: boolean; stake: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => true,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        isVirtual: params.isVirtual,
        stake: params.stake,
      });
      return new Promise((resolve) => {
        pendingResolvers.push({ isVirtual: params.isVirtual, resolve });
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'over_under',
    streakMode: 'consecutive',
    streakThreshold: 1,
    targetDigit: 1,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: false,
    alternateMarketRecovery: false,
    checkedMarkets: ['1HZ90V', '1HZ25V'],
    stake: 0.35,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: true,
    virtualLossThreshold: 1,
    virtualAfterRealLoss: true,
  });

  // 1. Initial real trade on 1HZ90V loses -> switches to virtual mode
  (mgr as any).onAutoBotTick('1HZ90V', 100.0, 0, 2, [0], [100.0]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].isVirtual, false);
  pendingResolvers[0].resolve({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.isCurrentTradeReal, false);

  // 2. Virtual trade on 1HZ90V loses -> locks virtual market to 1HZ90V and arms real
  (mgr as any).onAutoBotTick('1HZ90V', 100.1, 1, 2, [0, 1], [100.0, 100.1]);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].isVirtual, true);
  pendingResolvers[1].resolve({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.lockedVirtualMarket, '1HZ90V');
  assert.equal(mgr.getSnapshot().autobot.isCurrentTradeReal, true);

  // 3. Real recovery trade on 1HZ90V ALSO loses -> must switch back to virtual AND clear lockedVirtualMarket
  (mgr as any).onAutoBotTick('1HZ90V', 100.0, 0, 2, [0, 1, 0], [100.0, 100.1, 100.0]);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].isVirtual, false);
  assert.equal(calls[2].stake, 2.8);
  pendingResolvers[2].resolve({ won: false, profit: -2.8 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.isCurrentTradeReal, false);
  assert.equal(mgr.getSnapshot().autobot.lockedVirtualMarket, null);

  // 4. Signal on OTHER market (1HZ25V) MUST NOT be blocked by stale 1HZ90V virtual lock
  (mgr as any).onAutoBotTick('1HZ25V', 200.1, 1, 2, [1], [200.1]);
  assert.equal(calls.length, 4);
  assert.equal(calls[3].symbol, '1HZ25V');
  assert.equal(calls[3].isVirtual, true);

  mgr.stopAutoBot();
});

test('CloudBotsManager resets exhausted lostPatterns instead of deadlocking in patternRecoveryMode', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{ symbol: string; stake: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => false,
    executeAutoBotTrade: (params) => {
      calls.push({ symbol: params.symbol, stake: params.stake });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'digitdiff',
    targetDigit: 6,
    streakMode: 'pattern',
    customPattern: '686',
    patternOuSwitchEnabled: false,
    patternRecoveryMode: true,
    patternSmartMode: false,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: false,
    alternateMarketRecovery: false,
    checkedMarkets: ['R_50'],
    stake: 0.35,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: false,
  });

  // First '686' match fires and settles as loss -> '686' added to lostPatterns
  (mgr as any).onAutoBotTick('R_50', 100.6, 6, 4, [6, 8, 6], [100.6, 100.8, 100.6]);
  assert.equal(calls.length, 1);
  pendingResolvers[0]({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(mgr.getSnapshot().autobot.lostPatterns, ['686']);

  // Second '686' match arrives: because '686' is the ONLY configured pattern, it must NOT deadlock!
  (mgr as any).onAutoBotTick('R_50', 100.6, 6, 4, [6, 8, 6, 8, 6], [100.6, 100.8, 100.6, 100.8, 100.6]);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].stake, 2.8);

  mgr.stopAutoBot();
});

test('CloudBotsManager never wipes Martingale on stale win guard and serializes pattern recovery 1-by-1 across markets', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{ symbol: string; stake: number; martingaleStep?: number }> = [];

  // Unit guard on reconcileEveryTickSettlement when hasConfirmedDerivLoss is true
  const blockedRevert = reconcileEveryTickSettlement({
    won: true,
    tradeStep: 0,
    tradeMartGen: 0,
    escalatedToGen: 1,
    currentStep: 1,
    currentGen: 1,
    currentStake: 2.8,
    baseStake: 0.35,
    consecLosses: 2,
    martingaleMultiplier: 8,
    hasDispatchedCurrentGen: false,
    hasConfirmedDerivLoss: true,
  });
  assert.equal(blockedRevert.action, 'ignore_stale_win');
  assert.equal(blockedRevert.nextStep, 1);
  assert.equal(blockedRevert.nextStake, 2.8);

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => false,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        stake: params.stake,
        martingaleStep: params.martingaleStep,
      });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'digitdiff',
    targetDigit: 4,
    streakMode: 'pattern',
    customPattern: '34',
    patternSmartMode: false,
    patternRecoveryMode: false,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: false,
    alternateMarketRecovery: false,
    checkedMarkets: ['1HZ25V', '1HZ90V'],
    stake: 0.35,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: false,
  });

  // 1HZ25V and 1HZ90V both match '34' -> strictly ONLY Trade A ($0.35) opens!
  (mgr as any).onAutoBotTick('1HZ25V', 100.34, 4, 2, [3, 4], [100.3, 100.4]);
  (mgr as any).onAutoBotTick('1HZ90V', 200.34, 4, 2, [3, 4], [200.3, 200.4]);
  assert.equal(calls.length, 1);

  // Next tick on 1HZ25V is 4 BEFORE Deriv settles -> stake stays 0.35 (no speculative false-alarm escalation)
  (mgr as any).onAutoBotTick('1HZ25V', 100.44, 4, 2, [3, 4, 4], [100.3, 100.4, 100.4]);
  assert.equal(calls.length, 1);
  assert.equal(mgr.getSnapshot().autobot.currentStake, 0.35);

  // Trade A (1HZ25V) settles on Deriv as WIN (+0.03)
  pendingResolvers[0]({ won: true, profit: 0.03 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 0.35);

  // Trade B (1HZ90V) opens 1-by-1 and settles on Deriv as LOSS (-0.35) -> escalates stake to $2.80
  (mgr as any).onAutoBotTick('1HZ90V', 200.34, 4, 2, [3, 4, 3, 4], [200.3, 200.4, 200.3, 200.4]);
  assert.equal(calls.length, 2);
  pendingResolvers[1]({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 2.8);

  // Next '34' signal dispatches M1 at $2.80!
  (mgr as any).onAutoBotTick('1HZ25V', 100.34, 4, 2, [3, 4, 4, 3, 4], [100.3, 100.4, 100.4, 100.3, 100.4]);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].stake, 2.8);
  assert.equal(calls[2].martingaleStep, 1);

  mgr.stopAutoBot();
});

test('CloudBotsManager keeps Martingale recovery REAL (not reverting to $0.35 virtual) when useVirtualLoss=true and virtualAfterRealLoss=false', async (t) => {
  const pendingResolvers: Array<{ isVirtual?: boolean; resolve: (res: { won: boolean; profit: number }) => void }> = [];
  const calls: Array<{ symbol: string; isVirtual?: boolean; stake: number; martingaleStep?: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => true,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        isVirtual: params.isVirtual,
        stake: params.stake,
        martingaleStep: params.martingaleStep,
      });
      return new Promise((resolve) => {
        pendingResolvers.push({ isVirtual: params.isVirtual, resolve });
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'over_under',
    streakMode: 'consecutive',
    streakThreshold: 1,
    targetDigit: 1,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: false,
    alternateMarketRecovery: false,
    checkedMarkets: ['1HZ90V', '1HZ25V'],
    stake: 0.35,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: true,
    virtualLossThreshold: 1,
    virtualAfterRealLoss: false,
  });

  // 1. Virtual trade #1 loses -> arms Real trade AND dispatches Real $0.35 immediately with zero delay
  (mgr as any).onAutoBotTick('1HZ90V', 100.1, 1, 2, [1], [100.1]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].isVirtual, true);
  pendingResolvers[0].resolve({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.isCurrentTradeReal, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].isVirtual, false);
  assert.equal(calls[1].stake, 0.35);

  // 2. Real $0.35 trade loses on Deriv -> must keep isCurrentTradeReal=true and escalate to $2.80!
  pendingResolvers[1].resolve({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 2.8);
  assert.equal(mgr.getSnapshot().autobot.isCurrentTradeReal, true);

  // 3. Next signal MUST fire a REAL $2.80 (M1) trade — NOT revert to a $0.35 virtual trade!
  (mgr as any).onAutoBotTick('1HZ25V', 200.0, 0, 2, [0], [200.0]);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].isVirtual, false);
  assert.equal(calls[2].stake, 2.8);
  assert.equal(calls[2].martingaleStep, 1);

  // 4. Once M1 wins (+0.65), stake resets to 0.35 and Virtual Loss Filter resumes virtual hunting
  pendingResolvers[2].resolve({ won: true, profit: 0.65 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.currentStake, 0.35);
  assert.equal(mgr.getSnapshot().autobot.isCurrentTradeReal, false);

  mgr.stopAutoBot();
});

test('CloudBotsManager locks and recovers on the last lost digit when targetDigit=-1 (All Digits Differ Streak) and continuousTradingOnLoss=true in 1t mode', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{ symbol: string; prediction: number; stake: number; martingaleStep?: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => false,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        prediction: params.prediction,
        stake: params.stake,
        martingaleStep: params.martingaleStep,
      });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'digitdiff',
    targetDigit: -1,
    streakMode: 'consecutive',
    streakThreshold: 2,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: true,
    alternateMarketRecovery: false,
    checkedMarkets: ['1HZ25V', '1HZ90V'],
    stake: 0.35,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: false,
  });

  // History makes digit 0 the coldest digit while trailing [7, 7] triggers streakThreshold=2
  const hist1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5, 6, 8, 9, 7, 7];
  (mgr as any).onAutoBotTick('1HZ25V', 100.7, 7, 2, hist1, hist1.map((_, i) => 100 + i));
  assert.equal(calls.length, 1);
  const firstLostDigit = calls[0].prediction;
  assert.equal(calls[0].symbol, '1HZ25V');
  assert.equal(calls[0].stake, 0.35);

  // While Trade #1 is open, signal on 1HZ90V must NOT open a 2nd concurrent contract
  (mgr as any).onAutoBotTick('1HZ90V', 200.7, 7, 2, hist1, hist1.map((_, i) => 200 + i));
  assert.equal(calls.length, 1);

  // Shift tick history on 1HZ25V before settling loss so coldDigit changes completely
  const hist2 = [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, firstLostDigit, firstLostDigit];
  (mgr as any).digitHistories.set('1HZ25V', hist2);
  (mgr as any).latestTickMeta.set('1HZ25V', {
    price: 100 + firstLostDigit * 0.01,
    digit: firstLostDigit,
    decimals: 2,
  });

  // Settle Trade #1 as loss -> locks market to 1HZ25V & digit to firstLostDigit AND immediately dispatches M1 on firstLostDigit!
  pendingResolvers[0]({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedMarket, '1HZ25V');
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedDigit, firstLostDigit);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].symbol, '1HZ25V');
  assert.equal(calls[1].prediction, firstLostDigit);
  assert.equal(calls[1].stake, 2.8);
  assert.equal(calls[1].martingaleStep, 1);

  // Other market ticks must be ignored while locked on 1HZ25V
  (mgr as any).onAutoBotTick('1HZ90V', 200.7, 7, 2, hist1, hist1.map((_, i) => 200 + i));
  assert.equal(calls.length, 2);

  // Recovery win on 1HZ25V unlocks both market and digit and resets stake
  pendingResolvers[1]({ won: true, profit: 0.27 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedMarket, null);
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedDigit, null);
  assert.equal(mgr.getSnapshot().autobot.currentStake, 0.35);

  mgr.stopAutoBot();
});

test('CloudBotsManager locks and recovers on the last lost digit when targetDigit=-1 and continuousTradingOnLoss=true in standard queue mode', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{ symbol: string; prediction: number; stake: number; martingaleStep?: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => false,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        prediction: params.prediction,
        stake: params.stake,
        martingaleStep: params.martingaleStep,
      });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'digitdiff',
    targetDigit: -1,
    streakMode: 'consecutive',
    streakThreshold: 2,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: false,
    isContinuousTrading: false,
    continuousTradingOnLoss: true,
    alternateMarketRecovery: false,
    checkedMarkets: ['1HZ25V'],
    stake: 1,
    martingale: 2,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: false,
  });

  const hist1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5, 6, 8, 9, 7, 7];
  (mgr as any).onAutoBotTick('1HZ25V', 100.7, 7, 2, hist1, hist1.map((_, i) => 100 + i));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls.length, 1);
  const firstLostDigit = calls[0].prediction;

  // Update tick history before resolving loss so coldDigit changes completely (make firstLostDigit frequent and 9 absent)
  const shiftedHist = [
    firstLostDigit,
    firstLostDigit,
    firstLostDigit,
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    firstLostDigit,
    firstLostDigit,
  ];
  (mgr as any).digitHistories.set('1HZ25V', shiftedHist);
  (mgr as any).latestTickMeta.set('1HZ25V', { price: 100.1, digit: firstLostDigit, decimals: 2 });

  // Trade #1 loses -> retriggerAutoBotFast immediately fires recovery trade using locked firstLostDigit (NOT new coldDigit 9!)
  pendingResolvers[0]({ won: false, profit: -1 });
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedDigit, firstLostDigit);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].prediction, firstLostDigit);
  assert.equal(calls[1].stake, 2);
  assert.equal(calls[1].martingaleStep, 1);

  // Trade #2 wins -> unlocks digit & resets stake
  pendingResolvers[1]({ won: true, profit: 0.19 });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedMarket, null);
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedDigit, null);
  assert.equal(mgr.getSnapshot().autobot.currentStake, 1);

  mgr.stopAutoBot();
});

test('CloudBotsManager does NOT lock onto the last lost digit when recoverOnLastLostDigit=false (switches digit by strategy on recovery)', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{ symbol: string; prediction: number; stake: number; martingaleStep?: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => false,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        prediction: params.prediction,
        stake: params.stake,
        martingaleStep: params.martingaleStep,
      });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'digitdiff',
    targetDigit: -1,
    streakMode: 'consecutive',
    streakThreshold: 2,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: true,
    recoverOnLastLostDigit: false,
    alternateMarketRecovery: false,
    checkedMarkets: ['1HZ25V'],
    stake: 0.35,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: false,
  });

  // History makes digit 0 the coldest digit while trailing [7, 7] triggers streakThreshold=2
  const hist1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5, 6, 8, 9, 7, 7];
  (mgr as any).onAutoBotTick('1HZ25V', 100.7, 7, 2, hist1, hist1.map((_, i) => 100 + i));
  assert.equal(calls.length, 1);
  const firstLostDigit = calls[0].prediction;
  assert.equal(firstLostDigit, 0);

  // Shift tick history before settling loss so digit 9 becomes the coldest digit (0 appears multiple times)
  const hist2 = [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4, 5, 6, 7, 7];
  (mgr as any).digitHistories.set('1HZ25V', hist2);
  (mgr as any).latestTickMeta.set('1HZ25V', { price: 100.7, digit: 7, decimals: 2 });

  // Loss locks market to 1HZ25V, keeps continuousLossLockedDigit=null, and recovers using new coldest digit (9)
  pendingResolvers[0]({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedMarket, '1HZ25V');
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedDigit, null);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].symbol, '1HZ25V');
  assert.equal(calls[1].prediction, 9);
  assert.equal(calls[1].stake, 2.8);
  assert.equal(calls[1].martingaleStep, 1);

  pendingResolvers[1]({ won: true, profit: 0.27 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedMarket, null);
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedDigit, null);

  mgr.stopAutoBot();
});

test('CloudBotsManager executes strictly 1-by-1 across 3 simultaneous Analysis Signal Bridge markets (both Virtual and Real)', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{ symbol: string; isVirtual?: boolean; stake: number; martingaleStep?: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => true,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        isVirtual: params.isVirtual,
        stake: params.stake,
        martingaleStep: params.martingaleStep,
      });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => true,
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'over_under',
    streakMode: 'analysis_tool',
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: false,
    alternateMarketRecovery: false,
    checkedMarkets: ['1HZ100V', '1HZ50V', 'R_10'],
    stake: 1.02,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: true,
    virtualLossThreshold: 1,
    virtualAfterRealLoss: false,
  });

  const sigHist = Array.from({ length: 20 }, (_, i) => i % 2); // heavy <= 1 digits so Analysis Bridge triggers every tick
  const sigPrices = sigHist.map((_, i) => 100 + i * 0.01);

  // Simultaneous ticks across all 3 markets during Virtual mode: ONLY 1 virtual contract opens
  (mgr as any).onAutoBotTick('1HZ100V', 100.01, 1, 2, sigHist, sigPrices);
  (mgr as any).onAutoBotTick('1HZ50V', 200.01, 1, 2, sigHist, sigPrices);
  (mgr as any).onAutoBotTick('R_10', 300.01, 1, 2, sigHist, sigPrices);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].symbol, '1HZ100V');
  assert.equal(calls[0].isVirtual, true);

  // Settle virtual #1 as LOSS -> arms Real mode on 1HZ100V
  pendingResolvers[0]({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));

  // Simultaneous ticks across all 3 markets in Real mode: ONLY 1 real contract opens ($1.02)
  (mgr as any).onAutoBotTick('1HZ50V', 200.01, 1, 2, sigHist, sigPrices);
  (mgr as any).onAutoBotTick('1HZ100V', 100.01, 1, 2, sigHist, sigPrices);
  (mgr as any).onAutoBotTick('R_10', 300.01, 1, 2, sigHist, sigPrices);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].symbol, '1HZ100V');
  assert.equal(calls[1].isVirtual, false);
  assert.equal(calls[1].stake, 1.02);

  // While Real #1 is in flight, ticks on 1HZ50V & R_10 still open ZERO extra contracts
  (mgr as any).onAutoBotTick('1HZ50V', 200.0, 0, 2, sigHist, sigPrices);
  (mgr as any).onAutoBotTick('R_10', 300.0, 0, 2, sigHist, sigPrices);
  assert.equal(calls.length, 2);

  // Settle Real #1 as LOSS -> next triggered tick opens 1 Martingale M1 contract ($8.16)
  pendingResolvers[1]({ won: false, profit: -1.02 });
  await new Promise((r) => setTimeout(r, 15));

  (mgr as any).onAutoBotTick('1HZ50V', 200.01, 1, 2, sigHist, sigPrices);
  (mgr as any).onAutoBotTick('R_10', 300.01, 1, 2, sigHist, sigPrices);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].symbol, '1HZ50V');
  assert.equal(calls[2].isVirtual, false);
  assert.equal(calls[2].stake, 8.16);
  assert.equal(calls[2].martingaleStep, 1);

  mgr.stopAutoBot();
});

test('CloudBotsManager triggers recovery with zero tick-wait delay after loss when tradeOnEveryTick=true and continuousTradingOnLoss=true', async (t) => {
  const pendingResolvers: Array<(res: { won: boolean; profit: number }) => void> = [];
  const calls: Array<{ symbol: string; stake: number; martingaleStep?: number; ts: number }> = [];

  const mgr = new CloudBotsManager({
    isAccountConnected: () => true,
    ensureAccountConnected: async () => true,
    getAccountBalance: () => 500,
    getAccountCurrency: () => 'USD',
    hasVirtualToken: () => false,
    executeAutoBotTrade: (params) => {
      calls.push({
        symbol: params.symbol,
        stake: params.stake,
        martingaleStep: params.martingaleStep,
        ts: Date.now(),
      });
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    },
    emitCloudBots: () => {},
    addLog: () => {},
    isFastExecution: () => false, // Even when RunPanel Speed is Normal!
  });

  isolateTestManager(mgr);
  t.after(() => mgr.dispose());

  mgr.startAutoBot({
    contractType: 'digitdiff',
    targetDigit: 4,
    streakMode: 'consecutive',
    streakThreshold: 2,
    tradeDuration: 1,
    isRandomTicks: false,
    tradeOnEveryTick: true,
    isContinuousTrading: false,
    continuousTradingOnLoss: true,
    alternateMarketRecovery: false,
    checkedMarkets: ['R_50', '1HZ10V'],
    stake: 0.35,
    martingale: 8,
    takeProfit: 50,
    stopLoss: 100,
    runForever: false,
    isRunsLimitEnabled: false,
    autoRestartAfterTp: false,
    useVirtualLoss: false,
  });

  // Trigger initial trade on R_50 (consecutive [4, 4])
  (mgr as any).onAutoBotTick('R_50', 100.0004, 4, 4, [1, 2, 4, 4], [100.1, 100.2, 100.4, 100.4]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].stake, 0.35);

  // Settle Trade #1 as LOSS -> M1 ($2.80) MUST fire immediately via microtask WITHOUT waiting for any new tick!
  const settle1At = Date.now();
  pendingResolvers[0]({ won: false, profit: -0.35 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(calls.length, 2);
  assert.equal(calls[1].symbol, 'R_50');
  assert.equal(calls[1].stake, 2.8);
  assert.equal(calls[1].martingaleStep, 1);
  assert.ok(calls[1].ts - settle1At < 15, 'M1 recovery must dispatch immediately without waiting for next WS tick');

  // If M1 also loses -> M2 ($22.40) ALSO fires immediately without waiting for any new tick!
  const settle2At = Date.now();
  pendingResolvers[1]({ won: false, profit: -2.8 });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(calls.length, 3);
  assert.equal(calls[2].symbol, 'R_50');
  assert.equal(calls[2].stake, 22.4);
  assert.equal(calls[2].martingaleStep, 2);
  assert.ok(calls[2].ts - settle2At < 15, 'M2 recovery must dispatch immediately without waiting for next WS tick');

  // Once M2 wins -> unlocks and does NOT auto-fire a 4th trade without a fresh strategy signal
  pendingResolvers[2]({ won: true, profit: 2.15 });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls.length, 3);
  assert.equal(mgr.getSnapshot().autobot.continuousLossLockedMarket, null);
  assert.equal(mgr.getSnapshot().autobot.currentStake, 0.35);

  mgr.stopAutoBot();
});
