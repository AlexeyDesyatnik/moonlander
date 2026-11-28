import type { CraftConfig, InitialConditions } from './types.js';

export const MOON_GRAVITY_MS2 = 1.62;
export const SIMULATION_DT_S = 0.1;
export const MAX_FLIGHT_TIME_S = 240;
export const ALTITUDE_CEILING_MULTIPLIER = 2;
export const CADET_SOFT_LANDING_SPEED_MS = 5;
export const ENGINEER_SOFT_LANDING_SPEED_MS = 2;
export const TESTER_SOFT_LANDING_SPEED_MS = 1;

export const TRAINER_SKIP_AFTER_ATTEMPTS = 3;
export const EARTH_CONTROL_UNLOCK_AUTOPILOT_AFTER_ATTEMPTS = 1;

export const EARTH_MOON_DISTANCE_KM = 384_400;
export const ONE_WAY_LIGHT_DELAY_STEPS = 13;
export const ONE_WAY_LIGHT_DELAY_S = 1.3;
export const ROUND_TRIP_LIGHT_DELAY_S = 2.6;

export const DEFAULT_FREE_FLIGHT_CADET_CRAFT: CraftConfig = {
  league: 'cadets',
  dryMassKg: 1000,
  initialFuelKg: 600,
  maxThrustN: 6400,
  specificFuelConsumptionKgPerNs: 0.0025,
  gravityMs2: MOON_GRAVITY_MS2,
  softLandingMaxSpeedMs: CADET_SOFT_LANDING_SPEED_MS,
  returnReserveFuelKg: 180,
  minThrottlePercent: 0,
  maxThrustRateNPerS: null,
};

export const DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS: InitialConditions = {
  altitudeM: 600,
  descentSpeedMs: 10,
};
