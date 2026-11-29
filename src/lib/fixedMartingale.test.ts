import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextFixedMartStep,
  DEFAULT_FIXED_MART_STAKES,
  getInitialStakeForSettings,
  normalizeFixedMartStakes,
} from './fixedMartingale.ts';

test('DEFAULT_FIXED_MART_STAKES matches the 11-step sequence', () => {
  assert.deepEqual(
    DEFAULT_FIXED_MART_STAKES,
    [0.35, 0.39, 0.84, 1.68, 3.46, 7.14, 14.75, 30.38, 63.2, 130, 280]
  );
});

test('normalizeFixedMartStakes cleans invalid entries and enforces minStake floor', () => {
  assert.deepEqual(normalizeFixedMartStakes(undefined), DEFAULT_FIXED_MART_STAKES);
  assert.deepEqual(normalizeFixedMartStakes([]), DEFAULT_FIXED_MART_STAKES);
  assert.deepEqual(normalizeFixedMartStakes([0.35, -2, NaN, 1.234, 99999]), [
    0.35,
    1.23,
    5000,
  ]);
  assert.deepEqual(normalizeFixedMartStakes([0.35, 0.39, 1.68], 1.0), [1, 1, 1.68]);
});

test('getInitialStakeForSettings returns Item #1 when fixedMart is enabled', () => {
  assert.equal(
    getInitialStakeForSettings({
      stake: 5,
      fixedMart: false,
      fixedMartStakes: [0.35, 0.39],
    }),
    5
  );
  assert.equal(
    getInitialStakeForSettings({
      stake: 5,
      fixedMart: true,
      fixedMartStakes: [0.35, 0.39, 0.84],
    }),
    0.35
  );
  assert.equal(
    getInitialStakeForSettings({
      stake: 5,
      fixedMart: true,
      fixedMartStakes: [0.35, 0.84],
      types: ['Accumulator'],
    }),
    1
  );
});

test('computeNextFixedMartStep advances on loss, resets on win, and resets on end of list', () => {
  const ladder = [0.35, 0.39, 0.84, 1.68];

  const afterLoss1 = computeNextFixedMartStep(0, ladder, false);
  assert.deepEqual(afterLoss1, { step: 1, stake: 0.39, capped: false });

  const afterLoss2 = computeNextFixedMartStep(1, ladder, false);
  assert.deepEqual(afterLoss2, { step: 2, stake: 0.84, capped: false });

  const afterLoss3 = computeNextFixedMartStep(2, ladder, false);
  assert.deepEqual(afterLoss3, { step: 3, stake: 1.68, capped: false });

  const afterCap = computeNextFixedMartStep(3, ladder, false);
  assert.deepEqual(afterCap, { step: 0, stake: 0.35, capped: true });

  const afterWin = computeNextFixedMartStep(2, ladder, true);
  assert.deepEqual(afterWin, { step: 0, stake: 0.35, capped: false });
});
