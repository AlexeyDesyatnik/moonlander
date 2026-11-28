import {
  ALTITUDE_CEILING_MULTIPLIER,
  MAX_FLIGHT_TIME_S,
  SIMULATION_DT_S,
} from './constants.js';
import type { CraftConfig, FlightOutcome, FlightState, InitialConditions } from './types.js';

const EPSILON = 1e-12;

function roundTime(t: number): number {
  return Math.round(t * 1e9) / 1e9;
}

/**
 * Finds the earliest time delta in [0, maxDt] where
 * h(delta) = h0 - v0 * delta - 0.5 * a * delta^2 reaches 0.
 * Returns null if the craft does not reach h = 0 within [0, maxDt].
 */
function findTouchdownDelta(
  h0: number,
  v0: number,
  accelDown: number,
  maxDt: number,
): number | null {
  if (h0 <= 0) {
    return 0;
  }

  if (Math.abs(accelDown) < EPSILON) {
    if (v0 <= 0) {
      return null;
    }
    const delta = h0 / v0;
    return delta >= 0 && delta <= maxDt ? delta : null;
  }

  // Solve 0.5 * a * delta^2 + v0 * delta - h0 = 0
  const discriminant = v0 * v0 + 2 * accelDown * h0;
  if (discriminant < 0) {
    return null;
  }

  const sqrtD = Math.sqrt(discriminant);
  const t1 = (-v0 - sqrtD) / accelDown;
  const t2 = (-v0 + sqrtD) / accelDown;

  let earliest: number | null = null;
  for (const candidate of [t1, t2]) {
    if (candidate >= -EPSILON && candidate <= maxDt + EPSILON) {
      const clamped = Math.max(0, Math.min(maxDt, candidate));
      if (earliest === null || clamped < earliest) {
        earliest = clamped;
      }
    }
  }
  return earliest;
}

function resolveTouchdownOutcome(
  touchdownSpeedMs: number,
  remainingFuelKg: number,
  craft: CraftConfig,
): FlightOutcome {
  if (touchdownSpeedMs <= craft.softLandingMaxSpeedMs) {
    return {
      kind: 'soft_landing',
      touchdownSpeedMs,
      remainingFuelKg,
      returnReserveMet: remainingFuelKg >= craft.returnReserveFuelKg,
    };
  }
  return {
    kind: 'hard_crash',
    touchdownSpeedMs,
    maxAllowedSpeedMs: craft.softLandingMaxSpeedMs,
    fuelExhausted: remainingFuelKg <= EPSILON,
  };
}

interface KinematicsSnapshot {
  readonly timeS: number;
  readonly altitudeM: number;
  readonly descentSpeedMs: number;
  readonly fuelKg: number;
}

interface SubStepResult extends KinematicsSnapshot {
  readonly landed: boolean;
}

function integrateConstantThrustSubStep(
  snapshot: KinematicsSnapshot,
  thrustN: number,
  inertialMassKg: number,
  craft: CraftConfig,
  subDt: number,
): SubStepResult {
  const accelDown = craft.gravityMs2 - thrustN / inertialMassKg;
  const burnRateKgPerS = thrustN * craft.specificFuelConsumptionKgPerNs;

  const touchdownDelta = findTouchdownDelta(
    snapshot.altitudeM,
    snapshot.descentSpeedMs,
    accelDown,
    subDt,
  );
  if (touchdownDelta !== null) {
    return {
      timeS: roundTime(snapshot.timeS + touchdownDelta),
      altitudeM: 0,
      descentSpeedMs: snapshot.descentSpeedMs + accelDown * touchdownDelta,
      fuelKg: Math.max(0, snapshot.fuelKg - burnRateKgPerS * touchdownDelta),
      landed: true,
    };
  }

  return {
    timeS: roundTime(snapshot.timeS + subDt),
    altitudeM:
      snapshot.altitudeM - snapshot.descentSpeedMs * subDt - 0.5 * accelDown * subDt * subDt,
    descentSpeedMs: snapshot.descentSpeedMs + accelDown * subDt,
    fuelKg: Math.max(0, snapshot.fuelKg - burnRateKgPerS * subDt),
    landed: false,
  };
}

