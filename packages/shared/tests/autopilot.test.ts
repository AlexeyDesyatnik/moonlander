import { describe, expect, it } from 'vitest';
import {
  AUTOPILOT_MAX_DEPTH,
  AUTOPILOT_MAX_NODES,
  AutopilotProgramError,
  DEFAULT_FREE_FLIGHT_CADET_CRAFT,
  DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
  createInitialFlightState,
  evaluateAutopilotStep,
  validateAutopilotProgram,
  type AutopilotConstantId,
  type AutopilotProgram,
  type AutopilotSensorId,
  type AutopilotStatement,
  type CraftConfig,
  type FlightState,
} from '../src/index.js';

describe('Seam 1: Autopilot tree evaluator and validator', () => {
  it('defaults to 0% throttle when no branch assigns throttle and clamps set_throttle into 0-100%', () => {
    const state = createInitialFlightState(
      DEFAULT_FREE_FLIGHT_CADET_CRAFT,
      DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
    );

    const emptyProgram: AutopilotProgram = {
      version: 1,
      statements: [],
    };
    const emptyResult = evaluateAutopilotStep(
      emptyProgram,
      state,
      DEFAULT_FREE_FLIGHT_CADET_CRAFT,
    );
    expect(emptyResult.throttlePercent).toBe(0);
    expect(emptyResult.throttleAssigned).toBe(false);
    expect(emptyResult.warnings).toEqual([]);

    const overMaxProgram: AutopilotProgram = {
      version: 1,
      statements: [{ kind: 'set_throttle', value: { kind: 'number', value: 145 } }],
    };
    const overMaxResult = evaluateAutopilotStep(
      overMaxProgram,
      state,
      DEFAULT_FREE_FLIGHT_CADET_CRAFT,
    );
    expect(overMaxResult.throttlePercent).toBe(100);
    expect(overMaxResult.throttleAssigned).toBe(true);

    const negativeProgram: AutopilotProgram = {
      version: 1,
      statements: [{ kind: 'set_throttle', value: { kind: 'number', value: -30 } }],
    };
    const negativeResult = evaluateAutopilotStep(
      negativeProgram,
      state,
      DEFAULT_FREE_FLIGHT_CADET_CRAFT,
    );
    expect(negativeResult.throttlePercent).toBe(0);
    expect(negativeResult.throttleAssigned).toBe(true);
  });

  it('reads all flight sensors and CraftConfig passport constants accurately', () => {
    const testerCraft: CraftConfig = {
      league: 'testers',
      dryMassKg: 1100,
      initialFuelKg: 500,
      maxThrustN: 6200,
      specificFuelConsumptionKgPerNs: 0.0024,
      gravityMs2: 1.62,
      softLandingMaxSpeedMs: 1,
      returnReserveFuelKg: 140,
      minThrottlePercent: 20,
      maxThrustRateNPerS: 4000,
    };

    const flightState: FlightState = {
      timeS: 12.5,
      stepCount: 125,
      altitudeM: 245.5,
      descentSpeedMs: 18.2,
      fuelKg: 350,
      throttlePercent: 60,
      actualThrustN: 3720,
      initialAltitudeM: 600,
      outcome: { kind: 'in_flight' },
    };

    const expectedSensors: ReadonlyArray<readonly [AutopilotSensorId, number]> = [
      ['altitude', 245.5],
      ['descent_speed', 18.2],
      ['fuel', 350],
      ['current_mass', 1450], // 1100 + 350
      ['actual_thrust', 3720],
      ['actual_throttle', 60],
      ['time', 12.5],
    ];

    for (const [sensor, expectedValue] of expectedSensors) {
      const program: AutopilotProgram = {
        version: 1,
        statements: [{ kind: 'set_throttle', value: { kind: 'sensor', sensor } }],
      };
      const result = evaluateAutopilotStep(program, flightState, testerCraft);
      expect(result.rawThrottlePercent).toBeCloseTo(expectedValue, 9);
      expect(result.throttlePercent).toBeCloseTo(Math.max(0, Math.min(100, expectedValue)), 9);
    }

    const expectedConstants: ReadonlyArray<readonly [AutopilotConstantId, number]> = [
      ['dry_mass', 1100],
      ['initial_fuel', 500],
      ['start_mass', 1600], // 1100 + 500
      ['max_thrust', 6200],
      ['specific_fuel_consumption', 0.0024],
      ['gravity', 1.62],
      ['soft_landing_max_speed', 1],
      ['return_reserve_fuel', 140],
      ['min_throttle_percent', 20],
      ['max_thrust_rate', 4000],
    ];

    for (const [constant, expectedValue] of expectedConstants) {
      const program: AutopilotProgram = {
        version: 1,
        statements: [{ kind: 'set_throttle', value: { kind: 'constant', constant } }],
      };
      const result = evaluateAutopilotStep(program, flightState, testerCraft);
      expect(result.rawThrottlePercent).toBeCloseTo(expectedValue, 9);
    }

    // In Cadets/Engineers where maxThrustRateNPerS is null (instant), max_thrust_rate reports 0
    const cadetRateResult = evaluateAutopilotStep(
      {
        version: 1,
        statements: [{ kind: 'set_throttle', value: { kind: 'constant', constant: 'max_thrust_rate' } }],
      },
      flightState,
      DEFAULT_FREE_FLIGHT_CADET_CRAFT,
    );
    expect(cadetRateResult.rawThrottlePercent).toBe(0);
  });

  it('evaluates nested arithmetic (+, -, *, /) and handles division by zero deterministically', () => {
    const state = createInitialFlightState(DEFAULT_FREE_FLIGHT_CADET_CRAFT, {
      altitudeM: 600,
      descentSpeedMs: 10,
    });

    // Worked example: ((F_max / start_mass) - g) * (v + 15)
    // F_max = 6400, start_mass = 1600 -> 4.0
    // 4.0 - 1.62 = 2.38
    // 2.38 * (10 + 15) = 2.38 * 25 = 59.5
    const arithmeticProgram: AutopilotProgram = {
      version: 1,
      statements: [
        {
          kind: 'set_throttle',
          value: {
            kind: 'binary_arith',
            op: 'mul',
            left: {
              kind: 'binary_arith',
              op: 'sub',
              left: {
                kind: 'binary_arith',
                op: 'div',
                left: { kind: 'constant', constant: 'max_thrust' },
                right: { kind: 'constant', constant: 'start_mass' },
              },
              right: { kind: 'constant', constant: 'gravity' },
            },
            right: {
              kind: 'binary_arith',
              op: 'add',
              left: { kind: 'sensor', sensor: 'descent_speed' },
              right: { kind: 'number', value: 15 },
            },
          },
        },
      ],
    };

    const arithResult = evaluateAutopilotStep(
      arithmeticProgram,
      state,
      DEFAULT_FREE_FLIGHT_CADET_CRAFT,
    );
    expect(arithResult.rawThrottlePercent).toBeCloseTo(59.5, 9);
    expect(arithResult.throttlePercent).toBeCloseTo(59.5, 9);
    expect(arithResult.warnings).toEqual([]);

    // Division by zero: 100 / 0 -> 0 with warning
    const divZeroProgram: AutopilotProgram = {
      version: 1,
      statements: [
        {
          kind: 'set_throttle',
          value: {
            kind: 'binary_arith',
            op: 'div',
            left: { kind: 'number', value: 100 },
            right: { kind: 'number', value: 0 },
          },
        },
      ],
    };

    const divZeroResult = evaluateAutopilotStep(
      divZeroProgram,
      state,
      DEFAULT_FREE_FLIGHT_CADET_CRAFT,
    );
    expect(divZeroResult.throttlePercent).toBe(0);
    expect(divZeroResult.warnings).toHaveLength(1);
    expect(divZeroResult.warnings[0]?.code).toBe('division_by_zero');
  });

  it('executes cascading if / else-if / else branches with comparisons and boolean logic (AND, OR, NOT)', () => {
    const program: AutopilotProgram = {
      version: 1,
      statements: [
        {
          kind: 'if',
          branches: [
            {
              // (h <= 50 AND v > 3)
              condition: {
                kind: 'logical',
                op: 'and',
                left: {
                  kind: 'compare',
                  op: 'lte',
                  left: { kind: 'sensor', sensor: 'altitude' },
                  right: { kind: 'number', value: 50 },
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
              // (v >= 20 OR (NOT (fuel == 0) AND h < 120))
              condition: {
                kind: 'logical',
                op: 'or',
                left: {
                  kind: 'compare',
                  op: 'gte',
                  left: { kind: 'sensor', sensor: 'descent_speed' },
                  right: { kind: 'number', value: 20 },
                },
                right: {
                  kind: 'logical',
                  op: 'and',
                  left: {
                    kind: 'not',
                    operand: {
                      kind: 'compare',
                      op: 'eq',
                      left: { kind: 'sensor', sensor: 'fuel' },
                      right: { kind: 'number', value: 0 },
                    },
                  },
                  right: {
                    kind: 'compare',
                    op: 'lt',
                    left: { kind: 'sensor', sensor: 'altitude' },
                    right: { kind: 'number', value: 120 },
                  },
                },
              },
              body: [{ kind: 'set_throttle', value: { kind: 'number', value: 65 } }],
            },
          ],
          elseBody: [
            {
              kind: 'if',
              branches: [
                {
                  condition: {
                    kind: 'compare',
                    op: 'neq',
                    left: { kind: 'sensor', sensor: 'descent_speed' },
                    right: { kind: 'number', value: 0 },
                  },
                  body: [{ kind: 'set_throttle', value: { kind: 'number', value: 15 } }],
                },
              ],
            },
          ],
        },
      ],
    };

    const baseState = createInitialFlightState(DEFAULT_FREE_FLIGHT_CADET_CRAFT, {
      altitudeM: 50,
      descentSpeedMs: 5,
    });

    // Branch 1 matches (h=50 <= 50 AND v=5 > 3) -> 100%
    expect(evaluateAutopilotStep(program, baseState, DEFAULT_FREE_FLIGHT_CADET_CRAFT).throttlePercent).toBe(100);

    // Branch 2 matches via OR-left (v=20 >= 20) -> 65%
    const fastHighState: FlightState = { ...baseState, altitudeM: 300, descentSpeedMs: 20 };
    expect(evaluateAutopilotStep(program, fastHighState, DEFAULT_FREE_FLIGHT_CADET_CRAFT).throttlePercent).toBe(65);

    // Branch 2 matches via OR-right (fuel != 0 AND h=100 < 120) -> 65%
    const midLowState: FlightState = { ...baseState, altitudeM: 100, descentSpeedMs: 2 };
    expect(evaluateAutopilotStep(program, midLowState, DEFAULT_FREE_FLIGHT_CADET_CRAFT).throttlePercent).toBe(65);

    // Else nested if matches (v=1 != 0) -> 15%
    const gentleHighState: FlightState = { ...baseState, altitudeM: 400, descentSpeedMs: 1 };
    expect(evaluateAutopilotStep(program, gentleHighState, DEFAULT_FREE_FLIGHT_CADET_CRAFT).throttlePercent).toBe(15);

    // Else nested if does not match (v=0) -> defaults to 0% (unassigned)
    const stationaryHighState: FlightState = { ...baseState, altitudeM: 400, descentSpeedMs: 0 };
    const defaultRes = evaluateAutopilotStep(program, stationaryHighState, DEFAULT_FREE_FLIGHT_CADET_CRAFT);
    expect(defaultRes.throttlePercent).toBe(0);
    expect(defaultRes.throttleAssigned).toBe(false);
  });

  it('validates typed JSON tree structure, rejects loops and unknown nodes, and enforces depth and node limits', () => {
    const validProgram: AutopilotProgram = {
      version: 1,
      statements: [
        {
          kind: 'if',
          branches: [
            {
              condition: {
                kind: 'compare',
                op: 'gt',
                left: { kind: 'sensor', sensor: 'descent_speed' },
                right: { kind: 'number', value: 4 },
              },
              body: [{ kind: 'set_throttle', value: { kind: 'number', value: 80 } }],
            },
          ],
        },
      ],
    };

    const validResult = validateAutopilotProgram(validProgram);
    expect(validResult.valid).toBe(true);
    if (validResult.valid) {
      // Nodes: if (1) + compare (2) + sensor (3) + number (4) + set_throttle (5) + number (6) = 6
      // Depth: if (1) -> compare (2) -> sensor (3) = 3
      expect(validResult.stats.nodeCount).toBe(6);
      expect(validResult.stats.maxDepth).toBe(3);
    }

    // Reject loop node (forbidden inside a simulation step)
    const loopPayload = {
      version: 1,
      statements: [{ kind: 'while', condition: { kind: 'number', value: 1 }, body: [] }],
    };
    const loopResult = validateAutopilotProgram(loopPayload);
    expect(loopResult.valid).toBe(false);
    if (!loopResult.valid) {
      expect(loopResult.errors.some((e) => e.code === 'invalid_structure')).toBe(true);
    }

    // Reject unknown sensor & NaN literal
    const badNodesPayload = {
      version: 1,
      statements: [
        { kind: 'set_throttle', value: { kind: 'sensor', sensor: 'wind_speed' } },
        { kind: 'set_throttle', value: { kind: 'number', value: Number.NaN } },
      ],
    };
    const badNodesResult = validateAutopilotProgram(badNodesPayload);
    expect(badNodesResult.valid).toBe(false);
    if (!badNodesResult.valid) {
      expect(badNodesResult.errors.some((e) => e.code === 'unknown_sensor')).toBe(true);
      expect(badNodesResult.errors.some((e) => e.code === 'invalid_number')).toBe(true);
    }

    // Build nested if chain exceeding AUTOPILOT_MAX_DEPTH
    let deepStmt: AutopilotStatement = {
      kind: 'set_throttle',
      value: { kind: 'number', value: 50 },
    };
    for (let i = 0; i < AUTOPILOT_MAX_DEPTH; i++) {
      deepStmt = {
        kind: 'if',
        branches: [
          {
            condition: {
              kind: 'compare',
              op: 'gt',
              left: { kind: 'sensor', sensor: 'altitude' },
              right: { kind: 'number', value: 0 },
            },
            body: [deepStmt],
          },
        ],
      };
    }
    const tooDeepProgram: AutopilotProgram = { version: 1, statements: [deepStmt] };
    const deepResult = validateAutopilotProgram(tooDeepProgram);
    expect(deepResult.valid).toBe(false);
    if (!deepResult.valid) {
      expect(deepResult.errors.some((e) => e.code === 'max_depth_exceeded')).toBe(true);
    }

    // Build flat statement list exceeding AUTOPILOT_MAX_NODES
    const manyStatements: AutopilotStatement[] = [];
    for (let i = 0; i < Math.ceil(AUTOPILOT_MAX_NODES / 2) + 1; i++) {
      manyStatements.push({ kind: 'set_throttle', value: { kind: 'number', value: 10 } });
    }
    const tooManyNodesProgram: AutopilotProgram = { version: 1, statements: manyStatements };
    const nodesResult = validateAutopilotProgram(tooManyNodesProgram);
    expect(nodesResult.valid).toBe(false);
    if (!nodesResult.valid) {
      expect(nodesResult.errors.some((e) => e.code === 'max_nodes_exceeded')).toBe(true);
    }

    // evaluateAutopilotStep refuses over-limit trees deterministically
    const state = createInitialFlightState(
      DEFAULT_FREE_FLIGHT_CADET_CRAFT,
      DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
    );
    expect(() =>
      evaluateAutopilotStep(tooDeepProgram, state, DEFAULT_FREE_FLIGHT_CADET_CRAFT),
    ).toThrow(AutopilotProgramError);
  });
});
