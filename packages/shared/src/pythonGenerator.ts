import {
  AUTOPILOT_CONSTANT_IDS,
  AUTOPILOT_SENSOR_IDS,
  type ArithmeticOperator,
  type AutopilotConstantId,
  type AutopilotProgram,
  type AutopilotSensorId,
  type AutopilotStatement,
  type BooleanExpression,
  type ComparisonOperator,
  type NumericExpression,
} from './autopilot.js';
import {
  CONSTANT_FORMULA_ALIASES,
  CONSTANT_SHORT_SYMBOL,
  SENSOR_FORMULA_ALIASES,
  SENSOR_SHORT_SYMBOL,
  isAutopilotMemorySlot,
  validateFormula,
  validateLocalVariableName,
  type FormulaAstNode,
} from './formula.js';

interface GenerationState {
  readonly usedSensors: Set<AutopilotSensorId>;
  readonly usedConstants: Set<AutopilotConstantId>;
  readonly allDeclaredLocals: Set<string>;
  readonly conditionalLocals: Set<string>;
  usesMathModule: boolean;
}

const ARITH_SYMBOL: Readonly<Record<ArithmeticOperator, string>> = {
  add: '+',
  sub: '-',
  mul: '*',
  div: '/',
};

const COMPARE_SYMBOL: Readonly<Record<ComparisonOperator, string>> = {
  lt: '<',
  lte: '<=',
  gt: '>',
  gte: '>=',
  eq: '==',
  neq: '!=',
};

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '0.0';
  }
  return Object.is(value, -0) ? '0' : String(value);
}

function collectDeclaredLocals(
  statements: readonly AutopilotStatement[],
  unconditionalScope: Set<string>,
  allLocals: Set<string>,
  conditionalLocals: Set<string>,
  isConditional: boolean,
): void {
  for (const stmt of statements) {
    if (stmt.kind === 'set_local') {
      const check = validateLocalVariableName(stmt.name);
      if (check.valid) {
        allLocals.add(check.name);
        if (isConditional) {
          if (!unconditionalScope.has(check.name)) {
            conditionalLocals.add(check.name);
          }
        } else {
          unconditionalScope.add(check.name);
        }
      }
    } else if (stmt.kind === 'if') {
      for (const branch of stmt.branches) {
        collectDeclaredLocals(branch.body, unconditionalScope, allLocals, conditionalLocals, true);
      }
      if (stmt.elseBody) {
        collectDeclaredLocals(stmt.elseBody, unconditionalScope, allLocals, conditionalLocals, true);
      }
    }
  }
}

function formulaPrecedence(node: FormulaAstNode): number {
  switch (node.kind) {
    case 'number':
    case 'identifier':
    case 'call':
      return 5;
    case 'unary':
      return 3;
    case 'binary':
      switch (node.op) {
        case '+':
        case '-':
          return 1;
        case '*':
        case '/':
          return 2;
        case '^':
          return 4;
      }
  }
}

function renderFormulaIdentifier(name: string, state: GenerationState): string {
  if (Object.prototype.hasOwnProperty.call(SENSOR_FORMULA_ALIASES, name)) {
    const sensorId = SENSOR_FORMULA_ALIASES[name] as AutopilotSensorId;
    state.usedSensors.add(sensorId);
    return SENSOR_SHORT_SYMBOL[sensorId] ?? sensorId;
  }
  if (Object.prototype.hasOwnProperty.call(CONSTANT_FORMULA_ALIASES, name)) {
    const constantId = CONSTANT_FORMULA_ALIASES[name] as AutopilotConstantId;
    state.usedConstants.add(constantId);
    return CONSTANT_SHORT_SYMBOL[constantId] ?? constantId;
  }
  if (isAutopilotMemorySlot(name)) {
    return `mem["${name}"]`;
  }
  return name;
}

