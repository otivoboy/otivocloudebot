import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampRunTicks,
  estimateRunWinMultiplier,
  evaluateConsecutiveTickRun,
  evaluateRunTradeOutcome,
  getTicksBoundsForTypes,
  isRunContractType,
} from './onlyUpsDowns.ts';

test('isRunContractType identifies Only Ups, Only Downs, and Dual Only Ups/Downs', () => {
  assert.equal(isRunContractType('Only Ups'), true);
  assert.equal(isRunContractType('Only Downs'), true);
  assert.equal(isRunContractType('Dual Only Ups/Downs'), true);
  assert.equal(isRunContractType('Rise'), false);
  assert.equal(isRunContractType('Dual O5/U4'), false);
});

test('clampRunTicks and getTicksBoundsForTypes enforce Deriv 2-5t bounds', () => {
  assert.equal(clampRunTicks(1), 2);
  assert.equal(clampRunTicks(3), 3);
  assert.equal(clampRunTicks(9), 5);
  assert.deepEqual(getTicksBoundsForTypes(['Only Ups'], false), { minTicks: 2, maxTicks: 5 });
  assert.deepEqual(getTicksBoundsForTypes(['Dual Only Ups/Downs'], false), { minTicks: 2, maxTicks: 5 });
  assert.deepEqual(getTicksBoundsForTypes(['Higher', 'Only Downs'], true), { minTicks: 5, maxTicks: 5 });
});

test('evaluateConsecutiveTickRun requires strict consecutive movement with no ties', () => {
  const up = evaluateConsecutiveTickRun([100.0, 100.2, 100.5]);
  assert.equal(up.allUp, true);
  assert.equal(up.allDown, false);
  assert.equal(up.stepsUp, 2);

  const down = evaluateConsecutiveTickRun([100.5, 100.2, 99.9, 99.7]);
  assert.equal(down.allUp, false);
  assert.equal(down.allDown, true);
  assert.equal(down.stepsDown, 3);

  const tieBreak = evaluateConsecutiveTickRun([100.0, 100.2, 100.2]);
  assert.equal(tieBreak.allUp, false);
  assert.equal(tieBreak.allDown, false);
  assert.equal(tieBreak.stepsEqual, 1);

  const reversal = evaluateConsecutiveTickRun([100.0, 100.3, 100.1]);
  assert.equal(reversal.allUp, false);
  assert.equal(reversal.allDown, false);
});

test('estimateRunWinMultiplier matches Deriv payout curve and evaluateRunTradeOutcome scores single and dual legs', () => {
  assert.equal(estimateRunWinMultiplier(2), 2.82);
  assert.equal(estimateRunWinMultiplier(3), 6.64);

  const singleUpWin = evaluateRunTradeOutcome('Only Ups', [100, 101, 102], 1);
  assert.equal(singleUpWin.won, true);
  assert.equal(singleUpWin.profit, 2.82);

  const singleDownLoss = evaluateRunTradeOutcome('Only Downs', [100, 99, 99], 1);
  assert.equal(singleDownLoss.won, false);
  assert.equal(singleDownLoss.profit, -1);

  const dualWin = evaluateRunTradeOutcome('Dual Only Ups/Downs', [100, 99, 98], 1);
  assert.equal(dualWin.won, true);
  assert.deepEqual(dualWin.legs, [-1, 2.82]);
  assert.equal(dualWin.profit, 1.82);

  const dualLoss = evaluateRunTradeOutcome('Dual Only Ups/Downs', [100, 101, 100], 1);
  assert.equal(dualLoss.won, false);
  assert.deepEqual(dualLoss.legs, [-1, -1]);
  assert.equal(dualLoss.profit, -2);
});
