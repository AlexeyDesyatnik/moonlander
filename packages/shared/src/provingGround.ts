import {
  AutopilotProgramError,
  DEFAULT_AUTOPILOT_LIMITS,
  evaluateAutopilotStep,
  validateAutopilotProgram,
  type AutopilotLimits,
  type AutopilotProgram,
  type AutopilotRuntimeWarning,
} from './autopilot.js';
import { getNominalInitialConditions } from './craftGenerator.js';
import { createInitialAutopilotMemory, type AutopilotMemoryState } from './formula.js';
import { createSeededRng, pickStepped } from './rng.js';
import { createInitialFlightState, stepFlight } from './simulation.js';
import type { CraftConfig, FlightState, InitialConditions, League } from './types.js';

export type ProvingGroundScenarioMode = 'nominal' | 'random';

export interface ProvingGroundSample {
  readonly timeS: number;
  readonly altitudeM: number;
  readonly descentSpeedMs: number;
  readonly fuelKg: number;
  readonly actualThrustN: number;
  readonly throttlePercent: number;
  readonly commandedThrottlePercent: number;
}

export interface ProvingGroundWarningEvent {
  readonly timeS: number;
  readonly warning: AutopilotRuntimeWarning;
}

export interface AutopilotFlightStepResult {
  readonly state: FlightState;
  readonly commandedThrottlePercent: number;
  readonly memory: AutopilotMemoryState;
  readonly warnings: readonly AutopilotRuntimeWarning[];
}

export interface ProvingGroundFlightResult {
  readonly finalState: FlightState;
  readonly finalMemory: AutopilotMemoryState;
  readonly samples: readonly ProvingGroundSample[];
  readonly warnings: readonly ProvingGroundWarningEvent[];
}

export function generateProvingGroundInitialConditions(
  league: League,
  mode: ProvingGroundScenarioMode,
  seed = 'proving-ground-default',
): InitialConditions {
  if (mode === 'nominal') {
    return getNominalInitialConditions(league);
  }
  const rng = createSeededRng(`${league}:proving-ground:${seed}`);
  const altitudeM = pickStepped(rng, 450, 720, 10);
  const descentSpeedMs = pickStepped(rng, 5, 16, 1);
  return {
    altitudeM,
    descentSpeedMs,
  };
}

function toProvingGroundSample(
  state: FlightState,
  commandedThrottlePercent: number,
): ProvingGroundSample {
  return {
    timeS: state.timeS,
    altitudeM: state.altitudeM,
    descentSpeedMs: state.descentSpeedMs,
    fuelKg: state.fuelKg,
    actualThrustN: state.actualThrustN,
    throttlePercent: state.throttlePercent,
    commandedThrottlePercent,
  };
}

export function stepAutopilotFlight(
  state: FlightState,
  craft: CraftConfig,
  program: AutopilotProgram,
  limits: AutopilotLimits = DEFAULT_AUTOPILOT_LIMITS,
  memory: AutopilotMemoryState = createInitialAutopilotMemory(),
): AutopilotFlightStepResult {
  if (state.outcome.kind !== 'in_flight') {
    return {
      state,
      commandedThrottlePercent: 0,
      memory,
      warnings: [],
    };
  }

  const evalResult = evaluateAutopilotStep(program, state, craft, limits, memory);
  const nextState = stepFlight(state, craft, evalResult.throttlePercent);

  return {
    state: nextState,
    commandedThrottlePercent: evalResult.throttlePercent,
    memory: evalResult.nextMemory,
    warnings: evalResult.warnings,
  };
}

export function runProvingGroundFlight(
  program: AutopilotProgram,
  craft: CraftConfig,
  initialConditions: InitialConditions,
  limits: AutopilotLimits = DEFAULT_AUTOPILOT_LIMITS,
): ProvingGroundFlightResult {
  const validation = validateAutopilotProgram(program, limits);
  if (!validation.valid) {
    throw new AutopilotProgramError(validation.errors);
  }

  let state = createInitialFlightState(craft, initialConditions);
  let memory = createInitialAutopilotMemory();
  const samples: ProvingGroundSample[] = [toProvingGroundSample(state, 0)];
  const warnings: ProvingGroundWarningEvent[] = [];

  while (state.outcome.kind === 'in_flight') {
    const stepResult = stepAutopilotFlight(state, craft, validation.program, limits, memory);
    for (const warning of stepResult.warnings) {
      warnings.push({ timeS: state.timeS, warning });
    }
    state = stepResult.state;
    memory = stepResult.memory;
    samples.push(toProvingGroundSample(state, stepResult.commandedThrottlePercent));
  }

  return {
    finalState: state,
    finalMemory: memory,
    samples,
    warnings,
  };
}
