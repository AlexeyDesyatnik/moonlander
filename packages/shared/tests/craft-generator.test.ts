import { describe, expect, it } from 'vitest';
import {
  LEAGUES,
  LEAGUE_DESCRIPTORS,
  SIMULATION_DT_S,
  createInitialFlightState,
  generateCraftConfig,
  getNominalInitialConditions,
  stepFlight,
  type CraftConfig,
  type InitialConditions,
  type League,
} from '../src/index.js';

function shouldIgniteConstantMassBrake(
  altitudeM: number,
  descentSpeedMs: number,
  maxUpwardDecel: number,
  gravityMs2: number,
): boolean {
  if (descentSpeedMs <= 0) {
    return false;
  }
  const dt = SIMULATION_DT_S;
  const altAfterCoast = altitudeM - descentSpeedMs * dt - 0.5 * gravityMs2 * dt * dt;
  const speedAfterCoast = descentSpeedMs + gravityMs2 * dt;
  const stopDistAfterCoast = (speedAfterCoast * speedAfterCoast) / (2 * maxUpwardDecel);
  return altAfterCoast <= stopDistAfterCoast;
}

function flyTimelyConstantMassBurn(
  craft: CraftConfig,
  initial: InitialConditions,
): ReturnType<typeof createInitialFlightState> {
  const totalMassKg = craft.dryMassKg + craft.initialFuelKg;
  const maxUpwardDecel = craft.maxThrustN / totalMassKg - craft.gravityMs2;
  const safeFlareSpeed = craft.softLandingMaxSpeedMs * 0.8;
  let state = createInitialFlightState(craft, initial);

  while (state.outcome.kind === 'in_flight') {
    const igniteMain = shouldIgniteConstantMassBrake(
      state.altitudeM,
      state.descentSpeedMs,
      maxUpwardDecel,
      craft.gravityMs2,
    );
    const trimLow = state.altitudeM < 5 && state.descentSpeedMs > safeFlareSpeed;
    const throttle = igniteMain || trimLow ? 100 : 0;
    state = stepFlight(state, craft, throttle);
  }
  return state;
}

function flyPrematureTwoImpulseBurn(
  craft: CraftConfig,
  initial: InitialConditions,
): ReturnType<typeof createInitialFlightState> {
  const totalMassKg = craft.dryMassKg + craft.initialFuelKg;
  const maxUpwardDecel = craft.maxThrustN / totalMassKg - craft.gravityMs2;
  const safeFlareSpeed = craft.softLandingMaxSpeedMs * 0.8;
  let state = createInitialFlightState(craft, initial);
  let pausedAtMidAlt = false;

  while (state.outcome.kind === 'in_flight') {
    if (!pausedAtMidAlt && state.altitudeM > 180) {
      const igniteMid = shouldIgniteConstantMassBrake(
        state.altitudeM - 180,
        state.descentSpeedMs,
        maxUpwardDecel,
        craft.gravityMs2,
      );
      if (igniteMid) {
        state = stepFlight(state, craft, 100);
        if (state.descentSpeedMs <= 0.5) {
          pausedAtMidAlt = true;
        }
        continue;
      }
      state = stepFlight(state, craft, 0);
      continue;
    }

    const igniteMain = shouldIgniteConstantMassBrake(
      state.altitudeM,
      state.descentSpeedMs,
      maxUpwardDecel,
      craft.gravityMs2,
    );
    const trimLow = state.altitudeM < 5 && state.descentSpeedMs > safeFlareSpeed;
    const throttle = igniteMain || trimLow ? 100 : 0;
    state = stepFlight(state, craft, throttle);
  }
  return state;
}

