export const FORMULA_MAX_LENGTH = 240;
export const FORMULA_MAX_AST_NODES = 64;
export const FORMULA_MAX_DEPTH = 16;

export const AUTOPILOT_MEMORY_SLOTS = ['mem1', 'mem2', 'mem3', 'mem4'] as const;
export type AutopilotMemorySlot = (typeof AUTOPILOT_MEMORY_SLOTS)[number];
export type AutopilotMemoryState = Readonly<Record<AutopilotMemorySlot, number>>;

export function createInitialAutopilotMemory(): AutopilotMemoryState {
  return {
    mem1: 0,
    mem2: 0,
    mem3: 0,
    mem4: 0,
  };
}

export const FORMULA_FUNCTIONS = ['sqrt', 'ln', 'exp', 'abs', 'min', 'max'] as const;
export type FormulaFunctionName = (typeof FORMULA_FUNCTIONS)[number];

export const SENSOR_FORMULA_ALIASES: Readonly<Record<string, string>> = {
  h: 'altitude',
  altitude: 'altitude',
  v: 'descent_speed',
  descent_speed: 'descent_speed',
  m_fuel: 'fuel',
  fuel: 'fuel',
  m: 'current_mass',
  current_mass: 'current_mass',
  F: 'actual_thrust',
  actual_thrust: 'actual_thrust',
  u: 'actual_throttle',
  actual_throttle: 'actual_throttle',
  t: 'time',
  time: 'time',
};

export const CONSTANT_FORMULA_ALIASES: Readonly<Record<string, string>> = {
  F_max: 'max_thrust',
  max_thrust: 'max_thrust',
  m_0: 'start_mass',
  start_mass: 'start_mass',
  m_dry: 'dry_mass',
  dry_mass: 'dry_mass',
  m_fuel_0: 'initial_fuel',
  initial_fuel: 'initial_fuel',
  g: 'gravity',
  gravity: 'gravity',
  v_max: 'soft_landing_max_speed',
  soft_landing_max_speed: 'soft_landing_max_speed',
  m_res: 'return_reserve_fuel',
  return_reserve_fuel: 'return_reserve_fuel',
  k: 'specific_fuel_consumption',
  specific_fuel_consumption: 'specific_fuel_consumption',
  u_min: 'min_throttle_percent',
  min_throttle_percent: 'min_throttle_percent',
  dF_dt: 'max_thrust_rate',
  max_thrust_rate: 'max_thrust_rate',
};

export const SENSOR_SHORT_SYMBOL: Readonly<Record<string, string>> = {
  altitude: 'h',
  descent_speed: 'v',
  fuel: 'm_fuel',
  current_mass: 'm',
  actual_thrust: 'F',
  actual_throttle: 'u',
  time: 't',
};

export const CONSTANT_SHORT_SYMBOL: Readonly<Record<string, string>> = {
  max_thrust: 'F_max',
  start_mass: 'm_0',
  dry_mass: 'm_dry',
  initial_fuel: 'm_fuel_0',
  gravity: 'g',
  soft_landing_max_speed: 'v_max',
  return_reserve_fuel: 'm_res',
  specific_fuel_consumption: 'k',
  min_throttle_percent: 'u_min',
  max_thrust_rate: 'dF_dt',
};

const MEMORY_SLOT_SET: ReadonlySet<string> = new Set(AUTOPILOT_MEMORY_SLOTS);
const FUNCTION_NAME_SET: ReadonlySet<string> = new Set(FORMULA_FUNCTIONS);

export function isAutopilotMemorySlot(value: unknown): value is AutopilotMemorySlot {
  return typeof value === 'string' && MEMORY_SLOT_SET.has(value);
}

const PYTHON_RESERVED_WORDS: ReadonlySet<string> = new Set([
  'False',
  'None',
  'True',
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield',
  'math',
  'state',
  'craft',
  'mem',
  'throttle',
  'autopilot_step',
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
]);

