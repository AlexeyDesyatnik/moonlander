import { describe, expect, it } from 'vitest';
import {
  ENGINEER_SOFT_LANDING_SPEED_MS,
  MOON_GRAVITY_MS2,
  TESTER_SOFT_LANDING_SPEED_MS,
  createInitialFlightState,
  stepFlight,
  type CraftConfig,
} from '../src/index.js';

const testEngineerCraft: CraftConfig = {
  league: 'engineers',
  dryMassKg: 1000,
  initialFuelKg: 500,
  maxThrustN: 5800,
  specificFuelConsumptionKgPerNs: 0.0025,
  gravityMs2: MOON_GRAVITY_MS2,
  softLandingMaxSpeedMs: ENGINEER_SOFT_LANDING_SPEED_MS,
  returnReserveFuelKg: 265,
  minThrottlePercent: 0,
  maxThrustRateNPerS: null,
};

const testerEngineCraft: CraftConfig = {
  league: 'testers',
  dryMassKg: 1000,
  initialFuelKg: 500,
  maxThrustN: 6000,
  specificFuelConsumptionKgPerNs: 0.0025,
  gravityMs2: MOON_GRAVITY_MS2,
  softLandingMaxSpeedMs: TESTER_SOFT_LANDING_SPEED_MS,
  returnReserveFuelKg: 150,
  minThrottlePercent: 25,
  maxThrustRateNPerS: 4000,
};

describe('Seam 1: League physics — Engineers', () => {
  it('stops at h=0 with v=0 when full braking starts at the analytical constant-mass stopping altitude', () => {
    // M0 = 1500 kg, F_max = 5800 N, g = 1.62 m/s^2 -> a_up = 5800/1500 - 1.62 = 337/150 m/s^2
    // From v0 = 30 m/s: h_stop = 900 / (674/150) = 67500 / 337 m, t_stop = 4500 / 337 s, dm = 65250 / 337 kg
    let state = createInitialFlightState(testEngineerCraft, {
      altitudeM: 67500 / 337,
      descentSpeedMs: 30,
    });

    for (let i = 0; i < 150 && state.outcome.kind === 'in_flight'; i++) {
      state = stepFlight(state, testEngineerCraft, 100);
    }

    expect(state.altitudeM).toBe(0);
    expect(state.timeS).toBeCloseTo(4500 / 337, 5);
    expect(state.descentSpeedMs).toBeCloseTo(0, 4);
    expect(state.outcome).toEqual({
      kind: 'soft_landing',
      touchdownSpeedMs: expect.closeTo(0, 4),
      remainingFuelKg: expect.closeTo(500 - 65250 / 337, 4),
      returnReserveMet: true,
    });
  });

  it('enforces the 2 m/s soft-landing speed limit in Engineers', () => {
    expect(ENGINEER_SOFT_LANDING_SPEED_MS).toBe(2);

    const tooFast = stepFlight(
      createInitialFlightState(testEngineerCraft, { altitudeM: 0.1, descentSpeedMs: 2.5 }),
      testEngineerCraft,
      0,
    );
    expect(tooFast.outcome).toEqual({
      kind: 'hard_crash',
      touchdownSpeedMs: expect.any(Number),
      maxAllowedSpeedMs: 2,
      fuelExhausted: false,
    });
  });

  it('remains in flight when hovering mid-air with thrust infinitesimally above lunar weight', () => {
    // M0 = 1500 kg, weight = 1500 * 1.62 = 2430 N.
    // Slightly above hover (accelDown ~ -1e-11 m/s^2) at h0 = 400 m, v0 = 0 must NOT trigger false tangent touchdown.
    const hoverThrottle = ((1500 * MOON_GRAVITY_MS2 + 1.5e-8) / testEngineerCraft.maxThrustN) * 100;
    const state = stepFlight(
      createInitialFlightState(testEngineerCraft, { altitudeM: 400, descentSpeedMs: 0 }),
      testEngineerCraft,
      hoverThrottle,
    );

    expect(state.outcome).toEqual({ kind: 'in_flight' });
    expect(state.altitudeM).toBeCloseTo(400, 6);
  });
});