function flyTesterClosedLoopGuidance(
  craft: CraftConfig,
  initial: InitialConditions,
): ReturnType<typeof createInitialFlightState> {
  let state = createInitialFlightState(craft, initial);
  const initialTotalMassKg = craft.dryMassKg + craft.initialFuelKg;
  const refDecelMs2 = 0.85 * (craft.maxThrustN / initialTotalMassKg - craft.gravityMs2);
  let mainBurnStarted = false;

  while (state.outcome.kind === 'in_flight') {
    const currentMassKg = craft.dryMassKg + state.fuelKg;
    const remRampS =
      craft.maxThrustRateNPerS !== null
        ? (craft.maxThrustN - state.actualThrustN) / craft.maxThrustRateNPerS
        : 0;
    const spoolDvDeficit =
      (0.5 * (craft.maxThrustN - state.actualThrustN) * remRampS) / currentMassKg;
    const effectiveSpeed = Math.max(0, state.descentSpeedMs + spoolDvDeficit);
    const refBurnAlt = (effectiveSpeed * effectiveSpeed - 0.25) / (2 * refDecelMs2);

    if (!mainBurnStarted && state.altitudeM <= refBurnAlt + state.descentSpeedMs * SIMULATION_DT_S) {
      mainBurnStarted = true;
    }

    if (!mainBurnStarted) {
      state = stepFlight(state, craft, 0);
      continue;
    }

    const targetSpeedMs = Math.sqrt(0.45 * 0.45 + 2 * refDecelMs2 * Math.max(0, state.altitudeM));
    const speedError = state.descentSpeedMs - targetSpeedMs;
    const desiredThrustN = Math.max(
      0,
      currentMassKg * (craft.gravityMs2 + refDecelMs2 + speedError * 2.5),
    );
    const rawThrottle = (desiredThrustN / craft.maxThrustN) * 100;
    const throttle = rawThrottle < craft.minThrottlePercent * 0.5 ? 0 : Math.min(100, rawThrottle);
    state = stepFlight(state, craft, throttle);
  }
  return state;
}

