import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TPT_CONFIG } from './tptEngineLogic.ts';
import {
  evaluateTpTWatchdogHealth,
  resolveTpTPreferredConfigForRunPanel,
  sanitizePersistedTpTRuntime,
  shouldAutoResumeTpT,
  shouldClientPushSavedConfigOnMount,
} from './tptCloudState.ts';

test('sanitizePersistedTpTRuntime preserves Martingale streak, recovery state, and Dual Sync legs', () => {
  const cfg = {
    ...DEFAULT_TPT_CONFIG,
    symbol: '1HZ90V',
    tradingMode: 'single' as const,
    contractType: 'DIGITOVER' as const,
    stake: 0.5,
    useMartingale: true,
    martingaleValue: 3,
    recoveryEnabled: true,
    recoveryContractType: 'DIGITUNDER' as const,
    analysisEnabled: true,
  };

  const restored = sanitizePersistedTpTRuntime(
    {
      version: 1,
      savedAt: 1_700_000_000_000,
      configUpdatedAt: 1_699_999_999_000,
      isTrading: true,
      connectionSource: 'synced',
      userDisconnectedExplicitly: false,
      activeSymbol: '1HZ75V',
      totalProfitLoss: -4.0,
      totalStake: 4.5,
      totalPayout: 0.5,
      wins: 1,
      losses: 2,
      lastTradeResult: 'loss',
      consecutiveLosses: 2,
      currentStake: 0.5, // stale on disk -> should recompute 0.5 * 3^2 = 4.5
      activeContractType: 'DIGITUNDER',
      inRecovery: true,
      hybridIndex: 0,
      dualSyncLegLosses: [0, 0],
      dualSyncLegStakes: [0.5, 0.5],
      dispatchedCount: 3,
      stoppedReason: null,
      analysisTriggered: true,
      analysisStreak: 2,
      analysisPreviousQuote: 123.456,
      analysisLastDirection: 'RISE',
      tradeSeq: 3,
      tradeHistory: [],
      logs: [],
      openContracts: [],
    },
    cfg
  );

  assert.ok(restored);
  assert.equal(restored.isTrading, true);
  assert.equal(restored.activeSymbol, '1HZ75V');
  assert.equal(restored.consecutiveLosses, 2);
  assert.equal(restored.currentStake, 4.5);
  assert.equal(restored.inRecovery, true);
  assert.equal(restored.activeContractType, 'DIGITUNDER');
  assert.equal(restored.analysisTriggered, true);
  assert.equal(restored.wins, 1);
  assert.equal(restored.losses, 2);
});

test('sanitizePersistedTpTRuntime recomputes Dual Sync independent leg stakes', () => {
  const cfg = {
    ...DEFAULT_TPT_CONFIG,
    tradingMode: 'dual_sync' as const,
    stake: 0.5,
    useMartingale: true,
    martingaleValue: 2,
  };

  const restored = sanitizePersistedTpTRuntime(
    {
      isTrading: true,
      connectionSource: 'synced',
      dualSyncLegLosses: [2, 1],
    },
    cfg
  );

  assert.ok(restored);
  assert.deepEqual(restored.dualSyncLegStakes, [2, 1]);
  assert.equal(restored.currentStake, 3);
  assert.equal(restored.inRecovery, false);
});

test('shouldAutoResumeTpT respects TP/SL and explicit user stop/disconnect', () => {
  const cfg = { ...DEFAULT_TPT_CONFIG, takeProfit: 10, stopLoss: 20 };
  const base = sanitizePersistedTpTRuntime({ isTrading: true, totalProfitLoss: 5 }, cfg);
  assert.equal(shouldAutoResumeTpT(base, cfg), true);

  const tpHit = sanitizePersistedTpTRuntime({ isTrading: true, totalProfitLoss: 10 }, cfg);
  assert.equal(shouldAutoResumeTpT(tpHit, cfg), false);

  const slHit = sanitizePersistedTpTRuntime({ isTrading: true, totalProfitLoss: -20 }, cfg);
  assert.equal(shouldAutoResumeTpT(slHit, cfg), false);

  const disconnected = sanitizePersistedTpTRuntime(
    { isTrading: true, userDisconnectedExplicitly: true, totalProfitLoss: 1 },
    cfg
  );
  assert.equal(shouldAutoResumeTpT(disconnected, cfg), false);

  const stopped = sanitizePersistedTpTRuntime({ isTrading: false, totalProfitLoss: 1 }, cfg);
  assert.equal(shouldAutoResumeTpT(stopped, cfg), false);
});

