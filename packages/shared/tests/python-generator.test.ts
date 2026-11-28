import { describe, expect, it } from 'vitest';
import { generatePythonPreview, type AutopilotProgram } from '../src/index.js';

describe('Seam 1: Read-only Python code preview generator', () => {
  it('generates a minimal Python function for an empty program without unused imports or variables', () => {
    const empty: AutopilotProgram = {
      version: 1,
      statements: [],
    };

    const code = generatePythonPreview(empty);
    expect(code).toBe(
      [
        'def autopilot_step(state, craft, mem):',
        '    throttle = 0.0',
        '    return max(0.0, min(100.0, throttle))',
      ].join('\n'),
    );
  });

  it('generates formatted if / elif / else, comparisons, boolean logic, and empty branch pass statements', () => {
    const program: AutopilotProgram = {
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
                  op: 'lte',
                  left: { kind: 'sensor', sensor: 'altitude' },
                  right: { kind: 'number', value: 50 },
                },
                right: {
                  kind: 'not',
                  operand: {
                    kind: 'compare',
                    op: 'eq',
                    left: { kind: 'sensor', sensor: 'fuel' },
                    right: { kind: 'number', value: 0 },
                  },
                },
              },
              body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
            },
            {
              condition: {
                kind: 'compare',
                op: 'gt',
                left: { kind: 'sensor', sensor: 'descent_speed' },
                right: { kind: 'constant', constant: 'soft_landing_max_speed' },
              },
              body: [],
            },
          ],
          elseBody: [
            {
              kind: 'set_throttle',
              value: {
                kind: 'binary_arith',
                op: 'mul',
                left: {
                  kind: 'binary_arith',
                  op: 'add',
                  left: { kind: 'sensor', sensor: 'descent_speed' },
                  right: { kind: 'number', value: 2 },
                },
                right: { kind: 'number', value: 10 },
              },
            },
          ],
        },
      ],
    };

    const code = generatePythonPreview(program);
    expect(code).toBe(
      [
        'def autopilot_step(state, craft, mem):',
        '    h = state["altitude"]',
        '    v = state["descent_speed"]',
        '    m_fuel = state["fuel"]',
        '    v_max = craft["soft_landing_max_speed"]',
        '',
        '    throttle = 0.0',
        '    if h <= 50 and not (m_fuel == 0):',
        '        throttle = 100',
        '    elif v > v_max:',
        '        pass',
        '    else:',
        '        throttle = (v + 2) * 10',
        '    return max(0.0, min(100.0, throttle))',
      ].join('\n'),
    );
  });

  it('translates Formula Blocks (math functions, power precedence), local variables, and 4 memory registers accurately', () => {
    const program: AutopilotProgram = {
      version: 1,
      statements: [
        {
          kind: 'set_local',
          name: 'a_brake',
          value: { kind: 'formula', expression: 'F_max / m - g' },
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
                right: { kind: 'sensor', sensor: 'altitude' },
              },
              body: [
                {
                  kind: 'set_local',
                  name: 'boost',
                  value: { kind: 'formula', expression: 'sqrt(abs(v)) + ln(m / m_dry) + exp(-0.1 * mem1)' },
                },
                {
                  kind: 'set_memory',
                  slot: 'mem1',
                  value: { kind: 'formula', expression: 'mem1 + 1' },
                },
              ],
            },
          ],
        },
        {
          kind: 'set_throttle',
          value: {
            kind: 'formula',
            expression: 'min(100, max(0, boost * 20 + (-2)^2 - 2^3^2 + (2^3)^2))',
          },
        },
      ],
    };

    const code = generatePythonPreview(program);
    expect(code).toBe(
      [
        'import math',
        '',
        'def autopilot_step(state, craft, mem):',
        '    h = state["altitude"]',
        '    v = state["descent_speed"]',
        '    m = state["current_mass"]',
        '    m_dry = craft["dry_mass"]',
        '    F_max = craft["max_thrust"]',
        '    g = craft["gravity"]',
        '',
        '    throttle = 0.0',
        '    boost = 0.0',
        '    a_brake = F_max / m - g',
        '    h_stop = v ** 2 / (2 * a_brake)',
        '    if h_stop >= h:',
        '        boost = math.sqrt(abs(v)) + math.log(m / m_dry) + math.exp(-0.1 * mem["mem1"])',
        '        mem["mem1"] = mem["mem1"] + 1',
        '    throttle = min(100, max(0, boost * 20 + (-2) ** 2 - 2 ** 3 ** 2 + (2 ** 3) ** 2))',
        '    return max(0.0, min(100.0, throttle))',
      ].join('\n'),
    );
  });

  it('degrades gracefully without throwing when a Formula Block or local name is invalid while typing', () => {
    const broken: AutopilotProgram = {
      version: 1,
      statements: [
        {
          kind: 'set_local',
          name: '1bad',
          value: { kind: 'number', value: 5 },
        },
        {
          kind: 'set_throttle',
          value: { kind: 'formula', expression: 'sqrt(' },
        },
      ],
    };

    const code = generatePythonPreview(broken);
    expect(code).toContain('def autopilot_step(state, craft, mem):');
    expect(code).toContain('_ = 5  # Ошибка имени переменной:');
    expect(code).toContain('# Ошибка в формуле');
    expect(code).not.toContain('1bad =');
  });
});
