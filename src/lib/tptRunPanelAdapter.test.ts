import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../types.ts';
import { DEFAULT_TPT_CONFIG, type TpTSnapshot } from './tptEngineLogic.ts';
import {
  formatTpTContractLabel,
  mapTpTContractToTradeType,
  mapTpTSnapshotToRunPanelData,
} from './tptRunPanelAdapter.ts';

test('mapTpTContractToTradeType and formatTpTContractLabel map all TpT contract types cleanly', () => {
  assert.equal(mapTpTContractToTradeType('DIGITMATCH'), 'Match');
  assert.equal(mapTpTContractToTradeType('DIGITDIFF'), 'Differs');
  assert.equal(mapTpTContractToTradeType('DIGITOVER'), 'Over');
  assert.equal(mapTpTContractToTradeType('DIGITUNDER'), 'Under');
  assert.equal(mapTpTContractToTradeType('DIGITEVEN'), 'Even');
  assert.equal(mapTpTContractToTradeType('DIGITODD'), 'Odd');
  assert.equal(mapTpTContractToTradeType('CALL'), 'Rise');
  assert.equal(mapTpTContractToTradeType('PUT'), 'Fall');

  assert.equal(formatTpTContractLabel('DIGITOVER', 2), 'Over 2');
  assert.equal(formatTpTContractLabel('DIGITMATCH', 5), 'Match 5');
  assert.equal(formatTpTContractLabel('DIGITEVEN', 5), 'Even');
  assert.equal(formatTpTContractLabel('CALL'), 'Rise');
});

test('mapTpTSnapshotToRunPanelData transforms open/settled trades, stats, settings, and journal logs for RunPanel', () => {
  const snap: TpTSnapshot = {
    connected: true,
    connectionSource: 'synced',
    loginId: 'DOT92983022',
    accountType: 'DEMO',
    appId: '34SRQBBtI5nwEFQqmc3se',
    isVirtual: true,
    balance: 1000,
    currency: 'USD',
    isTrading: true,
    symbol: '1HZ90V',
    currentPrice: 26300.128,
    lastDigit: 8,
    totalProfitLoss: 0.48,
    totalStake: 1.35,
    totalPayout: 1.83,
    wins: 1,
    losses: 1,
    openContractsCount: 1,
    lastTradeResult: 'win',
    consecutiveLosses: 0,
    currentStake: 0.35,
    activeContractType: 'DIGITOVER',
    stoppedReason: null,
    config: {
      ...DEFAULT_TPT_CONFIG,
      symbol: '1HZ90V',
      contractType: 'DIGITOVER',
      prediction: 2,
      stake: 0.35,
      takeProfit: 25,
      stopLoss: 100,
      useMartingale: true,
      martingaleValue: 2,
    },
    tradeHistory: [
      {
        id: 'open-1',
        seq: 3,
        contractId: '9003',
        time: '10:00:03 AM',
        startedAt: '2026-12-01T10:00:03.000Z',
        symbol: '1HZ90V',
        contractType: 'DIGITOVER',
        prediction: 2,
        stake: 0.35,
        payout: 0.48,
        status: 'open',
        pnl: 0,
        entrySpot: 26300.125,
        currentSpot: 26300.128,
        liveProfit: 0.13,
        martingaleStep: 0,
      },
      {
        id: 'won-1',
        seq: 2,
        contractId: '9002',
        time: '10:00:02 AM',
        timestamp: '2026-12-01T10:00:02.000Z',
        symbol: '1HZ90V',
        contractType: 'DIGITOVER',
        prediction: 2,
        stake: 1.0,
        payout: 1.83,
        status: 'won',
        pnl: 0.83,
        entrySpot: 26299.114,
        exitSpot: 26299.114,
        entryDigit: 4,
        exitDigit: 4,
        martingaleStep: 1,
      },
      {
        id: 'loss-1',
        seq: 1,
        contractId: '9001',
        time: '10:00:01 AM',
        timestamp: '2026-12-01T10:00:01.000Z',
        symbol: '1HZ90V',
        contractType: 'DIGITOVER',
        prediction: 2,
        stake: 0.35,
        payout: 0,
        status: 'lost',
        pnl: -0.35,
        entrySpot: 26298.111,
        exitSpot: 26298.111,
        entryDigit: 1,
        exitDigit: 1,
        martingaleStep: 0,
      },
    ],
    logs: [
      {
        id: 'log-1',
        timestamp: '2026-12-01T10:00:00.000Z',
        level: 'info',
        message: 'TpT trading started on 1HZ90V (App ID 34SRQBBtI5nwEFQqmc3se).',
      },
    ],
    lastToast: null,
    error: null,
  };

  const mapped = mapTpTSnapshotToRunPanelData({
    tptState: snap,
    hostSettings: { ...DEFAULT_SETTINGS, exec: 'fast' },
  });

  assert.equal(mapped.session.status, 'running');
  assert.equal(mapped.session.contractStage, 'CONTRACT_OPEN');
  assert.equal(mapped.session.realTrades, 2);
  assert.equal(mapped.session.realWins, 1);
  assert.equal(mapped.session.realLosses, 1);
  assert.equal(mapped.session.totalStake, 1.35);
  assert.equal(mapped.session.totalPayout, 1.83);
  assert.equal(mapped.session.totalProfit, 0.48);
  assert.equal(mapped.session.activeType, 'Over');
  assert.equal(mapped.session.everyTick, true);

  assert.equal(mapped.settings.market, '1HZ90V');
  assert.deepEqual(mapped.settings.types, ['Over']);
  assert.equal(mapped.settings.digits.Over, 2);
  assert.equal(mapped.settings.exec, 'fast');
  assert.equal(mapped.settings.mart, true);
  assert.equal(mapped.settings.mult, 2);

  assert.equal(mapped.activeTrades.length, 1);
  assert.equal(mapped.activeTrades[0].entrySpot, 26300.125);
  assert.equal(mapped.activeTrades[0].currentSpot, 26300.128);
  assert.equal(mapped.activeTrades[0].label, 'Over 2');

  assert.equal(mapped.trades.length, 2);
  assert.equal(mapped.trades[0].won, true);
  assert.equal(mapped.trades[0].tickReason, 'D4 · Over 2');
  assert.equal(mapped.trades[1].won, false);
  assert.equal(mapped.trades[1].martingaleStep, 0);
  assert.equal(mapped.logs.length, 1);
});
