import type { CraftConfig, FlightState } from './types.js';

export const AUTOPILOT_PROGRAM_VERSION = 1 as const;
export const AUTOPILOT_MAX_DEPTH = 12;
export const AUTOPILOT_MAX_NODES = 120;

export interface AutopilotLimits {
  readonly maxDepth: number;
  readonly maxNodes: number;
}

export const DEFAULT_AUTOPILOT_LIMITS: AutopilotLimits = {
  maxDepth: AUTOPILOT_MAX_DEPTH,
  maxNodes: AUTOPILOT_MAX_NODES,
};

export type AutopilotValidationErrorCode =
  | 'invalid_structure'
  | 'max_depth_exceeded'
  | 'max_nodes_exceeded'
  | 'invalid_number'
  | 'unknown_sensor'
  | 'unknown_constant'
  | 'unknown_operator'
  | 'empty_branches';

export interface AutopilotValidationError {
  readonly code: AutopilotValidationErrorCode;
  readonly message: string;
}

export interface AutopilotTreeStats {
  readonly nodeCount: number;
  readonly maxDepth: number;
}

export type AutopilotValidationResult =
  | {
      readonly valid: true;
      readonly program: AutopilotProgram;
      readonly stats: AutopilotTreeStats;
    }
  | {
      readonly valid: false;
      readonly errors: readonly AutopilotValidationError[];
      readonly stats: AutopilotTreeStats;
    };

export class AutopilotProgramError extends Error {
  readonly errors: readonly AutopilotValidationError[];

  constructor(errors: readonly AutopilotValidationError[]) {
    super(errors.map((e) => e.message).join(' '));
    this.name = 'AutopilotProgramError';
    this.errors = errors;
  }
}

export const AUTOPILOT_SENSOR_IDS = [
  'altitude',
  'descent_speed',
  'fuel',
  'current_mass',
  'actual_thrust',
  'actual_throttle',
  'time',
] as const;

export type AutopilotSensorId = (typeof AUTOPILOT_SENSOR_IDS)[number];

export const AUTOPILOT_CONSTANT_IDS = [
  'dry_mass',
  'initial_fuel',
  'start_mass',
  'max_thrust',
  'specific_fuel_consumption',
  'gravity',
  'soft_landing_max_speed',
  'return_reserve_fuel',
  'min_throttle_percent',
  'max_thrust_rate',
] as const;

export type AutopilotConstantId = (typeof AUTOPILOT_CONSTANT_IDS)[number];

export const ARITHMETIC_OPERATORS = ['add', 'sub', 'mul', 'div'] as const;
export type ArithmeticOperator = (typeof ARITHMETIC_OPERATORS)[number];

export const COMPARISON_OPERATORS = ['lt', 'lte', 'gt', 'gte', 'eq', 'neq'] as const;
export type ComparisonOperator = (typeof COMPARISON_OPERATORS)[number];

export const LOGICAL_OPERATORS = ['and', 'or'] as const;
export type LogicalOperator = (typeof LOGICAL_OPERATORS)[number];

export type NumericExpression =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'sensor'; readonly sensor: AutopilotSensorId }
  | { readonly kind: 'constant'; readonly constant: AutopilotConstantId }
  | {
      readonly kind: 'binary_arith';
      readonly op: ArithmeticOperator;
      readonly left: NumericExpression;
      readonly right: NumericExpression;
    };

export type BooleanExpression =
  | {
      readonly kind: 'compare';
      readonly op: ComparisonOperator;
      readonly left: NumericExpression;
      readonly right: NumericExpression;
    }
  | {
      readonly kind: 'logical';
      readonly op: LogicalOperator;
      readonly left: BooleanExpression;
      readonly right: BooleanExpression;
    }
  | {
      readonly kind: 'not';
      readonly operand: BooleanExpression;
    };

export interface ConditionalBranch {
  readonly condition: BooleanExpression;
  readonly body: readonly AutopilotStatement[];
}

export type AutopilotStatement =
  | {
      readonly kind: 'if';
      readonly branches: readonly ConditionalBranch[];
      readonly elseBody?: readonly AutopilotStatement[];
    }
  | {
      readonly kind: 'set_throttle';
      readonly value: NumericExpression;
    };

export interface AutopilotProgram {
  readonly version: typeof AUTOPILOT_PROGRAM_VERSION;
  readonly statements: readonly AutopilotStatement[];
}

export interface AutopilotRuntimeWarning {
  readonly code: 'division_by_zero' | 'non_finite_result';
  readonly message: string;
}

