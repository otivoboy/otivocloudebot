import type { TickPoint, TradeType } from '../types.ts';
import {
  calculateATR,
  calculateBollingerBands,
  calculateEMA,
  calculateRSI,
  computeAccuNoiseSignal,
  computeAccumulatorSignal,
  computeDiffersCalmNoiseSignal,
  computeDiffersSignal,
  computeMatchSignal,
} from './autobotSignals.ts';
import {
  computeAILearnerSignal,
  computeAXASignal,
  computeAccumulatorMetrics,
  computeEDMSSignal,
  computeLADPrngSignal,
  computeOverUnderScannerSignal,
} from './autobotEngines.ts';
import { MathReconstructionSolver, ShadowGenerator } from './hackerMath.ts';
import { AITickIndicator } from './aiIndicator.ts';
import { normalizeDualOuPredictions } from './dualOuPredictions.ts';

export type AnalysisStrategySignalState = 'ENTER' | 'WATCH' | 'WAIT';

export interface AnalysisStrategyItem {
  id: string;
  name: string;
  source: string;
  contractType: TradeType;
  signal: AnalysisStrategySignalState;
  confidence: number;
  predictedDigit?: number;
  predictedBarrier?: string;
  recommendation: string;
  summary: string;
  sampleCount: number;
}

export interface EvaluateAnalysisOptions {
  growth?: number;
  barriers?: Partial<Record<'Higher' | 'Lower', string>>;
  dualOuPredictions?: { over: number; under: number };
}

const isVolatilitySymbol = (sym: string) =>
  sym.startsWith('R_') || sym.startsWith('1HZ');

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function buildDigitStats(digits: number[]) {
  const counts = Array(10).fill(0);
  for (const d of digits) {
    if (d >= 0 && d <= 9) counts[d]++;
  }
  const total = Math.max(1, digits.length);
  const pcts = counts.map((c) => (c / total) * 100);
  const recent15 = digits.slice(-15);
  const recent15Counts = Array(10).fill(0);
  for (const d of recent15) {
    if (d >= 0 && d <= 9) recent15Counts[d]++;
  }
  const recent15Pcts = recent15Counts.map((c) =>
    recent15.length > 0 ? (c / recent15.length) * 100 : 10
  );
  const recent30 = digits.slice(-30);

  const gaps = Array(10).fill(digits.length);
  for (let d = 0; d <= 9; d++) {
    for (let i = digits.length - 1; i >= 0; i--) {
      if (digits[i] === d) {
        gaps[d] = digits.length - 1 - i;
        break;
      }
    }
  }

  return { counts, pcts, recent15Pcts, recent30, gaps, total };
}

