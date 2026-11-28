import type * as Blockly from 'blockly/core';
import {
  AUTOPILOT_PROGRAM_VERSION,
  validateAutopilotProgram,
  type ArithmeticOperator,
  type AutopilotConstantId,
  type AutopilotProgram,
  type AutopilotSensorId,
  type AutopilotStatement,
  type AutopilotTreeStats,
  type BooleanExpression,
  type ComparisonOperator,
  type ConditionalBranch,
  type LogicalOperator,
  type NumericExpression,
} from '@moonlander/shared';

export type BlocklyWorkspaceState = Record<string, unknown>;

export interface WorkspaceExtractionResult {
  readonly program: AutopilotProgram;
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly stats: AutopilotTreeStats;
}

const FALLBACK_FALSE_EXPR: BooleanExpression = {
  kind: 'compare',
  op: 'eq',
  left: { kind: 'number', value: 0 },
  right: { kind: 'number', value: 1 },
};

function extractNumericExpression(
  block: Blockly.Block | null,
  issues: string[],
): NumericExpression {
  if (!block) {
    issues.push('Заполните пустой числовой слот в одном из блоков.');
    return { kind: 'number', value: 0 };
  }

  switch (block.type) {
    case 'ml_number': {
      const raw = Number(block.getFieldValue('NUM'));
      if (!Number.isFinite(raw)) {
        issues.push('Числовой блок содержит некорректное значение.');
        return { kind: 'number', value: 0 };
      }
      return { kind: 'number', value: raw };
    }
    case 'ml_sensor': {
      const sensor = String(block.getFieldValue('SENSOR')) as AutopilotSensorId;
      return { kind: 'sensor', sensor };
    }
    case 'ml_constant': {
      const constant = String(block.getFieldValue('CONSTANT')) as AutopilotConstantId;
      return { kind: 'constant', constant };
    }
    case 'ml_math_op': {
      const op = String(block.getFieldValue('OP')) as ArithmeticOperator;
      const left = extractNumericExpression(block.getInputTargetBlock('A'), issues);
      const right = extractNumericExpression(block.getInputTargetBlock('B'), issues);
      return { kind: 'binary_arith', op, left, right };
    }
    default:
      issues.push(`Неподдерживаемый числовой блок: «${block.type}».`);
      return { kind: 'number', value: 0 };
  }
}

function extractBooleanExpression(
  block: Blockly.Block | null,
  issues: string[],
): BooleanExpression {
  if (!block) {
    issues.push('Заполните пустой слот логического условия.');
    return FALLBACK_FALSE_EXPR;
  }

  switch (block.type) {
    case 'ml_compare': {
      const op = String(block.getFieldValue('OP')) as ComparisonOperator;
      const left = extractNumericExpression(block.getInputTargetBlock('A'), issues);
      const right = extractNumericExpression(block.getInputTargetBlock('B'), issues);
      return { kind: 'compare', op, left, right };
    }
    case 'ml_logic_op': {
      const op = String(block.getFieldValue('OP')) as LogicalOperator;
      const left = extractBooleanExpression(block.getInputTargetBlock('A'), issues);
      const right = extractBooleanExpression(block.getInputTargetBlock('B'), issues);
      return { kind: 'logical', op, left, right };
    }
    case 'ml_logic_not': {
      const operand = extractBooleanExpression(block.getInputTargetBlock('BOOL'), issues);
      return { kind: 'not', operand };
    }
    default:
      issues.push(`Неподдерживаемый логический блок: «${block.type}».`);
      return FALLBACK_FALSE_EXPR;
  }
}

function extractStatementChain(
  firstBlock: Blockly.Block | null,
  issues: string[],
): AutopilotStatement[] {
  const statements: AutopilotStatement[] = [];
  let current: Blockly.Block | null = firstBlock;

  while (current) {
    if (current.isEnabled()) {
      const stmt = extractStatement(current, issues);
      if (stmt) {
        statements.push(stmt);
      }
    }
    current = current.getNextBlock();
  }

  return statements;
}

function extractStatement(
  block: Blockly.Block,
  issues: string[],
): AutopilotStatement | null {
  switch (block.type) {
    case 'ml_set_throttle': {
      const value = extractNumericExpression(block.getInputTargetBlock('VALUE'), issues);
      return { kind: 'set_throttle', value };
    }
    case 'controls_if': {
      const branches: ConditionalBranch[] = [];
      let index = 0;
      while (block.getInput(`IF${index}`)) {
        const condition = extractBooleanExpression(
          block.getInputTargetBlock(`IF${index}`),
          issues,
        );
        const body = extractStatementChain(block.getInputTargetBlock(`DO${index}`), issues);
        branches.push({ condition, body });
        index += 1;
      }
      const elseInput = block.getInput('ELSE');
      const elseBody = elseInput
        ? extractStatementChain(block.getInputTargetBlock('ELSE'), issues)
        : undefined;
      return elseBody !== undefined
        ? { kind: 'if', branches, elseBody }
        : { kind: 'if', branches };
    }
    default:
      issues.push(`Неподдерживаемый блок команды: «${block.type}».`);
      return null;
  }
}

