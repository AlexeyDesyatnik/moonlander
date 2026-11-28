import {
  CADET_SOFT_LANDING_SPEED_MS,
  DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
  ENGINEER_SOFT_LANDING_SPEED_MS,
  MOON_GRAVITY_MS2,
  TESTER_SOFT_LANDING_SPEED_MS,
} from './constants.js';
import type { CraftConfig, InitialConditions, League } from './types.js';

export function getNominalInitialConditions(_league: League): InitialConditions {
  return DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS;
}

function hashStringToUint32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function createSeededRng(seed: string): () => number {
  let state = hashStringToUint32(seed) || 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function pickStepped(rng: () => number, min: number, max: number, step: number): number {
  const count = Math.round((max - min) / step);
  const index = Math.floor(rng() * (count + 1));
  return Number((min + Math.min(count, index) * step).toFixed(6));
}

function computeIgnitionSpeedMs(accelUpMs2: number, initial: InitialConditions): number {
  return Math.sqrt(
    (accelUpMs2 / (accelUpMs2 + MOON_GRAVITY_MS2)) *
      (initial.descentSpeedMs ** 2 + 2 * MOON_GRAVITY_MS2 * initial.altitudeM),
  );
}

const SOFT_LANDING_SPEED_BY_LEAGUE: Readonly<Record<League, number>> = {
  cadets: CADET_SOFT_LANDING_SPEED_MS,
  engineers: ENGINEER_SOFT_LANDING_SPEED_MS,
  testers: TESTER_SOFT_LANDING_SPEED_MS,
};

/**
 * Generates a deterministic CraftConfig from `seed`.
 * The physical lander parameters (dryMassKg, initialFuelKg, maxThrustN,
 * specificFuelConsumptionKgPerNs, returnReserveFuelKg) depend ONLY on `seed`
 * so the player flies the exact same spacecraft across all three Leagues while
 * experiencing stricter tolerances and higher simulation realism in upper Leagues.
 */
export function generateCraftConfig(seed: string, league: League): CraftConfig {
  const rng = createSeededRng(seed);
  const initial = DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS;

  const dryMassKg = pickStepped(rng, 950, 1250, 10);
  const sfc = pickStepped(rng, 0.0023, 0.0028, 0.0001);
  const initialThrustToWeight = pickRange(rng, 2.18, 2.48);
  const totalFuelMultiplier = pickRange(rng, 1.8, 1.98);
  const usableFuelMultiplier = pickRange(rng, 1.15, 1.2);
  const sampledMinThrottle = pickStepped(rng, 18, 24, 1);
  const fullRampTimeS = pickRange(rng, 1.3, 1.8);

  const estAccelUpMs2 = (initialThrustToWeight - 1) * MOON_GRAVITY_MS2;
  const estIgnitionSpeedMs = computeIgnitionSpeedMs(estAccelUpMs2, initial);
  const optimalFuelMassFraction =
    initialThrustToWeight * MOON_GRAVITY_MS2 * sfc * (estIgnitionSpeedMs / estAccelUpMs2);
  const totalFuelMassFraction = Math.min(0.38, totalFuelMultiplier * optimalFuelMassFraction);

  const initialFuelKg =
    Math.round((dryMassKg * totalFuelMassFraction) / (1 - totalFuelMassFraction) / 5) * 5;
  const totalMassKg = dryMassKg + initialFuelKg;
  const maxThrustN =
    Math.round((initialThrustToWeight * totalMassKg * MOON_GRAVITY_MS2) / 10) * 10;

  const exactAccelUpMs2 = maxThrustN / totalMassKg - MOON_GRAVITY_MS2;
  const exactIgnitionSpeedMs = computeIgnitionSpeedMs(exactAccelUpMs2, initial);
  const optimalSingleBurnFuelKg =
    maxThrustN * sfc * (exactIgnitionSpeedMs / exactAccelUpMs2);
  const returnReserveFuelKg = Math.max(
    40,
    Math.round(initialFuelKg - usableFuelMultiplier * optimalSingleBurnFuelKg),
  );

  if (league !== 'testers') {
    return {
      league,
      dryMassKg,
      initialFuelKg,
      maxThrustN,
      specificFuelConsumptionKgPerNs: sfc,
      gravityMs2: MOON_GRAVITY_MS2,
      softLandingMaxSpeedMs: SOFT_LANDING_SPEED_BY_LEAGUE[league],
      returnReserveFuelKg,
      minThrottlePercent: 0,
      maxThrustRateNPerS: null,
    };
  }

  const maxThrustRateNPerS = Math.round(maxThrustN / fullRampTimeS / 50) * 50;
  const maxControllableMinThrottle = Math.floor(
    ((0.92 * dryMassKg * MOON_GRAVITY_MS2) / maxThrustN) * 100,
  );
  const minThrottlePercent = Math.max(
    18,
    Math.min(sampledMinThrottle, maxControllableMinThrottle),
  );

  return {
    league: 'testers',
    dryMassKg,
    initialFuelKg,
    maxThrustN,
    specificFuelConsumptionKgPerNs: sfc,
    gravityMs2: MOON_GRAVITY_MS2,
    softLandingMaxSpeedMs: TESTER_SOFT_LANDING_SPEED_MS,
    returnReserveFuelKg,
    minThrottlePercent,
    maxThrustRateNPerS,
  };
}