function evaluateDiffersStrategies(
  digits: number[],
  prices: number[],
  symbol: string
): AnalysisStrategyItem[] {
  const sampleCount = digits.length;
  if (sampleCount < 5) {
    return [
      {
        id: 'differs_10tool',
        name: '10-Tool Composite Differ',
        source: 'Differs Analysis',
        contractType: 'Differs',
        signal: 'WAIT',
        confidence: 50,
        predictedDigit: 0,
        recommendation: 'Collecting ticks',
        summary: `Streaming ticks (${sampleCount}/5 min)`,
        sampleCount,
      },
    ];
  }

  const { pcts, recent15Pcts, gaps } = buildDigitStats(digits);
  const lastDigit = digits[digits.length - 1];

  // Markov 1st-order transition P(next = d | current = lastDigit)
  const transCounts = Array(10).fill(0);
  let transTotal = 0;
  for (let i = 0; i < digits.length - 1; i++) {
    if (digits[i] === lastDigit) {
      transCounts[digits[i + 1]]++;
      transTotal++;
    }
  }
  const transProbs = transCounts.map((c) => (transTotal > 0 ? (c / transTotal) * 100 : 10));

  const scores = Array.from({ length: 10 }, (_, d) => {
    const longFreqPenalty = pcts[d] * 2.2;
    const shortFreqPenalty = recent15Pcts[d] * 1.4;
    const markovPenalty = transProbs[d] * 2.5;
    const lastRepeatBonus = d === lastDigit ? 6 : 0;
    const gapPenalty = gaps[d] > 18 ? 4 : 0;
    const safety = clamp(
      105 - longFreqPenalty * 0.35 - shortFreqPenalty * 0.25 - markovPenalty * 0.3 + lastRepeatBonus - gapPenalty,
      50,
      99.5
    );
    return { digit: d, freq: pcts[d], gap: gaps[d], markov: transProbs[d], safety };
  });
  const best10Tool = [...scores].sort((a, b) => b.safety - a.safety)[0];

  // 2. Coldest Digit Frequency Differ
  const coldest = computeDiffersSignal(digits, symbol);

  // 3. Differs Calm-Noise Filter
  const calmNoise = computeDiffersCalmNoiseSignal(digits, prices, symbol, {
    maxNoiseScore: 38,
    minCalmTicks: 3,
  });
  const calmTopDigit = calmNoise.signal?.prediction ?? calmNoise.metrics.digitStats.sort((a, b) => b.calmCount - a.calmCount)[0]?.digit ?? lastDigit;

  // 4. LAD-PRNG Pattern Differ
  const lad = computeLADPrngSignal(digits, symbol, prices, 3, 2, 2);

  // 5. AI Neural & Math Reconstruction Differ
  const aiLearner = computeAILearnerSignal(digits);
  const solver = new MathReconstructionSolver();
  solver.fit(digits.slice(-150));
  const shadow = new ShadowGenerator(solver).predictNext(lastDigit);
  let minProbDigit = 0;
  let minProb = Infinity;
  for (let d = 0; d <= 9; d++) {
    if (shadow.probabilities[d] < minProb) {
      minProb = shadow.probabilities[d];
      minProbDigit = d;
    }
  }
  const aiDiffDigit = aiLearner.signal?.prediction ?? minProbDigit;
  const aiDiffConf = aiLearner.signal?.confidence ?? Math.round((1 - minProb) * 100);

  return [
    {
      id: 'differs_10tool',
      name: '10-Tool Composite Differ',
      source: 'Differs Analysis',
      contractType: 'Differs',
      signal: best10Tool.safety >= 92 ? 'ENTER' : best10Tool.safety >= 87 ? 'WATCH' : 'WAIT',
      confidence: Math.round(best10Tool.safety),
      predictedDigit: best10Tool.digit,
      recommendation: `Differ ${best10Tool.digit}`,
      summary: `Safety ${best10Tool.safety.toFixed(1)}% · Freq ${best10Tool.freq.toFixed(1)}% · Absent ${best10Tool.gap}t`,
      sampleCount,
    },
    {
      id: 'differs_coldest',
      name: 'Coldest Frequency Differ',
      source: 'Classic Frequency',
      contractType: 'Differs',
      signal: coldest.pct <= 9.0 ? 'ENTER' : coldest.pct <= 11.0 ? 'WATCH' : 'WAIT',
      confidence: coldest.confidence,
      predictedDigit: coldest.prediction,
      recommendation: `Differ ${coldest.prediction}`,
      summary: `Coldest Digit ${coldest.prediction} (${coldest.pct.toFixed(1)}% freq)`,
      sampleCount,
    },
    {
      id: 'differs_calm_noise',
      name: 'Differs Calm-Noise Filter',
      source: 'Pressure & Noise',
      contractType: 'Differs',
      signal: calmNoise.signal ? 'ENTER' : calmNoise.metrics.noiseScore <= 55 ? 'WATCH' : 'WAIT',
      confidence: calmNoise.metrics.calmness,
      predictedDigit: calmTopDigit,
      recommendation: `Differ ${calmTopDigit}`,
      summary: `Noise ${calmNoise.metrics.noiseScore}/100 · Calm streak ${calmNoise.metrics.calmStreak}t`,
      sampleCount,
    },
    {
      id: 'differs_lad_prng',
      name: 'LAD-PRNG Follower Differ',
      source: 'AI Market Hacker',
      contractType: 'Differs',
      signal: lad ? 'ENTER' : 'WAIT',
      confidence: lad ? clamp(82 + lad.occurrences * 2, 70, 96) : 52,
      predictedDigit: lad?.prediction ?? best10Tool.digit,
      recommendation: `Differ ${lad?.prediction ?? best10Tool.digit}`,
      summary: lad
        ? `Seq [${lad.patternStr}] x${lad.occurrences} · Missing ${lad.missingDigits.join(',')}`
        : `Scanning 3-digit sequence repeats (${sampleCount}t)`,
      sampleCount,
    },
    {
      id: 'differs_ai_neural',
      name: 'Neural Markov Least-Prob Differ',
      source: 'Otivo Neural Engine',
      contractType: 'Differs',
      signal: aiDiffConf >= 88 ? 'ENTER' : aiDiffConf >= 78 ? 'WATCH' : 'WAIT',
      confidence: clamp(aiDiffConf, 55, 98),
      predictedDigit: aiDiffDigit,
      recommendation: `Differ ${aiDiffDigit}`,
      summary: aiLearner.signal
        ? `Seq ${aiLearner.signal.sequence} · P(${aiDiffDigit})=${aiLearner.signal.probability}%`
        : `Markov min P(next=${aiDiffDigit}|${lastDigit})=${(minProb * 100).toFixed(1)}%`,
      sampleCount,
    },
  ];
}

