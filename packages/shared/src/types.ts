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
  readonly minThrottlePercent: number;
  readonly maxThrustRateNPerS: number | null;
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

export type MissionStage = 'trainer' | 'earth_control' | 'autopilot';

export interface MissionProgression {
  readonly currentStage: MissionStage;
  readonly unlockedStages: readonly MissionStage[];
  readonly trainerAttempts: number;
  readonly trainerSoftLandings: number;
  readonly trainerSkipped: boolean;
  readonly earthControlAttempts: number;
  readonly earthControlSoftLandings: number;
}

export interface InFlightCommandPacket {
  readonly sentAtS: number;
  readonly arriveAtS: number;
  readonly throttlePercent: number;
  readonly isChange: boolean;
}

export interface InFlightTelemetryPacket {
  readonly emittedAtS: number;
  readonly arriveAtS: number;
  readonly state: FlightState;
  readonly reportsThrustChange: boolean;
}

export interface PairedTelemetrySample {
  readonly earthTimeS: number;
  readonly trueState: FlightState;
  readonly earthObservedState: FlightState;
  readonly operatorThrottlePercent: number;
  readonly appliedMoonThrottlePercent: number;
}

export interface EarthControlFlightState {
  readonly earthTimeS: number;
  readonly earthStepCount: number;
  readonly oneWayDelayS: number;
  readonly roundTripDelayS: number;
  readonly status: 'in_flight' | 'finished';
  readonly trueState: FlightState;
  readonly earthObservedState: FlightState;
  readonly lastOperatorThrottlePercent: number;
  readonly commandQueue: readonly InFlightCommandPacket[];
  readonly telemetryQueue: readonly InFlightTelemetryPacket[];
  readonly history: readonly PairedTelemetrySample[];
}