function renderFormulaAst(node: FormulaAstNode, state: GenerationState): string {
  switch (node.kind) {
    case 'number':
      return formatNumber(node.value);
    case 'identifier':
      return renderFormulaIdentifier(node.name, state);
    case 'unary': {
      const inner = renderFormulaAst(node.operand, state);
      const needsParens =
        formulaPrecedence(node.operand) < 3 ||
        (node.operand.kind === 'unary' && node.operand.op === node.op);
      const formattedInner = needsParens ? `(${inner})` : inner;
      return node.op === '-' ? `-${formattedInner}` : formattedInner;
    }
    case 'binary': {
      const myPrec = formulaPrecedence(node);
      const leftPrec = formulaPrecedence(node.left);
      const rightPrec = formulaPrecedence(node.right);
      const leftStr = renderFormulaAst(node.left, state);
      const rightStr = renderFormulaAst(node.right, state);

      if (node.op === '^') {
        // Python ** is right-associative and binds tighter than unary minus (-2 ** 2 == -4)
        const wrapLeft = leftPrec <= 4;
        const wrapRight = rightPrec < 3;
        return `${wrapLeft ? `(${leftStr})` : leftStr} ** ${wrapRight ? `(${rightStr})` : rightStr}`;
      }

      const wrapLeft = leftPrec < myPrec;
      const wrapRight =
        rightPrec < myPrec ||
        (rightPrec === myPrec && (node.op === '-' || node.op === '/'));
      return `${wrapLeft ? `(${leftStr})` : leftStr} ${node.op} ${wrapRight ? `(${rightStr})` : rightStr}`;
    }
    case 'call': {
      const renderedArgs = node.args.map((arg) => renderFormulaAst(arg, state)).join(', ');
      switch (node.callee) {
        case 'sqrt':
          state.usesMathModule = true;
          return `math.sqrt(${renderedArgs})`;
        case 'ln':
          state.usesMathModule = true;
          return `math.log(${renderedArgs})`;
        case 'exp':
          state.usesMathModule = true;
          return `math.exp(${renderedArgs})`;
        case 'abs':
          return `abs(${renderedArgs})`;
        case 'min':
          return `min(${renderedArgs})`;
        case 'max':
          return `max(${renderedArgs})`;
      }
    }
  }
}

interface RenderedExpression {
  readonly code: string;
  readonly precedence: number;
  readonly inlineComment?: string;
}

function renderNumericExpression(expr: NumericExpression, state: GenerationState): RenderedExpression {
  switch (expr.kind) {
    case 'number':
      return { code: formatNumber(expr.value), precedence: 5 };
    case 'sensor':
      state.usedSensors.add(expr.sensor);
      return { code: SENSOR_SHORT_SYMBOL[expr.sensor] ?? expr.sensor, precedence: 5 };
    case 'constant':
      state.usedConstants.add(expr.constant);
      return { code: CONSTANT_SHORT_SYMBOL[expr.constant] ?? expr.constant, precedence: 5 };
    case 'local_var': {
      const check = validateLocalVariableName(expr.name);
      if (!check.valid) {
        return {
          code: '0.0',
          precedence: 5,
          inlineComment: `# Ошибка имени переменной: ${check.message}`,
        };
      }
      return { code: check.name, precedence: 5 };
    }
    case 'memory_get':
      return { code: `mem["${expr.slot}"]`, precedence: 5 };
    case 'formula': {
      const parsed = validateFormula(expr.expression, {
        allowedLocals: state.allDeclaredLocals,
      });
      if (!parsed.valid) {
        return {
          code: '0.0',
          precedence: 5,
          inlineComment: `# Ошибка в формуле: ${parsed.error.message}`,
        };
      }
      return {
        code: renderFormulaAst(parsed.ast, state),
        precedence: formulaPrecedence(parsed.ast),
      };
    }
    case 'binary_arith': {
      const myPrec = expr.op === 'add' || expr.op === 'sub' ? 1 : 2;
      const left = renderNumericExpression(expr.left, state);
      const right = renderNumericExpression(expr.right, state);
      const wrapLeft = left.precedence < myPrec;
      const wrapRight =
        right.precedence < myPrec ||
        (right.precedence === myPrec && (expr.op === 'sub' || expr.op === 'div'));
      const comment = left.inlineComment ?? right.inlineComment;
      return {
        code: `${wrapLeft ? `(${left.code})` : left.code} ${ARITH_SYMBOL[expr.op]} ${wrapRight ? `(${right.code})` : right.code}`,
        precedence: myPrec,
        ...(comment ? { inlineComment: comment } : {}),
      };
    }
  }
}

function renderBooleanExpression(expr: BooleanExpression, state: GenerationState): RenderedExpression {
  switch (expr.kind) {
    case 'compare': {
      const left = renderNumericExpression(expr.left, state);
      const right = renderNumericExpression(expr.right, state);
      const comment = left.inlineComment ?? right.inlineComment;
      return {
        code: `${left.code} ${COMPARE_SYMBOL[expr.op]} ${right.code}`,
        precedence: 4,
        ...(comment ? { inlineComment: comment } : {}),
      };
    }
    case 'logical': {
      const myPrec = expr.op === 'and' ? 2 : 1;
      const left = renderBooleanExpression(expr.left, state);
      const right = renderBooleanExpression(expr.right, state);
      const wrapLeft = left.precedence < myPrec;
      const wrapRight = right.precedence < myPrec;
      const comment = left.inlineComment ?? right.inlineComment;
      return {
        code: `${wrapLeft ? `(${left.code})` : left.code} ${expr.op} ${wrapRight ? `(${right.code})` : right.code}`,
        precedence: myPrec,
        ...(comment ? { inlineComment: comment } : {}),
      };
    }
    case 'not': {
      const inner = renderBooleanExpression(expr.operand, state);
      return {
        code: `not (${inner.code})`,
        precedence: 3,
        ...(inner.inlineComment ? { inlineComment: inner.inlineComment } : {}),
      };
    }
  }
}

