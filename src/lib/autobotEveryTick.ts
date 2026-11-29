import type { AutoBotContractType, AutoBotSignalQueueItem } from '../types/autobot.ts';

export type AutoBotEveryTickContract =
  | AutoBotContractType
  | AutoBotSignalQueueItem['contractType']
  | 'digitdiff'
  | 'digitmatch'
  | 'digitover'
  | 'digitunder'
  | 'digiteven'
  | 'digitodd'
  | 'dual_ou';

export function isAutoBotEveryTickSupportedContract(
  contractType: string | undefined | null
): boolean {
  const norm = String(contractType || '').toLowerCase();
  if (!norm || norm === 'accumulator' || norm === 'accu') return false;
  return (
    norm === 'digitdiff' ||
    norm === 'digitmatch' ||
    norm === 'digitover' ||
    norm === 'digitunder' ||
    norm === 'digiteven' ||
    norm === 'digitodd' ||
    norm === 'dual_ou' ||
    norm === 'over_under'
  );
}

export function resolveAutoBotTradeDuration(params: {
  tradeOnEveryTick: boolean;
  tradeDuration: number;
  isRandomTicks: boolean;
  contractType: string;
  randomFn?: () => number;
}): number | undefined {
  const norm = String(params.contractType || '').toLowerCase();
  if (norm === 'accumulator' || norm === 'accu') {
    return undefined;
  }
  if (params.tradeOnEveryTick && isAutoBotEveryTickSupportedContract(norm)) {
    return 1;
  }
  if (params.isRandomTicks) {
    const rng = params.randomFn ? params.randomFn() : Math.random();
    const clampedRng = Math.min(0.9999999, Math.max(0, Number.isFinite(rng) ? rng : 0));
    return Math.floor(clampedRng * 10) + 1;
  }
  const dur = Math.round(Number(params.tradeDuration) || 1);
  return Math.min(10, Math.max(1, dur));
}

export function evaluateAutoBotEveryTickOutcome(
  contractType: AutoBotSignalQueueItem['contractType'] | string,
  prediction: number,
  prediction2: number | undefined,
  digit: number
): { won: boolean; reason: string } {
  const norm = String(contractType || '').toUpperCase();
  const d = Math.max(0, Math.min(9, Math.floor(Number(digit) || 0)));
  const pred = Math.max(0, Math.min(9, Math.floor(Number(prediction) || 0)));
  const pred2 = Math.max(
    1,
    Math.min(9, Math.floor(prediction2 !== undefined ? Number(prediction2) : 4))
  );

  switch (norm) {
    case 'DIGITDIFF': {
      const won = d !== pred;
      return {
        won,
        reason: won ? `Digit ${d} ≠ ${pred}` : `Digit ${d} = ${pred}`,
      };
    }
    case 'DIGITMATCH': {
      const won = d === pred;
      return {
        won,
        reason: won ? `Digit ${d} = ${pred}` : `Digit ${d} ≠ ${pred}`,
      };
    }
    case 'DIGITOVER': {
      const won = d > pred;
      return {
        won,
        reason: won ? `Digit ${d} > ${pred}` : `Digit ${d} ≤ ${pred}`,
      };
    }
    case 'DIGITUNDER': {
      const won = d < pred;
      return {
        won,
        reason: won ? `Digit ${d} < ${pred}` : `Digit ${d} ≥ ${pred}`,
      };
    }
    case 'DIGITEVEN': {
      const won = d % 2 === 0;
      return {
        won,
        reason: `Digit ${d} (${won ? 'Even' : 'Odd'})`,
      };
    }
    case 'DIGITODD': {
      const won = d % 2 === 1;
      return {
        won,
        reason: `Digit ${d} (${won ? 'Odd' : 'Even'})`,
      };
    }
    case 'DUAL_OU': {
      const won = d > pred || d < pred2;
      return {
        won,
        reason: won ? `Digit ${d} (O${pred}/U${pred2} Hit)` : `Digit ${d} (O${pred}/U${pred2} Miss)`,
      };
    }
    default: {
      const won = d !== pred;
      return {
        won,
        reason: won ? `Digit ${d} ≠ ${pred}` : `Digit ${d} = ${pred}`,
      };
    }
  }
}

export function computeNextEveryTickMartingaleStake(params: {
  currentStake: number;
  baseStake: number;
  won: boolean;
  martingaleMultiplier: number;
  maxStake?: number;
  minStake?: number;
}): { nextStake: number; capped: boolean } {
  const minStake = params.minStake ?? 0.35;
  const maxStake = params.maxStake ?? 9130;
  const safeBase = Math.max(minStake, Math.round((Number(params.baseStake) || minStake) * 100) / 100);

  if (params.won) {
    return { nextStake: safeBase, capped: false };
  }

  const mult = Number(params.martingaleMultiplier) || 1;
  if (mult <= 1) {
    return {
      nextStake: Math.max(minStake, Math.round((Number(params.currentStake) || safeBase) * 100) / 100),
      capped: false,
    };
  }

  const multiplied = Math.round((Number(params.currentStake) || safeBase) * mult * 100) / 100;
  if (multiplied > maxStake) {
    return { nextStake: safeBase, capped: true };
  }
  return { nextStake: Math.max(minStake, multiplied), capped: false };
}