const LOCAL_VAR_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;

export type LocalVariableNameValidationResult =
  | { readonly valid: true; readonly name: string }
  | { readonly valid: false; readonly message: string };

export function isBuiltinFormulaIdentifier(name: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(SENSOR_FORMULA_ALIASES, name) ||
    Object.prototype.hasOwnProperty.call(CONSTANT_FORMULA_ALIASES, name) ||
    MEMORY_SLOT_SET.has(name)
  );
}

export function validateLocalVariableName(rawName: unknown): LocalVariableNameValidationResult {
  if (typeof rawName !== 'string') {
    return {
      valid: false,
      message: 'Имя локальной переменной должно быть строкой.',
    };
  }
  const name = rawName.trim();
  if (name.length === 0) {
    return {
      valid: false,
      message: 'Укажите имя локальной переменной (например: a_brake или h_stop).',
    };
  }
  if (!LOCAL_VAR_NAME_REGEX.test(name)) {
    return {
      valid: false,
      message: `Недопустимое имя переменной «${name}»: используйте латинские буквы, цифры и «_», начиная с буквы (до 32 символов).`,
    };
  }
  if (Object.prototype.hasOwnProperty.call(SENSOR_FORMULA_ALIASES, name)) {
    return {
      valid: false,
      message: `Имя «${name}» зарезервировано для датчика полёта.`,
    };
  }
  if (Object.prototype.hasOwnProperty.call(CONSTANT_FORMULA_ALIASES, name)) {
    return {
      valid: false,
      message: `Имя «${name}» зарезервировано для паспортной константы аппарата.`,
    };
  }
  if (MEMORY_SLOT_SET.has(name)) {
    return {
      valid: false,
      message: `Имя «${name}» зарезервировано для ячейки межшаговой памяти.`,
    };
  }
  if (FUNCTION_NAME_SET.has(name)) {
    return {
      valid: false,
      message: `Имя «${name}» зарезервировано для математической функции.`,
    };
  }
  if (PYTHON_RESERVED_WORDS.has(name)) {
    return {
      valid: false,
      message: `Имя «${name}» зарезервировано служебным словом.`,
    };
  }
  return { valid: true, name };
}

export type FormulaBinaryOp = '+' | '-' | '*' | '/' | '^';
export type FormulaUnaryOp = '+' | '-';

export type FormulaAstNode =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'identifier'; readonly name: string }
  | { readonly kind: 'unary'; readonly op: FormulaUnaryOp; readonly operand: FormulaAstNode }
  | {
      readonly kind: 'binary';
      readonly op: FormulaBinaryOp;
      readonly left: FormulaAstNode;
      readonly right: FormulaAstNode;
    }
  | {
      readonly kind: 'call';
      readonly callee: FormulaFunctionName;
      readonly args: readonly FormulaAstNode[];
    };

export type FormulaErrorCode =
  | 'empty_formula'
  | 'formula_too_long'
  | 'invalid_character'
  | 'invalid_number'
  | 'unmatched_paren'
  | 'unexpected_token'
  | 'expected_operand'
  | 'unknown_function'
  | 'invalid_arity'
  | 'unknown_identifier'
  | 'complexity_limit';

export interface FormulaValidationError {
  readonly code: FormulaErrorCode;
  readonly message: string;
  readonly position?: number;
}

export type FormulaParseResult =
  | { readonly valid: true; readonly ast: FormulaAstNode }
  | { readonly valid: false; readonly error: FormulaValidationError };

export interface FormulaValidationOptions {
  readonly allowedLocals?: ReadonlySet<string> | readonly string[];
  readonly maxLength?: number;
}

export type FormulaWarningCode = 'division_by_zero' | 'domain_error' | 'non_finite_result';

export interface FormulaEvalWarning {
  readonly code: FormulaWarningCode;
  readonly message: string;
}

export interface FormulaEvalResult {
  readonly value: number;
  readonly warnings: readonly FormulaEvalWarning[];
}

