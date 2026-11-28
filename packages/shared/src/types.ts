export type League = 'cadets' | 'engineers' | 'testers';

export interface CraftConfig {
  readonly league: League;
  readonly dryMassKg: number;
  readonly initialFuelKg: number;
  readonly maxThrustN: number;
  readonly specificFuelConsumptionKgPerNs: number;
  readonly gravityMs2: number;
  readonly softLandingMaxSpeedMs: number;
  readonly returnReserveFuelKg: number;
}

export interface InitialConditions {
  readonly altitudeM: number;
  readonly descentSpeedMs: number;
}

export type OutOfBoundsReason = 'time_limit' | 'altitude_ceiling';

export type FlightOutcome =
  | { readonly kind: 'in_flight' }
  | {
      readonly kind: 'soft_landing';
      readonly touchdownSpeedMs: number;
      readonly remainingFuelKg: number;
      readonly returnReserveMet: boolean;
    }
  | {
      readonly kind: 'hard_crash';
      readonly touchdownSpeedMs: number;
      readonly maxAllowedSpeedMs: number;
      readonly fuelExhausted: boolean;
    }
  | {
      readonly kind: 'out_of_bounds';
      readonly reason: OutOfBoundsReason;
    };

export interface FlightState {
  readonly timeS: number;
  readonly stepCount: number;
  readonly altitudeM: number;
  readonly descentSpeedMs: number;
  readonly fuelKg: number;
  readonly throttlePercent: number;
  readonly actualThrustN: number;
  readonly initialAltitudeM: number;
  readonly outcome: FlightOutcome;
}
