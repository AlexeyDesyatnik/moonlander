import * as Blockly from 'blockly/core';
import {
  AUTOPILOT_PROGRAM_VERSION,
  validateAutopilotProgram,
  validateFormula,
  validateLocalVariableName,
  type ArithmeticOperator,
  type AutopilotConstantId,
  type AutopilotMemorySlot,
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

interface ExtractionContext {
  readonly issues: string[];
  readonly blockWarnings: Map<Blockly.Block, string | null>;
}

function extractNumericExpression(
  block: Blockly.Block | null,
  declaredLocals: ReadonlySet<string>,
  ctx: ExtractionContext,
): NumericExpression {
  if (!block) {
    ctx.issues.push('Заполните пустой числовой слот в одном из блоков.');
    return { kind: 'number', value: 0 };
  }

  switch (block.type) {
    case 'ml_number': {
      const raw = Number(block.getFieldValue('NUM'));
      if (!Number.isFinite(raw)) {
        ctx.issues.push('Числовой блок содержит некорректное значение.');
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
    case 'ml_formula': {
      const expression = String(block.getFieldValue('EXPR') ?? '');
      const check = validateFormula(expression, { allowedLocals: declaredLocals });
      ctx.blockWarnings.set(block, check.valid ? null : check.error.message);
      return { kind: 'formula', expression };
    }
    case 'ml_get_local': {
      const name = String(block.getFieldValue('NAME') ?? '').trim();
      const nameCheck = validateLocalVariableName(name);
      if (!nameCheck.valid) {
        ctx.blockWarnings.set(block, nameCheck.message);
      } else if (!declaredLocals.has(nameCheck.name)) {
        ctx.blockWarnings.set(
          block,
          `Переменная «${nameCheck.name}» ещё не объявлена выше в программе.`,
        );
      } else {
        ctx.blockWarnings.set(block, null);
      }
      return { kind: 'local_var', name };
    }
    case 'ml_get_memory': {
      const slot = String(block.getFieldValue('SLOT')) as AutopilotMemorySlot;
      return { kind: 'memory_get', slot };
    }
    case 'ml_math_op': {
      const op = String(block.getFieldValue('OP')) as ArithmeticOperator;
      const left = extractNumericExpression(block.getInputTargetBlock('A'), declaredLocals, ctx);
      const right = extractNumericExpression(block.getInputTargetBlock('B'), declaredLocals, ctx);
      return { kind: 'binary_arith', op, left, right };
    }
    default:
      ctx.issues.push(`Неподдерживаемый числовой блок: «${block.type}».`);
      return { kind: 'number', value: 0 };
  }
}

function extractBooleanExpression(
  block: Blockly.Block | null,
  declaredLocals: ReadonlySet<string>,
  ctx: ExtractionContext,
): BooleanExpression {
  if (!block) {
    ctx.issues.push('Заполните пустой слот логического условия.');
    return FALLBACK_FALSE_EXPR;
  }

  switch (block.type) {
    case 'ml_compare': {
      const op = String(block.getFieldValue('OP')) as ComparisonOperator;
      const left = extractNumericExpression(block.getInputTargetBlock('A'), declaredLocals, ctx);
      const right = extractNumericExpression(block.getInputTargetBlock('B'), declaredLocals, ctx);
      return { kind: 'compare', op, left, right };
    }
    case 'ml_logic_op': {
      const op = String(block.getFieldValue('OP')) as LogicalOperator;
      const left = extractBooleanExpression(block.getInputTargetBlock('A'), declaredLocals, ctx);
      const right = extractBooleanExpression(block.getInputTargetBlock('B'), declaredLocals, ctx);
      return { kind: 'logical', op, left, right };
    }
    case 'ml_logic_not': {
      const operand = extractBooleanExpression(
        block.getInputTargetBlock('BOOL'),
        declaredLocals,
        ctx,
      );
      return { kind: 'not', operand };
    }
    default:
      ctx.issues.push(`Неподдерживаемый логический блок: «${block.type}».`);
      return FALLBACK_FALSE_EXPR;
  }
}

function extractStatementChain(
  firstBlock: Blockly.Block | null,
  declaredLocals: Set<string>,
  ctx: ExtractionContext,
): AutopilotStatement[] {
  const statements: AutopilotStatement[] = [];
  let current: Blockly.Block | null = firstBlock;

  while (current) {
    if (current.isEnabled()) {
      const stmt = extractStatement(current, declaredLocals, ctx);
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
  declaredLocals: Set<string>,
  ctx: ExtractionContext,
): AutopilotStatement | null {
  switch (block.type) {
    case 'ml_set_throttle': {
      const value = extractNumericExpression(
        block.getInputTargetBlock('VALUE'),
        declaredLocals,
        ctx,
      );
      return { kind: 'set_throttle', value };
    }
    case 'ml_set_local': {
      const name = String(block.getFieldValue('NAME') ?? '').trim();
      const value = extractNumericExpression(
        block.getInputTargetBlock('VALUE'),
        declaredLocals,
        ctx,
      );
      const nameCheck = validateLocalVariableName(name);
      ctx.blockWarnings.set(block, nameCheck.valid ? null : nameCheck.message);
      if (nameCheck.valid) {
        declaredLocals.add(nameCheck.name);
      }
      return { kind: 'set_local', name, value };
    }
    case 'ml_set_memory': {
      const slot = String(block.getFieldValue('SLOT')) as AutopilotMemorySlot;
      const value = extractNumericExpression(
        block.getInputTargetBlock('VALUE'),
        declaredLocals,
        ctx,
      );
      return { kind: 'set_memory', slot, value };
    }
    case 'controls_if': {
      const branches: ConditionalBranch[] = [];
      const postIfLocals = new Set(declaredLocals);
      let index = 0;
      while (block.getInput(`IF${index}`)) {
        const condition = extractBooleanExpression(
          block.getInputTargetBlock(`IF${index}`),
          declaredLocals,
          ctx,
        );
        const branchLocals = new Set(declaredLocals);
        const body = extractStatementChain(block.getInputTargetBlock(`DO${index}`), branchLocals, ctx);
        for (const name of branchLocals) {
          postIfLocals.add(name);
        }
        branches.push({ condition, body });
        index += 1;
      }
      const elseInput = block.getInput('ELSE');
      let elseBody: AutopilotStatement[] | undefined;
      if (elseInput) {
        const elseLocals = new Set(declaredLocals);
        elseBody = extractStatementChain(block.getInputTargetBlock('ELSE'), elseLocals, ctx);
        for (const name of elseLocals) {
          postIfLocals.add(name);
        }
      }
      for (const name of postIfLocals) {
        declaredLocals.add(name);
      }
      return elseBody !== undefined
        ? { kind: 'if', branches, elseBody }
        : { kind: 'if', branches };
    }
    default:
      ctx.issues.push(`Неподдерживаемый блок команды: «${block.type}».`);
      return null;
  }
}

const lastAppliedWarning = new WeakMap<Blockly.Block, string | null>();

function applyBlockWarningsSafely(
  workspace: Blockly.Workspace,
  blockWarnings: Map<Blockly.Block, string | null>,
  declaredLocals: ReadonlySet<string>,
): void {
  // Also validate detached formula/local blocks in the workspace so typing gives instant feedback
  for (const block of workspace.getAllBlocks(false)) {
    if (!blockWarnings.has(block)) {
      if (block.type === 'ml_formula') {
        const expr = String(block.getFieldValue('EXPR') ?? '');
        const check = validateFormula(expr, { allowedLocals: declaredLocals });
        blockWarnings.set(block, check.valid ? null : check.error.message);
      } else if (block.type === 'ml_set_local' || block.type === 'ml_get_local') {
        const name = String(block.getFieldValue('NAME') ?? '').trim();
        const check = validateLocalVariableName(name);
        blockWarnings.set(block, check.valid ? null : check.message);
      }
    }
  }

  Blockly.Events.disable();
  try {
    for (const [block, nextWarning] of blockWarnings.entries()) {
      const prevWarning = lastAppliedWarning.get(block) ?? null;
      if (prevWarning !== nextWarning) {
        block.setWarningText(nextWarning, 'moonlander_validation');
        lastAppliedWarning.set(block, nextWarning);
      }
    }
  } finally {
    Blockly.Events.enable();
  }
}

export function extractAutopilotFromWorkspace(
  workspace: Blockly.Workspace,
): WorkspaceExtractionResult {
  const ctx: ExtractionContext = {
    issues: [],
    blockWarnings: new Map(),
  };
  const topBlocks = workspace
    .getTopBlocks(true)
    .filter((block) => !block.outputConnection);

  const declaredLocals = new Set<string>();
  const statements: AutopilotStatement[] = [];
  for (const topBlock of topBlocks) {
    statements.push(...extractStatementChain(topBlock, declaredLocals, ctx));
  }

  applyBlockWarningsSafely(workspace, ctx.blockWarnings, declaredLocals);

  const program: AutopilotProgram = {
    version: AUTOPILOT_PROGRAM_VERSION,
    statements,
  };

  const validation = validateAutopilotProgram(program);
  const allErrors = [
    ...ctx.issues,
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
    case 'formula':
      return { type: 'ml_formula', fields: { EXPR: expr.expression } };
    case 'local_var':
      return { type: 'ml_get_local', fields: { NAME: expr.name } };
    case 'memory_get':
      return { type: 'ml_get_memory', fields: { SLOT: expr.slot } };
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
    case 'set_local':
      return {
        type: 'ml_set_local',
        fields: { NAME: stmt.name },
        inputs: {
          VALUE: { block: serializeNumericExpression(stmt.value) },
        },
      };
    case 'set_memory':
      return {
        type: 'ml_set_memory',
        fields: { SLOT: stmt.slot },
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