type TokenKind =
  | 'number'
  | 'ident'
  | 'plus'
  | 'minus'
  | 'star'
  | 'slash'
  | 'caret'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'eof';

interface Token {
  readonly kind: TokenKind;
  readonly text: string;
  readonly pos: number; // 1-based character index
  readonly numValue?: number;
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentContinue(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch);
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isCyrillic(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 0x0400 && code <= 0x04ff) || code === 0x0500;
}

function tokenizeFormula(
  source: string,
): { readonly ok: true; readonly tokens: readonly Token[] } | { readonly ok: false; readonly error: FormulaValidationError } {
  const tokens: Token[] = [];
  let i = 0;

  while (i < source.length) {
    const ch = source[i]!;
    if (isWhitespace(ch)) {
      i += 1;
      continue;
    }

    const pos = i + 1;

    if (isDigit(ch) || ch === '.') {
      const start = i;
      let sawDot = false;
      let sawDigits = false;

      while (i < source.length && (isDigit(source[i]!) || source[i] === '.')) {
        if (source[i] === '.') {
          if (sawDot) {
            return {
              ok: false,
              error: {
                code: 'invalid_number',
                message: `Некорректная запись числа около позиции ${i + 1}: лишняя точка.`,
                position: i + 1,
              },
            };
          }
          sawDot = true;
        } else {
          sawDigits = true;
        }
        i += 1;
      }

      if (!sawDigits) {
        return {
          ok: false,
          error: {
            code: 'invalid_number',
            message: `Ожидались цифры после точки на позиции ${pos}.`,
            position: pos,
          },
        };
      }

      // Optional scientific notation e.g. 1e-3, 2.5E+2
      if (i < source.length && (source[i] === 'e' || source[i] === 'E')) {
        const expStart = i;
        i += 1;
        if (i < source.length && (source[i] === '+' || source[i] === '-')) {
          i += 1;
        }
        let expDigits = 0;
        while (i < source.length && isDigit(source[i]!)) {
          expDigits += 1;
          i += 1;
        }
        if (expDigits === 0) {
          return {
            ok: false,
            error: {
              code: 'invalid_number',
              message: `Некорректная экспоненциальная запись числа на позиции ${expStart + 1}.`,
              position: expStart + 1,
            },
          };
        }
      }

      const raw = source.slice(start, i);
      const numValue = Number(raw);
      if (!Number.isFinite(numValue)) {
        return {
          ok: false,
          error: {
            code: 'invalid_number',
            message: `Число «${raw}» на позиции ${pos} выходит за допустимый диапазон.`,
            position: pos,
          },
        };
      }

      tokens.push({ kind: 'number', text: raw, pos, numValue });
      continue;
    }

    if (isIdentStart(ch)) {
      const start = i;
      while (i < source.length && isIdentContinue(source[i]!)) {
        i += 1;
      }
      tokens.push({ kind: 'ident', text: source.slice(start, i), pos });
      continue;
    }

    switch (ch) {
      case '+':
        tokens.push({ kind: 'plus', text: ch, pos });
        i += 1;
        break;
      case '-':
      case '−':
        tokens.push({ kind: 'minus', text: '-', pos });
        i += 1;
        break;
      case '*':
      case '×':
        tokens.push({ kind: 'star', text: '*', pos });
        i += 1;
        break;
      case '/':
      case '÷':
        tokens.push({ kind: 'slash', text: '/', pos });
        i += 1;
        break;
      case '^':
        tokens.push({ kind: 'caret', text: ch, pos });
        i += 1;
        break;
      case '(':
        tokens.push({ kind: 'lparen', text: ch, pos });
        i += 1;
        break;
      case ')':
        tokens.push({ kind: 'rparen', text: ch, pos });
        i += 1;
        break;
      case ',':
        tokens.push({ kind: 'comma', text: ch, pos });
        i += 1;
        break;
      default:
        if (isCyrillic(ch)) {
          return {
            ok: false,
            error: {
              code: 'invalid_character',
              message: `Недопустимый кириллический символ «${ch}» на позиции ${pos} (используйте латинские имена: h, v, m, g, F_max, mem1..mem4).`,
              position: pos,
            },
          };
        }
        return {
          ok: false,
          error: {
            code: 'invalid_character',
            message: `Недопустимый символ «${ch}» на позиции ${pos}.`,
            position: pos,
          },
        };
    }
  }

  tokens.push({ kind: 'eof', text: '', pos: source.length + 1 });
  return { ok: true, tokens };
}