function evaluateMatchStrategies(
  digits: number[],
  symbol: string
): AnalysisStrategyItem[] {
  const sampleCount = digits.length;
  const lastDigit = sampleCount > 0 ? digits[sampleCount - 1] : 0;
  const hot = computeMatchSignal(digits);
  const { pcts } = buildDigitStats(digits);
  const hotPct = pcts[hot.prediction] ?? 10;

  const solver = new MathReconstructionSolver();
  solver.fit(digits.slice(-150));
  const shadow = new ShadowGenerator(solver).predictNext(lastDigit);
  const markovConf = Math.round(clamp(shadow.confidence * 100, 12, 99));

  const axa = computeAXASignal(digits, symbol);

  return [
    {
      id: 'match_circle_hot',
      name: 'Circle Hot Frequency Match',
      source: 'Classic Frequency',
      contractType: 'Match',
      signal: hotPct >= 14 ? 'ENTER' : hotPct >= 11.5 ? 'WATCH' : 'WAIT',
      confidence: clamp(hot.confidence, 25, 95),
      predictedDigit: hot.prediction,
      recommendation: `Match ${hot.prediction}`,
      summary: `Hottest Digit ${hot.prediction} at ${hotPct.toFixed(1)}% frequency`,
      sampleCount,
    },
    {
      id: 'match_markov_shadow',
      name: 'Math Reconstruction Shadow Match',
      source: 'AI Market Hacker',
      contractType: 'Match',
      signal: shadow.isDeterministic || markovConf >= 26 ? 'ENTER' : markovConf >= 18 ? 'WATCH' : 'WAIT',
      confidence: markovConf,
      predictedDigit: shadow.topPrediction,
      recommendation: `Match ${shadow.topPrediction}`,
      summary: shadow.isDeterministic
        ? `Deterministic LCG lock -> Digit ${shadow.topPrediction}`
        : `Markov P(next=${shadow.topPrediction}|${lastDigit}) = ${markovConf}%`,
      sampleCount,
    },
    {
      id: 'match_axa_cluster',
      name: 'AXA Sandwich Cluster Match',
      source: 'AutoBot / Analysis',
      contractType: 'Match',
      signal: axa.signal ? 'ENTER' : 'WATCH',
      confidence: axa.signal ? 88 : 45,
      predictedDigit: axa.signal ? axa.signal.prediction : hot.prediction,
      recommendation: `Match ${axa.signal ? axa.signal.prediction : hot.prediction}`,
      summary: axa.signal
        ? `Pattern ${axa.metrics.pattern} active -> target ${axa.signal.prediction}`
        : `Last cluster ${axa.metrics.pattern} (awaiting A-X-A)`,
      sampleCount,
    },
  ];
}

function evaluateOverStrategies(
  digits: number[],
  prices: number[]
): AnalysisStrategyItem[] {
  const sampleCount = digits.length;
  const { pcts, recent30 } = buildDigitStats(digits);
  const scanner = computeOverUnderScannerSignal(digits, 100, 22.0);
  const edms = computeEDMSSignal(prices, digits);

  const over1Pct =
    recent30.length > 0
      ? (recent30.filter((d) => d > 1).length / recent30.length) * 100
      : 80;
  const over4Pct =
    sampleCount > 0
      ? (digits.filter((d) => d > 4).length / sampleCount) * 100
      : 50;
  const recentOver4 =
    recent30.length > 0
      ? (recent30.filter((d) => d > 4).length / recent30.length) * 100
      : 50;
  const highZonePct = pcts.slice(5).reduce((a, b) => a + b, 0);

  return [
    {
      id: 'over_pressure_1',
      name: 'Over 1 High-Pressure Scanner',
      source: 'Pressure & Noise',
      contractType: 'Over',
      signal:
        scanner.signal?.type === 'digitover' || over1Pct >= 86
          ? 'ENTER'
          : over1Pct >= 80
          ? 'WATCH'
          : 'WAIT',
      confidence: Math.round(clamp(over1Pct, 50, 97)),
      predictedDigit: 1,
      recommendation: 'Over 1',
      summary: `30t Over 1: ${over1Pct.toFixed(1)}% · (0,1) Loss Zone: ${scanner.metrics.over1LossZone.toFixed(1)}%`,
      sampleCount,
    },
    {
      id: 'over_edms_1',
      name: 'EDMS Multi-Factor Over 1',
      source: 'EDMS Engine',
      contractType: 'Over',
      signal: edms.metrics.sOver === 1 ? 'ENTER' : edms.metrics.ssOver >= 0.1 ? 'WATCH' : 'WAIT',
      confidence: Math.round(
        clamp(edms.metrics.sOver === 1 ? 82 + edms.metrics.ssOver * 25 : 54 + edms.metrics.ssOver * 20, 45, 96)
      ),
      predictedDigit: 1,
      recommendation: 'Over 1',
      summary: `V=${edms.metrics.V} · BB=${edms.metrics.P} · StochRSI=${edms.metrics.M} · sOver=${edms.metrics.sOver}`,
      sampleCount,
    },
    {
      id: 'over_momentum_4',
      name: 'Classic Over 4 Momentum',
      source: 'Over/Under Analysis',
      contractType: 'Over',
      signal:
        over4Pct >= 55 || recentOver4 >= 58
          ? 'ENTER'
          : over4Pct >= 50
          ? 'WATCH'
          : 'WAIT',
      confidence: Math.round(clamp(Math.max(over4Pct, recentOver4), 40, 92)),
      predictedDigit: 4,
      recommendation: 'Over 4',
      summary: `Over 4: ${over4Pct.toFixed(1)}% · 30t Window: ${recentOver4.toFixed(0)}%`,
      sampleCount,
    },
    {
      id: 'over_high_pressure',
      name: 'High-Zone (5–9) Digit Pressure',
      source: 'Pressure & Noise',
      contractType: 'Over',
      signal: highZonePct >= 54 ? 'ENTER' : highZonePct >= 49 ? 'WATCH' : 'WAIT',
      confidence: Math.round(clamp(highZonePct + 8, 45, 90)),
      predictedDigit: highZonePct >= 58 ? 3 : 2,
      recommendation: `Over ${highZonePct >= 58 ? 3 : 2}`,
      summary: `High digits (5–9) weight: ${highZonePct.toFixed(1)}%`,
      sampleCount,
    },
  ];
}

