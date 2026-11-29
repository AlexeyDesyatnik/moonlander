import { assert, describe, expect, it } from 'vitest';
import {
  DEFAULT_FREE_FLIGHT_CADET_CRAFT,
  ENGINEER_SOFT_LANDING_SPEED_MS,
  LEAGUES,
  MOON_GRAVITY_MS2,
  TESTER_SOFT_LANDING_SPEED_MS,
  TEST_SERIES_SCENARIO_COUNT,
  VICTORY_RANK_LABELS,
  compareLeagueRecords,
  computeLandingEfficiencyPercent,
  computeReferenceFuelKg,
  evaluateTestSeries,
  generateCraftConfig,
  generateTestSeries,
  type AutopilotProgram,
  type CraftConfig,
  type League,
} from '../src/index.js';

describe('Seam 1: Test Series generator & reference fuel solver', () => {
  describe('generateTestSeries', () => {
    it('deterministically generates 5 stratified scenarios per (seed, league) within solvable energy bounds', () => {
      for (const league of LEAGUES) {
        const first = generateTestSeries('team-alpha', league);
        const second = generateTestSeries('team-alpha', league);
        expect(first).toEqual(second);
        expect(first).toHaveLength(TEST_SERIES_SCENARIO_COUNT);

        // Stratified across 5 altitude bands and 5 speed bands (each band represented once)
        const altBands = new Set(
          first.map((s) => {
            if (s.altitudeM <= 485) return 0;
            if (s.altitudeM <= 530) return 1;
            if (s.altitudeM <= 575) return 2;
            if (s.altitudeM <= 625) return 3;
            return 4;
          }),
        );
        const speedBands = new Set(
          first.map((s) => {
            if (s.descentSpeedMs <= 5) return 0;
            if (s.descentSpeedMs <= 8) return 1;
            if (s.descentSpeedMs <= 11) return 2;
            if (s.descentSpeedMs <= 14) return 3;
            return 4;
          }),
        );
        expect(altBands.size).toBe(5);
        expect(speedBands.size).toBe(5);

        for (const scenario of first) {
          expect(scenario.altitudeM).toBeGreaterThanOrEqual(450);
          expect(scenario.altitudeM).toBeLessThanOrEqual(675);
          expect(scenario.descentSpeedMs).toBeGreaterThanOrEqual(3);
          expect(scenario.descentSpeedMs).toBeLessThanOrEqual(17);
          const specificEnergy = scenario.descentSpeedMs ** 2 + 2 * 1.62 * scenario.altitudeM;
          expect(specificEnergy).toBeLessThanOrEqual(2260);
        }
      }

      // Distinct across seeds and across leagues for the same seed
      const cadets = generateTestSeries('team-alpha', 'cadets');
      const engineers = generateTestSeries('team-alpha', 'engineers');
      const otherSeed = generateTestSeries('team-beta', 'cadets');
      expect(cadets).not.toEqual(engineers);
      expect(cadets).not.toEqual(otherSeed);

      // Verify craft compatibility across 20 seeds
      for (let i = 1; i <= 20; i++) {
        for (const league of LEAGUES as readonly League[]) {
          const craft = generateCraftConfig(`seed-${i}`, league);
          const series = generateTestSeries(`seed-${i}`, league);
          expect(series).toHaveLength(5);
          expect(craft.initialFuelKg).toBeGreaterThan(craft.returnReserveFuelKg);
        }
      }
    });
  });

  describe('computeReferenceFuelKg & computeLandingEfficiencyPercent', () => {
    const engineerCraft: CraftConfig = {
      ...DEFAULT_FREE_FLIGHT_CADET_CRAFT,
      league: 'engineers',
      softLandingMaxSpeedMs: ENGINEER_SOFT_LANDING_SPEED_MS,
    };

    const testerInstantCraft: CraftConfig = {
      league: 'testers',
      dryMassKg: 1000,
      initialFuelKg: 600,
      maxThrustN: 6400,
      specificFuelConsumptionKgPerNs: 0.0025,
      gravityMs2: MOON_GRAVITY_MS2,
      softLandingMaxSpeedMs: TESTER_SOFT_LANDING_SPEED_MS,
      returnReserveFuelKg: 180,
      minThrottlePercent: 20,
      maxThrustRateNPerS: null,
    };

    it('matches analytical braking to the touchdown speed limit in the constant-mass leagues', () => {
      // Coast for 2 s to v = 24 m/s, then brake at 2.38 m/s² to v = 5 m/s.
      const cadetBrakingDistanceM = (24 ** 2 - 5 ** 2) / (2 * 2.38);
      expect(
        computeReferenceFuelKg(DEFAULT_FREE_FLIGHT_CADET_CRAFT, {
          altitudeM: cadetBrakingDistanceM + 20.76 * 2 + 0.5 * 1.62 * 2 ** 2,
          descentSpeedMs: 20.76,
        }),
      ).toBeCloseTo(16 * (24 - 5) / 2.38, 8);

      // The Pilots burn lasts for the final 202 m, from sqrt(965.52) m/s down to 2 m/s.
      expect(
        computeReferenceFuelKg(engineerCraft, {
          altitudeM: 500,
          descentSpeedMs: 0,
        }),
      ).toBeCloseTo(16 * (Math.sqrt(965.52) - 2) / 2.38, 8);
    });

    it('uses no reference fuel if free fall already meets the touchdown speed limit', () => {
      const initial = { altitudeM: 0.1, descentSpeedMs: 0 };
      const rampedCraft = { ...testerInstantCraft, maxThrustRateNPerS: 4000 };
      expect(computeReferenceFuelKg(DEFAULT_FREE_FLIGHT_CADET_CRAFT, initial)).toBe(0);
      expect(computeReferenceFuelKg(rampedCraft, initial)).toBe(0);
    });

    it('matches exact Tsiolkovsky analytical solution for variable-mass testers and reflects thrust ramp penalties', () => {
      // Coast for 5 s, then burn for 12.5 s from 1600 kg to 1400 kg and touch down at 1 m/s.
      const initial = { altitudeM: 377.75599023, descentSpeedMs: 26.06255705 };
      const tsiolkovskyFuel = computeReferenceFuelKg(testerInstantCraft, initial);
      expect(tsiolkovskyFuel).toBeCloseTo(200.0, 3);

      // Variable mass beats constant mass on the same scenario because mass drops during burn
      const constantMassFuel = computeReferenceFuelKg({
        ...engineerCraft,
        softLandingMaxSpeedMs: testerInstantCraft.softLandingMaxSpeedMs,
      }, initial);
      expect(tsiolkovskyFuel).toBeLessThan(constantMassFuel);

      // Finite thrust ramp rate strictly increases optimal fuel consumption
      const fastRampCraft: CraftConfig = { ...testerInstantCraft, maxThrustRateNPerS: 5000 };
      const slowRampCraft: CraftConfig = { ...testerInstantCraft, maxThrustRateNPerS: 2500 };
      const fastRampFuel = computeReferenceFuelKg(fastRampCraft, {
        altitudeM: 600,
        descentSpeedMs: 10,
      });
      const slowRampFuel = computeReferenceFuelKg(slowRampCraft, {
        altitudeM: 600,
        descentSpeedMs: 10,
      });
      const instantFuel = computeReferenceFuelKg(testerInstantCraft, {
        altitudeM: 600,
        descentSpeedMs: 10,
      });
      expect(fastRampFuel).toBeGreaterThan(instantFuel);
      expect(slowRampFuel).toBeGreaterThan(fastRampFuel);
    });

    it('matches an independently integrated ramped burn that touches down at 1 m/s', () => {
      const craft = generateCraftConfig('audit-2026', 'testers');
      const referenceFuelKg = computeReferenceFuelKg(craft, { altitudeM: 600, descentSpeedMs: 10 });

      // Independent integration puts ignition at about 14.368215 s with this craft.
      expect(referenceFuelKg).toBeCloseTo(199.0154606, 5);
    });

    it('accounts for touchdown before the thrust ramp reaches full power', () => {
      const craft = { ...testerInstantCraft, maxThrustRateNPerS: 6000 };
      const initial = { altitudeM: 1.4805806885250847, descentSpeedMs: 1.2108083126216775 };

      // Coast for 0.03 s, then spend 1 s ramping to 6000 N and touch down at 1 m/s.
      expect(computeReferenceFuelKg(craft, initial)).toBeCloseTo(7.5, 8);
    });

    it('leaves the return reserve after the reference burn in the generated scenarios across 20 seeds', () => {
      for (let i = 1; i <= 20; i++) {
        for (const league of LEAGUES) {
          const seed = `feasibility-${i}`;
          const craft = generateCraftConfig(seed, league);
          const scenarios = generateTestSeries(seed, league);
          const usableBudget = craft.initialFuelKg - craft.returnReserveFuelKg;
          for (const scenario of scenarios) {
            const refFuel = computeReferenceFuelKg(craft, scenario);
            expect(refFuel).toBeGreaterThan(0);
            expect(refFuel).toBeLessThan(usableBudget);
          }
        }
      }
    });

    it('computes normalized Landing Efficiency clamped to 0-100% and rounded to two decimals', () => {
      expect(computeLandingEfficiencyPercent(200, 200)).toBe(100);
      expect(computeLandingEfficiencyPercent(200, 195)).toBe(100);
      expect(computeLandingEfficiencyPercent(200, 250)).toBe(80);
      expect(computeLandingEfficiencyPercent(180, 211)).toBe(85.31);
      expect(computeLandingEfficiencyPercent(0, 0)).toBe(100);
      expect(computeLandingEfficiencyPercent(0, 50)).toBe(0);
    });
  });

  describe('evaluateTestSeries & compareLeagueRecords', () => {
    function makeConstantMassOptimalProgram(burnLeadFactor = 0.96): AutopilotProgram {
      return {
        version: 1,
        statements: [
          {
            kind: 'set_local',
            name: 'a_brake',
            value: { kind: 'formula', expression: 'F_max / m_0 - g' },
          },
          {
            kind: 'set_local',
            name: 'h_stop',
            value: { kind: 'formula', expression: 'v^2 / (2 * a_brake)' },
          },
          {
            kind: 'if',
            branches: [
              {
                condition: {
                  kind: 'logical',
                  op: 'and',
                  left: {
                    kind: 'compare',
                    op: 'lt',
                    left: { kind: 'sensor', sensor: 'altitude' },
                    right: { kind: 'number', value: 15 },
                  },
                  right: {
                    kind: 'compare',
                    op: 'gt',
                    left: { kind: 'sensor', sensor: 'descent_speed' },
                    right: { kind: 'number', value: 0.8 },
                  },
                },
                body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
              },
              {
                condition: {
                  kind: 'logical',
                  op: 'and',
                  left: {
                    kind: 'compare',
                    op: 'gt',
                    left: { kind: 'sensor', sensor: 'descent_speed' },
                    right: { kind: 'number', value: 1 },
                  },
                  right: {
                    kind: 'compare',
                    op: 'gte',
                    left: { kind: 'local_var', name: 'h_stop' },
                    right: { kind: 'formula', expression: `h * ${burnLeadFactor}` },
                  },
                },
                body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
              },
            ],
            elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
          },
        ],
      };
    }

    function makeTestersClosedLoopProgram(): AutopilotProgram {
      return {
        version: 1,
        statements: [
          {
            kind: 'set_local',
            name: 'a_ref',
            value: { kind: 'formula', expression: '0.85 * (F_max / m_0 - g)' },
          },
          {
            kind: 'set_local',
            name: 't_ramp',
            value: { kind: 'formula', expression: '(F_max - F) / max(dF_dt, 1)' },
          },
          {
            kind: 'set_local',
            name: 'dv_spool',
            value: { kind: 'formula', expression: '(0.5 * (F_max - F) * t_ramp) / m' },
          },
          {
            kind: 'set_local',
            name: 'v_eff',
            value: { kind: 'formula', expression: 'max(0, v + dv_spool)' },
          },
          {
            kind: 'set_local',
            name: 'h_burn',
            value: { kind: 'formula', expression: '(v_eff^2 - 0.25) / (2 * a_ref)' },
          },
          {
            kind: 'if',
            branches: [
              {
                condition: {
                  kind: 'compare',
                  op: 'lte',
                  left: { kind: 'sensor', sensor: 'altitude' },
                  right: { kind: 'formula', expression: 'h_burn + v * 0.1' },
                },
                body: [{ kind: 'set_memory', slot: 'mem1', value: { kind: 'number', value: 1 } }],
              },
            ],
          },
          {
            kind: 'if',
            branches: [
              {
                condition: {
                  kind: 'compare',
                  op: 'eq',
                  left: { kind: 'memory_get', slot: 'mem1' },
                  right: { kind: 'number', value: 1 },
                },
                body: [
                  {
                    kind: 'set_local',
                    name: 'v_target',
                    value: { kind: 'formula', expression: 'sqrt(0.45^2 + 2 * a_ref * max(0, h))' },
                  },
                  {
                    kind: 'set_local',
                    name: 'u_cmd',
                    value: {
                      kind: 'formula',
                      expression: '(m * (g + a_ref + (v - v_target) * 2.5) / F_max) * 100',
                    },
                  },
                  {
                    kind: 'if',
                    branches: [
                      {
                        condition: {
                          kind: 'compare',
                          op: 'lt',
                          left: { kind: 'local_var', name: 'u_cmd' },
                          right: { kind: 'formula', expression: 'u_min * 0.5' },
                        },
                        body: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
                      },
                    ],
                    elseBody: [{ kind: 'set_throttle', value: { kind: 'local_var', name: 'u_cmd' } }],
                  },
                ],
              },
            ],
            elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
          },
        ],
      };
    }

    it('stops at the first failing scenario and returns only its telemetry', () => {
      const craft = generateCraftConfig('fail-seed', 'cadets');
      const scenarios = [
        { altitudeM: 460, descentSpeedMs: 10 },
        { altitudeM: 600, descentSpeedMs: 12 },
        { altitudeM: 650, descentSpeedMs: 15 },
        { altitudeM: 500, descentSpeedMs: 6 },
        { altitudeM: 550, descentSpeedMs: 9 },
      ];

      // Program lands safely on scenario #1 (h=460, v=10) with h < 255, but crashes on scenario #2 (h=600, v=12)
      const partialProgram: AutopilotProgram = {
        version: 1,
        statements: [
          {
            kind: 'if',
            branches: [
              {
                condition: {
                  kind: 'logical',
                  op: 'and',
                  left: {
                    kind: 'compare',
                    op: 'lt',
                    left: { kind: 'sensor', sensor: 'altitude' },
                    right: { kind: 'number', value: 255 },
                  },
                  right: {
                    kind: 'compare',
                    op: 'gt',
                    left: { kind: 'sensor', sensor: 'descent_speed' },
                    right: { kind: 'number', value: 3 },
                  },
                },
                body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
              },
            ],
            elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
          },
        ],
      };

      const result = evaluateTestSeries(partialProgram, craft, scenarios);
      expect(result.passed).toBe(false);
      if (!result.passed) {
        expect(result.passedScenarioCount).toBe(1);
        expect(result.failedScenario.scenarioNumber).toBe(2);
        expect(result.failedScenario.initialConditions).toEqual(scenarios[1]);
        expect(result.failedScenario.finalState.outcome.kind).toBe('hard_crash');
        expect(result.failedScenario.samples.length).toBeGreaterThan(5);
      }
    });

    it('assigns one_way when all 5 land softly but at least one falls below Return Reserve', () => {
      const craft = generateCraftConfig('one-way-seed', 'engineers');
      const scenarios = generateTestSeries('one-way-seed', 'engineers');

      // Prematurely gentle braking (keeps v <= 12 m/s below 320 m, then <= 1.2 m/s below 45 m) soft-lands all 5 in time,
      // but wastes enough fuel to dip below Return Reserve
      const wastefulProgram: AutopilotProgram = {
        version: 1,
        statements: [
          {
            kind: 'if',
            branches: [
              {
                condition: {
                  kind: 'logical',
                  op: 'and',
                  left: {
                    kind: 'compare',
                    op: 'lt',
                    left: { kind: 'sensor', sensor: 'altitude' },
                    right: { kind: 'number', value: 45 },
                  },
                  right: {
                    kind: 'compare',
                    op: 'gt',
                    left: { kind: 'sensor', sensor: 'descent_speed' },
                    right: { kind: 'number', value: 1.2 },
                  },
                },
                body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
              },
              {
                condition: {
                  kind: 'logical',
                  op: 'and',
                  left: {
                    kind: 'compare',
                    op: 'lt',
                    left: { kind: 'sensor', sensor: 'altitude' },
                    right: { kind: 'number', value: 320 },
                  },
                  right: {
                    kind: 'compare',
                    op: 'gt',
                    left: { kind: 'sensor', sensor: 'descent_speed' },
                    right: { kind: 'number', value: 12 },
                  },
                },
                body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
              },
            ],
            elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
          },
        ],
      };

      const result = evaluateTestSeries(wastefulProgram, craft, scenarios);
      expect(result.passed).toBe(true);
      if (result.passed) {
        expect(result.victoryRank).toBe('one_way');
        expect(VICTORY_RANK_LABELS[result.victoryRank]).toBe('Посадка в один конец');
        expect(result.maxReturnReserveDeficitKg).toBeGreaterThan(0);
        expect(result.minRemainingFuelKg).toBeLessThan(craft.returnReserveFuelKg);
        expect(result.efficiencyPercent).toBeGreaterThan(0);
        expect(result.efficiencyPercent).toBeLessThan(90);
      }
    });

    it('assigns return_to_earth across all three leagues when all 5 soft-land with Return Reserve met', () => {
      for (const league of LEAGUES) {
        const seed = 'return-victory-seed';
        const craft = generateCraftConfig(seed, league);
        const scenarios = generateTestSeries(seed, league);
        const program =
          league === 'testers'
            ? makeTestersClosedLoopProgram()
            : makeConstantMassOptimalProgram(0.96);

        const result = evaluateTestSeries(program, craft, scenarios);
        expect(result.passed).toBe(true);
        if (result.passed) {
          expect(result.victoryRank).toBe('return_to_earth');
          expect(VICTORY_RANK_LABELS[result.victoryRank]).toBe('Посадка с возвратом');
          expect(result.maxReturnReserveDeficitKg).toBe(0);
          expect(result.minRemainingFuelKg).toBeGreaterThanOrEqual(craft.returnReserveFuelKg);
          expect(result.scenarios).toHaveLength(5);
          expect(result.efficiencyPercent).toBeGreaterThan(80);
          expect(result.efficiencyPercent).toBeLessThanOrEqual(100);
        }
      }
    });

    it.each([
      ['cadets', 'flight-balance-483'],
      ['engineers', 'flight-balance-483'],
      ['testers', 'flight-balance-314'],
    ] as const)('preserves the return reserve in all five high-energy scenarios for %s', (league, seed) => {
      // These configurations had the smallest reserve margins in the boundary flights.
      const craft = generateCraftConfig(seed, league);
      const program = league === 'testers'
        ? makeTestersClosedLoopProgram()
        : makeConstantMassOptimalProgram();
      const scenarios = [
        { altitudeM: 485, descentSpeedMs: 5 },
        { altitudeM: 530, descentSpeedMs: 11 },
        { altitudeM: 575, descentSpeedMs: 17 },
        { altitudeM: 625, descentSpeedMs: 14 },
        { altitudeM: 675, descentSpeedMs: 8 },
      ];

      const result = evaluateTestSeries(program, craft, scenarios);

      assert(result.passed);
      expect(result.victoryRank).toBe('return_to_earth');
      expect(result.scenarios).toHaveLength(5);
      expect(result.minRemainingFuelKg).toBeGreaterThan(craft.returnReserveFuelKg);
    });

    it('awards higher efficiency for lower fuel use when both programs earn the same victory rank', () => {
      const seed = 'audit-2026';
      const craft = generateCraftConfig(seed, 'cadets');
      const scenarios = generateTestSeries(seed, 'cadets');
      const earlierBraking = evaluateTestSeries(makeConstantMassOptimalProgram(0.958), craft, scenarios);
      const laterBraking = evaluateTestSeries(makeConstantMassOptimalProgram(0.999), craft, scenarios);

      assert(earlierBraking.passed && laterBraking.passed);
      expect(earlierBraking.victoryRank).toBe('return_to_earth');
      expect(laterBraking.victoryRank).toBe(earlierBraking.victoryRank);
      expect(laterBraking.totalFuelBurnedKg).toBeLessThan(earlierBraking.totalFuelBurnedKg);
      expect(laterBraking.efficiencyPercent).toBeGreaterThan(earlierBraking.efficiencyPercent);
      expect(laterBraking.efficiencyPercent).toBeLessThan(100);
    });

    it('orders league records by Victory Rank, then Efficiency, then elapsed time', () => {
      const returnHigh = { victoryRank: 'return_to_earth' as const, efficiencyPercent: 88.5, elapsedTimeS: 500 };
      const returnLowEff = { victoryRank: 'return_to_earth' as const, efficiencyPercent: 85.0, elapsedTimeS: 100 };
      const returnTieSlow = { victoryRank: 'return_to_earth' as const, efficiencyPercent: 88.5, elapsedTimeS: 720 };
      const oneWayHighEff = { victoryRank: 'one_way' as const, efficiencyPercent: 99.9, elapsedTimeS: 50 };

      expect(compareLeagueRecords(returnLowEff, oneWayHighEff)).toBeLessThan(0);
      expect(compareLeagueRecords(returnHigh, returnLowEff)).toBeLessThan(0);
      expect(compareLeagueRecords(returnHigh, returnTieSlow)).toBeLessThan(0);
      expect(compareLeagueRecords(returnHigh, returnHigh)).toBe(0);
    });
  });
});
