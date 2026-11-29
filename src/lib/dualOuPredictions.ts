export interface DualOuPredictions {
  over: number;
  under: number;
}

export const DEFAULT_DUAL_OU_PREDICTIONS: DualOuPredictions = {
  over: 5,
  under: 4,
};

export const VALID_DUAL_OVER_DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
export const VALID_DUAL_UNDER_DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export function normalizeDualOuPredictions(
  raw?: Partial<{ over?: number | null; under?: number | null }> | null
): DualOuPredictions {
  const rawOver = raw?.over;
  const rawUnder = raw?.under;
  const parsedOver =
    typeof rawOver === 'number' && Number.isFinite(rawOver)
      ? Math.round(rawOver)
      : DEFAULT_DUAL_OU_PREDICTIONS.over;
  const parsedUnder =
    typeof rawUnder === 'number' && Number.isFinite(rawUnder)
      ? Math.round(rawUnder)
      : DEFAULT_DUAL_OU_PREDICTIONS.under;

  return {
    over: Math.max(0, Math.min(8, parsedOver)),
    under: Math.max(1, Math.min(9, parsedUnder)),
  };
}

export function formatDualOuShortLabel(
  raw?: Partial<{ over?: number | null; under?: number | null }> | null
): string {
  const { over, under } = normalizeDualOuPredictions(raw);
  return `Dual O${over}/U${under}`;
}

export function estimateDigitBarrierWinMultiplier(winDigitsCount: number): number {
  const clampedCount = Math.max(1, Math.min(9, Math.round(winDigitsCount)));
  if (clampedCount === 4) return 1.4;
  return Math.max(0.06, Number((0.96 / (clampedCount / 10) - 1).toFixed(2)));
}

export function evaluateDualOuOutcome(
  raw: Partial<{ over?: number | null; under?: number | null }> | null | undefined,
  digit: number
): {
  over: number;
  under: number;
  overWon: boolean;
  underWon: boolean;
  won: boolean;
  reason: string;
} {
  const { over, under } = normalizeDualOuPredictions(raw);
  const overWon = digit > over;
  const underWon = digit < under;
  const won = overWon || underWon;
  const reason =
    overWon && underWon
      ? `Digit ${digit} (O${over}/U${under} Double Hit)`
      : won
      ? `Digit ${digit} (O${over}/U${under} Hit)`
      : `Digit ${digit} (O${over}/U${under} Miss)`;
  return { over, under, overWon, underWon, won, reason };
}