test('evaluateTpTWatchdogHealth catches hung pendingDispatch, dropped sockets, and per-symbol tick stalls', () => {
  const now = 100_000;

  assert.equal(
    evaluateTpTWatchdogHealth({
      isTrading: true,
      now,
      activeSymbol: '1HZ90V',
      tradeSocketOpen: true,
      tickSocketOpen: true,
      tickStreamOpenedAt: 50_000,
      activeSymbolLastTickAt: 99_000,
      globalLastTickAt: 99_500,
      pendingDispatch: true,
      pendingDispatchStartedAt: 80_000, // >15s hung
      openContractsCount: 0,
      analysisTriggered: true,
      lastDispatchAttemptAt: 80_000,
      lastSettlementAt: 79_000,
    }),
    'recover_hung_dispatch'
  );

  assert.equal(
    evaluateTpTWatchdogHealth({
      isTrading: true,
      now,
      activeSymbol: '1HZ90V',
      tradeSocketOpen: false,
      tickSocketOpen: true,
      tickStreamOpenedAt: 50_000,
      activeSymbolLastTickAt: 99_000,
      globalLastTickAt: 99_500,
      pendingDispatch: false,
      pendingDispatchStartedAt: 0,
      openContractsCount: 0,
      analysisTriggered: true,
      lastDispatchAttemptAt: 99_000,
      lastSettlementAt: 99_000,
    }),
    'reconnect_trade'
  );

  // Market Switch bug: global ticks are fresh from another market, but activeSymbol stalled > 12s!
  assert.equal(
    evaluateTpTWatchdogHealth({
      isTrading: true,
      now,
      activeSymbol: '1HZ90V',
      tradeSocketOpen: true,
      tickSocketOpen: true,
      tickStreamOpenedAt: 50_000,
      activeSymbolLastTickAt: 85_000, // 15s stale on active 1s symbol
      globalLastTickAt: 99_800,
      pendingDispatch: false,
      pendingDispatchStartedAt: 0,
      openContractsCount: 0,
      analysisTriggered: true,
      lastDispatchAttemptAt: 85_000,
      lastSettlementAt: 85_000,
    }),
    'reconnect_ticks'
  );

  // Active symbol ticks fresh, idle for >5s -> nudge dispatch
  assert.equal(
    evaluateTpTWatchdogHealth({
      isTrading: true,
      now,
      activeSymbol: '1HZ90V',
      tradeSocketOpen: true,
      tickSocketOpen: true,
      tickStreamOpenedAt: 50_000,
      activeSymbolLastTickAt: 98_500,
      globalLastTickAt: 99_800,
      pendingDispatch: false,
      pendingDispatchStartedAt: 0,
      openContractsCount: 0,
      analysisTriggered: true,
      lastDispatchAttemptAt: 90_000,
      lastSettlementAt: 90_000,
    }),
    'nudge_dispatch'
  );
});

test('shouldClientPushSavedConfigOnMount prevents stale localStorage from overwriting newer cloud config', () => {
  // Cloud already has newer timestamp -> client must NOT push stale localStorage
  assert.equal(
    shouldClientPushSavedConfigOnMount({
      hasLocalSaved: true,
      localUpdatedAt: 1000,
      serverIsTrading: false,
      serverConfigUpdatedAt: 2000,
      serverHasSessionActivity: false,
    }),
    false
  );

  // Local edit made offline is strictly newer than server -> client pushes
  assert.equal(
    shouldClientPushSavedConfigOnMount({
      hasLocalSaved: true,
      localUpdatedAt: 3000,
      serverIsTrading: false,
      serverConfigUpdatedAt: 2000,
      serverHasSessionActivity: false,
    }),
    true
  );

  // Server is currently trading -> client never overwrites server config
  assert.equal(
    shouldClientPushSavedConfigOnMount({
      hasLocalSaved: true,
      localUpdatedAt: 9999,
      serverIsTrading: true,
      serverConfigUpdatedAt: 2000,
      serverHasSessionActivity: true,
    }),
    false
  );

  // RunPanel start prefers newer server cloud config when local is stale
  const preferred = resolveTpTPreferredConfigForRunPanel({
    serverConfig: { ...DEFAULT_TPT_CONFIG, stake: 2.5 },
    serverConfigUpdatedAt: 5000,
    localConfig: { ...DEFAULT_TPT_CONFIG, stake: 0.35 },
    localUpdatedAt: 1000,
    isTrading: false,
  });
  assert.equal(preferred.stake, 2.5);
});