export interface AutopilotStepResult {
  readonly throttlePercent: number;
  readonly rawThrottlePercent: number;
  readonly throttleAssigned: boolean;
  readonly warnings: readonly AutopilotRuntimeWarning[];
}

function readSensor(sensor: AutopilotSensorId, state: FlightState, craft: CraftConfig): number {
  switch (sensor) {
    case 'altitude':
      return state.altitudeM;
    case 'descent_speed':
      return state.descentSpeedMs;
    case 'fuel':
      return state.fuelKg;
    case 'current_mass':
      return craft.dryMassKg + state.fuelKg;
    case 'actual_thrust':
      return state.actualThrustN;
    case 'actual_throttle':
      return state.throttlePercent;
    case 'time':
      return state.timeS;
  }
}

function readConstant(constant: AutopilotConstantId, craft: CraftConfig): number {
  switch (constant) {
    case 'dry_mass':
      return craft.dryMassKg;
    case 'initial_fuel':
      return craft.initialFuelKg;
    case 'start_mass':
      return craft.dryMassKg + craft.initialFuelKg;
    case 'max_thrust':
      return craft.maxThrustN;
    case 'specific_fuel_consumption':
      return craft.specificFuelConsumptionKgPerNs;
    case 'gravity':
      return craft.gravityMs2;
    case 'soft_landing_max_speed':
      return craft.softLandingMaxSpeedMs;
    case 'return_reserve_fuel':
      return craft.returnReserveFuelKg;
    case 'min_throttle_percent':
      return craft.minThrottlePercent;
    case 'max_thrust_rate':
      return craft.maxThrustRateNPerS ?? 0;
  }
}

interface EvaluationContext {
  readonly state: FlightState;
  readonly craft: CraftConfig;
  readonly warnings: AutopilotRuntimeWarning[];
}

function evaluateNumericExpression(expr: NumericExpression, ctx: EvaluationContext): number {
  switch (expr.kind) {
    case 'number':
      return expr.value;
    case 'sensor':
      return readSensor(expr.sensor, ctx.state, ctx.craft);
    case 'constant':
      return readConstant(expr.constant, ctx.craft);
    case 'binary_arith': {
      const left = evaluateNumericExpression(expr.left, ctx);
      const right = evaluateNumericExpression(expr.right, ctx);
      let result: number;
      switch (expr.op) {
        case 'add':
          result = left + right;
          break;
        case 'sub':
          result = left - right;
          break;
        case 'mul':
          result = left * right;
          break;
        case 'div':
          if (right === 0) {
            ctx.warnings.push({
              code: 'division_by_zero',
              message: 'Деление на ноль при вычислении выражения (подставлено значение 0).',
            });
            return 0;
          }
          result = left / right;
          break;
      }
      if (!Number.isFinite(result)) {
        ctx.warnings.push({
          code: 'non_finite_result',
          message: 'Переполнение или некорректный результат вычисления (подставлено значение 0).',
        });
        return 0;
      }
      return result;
    }
  }
}

function evaluateBooleanExpression(expr: BooleanExpression, ctx: EvaluationContext): boolean {
  switch (expr.kind) {
    case 'compare': {
      const left = evaluateNumericExpression(expr.left, ctx);
      const right = evaluateNumericExpression(expr.right, ctx);
      switch (expr.op) {
        case 'lt':
          return left < right;
        case 'lte':
          return left <= right;
        case 'gt':
          return left > right;
        case 'gte':
          return left >= right;
        case 'eq':
          return left === right;
        case 'neq':
          return left !== right;
      }
    }
    case 'logical': {
      const left = evaluateBooleanExpression(expr.left, ctx);
      if (expr.op === 'and') {
        return left && evaluateBooleanExpression(expr.right, ctx);
      }
      return left || evaluateBooleanExpression(expr.right, ctx);
    }
    case 'not':
      return !evaluateBooleanExpression(expr.operand, ctx);
  }
}

function clampThrottle(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, value));
}

interface ExecutionAccumulator extends EvaluationContext {
  rawThrottlePercent: number;
  throttlePercent: number;
  throttleAssigned: boolean;
}

function executeStatements(
  statements: readonly AutopilotStatement[],
  acc: ExecutionAccumulator,
): void {
  for (const stmt of statements) {
    if (stmt.kind === 'set_throttle') {
      acc.rawThrottlePercent = evaluateNumericExpression(stmt.value, acc);
      acc.throttlePercent = clampThrottle(acc.rawThrottlePercent);
      acc.throttleAssigned = true;
    } else if (stmt.kind === 'if') {
      let matched = false;
      for (const branch of stmt.branches) {
        if (evaluateBooleanExpression(branch.condition, acc)) {
          executeStatements(branch.body, acc);
          matched = true;
          break;
        }
      }
      if (!matched && stmt.elseBody) {
        executeStatements(stmt.elseBody, acc);
      }
    }
  }
}

