import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FREE_FLIGHT_CADET_CRAFT,
  DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
  generateCraftConfig,
  generateProvingGroundInitialConditions,
  runProvingGroundFlight,
  type AutopilotProgram,
} from '../src/index.js';

describe('Seam 1: Proving Ground autopilot flight runner', () => {
  it('achieves soft landing in Cadets with a closed-loop cascading threshold rule', () => {
    const cadetRule: AutopilotProgram = {
      version: 1,
      statements: [
        {
          kind: 'if',
          branches: [
            {
              // Low altitude: keep descent speed below 3 m/s
              condition: {
                kind: 'logical',
                op: 'and',
                left: {
                  kind: 'compare',
                  op: 'lt',
                  left: { kind: 'sensor', sensor: 'altitude' },
                  right: { kind: 'number', value: 80 },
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
            {
              // Mid altitude: keep descent speed below 15 m/s (at h=300 m, v ~= 32.7 m/s -> brakes to 15 m/s in ~178 m)
              condition: {
                kind: 'logical',
                op: 'and',
                left: {
                  kind: 'compare',
                  op: 'lt',
                  left: { kind: 'sensor', sensor: 'altitude' },
                  right: { kind: 'number', value: 300 },
                },
                right: {
                  kind: 'compare',
                  op: 'gt',
                  left: { kind: 'sensor', sensor: 'descent_speed' },
                  right: { kind: 'number', value: 15 },
                },
              },
              body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
            },
          ],
          elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
        },
      ],
    };

    const result = runProvingGroundFlight(
      cadetRule,
      DEFAULT_FREE_FLIGHT_CADET_CRAFT,
      DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
    );

    expect(result.finalState.outcome.kind).toBe('soft_landing');
    if (result.finalState.outcome.kind === 'soft_landing') {
      expect(result.finalState.outcome.touchdownSpeedMs).toBeLessThanOrEqual(
        DEFAULT_FREE_FLIGHT_CADET_CRAFT.softLandingMaxSpeedMs,
      );
      expect(result.finalState.outcome.remainingFuelKg).toBeGreaterThan(0);
    }
    expect(result.samples.length).toBeGreaterThan(10);
    expect(result.samples[0]?.altitudeM).toBe(DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS.altitudeM);
    expect(result.samples[result.samples.length - 1]?.altitudeM).toBe(0);
    expect(result.warnings).toEqual([]);
  });

  it('achieves soft landing with return reserve in Engineers using physics stopping-distance arithmetic and random proving-ground scenarios', () => {
    const engineerCraft = generateCraftConfig('proving-ground-eng-seed', 'engineers');

    // Universal kinematic braking rule using only CraftConfig constants & basic arithmetic:
    // If h < 12 and v > 0.8 -> 100%
    // Else if (v * v) / (2 * ((F_max / m_0) - g)) >= h * 0.96 and v > 1.0 -> 100%
    // Else -> 0%
    const stoppingDistanceExpr = {
      kind: 'binary_arith' as const,
      op: 'div' as const,
      left: {
        kind: 'binary_arith' as const,
        op: 'mul' as const,
        left: { kind: 'sensor' as const, sensor: 'descent_speed' as const },
        right: { kind: 'sensor' as const, sensor: 'descent_speed' as const },
      },
      right: {
        kind: 'binary_arith' as const,
        op: 'mul' as const,
        left: { kind: 'number' as const, value: 2 },
        right: {
          kind: 'binary_arith' as const,
          op: 'sub' as const,
          left: {
            kind: 'binary_arith' as const,
            op: 'div' as const,
            left: { kind: 'constant' as const, constant: 'max_thrust' as const },
            right: { kind: 'constant' as const, constant: 'start_mass' as const },
          },
          right: { kind: 'constant' as const, constant: 'gravity' as const },
        },
      },
    };

    const kinematicRule: AutopilotProgram = {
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
                  right: { kind: 'number', value: 12 },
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
                  left: stoppingDistanceExpr,
                  right: {
                    kind: 'binary_arith',
                    op: 'mul',
                    left: { kind: 'sensor', sensor: 'altitude' },
                    right: { kind: 'number', value: 0.96 },
                  },
                },
              },
              body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
            },
          ],
          elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
        },
      ],
    };

    const nominalConditions = generateProvingGroundInitialConditions('engineers', 'nominal');
    expect(nominalConditions).toEqual(DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS);

    const nominalResult = runProvingGroundFlight(kinematicRule, engineerCraft, nominalConditions);
    expect(nominalResult.finalState.outcome.kind).toBe('soft_landing');
    if (nominalResult.finalState.outcome.kind === 'soft_landing') {
      expect(nominalResult.finalState.outcome.touchdownSpeedMs).toBeLessThanOrEqual(2);
      expect(nominalResult.finalState.outcome.returnReserveMet).toBe(true);
    }

    // Random proving-ground scenario is deterministic for a given seed and stays within safe bounds
    const randomA = generateProvingGroundInitialConditions('engineers', 'random', 'roll-42');
    const randomB = generateProvingGroundInitialConditions('engineers', 'random', 'roll-42');
    const randomC = generateProvingGroundInitialConditions('engineers', 'random', 'roll-99');

    expect(randomA).toEqual(randomB);
    expect(randomA).not.toEqual(randomC);
    expect(randomA.altitudeM).toBeGreaterThanOrEqual(450);
    expect(randomA.altitudeM).toBeLessThanOrEqual(720);
    expect(randomA.descentSpeedMs).toBeGreaterThanOrEqual(5);
    expect(randomA.descentSpeedMs).toBeLessThanOrEqual(16);

    const randomResult = runProvingGroundFlight(kinematicRule, engineerCraft, randomA);
    expect(randomResult.finalState.outcome.kind).toBe('soft_landing');
  });

  it('threads inter-step memory across flight ticks, resets memory per descent, and lands using Formula Blocks', () => {
    const engineerCraft = generateCraftConfig('proving-ground-formula-seed', 'engineers');

    // Formula-driven braking controller with local variables + inter-step memory (step counter mem1, phase latch mem2)
    const formulaAutopilot: AutopilotProgram = {
      version: 1,
      statements: [
        {
          kind: 'set_memory',
          slot: 'mem1',
          value: { kind: 'formula', expression: 'mem1 + 1' },
        },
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
                kind: 'compare',
                op: 'gte',
                left: { kind: 'local_var', name: 'h_stop' },
                right: { kind: 'formula', expression: 'h * 0.96' },
              },
              body: [
                {
                  kind: 'set_memory',
                  slot: 'mem2',
                  value: { kind: 'number', value: 1 },
                },
              ],
            },
          ],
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
                  right: { kind: 'number', value: 12 },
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
                  right: { kind: 'formula', expression: 'h * 0.96' },
                },
              },
              body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
            },
          ],
          elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
        },
      ],
    };

    const run1 = runProvingGroundFlight(
      formulaAutopilot,
      engineerCraft,
      DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
    );
    expect(run1.finalState.outcome.kind).toBe('soft_landing');
    if (run1.finalState.outcome.kind === 'soft_landing') {
      expect(run1.finalState.outcome.returnReserveMet).toBe(true);
    }
    // mem1 counted every simulation step cleanly; mem2 latched to 1 during braking
    expect(run1.finalMemory.mem1).toBe(run1.samples.length - 1);
    expect(run1.finalMemory.mem2).toBe(1);
    expect(run1.finalMemory.mem3).toBe(0);
    expect(run1.finalMemory.mem4).toBe(0);
    expect(run1.warnings).toEqual([]);

    // Second descent initializes memory cleanly to 0 again and reproduces the exact result
    const run2 = runProvingGroundFlight(
      formulaAutopilot,
      engineerCraft,
      DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
    );
    expect(run2.finalMemory).toEqual(run1.finalMemory);
    expect(run2.finalState).toEqual(run1.finalState);

    // Runtime domain warning in formula does not crash Proving Ground flight
    const warningProgram: AutopilotProgram = {
      version: 1,
      statements: [
        {
          kind: 'set_throttle',
          value: { kind: 'formula', expression: 'sqrt(h - 1000)' },
        },
      ],
    };
    const warnRun = runProvingGroundFlight(
      warningProgram,
      DEFAULT_FREE_FLIGHT_CADET_CRAFT,
      DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
    );
    expect(warnRun.finalState.outcome.kind).toBe('hard_crash');
    expect(warnRun.warnings.length).toBeGreaterThan(0);
    expect(warnRun.warnings[0]?.warning.code).toBe('domain_error');
  });
});