export function createInitialFlightState(
  craft: CraftConfig,
  initial: InitialConditions,
): FlightState {
  return {
    timeS: 0,
    stepCount: 0,
    altitudeM: initial.altitudeM,
    descentSpeedMs: initial.descentSpeedMs,
    fuelKg: craft.initialFuelKg,
    throttlePercent: 0,
    actualThrustN: 0,
    initialAltitudeM: initial.altitudeM,
    outcome: { kind: 'in_flight' },
  };
}

export function stepFlight(
  state: FlightState,
  craft: CraftConfig,
  commandedThrottlePercent: number,
): FlightState {
  if (state.outcome.kind !== 'in_flight') {
    return state;
  }

  const clampedThrottle = Math.max(0, Math.min(100, commandedThrottlePercent));
  const inertialMassKg = craft.dryMassKg + craft.initialFuelKg;
  const hasFuel = state.fuelKg > EPSILON;
  const commandedThrustN = hasFuel ? (clampedThrottle / 100) * craft.maxThrustN : 0;
  const burnRateKgPerS = commandedThrustN * craft.specificFuelConsumptionKgPerNs;
  const dt = SIMULATION_DT_S;

  let subResult: SubStepResult;
  let endThrustN = commandedThrustN;
  let endThrottlePercent = hasFuel ? clampedThrottle : 0;

  if (burnRateKgPerS > EPSILON && burnRateKgPerS * dt >= state.fuelKg - EPSILON) {
    // Fuel runs out during (or at the exact end of) this step
    const burnDt = Math.min(dt, state.fuelKg / burnRateKgPerS);
    const poweredPart = integrateConstantThrustSubStep(
      state,
      commandedThrustN,
      inertialMassKg,
      craft,
      burnDt,
    );

    if (poweredPart.landed) {
      subResult = poweredPart;
    } else {
      const coastDt = dt - burnDt;
      if (coastDt > EPSILON) {
        subResult = integrateConstantThrustSubStep(
          { ...poweredPart, fuelKg: 0 },
          0,
          inertialMassKg,
          craft,
          coastDt,
        );
      } else {
        subResult = { ...poweredPart, fuelKg: 0 };
      }
    }
    endThrustN = 0;
    endThrottlePercent = 0;
  } else {
    subResult = integrateConstantThrustSubStep(
      state,
      commandedThrustN,
      inertialMassKg,
      craft,
      dt,
    );
  }

  const nextStepCount = state.stepCount + 1;

  if (subResult.landed) {
    return {
      timeS: subResult.timeS,
      stepCount: nextStepCount,
      altitudeM: 0,
      descentSpeedMs: subResult.descentSpeedMs,
      fuelKg: subResult.fuelKg,
      throttlePercent: 0,
      actualThrustN: 0,
      initialAltitudeM: state.initialAltitudeM,
      outcome: resolveTouchdownOutcome(subResult.descentSpeedMs, subResult.fuelKg, craft),
    };
  }

  const nextTimeS = roundTime(nextStepCount * dt);
  const altitudeCeilingM = state.initialAltitudeM * ALTITUDE_CEILING_MULTIPLIER;

  if (subResult.altitudeM > altitudeCeilingM) {
    return {
      timeS: nextTimeS,
      stepCount: nextStepCount,
      altitudeM: subResult.altitudeM,
      descentSpeedMs: subResult.descentSpeedMs,
      fuelKg: subResult.fuelKg,
      throttlePercent: 0,
      actualThrustN: 0,
      initialAltitudeM: state.initialAltitudeM,
      outcome: { kind: 'out_of_bounds', reason: 'altitude_ceiling' },
    };
  }

  if (nextTimeS >= MAX_FLIGHT_TIME_S - EPSILON) {
    return {
      timeS: nextTimeS,
      stepCount: nextStepCount,
      altitudeM: subResult.altitudeM,
      descentSpeedMs: subResult.descentSpeedMs,
      fuelKg: subResult.fuelKg,
      throttlePercent: 0,
      actualThrustN: 0,
      initialAltitudeM: state.initialAltitudeM,
      outcome: { kind: 'out_of_bounds', reason: 'time_limit' },
    };
  }

  return {
    timeS: nextTimeS,
    stepCount: nextStepCount,
    altitudeM: subResult.altitudeM,
    descentSpeedMs: subResult.descentSpeedMs,
    fuelKg: subResult.fuelKg,
    throttlePercent: endThrottlePercent,
    actualThrustN: endThrustN,
    initialAltitudeM: state.initialAltitudeM,
    outcome: { kind: 'in_flight' },
  };
}