class FormulaParseFailure extends Error {
  readonly validationError: FormulaValidationError;

  constructor(error: FormulaValidationError) {
    super(error.message);
    this.validationError = error;
  }
}

class FormulaParser {
  private readonly tokens: readonly Token[];
  private readonly allowedLocals: ReadonlySet<string>;
  private index = 0;
  private nodeCount = 0;

  constructor(tokens: readonly Token[], allowedLocals: ReadonlySet<string>) {
    this.tokens = tokens;
    this.allowedLocals = allowedLocals;
  }

  private peek(): Token {
    return this.tokens[this.index]!;
  }

  private consume(): Token {
    const token = this.tokens[this.index]!;
    if (this.index < this.tokens.length - 1) {
      this.index += 1;
    }
    return token;
  }

  private recordNode(depth: number, pos: number): void {
    this.nodeCount += 1;
    if (this.nodeCount > FORMULA_MAX_AST_NODES) {
      throw new FormulaParseFailure({
        code: 'complexity_limit',
        message: `Формула слишком сложная (превышен лимит в ${FORMULA_MAX_AST_NODES} операций).`,
        position: pos,
      });
    }
    if (depth > FORMULA_MAX_DEPTH) {
      throw new FormulaParseFailure({
        code: 'complexity_limit',
        message: `Слишком глубокая вложенность скобок или операций в формуле (максимум ${FORMULA_MAX_DEPTH}).`,
        position: pos,
      });
    }
  }

  parse(): FormulaAstNode {
    const ast = this.parseAdd(1);
    const trailing = this.peek();
    if (trailing.kind !== 'eof') {
      if (trailing.kind === 'rparen') {
        throw new FormulaParseFailure({
          code: 'unmatched_paren',
          message: `Лишняя закрывающая скобка «)» на позиции ${trailing.pos}.`,
          position: trailing.pos,
        });
      }
      if (trailing.kind === 'comma') {
        throw new FormulaParseFailure({
          code: 'unexpected_token',
          message: `Неожиданная запятая на позиции ${trailing.pos} (для дробных чисел используйте точку «.»).`,
          position: trailing.pos,
        });
      }
      throw new FormulaParseFailure({
        code: 'unexpected_token',
        message: `Неожиданный элемент «${trailing.text}» на позиции ${trailing.pos} (возможно, пропущен оператор «*»).`,
        position: trailing.pos,
      });
    }
    return ast;
  }

