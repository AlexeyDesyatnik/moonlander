import { describe, expect, it } from 'vitest';
import {
  CADET_SOFT_LANDING_SPEED_MS,
  EARTH_MOON_DISTANCE_KM,
  MOON_GRAVITY_MS2,
  ONE_WAY_LIGHT_DELAY_S,
  ROUND_TRIP_LIGHT_DELAY_S,
  createEarthControlFlight,
  stepEarthControlFlight,
  type CraftConfig,
} from '../src/index.js';

const testCadetCraft: CraftConfig = {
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

describe('Seam 1: Earth Control light-speed delay simulation', () => {
  it('delays operator throttle commands by exactly 1.3 s before firing the Moon engine', () => {
    expect(EARTH_MOON_DISTANCE_KM).toBe(384_400);
    expect(ONE_WAY_LIGHT_DELAY_S).toBe(1.3);
    expect(ROUND_TRIP_LIGHT_DELAY_S).toBe(2.6);

    let earthFlight = createEarthControlFlight(testCadetCraft, {
      altitudeM: 600,
      descentSpeedMs: 10,
    });

    // Operator immediately commands 100% throttle starting at t = 0.0 s.
    // For the first 1.3 s (13 steps), the Moon engine must still receive 0% thrust.
    for (let i = 0; i < 13; i++) {
      earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, 100);
      expect(earthFlight.trueState.actualThrustN).toBe(0);
    }
    expect(earthFlight.telemetryQueue.every((packet) => !packet.reportsThrustChange)).toBe(true);

    // At t = 1.3 s, craft has been in pure free fall for 1.3 s:
    // v(1.3) = 10 + 1.62 * 1.3 = 12.106 m/s
    // h(1.3) = 600 - 10 * 1.3 - 0.5 * 1.62 * 1.69 = 585.6311 m
    expect(earthFlight.earthTimeS).toBeCloseTo(1.3, 9);
    expect(earthFlight.trueState.descentSpeedMs).toBeCloseTo(12.106, 6);
    expect(earthFlight.trueState.altitudeM).toBeCloseTo(585.6311, 6);

    // On step 14 (1.3 s -> 1.4 s), the command sent at t = 0.0 s reaches the Moon!
    earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, 100);
    expect(earthFlight.earthTimeS).toBeCloseTo(1.4, 9);
    expect(earthFlight.trueState.throttlePercent).toBe(100);
    expect(earthFlight.trueState.actualThrustN).toBe(6400);
    const thrustPacket = earthFlight.telemetryQueue.at(-1)!;
    expect(thrustPacket).toMatchObject({
      emittedAtS: 1.4,
      arriveAtS: 2.7,
      reportsThrustChange: true,
      state: { actualThrustN: 6400 },
    });
    expect(earthFlight.earthObservedState.actualThrustN).toBe(0);
    // Over [1.3, 1.4] with a = 1.62 - 4.0 = -2.38 m/s^2:
    // v(1.4) = 12.106 - 0.238 = 11.868 m/s
    expect(earthFlight.trueState.descentSpeedMs).toBeCloseTo(11.868, 6);

    while (earthFlight.earthTimeS < thrustPacket.arriveAtS) {
      expect(earthFlight.earthObservedState.actualThrustN).toBe(0);
      earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, 100);
      expect(earthFlight.telemetryQueue.at(-1)!.reportsThrustChange).toBe(false);
    }
    expect(earthFlight.earthObservedState).toBe(thrustPacket.state);
  });

  it('marks successive effective commands without marking the continuing thrust ramp', () => {
    const craft: CraftConfig = {
      ...testCadetCraft,
      league: 'testers',
      minThrottlePercent: 22,
      maxThrustRateNPerS: 1000,
    };
    let earthFlight = createEarthControlFlight(craft, { altitudeM: 600, descentSpeedMs: 10 });
    const operatorCommands = [10, 15, 15, 0];
    const reportedChanges: number[] = [];

    for (let step = 0; step < 21; step++) {
      earthFlight = stepEarthControlFlight(earthFlight, craft, operatorCommands[step] ?? 0);
      const packet = earthFlight.telemetryQueue.at(-1)!;
      if (packet.reportsThrustChange) {
        reportedChanges.push(packet.emittedAtS);
      }
      if (packet.emittedAtS === 1.5) {
        // The second input is still below the minimum, so the existing ramp continues.
        expect(packet.state.actualThrustN).toBe(200);
        expect(packet.reportsThrustChange).toBe(false);
      }
    }

    expect(reportedChanges).toEqual([1.4, 1.7]);
  });

  it('reports the fuel cutoff once and shows zero thrust on Earth when the packet arrives', () => {
    const craft = { ...testCadetCraft, initialFuelKg: 2.4 };
    let earthFlight = createEarthControlFlight(craft, { altitudeM: 600, descentSpeedMs: 10 });

    for (let step = 0; step < 14; step++) {
      earthFlight = stepEarthControlFlight(earthFlight, craft, 100);
    }
    expect(earthFlight.trueState.actualThrustN).toBe(craft.maxThrustN);
    expect(earthFlight.commandQueue[0]!.isChange).toBe(false);

    earthFlight = stepEarthControlFlight(earthFlight, craft, 100);
    const cutoffPacket = earthFlight.telemetryQueue.at(-1)!;
    expect(cutoffPacket).toMatchObject({
      emittedAtS: 1.5,
      arriveAtS: 2.8,
      reportsThrustChange: true,
      state: { fuelKg: 0, actualThrustN: 0, outcome: { kind: 'in_flight' } },
    });

    while (earthFlight.earthTimeS < cutoffPacket.arriveAtS) {
      earthFlight = stepEarthControlFlight(earthFlight, craft, 100);
      expect(earthFlight.telemetryQueue.at(-1)!.reportsThrustChange).toBe(false);
    }
    const previousEarthSample = earthFlight.history.at(-2)!;
    expect(previousEarthSample.earthObservedState.actualThrustN).toBe(craft.maxThrustN);
    expect(earthFlight.earthObservedState).toBe(cutoffPacket.state);
  });

  it('produces an exact 2.6 s closed-loop response from lunar event to lunar engine ignition', () => {
    // Craft starts at v = 10 m/s in free fall (g = 1.62 m/s^2).
    // At t = 1.0 s (step 10), true descent speed crosses 11.62 m/s: v(1.0) = 11.62 m/s.
    // Telemetry of t = 1.0 s must reach Earth at t = 2.3 s (step 23).
    // Operator reacts immediately when Earth instruments show v >= 11.62 m/s by commanding 100% throttle.
    // That command must fire the Moon engine starting at t = 3.6 s (step 37, over [3.6, 3.7]),
    // i.e. exactly 2.6 s after the 1.0 s event!
    let earthFlight = createEarthControlFlight(testCadetCraft, {
      altitudeM: 600,
      descentSpeedMs: 10,
    });

    let eventTimeS: number | null = null;
    let earthSawEventTimeS: number | null = null;
    let moonEngineFiredTimeS: number | null = null;

    for (let step = 1; step <= 50; step++) {
      const operatorCommand =
        earthFlight.earthObservedState.descentSpeedMs >= 11.62 - 1e-9 ? 100 : 0;
      const prevEarthTimeS = earthFlight.earthTimeS;
      earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, operatorCommand);

      if (eventTimeS === null && earthFlight.trueState.descentSpeedMs >= 11.62 - 1e-9) {
        eventTimeS = earthFlight.earthTimeS;
      }
      if (
        earthSawEventTimeS === null &&
        earthFlight.earthObservedState.descentSpeedMs >= 11.62 - 1e-9
      ) {
        earthSawEventTimeS = earthFlight.earthTimeS;
      }
      if (moonEngineFiredTimeS === null && earthFlight.trueState.actualThrustN > 0) {
        // Engine fired during [prevEarthTimeS, earthFlight.earthTimeS]
        moonEngineFiredTimeS = prevEarthTimeS;
      }
    }

    expect(eventTimeS).toBeCloseTo(1.0, 9);
    expect(earthSawEventTimeS).toBeCloseTo(2.3, 9); // +1.3 s telemetry delay
    expect(moonEngineFiredTimeS).toBeCloseTo(3.6, 9); // +2.6 s total closed-loop delay
    expect(earthSawEventTimeS! - eventTimeS!).toBeCloseTo(1.3, 9);
    expect(moonEngineFiredTimeS! - eventTimeS!).toBeCloseTo(2.6, 9);
  });

  it('preserves strict causality and paired true/Earth trajectory history through crash and post-touchdown signal transit', () => {
    // Free fall from h0 = 40 m, v0 = 15 m/s, g = 1.62 m/s^2:
    // 0.81 t^2 + 15 t - 40 = 0 -> t_crash = (-15 + sqrt(354.6)) / 1.62 ~= 2.36469 s
    // So Moon crashes during step 24 (earthTimeS = 2.4 s),
    // and crash telemetry arrives at Earth 1.3 s later at step 37 (earthTimeS = 3.7 s).
    let earthFlight = createEarthControlFlight(testCadetCraft, {
      altitudeM: 40,
      descentSpeedMs: 15,
    });

    for (let i = 0; i < 24; i++) {
      earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, 0);
    }

    // Moon has crashed at earthTimeS = 2.4 s, but Earth still sees in-flight telemetry from t = 1.1 s
    expect(earthFlight.earthTimeS).toBeCloseTo(2.4, 9);
    expect(earthFlight.trueState.outcome.kind).toBe('hard_crash');
    expect(earthFlight.trueState.altitudeM).toBe(0);
    expect(earthFlight.earthObservedState.outcome.kind).toBe('in_flight');
    expect(earthFlight.earthObservedState.altitudeM).toBeGreaterThan(20);
    expect(earthFlight.status).toBe('in_flight');

    // Advance 12 more steps (to earthTimeS = 3.6 s): crash signal is still in transit
    for (let i = 0; i < 12; i++) {
      earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, 100);
    }
    expect(earthFlight.earthTimeS).toBeCloseTo(3.6, 9);
    expect(earthFlight.status).toBe('in_flight');
    expect(earthFlight.earthObservedState.outcome.kind).toBe('in_flight');

    // Step 37 (earthTimeS = 3.7 s): crash telemetry arrives at Earth and ends the attempt
    earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, 100);
    expect(earthFlight.earthTimeS).toBeCloseTo(3.7, 9);
    expect(earthFlight.status).toBe('finished');
    expect(earthFlight.earthObservedState.outcome.kind).toBe('hard_crash');
    expect(earthFlight.earthObservedState).toEqual(earthFlight.trueState);

    // Stepping after finished is a no-op
    const afterFinished = stepEarthControlFlight(earthFlight, testCadetCraft, 100);
    expect(afterFinished).toBe(earthFlight);

    // Verify full synchronized paired trajectory for post-flight ghost comparison
    expect(earthFlight.history).toHaveLength(38); // steps 0..37
    expect(earthFlight.history[0]!.earthTimeS).toBe(0);
    expect(earthFlight.history[37]!.earthTimeS).toBeCloseTo(3.7, 9);

    for (let idx = 13; idx < earthFlight.history.length; idx++) {
      const current = earthFlight.history[idx]!;
      const laggedTrue = earthFlight.history[idx - 13]!.trueState;
      expect(current.earthObservedState).toEqual(laggedTrue);
    }
  });

  it('tracks clamped in-flight command packets and marks throttle changes for link animation', () => {
    let earthFlight = createEarthControlFlight(testCadetCraft, {
      altitudeM: 600,
      descentSpeedMs: 10,
    });

    earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, 0); // t=0.0 -> 0.1, no change
    earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, 150); // t=0.1 -> 0.2, clamped to 100, isChange=true
    earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, 100); // t=0.2 -> 0.3, held at 100, isChange=false
    earthFlight = stepEarthControlFlight(earthFlight, testCadetCraft, -20); // t=0.3 -> 0.4, clamped to 0, isChange=true

    const recentPackets = earthFlight.commandQueue.slice(-4);
    expect(recentPackets).toEqual([
      { sentAtS: 0, arriveAtS: 1.3, throttlePercent: 0, isChange: false },
      { sentAtS: 0.1, arriveAtS: 1.4, throttlePercent: 100, isChange: true },
      { sentAtS: 0.2, arriveAtS: 1.5, throttlePercent: 100, isChange: false },
      { sentAtS: 0.3, arriveAtS: 1.6, throttlePercent: 0, isChange: true },
    ]);
  });
});