describe('Seam 1: League physics — Testers', () => {
  it('increases upward braking acceleration as fuel burns off in Testers', () => {
    // dryMass = 960 kg, initialFuel = 640 kg, F_max = 6400 N, sfc = 0.5 kg/(N*s), dt = 0.1 s
    // Step 1: m_0 = 1600 kg -> a_down = 1.62 - 4.00 = -2.38 m/s^2 -> v(0.1) = 9.762 m/s, fuel = 320 kg
    // Step 2: m_1 = 1280 kg -> a_down = 1.62 - 5.00 = -3.38 m/s^2 -> v(0.2) = 9.424 m/s
    const variableMassCraft: CraftConfig = {
      league: 'testers',
      dryMassKg: 960,
      initialFuelKg: 640,
      maxThrustN: 6400,
      specificFuelConsumptionKgPerNs: 0.5,
      gravityMs2: MOON_GRAVITY_MS2,
      softLandingMaxSpeedMs: TESTER_SOFT_LANDING_SPEED_MS,
      returnReserveFuelKg: 100,
      minThrottlePercent: 0,
      maxThrustRateNPerS: null,
    };

    const s0 = createInitialFlightState(variableMassCraft, { altitudeM: 500, descentSpeedMs: 10 });
    const s1 = stepFlight(s0, variableMassCraft, 100);
    const s2 = stepFlight(s1, variableMassCraft, 100);

    expect(s1.descentSpeedMs).toBeCloseTo(9.762, 6);
    expect(s2.descentSpeedMs).toBeCloseTo(9.424, 6);
    expect(s1.descentSpeedMs - s2.descentSpeedMs).toBeGreaterThan(
      s0.descentSpeedMs - s1.descentSpeedMs,
    );
  });

  it('enforces the 1 m/s soft-landing speed limit in Testers', () => {
    expect(TESTER_SOFT_LANDING_SPEED_MS).toBe(1);

    const crashAt1p3 = stepFlight(
      createInitialFlightState(testerEngineCraft, { altitudeM: 0.05, descentSpeedMs: 1.3 }),
      testerEngineCraft,
      0,
    );
    expect(crashAt1p3.outcome.kind).toBe('hard_crash');

    const softAt0p8 = stepFlight(
      createInitialFlightState(testerEngineCraft, { altitudeM: 0.02, descentSpeedMs: 0.8 }),
      testerEngineCraft,
      0,
    );
    expect(softAt0p8.outcome.kind).toBe('soft_landing');
  });

  it('clamps non-zero throttle commands below the minimum operating floor in Testers', () => {
    // minThrottle = 25% of 6000 N = 1500 N, ramp = 400 N/step -> reaches and holds 1500 N in 4 steps
    let state = createInitialFlightState(testerEngineCraft, { altitudeM: 900, descentSpeedMs: 15 });

    for (let i = 0; i < 5; i++) {
      state = stepFlight(state, testerEngineCraft, 8);
    }

    expect(state.actualThrustN).toBeCloseTo(1500, 6);
    expect(state.throttlePercent).toBeCloseTo(25, 6);
  });

  it('keeps the minimum operating thrust floor even for tiny positive throttle commands (e.g. 1e-13) in Testers', () => {
    let state = createInitialFlightState(testerEngineCraft, { altitudeM: 900, descentSpeedMs: 15 });

    // Ramp up to the 25% (1500 N) minimum operating floor with a tiny positive command
    for (let i = 0; i < 4; i++) {
      state = stepFlight(state, testerEngineCraft, 1e-13);
    }

    expect(state.actualThrustN).toBeCloseTo(1500, 6);
    expect(state.throttlePercent).toBeCloseTo(25, 6);

    // Must not shut down the running engine either
    const next = stepFlight(state, testerEngineCraft, 1e-13);
    expect(next.actualThrustN).toBeCloseTo(1500, 6);
    expect(next.throttlePercent).toBeCloseTo(25, 6);
  });

  it('caps thrust ramp-up and ramp-down speed to maxThrustRateNPerS in Testers', () => {
    let state = createInitialFlightState(testerEngineCraft, { altitudeM: 900, descentSpeedMs: 15 });

    // Ramp up toward 100% (6000 N) at max 400 N per 0.1 s step
    for (let i = 1; i <= 15; i++) {
      const prev = state.actualThrustN;
      state = stepFlight(state, testerEngineCraft, 100);
      expect(state.actualThrustN).toBeCloseTo(Math.min(6000, i * 400), 6);
      expect(state.actualThrustN - prev).toBeLessThanOrEqual(400 + 1e-9);
    }

    // Ramp down toward 10% (clamped to 25% = 1500 N floor) at max 400 N per 0.1 s step
    for (let i = 1; i <= 12; i++) {
      const prev = state.actualThrustN;
      state = stepFlight(state, testerEngineCraft, 10);
      expect(state.actualThrustN).toBeCloseTo(Math.max(1500, 6000 - i * 400), 6);
      expect(prev - state.actualThrustN).toBeLessThanOrEqual(400 + 1e-9);
    }
  });

  it('shuts the engine down smoothly to 0 N when 0% throttle is commanded in Testers', () => {
    let state = createInitialFlightState(testerEngineCraft, { altitudeM: 900, descentSpeedMs: 15 });
    for (let i = 0; i < 4; i++) {
      state = stepFlight(state, testerEngineCraft, 25);
    }
    expect(state.actualThrustN).toBeCloseTo(1500, 6);

    // 1500 -> 1100 -> 700 -> 300 -> 0 N
    const shutdownSteps: number[] = [];
    for (let i = 0; i < 4; i++) {
      state = stepFlight(state, testerEngineCraft, 0);
      shutdownSteps.push(Math.round(state.actualThrustN));
    }

    expect(shutdownSteps).toEqual([1100, 700, 300, 0]);
    expect(state.throttlePercent).toBe(0);
  });
});
