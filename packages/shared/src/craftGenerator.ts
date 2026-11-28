import {
  CADET_SOFT_LANDING_SPEED_MS,
  DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
  ENGINEER_SOFT_LANDING_SPEED_MS,
  MOON_GRAVITY_MS2,
  TESTER_SOFT_LANDING_SPEED_MS,
} from './constants.js';
import type { CraftConfig, InitialConditions, League } from './types.js';

const NOMINAL_INITIAL_CONDITIONS: Readonly<Record<League, InitialConditions>> = {
  cadets: DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
  engineers: {
    altitudeM: 800,
    descentSpeedMs: 18,
  },
  testers: {
    altitudeM: 900,
    descentSpeedMs: 20,
  },
};

export function getNominalInitialConditions(league: League): InitialConditions {
  return NOMINAL_INITIAL_CONDITIONS[league];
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

interface ConstantMassCorridor {
  readonly league: 'cadets' | 'engineers';
  readonly softLandingMaxSpeedMs: number;
  readonly dryMassRange: readonly [number, number];
  readonly thrustToWeightRange: readonly [number, number];
  readonly totalFuelMultiplierRange: readonly [number, number];
  readonly usableFuelMultiplierRange: readonly [number, number];
  readonly maxTotalFuelFraction: number;
  readonly reserveRoundingStepKg: number;
  readonly minReserveKg: number;
}

const CONSTANT_MASS_CORRIDORS: Readonly<Record<'cadets' | 'engineers', ConstantMassCorridor>> = {
  cadets: {
    league: 'cadets',
    softLandingMaxSpeedMs: CADET_SOFT_LANDING_SPEED_MS,
    dryMassRange: [900, 1250],
    thrustToWeightRange: [2.25, 2.65],
    totalFuelMultiplierRange: [2.35, 2.55],
    usableFuelMultiplierRange: [1.55, 1.7],
    maxTotalFuelFraction: 0.44,
    reserveRoundingStepKg: 5,
    minReserveKg: 50,
  },
  engineers: {
    league: 'engineers',
    softLandingMaxSpeedMs: ENGINEER_SOFT_LANDING_SPEED_MS,
    dryMassRange: [950, 1300],
    thrustToWeightRange: [2.2, 2.6],
    totalFuelMultiplierRange: [1.72, 1.86],
    usableFuelMultiplierRange: [1.11, 1.15],
    maxTotalFuelFraction: 0.4,
    reserveRoundingStepKg: 1,
    minReserveKg: 40,
  },
};

function synthesizeConstantMassCraft(
  rng: () => number,
  corridor: ConstantMassCorridor,
  initial: InitialConditions,
): CraftConfig {
  const dryMassKg = pickStepped(rng, corridor.dryMassRange[0], corridor.dryMassRange[1], 10);
  const sfc = pickStepped(rng, 0.0022, 0.0028, 0.0001);
  const initialThrustToWeight = pickRange(
    rng,
    corridor.thrustToWeightRange[0],
    corridor.thrustToWeightRange[1],
  );
  const totalFuelMultiplier = pickRange(
    rng,
    corridor.totalFuelMultiplierRange[0],
    corridor.totalFuelMultiplierRange[1],
  );
  const usableFuelMultiplier = pickRange(
    rng,
    corridor.usableFuelMultiplierRange[0],
    corridor.usableFuelMultiplierRange[1],
  );

  const estAccelUpMs2 = (initialThrustToWeight - 1) * MOON_GRAVITY_MS2;
  const estIgnitionSpeedMs = computeIgnitionSpeedMs(estAccelUpMs2, initial);
  const optimalFuelMassFraction =
    initialThrustToWeight * MOON_GRAVITY_MS2 * sfc * (estIgnitionSpeedMs / estAccelUpMs2);
  const totalFuelMassFraction = Math.min(
    corridor.maxTotalFuelFraction,
    totalFuelMultiplier * optimalFuelMassFraction,
  );

  const initialFuelKg =
    Math.round((dryMassKg * totalFuelMassFraction) / (1 - totalFuelMassFraction) / 5) * 5;
  const totalMassKg = dryMassKg + initialFuelKg;
  const maxThrustN =
    Math.round((initialThrustToWeight * totalMassKg * MOON_GRAVITY_MS2) / 10) * 10;

  const exactAccelUpMs2 = maxThrustN / totalMassKg - MOON_GRAVITY_MS2;
  const exactIgnitionSpeedMs = computeIgnitionSpeedMs(exactAccelUpMs2, initial);
  const optimalSingleBurnFuelKg =
    maxThrustN * sfc * (exactIgnitionSpeedMs / exactAccelUpMs2);

  const rawReserveKg = initialFuelKg - usableFuelMultiplier * optimalSingleBurnFuelKg;
  const returnReserveFuelKg = Math.max(
    corridor.minReserveKg,
    Math.round(rawReserveKg / corridor.reserveRoundingStepKg) * corridor.reserveRoundingStepKg,
  );

  return {
    league: corridor.league,
    dryMassKg,
    initialFuelKg,
    maxThrustN,
    specificFuelConsumptionKgPerNs: sfc,
    gravityMs2: MOON_GRAVITY_MS2,
    softLandingMaxSpeedMs: corridor.softLandingMaxSpeedMs,
    returnReserveFuelKg,
    minThrottlePercent: 0,
    maxThrustRateNPerS: null,
  };
}

export function generateCraftConfig(seed: string, league: League): CraftConfig {
  const rng = createSeededRng(`${league}:${seed}`);
  const initial = getNominalInitialConditions(league);

  if (league === 'cadets' || league === 'engineers') {
    return synthesizeConstantMassCraft(rng, CONSTANT_MASS_CORRIDORS[league], initial);
  }

  const dryMassKg = pickStepped(rng, 900, 1200, 10);
  const sfc = pickStepped(rng, 0.0024, 0.0029, 0.0001);
  const initialThrustToWeight = pickRange(rng, 2.15, 2.45);
  const totalFuelMultiplier = pickRange(rng, 1.9, 2.1);
  const usableFuelMultiplier = pickRange(rng, 1.22, 1.28);
  const sampledMinThrottle = pickStepped(rng, 18, 25, 1);
  const fullRampTimeS = pickRange(rng, 1.3, 1.8);

  const effectiveThrustToWeight = initialThrustToWeight / 0.88;
  const estAccelUpMs2 = (effectiveThrustToWeight - 1) * MOON_GRAVITY_MS2;
  const estIgnitionSpeedMs = computeIgnitionSpeedMs(estAccelUpMs2, initial);
  const estBurnTimeS = estIgnitionSpeedMs / estAccelUpMs2;
  const optimalFuelMassFraction = initialThrustToWeight * MOON_GRAVITY_MS2 * sfc * estBurnTimeS;
  const totalFuelMassFraction = Math.min(0.42, totalFuelMultiplier * optimalFuelMassFraction);

  const initialFuelKg =
    Math.round((dryMassKg * totalFuelMassFraction) / (1 - totalFuelMassFraction) / 5) * 5;
  const maxThrustN =
    Math.round((initialThrustToWeight * (dryMassKg + initialFuelKg) * MOON_GRAVITY_MS2) / 10) * 10;
  const maxThrustRateNPerS = Math.round(maxThrustN / fullRampTimeS / 50) * 50;

  const maxControllableMinThrottle = Math.floor(
    ((0.92 * dryMassKg * MOON_GRAVITY_MS2) / maxThrustN) * 100,
  );
  const minThrottlePercent = Math.max(
    18,
    Math.min(sampledMinThrottle, maxControllableMinThrottle),
  );

  const avgBurnMassKg = Math.max(
    dryMassKg,
    dryMassKg + initialFuelKg - 0.5 * maxThrustN * sfc * estBurnTimeS,
  );
  const refAccelUpMs2 = maxThrustN / avgBurnMassKg - MOON_GRAVITY_MS2;
  const refIgnitionSpeedMs = computeIgnitionSpeedMs(refAccelUpMs2, initial);
  const refBurnFuelKg =
    maxThrustN * sfc * (refIgnitionSpeedMs / refAccelUpMs2 + 0.25 * (maxThrustN / maxThrustRateNPerS));
  const returnReserveFuelKg = Math.max(
    45,
    Math.round((initialFuelKg - usableFuelMultiplier * refBurnFuelKg) / 5) * 5,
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
