import { describe, expect, it } from 'vitest';
import {
  CADET_SOFT_LANDING_SPEED_MS,
  MOON_GRAVITY_MS2,
  SIMULATION_DT_S,
  createInitialFlightState,
  stepFlight,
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

describe('Seam 1: Simulation core (Cadets)', () => {
  it('simulates free fall from rest matching analytical lunar kinematics with positive descent speed', () => {
    let state = createInitialFlightState(testCadetCraft, {
      altitudeM: 500,
      descentSpeedMs: 0,
    });

    // Advance 100 steps = 10.0 s at 0% throttle
    // Analytical: v(10) = 1.62 * 10 = 16.2 m/s (positive downward)
    //             h(10) = 500 - 0.5 * 1.62 * 100 = 419.0 m
    for (let i = 0; i < 100; i++) {
      state = stepFlight(state, testCadetCraft, 0);
    }

    expect(SIMULATION_DT_S).toBe(0.1);
    expect(state.timeS).toBeCloseTo(10.0, 9);
    expect(state.descentSpeedMs).toBeCloseTo(16.2, 6);
    expect(state.altitudeM).toBeCloseTo(419.0, 6);
    expect(state.fuelKg).toBeCloseTo(600.0, 6);
    expect(state.actualThrustN).toBe(0);
    expect(state.outcome).toEqual({ kind: 'in_flight' });
  });

  it('uses constant inertial mass in Cadets, clamps throttle to 0-100%, and reports negative descentSpeedMs when climbing', () => {
    let state = createInitialFlightState(testCadetCraft, {
      altitudeM: 500,
      descentSpeedMs: 0,
    });

    // 150% commanded should clamp to 100% (F = 6400 N, M = 1600 kg -> a = 1.62 - 4.0 = -2.38 m/s^2)
    // After 5.0 s (50 steps):
    //   v = -2.38 * 5 = -11.9 m/s (negative = climbing)
    //   h = 500 + 0.5 * 2.38 * 25 = 529.75 m
    //   fuel burned = 6400 * 0.0025 * 5 = 80 kg -> 520 kg remaining
    for (let i = 0; i < 50; i++) {
      state = stepFlight(state, testCadetCraft, 150);
    }

    expect(state.timeS).toBeCloseTo(5.0, 9);
    expect(state.descentSpeedMs).toBeCloseTo(-11.9, 6);
    expect(state.altitudeM).toBeCloseTo(529.75, 6);
    expect(state.fuelKg).toBeCloseTo(520.0, 6);
    expect(state.throttlePercent).toBe(100);
    expect(state.actualThrustN).toBe(6400);

    // Negative throttle clamps to 0%
    const coastState = stepFlight(state, testCadetCraft, -25);
    expect(coastState.throttlePercent).toBe(0);
    expect(coastState.actualThrustN).toBe(0);
  });

  it('triggers touchdown sensor at h=0 with sub-step interpolation and shuts off engine immediately', () => {
    // Analytical free-fall touchdown: h0 = 0.25 m, v0 = 4.0 m/s, g = 1.62 m/s^2
    // 0.81*dt^2 + 4.0*dt - 0.25 = 0 -> dt = (-4 + sqrt(16.81))/1.62 = 0.1/1.62 s
    // v(dt) = 4.0 + 1.62*(0.1/1.62) = 4.1 m/s <= 5 m/s -> soft_landing
    const freeFallInitial = createInitialFlightState(testCadetCraft, {
      altitudeM: 0.25,
      descentSpeedMs: 4.0,
    });
    const landedFreeFall = stepFlight(freeFallInitial, testCadetCraft, 0);

    expect(landedFreeFall.altitudeM).toBe(0);
    expect(landedFreeFall.timeS).toBeCloseTo(0.1 / 1.62, 6);
    expect(landedFreeFall.descentSpeedMs).toBeCloseTo(4.1, 6);
    expect(landedFreeFall.actualThrustN).toBe(0);
    expect(landedFreeFall.throttlePercent).toBe(0);
    expect(landedFreeFall.outcome).toEqual({
      kind: 'soft_landing',
      touchdownSpeedMs: expect.closeTo(4.1, 6),
      remainingFuelKg: 600,
      returnReserveMet: true,
    });

    // Powered touchdown inside a step: h0 = 0.2 m, v0 = 4.5 m/s, 100% throttle (a = -2.38, burn = 16 kg/s)
    // v_final = sqrt(4.5^2 - 2*2.38*0.2) = sqrt(19.298) ~= 4.3929489 m/s
    // dt = (4.5 - sqrt(19.298)) / 2.38 ~= 0.044979456 s
    const poweredInitial = createInitialFlightState(testCadetCraft, {
      altitudeM: 0.2,
      descentSpeedMs: 4.5,
    });
    const landedPowered = stepFlight(poweredInitial, testCadetCraft, 100);
    const expectedV = Math.sqrt(19.298);
    const expectedDt = (4.5 - expectedV) / 2.38;
    const expectedFuel = 600 - 16 * expectedDt;

    expect(landedPowered.altitudeM).toBe(0);
    expect(landedPowered.timeS).toBeCloseTo(expectedDt, 6);
    expect(landedPowered.descentSpeedMs).toBeCloseTo(expectedV, 6);
    expect(landedPowered.fuelKg).toBeCloseTo(expectedFuel, 6);
    expect(landedPowered.actualThrustN).toBe(0);
    expect(landedPowered.throttlePercent).toBe(0);
    expect(landedPowered.outcome.kind).toBe('soft_landing');

    // Subsequent steps do not bounce the landed craft even at 100% throttle
    const afterLanding = stepFlight(landedPowered, testCadetCraft, 100);
    expect(afterLanding).toEqual(landedPowered);
  });

  it('detects touchdown just before the step ends when thrust nearly balances lunar weight', () => {
    const expectedTouchdownTimeS = 0.099999;
    const descentSpeedMs = 0.99;
    const accelDownMs2 = 1.02e-12;
    const inertialMassKg = testCadetCraft.dryMassKg + testCadetCraft.initialFuelKg;
    const thrustN = (testCadetCraft.gravityMs2 - accelDownMs2) * inertialMassKg;
    const initial = createInitialFlightState(testCadetCraft, {
      altitudeM:
        descentSpeedMs * expectedTouchdownTimeS + 0.5 * accelDownMs2 * expectedTouchdownTimeS ** 2,
      descentSpeedMs,
    });

    const landed = stepFlight(initial, testCadetCraft, (thrustN / testCadetCraft.maxThrustN) * 100);

    expect(landed.outcome.kind).toBe('soft_landing');
    expect(landed.altitudeM).toBe(0);
    expect(landed.timeS).toBeCloseTo(expectedTouchdownTimeS, 8);
  });

  it('records hard_crash when touchdown speed exceeds 5 m/s', () => {
    const initial = createInitialFlightState(testCadetCraft, {
      altitudeM: 0.5,
      descentSpeedMs: 8.0,
    });
    const crashed = stepFlight(initial, testCadetCraft, 0);

    expect(crashed.altitudeM).toBe(0);
    expect(crashed.actualThrustN).toBe(0);
    expect(crashed.outcome.kind).toBe('hard_crash');
    if (crashed.outcome.kind === 'hard_crash') {
      expect(crashed.outcome.touchdownSpeedMs).toBeGreaterThan(8.0);
      expect(crashed.outcome.maxAllowedSpeedMs).toBe(5);
    }
  });

  it('forces thrust to 0% when fuel is exhausted mid-step and continues free fall', () => {
    const lowFuelCraft: CraftConfig = {
      ...testCadetCraft,
      dryMassKg: 1599.2,
      initialFuelKg: 0.8, // burns at 16 kg/s -> exactly 0.05 s of thrust at 100%
    };
    const initial = createInitialFlightState(lowFuelCraft, {
      altitudeM: 500,
      descentSpeedMs: 0,
    });

    // Step 1: 0.05 s powered (a = -2.38) + 0.05 s free fall (a = +1.62)
    // v1 = -0.119, h1 = 500.002975
    // v2 = -0.119 + 0.081 = -0.038, h2 = 500.002975 + 0.00595 - 0.002025 = 500.0069
    const step1 = stepFlight(initial, lowFuelCraft, 100);
    expect(step1.fuelKg).toBe(0);
    expect(step1.throttlePercent).toBe(0);
    expect(step1.actualThrustN).toBe(0);
    expect(step1.descentSpeedMs).toBeCloseTo(-0.038, 6);
    expect(step1.altitudeM).toBeCloseTo(500.0069, 6);
    expect(step1.outcome).toEqual({ kind: 'in_flight' });

    // Step 2: fuel is empty -> pure free fall despite 100% throttle command
    const step2 = stepFlight(step1, lowFuelCraft, 100);
    expect(step2.fuelKg).toBe(0);
    expect(step2.throttlePercent).toBe(0);
    expect(step2.actualThrustN).toBe(0);
    expect(step2.descentSpeedMs).toBeCloseTo(0.124, 6);
  });

  it('ends flight with out_of_bounds (altitude_ceiling) when exceeding 2 * h_0', () => {
    let state = createInitialFlightState(testCadetCraft, {
      altitudeM: 100,
      descentSpeedMs: 0,
    });

    for (let i = 0; i < 200 && state.outcome.kind === 'in_flight'; i++) {
      state = stepFlight(state, testCadetCraft, 100);
    }

    expect(state.altitudeM).toBeGreaterThan(200);
    expect(state.outcome).toEqual({
      kind: 'out_of_bounds',
      reason: 'altitude_ceiling',
    });
    expect(state.actualThrustN).toBe(0);
    expect(state.throttlePercent).toBe(0);
  });

  it('detects an altitude_ceiling breach when the trajectory peaks above 2 * h_0 mid-step and drops back below by step end', () => {
    // Ceiling = 2 * 100 = 200 m.
    // Free-fall climb near ceiling: h0 = 199.998 m, v0 = -0.1 m/s, a = +1.62 m/s^2, dt = 0.1 s.
    // Apex at delta = 0.1 / 1.62 ~= 0.0617 s reaches h_apex ~= 200.001086 m > 200 m,
    // while end-of-step altitude h(0.1) = 199.9999 m < 200 m.
    const nearCeilingState = {
      ...createInitialFlightState(testCadetCraft, { altitudeM: 100, descentSpeedMs: 0 }),
      altitudeM: 199.998,
      descentSpeedMs: -0.1,
    };

    const coastResult = stepFlight(nearCeilingState, testCadetCraft, 0);
    expect(coastResult.outcome).toEqual({
      kind: 'out_of_bounds',
      reason: 'altitude_ceiling',
    });
    expect(coastResult.altitudeM).toBeGreaterThan(200);
    expect(coastResult.descentSpeedMs).toBe(0);
    expect(coastResult.timeS).toBeCloseTo(0.1 / 1.62, 4);
    expect(coastResult.actualThrustN).toBe(0);
    expect(coastResult.throttlePercent).toBe(0);

    // Mid-step fuel exhaustion case: 0.01 s powered climb + 0.09 s coast peaks at ~200.0008 m
    // and ends at ~199.9992 m < 200 m.
    const tinyFuelCraft: CraftConfig = {
      ...testCadetCraft,
      dryMassKg: 1599.84,
      initialFuelKg: 0.16,
    };
    const fuelExhaustionState = {
      ...createInitialFlightState(tinyFuelCraft, { altitudeM: 100, descentSpeedMs: 0 }),
      altitudeM: 199.9985,
      descentSpeedMs: -0.05,
    };

    const splitStepResult = stepFlight(fuelExhaustionState, tinyFuelCraft, 100);
    expect(splitStepResult.outcome).toEqual({
      kind: 'out_of_bounds',
      reason: 'altitude_ceiling',
    });
    expect(splitStepResult.altitudeM).toBeGreaterThan(200);
    expect(splitStepResult.descentSpeedMs).toBe(0);
    expect(splitStepResult.timeS).toBeGreaterThan(0.01);
    expect(splitStepResult.timeS).toBeLessThan(0.1);
    expect(splitStepResult.actualThrustN).toBe(0);
    expect(splitStepResult.throttlePercent).toBe(0);
  });

  it('ends flight with out_of_bounds (time_limit) at 240 s', () => {
    const hoverCraft: CraftConfig = {
      ...testCadetCraft,
      dryMassKg: 1000,
      initialFuelKg: 600,
      specificFuelConsumptionKgPerNs: 0.0005, // burn at hover (2592 N) = 1.296 kg/s -> 311 kg over 240 s
    };
    const hoverThrottle = ((1600 * MOON_GRAVITY_MS2) / hoverCraft.maxThrustN) * 100;

    let state = createInitialFlightState(hoverCraft, {
      altitudeM: 500,
      descentSpeedMs: 0,
    });

    for (let i = 0; i < 2399; i++) {
      state = stepFlight(state, hoverCraft, hoverThrottle);
    }
    expect(state.timeS).toBeCloseTo(239.9, 6);
    expect(state.outcome).toEqual({ kind: 'in_flight' });

    state = stepFlight(state, hoverCraft, hoverThrottle);
    expect(state.timeS).toBeCloseTo(240.0, 6);
    expect(state.outcome).toEqual({
      kind: 'out_of_bounds',
      reason: 'time_limit',
    });
    expect(state.actualThrustN).toBe(0);
    expect(state.throttlePercent).toBe(0);
  });
});