test('sanitizePersistedTpTRuntime restores analysisLockedSymbol across restarts when all-markets triggered', () => {
  const cfg = {
    ...DEFAULT_TPT_CONFIG,
    symbol: 'R_100',
    analysisEnabled: true,
    analysisScanAllMarkets: true,
  };

  const restoredLocked = sanitizePersistedTpTRuntime(
    {
      isTrading: true,
      connectionSource: 'synced',
      activeSymbol: 'R_100',
      analysisTriggered: true,
      analysisLockedSymbol: '1HZ25V',
    },
    cfg
  );

  assert.ok(restoredLocked);
  assert.equal(restoredLocked.analysisLockedSymbol, '1HZ25V');
  assert.equal(restoredLocked.activeSymbol, '1HZ25V');

  const restoredNotTriggered = sanitizePersistedTpTRuntime(
    {
      isTrading: true,
      connectionSource: 'synced',
      activeSymbol: 'R_100',
      analysisTriggered: false,
      analysisLockedSymbol: '1HZ25V',
    },
    cfg
  );
  assert.ok(restoredNotTriggered);
  assert.equal(restoredNotTriggered.analysisLockedSymbol, null);
});

test('sanitizePersistedTpTRuntime & shouldAutoResumeTpT handle continuousLossLockedMarket and Auto Reset after TP', () => {
  const cfg = {
    ...DEFAULT_TPT_CONFIG,
    symbol: 'R_100',
    takeProfit: 10,
    stopLoss: 20,
    useMartingale: false,
    continuousRealOnLoss: true,
    martingaleValue: 2,
    stake: 1,
    autoRestartAfterTp: true,
    autoRestartMaxTp: 50,
  };

  // Continuous loss lock restores Martingale step and locked market even when useMartingale is false
  const restoredRecovery = sanitizePersistedTpTRuntime(
    {
      isTrading: true,
      connectionSource: 'synced',
      activeSymbol: 'R_100',
      continuousLossLockedMarket: '1HZ50V',
      consecutiveLosses: 2,
      totalProfitLoss: 10,
      cumulativeProfitLoss: 20,
    },
    cfg
  );
  assert.ok(restoredRecovery);
  assert.equal(restoredRecovery.continuousLossLockedMarket, '1HZ50V');
  assert.equal(restoredRecovery.activeSymbol, '1HZ50V');
  assert.equal(restoredRecovery.consecutiveLosses, 2);
  assert.equal(restoredRecovery.currentStake, 4);
  assert.equal(restoredRecovery.cumulativeProfitLoss, 20);
  // Below overall TP -> allowed to auto-resume
  assert.equal(shouldAutoResumeTpT(restoredRecovery, cfg), true);

  // At or above overall TP limit -> stops auto-resume
  const hitOverall = sanitizePersistedTpTRuntime(
    {
      isTrading: true,
      connectionSource: 'synced',
      totalProfitLoss: 10,
      cumulativeProfitLoss: 50,
    },
    cfg
  );
  assert.equal(shouldAutoResumeTpT(hitOverall, cfg), false);
});

test('sanitizePersistedTpTRuntime restores Virtual Mode counters, loss streak, and inRealPhase cleanly', () => {
  const cfg = {
    ...DEFAULT_TPT_CONFIG,
    virtualEnabled: true,
    virtualLossTarget: 3,
    contractType: 'ACCU' as const,
    stake: 1,
  };

  const virtualPhase = sanitizePersistedTpTRuntime(
    {
      isTrading: true,
      connectionSource: 'synced',
      virtualTrades: 4,
      virtualWins: 2,
      virtualLossesStreak: 2,
      inRealPhase: false,
      activeContractType: 'ACCU',
      openContracts: [
        {
          tradeId: 't1',
          contractId: 'c1',
          seq: 1,
          symbol: '1HZ10V',
          contractType: 'ACCU',
          stake: 1,
          potentialPayout: 1.5,
          openedAt: 1000,
          openedTickSeq: 1,
          isVirtual: true,
        },
      ],
    },
    cfg
  );

  assert.ok(virtualPhase);
  assert.equal(virtualPhase.virtualTrades, 4);
  assert.equal(virtualPhase.virtualWins, 2);
  assert.equal(virtualPhase.virtualLossesStreak, 2);
  assert.equal(virtualPhase.inRealPhase, false);
  assert.equal(virtualPhase.activeContractType, 'ACCU');
  assert.equal(virtualPhase.openContracts.length, 1);
  assert.equal(virtualPhase.openContracts[0].isVirtual, true);
});



