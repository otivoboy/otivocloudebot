import { computeNextFixedMartStep, roundStake } from './fixedMartingale.ts';

export interface TerminalEveryTickReconcileInput {
  won: boolean;
  baseStake: number;
  currentStake: number;
  currentStep: number;
  martEnabled: boolean;
  martMultiplier: number;
  maxMartStake?: number;
  fixedMartEnabled: boolean;
  fixedMartStakes: number[];
  fixedMinStake?: number;
  virtualEnabled: boolean;
  continuousRealAfterVirtual: boolean;
  inRecovery: boolean;
  recoveryEnabled: boolean;
  typesCount: number;
  currentTypeIndex: number;
  switchMode: 'off' | 'on_loss' | 'on_trade';
}

export interface TerminalEveryTickReconcileOutput {
  nextStep: number;
  nextStake: number;
  nextInRecovery: boolean;
  nextTypeIndex: number;
  shouldAdvanceMarket: boolean;
  advanceMarketReason: 'every trade' | 'after loss' | null;
  nextInRealPhase: boolean;
  nextVirtualLosses: number | null;
  martCapped: boolean;
  fixedCapped: boolean;
  hybridRotated: boolean;
  recoveryActivated: boolean;
  recoveryCleared: boolean;
}

export function reconcileTerminalEveryTickRealSettlement(
  input: TerminalEveryTickReconcileInput
): TerminalEveryTickReconcileOutput {
  const maxMartStake = input.maxMartStake ?? 1_000_000;
  const fixedMin = input.fixedMinStake ?? 0.01;
  const safeBase = roundStake(Math.max(0.01, Number(input.baseStake) || 0.35));
  const useMart = Boolean(input.martEnabled || input.fixedMartEnabled);

  let nextStep = Math.max(0, Math.floor(input.currentStep || 0));
  let nextStake = roundStake(Math.max(0.01, Number(input.currentStake) || safeBase));
  let nextInRecovery = Boolean(input.inRecovery);
  let nextTypeIndex = Math.max(0, Math.floor(input.currentTypeIndex || 0));
  let martCapped = false;
  let fixedCapped = false;
  let hybridRotated = false;
  let recoveryActivated = false;
  let recoveryCleared = false;

  if (input.won) {
    if (useMart || nextStep > 0 || nextStake !== safeBase) {
      nextStep = 0;
      nextStake = safeBase;
    }
    if (nextInRecovery) {
      nextInRecovery = false;
      recoveryCleared = true;
    }
  } else {
    if (input.recoveryEnabled && !nextInRecovery) {
      nextInRecovery = true;
      recoveryActivated = true;
    }
    if (input.typesCount > 1) {
      nextTypeIndex = (nextTypeIndex + 1) % input.typesCount;
      hybridRotated = true;
    }
    if (input.fixedMartEnabled) {
      const res = computeNextFixedMartStep(
        nextStep,
        input.fixedMartStakes,
        false,
        fixedMin
      );
      nextStep = res.step;
      nextStake = res.stake;
      fixedCapped = res.capped;
    } else if (input.martEnabled) {
      const candidateStep = nextStep + 1;
      const mult = Math.max(1.1, Number(input.martMultiplier) || 2.1);
      const nextRaw = roundStake(safeBase * Math.pow(mult, candidateStep));
      if (nextRaw > maxMartStake) {
        nextStep = 0;
        nextStake = safeBase;
        martCapped = true;
      } else {
        nextStep = candidateStep;
        nextStake = nextRaw;
      }
    }
  }

  let shouldAdvanceMarket = false;
  let advanceMarketReason: 'every trade' | 'after loss' | null = null;
  if (input.switchMode === 'on_trade') {
    shouldAdvanceMarket = true;
    advanceMarketReason = 'every trade';
  } else if (input.switchMode === 'on_loss' && !input.won) {
    shouldAdvanceMarket = true;
    advanceMarketReason = 'after loss';
  }

  let nextInRealPhase = true;
  let nextVirtualLosses: number | null = null;
  if (input.virtualEnabled) {
    if (input.won) {
      nextInRealPhase = false;
      nextVirtualLosses = 0;
    } else if (input.continuousRealAfterVirtual) {
      nextInRealPhase = true;
    } else {
      nextInRealPhase = false;
      nextVirtualLosses = 0;
    }
  }

  return {
    nextStep,
    nextStake,
    nextInRecovery,
    nextTypeIndex,
    shouldAdvanceMarket,
    advanceMarketReason,
    nextInRealPhase,
    nextVirtualLosses,
    martCapped,
    fixedCapped,
    hybridRotated,
    recoveryActivated,
    recoveryCleared,
  };
}
