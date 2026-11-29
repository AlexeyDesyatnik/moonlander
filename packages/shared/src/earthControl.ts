import {
  ONE_WAY_LIGHT_DELAY_S,
  ONE_WAY_LIGHT_DELAY_STEPS,
  ROUND_TRIP_LIGHT_DELAY_S,
  SIMULATION_DT_S,
} from './constants.js';
import {
  createInitialFlightState,
  resolveEffectiveThrottlePercent,
  stepFlight,
} from './simulation.js';
import { roundTime } from './time.js';
import type {
  CraftConfig,
  EarthControlFlightState,
  InFlightCommandPacket,
  InFlightTelemetryPacket,
  InitialConditions,
  PairedTelemetrySample,
} from './types.js';

export function createEarthControlFlight(
  craft: CraftConfig,
  initial: InitialConditions,
): EarthControlFlightState {
  const initialFlight = createInitialFlightState(craft, initial);

  const commandQueue: InFlightCommandPacket[] = [];
  const telemetryQueue: InFlightTelemetryPacket[] = [];

  for (let i = 0; i < ONE_WAY_LIGHT_DELAY_STEPS; i++) {
    const cmdArriveS = roundTime(i * SIMULATION_DT_S);
    commandQueue.push({
      sentAtS: roundTime(cmdArriveS - ONE_WAY_LIGHT_DELAY_S),
      arriveAtS: cmdArriveS,
      throttlePercent: 0,
      isChange: false,
    });

    const telArriveS = roundTime((i + 1) * SIMULATION_DT_S);
    telemetryQueue.push({
      emittedAtS: roundTime(telArriveS - ONE_WAY_LIGHT_DELAY_S),
      arriveAtS: telArriveS,
      state: initialFlight,
      reportsThrustChange: false,
    });
  }

  const initialSample: PairedTelemetrySample = {
    earthTimeS: 0,
    trueState: initialFlight,
    earthObservedState: initialFlight,
    operatorThrottlePercent: 0,
    appliedMoonThrottlePercent: 0,
  };

  return {
    earthTimeS: 0,
    earthStepCount: 0,
    oneWayDelayS: ONE_WAY_LIGHT_DELAY_S,
    roundTripDelayS: ROUND_TRIP_LIGHT_DELAY_S,
    status: 'in_flight',
    trueState: initialFlight,
    earthObservedState: initialFlight,
    lastOperatorThrottlePercent: 0,
    commandQueue,
    telemetryQueue,
    history: [initialSample],
  };
}

export function stepEarthControlFlight(
  state: EarthControlFlightState,
  craft: CraftConfig,
  operatorThrottlePercent: number,
): EarthControlFlightState {
  if (state.status === 'finished') {
    return state;
  }

  const clampedOperatorThrottle = Math.max(0, Math.min(100, operatorThrottlePercent));
  const nextEarthStepCount = state.earthStepCount + 1;
  const nextEarthTimeS = roundTime(nextEarthStepCount * SIMULATION_DT_S);

  // 1. Deliver the oldest Earth->Moon command packet and enqueue the operator's new command
  const deliveredCommand = state.commandQueue[0]!;
  const newCommandPacket: InFlightCommandPacket = {
    sentAtS: state.earthTimeS,
    arriveAtS: roundTime(state.earthTimeS + state.oneWayDelayS),
    throttlePercent: clampedOperatorThrottle,
    isChange: clampedOperatorThrottle !== state.lastOperatorThrottlePercent,
  };
  const nextCommandQueue: readonly InFlightCommandPacket[] = [
    ...state.commandQueue.slice(1),
    newCommandPacket,
  ];

  // 2. Advance true lunar craft physics using the delayed command
  const moonWasInFlight = state.trueState.outcome.kind === 'in_flight';
  const nextTrueState = stepFlight(state.trueState, craft, deliveredCommand.throttlePercent);
  const appliedMoonThrottlePercent = moonWasInFlight ? deliveredCommand.throttlePercent : 0;

  // 3. Deliver the oldest Moon->Earth telemetry packet and enqueue the newly emitted lunar state
  const arrivedTelemetry = state.telemetryQueue[0]!;
  const previousMoonThrottle = state.history[state.history.length - 1]!.appliedMoonThrottlePercent;
  const fuelCutoff =
    state.trueState.fuelKg > 0 &&
    nextTrueState.fuelKg === 0 &&
    state.trueState.actualThrustN > 0 &&
    nextTrueState.actualThrustN === 0;
  const commandChangedThrust =
    deliveredCommand.isChange &&
    nextTrueState.outcome.kind === 'in_flight' &&
    nextTrueState.fuelKg > 0 &&
    nextTrueState.actualThrustN !== state.trueState.actualThrustN &&
    resolveEffectiveThrottlePercent(craft, appliedMoonThrottlePercent) !==
      resolveEffectiveThrottlePercent(craft, previousMoonThrottle);
  const newTelemetryPacket: InFlightTelemetryPacket = {
    emittedAtS: nextEarthTimeS,
    arriveAtS: roundTime(nextEarthTimeS + state.oneWayDelayS),
    state: nextTrueState,
    reportsThrustChange: fuelCutoff || commandChangedThrust,
  };
  const nextTelemetryQueue: readonly InFlightTelemetryPacket[] = [
    ...state.telemetryQueue.slice(1),
    newTelemetryPacket,
  ];

  const nextEarthObservedState = arrivedTelemetry.state;
  const nextStatus = nextEarthObservedState.outcome.kind === 'in_flight' ? 'in_flight' : 'finished';

  const sample: PairedTelemetrySample = {
    earthTimeS: nextEarthTimeS,
    trueState: nextTrueState,
    earthObservedState: nextEarthObservedState,
    operatorThrottlePercent: clampedOperatorThrottle,
    appliedMoonThrottlePercent,
  };

  return {
    earthTimeS: nextEarthTimeS,
    earthStepCount: nextEarthStepCount,
    oneWayDelayS: state.oneWayDelayS,
    roundTripDelayS: state.roundTripDelayS,
    status: nextStatus,
    trueState: nextTrueState,
    earthObservedState: nextEarthObservedState,
    lastOperatorThrottlePercent: clampedOperatorThrottle,
    commandQueue: nextCommandQueue,
    telemetryQueue: nextTelemetryQueue,
    history: [...state.history, sample],
  };
}
