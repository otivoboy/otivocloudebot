import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileTerminalEveryTickRealSettlement } from './terminalEveryTick.ts';

test('reconcileTerminalEveryTickRealSettlement resets Martingale stake back to base on win after recovery', () => {
  const afterLoss = reconcileTerminalEveryTickRealSettlement({
    won: false,
    baseStake: 1,
    currentStake: 1,
    currentStep: 0,
    martEnabled: true,
    martMultiplier: 7,
    fixedMartEnabled: false,
    fixedMartStakes: [],
    virtualEnabled: false,
    continuousRealAfterVirtual: false,
    inRecovery: false,
    recoveryEnabled: false,
    typesCount: 1,
    currentTypeIndex: 0,
    switchMode: 'on_trade',
  });

  assert.equal(afterLoss.nextStep, 1);
  assert.equal(afterLoss.nextStake, 7);
  assert.equal(afterLoss.shouldAdvanceMarket, true);

  const afterRecoveryWin = reconcileTerminalEveryTickRealSettlement({
    won: true,
    baseStake: 1,
    currentStake: afterLoss.nextStake,
    currentStep: afterLoss.nextStep,
    martEnabled: true,
    martMultiplier: 7,
    fixedMartEnabled: false,
    fixedMartStakes: [],
    virtualEnabled: false,
    continuousRealAfterVirtual: false,
    inRecovery: afterLoss.nextInRecovery,
    recoveryEnabled: false,
    typesCount: 1,
    currentTypeIndex: 0,
    switchMode: 'on_trade',
  });

  assert.equal(afterRecoveryWin.nextStep, 0);
  assert.equal(afterRecoveryWin.nextStake, 1);
  assert.equal(afterRecoveryWin.nextInRecovery, false);
  assert.equal(afterRecoveryWin.shouldAdvanceMarket, true);
});

test('reconcileTerminalEveryTickRealSettlement handles Fixed Martingale escalation, cap reset, and recovery clearing', () => {
  const ladder = [0.35, 0.39, 0.84];

  const loss1 = reconcileTerminalEveryTickRealSettlement({
    won: false,
    baseStake: 0.35,
    currentStake: 0.35,
    currentStep: 0,
    martEnabled: false,
    martMultiplier: 2.1,
    fixedMartEnabled: true,
    fixedMartStakes: ladder,
    virtualEnabled: false,
    continuousRealAfterVirtual: false,
    inRecovery: false,
    recoveryEnabled: true,
    typesCount: 2,
    currentTypeIndex: 0,
    switchMode: 'on_loss',
  });

  assert.equal(loss1.nextStep, 1);
  assert.equal(loss1.nextStake, 0.39);
  assert.equal(loss1.nextInRecovery, true);
  assert.equal(loss1.recoveryActivated, true);
  assert.equal(loss1.nextTypeIndex, 1);
  assert.equal(loss1.hybridRotated, true);
  assert.equal(loss1.shouldAdvanceMarket, true);
  assert.equal(loss1.advanceMarketReason, 'after loss');

  const win1 = reconcileTerminalEveryTickRealSettlement({
    won: true,
    baseStake: 0.35,
    currentStake: loss1.nextStake,
    currentStep: loss1.nextStep,
    martEnabled: false,
    martMultiplier: 2.1,
    fixedMartEnabled: true,
    fixedMartStakes: ladder,
    virtualEnabled: false,
    continuousRealAfterVirtual: false,
    inRecovery: loss1.nextInRecovery,
    recoveryEnabled: true,
    typesCount: 2,
    currentTypeIndex: loss1.nextTypeIndex,
    switchMode: 'on_loss',
  });

  assert.equal(win1.nextStep, 0);
  assert.equal(win1.nextStake, 0.35);
  assert.equal(win1.nextInRecovery, false);
  assert.equal(win1.recoveryCleared, true);
  assert.equal(win1.shouldAdvanceMarket, false);
});

test('reconcileTerminalEveryTickRealSettlement handles Virtual filter cont=true and cont=false cleanly', () => {
  // Virtual cont=true: loss keeps real phase active and steps stake; win returns to virtual at base
  const vContLoss = reconcileTerminalEveryTickRealSettlement({
    won: false,
    baseStake: 1,
    currentStake: 1,
    currentStep: 0,
    martEnabled: true,
    martMultiplier: 2.5,
    fixedMartEnabled: false,
    fixedMartStakes: [],
    virtualEnabled: true,
    continuousRealAfterVirtual: true,
    inRecovery: false,
    recoveryEnabled: false,
    typesCount: 1,
    currentTypeIndex: 0,
    switchMode: 'off',
  });

  assert.equal(vContLoss.nextInRealPhase, true);
  assert.equal(vContLoss.nextStep, 1);
  assert.equal(vContLoss.nextStake, 2.5);

  const vContWin = reconcileTerminalEveryTickRealSettlement({
    won: true,
    baseStake: 1,
    currentStake: vContLoss.nextStake,
    currentStep: vContLoss.nextStep,
    martEnabled: true,
    martMultiplier: 2.5,
    fixedMartEnabled: false,
    fixedMartStakes: [],
    virtualEnabled: true,
    continuousRealAfterVirtual: true,
    inRecovery: false,
    recoveryEnabled: false,
    typesCount: 1,
    currentTypeIndex: 0,
    switchMode: 'off',
  });

  assert.equal(vContWin.nextInRealPhase, false);
  assert.equal(vContWin.nextVirtualLosses, 0);
  assert.equal(vContWin.nextStep, 0);
  assert.equal(vContWin.nextStake, 1);

  // Virtual cont=false: loss escalates stake AND returns to virtual phase for next trigger
  const vSingleLoss = reconcileTerminalEveryTickRealSettlement({
    won: false,
    baseStake: 1,
    currentStake: 1,
    currentStep: 0,
    martEnabled: true,
    martMultiplier: 2.5,
    fixedMartEnabled: false,
    fixedMartStakes: [],
    virtualEnabled: true,
    continuousRealAfterVirtual: false,
    inRecovery: false,
    recoveryEnabled: false,
    typesCount: 1,
    currentTypeIndex: 0,
    switchMode: 'off',
  });

  assert.equal(vSingleLoss.nextInRealPhase, false);
  assert.equal(vSingleLoss.nextVirtualLosses, 0);
  assert.equal(vSingleLoss.nextStep, 1);
  assert.equal(vSingleLoss.nextStake, 2.5);
});