export function shouldSerializeEveryTickRecovery(params: {
  everyTickStep: number;
  martingaleMultiplier: number;
  isRecoveryStreakModeEnabled: boolean;
  inFlightMartGen: number | null;
  currentMartGen: number;
}): boolean {
  if (params.everyTickStep <= 0) return false;
  const hasRecoveryScaling =
    Number(params.martingaleMultiplier) > 1 || Boolean(params.isRecoveryStreakModeEnabled);
  if (!hasRecoveryScaling) return false;
  return params.inFlightMartGen === params.currentMartGen;
}

export type EveryTickSettlementAction =
  | 'reset_to_base'
  | 'ignore_stale_win'
  | 'escalate'
  | 'already_escalated'
  | 'concurrent_loss_recorded';

export function reconcileEveryTickSettlement(params: {
  won: boolean;
  tradeStep: number;
  tradeMartGen: number;
  escalatedToGen?: number;
  currentStep: number;
  currentGen: number;
  currentStake: number;
  baseStake: number;
  consecLosses: number;
  martingaleMultiplier: number;
  hasDispatchedCurrentGen: boolean;
  hasConfirmedDerivLoss?: boolean;
  maxStake?: number;
  minStake?: number;
}): {
  action: EveryTickSettlementAction;
  nextStep: number;
  nextGen: number;
  nextStake: number;
  nextConsecLosses: number;
  capped: boolean;
  shouldClearRecoveryLocks: boolean;
} {
  const minStake = params.minStake ?? 0.35;
  const safeBase = Math.max(minStake, Math.round((Number(params.baseStake) || minStake) * 100) / 100);
  const safeCurrentStake = Math.max(
    minStake,
    Math.round((Number(params.currentStake) || safeBase) * 100) / 100
  );

  if (params.won) {
    if (params.currentStep === 0) {
      return {
        action: 'reset_to_base',
        nextStep: 0,
        nextGen: params.currentGen,
        nextStake: safeBase,
        nextConsecLosses: 0,
        capped: false,
        shouldClearRecoveryLocks: true,
      };
    }

    const isGenuineActiveGenWin =
      params.tradeMartGen === params.currentGen && params.tradeStep >= params.currentStep;
    const isUnconfirmedTickLossFalseAlarm =
      !params.hasConfirmedDerivLoss &&
      params.escalatedToGen !== undefined &&
      params.escalatedToGen === params.currentGen &&
      !params.hasDispatchedCurrentGen;

    if (isGenuineActiveGenWin || isUnconfirmedTickLossFalseAlarm) {
      return {
        action: 'reset_to_base',
        nextStep: 0,
        nextGen: params.currentGen + 1,
        nextStake: safeBase,
        nextConsecLosses: 0,
        capped: false,
        shouldClearRecoveryLocks: true,
      };
    }

    return {
      action: 'ignore_stale_win',
      nextStep: params.currentStep,
      nextGen: params.currentGen,
      nextStake: safeCurrentStake,
      nextConsecLosses: params.consecLosses,
      capped: false,
      shouldClearRecoveryLocks: false,
    };
  }

  if (params.escalatedToGen !== undefined) {
    return {
      action: 'already_escalated',
      nextStep: params.currentStep,
      nextGen: params.currentGen,
      nextStake: safeCurrentStake,
      nextConsecLosses: params.consecLosses,
      capped: false,
      shouldClearRecoveryLocks: false,
    };
  }

  if (params.currentStep === 0 || params.tradeMartGen === params.currentGen) {
    const martRes = computeNextEveryTickMartingaleStake({
      currentStake: safeCurrentStake,
      baseStake: safeBase,
      won: false,
      martingaleMultiplier: params.martingaleMultiplier,
      maxStake: params.maxStake,
      minStake,
    });
    return {
      action: 'escalate',
      nextStep: martRes.capped ? 0 : params.currentStep + 1,
      nextGen: params.currentGen + 1,
      nextStake: martRes.nextStake,
      nextConsecLosses: params.consecLosses + 1,
      capped: martRes.capped,
      shouldClearRecoveryLocks: false,
    };
  }

  return {
    action: 'concurrent_loss_recorded',
    nextStep: params.currentStep,
    nextGen: params.currentGen,
    nextStake: safeCurrentStake,
    nextConsecLosses: params.consecLosses + 1,
    capped: false,
    shouldClearRecoveryLocks: false,
  };
}