describe('Seam 1: Deterministic CraftConfig generator', () => {
  const leagues: readonly League[] = ['cadets', 'engineers', 'testers'];

  it('provides neutral league descriptors without referencing school grade numbers', () => {
    expect(LEAGUES).toEqual(['cadets', 'engineers', 'testers']);
    expect(LEAGUE_DESCRIPTORS.cadets.name).toBe('Курсанты');
    expect(LEAGUE_DESCRIPTORS.engineers.name).toBe('Инженеры');
    expect(LEAGUE_DESCRIPTORS.testers.name).toBe('Испытатели');

    for (const league of LEAGUES) {
      const desc = LEAGUE_DESCRIPTORS[league];
      const combined = `${desc.name} ${desc.physicsTagline} ${desc.description}`;
      expect(combined).not.toMatch(/класс/i);
      expect(combined).not.toMatch(/\b(7|8|9|10|11)\b/);
    }
  });

  it('keeps identical physical craft parameters across all three leagues for the same seed while varying realism rules', () => {
    const cadet = generateCraftConfig('session-7-team-vega', 'cadets');
    const engineer = generateCraftConfig('session-7-team-vega', 'engineers');
    const tester = generateCraftConfig('session-7-team-vega', 'testers');

    for (const other of [engineer, tester]) {
      expect(other.dryMassKg).toBe(cadet.dryMassKg);
      expect(other.initialFuelKg).toBe(cadet.initialFuelKg);
      expect(other.maxThrustN).toBe(cadet.maxThrustN);
      expect(other.specificFuelConsumptionKgPerNs).toBe(cadet.specificFuelConsumptionKgPerNs);
      expect(other.gravityMs2).toBe(cadet.gravityMs2);
      expect(other.returnReserveFuelKg).toBe(cadet.returnReserveFuelKg);
    }

    expect(getNominalInitialConditions('engineers')).toEqual(
      getNominalInitialConditions('cadets'),
    );
    expect(getNominalInitialConditions('testers')).toEqual(
      getNominalInitialConditions('cadets'),
    );

    expect([
      cadet.softLandingMaxSpeedMs,
      engineer.softLandingMaxSpeedMs,
      tester.softLandingMaxSpeedMs,
    ]).toEqual([5, 2, 1]);
    expect([cadet.minThrottlePercent, engineer.minThrottlePercent]).toEqual([0, 0]);
    expect(tester.minThrottlePercent).toBeGreaterThanOrEqual(18);
    expect([cadet.maxThrustRateNPerS, engineer.maxThrustRateNPerS]).toEqual([null, null]);
    expect(tester.maxThrustRateNPerS).not.toBeNull();
  });

  it('deterministically generates identical configs for the same (seed, league) and distinct configs across seeds', () => {
    for (const league of leagues) {
      const first = generateCraftConfig('session-7-team-vega', league);
      const second = generateCraftConfig('session-7-team-vega', league);
      expect(second).toEqual(first);
      expect(first.league).toBe(league);
    }

    const seenSignatures = new Set<string>();
    for (let i = 1; i <= 20; i++) {
      const cfg = generateCraftConfig(`team-seed-${i}`, 'engineers');
      seenSignatures.add(
        `${cfg.dryMassKg}:${cfg.initialFuelKg}:${cfg.maxThrustN}:${cfg.returnReserveFuelKg}`,
      );
    }
    expect(seenSignatures.size).toBeGreaterThanOrEqual(15);
  });

  it('generates Cadets configs with nominal descent duration within 25-50 s', () => {
    for (let i = 1; i <= 15; i++) {
      const craft = generateCraftConfig(`school-week-team-${i}`, 'cadets');
      expect(craft.softLandingMaxSpeedMs).toBe(5);
      expect(craft.minThrottlePercent).toBe(0);
      expect(craft.maxThrustRateNPerS).toBeNull();

      const end = flyTimelyConstantMassBurn(craft, getNominalInitialConditions('cadets'));
      expect(end.outcome).toEqual({
        kind: 'soft_landing',
        touchdownSpeedMs: expect.any(Number),
        remainingFuelKg: expect.any(Number),
        returnReserveMet: true,
      });
      expect(end.timeS).toBeGreaterThanOrEqual(25);
      expect(end.timeS).toBeLessThanOrEqual(50);
    }
  });

  it('generates Engineers configs with 25-50 s nominal descent where preserving Return Reserve requires timely single-impulse braking', () => {
    for (let i = 1; i <= 15; i++) {
      const craft = generateCraftConfig(`school-week-team-${i}`, 'engineers');
      const initial = getNominalInitialConditions('engineers');

      const timely = flyTimelyConstantMassBurn(craft, initial);
      expect(timely.outcome).toEqual({
        kind: 'soft_landing',
        touchdownSpeedMs: expect.any(Number),
        remainingFuelKg: expect.any(Number),
        returnReserveMet: true,
      });
      expect(timely.timeS).toBeGreaterThanOrEqual(25);
      expect(timely.timeS).toBeLessThanOrEqual(50);

      const premature = flyPrematureTwoImpulseBurn(craft, initial);
      expect(premature.outcome).toEqual({
        kind: 'soft_landing',
        touchdownSpeedMs: expect.any(Number),
        remainingFuelKg: expect.any(Number),
        returnReserveMet: false,
      });
    }
  });

  it('generates Testers configs with solvable engine constraints and 25-50 s nominal descent', () => {
    for (let i = 1; i <= 15; i++) {
      const craft = generateCraftConfig(`school-week-team-${i}`, 'testers');
      expect(craft.softLandingMaxSpeedMs).toBe(1);
      expect(craft.minThrottlePercent).toBeGreaterThanOrEqual(18);
      expect(craft.maxThrustRateNPerS).not.toBeNull();

      const minOperatingThrustN = (craft.minThrottlePercent / 100) * craft.maxThrustN;
      expect(minOperatingThrustN).toBeLessThan(craft.dryMassKg * craft.gravityMs2);

      const end = flyTesterClosedLoopGuidance(craft, getNominalInitialConditions('testers'));
      expect(end.outcome).toEqual({
        kind: 'soft_landing',
        touchdownSpeedMs: expect.any(Number),
        remainingFuelKg: expect.any(Number),
        returnReserveMet: true,
      });
      expect(end.timeS).toBeGreaterThanOrEqual(25);
      expect(end.timeS).toBeLessThanOrEqual(50);
    }
  });
});
