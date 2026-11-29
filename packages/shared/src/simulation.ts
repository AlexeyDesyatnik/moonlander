import {
  ALTITUDE_CEILING_MULTIPLIER,
  MAX_FLIGHT_TIME_S,
  SIMULATION_DT_S,
} from './constants.js';
import { roundTime } from './time.js';
import type { CraftConfig, FlightOutcome, FlightState, InitialConditions } from './types.js';

const EPSILON = 1e-12;
const TANGENT_ALTITUDE_TOLERANCE_M = 1e-9;
const GAUSS_LEGENDRE_5 = [
  { node: 0, weight: 0.5688888888888889 },
  { node: 0.5384693101056831, weight: 0.4786286704993665 },
  { node: -0.5384693101056831, weight: 0.4786286704993665 },
  { node: 0.906179845938664, weight: 0.2369268850561891 },
  { node: -0.906179845938664, weight: 0.2369268850561891 },
] as const;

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

  if (v0 <= 0 && accelDown <= 0) {
    return null;
  }

  // Solve 0.5 * a * delta^2 + v0 * delta - h0 = 0
  const rawDiscriminant = v0 * v0 + 2 * accelDown * h0;
  let delta: number;
  if (rawDiscriminant < 0) {
    // Allow for floating-point error when the trajectory is tangent to the surface.
    const apexAltitudeM = rawDiscriminant / (2 * accelDown);
    if (apexAltitudeM > TANGENT_ALTITUDE_TOLERANCE_M) {
      return null;
    }
    delta = -v0 / accelDown;
  } else {
    const sqrtD = Math.sqrt(rawDiscriminant);
    // Use the equivalent root that avoids subtracting nearly equal numbers.
    delta = v0 >= 0 ? (2 * h0) / (v0 + sqrtD) : (sqrtD - v0) / accelDown;
  }

  return delta >= 0 && delta <= maxDt + EPSILON ? Math.min(maxDt, delta) : null;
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
          timeS: start.timeS + apexDelta,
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
      timeS: snapshot.timeS + touchdownDelta,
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
    timeS: snapshot.timeS + subDt,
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

