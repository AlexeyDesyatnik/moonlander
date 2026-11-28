import type { CraftConfig, InitialConditions } from './types.js';

export const MOON_GRAVITY_MS2 = 1.62;
export const SIMULATION_DT_S = 0.1;
export const MAX_FLIGHT_TIME_S = 240;
export const ALTITUDE_CEILING_MULTIPLIER = 2;
export const CADET_SOFT_LANDING_SPEED_MS = 5;

export const DEFAULT_FREE_FLIGHT_CADET_CRAFT: CraftConfig = {
  league: 'cadets',
  dryMassKg: 1000,
  initialFuelKg: 600,
  maxThrustN: 6400,
  specificFuelConsumptionKgPerNs: 0.0025,
  gravityMs2: MOON_GRAVITY_MS2,
  softLandingMaxSpeedMs: CADET_SOFT_LANDING_SPEED_MS,
  returnReserveFuelKg: 180,
};

export const DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS: InitialConditions = {
  altitudeM: 600,
  descentSpeedMs: 10,
};