function evaluateUnderStrategies(
  digits: number[],
  prices: number[]
): AnalysisStrategyItem[] {
  const sampleCount = digits.length;
  const { pcts, recent30 } = buildDigitStats(digits);
  const scanner = computeOverUnderScannerSignal(digits, 100, 22.0);
  const edms = computeEDMSSignal(prices, digits);

  const under8Pct =
    recent30.length > 0
      ? (recent30.filter((d) => d < 8).length / recent30.length) * 100
      : 80;
  const under5Pct =
    sampleCount > 0
      ? (digits.filter((d) => d < 5).length / sampleCount) * 100
      : 50;
  const recentUnder5 =
    recent30.length > 0
      ? (recent30.filter((d) => d < 5).length / recent30.length) * 100
      : 50;
  const lowZonePct = pcts.slice(0, 5).reduce((a, b) => a + b, 0);

  return [
    {
      id: 'under_pressure_8',
      name: 'Under 8 High-Pressure Scanner',
      source: 'Pressure & Noise',
      contractType: 'Under',
      signal:
        scanner.signal?.type === 'digitunder' || under8Pct >= 86
          ? 'ENTER'
          : under8Pct >= 80
          ? 'WATCH'
          : 'WAIT',
      confidence: Math.round(clamp(under8Pct, 50, 97)),
      predictedDigit: 8,
      recommendation: 'Under 8',
      summary: `30t Under 8: ${under8Pct.toFixed(1)}% · (8,9) Loss Zone: ${scanner.metrics.under8LossZone.toFixed(1)}%`,
      sampleCount,
    },
    {
      id: 'under_edms_8',
      name: 'EDMS Multi-Factor Under 8',
      source: 'EDMS Engine',
      contractType: 'Under',
      signal: edms.metrics.sUnder === 1 ? 'ENTER' : edms.metrics.ssUnder >= 0.1 ? 'WATCH' : 'WAIT',
      confidence: Math.round(
        clamp(edms.metrics.sUnder === 1 ? 82 + edms.metrics.ssUnder * 25 : 54 + edms.metrics.ssUnder * 20, 45, 96)
      ),
      predictedDigit: 8,
      recommendation: 'Under 8',
      summary: `V=${edms.metrics.V} · BB=${edms.metrics.P} · StochRSI=${edms.metrics.M} · sUnder=${edms.metrics.sUnder}`,
      sampleCount,
    },
    {
      id: 'under_momentum_5',
      name: 'Classic Under 5 Momentum',
      source: 'Over/Under Analysis',
      contractType: 'Under',
      signal:
        under5Pct >= 55 || recentUnder5 >= 58
          ? 'ENTER'
          : under5Pct >= 50
          ? 'WATCH'
          : 'WAIT',
      confidence: Math.round(clamp(Math.max(under5Pct, recentUnder5), 40, 92)),
      predictedDigit: 5,
      recommendation: 'Under 5',
      summary: `Under 5: ${under5Pct.toFixed(1)}% · 30t Window: ${recentUnder5.toFixed(0)}%`,
      sampleCount,
    },
    {
      id: 'under_low_pressure',
      name: 'Low-Zone (0–4) Digit Pressure',
      source: 'Pressure & Noise',
      contractType: 'Under',
      signal: lowZonePct >= 54 ? 'ENTER' : lowZonePct >= 49 ? 'WATCH' : 'WAIT',
      confidence: Math.round(clamp(lowZonePct + 8, 45, 90)),
      predictedDigit: lowZonePct >= 58 ? 6 : 7,
      recommendation: `Under ${lowZonePct >= 58 ? 6 : 7}`,
      summary: `Low digits (0–4) weight: ${lowZonePct.toFixed(1)}%`,
      sampleCount,
    },
  ];
}