function renderStatements(
  statements: readonly AutopilotStatement[],
  indentLevel: number,
  state: GenerationState,
  lines: string[],
): void {
  const indent = '    '.repeat(indentLevel);

  if (statements.length === 0) {
    lines.push(`${indent}pass`);
    return;
  }

  for (const stmt of statements) {
    switch (stmt.kind) {
      case 'set_throttle': {
        const rendered = renderNumericExpression(stmt.value, state);
        const suffix = rendered.inlineComment ? `  ${rendered.inlineComment}` : '';
        lines.push(`${indent}throttle = ${rendered.code}${suffix}`);
        break;
      }
      case 'set_local': {
        const nameCheck = validateLocalVariableName(stmt.name);
        const rendered = renderNumericExpression(stmt.value, state);
        if (!nameCheck.valid) {
          lines.push(
            `${indent}_ = ${rendered.code}  # Ошибка имени переменной: ${nameCheck.message}`,
          );
          break;
        }
        const suffix = rendered.inlineComment ? `  ${rendered.inlineComment}` : '';
        lines.push(`${indent}${nameCheck.name} = ${rendered.code}${suffix}`);
        break;
      }
      case 'set_memory': {
        const rendered = renderNumericExpression(stmt.value, state);
        const suffix = rendered.inlineComment ? `  ${rendered.inlineComment}` : '';
        lines.push(`${indent}mem["${stmt.slot}"] = ${rendered.code}${suffix}`);
        break;
      }
      case 'if': {
        stmt.branches.forEach((branch, index) => {
          const keyword = index === 0 ? 'if' : 'elif';
          const cond = renderBooleanExpression(branch.condition, state);
          const suffix = cond.inlineComment ? `  ${cond.inlineComment}` : '';
          lines.push(`${indent}${keyword} ${cond.code}:${suffix}`);
          renderStatements(branch.body, indentLevel + 1, state, lines);
        });
        if (stmt.elseBody !== undefined) {
          lines.push(`${indent}else:`);
          renderStatements(stmt.elseBody, indentLevel + 1, state, lines);
        }
        break;
      }
    }
  }
}

export function generatePythonPreview(program: AutopilotProgram): string {
  const allDeclaredLocals = new Set<string>();
  const conditionalLocals = new Set<string>();
  collectDeclaredLocals(
    program.statements,
    new Set<string>(),
    allDeclaredLocals,
    conditionalLocals,
    false,
  );

  const state: GenerationState = {
    usedSensors: new Set(),
    usedConstants: new Set(),
    allDeclaredLocals,
    conditionalLocals,
    usesMathModule: false,
  };

  const bodyLines: string[] = [];
  if (program.statements.length > 0) {
    renderStatements(program.statements, 1, state, bodyLines);
  }

  const lines: string[] = [];
  if (state.usesMathModule) {
    lines.push('import math', '');
  }

  lines.push('def autopilot_step(state, craft, mem):');

  const unpackLines: string[] = [];
  for (const sensorId of AUTOPILOT_SENSOR_IDS) {
    if (state.usedSensors.has(sensorId)) {
      const symbol = SENSOR_SHORT_SYMBOL[sensorId] ?? sensorId;
      unpackLines.push(`    ${symbol} = state["${sensorId}"]`);
    }
  }
  for (const constantId of AUTOPILOT_CONSTANT_IDS) {
    if (state.usedConstants.has(constantId)) {
      const symbol = CONSTANT_SHORT_SYMBOL[constantId] ?? constantId;
      unpackLines.push(`    ${symbol} = craft["${constantId}"]`);
    }
  }

  if (unpackLines.length > 0) {
    lines.push(...unpackLines, '');
  }

  lines.push('    throttle = 0.0');
  for (const localName of state.conditionalLocals) {
    lines.push(`    ${localName} = 0.0`);
  }

  lines.push(...bodyLines);
  lines.push('    return max(0.0, min(100.0, throttle))');

  return lines.join('\n');
}
