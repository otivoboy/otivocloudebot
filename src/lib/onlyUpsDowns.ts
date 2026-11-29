import type { TradeType } from '../types.ts';

export const RUN_MIN_TICKS = 2;
export const RUN_MAX_TICKS = 5;
export const RUN_HIGH_CONTRACT_TYPE = 'RUNHIGH';
export const RUN_LOW_CONTRACT_TYPE = 'RUNLOW';

export function isRunContractType(t: TradeType): boolean {
  return t === 'Only Ups' || t === 'Only Downs' || t === 'Dual Only Ups/Downs';
}

export function clampRunTicks(ticks: number): number {
  const n = Math.round(Number(ticks));
  if (!Number.isFinite(n)) return RUN_MIN_TICKS;
  return Math.max(RUN_MIN_TICKS, Math.min(RUN_MAX_TICKS, n));
}

export function getTicksBoundsForTypes(
  types: TradeType[],
  hasBarrierType: boolean
): { minTicks: number; maxTicks: number } {
  const hasRun = types.some((t) => isRunContractType(t));
  const minTicks = Math.max(hasBarrierType ? 5 : 1, hasRun ? RUN_MIN_TICKS : 1);
  const maxTicks = hasRun ? RUN_MAX_TICKS : 10;
  return { minTicks, maxTicks };
}

export interface ConsecutiveTickRunResult {
  allUp: boolean;
  allDown: boolean;
  stepsUp: number;
  stepsDown: number;
  stepsEqual: number;
  stepsTotal: number;
  reason: string;
}

/**
 * Evaluates a tick sequence [entry, tick1, ..., tickN] against Deriv's
 * Only Ups (RUNHIGH) and Only Downs (RUNLOW) rules:
 * - Only Ups wins iff every consecutive tick rises strictly (> previous).
 * - Only Downs wins iff every consecutive tick falls strictly (< previous).
 * - Any equal (flat) or opposite tick breaks the run.
 */
export function evaluateConsecutiveTickRun(quotes: number[]): ConsecutiveTickRunResult {
  if (!Array.isArray(quotes) || quotes.length < 2) {
    return {
      allUp: false,
      allDown: false,
      stepsUp: 0,
      stepsDown: 0,
      stepsEqual: 0,
      stepsTotal: 0,
      reason: 'Insufficient ticks',
    };
  }

  let allUp = true;
  let allDown = true;
  let stepsUp = 0;
  let stepsDown = 0;
  let stepsEqual = 0;
  const stepsTotal = quotes.length - 1;

  for (let i = 1; i < quotes.length; i++) {
    const prev = quotes[i - 1];
    const curr = quotes[i];
    if (curr > prev) {
      stepsUp += 1;
      allDown = false;
    } else if (curr < prev) {
      stepsDown += 1;
      allUp = false;
    } else {
      stepsEqual += 1;
      allUp = false;
      allDown = false;
    }
  }

  const reason = allUp
    ? `Only Ups (${stepsUp}/${stepsTotal} rising)`
    : allDown
    ? `Only Downs (${stepsDown}/${stepsTotal} falling)`
    : stepsEqual > 0
    ? `Run broken by ${stepsEqual} equal tick${stepsEqual > 1 ? 's' : ''}`
    : `Mixed ticks (${stepsUp}↑ / ${stepsDown}↓)`;

  return {
    allUp,
    allDown,
    stepsUp,
    stepsDown,
    stepsEqual,
    stepsTotal,
    reason,
  };
}

/**
 * Estimates net profit multiplier for Deriv RUNHIGH/RUNLOW contracts (2-5 ticks).
 * Deriv's payouts are ~2.82x net (3.82 total) for 2t, ~6.63x for 3t, ~14.27x for 4t, ~29.53x for 5t.
 */
export function estimateRunWinMultiplier(ticks: number): number {
  const n = clampRunTicks(ticks);
  return Number((Math.pow(2, n) * 0.955 - 1).toFixed(2));
}

export function evaluateRunTradeOutcome(
  type: 'Only Ups' | 'Only Downs' | 'Dual Only Ups/Downs',
  quotes: number[],
  stake: number
): {
  won: boolean;
  profit: number;
  legs?: number[];
  reason: string;
} {
  const res = evaluateConsecutiveTickRun(quotes);
  const ticks = Math.max(RUN_MIN_TICKS, Math.min(RUN_MAX_TICKS, res.stepsTotal || RUN_MIN_TICKS));
  const mult = estimateRunWinMultiplier(ticks);

  if (type === 'Only Ups') {
    const won = res.allUp;
    const profit = won ? Number((stake * mult).toFixed(2)) : -Number(stake.toFixed(2));
    return { won, profit, reason: res.reason };
  }

  if (type === 'Only Downs') {
    const won = res.allDown;
    const profit = won ? Number((stake * mult).toFixed(2)) : -Number(stake.toFixed(2));
    return { won, profit, reason: res.reason };
  }

  const legUp = res.allUp ? Number((stake * mult).toFixed(2)) : -Number(stake.toFixed(2));
  const legDown = res.allDown ? Number((stake * mult).toFixed(2)) : -Number(stake.toFixed(2));
  const profit = Number((legUp + legDown).toFixed(2));
  return {
    won: profit > 0,
    profit,
    legs: [legUp, legDown],
    reason: res.reason,
  };
}
