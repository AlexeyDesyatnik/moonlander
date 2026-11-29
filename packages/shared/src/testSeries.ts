import {
  DEFAULT_AUTOPILOT_LIMITS,
  validateAutopilotProgram,
  AutopilotProgramError,
  type AutopilotLimits,
  type AutopilotProgram,
} from './autopilot.js';
import {
  runProvingGroundFlight,
  type ProvingGroundSample,
  type ProvingGroundWarningEvent,
} from './provingGround.js';
import { createSeededRng, pickStepped } from './rng.js';
import type { CraftConfig, FlightState, InitialConditions, League } from './types.js';

export const TEST_SERIES_SCENARIO_COUNT = 5;
const BISECTION_STEPS = 64;
const SMALL_SERIES_THRESHOLD = 1e-4;
const EPSILON = 1e-12;

export type VictoryRank = 'one_way' | 'return_to_earth';

export const VICTORY_RANK_LABELS: Readonly<Record<VictoryRank, string>> = {
  return_to_earth: 'Посадка с возвратом',
  one_way: 'Посадка в один конец',
};

interface NumericBand {
  readonly min: number;
  readonly max: number;
}

const ALTITUDE_STRATA: readonly NumericBand[] = [
  { min: 450, max: 485 },
  { min: 495, max: 530 },
  { min: 540, max: 575 },
  { min: 585, max: 625 },
  { min: 635, max: 675 },
];

const SPEED_BANDS: readonly NumericBand[] = [
  { min: 3, max: 5 },
  { min: 6, max: 8 },
  { min: 9, max: 11 },
  { min: 12, max: 14 },
  { min: 15, max: 17 },
];

const HIGHEST_ALTITUDE_STRATUM_INDEX = 4;
const SECOND_HIGHEST_ALTITUDE_STRATUM_INDEX = 3;
const LOWEST_ALTITUDE_STRATUM_INDEX = 0;

function isEnergyAndDurationBalancedPairing(speedBandByAltitude: readonly number[]): boolean {
  // Highest altitude (635–675 m) pairs only with low initial speeds (<= 8 m/s) to stay within Return Reserve fuel budget.
  const highestAltWithCalmSpeed = speedBandByAltitude[HIGHEST_ALTITUDE_STRATUM_INDEX]! <= 1;
  // Upper-mid altitude (585–625 m) avoids the fastest speed band (15–17 m/s) for the same specific-energy cap.
  const upperMidAltWithoutMaxSpeed = speedBandByAltitude[SECOND_HIGHEST_ALTITUDE_STRATUM_INDEX]! <= 3;
  // The lowest altitude (450–485 m) avoids the fastest speed band (15–17 m/s) to give
  // the autopilot more time during these shorter descents.
  const lowestAltNotTooShort = speedBandByAltitude[LOWEST_ALTITUDE_STRATUM_INDEX]! <= 3;
  return highestAltWithCalmSpeed && upperMidAltWithoutMaxSpeed && lowestAltNotTooShort;
}

function buildValidSpeedBandPermutations(): readonly (readonly number[])[] {
  const result: number[][] = [];
  const used = [false, false, false, false, false];
  const current: number[] = [];

  function backtrack(idx: number): void {
    if (idx === 5) {
      if (isEnergyAndDurationBalancedPairing(current)) {
        result.push([...current]);
      }
      return;
    }
    for (let band = 0; band < 5; band += 1) {
      if (used[band]) {
        continue;
      }
      used[band] = true;
      current.push(band);
      backtrack(idx + 1);
      current.pop();
      used[band] = false;
    }
  }

  backtrack(0);
  return result;
}

const VALID_SPEED_PERMUTATIONS = buildValidSpeedBandPermutations();

/**
 * Deterministically generates 5 stratified initial conditions for a Team's Test Series in a League.
 * Pairs non-overlapping altitude and speed bands within energy bounds so Return Reserve is achievable.
 */
export function generateTestSeries(seed: string, league: League): readonly InitialConditions[] {
  const rng = createSeededRng(`${seed}:test-series:${league}`);
  const perm = VALID_SPEED_PERMUTATIONS[Math.floor(rng() * VALID_SPEED_PERMUTATIONS.length)]!;

  const scenarios: InitialConditions[] = [];
  for (let i = 0; i < TEST_SERIES_SCENARIO_COUNT; i += 1) {
    const altBand = ALTITUDE_STRATA[i]!;
    const speedBand = SPEED_BANDS[perm[i]!]!;
    scenarios.push({
      altitudeM: pickStepped(rng, altBand.min, altBand.max, 5),
      descentSpeedMs: pickStepped(rng, speedBand.min, speedBand.max, 1),
    });
  }

  for (let i = scenarios.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = scenarios[i]!;
    scenarios[i] = scenarios[j]!;
    scenarios[j] = tmp;
  }

  return scenarios;
}

