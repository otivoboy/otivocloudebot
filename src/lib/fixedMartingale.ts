export const DEFAULT_FIXED_MART_STAKES: number[] = [
  0.35,
  0.39,
  0.84,
  1.68,
  3.46,
  7.14,
  14.75,
  30.38,
  63.2,
  130,
  280,
];

export const MAX_FIXED_MART_ITEMS = 30;
export const MAX_FIXED_MART_STAKE = 5000;

export function roundStake(val: number): number {
  return Math.round(val * 100) / 100;
}

export function normalizeFixedMartStakes(
  stakes?: number[] | null,
  minStake = 0.01
): number[] {
  const safeMin = Math.max(0.01, roundStake(Number.isFinite(minStake) ? minStake : 0.01));
  const raw = Array.isArray(stakes) ? stakes : [];
  const cleaned: number[] = [];
  for (const item of raw) {
    const num = Number(item);
    if (!Number.isFinite(num) || num <= 0) continue;
    const bounded = Math.max(safeMin, Math.min(MAX_FIXED_MART_STAKE, roundStake(num)));
    cleaned.push(bounded);
    if (cleaned.length >= MAX_FIXED_MART_ITEMS) break;
  }
  if (cleaned.length === 0) {
    return DEFAULT_FIXED_MART_STAKES.map((v) => Math.max(safeMin, roundStake(v)));
  }
  return cleaned;
}

export function getInitialStakeForSettings(settings: {
  stake: number;
  fixedMart?: boolean;
  fixedMartStakes?: number[];
  types?: string[];
}): number {
  if (settings.fixedMart) {
    const minStake = settings.types?.includes('Accumulator') ? 1.0 : 0.01;
    const list = normalizeFixedMartStakes(settings.fixedMartStakes, minStake);
    return list[0];
  }
  return Number.isFinite(Number(settings.stake)) ? Number(settings.stake) : 1.0;
}

export function computeNextFixedMartStep(
  currentStep: number,
  stakes: number[],
  won: boolean,
  minStake = 0.01
): { step: number; stake: number; capped: boolean } {
  const list = normalizeFixedMartStakes(stakes, minStake);
  if (won) {
    return { step: 0, stake: list[0], capped: false };
  }
  const safeCurrent = Math.max(0, Math.floor(Number.isFinite(currentStep) ? currentStep : 0));
  const nextStep = safeCurrent + 1;
  if (nextStep >= list.length) {
    return { step: 0, stake: list[0], capped: true };
  }
  return { step: nextStep, stake: list[nextStep], capped: false };
}
