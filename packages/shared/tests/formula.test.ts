import { describe, expect, it } from 'vitest';
import {
  FORMULA_MAX_LENGTH,
  evaluateFormula,
  validateFormula,
  validateLocalVariableName,
} from '../src/index.js';

describe('Seam 1: Formula Block parser, validator, and evaluator', () => {
  it('evaluates operator precedence, right-associative power, unary minus, parentheses, and built-in functions', () => {
    // 2 + 3 * 4 = 14
    expect(evaluateFormula('2 + 3 * 4', {}).value).toBe(14);
    // (2 + 3) * 4 = 20
    expect(evaluateFormula('(2 + 3) * 4', {}).value).toBe(20);
    // Left-associative subtraction & division: 10 - 3 - 2 = 5, 24 / 6 / 2 = 2
    expect(evaluateFormula('10 - 3 - 2', {}).value).toBe(5);
    expect(evaluateFormula('24 / 6 / 2', {}).value).toBe(2);
    // Right-associative power: 2^3^2 = 2^9 = 512, (2^3)^2 = 64
    expect(evaluateFormula('2^3^2', {}).value).toBe(512);
    expect(evaluateFormula('(2^3)^2', {}).value).toBe(64);
    // Unary minus precedence with power (matches math and Python **): -2^2 = -4, (-2)^2 = 4, 2^-3 = 0.125
    expect(evaluateFormula('-2^2', {}).value).toBe(-4);
    expect(evaluateFormula('(-2)^2', {}).value).toBe(4);
    expect(evaluateFormula('2^-3', {}).value).toBeCloseTo(0.125, 12);
    expect(evaluateFormula('--5 + +3', {}).value).toBe(8);

    // Built-in functions with independent known-good literals
    expect(evaluateFormula('sqrt(81)', {}).value).toBe(9);
    expect(evaluateFormula('ln(1)', {}).value).toBe(0);
    expect(evaluateFormula('ln(exp(2.5))', {}).value).toBeCloseTo(2.5, 12);
    expect(evaluateFormula('exp(0)', {}).value).toBe(1);
    expect(evaluateFormula('abs(-17.5)', {}).value).toBe(17.5);
    expect(evaluateFormula('min(100, max(0, -15))', {}).value).toBe(0);
    expect(evaluateFormula('min(100, max(0, 145))', {}).value).toBe(100);
    expect(evaluateFormula('max(3, 9, 4)', {}).value).toBe(9);

    // Physics stopping-distance worked example: v^2 / (2 * (F_max / m - g))
    // v = 20 -> v^2 = 400; F_max = 6400, m = 1600 -> F_max / m = 4; 4 - 1.6 = 2.4; 2 * 2.4 = 4.8; 400 / 4.8 = 83.333333...
    const physicsCheck = validateFormula('v^2 / (2 * (F_max / m - g))');
    expect(physicsCheck.valid).toBe(true);
    const physicsResult = evaluateFormula('v^2 / (2 * (F_max / m - g))', {
      v: 20,
      F_max: 6400,
      m: 1600,
      g: 1.6,
    });
    expect(physicsResult.value).toBeCloseTo(400 / 4.8, 10);
    expect(physicsResult.warnings).toEqual([]);
  });

  it('reports clear Russian syntax, parenthesis, function, and identifier diagnostics before flight', () => {
    const empty = validateFormula('   ');
    expect(empty.valid).toBe(false);
    if (!empty.valid) {
      expect(empty.error.code).toBe('empty_formula');
      expect(empty.error.message).toMatch(/[А-Яа-яЁё]/);
    }

    const unclosed = validateFormula('sqrt(v^2 + (2 * g * h)');
    expect(unclosed.valid).toBe(false);
    if (!unclosed.valid) {
      expect(unclosed.error.code).toBe('unmatched_paren');
      expect(unclosed.error.message).toContain('скобк');
    }

    const extraClose = validateFormula('(v + 1))');
    expect(extraClose.valid).toBe(false);
    if (!extraClose.valid) {
      expect(extraClose.error.code).toBe('unmatched_paren');
    }

    const emptyParens = validateFormula('()');
    expect(emptyParens.valid).toBe(false);
    if (!emptyParens.valid) {
      expect(emptyParens.error.code).toBe('expected_operand');
    }

    const missingOpInParens = validateFormula('(h v)');
    expect(missingOpInParens.valid).toBe(false);
    if (!missingOpInParens.valid) {
      expect(missingOpInParens.error.code).toBe('unexpected_token');
    }

    const missingCommaInCall = validateFormula('min(h v)');
    expect(missingCommaInCall.valid).toBe(false);
    if (!missingCommaInCall.valid) {
      expect(missingCommaInCall.error.code).toBe('unexpected_token');
    }

    const unknownIdent = validateFormula('v + wind_speed');
    expect(unknownIdent.valid).toBe(false);
    if (!unknownIdent.valid) {
      expect(unknownIdent.error.code).toBe('unknown_identifier');
      expect(unknownIdent.error.message).toContain('wind_speed');
    }

    const localAllowed = validateFormula('v + a_brake * mem1', {
      allowedLocals: ['a_brake'],
    });
    expect(localAllowed.valid).toBe(true);

    const unknownFn = validateFormula('sin(h)');
    expect(unknownFn.valid).toBe(false);
    if (!unknownFn.valid) {
      expect(unknownFn.error.code).toBe('unknown_function');
      expect(unknownFn.error.message).toContain('sin');
    }

    const badAritySqrt = validateFormula('sqrt(h, v)');
    expect(badAritySqrt.valid).toBe(false);
    if (!badAritySqrt.valid) {
      expect(badAritySqrt.error.code).toBe('invalid_arity');
    }

    const badArityMin = validateFormula('min(h)');
    expect(badArityMin.valid).toBe(false);
    if (!badArityMin.valid) {
      expect(badArityMin.error.code).toBe('invalid_arity');
    }

    const fnWithoutParens = validateFormula('sqrt + 1');
    expect(fnWithoutParens.valid).toBe(false);
    if (!fnWithoutParens.valid) {
      expect(fnWithoutParens.error.code).toBe('unexpected_token');
    }

    const decimalComma = validateFormula('1,5 * v');
    expect(decimalComma.valid).toBe(false);
    if (!decimalComma.valid) {
      expect(decimalComma.error.message).toContain('точку');
    }

    const cyrillic = validateFormula('высота / 2');
    expect(cyrillic.valid).toBe(false);
    if (!cyrillic.valid) {
      expect(cyrillic.error.code).toBe('invalid_character');
      expect(cyrillic.error.message).toContain('латинские');
    }

    const tooLong = validateFormula('1+'.repeat(FORMULA_MAX_LENGTH));
    expect(tooLong.valid).toBe(false);
    if (!tooLong.valid) {
      expect(tooLong.error.code).toBe('formula_too_long');
    }

    // Local variable name validation rejects reserved sensors/constants/memory/functions/keywords
    expect(validateLocalVariableName('a_brake').valid).toBe(true);
    expect(validateLocalVariableName('h').valid).toBe(false);
    expect(validateLocalVariableName('F_max').valid).toBe(false);
    expect(validateLocalVariableName('mem1').valid).toBe(false);
    expect(validateLocalVariableName('sqrt').valid).toBe(false);
    expect(validateLocalVariableName('if').valid).toBe(false);
    expect(validateLocalVariableName('1bad').valid).toBe(false);
    expect(validateLocalVariableName('__proto__').valid).toBe(false);
    expect(validateLocalVariableName('constructor').valid).toBe(false);
  });

  it('handles division by zero, negative sqrt/ln, fractional negative power, and overflow safely without crashing', () => {
    const divZero = evaluateFormula('10 / (v - 5)', { v: 5 });
    expect(divZero.value).toBe(0);
    expect(divZero.warnings).toHaveLength(1);
    expect(divZero.warnings[0]?.code).toBe('division_by_zero');

    const zeroNegPow = evaluateFormula('0 ^ -2', {});
    expect(zeroNegPow.value).toBe(0);
    expect(zeroNegPow.warnings[0]?.code).toBe('division_by_zero');

    const negSqrt = evaluateFormula('sqrt(-9)', {});
    expect(negSqrt.value).toBe(0);
    expect(negSqrt.warnings).toHaveLength(1);
    expect(negSqrt.warnings[0]?.code).toBe('domain_error');

    const zeroLn = evaluateFormula('ln(0)', {});
    expect(zeroLn.value).toBe(0);
    expect(zeroLn.warnings[0]?.code).toBe('domain_error');

    const negLn = evaluateFormula('ln(-5)', {});
    expect(negLn.value).toBe(0);
    expect(negLn.warnings[0]?.code).toBe('domain_error');

    const negFracPow = evaluateFormula('(-4) ^ 0.5', {});
    expect(negFracPow.value).toBe(0);
    expect(negFracPow.warnings[0]?.code).toBe('domain_error');

    const expOverflow = evaluateFormula('exp(1000)', {});
    expect(expOverflow.value).toBe(0);
    expect(expOverflow.warnings[0]?.code).toBe('non_finite_result');

    const powOverflow = evaluateFormula('10 ^ 400', {});
    expect(powOverflow.value).toBe(0);
    expect(powOverflow.warnings[0]?.code).toBe('non_finite_result');
  });
});
