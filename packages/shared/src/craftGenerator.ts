import {
  CADET_SOFT_LANDING_SPEED_MS,
  DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
  ENGINEER_SOFT_LANDING_SPEED_MS,
  MOON_GRAVITY_MS2,
  TESTER_SOFT_LANDING_SPEED_MS,
} from './constants.js';
import { createSeededRng, pickRange, pickStepped } from './rng.js';
import type { CraftConfig, InitialConditions, League } from './types.js';

export function getNominalInitialConditions(_league: League): InitialConditions {
  return DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS;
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
