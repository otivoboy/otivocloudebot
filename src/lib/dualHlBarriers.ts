import { MARKETS, type TickPoint } from '../types.ts';

export interface DualBarrierPair {
  Higher: string;
  Lower: string;
}

export const DUAL_HL_50_50_BARRIERS: Record<string, DualBarrierPair> = {
  '1HZ10V': { Lower: '-0.1', Higher: '+0.1' },
  R_10: { Lower: '-0.1', Higher: '+0.1' },
  '1HZ15V': { Lower: '-0.3', Higher: '+0.3' },
  '1HZ30V': { Lower: '-0.2', Higher: '+0.2' },
  R_25: { Lower: '-1.0', Higher: '+0.1' },
  '1HZ25V': { Lower: '-25', Higher: '+25' },
  R_50: { Lower: '-0.007', Higher: '+0.007' },
  '1HZ50V': { Lower: '-12', Higher: '+12' },
  R_75: { Lower: '-4.5', Higher: '+4.5' },
  '1HZ75V': { Lower: '-0.3', Higher: '+0.3' },
  '1HZ90V': { Lower: '-3', Higher: '+3' },
  R_100: { Lower: '-0.08', Higher: '+0.08' },
  '1HZ100V': { Lower: '-0.16', Higher: '+0.16' },
};

const MARKET_DECIMALS_MAP: Record<string, number> = Object.fromEntries(
  MARKETS.map((m) => [m.symbol, m.decimals])
);

function countDecimals(val: string): number {
  const idx = val.indexOf('.');
  return idx >= 0 ? val.length - idx - 1 : 0;
}

function formatOffset(magnitude: number, referenceStr: string, marketDecimals: number): string {
  const refDecimals = countDecimals(referenceStr);
  const decimals = Math.max(refDecimals, magnitude < 1 ? Math.min(4, marketDecimals) : 0);
  const minStep = Math.pow(10, -Math.max(refDecimals, marketDecimals));
  const clamped = Math.max(minStep, magnitude);
  const fixed = decimals > 0 ? clamped.toFixed(decimals) : String(Math.round(clamped));
  // Trim unnecessary trailing zeros only when decimals > refDecimals
  return fixed;
}

export function getMarket5050Barriers(market: string): DualBarrierPair {
  return DUAL_HL_50_50_BARRIERS[market] ?? { Higher: '+0.5', Lower: '-0.5' };
}

export function resolveDualHlBarriers(opts: {
  market: string;
  ticks?: TickPoint[];
  barrier5050?: boolean;
  autoPercent?: boolean;
  targetPercent?: number;
  manualBarriers?: Partial<Record<'Higher' | 'Lower', string>>;
}): DualBarrierPair & { source: '50_50' | 'auto_pct' | 'manual' } {
  const {
    market,
    ticks = [],
    barrier5050 = false,
    autoPercent = false,
    targetPercent = 50,
    manualBarriers,
  } = opts;

  if (barrier5050) {
    const preset = getMarket5050Barriers(market);
    return {
      Higher: preset.Higher,
      Lower: preset.Lower,
      source: '50_50',
    };
  }

  if (autoPercent) {
    const base = getMarket5050Barriers(market);
    const baseHi = Math.abs(parseFloat(base.Higher)) || 0.5;
    const baseLo = Math.abs(parseFloat(base.Lower)) || 0.5;
    const marketDecimals = MARKET_DECIMALS_MAP[market] ?? 2;

    // Gentle live volatility ratio relative to 50/50 baseline when enough ticks are buffered
    let volRatio = 1.0;
    if (ticks.length >= 15) {
      const diffs: number[] = [];
      for (let i = 0; i <= ticks.length - 6; i++) {
        diffs.push(Math.abs(ticks[i + 5].quote - ticks[i].quote));
      }
      if (diffs.length > 0) {
        diffs.sort((a, b) => a - b);
        const median5TickMove = diffs[Math.floor(diffs.length / 2)];
        const baseAvg = (baseHi + baseLo) / 2;
        if (baseAvg > 0 && median5TickMove > 0) {
          const rawRatio = median5TickMove / baseAvg;
          // Blend softly around baseline so offsets remain valid & realistic
          volRatio = Math.max(0.7, Math.min(1.4, 0.65 + 0.35 * rawRatio));
        }
      }
    }

    const clampedPct = Math.max(10, Math.min(90, Number(targetPercent) || 50));
    // 50% -> 1.0x baseline; 25% -> 1.5x wider; 75% -> 0.5x tighter
    const pctScale = (100 - clampedPct) / 50;
    const hiMag = baseHi * volRatio * pctScale;
    const loMag = baseLo * volRatio * pctScale;

    return {
      Higher: `+${formatOffset(hiMag, base.Higher, marketDecimals)}`,
      Lower: `-${formatOffset(loMag, base.Lower, marketDecimals)}`,
      source: 'auto_pct',
    };
  }

  return {
    Higher: manualBarriers?.Higher ?? '+0.5',
    Lower: manualBarriers?.Lower ?? '-0.5',
    source: 'manual',
  };
}
