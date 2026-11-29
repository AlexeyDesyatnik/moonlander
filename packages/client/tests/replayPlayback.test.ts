import { describe, expect, it } from 'vitest';
import {
  advanceReplayClock,
  createInitialReplayClock,
  type ReplayClockState,
} from '../src/utils/replayPlayback.js';

describe('Seam: Failed Test Series replay playback pacing', () => {
  it('advances 100 samples (10 s of simulation) in 1 s of real time at x10 across 60 fps frames', () => {
    const totalSamples = 250;
    const frameDeltaMs = 1000 / 60; // ~16.67 ms per rAF frame
    let clock: ReplayClockState = createInitialReplayClock(0, true);

    for (let frame = 0; frame < 60; frame++) {
      clock = advanceReplayClock(clock, frameDeltaMs, 10, totalSamples);
    }

    // 1000 ms real time * 10x = 10 000 ms model time = 100 samples at 100 ms/sample
    expect(clock.index).toBe(100);
    expect(clock.playing).toBe(true);
  });

  it('advances proportionally at x1 and x5 speeds', () => {
    const totalSamples = 200;
    const frameDeltaMs = 1000 / 60;

    let clock1x = createInitialReplayClock(0, true);
    let clock5x = createInitialReplayClock(0, true);
    for (let frame = 0; frame < 60; frame++) {
      clock1x = advanceReplayClock(clock1x, frameDeltaMs, 1, totalSamples);
      clock5x = advanceReplayClock(clock5x, frameDeltaMs, 5, totalSamples);
    }

    expect(clock1x.index).toBe(10);
    expect(clock5x.index).toBe(50);
  });

  it('stops cleanly at the final sample and resets the accumulator', () => {
    const totalSamples = 15;
    let clock = createInitialReplayClock(12, true);

    // 50 ms at x10 = 500 ms model time = 5 steps, clamped to last index (14)
    clock = advanceReplayClock(clock, 50, 10, totalSamples);

    expect(clock.index).toBe(14);
    expect(clock.playing).toBe(false);
    expect(clock.accumulatorMs).toBe(0);
  });

  it('maintains x10 pacing even with long 200 ms frames (5 fps)', () => {
    const totalSamples = 250;
    let clock: ReplayClockState = createInitialReplayClock(0, true);

    for (let frame = 0; frame < 5; frame++) {
      clock = advanceReplayClock(clock, 200, 10, totalSamples);
    }

    // 5 * 200 ms = 1000 ms real time * 10x = 100 samples
    expect(clock.index).toBe(100);
    expect(clock.playing).toBe(true);
  });

  it('caps large background-tab frame deltas so replay does not jump instantaneously to the end', () => {
    const totalSamples = 200;
    const clock = advanceReplayClock(createInitialReplayClock(0, true), 5_000, 10, totalSamples);

    // 500 ms max frame delta * x10 = 5000 ms model time = 50 samples
    expect(clock.index).toBe(50);
    expect(clock.playing).toBe(true);
  });
});
