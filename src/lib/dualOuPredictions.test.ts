import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DUAL_OU_PREDICTIONS,
  estimateDigitBarrierWinMultiplier,
  evaluateDualOuOutcome,
  formatDualOuShortLabel,
  normalizeDualOuPredictions,
} from './dualOuPredictions';

test('normalizeDualOuPredictions defaults to Over 5 / Under 4 and clamps valid bounds', () => {
  assert.deepEqual(normalizeDualOuPredictions(undefined), DEFAULT_DUAL_OU_PREDICTIONS);
  assert.deepEqual(normalizeDualOuPredictions(null), { over: 5, under: 4 });
  assert.deepEqual(normalizeDualOuPredictions({ over: 6, under: 3 }), { over: 6, under: 3 });
  assert.deepEqual(normalizeDualOuPredictions({ over: 9, under: 0 }), { over: 8, under: 1 });
  assert.deepEqual(normalizeDualOuPredictions({ over: -2, under: 14 }), { over: 0, under: 9 });
});

test('formatDualOuShortLabel formats custom Over and Under predictions', () => {
  assert.equal(formatDualOuShortLabel(undefined), 'Dual O5/U4');
  assert.equal(formatDualOuShortLabel({ over: 6, under: 3 }), 'Dual O6/U3');
  assert.equal(formatDualOuShortLabel({ over: 2, under: 7 }), 'Dual O2/U7');
});

test('evaluateDualOuOutcome evaluates both default and custom Over/Under side predictions accurately', () => {
  const defaultResWin = evaluateDualOuOutcome({ over: 5, under: 4 }, 6);
  assert.equal(defaultResWin.overWon, true);
  assert.equal(defaultResWin.underWon, false);
  assert.equal(defaultResWin.won, true);

  const defaultResMiss = evaluateDualOuOutcome({ over: 5, under: 4 }, 4);
  assert.equal(defaultResMiss.won, false);
  assert.equal(defaultResMiss.reason, 'Digit 4 (O5/U4 Miss)');

  const customWide = evaluateDualOuOutcome({ over: 6, under: 3 }, 6);
  assert.equal(customWide.won, false);
  assert.equal(customWide.reason, 'Digit 6 (O6/U3 Miss)');

  const customOverlap = evaluateDualOuOutcome({ over: 2, under: 7 }, 5);
  assert.equal(customOverlap.overWon, true);
  assert.equal(customOverlap.underWon, true);
  assert.equal(customOverlap.won, true);
  assert.equal(customOverlap.reason, 'Digit 5 (O2/U7 Double Hit)');
});

test('estimateDigitBarrierWinMultiplier produces realistic payout ratios', () => {
  assert.equal(estimateDigitBarrierWinMultiplier(4), 1.4);
  assert.ok(estimateDigitBarrierWinMultiplier(3) > 2);
  assert.ok(estimateDigitBarrierWinMultiplier(5) > 0.8 && estimateDigitBarrierWinMultiplier(5) < 1.1);
});