function evaluateParityStrategies(
  digits: number[],
  targetType: 'Even' | 'Odd'
): AnalysisStrategyItem[] {
  const sampleCount = digits.length;
  const evenCount = digits.filter((d) => d % 2 === 0).length;
  const total = Math.max(1, sampleCount);
  const evenPct = (evenCount / total) * 100;
  const oddPct = 100 - evenPct;

  const recent25 = digits.slice(-25);
  const recentEvenPct =
    recent25.length > 0
      ? (recent25.filter((d) => d % 2 === 0).length / recent25.length) * 100
      : 50;
  const recentOddPct = 100 - recentEvenPct;

  const lastParity: 'EVEN' | 'ODD' =
    sampleCount > 0 && digits[sampleCount - 1] % 2 === 0 ? 'EVEN' : 'ODD';
  let streak = 0;
  for (let i = digits.length - 1; i >= 0; i--) {
    const p = digits[i] % 2 === 0 ? 'EVEN' : 'ODD';
    if (p === lastParity) streak++;
    else break;
  }

  const targetPct = targetType === 'Even' ? evenPct : oddPct;
  const targetRecentPct = targetType === 'Even' ? recentEvenPct : recentOddPct;
  const oppositeStreak =
    (targetType === 'Even' && lastParity === 'ODD') ||
    (targetType === 'Odd' && lastParity === 'EVEN')
      ? streak
      : 0;

  return [
    {
      id: `${targetType.toLowerCase()}_dominance`,
      name: `${targetType} Parity Dominance`,
      source: 'Even/Odd Analysis',
      contractType: targetType,
      signal:
        targetPct >= 54 || targetRecentPct >= 58
          ? 'ENTER'
          : targetPct >= 50
          ? 'WATCH'
          : 'WAIT',
      confidence: Math.round(clamp(Math.max(targetPct, targetRecentPct), 40, 92)),
      recommendation: targetType,
      summary: `${targetType} ${targetPct.toFixed(1)}% overall · 25t: ${targetRecentPct.toFixed(0)}%`,
      sampleCount,
    },
    {
      id: `${targetType.toLowerCase()}_streak_flip`,
      name: `${targetType === 'Even' ? 'Odd' : 'Even'}-Streak Exhaustion Flip`,
      source: 'Even/Odd Analysis',
      contractType: targetType,
      signal: oppositeStreak >= 4 ? 'ENTER' : oppositeStreak >= 2 ? 'WATCH' : 'WAIT',
      confidence: Math.round(clamp(48 + oppositeStreak * 11, 45, 94)),
      recommendation: targetType,
      summary:
        oppositeStreak > 0
          ? `${oppositeStreak}x ${lastParity} streak active (flip toward ${targetType})`
          : `Current streak: ${streak}x ${lastParity}`,
      sampleCount,
    },
  ];
}

function evaluateRiseFallStrategies(
  prices: number[],
  targetType: 'Rise' | 'Fall'
): AnalysisStrategyItem[] {
  const sampleCount = prices.length;
  const ai = new AITickIndicator();
  for (const p of prices) ai.update_tick(p);
  const aiSig = ai.generate_signals();

  let rises = 0;
  let falls = 0;
  for (let i = 1; i < prices.length; i++) {
    if (prices[i] > prices[i - 1]) rises++;
    else if (prices[i] < prices[i - 1]) falls++;
  }
  const flowTotal = Math.max(1, rises + falls);
  const flowPct = targetType === 'Rise' ? (rises / flowTotal) * 100 : (falls / flowTotal) * 100;

  const emaFastArr = calculateEMA(prices.slice(-30), 7);
  const emaSlowArr = calculateEMA(prices, 21);
  const emaFast = emaFastArr[emaFastArr.length - 1] ?? 0;
  const emaSlow = emaSlowArr[emaSlowArr.length - 1] ?? 0;
  const rsi = calculateRSI(prices, 14);

  const aligned =
    targetType === 'Rise'
      ? emaFast > emaSlow && rsi >= 52
      : emaFast < emaSlow && rsi <= 48;
  const aiMatch =
    (targetType === 'Rise' && aiSig.rise_fall === 'CALL') ||
    (targetType === 'Fall' && aiSig.rise_fall === 'PUT');

  const flowConf = Math.round(
    clamp(aligned ? 68 + Math.abs(rsi - 50) * 0.9 : flowPct, 42, 94)
  );

  return [
    {
      id: `${targetType.toLowerCase()}_ema_rsi_flow`,
      name: `EMA + RSI ${targetType === 'Rise' ? 'Bullish' : 'Bearish'} Tick Flow`,
      source: 'Rise/Fall Timeframes',
      contractType: targetType,
      signal: aligned && flowPct >= 51 ? 'ENTER' : flowPct >= 50 ? 'WATCH' : 'WAIT',
      confidence: flowConf,
      recommendation: targetType,
      summary: `Flow ${flowPct.toFixed(1)}% · RSI ${rsi.toFixed(1)} · EMA7 ${emaFast >= emaSlow ? '>' : '<'} EMA21`,
      sampleCount,
    },
    {
      id: `${targetType.toLowerCase()}_ai_indicator`,
      name: `AI Tick Expansion (${targetType === 'Rise' ? 'CALL' : 'PUT'})`,
      source: 'Classic AI Signals',
      contractType: targetType,
      signal: aiMatch ? 'ENTER' : 'WAIT',
      confidence: aiMatch ? aiSig.confidence : clamp(100 - aiSig.confidence, 35, 65),
      recommendation: `${targetType} (${aiSig.rise_fall})`,
      summary: `State: ${aiSig.market_state} · Vol ${aiSig.volatility_pct}%`,
      sampleCount,
    },
  ];
}

