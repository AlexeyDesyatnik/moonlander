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
  // Lowest altitude (450–485 m) avoids the fastest speed band (15–17 m/s) so descent stays >= 25 s.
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

type BurnOutcome =
  | { readonly kind: 'stopped_above'; readonly fuelBurnedKg: number }
  | { readonly kind: 'hit_ground'; readonly fuelBurnedKg: number };

function bisectRoot(
  fn: (t: number) => number,
  loStart: number,
  hiStart: number,
  increasing: boolean,
): number {
  let lo = loStart;
  let hi = hiStart;
  for (let i = 0; i < BISECTION_STEPS; i += 1) {
    const mid = 0.5 * (lo + hi);
    const val = fn(mid);
    if (increasing ? val < 0 : val > 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}

function rampIntegral(tau: number, alpha: number): number {
  const u = tau / alpha;
  if (u < SMALL_SERIES_THRESHOLD) {
    const u2 = u * u;
    return -tau * u2 * (1 / 3 + u2 / 5 + (u2 * u2) / 7);
  }
  return tau * Math.log(1 - u * u) - 2 * tau + alpha * Math.log((1 + u) / (1 - u));
}

function constThrustIntegral(tau: number, massKg: number, massFlowKgPerS: number): number {
  const x = (massFlowKgPerS * tau) / massKg;
  if (x < SMALL_SERIES_THRESHOLD) {
    return -tau * x * (0.5 + x / 6 + (x * x) / 12 + (x * x * x) / 20);
  }
  return -tau - ((massKg - massFlowKgPerS * tau) / massFlowKgPerS) * Math.log(1 - x);
}

function evaluateBurnFromIgnitionTime(
  craft: CraftConfig,
  initial: InitialConditions,
  tIgn: number,
  maxThrustN: number,
): BurnOutcome {
  const g = craft.gravityMs2;
  const k = craft.specificFuelConsumptionKgPerNs;
  const variableMass = craft.league === 'testers';
  const constantTotalMassKg = craft.dryMassKg + craft.initialFuelKg;

  let h = Math.max(0, initial.altitudeM - initial.descentSpeedMs * tIgn - 0.5 * g * tIgn * tIgn);
  let v = Math.max(0, initial.descentSpeedMs + g * tIgn);
  let remainingFuelKg = craft.initialFuelKg;

  if (h <= EPSILON) {
    return { kind: 'hit_ground', fuelBurnedKg: 0 };
  }

  // Segment 2: linear thrust ramp from 0 to maxThrustN when maxThrustRateNPerS is finite
  if (craft.maxThrustRateNPerS !== null && craft.maxThrustRateNPerS > 0) {
    const r = craft.maxThrustRateNPerS;
    const tauRamp = maxThrustN / r;
    const tauFuel = Math.sqrt((2 * remainingFuelKg) / (k * r));
    const tauEnd = Math.min(tauRamp, tauFuel);
    const startMassKg = variableMass ? craft.dryMassKg + remainingFuelKg : constantTotalMassKg;
    const alpha = Math.sqrt((2 * startMassKg) / (k * r));

    const rampVelocity = (tau: number): number => {
      if (!variableMass) {
        return v + g * tau - (r * tau * tau) / (2 * startMassKg);
      }
      const u = tau / alpha;
      if (u >= 1 - EPSILON) {
        return Number.NEGATIVE_INFINITY;
      }
      return v + g * tau + (1 / k) * Math.log(1 - u * u);
    };

    const rampAltitude = (tau: number): number => {
      if (!variableMass) {
        return h - v * tau - 0.5 * g * tau * tau + (r * tau * tau * tau) / (6 * startMassKg);
      }
      if (tau / alpha >= 1 - EPSILON) {
        return Number.POSITIVE_INFINITY;
      }
      return h - (v * tau + 0.5 * g * tau * tau + (1 / k) * rampIntegral(tau, alpha));
    };

    const tauHover = variableMass
      ? k * g > EPSILON
        ? (-r + Math.sqrt(r * r + 2 * k * g * g * r * startMassKg)) / (k * g * r)
        : (startMassKg * g) / r
      : (startMassKg * g) / r;

    if (tauHover < tauEnd && rampVelocity(tauEnd) <= 0) {
      const tauStop = bisectRoot(rampVelocity, tauHover, tauEnd, false);
      if (rampAltitude(tauStop) > 0) {
        return { kind: 'stopped_above', fuelBurnedKg: 0.5 * k * r * tauStop * tauStop };
      }
      const tauHit = bisectRoot(rampAltitude, 0, tauStop, false);
      return { kind: 'hit_ground', fuelBurnedKg: 0.5 * k * r * tauHit * tauHit };
    }

    if (rampAltitude(tauEnd) <= 0) {
      const tauHit = bisectRoot(rampAltitude, 0, tauEnd, false);
      return { kind: 'hit_ground', fuelBurnedKg: 0.5 * k * r * tauHit * tauHit };
    }

    const burnedSeg2 = 0.5 * k * r * tauEnd * tauEnd;
    h = rampAltitude(tauEnd);
    v = rampVelocity(tauEnd);
    remainingFuelKg = Math.max(0, remainingFuelKg - burnedSeg2);
  }

  // Segment 3: constant full thrust maxThrustN until v = 0, h = 0, or fuel exhausted
  if (remainingFuelKg <= EPSILON) {
    return { kind: 'hit_ground', fuelBurnedKg: craft.initialFuelKg };
  }

  const massFlow = k * maxThrustN;
  const tauFuel3 = remainingFuelKg / massFlow;
  const startMass3 = variableMass ? craft.dryMassKg + remainingFuelKg : constantTotalMassKg;
  const exhaustVelocity = 1 / k;
  const burnedBeforeSeg3 = craft.initialFuelKg - remainingFuelKg;

  const constVelocity = (tau: number): number => {
    if (!variableMass) {
      return v + (g - maxThrustN / startMass3) * tau;
    }
    const x = (massFlow * tau) / startMass3;
    if (x >= 1 - EPSILON) {
      return Number.NEGATIVE_INFINITY;
    }
    return v + g * tau + exhaustVelocity * Math.log(1 - x);
  };

  const constAltitude = (tau: number): number => {
    if (!variableMass) {
      return h - v * tau - 0.5 * (g - maxThrustN / startMass3) * tau * tau;
    }
    if ((massFlow * tau) / startMass3 >= 1 - EPSILON) {
      return Number.POSITIVE_INFINITY;
    }
    return h - (v * tau + 0.5 * g * tau * tau + exhaustVelocity * constThrustIntegral(tau, startMass3, massFlow));
  };

  const stopsBeforeFuelOut = constVelocity(tauFuel3) <= 0;
  let tauCheck = tauFuel3;
  if (stopsBeforeFuelOut) {
    const hoverStart =
      variableMass && maxThrustN < startMass3 * g
        ? Math.min(tauFuel3, (startMass3 - maxThrustN / g) / massFlow)
        : 0;
    tauCheck = bisectRoot(constVelocity, hoverStart, tauFuel3, false);
  }

  if (constAltitude(tauCheck) <= 0) {
    const tauHit = bisectRoot(constAltitude, 0, tauCheck, false);
    return { kind: 'hit_ground', fuelBurnedKg: burnedBeforeSeg3 + massFlow * tauHit };
  }

  if (stopsBeforeFuelOut) {
    return { kind: 'stopped_above', fuelBurnedKg: burnedBeforeSeg3 + massFlow * tauCheck };
  }

  return { kind: 'hit_ground', fuelBurnedKg: craft.initialFuelKg };
}

/**
 * Computes the theoretical minimum fuel consumption (kg) for an optimal single-impulse
 * maximum-thrust braking maneuver from `initial` to zero speed at `h = 0`, honoring
 * the League's physics (constant vs variable mass and finite thrust ramp rate).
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

  // Continuous bang-bang braking switches between 0% (off, allowed even with minThrottlePercent > 0) and 100% thrust.
  const maxThrustN = craft.maxThrustN;
  const g = craft.gravityMs2;
  const k = craft.specificFuelConsumptionKgPerNs;

  // Closed-form exact solution for constant-mass instant-thrust leagues (cadets & engineers)
  if (craft.league !== 'testers' && craft.maxThrustRateNPerS === null) {
    const totalMassKg = craft.dryMassKg + craft.initialFuelKg;
    const accelUpMs2 = maxThrustN / totalMassKg - g;

    if (accelUpMs2 <= EPSILON) {
      const accelDownMs2 = g - maxThrustN / totalMassKg;
      const tHit =
        accelDownMs2 <= EPSILON
          ? initial.descentSpeedMs > 0
            ? initial.altitudeM / initial.descentSpeedMs
            : 0
          : (-initial.descentSpeedMs +
              Math.sqrt(Math.max(0, initial.descentSpeedMs ** 2 + 2 * accelDownMs2 * initial.altitudeM))) /
            accelDownMs2;
      return Math.min(craft.initialFuelKg, Math.max(0, maxThrustN * k * tHit));
    }

    if (
      initial.descentSpeedMs > 0 &&
      (initial.descentSpeedMs * initial.descentSpeedMs) / (2 * accelUpMs2) >= initial.altitudeM
    ) {
      const touchdownSpeed = Math.sqrt(
        Math.max(0, initial.descentSpeedMs ** 2 - 2 * accelUpMs2 * initial.altitudeM),
      );
      const burnTimeS = (initial.descentSpeedMs - touchdownSpeed) / accelUpMs2;
      return Math.min(craft.initialFuelKg, Math.max(0, maxThrustN * k * burnTimeS));
    }

    const ignitionSpeed = Math.sqrt(
      (accelUpMs2 / (accelUpMs2 + g)) *
        (initial.descentSpeedMs ** 2 + 2 * g * initial.altitudeM),
    );
    const burnTimeS = ignitionSpeed / accelUpMs2;
    return Math.min(craft.initialFuelKg, Math.max(0, maxThrustN * k * burnTimeS));
  }

  // General optimal ignition-time bisection for variable mass and/or finite thrust ramp
  const tMin = initial.descentSpeedMs < 0 ? -initial.descentSpeedMs / g : 0;
  const tFreeFallImpact =
    (-initial.descentSpeedMs +
      Math.sqrt(Math.max(0, initial.descentSpeedMs ** 2 + 2 * g * initial.altitudeM))) /
    g;

  const immediate = evaluateBurnFromIgnitionTime(craft, initial, tMin, maxThrustN);
  if (immediate.kind === 'hit_ground') {
    return Math.min(craft.initialFuelKg, Math.max(0, immediate.fuelBurnedKg));
  }

  let lo = tMin;
  let hi = tFreeFallImpact;
  for (let i = 0; i < BISECTION_STEPS; i += 1) {
    const mid = 0.5 * (lo + hi);
    const outcome = evaluateBurnFromIgnitionTime(craft, initial, mid, maxThrustN);
    if (outcome.kind === 'stopped_above') {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const optimal = evaluateBurnFromIgnitionTime(craft, initial, hi, maxThrustN);
  return Math.min(craft.initialFuelKg, Math.max(0, optimal.fuelBurnedKg));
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