export function extractAutopilotFromWorkspace(
  workspace: Blockly.Workspace,
): WorkspaceExtractionResult {
  const issues: string[] = [];
  const topBlocks = workspace
    .getTopBlocks(true)
    .filter((block) => !block.outputConnection);

  const statements: AutopilotStatement[] = [];
  for (const topBlock of topBlocks) {
    statements.push(...extractStatementChain(topBlock, issues));
  }

  const program: AutopilotProgram = {
    version: AUTOPILOT_PROGRAM_VERSION,
    statements,
  };

  const validation = validateAutopilotProgram(program);
  const allErrors = [
    ...issues,
    ...(validation.valid ? [] : validation.errors.map((err) => err.message)),
  ];

  return {
    program,
    valid: allErrors.length === 0 && validation.valid,
    errors: allErrors,
    stats: validation.stats,
  };
}

interface SerializedBlock {
  type: string;
  x?: number;
  y?: number;
  fields?: Record<string, unknown>;
  extraState?: Record<string, unknown>;
  inputs?: Record<string, { block: SerializedBlock }>;
  next?: { block: SerializedBlock };
}

function serializeNumericExpression(expr: NumericExpression): SerializedBlock {
  switch (expr.kind) {
    case 'number':
      return { type: 'ml_number', fields: { NUM: expr.value } };
    case 'sensor':
      return { type: 'ml_sensor', fields: { SENSOR: expr.sensor } };
    case 'constant':
      return { type: 'ml_constant', fields: { CONSTANT: expr.constant } };
    case 'binary_arith':
      return {
        type: 'ml_math_op',
        fields: { OP: expr.op },
        inputs: {
          A: { block: serializeNumericExpression(expr.left) },
          B: { block: serializeNumericExpression(expr.right) },
        },
      };
  }
}

function serializeBooleanExpression(expr: BooleanExpression): SerializedBlock {
  switch (expr.kind) {
    case 'compare':
      return {
        type: 'ml_compare',
        fields: { OP: expr.op },
        inputs: {
          A: { block: serializeNumericExpression(expr.left) },
          B: { block: serializeNumericExpression(expr.right) },
        },
      };
    case 'logical':
      return {
        type: 'ml_logic_op',
        fields: { OP: expr.op },
        inputs: {
          A: { block: serializeBooleanExpression(expr.left) },
          B: { block: serializeBooleanExpression(expr.right) },
        },
      };
    case 'not':
      return {
        type: 'ml_logic_not',
        inputs: {
          BOOL: { block: serializeBooleanExpression(expr.operand) },
        },
      };
  }
}

function serializeStatementChain(
  statements: readonly AutopilotStatement[],
): SerializedBlock | undefined {
  if (statements.length === 0) {
    return undefined;
  }

  let head: SerializedBlock | undefined;
  let tail: SerializedBlock | undefined;

  for (const stmt of statements) {
    const serialized = serializeStatement(stmt);
    if (!head) {
      head = serialized;
      tail = serialized;
    } else if (tail) {
      tail.next = { block: serialized };
      tail = serialized;
    }
  }

  return head;
}

function serializeStatement(stmt: AutopilotStatement): SerializedBlock {
  switch (stmt.kind) {
    case 'set_throttle':
      return {
        type: 'ml_set_throttle',
        inputs: {
          VALUE: { block: serializeNumericExpression(stmt.value) },
        },
      };
    case 'if': {
      const inputs: Record<string, { block: SerializedBlock }> = {};
      stmt.branches.forEach((branch, idx) => {
        inputs[`IF${idx}`] = { block: serializeBooleanExpression(branch.condition) };
        const bodyBlock = serializeStatementChain(branch.body);
        if (bodyBlock) {
          inputs[`DO${idx}`] = { block: bodyBlock };
        }
      });

      const elseIfCount = Math.max(0, stmt.branches.length - 1);
      const hasElse = stmt.elseBody !== undefined;
      if (stmt.elseBody) {
        const elseBlock = serializeStatementChain(stmt.elseBody);
        if (elseBlock) {
          inputs.ELSE = { block: elseBlock };
        }
      }

      const extraState: Record<string, unknown> = {};
      if (elseIfCount > 0) {
        extraState.elseIfCount = elseIfCount;
      }
      if (hasElse) {
        extraState.hasElse = true;
      }

      return {
        type: 'controls_if',
        ...(Object.keys(extraState).length > 0 ? { extraState } : {}),
        inputs,
      };
    }
  }
}

export function programToBlocklyState(program: AutopilotProgram): BlocklyWorkspaceState {
  const root = serializeStatementChain(program.statements);
  if (!root) {
    return { blocks: { languageVersion: 0, blocks: [] } };
  }
  root.x = 24;
  root.y = 24;
  return {
    blocks: {
      languageVersion: 0,
      blocks: [root],
    },
  };
}
