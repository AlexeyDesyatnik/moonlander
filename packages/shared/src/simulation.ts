import {
  ALTITUDE_CEILING_MULTIPLIER,
  MAX_FLIGHT_TIME_S,
  SIMULATION_DT_S,
} from './constants.js';
import { roundTime } from './time.js';
import type { CraftConfig, FlightOutcome, FlightState, InitialConditions } from './types.js';

const EPSILON = 1e-12;
const TANGENT_ALTITUDE_TOLERANCE_M = 1e-9;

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
  const rawDiscriminant = v0 * v0 + 2 * accelDown * h0;
  if (rawDiscriminant < 0) {
    // Only upward acceleration (accelDown < 0) can yield rawDiscriminant < 0 for h0 > 0.
    // Accept near-zero tangent roots only when true apex altitude h_apex = D / (2 * a) <= 1 nm.
    const apexAltitudeM = rawDiscriminant / (2 * accelDown);
    if (apexAltitudeM > TANGENT_ALTITUDE_TOLERANCE_M) {
      return null;
    }
  }

  const sqrtD = rawDiscriminant > 0 ? Math.sqrt(rawDiscriminant) : 0;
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
  readonly peakSnapshot: KinematicsSnapshot;
}

function computeSubStepPeakSnapshot(
  start: KinematicsSnapshot,
  end: KinematicsSnapshot,
  accelDown: number,
  burnRateKgPerS: number,
  durationS: number,
): KinematicsSnapshot {
  let peak: KinematicsSnapshot = end.altitudeM >= start.altitudeM ? end : start;
  if (start.descentSpeedMs < 0 && accelDown > EPSILON) {
    const apexDelta = -start.descentSpeedMs / accelDown;
    if (apexDelta > 0 && apexDelta < durationS) {
      const apexAltitudeM =
        start.altitudeM + (start.descentSpeedMs * start.descentSpeedMs) / (2 * accelDown);
      if (apexAltitudeM > peak.altitudeM) {
        peak = {
          timeS: roundTime(start.timeS + apexDelta),
          altitudeM: apexAltitudeM,
          descentSpeedMs: 0,
          fuelKg: Math.max(0, start.fuelKg - burnRateKgPerS * apexDelta),
        };
      }
    }
  }
  return peak;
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
    const rawTouchdownSpeed = snapshot.descentSpeedMs + accelDown * touchdownDelta;
    const endSnapshot: KinematicsSnapshot = {
      timeS: roundTime(snapshot.timeS + touchdownDelta),
      altitudeM: 0,
      descentSpeedMs: Math.abs(rawTouchdownSpeed) < 1e-9 ? 0 : rawTouchdownSpeed,
      fuelKg: Math.max(0, snapshot.fuelKg - burnRateKgPerS * touchdownDelta),
    };
    return {
      ...endSnapshot,
      landed: true,
      peakSnapshot: computeSubStepPeakSnapshot(
        snapshot,
        endSnapshot,
        accelDown,
        burnRateKgPerS,
        touchdownDelta,
      ),
    };
  }

  const endAltitudeM =
    snapshot.altitudeM - snapshot.descentSpeedMs * subDt - 0.5 * accelDown * subDt * subDt;
  const endSnapshot: KinematicsSnapshot = {
    timeS: roundTime(snapshot.timeS + subDt),
    altitudeM: endAltitudeM,
    descentSpeedMs: snapshot.descentSpeedMs + accelDown * subDt,
    fuelKg: Math.max(0, snapshot.fuelKg - burnRateKgPerS * subDt),
  };

  return {
    ...endSnapshot,
    landed: false,
    peakSnapshot: computeSubStepPeakSnapshot(
      snapshot,
      endSnapshot,
      accelDown,
      burnRateKgPerS,
      subDt,
    ),
  };
}

export function resolveEffectiveThrottlePercent(
  craft: CraftConfig,
  clampedCommandedThrottle: number,
): number {
  return clampedCommandedThrottle > 0
    ? Math.max(craft.minThrottlePercent, clampedCommandedThrottle)
    : 0;
}

function computeStepThrustN(
  currentThrustN: number,
  clampedCommandedThrottle: number,
  hasFuel: boolean,
  craft: CraftConfig,
  dt: number,
): number {
  if (!hasFuel) {
    return 0;
  }

  const effectiveTargetThrottle = resolveEffectiveThrottlePercent(craft, clampedCommandedThrottle);
  const targetThrustN = (effectiveTargetThrottle / 100) * craft.maxThrustN;

  if (craft.maxThrustRateNPerS === null) {
    return targetThrustN;
  }

  const maxDeltaThrustN = craft.maxThrustRateNPerS * dt;
  const deltaThrustN = targetThrustN - currentThrustN;
  if (Math.abs(deltaThrustN) <= maxDeltaThrustN + EPSILON) {
    return targetThrustN;
  }

  const stepped = currentThrustN + Math.sign(deltaThrustN) * maxDeltaThrustN;
  return Math.max(0, Math.min(craft.maxThrustN, stepped));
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
  const inertialMassKg =
    craft.league === 'testers'
      ? craft.dryMassKg + state.fuelKg
      : craft.dryMassKg + craft.initialFuelKg;
  const hasFuel = state.fuelKg > EPSILON;
  const dt = SIMULATION_DT_S;
  const stepThrustN = computeStepThrustN(
    state.actualThrustN,
    clampedThrottle,
    hasFuel,
    craft,
    dt,
  );
  const burnRateKgPerS = stepThrustN * craft.specificFuelConsumptionKgPerNs;

  let subResult: SubStepResult;
  let endThrustN = stepThrustN;
  let endThrottlePercent =
    hasFuel && craft.maxThrustN > 0 ? (stepThrustN / craft.maxThrustN) * 100 : 0;

  if (burnRateKgPerS > EPSILON && burnRateKgPerS * dt >= state.fuelKg - EPSILON) {
    // Fuel runs out during (or at the exact end of) this step
    const burnDt = Math.min(dt, state.fuelKg / burnRateKgPerS);
    const poweredPart = integrateConstantThrustSubStep(
      state,
      stepThrustN,
      inertialMassKg,
      craft,
      burnDt,
    );

    if (poweredPart.landed) {
      subResult = poweredPart;
    } else {
      const coastDt = dt - burnDt;
      if (coastDt > EPSILON) {
        const dryInertialMassKg =
          craft.league === 'testers' ? craft.dryMassKg : inertialMassKg;
        const coastPart = integrateConstantThrustSubStep(
          { ...poweredPart, fuelKg: 0 },
          0,
          dryInertialMassKg,
          craft,
          coastDt,
        );
        subResult = {
          ...coastPart,
          peakSnapshot:
            coastPart.peakSnapshot.altitudeM >= poweredPart.peakSnapshot.altitudeM
              ? coastPart.peakSnapshot
              : poweredPart.peakSnapshot,
        };
      } else {
        subResult = { ...poweredPart, fuelKg: 0 };
      }
    }
    endThrustN = 0;
    endThrottlePercent = 0;
  } else {
    subResult = integrateConstantThrustSubStep(
      state,
      stepThrustN,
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

  if (subResult.peakSnapshot.altitudeM > altitudeCeilingM) {
    return {
      timeS: subResult.peakSnapshot.timeS,
      stepCount: nextStepCount,
      altitudeM: subResult.peakSnapshot.altitudeM,
      descentSpeedMs: subResult.peakSnapshot.descentSpeedMs,
      fuelKg: subResult.peakSnapshot.fuelKg,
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