function bisectRisingRoot(valueAt: (timeS: number) => number, lo: number, hi: number): number {
  for (let i = 0; i < BISECTION_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if (valueAt(mid) < 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

function rampIntegral(tau: number, alpha: number): number {
  const u = tau / alpha;
  if (u < SMALL_SERIES_THRESHOLD) {
    const u2 = u * u;
    return -tau * u2 * (1 / 3 + u2 / 5 + (u2 * u2) / 7);
  }
  return tau * Math.log1p(-u * u) - 2 * tau + alpha * (Math.log1p(u) - Math.log1p(-u));
}

function constThrustIntegral(tau: number, massKg: number, massFlowKgPerS: number): number {
  const x = (massFlowKgPerS * tau) / massKg;
  if (x < SMALL_SERIES_THRESHOLD) {
    return -tau * x * (0.5 + x / 6 + (x * x) / 12 + (x * x * x) / 20);
  }
  return -tau - ((massKg - massFlowKgPerS * tau) / massFlowKgPerS) * Math.log1p(-x);
}

/** A maximum-rate ramp from zero followed by full thrust, parametrized by burn duration. */
function createReferenceBurn(craft: CraftConfig) {
  const initialMassKg = craft.dryMassKg + craft.initialFuelKg;
  const variableMass = craft.league === 'testers';
  const k = craft.specificFuelConsumptionKgPerNs;
  const maxThrustN = craft.maxThrustN;
  const rampRate = craft.maxThrustRateNPerS ?? 0;
  const rampTimeS = rampRate > 0
    ? Math.min(maxThrustN / rampRate, Math.sqrt((2 * craft.initialFuelKg) / (k * rampRate)))
    : 0;
  const rampFuelAt = (timeS: number) => (k * rampRate * timeS ** 2) / 2;
  const fuelAfterRampKg = Math.max(0, craft.initialFuelKg - rampFuelAt(rampTimeS));
  const holdMassKg = variableMass ? craft.dryMassKg + fuelAfterRampKg : initialMassKg;
  const massFlowKgPerS = k * maxThrustN;
  const maxDurationS = rampTimeS + fuelAfterRampKg / massFlowKgPerS;
  const alpha = Math.sqrt((2 * initialMassKg) / (k * rampRate));

  const rampSpeedGainAt = (timeS: number) =>
    variableMass
      ? -Math.log1p(-rampFuelAt(timeS) / initialMassKg) / k
      : (rampRate * timeS ** 2) / (2 * initialMassKg);
  const rampDisplacementAt = (timeS: number) =>
    variableMass
      ? -rampIntegral(timeS, alpha) / k
      : (rampRate * timeS ** 3) / (6 * initialMassKg);
  const rampSpeedGainMs = rampSpeedGainAt(rampTimeS);
  const rampDisplacementM = rampDisplacementAt(rampTimeS);

  const fuelBurnedAt = (durationS: number) =>
    Math.min(
      craft.initialFuelKg,
      rampFuelAt(Math.min(durationS, rampTimeS)) + massFlowKgPerS * Math.max(0, durationS - rampTimeS),
    );
  return {
    maxDurationS,
    fuelBurnedAt,
    thrustAccelerationAt(durationS: number) {
      const thrustN = rampRate > 0 ? Math.min(maxThrustN, rampRate * durationS) : maxThrustN;
      const massKg = variableMass ? initialMassKg - fuelBurnedAt(durationS) : initialMassKg;
      return thrustN / massKg;
    },
    speedGainAt(durationS: number) {
      if (durationS <= rampTimeS) {
        return rampSpeedGainAt(durationS);
      }
      const holdS = durationS - rampTimeS;
      const holdGainMs = variableMass
        ? -Math.log1p(-(holdS * massFlowKgPerS) / holdMassKg) / k
        : (maxThrustN * holdS) / holdMassKg;
      return rampSpeedGainMs + holdGainMs;
    },
    thrustDisplacementAt(durationS: number) {
      if (durationS <= rampTimeS) {
        return rampDisplacementAt(durationS);
      }
      const holdS = durationS - rampTimeS;
      const holdDisplacementM = variableMass
        ? -constThrustIntegral(holdS, holdMassKg, massFlowKgPerS) / k
        : (maxThrustN * holdS ** 2) / (2 * holdMassKg);
      return rampDisplacementM + rampSpeedGainMs * holdS + holdDisplacementM;
    },
  };
}

function computeContinuousReferenceFuelKg(
  craft: CraftConfig,
  altitudeM: number,
  descentSpeedMs: number,
  speedLimitMs: number,
): number {
  const burn = createReferenceBurn(craft);
  const g = craft.gravityMs2;
  const maxDurationS = burn.maxDurationS;
  if (g === 0) {
    const speedExcessMs = descentSpeedMs - speedLimitMs;
    if (burn.speedGainAt(maxDurationS) < speedExcessMs) {
      return craft.initialFuelKg;
    }
    const durationS = bisectRisingRoot((t) => burn.speedGainAt(t) - speedExcessMs, 0, maxDurationS);
    return descentSpeedMs * durationS - burn.thrustDisplacementAt(durationS) <= altitudeM
      ? burn.fuelBurnedAt(durationS)
      : craft.initialFuelKg;
  }

  // With a fixed fuel burn, the latest possible max-thrust profile maximizes the
  // distance fallen by the time the craft reaches the allowed touchdown speed.
  // The velocity equation gives that total time as (v_limit - v_initial + gain) / g.
  const coastTimeAt = (t: number) => (speedLimitMs - descentSpeedMs + burn.speedGainAt(t)) / g - t;
  const distancePastGroundAt = (t: number) => {
    const gravityOnlySpeed = speedLimitMs + burn.speedGainAt(t);
    const fallingDistanceM =
      ((gravityOnlySpeed - descentSpeedMs) * (gravityOnlySpeed + descentSpeedMs)) / (2 * g);
    return fallingDistanceM - burn.thrustDisplacementAt(t) - altitudeM;
  };

  // Coast time decreases below lunar weight and increases above it. On either
  // interval with nonnegative coast time, distance at the speed limit increases with fuel.
  const accelUpAt = (t: number) => burn.thrustAccelerationAt(t) - g;
  let hoverTimeS = 0;
  if (accelUpAt(0) < 0) {
    hoverTimeS = accelUpAt(maxDurationS) < 0
      ? maxDurationS
      : bisectRisingRoot(accelUpAt, 0, maxDurationS);
  }
  const coastAtHoverS = coastTimeAt(hoverTimeS);
  if (hoverTimeS > 0 && coastTimeAt(0) >= 0) {
    const hi = coastAtHoverS >= 0
      ? hoverTimeS
      : bisectRisingRoot((t) => -coastTimeAt(t), 0, hoverTimeS);
    if (distancePastGroundAt(hi) >= 0) {
      return burn.fuelBurnedAt(bisectRisingRoot(distancePastGroundAt, 0, hi));
    }
  }

  if (coastTimeAt(maxDurationS) >= 0 && distancePastGroundAt(maxDurationS) >= 0) {
    const lo = coastAtHoverS >= 0
      ? hoverTimeS
      : bisectRisingRoot(coastTimeAt, hoverTimeS, maxDurationS);
    if (distancePastGroundAt(lo) <= 0) {
      return burn.fuelBurnedAt(bisectRisingRoot(distancePastGroundAt, lo, maxDurationS));
    }
  }
  return craft.initialFuelKg;
}

/**
 * Fuel for a continuous-time reference landing at the League's speed limit.
 * The reference can start maximum braking between simulation ticks.
 */
export function computeReferenceFuelKg(craft: CraftConfig, initial: InitialConditions): number {
  if (
    initial.altitudeM <= 0 ||
    craft.maxThrustN <= 0 ||
    craft.specificFuelConsumptionKgPerNs <= 0 ||
    craft.initialFuelKg <= 0
  ) {
    return 0;
  }

  const g = craft.gravityMs2;
  const speedLimitMs = craft.softLandingMaxSpeedMs;
  const excessSpeedSquared = initial.descentSpeedMs ** 2 + 2 * g * initial.altitudeM - speedLimitMs ** 2;
  if (excessSpeedSquared <= 0 || (g === 0 && initial.descentSpeedMs <= 0)) {
    return 0;
  }
  if (craft.maxThrustRateNPerS === 0) {
    return craft.initialFuelKg;
  }

  // With constant mass and instant thrust, each meter braked removes 2*F/m
  // from the squared touchdown speed, regardless of when the burn starts.
  if (craft.league !== 'testers' && craft.maxThrustRateNPerS === null) {
    const accelFromThrust = craft.maxThrustN / (craft.dryMassKg + craft.initialFuelKg);
    const brakingDistanceM = excessSpeedSquared / (2 * accelFromThrust);
    const availableDistanceM = initial.descentSpeedMs < 0
      ? initial.altitudeM + initial.descentSpeedMs ** 2 / (2 * g)
      : initial.altitudeM;
    const ignitionSpeedSquared = speedLimitMs ** 2 + 2 * (accelFromThrust - g) * brakingDistanceM;
    if (brakingDistanceM > availableDistanceM || ignitionSpeedSquared < 0) {
      return craft.initialFuelKg;
    }
    const averageSpeedMs = (Math.sqrt(ignitionSpeedSquared) + speedLimitMs) / 2;
    const burnTimeS = brakingDistanceM / averageSpeedMs;
    return Math.min(craft.initialFuelKg, craft.maxThrustN * craft.specificFuelConsumptionKgPerNs * burnTimeS);
  }

  // A climb under gravity ends at rest at its apex. The optimal descent can coast to it.
  const altitudeAtDescentStartM = initial.descentSpeedMs < 0
    ? initial.altitudeM + initial.descentSpeedMs ** 2 / (2 * g)
    : initial.altitudeM;
  return computeContinuousReferenceFuelKg(
    craft,
    altitudeAtDescentStartM,
    Math.max(0, initial.descentSpeedMs),
    speedLimitMs,
  );
}
/**
 * Computes normalized Landing Efficiency (0–100%, rounded to 2 decimals) as
 * `referenceFuelKg / actualFuelBurnedKg * 100`.
 */
export function computeLandingEfficiencyPercent(
  referenceFuelKg: number,
  actualFuelBurnedKg: number,
): number {
  if (actualFuelBurnedKg <= EPSILON) {
    return 100;
  }
  if (referenceFuelKg <= 0) {
    return 0;
  }
  const raw = (referenceFuelKg / actualFuelBurnedKg) * 100;
  const clamped = Math.max(0, Math.min(100, raw));
  return Math.round(clamped * 100) / 100;
}

export interface PassedScenarioSummary {
  readonly scenarioNumber: number;
  readonly durationS: number;
  readonly touchdownSpeedMs: number;
  readonly fuelBurnedKg: number;
  readonly remainingFuelKg: number;
  readonly returnReserveMet: boolean;
  readonly returnReserveDeficitKg: number;
}

export interface FailedScenarioReport {
  readonly scenarioNumber: number;
  readonly initialConditions: InitialConditions;
  readonly finalState: FlightState;
  readonly samples: readonly ProvingGroundSample[];
  readonly warnings: readonly ProvingGroundWarningEvent[];
}

export type TestSeriesResult =
  | {
      readonly passed: true;
      readonly league: League;
      readonly totalScenarios: number;
      readonly victoryRank: VictoryRank;
      readonly efficiencyPercent: number;
      readonly totalFuelBurnedKg: number;
      readonly totalReferenceFuelKg: number;
      readonly averageFuelBurnedKg: number;
      readonly averageRemainingFuelKg: number;
      readonly minRemainingFuelKg: number;
      readonly returnReserveFuelKg: number;
      readonly maxReturnReserveDeficitKg: number;
      readonly scenarios: readonly PassedScenarioSummary[];
    }
  | {
      readonly passed: false;
      readonly league: League;
      readonly totalScenarios: number;
      readonly passedScenarioCount: number;
      readonly failedScenario: FailedScenarioReport;
    };

export interface LeagueRecordMetrics {
  readonly victoryRank: VictoryRank;
  readonly efficiencyPercent: number;
  readonly elapsedTimeS: number;
}

export interface LeagueBestResult {
  readonly victoryRank: VictoryRank;
  readonly efficiencyPercent: number;
  readonly averageRemainingFuelKg: number;
  readonly totalFuelBurnedKg: number;
  readonly elapsedTimeS: number;
  readonly submittedAtIso: string;
}

/**
 * Compares two League records: `return_to_earth` beats `one_way`, then higher efficiency,
 * then smaller elapsed time from Team entry. Returns < 0 when `a` is better than `b`.
 */
export function compareLeagueRecords(a: LeagueRecordMetrics, b: LeagueRecordMetrics): number {
  const rankScore = (rank: VictoryRank): number => (rank === 'return_to_earth' ? 2 : 1);
  const rankDiff = rankScore(b.victoryRank) - rankScore(a.victoryRank);
  if (rankDiff !== 0) {
    return rankDiff;
  }
  const effDiff = b.efficiencyPercent - a.efficiencyPercent;
  if (effDiff !== 0) {
    return effDiff;
  }
  return a.elapsedTimeS - b.elapsedTimeS;
}

export function computeElapsedTimeS(startedAtMs: number, finishedAtMs: number): number {
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(finishedAtMs)) {
    return 0;
  }
  return Math.max(0, Math.round(((finishedAtMs - startedAtMs) / 1000) * 1000) / 1000);
}

/** Evaluates whether a passed Test Series replaces the existing personal best for a League. */
export function resolveUpdatedBestResult(
  result: TestSeriesResult,
  elapsedTimeS: number,
  submittedAtIso: string,
  existingBest: LeagueBestResult | null,
): { readonly isNewBest: boolean; readonly bestResult: LeagueBestResult | null } {
  if (!result.passed) {
    return { isNewBest: false, bestResult: existingBest };
  }
  const candidate: LeagueBestResult = {
    victoryRank: result.victoryRank,
    efficiencyPercent: result.efficiencyPercent,
    averageRemainingFuelKg: result.averageRemainingFuelKg,
    totalFuelBurnedKg: result.totalFuelBurnedKg,
    elapsedTimeS,
    submittedAtIso,
  };
  if (!existingBest || compareLeagueRecords(candidate, existingBest) < 0) {
    return { isNewBest: true, bestResult: candidate };
  }
  return { isNewBest: false, bestResult: existingBest };
}

/**
 * Evaluates an Autopilot program across the 5 Test Series scenarios.
 * Stops immediately on the first non-soft-landing descent without executing or exposing later scenarios.
 */
export function evaluateTestSeries(
  program: AutopilotProgram,
  craft: CraftConfig,
  scenarios: readonly InitialConditions[],
  limits: AutopilotLimits = DEFAULT_AUTOPILOT_LIMITS,
): TestSeriesResult {
  const validation = validateAutopilotProgram(program, limits);
  if (!validation.valid) {
    throw new AutopilotProgramError(validation.errors);
  }

  const summaries: PassedScenarioSummary[] = [];
  let totalFuelBurnedKg = 0;
  let totalReferenceFuelKg = 0;
  let totalRemainingFuelKg = 0;
  let minRemainingFuelKg = Number.POSITIVE_INFINITY;

  for (let i = 0; i < scenarios.length; i += 1) {
    const initial = scenarios[i]!;
    const flight = runProvingGroundFlight(validation.program, craft, initial, limits);

    if (flight.finalState.outcome.kind !== 'soft_landing') {
      return {
        passed: false,
        league: craft.league,
        totalScenarios: scenarios.length,
        passedScenarioCount: i,
        failedScenario: {
          scenarioNumber: i + 1,
          initialConditions: initial,
          finalState: flight.finalState,
          samples: flight.samples,
          warnings: flight.warnings,
        },
      };
    }

    const { touchdownSpeedMs, remainingFuelKg, returnReserveMet } = flight.finalState.outcome;
    const fuelBurnedKg = Math.max(0, craft.initialFuelKg - remainingFuelKg);
    const returnReserveDeficitKg = Math.max(0, craft.returnReserveFuelKg - remainingFuelKg);
    const refFuelKg = computeReferenceFuelKg(craft, initial);

    totalFuelBurnedKg += fuelBurnedKg;
    totalReferenceFuelKg += refFuelKg;
    totalRemainingFuelKg += remainingFuelKg;
    if (remainingFuelKg < minRemainingFuelKg) {
      minRemainingFuelKg = remainingFuelKg;
    }

    summaries.push({
      scenarioNumber: i + 1,
      durationS: flight.finalState.timeS,
      touchdownSpeedMs,
      fuelBurnedKg,
      remainingFuelKg,
      returnReserveMet,
      returnReserveDeficitKg,
    });
  }

  const count = scenarios.length;
  const safeMinRemaining = count > 0 ? minRemainingFuelKg : 0;
  const allReturnReserveMet = summaries.every((s) => s.returnReserveMet);

  return {
    passed: true,
    league: craft.league,
    totalScenarios: count,
    victoryRank: allReturnReserveMet ? 'return_to_earth' : 'one_way',
    efficiencyPercent: computeLandingEfficiencyPercent(totalReferenceFuelKg, totalFuelBurnedKg),
    totalFuelBurnedKg,
    totalReferenceFuelKg,
    averageFuelBurnedKg: count > 0 ? totalFuelBurnedKg / count : 0,
    averageRemainingFuelKg: count > 0 ? totalRemainingFuelKg / count : 0,
    minRemainingFuelKg: safeMinRemaining,
    returnReserveFuelKg: craft.returnReserveFuelKg,
    maxReturnReserveDeficitKg: Math.max(0, craft.returnReserveFuelKg - safeMinRemaining),
    scenarios: summaries,
  };
}