  private parseAdd(depth: number): FormulaAstNode {
    let left = this.parseMul(depth);
    while (this.peek().kind === 'plus' || this.peek().kind === 'minus') {
      const opToken = this.consume();
      const op: FormulaBinaryOp = opToken.kind === 'plus' ? '+' : '-';
      const right = this.parseMul(depth + 1);
      this.recordNode(depth, opToken.pos);
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseMul(depth: number): FormulaAstNode {
    let left = this.parseUnary(depth);
    while (this.peek().kind === 'star' || this.peek().kind === 'slash') {
      const opToken = this.consume();
      const op: FormulaBinaryOp = opToken.kind === 'star' ? '*' : '/';
      const right = this.parseUnary(depth + 1);
      this.recordNode(depth, opToken.pos);
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseUnary(depth: number): FormulaAstNode {
    const token = this.peek();
    if (token.kind === 'minus' || token.kind === 'plus') {
      this.consume();
      const op: FormulaUnaryOp = token.kind === 'minus' ? '-' : '+';
      const operand = this.parseUnary(depth + 1);
      this.recordNode(depth, token.pos);
      return { kind: 'unary', op, operand };
    }
    return this.parsePower(depth);
  }

  private parsePower(depth: number): FormulaAstNode {
    const base = this.parsePrimary(depth);
    if (this.peek().kind === 'caret') {
      const opToken = this.consume();
      // Right-associative; unary exponent like 2^-3 is supported, while -2^2 parses as -(2^2)
      const exponent = this.parseUnary(depth + 1);
      this.recordNode(depth, opToken.pos);
      return { kind: 'binary', op: '^', left: base, right: exponent };
    }
    return base;
  }

  private parsePrimary(depth: number): FormulaAstNode {
    const token = this.peek();

    if (token.kind === 'number') {
      this.consume();
      this.recordNode(depth, token.pos);
      return { kind: 'number', value: token.numValue! };
    }

    if (token.kind === 'ident') {
      this.consume();
      // Function call: ident(...)
      if (this.peek().kind === 'lparen') {
        return this.parseFunctionCall(token, depth);
      }

      if (FUNCTION_NAME_SET.has(token.text)) {
        throw new FormulaParseFailure({
          code: 'unexpected_token',
          message: `Функция «${token.text}» на позиции ${token.pos} должна вызываться со скобками, например: ${token.text}(x).`,
          position: token.pos,
        });
      }

      if (!isBuiltinFormulaIdentifier(token.text) && !this.allowedLocals.has(token.text)) {
        throw new FormulaParseFailure({
          code: 'unknown_identifier',
          message: `Неизвестная переменная или датчик «${token.text}» на позиции ${token.pos}. Доступны датчики (h, v, m, m_fuel, F, u, t), константы паспорта (F_max, m_0, m_dry, g, k, ...), память (mem1..mem4) и объявленные локальные переменные.`,
          position: token.pos,
        });
      }

      this.recordNode(depth, token.pos);
      return { kind: 'identifier', name: token.text };
    }

    if (token.kind === 'lparen') {
      const openToken = this.consume();
      if (this.peek().kind === 'rparen') {
        throw new FormulaParseFailure({
          code: 'expected_operand',
          message: `Пустые скобки «()» на позиции ${openToken.pos}.`,
          position: openToken.pos,
        });
      }
      const inner = this.parseAdd(depth + 1);
      if (this.peek().kind !== 'rparen') {
        const next = this.peek();
        if (next.kind === 'eof') {
          throw new FormulaParseFailure({
            code: 'unmatched_paren',
            message: `Незакрытая открывающая скобка «(» на позиции ${openToken.pos}.`,
            position: openToken.pos,
          });
        }
        if (next.kind === 'comma') {
          throw new FormulaParseFailure({
            code: 'unexpected_token',
            message: `Неожиданная запятая на позиции ${next.pos} (для дробных чисел используйте точку «.»).`,
            position: next.pos,
          });
        }
        throw new FormulaParseFailure({
          code: 'unexpected_token',
          message: `Неожиданный элемент «${next.text}» на позиции ${next.pos} (возможно, пропущен оператор «*» или закрывающая скобка «)»).`,
          position: next.pos,
        });
      }
      this.consume(); // ')'
      return inner;
    }

    if (token.kind === 'rparen') {
      throw new FormulaParseFailure({
        code: 'unmatched_paren',
        message: `Лишняя закрывающая скобка «)» на позиции ${token.pos}.`,
        position: token.pos,
      });
    }

    if (token.kind === 'eof') {
      throw new FormulaParseFailure({
        code: 'expected_operand',
        message: `Незавершённая формула: ожидалось число, переменная или выражение в скобках на позиции ${token.pos}.`,
        position: token.pos,
      });
    }

    throw new FormulaParseFailure({
      code: 'expected_operand',
      message: `Ожидалось число, переменная или «(» вместо «${token.text}» на позиции ${token.pos}.`,
      position: token.pos,
    });
  }

  private parseFunctionCall(nameToken: Token, depth: number): FormulaAstNode {
    const openParen = this.consume(); // '('
    if (!FUNCTION_NAME_SET.has(nameToken.text)) {
      throw new FormulaParseFailure({
        code: 'unknown_function',
        message: `Неизвестная функция «${nameToken.text}» на позиции ${nameToken.pos}. Доступны: ${FORMULA_FUNCTIONS.join(', ')}.`,
        position: nameToken.pos,
      });
    }

    const callee = nameToken.text as FormulaFunctionName;
    const args: FormulaAstNode[] = [];

    if (this.peek().kind === 'rparen') {
      this.consume();
    } else {
      while (true) {
        args.push(this.parseAdd(depth + 1));
        if (this.peek().kind === 'comma') {
          this.consume();
          continue;
        }
        if (this.peek().kind === 'rparen') {
          this.consume();
          break;
        }
        const unexpected = this.peek();
        if (unexpected.kind === 'eof') {
          throw new FormulaParseFailure({
            code: 'unmatched_paren',
            message: `Незакрытая скобка вызова функции «${callee}(» на позиции ${openParen.pos}.`,
            position: openParen.pos,
          });
        }
        throw new FormulaParseFailure({
          code: 'unexpected_token',
          message: `Ожидалась запятая «,» или закрывающая скобка «)» вместо «${unexpected.text}» на позиции ${unexpected.pos}.`,
          position: unexpected.pos,
        });
      }
    }

    if (callee === 'min' || callee === 'max') {
      if (args.length < 2) {
        throw new FormulaParseFailure({
          code: 'invalid_arity',
          message: `Функция «${callee}» требует не менее 2 аргументов (передано: ${args.length}).`,
          position: nameToken.pos,
        });
      }
    } else if (args.length !== 1) {
      throw new FormulaParseFailure({
        code: 'invalid_arity',
        message: `Функция «${callee}» принимает ровно 1 аргумент (передано: ${args.length}).`,
        position: nameToken.pos,
      });
    }

    this.recordNode(depth, nameToken.pos);
    return { kind: 'call', callee, args };
  }
}

export function validateFormula(
  expression: string,
  options: FormulaValidationOptions = {},
): FormulaParseResult {
  if (typeof expression !== 'string') {
    return {
      valid: false,
      error: {
        code: 'empty_formula',
        message: 'Формула должна быть строкой.',
      },
    };
  }

  const maxLength = options.maxLength ?? FORMULA_MAX_LENGTH;
  if (expression.length > maxLength) {
    return {
      valid: false,
      error: {
        code: 'formula_too_long',
        message: `Формула слишком длинная (${expression.length} из ${maxLength} символов).`,
      },
    };
  }

  if (expression.trim().length === 0) {
    return {
      valid: false,
      error: {
        code: 'empty_formula',
        message: 'Введите математическую формулу (поле не может быть пустым).',
      },
    };
  }

  const tokenized = tokenizeFormula(expression);
  if (!tokenized.ok) {
    return { valid: false, error: tokenized.error };
  }

  const allowedLocals: ReadonlySet<string> = options.allowedLocals
    ? options.allowedLocals instanceof Set
      ? options.allowedLocals
      : new Set(options.allowedLocals)
    : new Set();

  try {
    const parser = new FormulaParser(tokenized.tokens, allowedLocals);
    const ast = parser.parse();
    return { valid: true, ast };
  } catch (err) {
    if (err instanceof FormulaParseFailure) {
      return { valid: false, error: err.validationError };
    }
    throw err;
  }
}

function evalNode(
  node: FormulaAstNode,
  variables: Readonly<Record<string, number>>,
  warnings: FormulaEvalWarning[],
): number {
  switch (node.kind) {
    case 'number':
      return node.value;
    case 'identifier': {
      const value = variables[node.name];
      return typeof value === 'number' && Number.isFinite(value) ? value : 0;
    }
    case 'unary': {
      const v = evalNode(node.operand, variables, warnings);
      return node.op === '-' ? -v : v;
    }
    case 'binary': {
      const left = evalNode(node.left, variables, warnings);
      const right = evalNode(node.right, variables, warnings);
      let result: number;
      switch (node.op) {
        case '+':
          result = left + right;
          break;
        case '-':
          result = left - right;
          break;
        case '*':
          result = left * right;
          break;
        case '/':
          if (right === 0) {
            warnings.push({
              code: 'division_by_zero',
              message: 'Деление на ноль в Блоке формулы (подставлено значение 0).',
            });
            return 0;
          }
          result = left / right;
          break;
        case '^':
          if (left === 0 && right < 0) {
            warnings.push({
              code: 'division_by_zero',
              message: 'Возведение нуля в отрицательную степень в Блоке формулы (подставлено значение 0).',
            });
            return 0;
          }
          if (left < 0 && !Number.isInteger(right)) {
            warnings.push({
              code: 'domain_error',
              message:
                'Возведение отрицательного числа в дробную степень в Блоке формулы (подставлено значение 0).',
            });
            return 0;
          }
          result = Math.pow(left, right);
          break;
      }
      if (!Number.isFinite(result)) {
        warnings.push({
          code: 'non_finite_result',
          message: 'Переполнение при вычислении Блока формулы (подставлено значение 0).',
        });
        return 0;
      }
      return result;
    }
    case 'call': {
      const evaluatedArgs = node.args.map((arg) => evalNode(arg, variables, warnings));
      switch (node.callee) {
        case 'sqrt': {
          const x = evaluatedArgs[0]!;
          if (x < 0) {
            warnings.push({
              code: 'domain_error',
              message: 'Квадратный корень из отрицательного числа в Блоке формулы (подставлено значение 0).',
            });
            return 0;
          }
          return Math.sqrt(x);
        }
        case 'ln': {
          const x = evaluatedArgs[0]!;
          if (x <= 0) {
            warnings.push({
              code: 'domain_error',
              message:
                'Логарифм ln от неположительного числа в Блоке формулы (подставлено значение 0).',
            });
            return 0;
          }
          return Math.log(x);
        }
        case 'exp': {
          const x = evaluatedArgs[0]!;
          const result = Math.exp(x);
          if (!Number.isFinite(result)) {
            warnings.push({
              code: 'non_finite_result',
              message: 'Переполнение функции exp в Блоке формулы (подставлено значение 0).',
            });
            return 0;
          }
          return result;
        }
        case 'abs':
          return Math.abs(evaluatedArgs[0]!);
        case 'min':
          return Math.min(...evaluatedArgs);
        case 'max':
          return Math.max(...evaluatedArgs);
      }
    }
  }
}

export function evaluateFormulaAst(
  ast: FormulaAstNode,
  variables: Readonly<Record<string, number>>,
): FormulaEvalResult {
  const warnings: FormulaEvalWarning[] = [];
  const value = evalNode(ast, variables, warnings);
  if (!Number.isFinite(value)) {
    warnings.push({
      code: 'non_finite_result',
      message: 'Переполнение при вычислении Блока формулы (подставлено значение 0).',
    });
    return { value: 0, warnings };
  }
  return { value, warnings };
}

export function evaluateFormula(
  expression: string,
  variables: Readonly<Record<string, number>>,
  options?: FormulaValidationOptions,
): FormulaEvalResult {
  const allowedLocals = options?.allowedLocals ?? Object.keys(variables);
  const parsed = validateFormula(expression, { ...options, allowedLocals });
  if (!parsed.valid) {
    throw new Error(parsed.error.message);
  }
  return evaluateFormulaAst(parsed.ast, variables);
}
