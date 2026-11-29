import { SIMULATION_DT_S } from '@moonlander/shared';

export const REPLAY_SAMPLE_INTERVAL_MS = SIMULATION_DT_S * 1000;
const MAX_FRAME_DELTA_MS = 100;
const ACCUMULATOR_EPSILON_MS = 1e-9;

export interface ReplayClockState {
  readonly index: number;
  readonly accumulatorMs: number;
  readonly playing: boolean;
}

export function createInitialReplayClock(index: number, playing: boolean): ReplayClockState {
  return {
    index: Math.max(0, Math.floor(index)),
    accumulatorMs: 0,
    playing,
  };
}

export function advanceReplayClock(
  state: ReplayClockState,
  elapsedRealMs: number,
  speed: number,
  totalSamples: number,
): ReplayClockState {
  if (!state.playing || totalSamples <= 1) {
    return {
      index: Math.min(Math.max(0, state.index), Math.max(0, totalSamples - 1)),
      accumulatorMs: 0,
      playing: false,
    };
  }

  const lastIndex = totalSamples - 1;
  if (state.index >= lastIndex) {
    return {
      index: lastIndex,
      accumulatorMs: 0,
      playing: false,
    };
  }

  const clampedDeltaMs = Math.min(MAX_FRAME_DELTA_MS, Math.max(0, elapsedRealMs));
  const totalAccumulatedMs = state.accumulatorMs + clampedDeltaMs * speed;
  const stepDelta = Math.floor(
    (totalAccumulatedMs + ACCUMULATOR_EPSILON_MS) / REPLAY_SAMPLE_INTERVAL_MS,
  );

  if (stepDelta <= 0) {
    return {
      index: state.index,
      accumulatorMs: totalAccumulatedMs,
      playing: true,
    };
  }

  const nextIndex = Math.min(lastIndex, state.index + stepDelta);
  if (nextIndex >= lastIndex) {
    return {
      index: lastIndex,
      accumulatorMs: 0,
      playing: false,
    };
  }

  return {
    index: nextIndex,
    accumulatorMs: Math.max(0, totalAccumulatedMs - stepDelta * REPLAY_SAMPLE_INTERVAL_MS),
    playing: true,
  };
}
