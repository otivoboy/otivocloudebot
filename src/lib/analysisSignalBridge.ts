import type { TickPoint } from '../types';
import {
  computeAccuNoiseSignal,
  computeAccumulatorSignal,
  computeDiffersSignal,
  computeMatchSignal,
  computeOverUnderSignal,
} from './autobotSignals';

export interface DifferSignalData {
  symbol: string;
  label: string;
  prediction: number;
  confidence: number;
  pct: number;
}

const VOLATILITY_MARKETS: Array<{ symbol: string; label: string }> = [
  { symbol: '1HZ10V', label: 'Volatility 10 (1s) Index' },
  { symbol: 'R_10', label: 'Volatility 10 Index' },
  { symbol: '1HZ25V', label: 'Volatility 25 (1s) Index' },
  { symbol: 'R_25', label: 'Volatility 25 Index' },
  { symbol: '1HZ50V', label: 'Volatility 50 (1s) Index' },
  { symbol: 'R_50', label: 'Volatility 50 Index' },
  { symbol: '1HZ75V', label: 'Volatility 75 (1s) Index' },
  { symbol: 'R_75', label: 'Volatility 75 Index' },
  { symbol: '1HZ100V', label: 'Volatility 100 (1s) Index' },
  { symbol: 'R_100', label: 'Volatility 100 Index' },
];

const marketTicksStore: Record<string, TickPoint[]> = {};

export function updateMarketTicks(symbol: string, ticks: TickPoint[]): void {
  if (!symbol || !Array.isArray(ticks)) return;
  marketTicksStore[symbol] = ticks.slice(-200);
}

export function updateAllMarketTicks(multiTicks: Record<string, TickPoint[]>): void {
  for (const [sym, list] of Object.entries(multiTicks || {})) {
    if (Array.isArray(list) && list.length > 0) {
      marketTicksStore[sym] = list.slice(-200);
    }
  }
}

export function getStoredTicksForMarket(symbol: string): TickPoint[] {
  return marketTicksStore[symbol] || [];
}

export function getAllMarketDifferSignals(): DifferSignalData[] {
  return VOLATILITY_MARKETS.map(({ symbol, label }) => {
    const list = marketTicksStore[symbol] || [];
    const digits = list.map((t) => t.lastDigit);
    const sig = computeDiffersSignal(digits, symbol);
    return {
      symbol,
      label,
      prediction: sig.prediction,
      confidence: sig.confidence,
      pct: sig.pct,
    };
  });
}

export {
  computeAccuNoiseSignal,
  computeAccumulatorSignal,
  computeDiffersSignal,
  computeMatchSignal,
  computeOverUnderSignal,
};