function evaluateBarrierStrategies(
  prices: number[],
  targetType: 'Higher' | 'Lower',
  barriers?: Partial<Record<'Higher' | 'Lower', string>>
): AnalysisStrategyItem[] {
  const sampleCount = prices.length;
  const atr = calculateATR(prices, 14);
  const rsi = calculateRSI(prices, 14);
  const emaFast = calculateEMA(prices.slice(-20), 7);
  const emaSlow = calculateEMA(prices, 21);
  const f = emaFast[emaFast.length - 1] ?? 0;
  const s = emaSlow[emaSlow.length - 1] ?? 0;

  const momentumMatch = targetType === 'Higher' ? f > s && rsi >= 54 : f < s && rsi <= 46;
  const volRatio = atr.average > 0 ? atr.current / atr.average : 1;
  const defaultBarrier = barriers?.[targetType] ?? (targetType === 'Higher' ? '+0.5' : '-0.5');

  return [
    {
      id: `${targetType.toLowerCase()}_vol_offset`,
      name: `${targetType === 'Higher' ? 'Bullish' : 'Bearish'} Volatility Barrier`,
      source: 'Higher/Lower Breakout',
      contractType: targetType,
      signal: momentumMatch && volRatio >= 0.9 ? 'ENTER' : momentumMatch ? 'WATCH' : 'WAIT',
      confidence: Math.round(clamp(momentumMatch ? 64 + Math.abs(rsi - 50) : 44, 40, 91)),
      predictedBarrier: defaultBarrier,
      recommendation: `${targetType} ${defaultBarrier}`,
      summary: `RSI ${rsi.toFixed(1)} · ATR ratio ${volRatio.toFixed(2)}x`,
      sampleCount,
    },
  ];
}

function evaluateAccumulatorStrategies(
  prices: number[],
  digits: number[],
  symbol: string,
  growth = 0.02
): AnalysisStrategyItem[] {
  const sampleCount = prices.length;
  const isVol = isVolatilitySymbol(symbol);
  const noise = computeAccuNoiseSignal(prices, symbol);
  const accu = computeAccumulatorSignal(prices, digits, symbol);
  const summary = computeAccumulatorMetrics(prices, digits, symbol);
  const satCount = summary
    ? Object.values(summary.satisfied).filter(Boolean).length
    : 0;
  const satTotal = summary ? Object.keys(summary.satisfied).length : 12;
  const growthPct = Math.round(growth * 100);

  return [
    {
      id: 'accu_calm_noise',
      name: 'Accumulator Calm-Variance Guard',
      source: 'Accumulators Analysis',
      contractType: 'Accumulator',
      signal: isVol && noise.signal === 'BUY_ACCU' ? 'ENTER' : noise.metrics.noiseScore <= 52 ? 'WATCH' : 'WAIT',
      confidence: clamp(100 - noise.metrics.noiseScore, 20, 95),
      recommendation: `Accu ${growthPct}% (${noise.signal === 'BUY_ACCU' ? 'Calm' : 'Wait'})`,
      summary: !isVol
        ? `Requires Volatility Index (current ${symbol})`
        : `Noise ${noise.metrics.noiseScore}/100 · Calm ${noise.metrics.calmStreak}t · Chop ${noise.metrics.choppiness}%`,
      sampleCount,
    },
    {
      id: 'accu_ai_matrix',
      name: 'AI 50/50 Neutral & Squeeze Matrix',
      source: 'AutoBot Accumulators',
      contractType: 'Accumulator',
      signal: isVol && (accu.action === 'BUY_ACCU' || satCount >= 5) ? 'ENTER' : 'WATCH',
      confidence: accu.confidence || 50,
      recommendation: `Accu ${growthPct}% (${accu.upPressure}/${accu.downPressure})`,
      summary: `Up/Dn ${accu.upPressure}/${accu.downPressure}% · AI Vol ${summary?.aiProb ?? 50}% · Matrix ${satCount}/${satTotal}`,
      sampleCount,
    },
  ];
}