function bisectSignChange(valueAt: (timeS: number) => number, lo: number, hi: number): number {
  const rising = valueAt(lo) < 0;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const value = valueAt(mid);
    if (value === 0) {
      return mid;
    }
    if ((value < 0) === rising) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

/** Finds zeros between boundaries on which the function is monotone. */
function findInteriorZeros(
  valueAt: (timeS: number) => number,
  boundaries: readonly number[],
): number[] {
  const zeros: number[] = [];
  let left = boundaries[0]!;
  let leftValue = valueAt(left);
  for (let i = 1; i < boundaries.length; i++) {
    const right = boundaries[i]!;
    const rightValue = valueAt(right);
    if ((leftValue < 0 && rightValue > 0) || (leftValue > 0 && rightValue < 0)) {
      zeros.push(bisectSignChange(valueAt, left, right));
    } else if (rightValue === 0 && i < boundaries.length - 1) {
      zeros.push(right);
    }
    left = right;
    leftValue = rightValue;
  }
  return zeros;
}

function integrateThrustSubStep(
  start: KinematicsSnapshot,
  thrustN: number,
  thrustSlopeNPerS: number,
  craft: CraftConfig,
  durationS: number,
): SubStepResult {
  const variableMass = craft.league === 'testers';
  const initialMassKg = craft.dryMassKg + (variableMass ? start.fuelKg : craft.initialFuelKg);
  const k = craft.specificFuelConsumptionKgPerNs;
  const g = craft.gravityMs2;
  const massChanges = variableMass && k > 0;
  if (thrustSlopeNPerS === 0 && (thrustN === 0 || !massChanges)) {
    return integrateConstantThrustSubStep(start, thrustN, initialMassKg, craft, durationS);
  }
  if (start.altitudeM <= 0) {
    return { ...start, altitudeM: 0, landed: true, peakSnapshot: start };
  }

  const impulseAt = (t: number) => t * (thrustN + 0.5 * thrustSlopeNPerS * t);
  const fuelBurnedAt = (t: number) => Math.min(start.fuelKg, k * impulseAt(t));
  const thrustVelocityAt = (t: number) =>
    massChanges ? -Math.log1p(-fuelBurnedAt(t) / initialMassKg) / k : impulseAt(t) / initialMassKg;
  const speedAt = (t: number) => start.descentSpeedMs + g * t - thrustVelocityAt(t);
  const altitudeAt = (t: number) => {
    const half = t / 2;
    // Integrate the velocity contribution from thrust on this segment (at most 0.1 s).
    const thrustDisplacementM = massChanges
      ? half * GAUSS_LEGENDRE_5.reduce(
          (sum, { node, weight }) => sum + weight * thrustVelocityAt(half * (1 + node)),
          0,
        )
      : (t * t * (thrustN / 2 + (thrustSlopeNPerS * t) / 6)) / initialMassKg;
    return start.altitudeM - t * (start.descentSpeedMs + 0.5 * g * t) + thrustDisplacementM;
  };
  const snapshotAt = (t: number): KinematicsSnapshot => ({
    timeS: start.timeS + t,
    altitudeM: altitudeAt(t),
    descentSpeedMs: speedAt(t),
    fuelKg: start.fuelKg - fuelBurnedAt(t),
  });

  // Acceleration changes sign where g*m(t) - F(t) = 0. This numerator is
  // quadratic and can change monotonicity at most once on a linear ramp.
  const accelNumeratorAt = (t: number) =>
    g * (initialMassKg - (massChanges ? fuelBurnedAt(t) : 0)) - (thrustN + thrustSlopeNPerS * t);
  const accelVertexS = massChanges && g > 0 && thrustSlopeNPerS !== 0
    ? -1 / (g * k) - thrustN / thrustSlopeNPerS
    : 0;
  const accelBoundaries = accelVertexS > 0 && accelVertexS < durationS
    ? [0, accelVertexS, durationS]
    : [0, durationS];
  const speedZeros = findInteriorZeros(speedAt, [
    0,
    ...findInteriorZeros(accelNumeratorAt, accelBoundaries),
    durationS,
  ]);

  let previous = start;
  let previousTimeS = 0;
  let peakSnapshot = start;
  for (const timeS of [...speedZeros, durationS]) {
    const next = snapshotAt(timeS);
    if (next.altitudeM <= 0) {
      const touchdownTimeS = next.altitudeM === 0
        ? timeS
        : bisectSignChange(altitudeAt, previousTimeS, timeS);
      const touchdown = snapshotAt(touchdownTimeS);
      const touchdownSpeedMs = Math.abs(touchdown.descentSpeedMs) < 1e-9 ? 0 : touchdown.descentSpeedMs;
      return { ...touchdown, altitudeM: 0, descentSpeedMs: touchdownSpeedMs, landed: true, peakSnapshot };
    }
    if (
      timeS < durationS &&
      next.altitudeM <= TANGENT_ALTITUDE_TOLERANCE_M &&
      next.altitudeM < previous.altitudeM
    ) {
      return { ...next, altitudeM: 0, descentSpeedMs: 0, landed: true, peakSnapshot };
    }
    if (next.altitudeM >= peakSnapshot.altitudeM) {
      peakSnapshot = next;
    }
    previous = next;
    previousTimeS = timeS;
  }
  return { ...previous, landed: false, peakSnapshot };
}

export function resolveEffectiveThrottlePercent(
  craft: CraftConfig,
  clampedCommandedThrottle: number,
): number {
  return clampedCommandedThrottle > 0
    ? Math.max(craft.minThrottlePercent, clampedCommandedThrottle)
    : 0;
}

function integrateFlightStep(
  state: FlightState,
  craft: CraftConfig,
  clampedCommandedThrottle: number,
  dt: number,
): SubStepResult & { readonly actualThrustN: number } {
  const hasFuel = state.fuelKg > EPSILON;
  const targetThrustN = hasFuel
    ? (resolveEffectiveThrottlePercent(craft, clampedCommandedThrottle) / 100) * craft.maxThrustN
    : 0;
  const rateNPerS = craft.maxThrustRateNPerS;
  const k = craft.specificFuelConsumptionKgPerNs;
  let thrustN = hasFuel && rateNPerS !== null ? state.actualThrustN : targetThrustN;
  let remainingS = dt;
  let result: SubStepResult = { ...state, landed: false, peakSnapshot: state };

  // There can be a ramp, a hold at target thrust, and a coast after fuel cutoff.
  while (remainingS > 0 && !result.landed) {
    const deltaThrustN = targetThrustN - thrustN;
    const slope = result.fuelKg > EPSILON ? Math.sign(deltaThrustN) * (rateNPerS ?? 0) : 0;
    const timeToTargetS = slope === 0 ? Infinity : deltaThrustN / slope;
    const segmentS = Math.min(remainingS, timeToTargetS);
    const segmentEndThrustN = timeToTargetS <= segmentS ? targetThrustN : thrustN + slope * segmentS;
    const segmentFuelKg = k * segmentS * (thrustN + segmentEndThrustN) / 2;
    const cutsOff = segmentFuelKg > 0 && segmentFuelKg >= result.fuelKg;
    // Solve F0*t + slope*t²/2 = fuel / k for a cutoff inside the segment.
    const availableImpulseNs = cutsOff ? result.fuelKg / k : 0;
    const cutoffThrustN = cutsOff
      ? Math.sqrt(Math.max(0, thrustN * thrustN + 2 * slope * availableImpulseNs))
      : 0;
    const durationS = cutsOff
      ? Math.min(segmentS, 2 * availableImpulseNs / (thrustN + cutoffThrustN))
      : segmentS;
    const next = integrateThrustSubStep(result, thrustN, slope, craft, durationS);
    result = {
      ...next,
      fuelKg: cutsOff && !next.landed ? 0 : next.fuelKg,
      peakSnapshot: next.peakSnapshot.altitudeM >= result.peakSnapshot.altitudeM
        ? next.peakSnapshot
        : result.peakSnapshot,
    };
    remainingS -= durationS;
    thrustN = cutsOff ? 0 : segmentEndThrustN;
  }
  return { ...result, actualThrustN: thrustN };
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
  const dt = SIMULATION_DT_S;
  const subResult = integrateFlightStep(state, craft, clampedThrottle, dt);

  const nextStepCount = state.stepCount + 1;

  if (subResult.landed) {
    return {
      timeS: roundTime(subResult.timeS),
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
      timeS: roundTime(subResult.peakSnapshot.timeS),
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
    throttlePercent: craft.maxThrustN > 0 ? (subResult.actualThrustN / craft.maxThrustN) * 100 : 0,
    actualThrustN: subResult.actualThrustN,
    initialAltitudeM: state.initialAltitudeM,
    outcome: { kind: 'in_flight' },
  };
}