const SENSOR_ID_SET: ReadonlySet<string> = new Set(AUTOPILOT_SENSOR_IDS);
const CONSTANT_ID_SET: ReadonlySet<string> = new Set(AUTOPILOT_CONSTANT_IDS);
const ARITH_OP_SET: ReadonlySet<string> = new Set(ARITHMETIC_OPERATORS);
const COMPARE_OP_SET: ReadonlySet<string> = new Set(COMPARISON_OPERATORS);
const LOGICAL_OP_SET: ReadonlySet<string> = new Set(LOGICAL_OPERATORS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface ValidationContext {
  readonly limits: AutopilotLimits;
  nodeCount: number;
  maxDepth: number;
  depthExceeded: boolean;
  nodesExceeded: boolean;
  readonly errors: AutopilotValidationError[];
}

function recordNodeVisit(ctx: ValidationContext, depth: number): boolean {
  ctx.nodeCount += 1;
  if (depth > ctx.maxDepth) {
    ctx.maxDepth = depth;
  }
  if (depth > ctx.limits.maxDepth) {
    if (!ctx.depthExceeded) {
      ctx.depthExceeded = true;
      ctx.errors.push({
        code: 'max_depth_exceeded',
        message: `Превышена максимальная глубина дерева автопилота (${ctx.limits.maxDepth}).`,
      });
    }
    return false;
  }
  if (ctx.nodeCount > ctx.limits.maxNodes) {
    if (!ctx.nodesExceeded) {
      ctx.nodesExceeded = true;
      ctx.errors.push({
        code: 'max_nodes_exceeded',
        message: `Превышено максимальное число узлов автопилота (${ctx.limits.maxNodes}).`,
      });
    }
    return false;
  }
  return true;
}

function validateNumericExpression(node: unknown, depth: number, ctx: ValidationContext): void {
  if (!recordNodeVisit(ctx, depth)) {
    return;
  }
  if (!isRecord(node) || typeof node.kind !== 'string') {
    ctx.errors.push({
      code: 'invalid_structure',
      message: 'Ожидалось числовое выражение.',
    });
    return;
  }

  switch (node.kind) {
    case 'number':
      if (typeof node.value !== 'number' || !Number.isFinite(node.value)) {
        ctx.errors.push({
          code: 'invalid_number',
          message: 'Числовой блок должен содержать конечное число.',
        });
      }
      return;
    case 'sensor':
      if (typeof node.sensor !== 'string' || !SENSOR_ID_SET.has(node.sensor)) {
        ctx.errors.push({
          code: 'unknown_sensor',
          message: `Неизвестный датчик полёта: «${String(node.sensor)}».`,
        });
      }
      return;
    case 'constant':
      if (typeof node.constant !== 'string' || !CONSTANT_ID_SET.has(node.constant)) {
        ctx.errors.push({
          code: 'unknown_constant',
          message: `Неизвестная паспортная константа аппарата: «${String(node.constant)}».`,
        });
      }
      return;
    case 'binary_arith':
      if (typeof node.op !== 'string' || !ARITH_OP_SET.has(node.op)) {
        ctx.errors.push({
          code: 'unknown_operator',
          message: `Неизвестная арифметическая операция: «${String(node.op)}».`,
        });
        return;
      }
      validateNumericExpression(node.left, depth + 1, ctx);
      validateNumericExpression(node.right, depth + 1, ctx);
      return;
    default:
      ctx.errors.push({
        code: 'invalid_structure',
        message: `Неподдерживаемый узел числового выражения: «${node.kind}».`,
      });
  }
}

function validateBooleanExpression(node: unknown, depth: number, ctx: ValidationContext): void {
  if (!recordNodeVisit(ctx, depth)) {
    return;
  }
  if (!isRecord(node) || typeof node.kind !== 'string') {
    ctx.errors.push({
      code: 'invalid_structure',
      message: 'Ожидалось логическое условие.',
    });
    return;
  }

  switch (node.kind) {
    case 'compare':
      if (typeof node.op !== 'string' || !COMPARE_OP_SET.has(node.op)) {
        ctx.errors.push({
          code: 'unknown_operator',
          message: `Неизвестный оператор сравнения: «${String(node.op)}».`,
        });
        return;
      }
      validateNumericExpression(node.left, depth + 1, ctx);
      validateNumericExpression(node.right, depth + 1, ctx);
      return;
    case 'logical':
      if (typeof node.op !== 'string' || !LOGICAL_OP_SET.has(node.op)) {
        ctx.errors.push({
          code: 'unknown_operator',
          message: `Неизвестная логическая связка: «${String(node.op)}».`,
        });
        return;
      }
      validateBooleanExpression(node.left, depth + 1, ctx);
      validateBooleanExpression(node.right, depth + 1, ctx);
      return;
    case 'not':
      validateBooleanExpression(node.operand, depth + 1, ctx);
      return;
    default:
      ctx.errors.push({
        code: 'invalid_structure',
        message: `Неподдерживаемый узел логического выражения: «${node.kind}».`,
      });
  }
}

function validateStatementList(list: unknown, depth: number, ctx: ValidationContext): void {
  if (!Array.isArray(list)) {
    ctx.errors.push({
      code: 'invalid_structure',
      message: 'Список команд автопилота должен быть массивом.',
    });
    return;
  }
  for (const stmt of list) {
    validateStatement(stmt, depth, ctx);
    if (ctx.nodesExceeded) {
      return;
    }
  }
}

function validateStatement(node: unknown, depth: number, ctx: ValidationContext): void {
  if (!recordNodeVisit(ctx, depth)) {
    return;
  }
  if (!isRecord(node) || typeof node.kind !== 'string') {
    ctx.errors.push({
      code: 'invalid_structure',
      message: 'Ожидался блок команды автопилота.',
    });
    return;
  }

  switch (node.kind) {
    case 'set_throttle':
      validateNumericExpression(node.value, depth + 1, ctx);
      return;
    case 'if': {
      if (!Array.isArray(node.branches) || node.branches.length === 0) {
        ctx.errors.push({
          code: 'empty_branches',
          message: 'Блок «ЕСЛИ» должен содержать хотя бы одну ветку условия.',
        });
        return;
      }
      for (const branch of node.branches) {
        if (!isRecord(branch)) {
          ctx.errors.push({
            code: 'invalid_structure',
            message: 'Некорректная ветка блока «ЕСЛИ».',
          });
          continue;
        }
        validateBooleanExpression(branch.condition, depth + 1, ctx);
        validateStatementList(branch.body, depth + 1, ctx);
      }
      if (node.elseBody !== undefined) {
        validateStatementList(node.elseBody, depth + 1, ctx);
      }
      return;
    }
    default:
      ctx.errors.push({
        code: 'invalid_structure',
        message: `Неподдерживаемый тип блока: «${node.kind}» (циклы внутри шага запрещены).`,
      });
  }
}

export function validateAutopilotProgram(
  program: unknown,
  limits: AutopilotLimits = DEFAULT_AUTOPILOT_LIMITS,
): AutopilotValidationResult {
  const ctx: ValidationContext = {
    limits,
    nodeCount: 0,
    maxDepth: 0,
    depthExceeded: false,
    nodesExceeded: false,
    errors: [],
  };

  if (!isRecord(program) || program.version !== AUTOPILOT_PROGRAM_VERSION) {
    ctx.errors.push({
      code: 'invalid_structure',
      message: 'Некорректный формат программы автопилота (ожидается версия 1).',
    });
    return {
      valid: false,
      errors: ctx.errors,
      stats: { nodeCount: 0, maxDepth: 0 },
    };
  }

  validateStatementList(program.statements, 1, ctx);

  const stats: AutopilotTreeStats = {
    nodeCount: ctx.nodeCount,
    maxDepth: ctx.maxDepth,
  };

  if (ctx.errors.length > 0) {
    return {
      valid: false,
      errors: ctx.errors,
      stats,
    };
  }

  return {
    valid: true,
    program: program as unknown as AutopilotProgram,
    stats,
  };
}

export function evaluateAutopilotStep(
  program: AutopilotProgram,
  state: FlightState,
  craft: CraftConfig,
  limits: AutopilotLimits = DEFAULT_AUTOPILOT_LIMITS,
): AutopilotStepResult {
  const validation = validateAutopilotProgram(program, limits);
  if (!validation.valid) {
    throw new AutopilotProgramError(validation.errors);
  }

  const acc: ExecutionAccumulator = {
    state,
    craft,
    rawThrottlePercent: 0,
    throttlePercent: 0,
    throttleAssigned: false,
    warnings: [],
  };

  executeStatements(validation.program.statements, acc);

  return {
    throttlePercent: acc.throttlePercent,
    rawThrottlePercent: acc.rawThrottlePercent,
    throttleAssigned: acc.throttleAssigned,
    warnings: acc.warnings,
  };
}