function evaluateRunStrategies(
  prices: number[],
  targetType: 'Only Ups' | 'Only Downs'
): AnalysisStrategyItem[] {
  const sampleCount = prices.length;
  if (sampleCount < 5) {
    return [
      {
        id: `${targetType === 'Only Ups' ? 'runhigh' : 'runlow'}_momentum`,
        name: `${targetType} Consecutive Run Scanner`,
        source: 'Only Ups / Only Downs',
        contractType: targetType,
        signal: 'WAIT',
        confidence: 50,
        recommendation: targetType,
        summary: `Collecting ticks (${sampleCount}/5 min)`,
        sampleCount,
      },
    ];
  }

  let twoTickUpRuns = 0;
  let twoTickDownRuns = 0;
  let flatCount = 0;
  const totalPairs = Math.max(1, prices.length - 1);
  const totalTriples = Math.max(1, prices.length - 2);

  for (let i = 1; i < prices.length; i++) {
    if (prices[i] === prices[i - 1]) flatCount++;
  }
  for (let i = 2; i < prices.length; i++) {
    if (prices[i] > prices[i - 1] && prices[i - 1] > prices[i - 2]) twoTickUpRuns++;
    if (prices[i] < prices[i - 1] && prices[i - 1] < prices[i - 2]) twoTickDownRuns++;
  }

  let currentStreak = 0;
  const wantUp = targetType === 'Only Ups';
  for (let i = prices.length - 1; i >= 1; i--) {
    const ok = wantUp ? prices[i] > prices[i - 1] : prices[i] < prices[i - 1];
    if (ok) currentStreak++;
    else break;
  }

  const targetRunPct = ((wantUp ? twoTickUpRuns : twoTickDownRuns) / totalTriples) * 100;
  const flatPct = (flatCount / totalPairs) * 100;
  const rsi = calculateRSI(prices, 14);
  const emaFastArr = calculateEMA(prices.slice(-24), 7);
  const emaSlowArr = calculateEMA(prices, 21);
  const emaFast = emaFastArr[emaFastArr.length - 1] ?? 0;
  const emaSlow = emaSlowArr[emaSlowArr.length - 1] ?? 0;
  const trendAligned = wantUp ? emaFast > emaSlow && rsi >= 53 : emaFast < emaSlow && rsi <= 47;

  const score = clamp(
    targetRunPct * 1.6 + currentStreak * 8 + (trendAligned ? 14 : 0) - flatPct * 0.8,
    30,
    95
  );

  return [
    {
      id: `${wantUp ? 'runhigh' : 'runlow'}_momentum`,
      name: `${targetType} Consecutive Run Scanner`,
      source: 'Only Ups / Only Downs',
      contractType: targetType,
      signal:
        flatPct <= 14 && (currentStreak >= 2 || (trendAligned && targetRunPct >= 26))
          ? 'ENTER'
          : targetRunPct >= 22 && flatPct <= 20
          ? 'WATCH'
          : 'WAIT',
      confidence: Math.round(score),
      recommendation: `${targetType} (${wantUp ? 'RUNHIGH' : 'RUNLOW'})`,
      summary: `2t Runs ${targetRunPct.toFixed(1)}% · Streak ${currentStreak}t · Ties ${flatPct.toFixed(0)}%`,
      sampleCount,
    },
  ];
}

function evaluateDualStrategies(
  digits: number[],
  prices: number[],
  targetType: 'Dual O5/U4' | 'Dual H/L' | 'Dual Only Ups/Downs',
  dualOuPredictions?: { over: number; under: number }
): AnalysisStrategyItem[] {
  const sampleCount = digits.length;
  if (targetType === 'Dual O5/U4') {
    const { over, under } = normalizeDualOuPredictions(dualOuPredictions);
    const outerHits = digits.filter((d) => d > over || d < under).length;
    const midTrap = digits.filter((d) => d <= over && d >= under).length;
    const total = Math.max(1, sampleCount);
    const outerPct = (outerHits / total) * 100;
    const trapPct = (midTrap / total) * 100;
    const recent30 = digits.slice(-30);
    const recentOuterPct =
      recent30.length > 0
        ? (recent30.filter((d) => d > over || d < under).length / recent30.length) * 100
        : 80;

    return [
      {
        id: 'dual_o5u4_breakout',
        name: `Outer-Zone (O${over}/U${under}) Polarity Scanner`,
        source: 'Over/Under Analysis',
        contractType: 'Dual O5/U4',
        signal: recentOuterPct >= 83 ? 'ENTER' : recentOuterPct >= 75 ? 'WATCH' : 'WAIT',
        confidence: Math.round(clamp(recentOuterPct, 45, 96)),
        recommendation: `Over ${over} + Under ${under}`,
        summary: `30t Hit ${recentOuterPct.toFixed(1)}% · Overall ${outerPct.toFixed(1)}% · Mid Zone ${trapPct.toFixed(1)}%`,
        sampleCount,
      },
    ];
  }

  if (targetType === 'Dual Only Ups/Downs') {
    const recent = prices.slice(-32);
    let mono2 = 0;
    let flats = 0;
    const triples = Math.max(1, recent.length - 2);
    const pairs = Math.max(1, recent.length - 1);
    for (let i = 1; i < recent.length; i++) {
      if (recent[i] === recent[i - 1]) flats++;
    }
    for (let i = 2; i < recent.length; i++) {
      const up2 = recent[i] > recent[i - 1] && recent[i - 1] > recent[i - 2];
      const dn2 = recent[i] < recent[i - 1] && recent[i - 1] < recent[i - 2];
      if (up2 || dn2) mono2++;
    }
    const monoPct = recent.length >= 4 ? (mono2 / triples) * 100 : 45;
    const flatPct = recent.length >= 4 ? (flats / pairs) * 100 : 10;
    return [
      {
        id: 'dual_run_polarity',
        name: 'Monotonic Run Straddle (RUNHIGH/RUNLOW)',
        source: 'Only Ups / Only Downs',
        contractType: 'Dual Only Ups/Downs',
        signal: monoPct >= 52 && flatPct <= 14 ? 'ENTER' : monoPct >= 42 ? 'WATCH' : 'WAIT',
        confidence: Math.round(clamp(monoPct + (15 - flatPct), 38, 94)),
        recommendation: 'RUNHIGH + RUNLOW',
        summary: `2t Run Hit ${monoPct.toFixed(1)}% · Tie Rate ${flatPct.toFixed(1)}%`,
        sampleCount: prices.length,
      },
    ];
  }

  const atr = calculateATR(prices, 14);
  const bb = calculateBollingerBands(prices, 20, 2);
  const volRatio = atr.average > 0 ? atr.current / atr.average : 1;
  return [
    {
      id: 'dual_hl_expansion',
      name: 'ATR Volatility Breakout Straddle',
      source: 'Higher/Lower Breakout',
      contractType: 'Dual H/L',
      signal: volRatio >= 1.15 ? 'ENTER' : volRatio >= 0.95 ? 'WATCH' : 'WAIT',
      confidence: Math.round(clamp(volRatio * 55, 42, 92)),
      recommendation: 'Higher + Lower',
      summary: `ATR Expansion ${volRatio.toFixed(2)}x · BB Width ${(bb.upper - bb.lower).toFixed(3)}`,
      sampleCount,
    },
  ];
}

export function evaluateAnalysisStrategies(
  ticks: TickPoint[],
  symbol: string,
  selectedTypes: TradeType[],
  opts?: EvaluateAnalysisOptions
): AnalysisStrategyItem[] {
  const uniqueTypes = Array.from(new Set(selectedTypes));
  const digits = ticks.map((t) => t.lastDigit);
  const prices = ticks.map((t) => t.quote);
  const results: AnalysisStrategyItem[] = [];

  for (const t of uniqueTypes) {
    switch (t) {
      case 'Differs':
        results.push(...evaluateDiffersStrategies(digits, prices, symbol));
        break;
      case 'Match':
        results.push(...evaluateMatchStrategies(digits, symbol));
        break;
      case 'Over':
        results.push(...evaluateOverStrategies(digits, prices));
        break;
      case 'Under':
        results.push(...evaluateUnderStrategies(digits, prices));
        break;
      case 'Even':
        results.push(...evaluateParityStrategies(digits, 'Even'));
        break;
      case 'Odd':
        results.push(...evaluateParityStrategies(digits, 'Odd'));
        break;
      case 'Rise':
        results.push(...evaluateRiseFallStrategies(prices, 'Rise'));
        break;
      case 'Fall':
        results.push(...evaluateRiseFallStrategies(prices, 'Fall'));
        break;
      case 'Higher':
        results.push(...evaluateBarrierStrategies(prices, 'Higher', opts?.barriers));
        break;
      case 'Lower':
        results.push(...evaluateBarrierStrategies(prices, 'Lower', opts?.barriers));
        break;
      case 'Only Ups':
        results.push(...evaluateRunStrategies(prices, 'Only Ups'));
        break;
      case 'Only Downs':
        results.push(...evaluateRunStrategies(prices, 'Only Downs'));
        break;
      case 'Accumulator':
        results.push(...evaluateAccumulatorStrategies(prices, digits, symbol, opts?.growth));
        break;
      case 'Dual O5/U4':
      case 'Dual H/L':
      case 'Dual Only Ups/Downs':
        results.push(...evaluateDualStrategies(digits, prices, t, opts?.dualOuPredictions));
        break;
    }
  }

  return results;
}

export function pickActiveAnalysisStrategy(
  ticks: TickPoint[],
  symbol: string,
  contractType: TradeType,
  preferredStrategyId?: string,
  opts?: EvaluateAnalysisOptions
): AnalysisStrategyItem | null {
  const list = evaluateAnalysisStrategies(ticks, symbol, [contractType], opts);
  if (list.length === 0) return null;

  if (preferredStrategyId) {
    const exact = list.find((item) => item.id === preferredStrategyId);
    if (exact) return exact;
  }

  const signalRank: Record<AnalysisStrategySignalState, number> = {
    ENTER: 3,
    WATCH: 2,
    WAIT: 1,
  };
  return [...list].sort(
    (a, b) => signalRank[b.signal] - signalRank[a.signal] || b.confidence - a.confidence
  )[0];
}
