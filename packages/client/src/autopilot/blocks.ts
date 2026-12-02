import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as Ru from 'blockly/msg/ru';
import {
  AUTOPILOT_MEMORY_SLOTS,
  type ArithmeticOperator,
  type AutopilotConstantId,
  type AutopilotMemorySlot,
  type AutopilotSensorId,
  type ComparisonOperator,
  type LogicalOperator,
} from '@moonlander/shared';
import type { CanvasTheme } from '../utils/canvas.js';

export interface OptionMeta<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly description: string;
}

export const SENSOR_OPTIONS: readonly OptionMeta<AutopilotSensorId>[] = [
  { id: 'altitude', label: 'h (м)', description: 'Высота h (м)' },
  { id: 'descent_speed', label: 'v (м/с)', description: 'Скорость спуска v (м/с)' },
  { id: 'fuel', label: 'm_fuel (кг)', description: 'Остаток топлива m_fuel (кг)' },
  { id: 'current_mass', label: 'm (кг)', description: 'Текущая масса m (кг)' },
  { id: 'actual_thrust', label: 'F (Н)', description: 'Фактическая тяга F (Н)' },
  { id: 'actual_throttle', label: 'u (%)', description: 'Уровень тяги u (%)' },
  { id: 'time', label: 't (с)', description: 'Время полёта t (с)' },
];

export const CONSTANT_OPTIONS: readonly OptionMeta<AutopilotConstantId>[] = [
  { id: 'max_thrust', label: 'F_max (Н)', description: 'Максимальная тяга F_max (Н)' },
  { id: 'start_mass', label: 'm_0 (кг)', description: 'Полная стартовая масса m_0 (кг)' },
  { id: 'dry_mass', label: 'm_dry (кг)', description: 'Сухая масса m_dry (кг)' },
  { id: 'initial_fuel', label: 'm_fuel_0 (кг)', description: 'Начальный запас топлива m_fuel_0 (кг)' },
  { id: 'gravity', label: 'g (м/с²)', description: 'Ускорение свободного падения Луны g (м/с²)' },
  {
    id: 'soft_landing_max_speed',
    label: 'v_max (м/с)',
    description: 'Порог мягкой посадки v_max (м/с)',
  },
  { id: 'return_reserve_fuel', label: 'm_res (кг)', description: 'Резерв возврата m_res (кг)' },
  {
    id: 'specific_fuel_consumption',
    label: 'k (кг/(Н·с))',
    description: 'Удельный расход топлива k (кг/(Н·с))',
  },
  {
    id: 'min_throttle_percent',
    label: 'u_min (%)',
    description: 'Минимальный порог дросселирования u_min (%)',
  },
  {
    id: 'max_thrust_rate',
    label: 'dF/dt (Н/с)',
    description: 'Скорость изменения тяги dF/dt (в формуле: dF_dt; 0 при мгновенном отклике)',
  },
];

export const MEMORY_OPTIONS: readonly OptionMeta<AutopilotMemorySlot>[] =
  AUTOPILOT_MEMORY_SLOTS.map((slot, idx) => ({
    id: slot,
    label: slot,
    description: `Ячейка межшаговой памяти №${idx + 1} (${slot}): обнуляется перед каждым спуском и сохраняет значение между шагами симуляции`,
  }));

const SENSOR_DESC_BY_ID: Readonly<Record<string, string>> = Object.fromEntries(
  SENSOR_OPTIONS.map((opt) => [opt.id, opt.description]),
);

const CONSTANT_DESC_BY_ID: Readonly<Record<string, string>> = Object.fromEntries(
  CONSTANT_OPTIONS.map((opt) => [opt.id, opt.description]),
);

const MEMORY_DESC_BY_ID: Readonly<Record<string, string>> = Object.fromEntries(
  MEMORY_OPTIONS.map((opt) => [opt.id, opt.description]),
);

export const COMPARE_OPTIONS: ReadonlyArray<readonly [string, ComparisonOperator]> = [
  ['<', 'lt'],
  ['≤', 'lte'],
  ['>', 'gt'],
  ['≥', 'gte'],
  ['=', 'eq'],
  ['≠', 'neq'],
];

export const LOGICAL_OPTIONS: ReadonlyArray<readonly [string, LogicalOperator]> = [
  ['И', 'and'],
  ['ИЛИ', 'or'],
];

export const ARITHMETIC_OPTIONS: ReadonlyArray<readonly [string, ArithmeticOperator]> = [
  ['+', 'add'],
  ['−', 'sub'],
  ['×', 'mul'],
  ['÷', 'div'],
];

let blocksRegistered = false;

const numberFieldHintListeners = new WeakMap<
  Blockly.Workspace,
  (hint: string | null) => void
>();

export function registerNumberFieldHintListener(
  workspace: Blockly.Workspace,
  listener: (hint: string | null) => void,
): () => void {
  numberFieldHintListeners.set(workspace, listener);
  return () => {
    if (numberFieldHintListeners.get(workspace) === listener) {
      numberFieldHintListeners.delete(workspace);
    }
  };
}

function notifyNumberFieldHint(workspace: Blockly.Workspace | null, hint: string | null): void {
  if (!workspace) {
    return;
  }
  numberFieldHintListeners.get(workspace)?.(hint);
}

function formatInvalidNumberHint(raw: string): string {
  if (raw.length === 0) {
    return 'Числовой блок не может быть пустым — введите число (например: 0, 10, 2.5).';
  }
  if (raw.includes(',')) {
    return `«${raw}» не распознано как число: для дробных чисел используйте точку «.» вместо запятой.`;
  }
  if (/[A-Za-zА-Яа-яЁё_]/.test(raw)) {
    return `«${raw}» нельзя ввести в числовой блок (он принимает только числа). Чтобы подставить датчик (h, v, m...) или выражение, перетащите блок из «Датчики» или «ƒ Блок формулы» (раздел «Формулы и арифметика»).`;
  }
  return `«${raw}» не является корректным числом.`;
}

class MoonlanderNumberField extends Blockly.FieldNumber {
  static override fromJson(options: Blockly.FieldNumberFromJsonConfig): MoonlanderNumberField {
    return new MoonlanderNumberField(
      options.value,
      options.min,
      options.max,
      options.precision,
      undefined,
      options,
    );
  }

  protected override doValueInvalid_(invalidValue: unknown, fireChangeEvent?: boolean): void {
    super.doValueInvalid_(invalidValue, fireChangeEvent);
    if (this.isBeingEdited_) {
      notifyNumberFieldHint(this.workspace_, formatInvalidNumberHint(String(invalidValue ?? '').trim()));
    }
  }

  protected override doValueUpdate_(newValue: number): void {
    super.doValueUpdate_(newValue);
    notifyNumberFieldHint(this.workspace_, null);
  }

  protected override widgetDispose_(): void {
    super.widgetDispose_();
    notifyNumberFieldHint(this.workspace_, null);
  }
}

export function createMoonlanderBlocklyTheme(theme: CanvasTheme): Blockly.Theme {
  const blockStyle = (fill: string, secondary: string, outline: string) => ({
    colourPrimary: fill,
    colourSecondary: secondary || theme.bgSurface,
    colourTertiary: outline,
  });
  return Blockly.Theme.defineTheme('moonlander', {
    name: 'moonlander',
    base: Blockly.Themes.Classic,
    blockStyles: {
      control_blocks: blockStyle(
        theme.blocklyControlFill || theme.bgSurfaceHover,
        theme.blocklyControlSecondary,
        theme.accentAmber,
      ),
      logic_blocks: blockStyle(
        theme.blocklyLogicFill || theme.bgSurfaceHover,
        theme.blocklyLogicSecondary,
        theme.blocklyLogicBorder || theme.textMuted,
      ),
      sensor_blocks: blockStyle(
        theme.blocklyTelemetryFill || theme.bgSurface,
        theme.blocklyTelemetrySecondary,
        theme.accentTelemetry,
      ),
      constant_blocks: blockStyle(
        theme.blocklyConstantFill || theme.bgConsole,
        theme.blocklyConstantSecondary,
        theme.blocklyConstantBorder || theme.textMuted,
      ),
      math_blocks: blockStyle(
        theme.blocklyMathFill || theme.bgSurface,
        theme.blocklyMathSecondary,
        theme.blocklyMathBorder || theme.accentTelemetry,
      ),
      formula_blocks: blockStyle(
        theme.blocklyFormulaFill || theme.bgSurfaceHover,
        theme.blocklyFormulaSecondary,
        theme.statusOk,
      ),
      variable_blocks: blockStyle(
        theme.blocklyMemoryFill || theme.bgSurfaceHover,
        theme.blocklyMemorySecondary,
        theme.blocklyMemoryBorder || theme.accentAmber,
      ),
      memory_blocks: blockStyle(
        theme.blocklyMemoryFill || theme.bgConsole,
        theme.blocklyMemorySecondary,
        theme.blocklyMemoryBorder || theme.textSecondary,
      ),
    },
    categoryStyles: {
      control_category: { colour: theme.accentAmber },
      logic_category: { colour: theme.blocklyLogicBorder || theme.textMuted },
      sensor_category: { colour: theme.accentTelemetry },
      constant_category: { colour: theme.blocklyConstantBorder || theme.borderStrong },
      math_category: { colour: theme.statusOk },
      variables_category: { colour: theme.blocklyMemoryBorder || theme.textSecondary },
    },
    componentStyles: {
      workspaceBackgroundColour: theme.bgVoid,
      toolboxBackgroundColour: theme.bgConsole,
      toolboxForegroundColour: theme.textPrimary,
      flyoutBackgroundColour: theme.bgSurface,
      flyoutForegroundColour: theme.textPrimary,
      flyoutOpacity: 0.96,
      scrollbarColour: theme.borderStrong,
      scrollbarOpacity: 0.75,
      insertionMarkerColour: theme.accentTelemetry,
      insertionMarkerOpacity: 0.45,
      cursorColour: theme.accentTelemetry,
    },
    fontStyle: {
      family: theme.fontSans,
      weight: '600',
      size: 12,
    },
  });
}

export function ensureMoonlanderBlocksRegistered(): void {
  if (blocksRegistered) {
    return;
  }
  blocksRegistered = true;

  Blockly.setLocale(Ru as unknown as Record<string, string>);
  Blockly.Msg['CONTROLS_IF_MSG_IF'] = 'ЕСЛИ';
  Blockly.Msg['CONTROLS_IF_MSG_ELSEIF'] = 'ИНАЧЕ ЕСЛИ';
  Blockly.Msg['CONTROLS_IF_MSG_ELSE'] = 'ИНАЧЕ';
  Blockly.Msg['CONTROLS_IF_MSG_THEN'] = 'ТО';
  Blockly.Msg['CONTROLS_IF_IF_TITLE_IF'] = 'ЕСЛИ';
  Blockly.Msg['CONTROLS_IF_ELSEIF_TITLE_ELSEIF'] = 'ИНАЧЕ ЕСЛИ';
  Blockly.Msg['CONTROLS_IF_ELSE_TITLE_ELSE'] = 'ИНАЧЕ';
  Blockly.Msg['CONTROLS_IF_HELPURL'] = '';

  Blockly.fieldRegistry.register('field_ml_number', MoonlanderNumberField);

  Blockly.defineBlocksWithJsonArray([
    {
      type: 'ml_set_throttle',
      message0: 'Установить тягу %1 %%',
      args0: [
        {
          type: 'input_value',
          name: 'VALUE',
          check: 'Number',
        },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: 'Задаёт целевую тягу двигателя на текущем шаге симуляции (зажимается в 0–100%).',
      helpUrl: '',
    },
    {
      type: 'ml_compare',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A', check: 'Number' },
        {
          type: 'field_dropdown',
          name: 'OP',
          options: COMPARE_OPTIONS.map(([label, op]) => [label, op]),
        },
        { type: 'input_value', name: 'B', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Boolean',
      style: 'logic_blocks',
      tooltip: 'Сравнивает два числовых значения.',
      helpUrl: '',
    },
    {
      type: 'ml_logic_op',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A', check: 'Boolean' },
        {
          type: 'field_dropdown',
          name: 'OP',
          options: LOGICAL_OPTIONS.map(([label, op]) => [label, op]),
        },
        { type: 'input_value', name: 'B', check: 'Boolean' },
      ],
      inputsInline: true,
      output: 'Boolean',
      style: 'logic_blocks',
      tooltip: 'Объединяет два логических условия через И / ИЛИ.',
      helpUrl: '',
    },
    {
      type: 'ml_logic_not',
      message0: 'НЕ %1',
      args0: [{ type: 'input_value', name: 'BOOL', check: 'Boolean' }],
      inputsInline: true,
      output: 'Boolean',
      style: 'logic_blocks',
      tooltip: 'Инвертирует логическое условие.',
      helpUrl: '',
    },
    {
      type: 'ml_math_op',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A', check: 'Number' },
        {
          type: 'field_dropdown',
          name: 'OP',
          options: ARITHMETIC_OPTIONS.map(([label, op]) => [label, op]),
        },
        { type: 'input_value', name: 'B', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      style: 'math_blocks',
      tooltip: 'Выполняет базовую арифметическую операцию (+, −, ×, ÷).',
      helpUrl: '',
    },
    {
      type: 'ml_number',
      message0: '%1',
      args0: [
        {
          type: 'field_ml_number',
          name: 'NUM',
          value: 0,
        },
      ],
      output: 'Number',
      style: 'math_blocks',
      tooltip: 'Числовая константа (только числа; для датчиков и выражений используйте «Датчики» или «ƒ Блок формулы»).',
      helpUrl: '',
    },
    {
      type: 'ml_sensor',
      message0: '%1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'SENSOR',
          options: SENSOR_OPTIONS.map((opt) => [opt.label, opt.id]),
        },
      ],
      output: 'Number',
      style: 'sensor_blocks',
      helpUrl: '',
    },
    {
      type: 'ml_constant',
      message0: '%1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'CONSTANT',
          options: CONSTANT_OPTIONS.map((opt) => [opt.label, opt.id]),
        },
      ],
      output: 'Number',
      style: 'constant_blocks',
      helpUrl: '',
    },
    {
      type: 'ml_formula',
      message0: 'ƒ %1',
      args0: [
        {
          type: 'field_input',
          name: 'EXPR',
          text: 'max(0, v - v_max)',
          spellcheck: false,
        },
      ],
      output: 'Number',
      style: 'formula_blocks',
      tooltip:
        'Блок формулы: операторы +, -, *, /, ^, скобки и функции sqrt, ln, exp, abs, min, max. Доступны датчики (h, v, m, m_fuel, F, u, t), паспорт (F_max, m_0, m_dry, m_fuel_0, g, v_max, m_res, k, u_min, dF_dt), локальные переменные и память (mem1..mem4).',
      helpUrl: '',
    },
    {
      type: 'ml_set_local',
      message0: 'Пусть %1 = %2',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'a_brake',
          spellcheck: false,
        },
        {
          type: 'input_value',
          name: 'VALUE',
          check: 'Number',
        },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'variable_blocks',
      tooltip:
        'Сохраняет промежуточный расчёт в локальную переменную текущего шага симуляции (доступна ниже в блоках и в блоке формулы).',
      helpUrl: '',
    },
    {
      type: 'ml_get_local',
      message0: 'Перем. %1',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'a_brake',
          spellcheck: false,
        },
      ],
      output: 'Number',
      style: 'variable_blocks',
      tooltip: 'Читает значение локальной переменной текущего шага симуляции.',
      helpUrl: '',
    },
    {
      type: 'ml_set_memory',
      message0: 'Память %1 = %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'SLOT',
          options: MEMORY_OPTIONS.map((opt) => [opt.label, opt.id]),
        },
        {
          type: 'input_value',
          name: 'VALUE',
          check: 'Number',
        },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'memory_blocks',
      helpUrl: '',
    },
    {
      type: 'ml_get_memory',
      message0: 'Память %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'SLOT',
          options: MEMORY_OPTIONS.map((opt) => [opt.label, opt.id]),
        },
      ],
      output: 'Number',
      style: 'memory_blocks',
      helpUrl: '',
    },
  ]);

  const sensorDef = Blockly.Blocks['ml_sensor'];
  if (sensorDef) {
    const origInit = sensorDef.init;
    sensorDef.init = function initSensorTooltip(this: Blockly.Block) {
      origInit.call(this);
      this.setTooltip(() => {
        const id = String(this.getFieldValue('SENSOR'));
        return `Датчик: ${SENSOR_DESC_BY_ID[id] ?? id}`;
      });
    };
  }

  const constantDef = Blockly.Blocks['ml_constant'];
  if (constantDef) {
    const origInit = constantDef.init;
    constantDef.init = function initConstantTooltip(this: Blockly.Block) {
      origInit.call(this);
      this.setTooltip(() => {
        const id = String(this.getFieldValue('CONSTANT'));
        return `Паспорт аппарата: ${CONSTANT_DESC_BY_ID[id] ?? id}`;
      });
    };
  }

  for (const blockType of ['ml_set_memory', 'ml_get_memory'] as const) {
    const memDef = Blockly.Blocks[blockType];
    if (memDef) {
      const origInit = memDef.init;
      memDef.init = function initMemoryTooltip(this: Blockly.Block) {
        origInit.call(this);
        this.setTooltip(() => {
          const slot = String(this.getFieldValue('SLOT'));
          return MEMORY_DESC_BY_ID[slot] ?? slot;
        });
      };
    }
  }
}

function numberShadow(value: number) {
  return {
    shadow: {
      type: 'ml_number',
      fields: { NUM: value },
    },
  };
}

function formulaShadow(expression: string) {
  return {
    shadow: {
      type: 'ml_formula',
      fields: { EXPR: expression },
    },
  };
}

export const MOONLANDER_TOOLBOX: Blockly.utils.toolbox.ToolboxDefinition = {
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category',
      name: 'Управление',
      categorystyle: 'control_category',
      contents: [
        {
          kind: 'block',
          type: 'ml_set_throttle',
          inputs: { VALUE: numberShadow(100) },
        },
        {
          kind: 'block',
          type: 'ml_set_throttle',
          inputs: { VALUE: numberShadow(0) },
        },
      ],
    },
    {
      kind: 'category',
      name: 'Условия и логика',
      categorystyle: 'logic_category',
      contents: [
        {
          kind: 'block',
          type: 'controls_if',
        },
        {
          kind: 'block',
          type: 'controls_if',
          extraState: { hasElse: true },
        },
        {
          kind: 'block',
          type: 'controls_if',
          extraState: { elseIfCount: 1, hasElse: true },
        },
        {
          kind: 'block',
          type: 'ml_compare',
          fields: { OP: 'gt' },
          inputs: {
            A: { block: { type: 'ml_sensor', fields: { SENSOR: 'descent_speed' } } },
            B: numberShadow(5),
          },
        },
        {
          kind: 'block',
          type: 'ml_logic_op',
          fields: { OP: 'and' },
        },
        {
          kind: 'block',
          type: 'ml_logic_op',
          fields: { OP: 'or' },
        },
        {
          kind: 'block',
          type: 'ml_logic_not',
        },
      ],
    },
    {
      kind: 'category',
      name: 'Датчики',
      categorystyle: 'sensor_category',
      contents: SENSOR_OPTIONS.map((sensor) => ({
        kind: 'block',
        type: 'ml_sensor',
        fields: { SENSOR: sensor.id },
      })),
    },
    {
      kind: 'category',
      name: 'Паспорт аппарата',
      categorystyle: 'constant_category',
      contents: CONSTANT_OPTIONS.map((constant) => ({
        kind: 'block',
        type: 'ml_constant',
        fields: { CONSTANT: constant.id },
      })),
    },
    {
      kind: 'category',
      name: 'Формулы и арифметика',
      categorystyle: 'math_category',
      contents: [
        {
          kind: 'block',
          type: 'ml_formula',
          fields: { EXPR: 'max(0, v - v_max)' },
        },
        {
          kind: 'block',
          type: 'ml_number',
          fields: { NUM: 10 },
        },
        ...ARITHMETIC_OPTIONS.map(([, op]) => ({
          kind: 'block',
          type: 'ml_math_op',
          fields: { OP: op },
          inputs: {
            A: numberShadow(1),
            B: numberShadow(1),
          },
        })),
      ],
    },
    {
      kind: 'category',
      name: 'Переменные и память',
      categorystyle: 'variables_category',
      contents: [
        {
          kind: 'block',
          type: 'ml_set_local',
          fields: { NAME: 'a_brake' },
          inputs: {
            VALUE: {
              block: {
                type: 'ml_formula',
                fields: { EXPR: 'F_max / m - g' },
              },
            },
          },
        },
        {
          kind: 'block',
          type: 'ml_get_local',
          fields: { NAME: 'a_brake' },
        },
        {
          kind: 'block',
          type: 'ml_set_memory',
          fields: { SLOT: 'mem1' },
          inputs: { VALUE: formulaShadow('0') },
        },
        {
          kind: 'block',
          type: 'ml_get_memory',
          fields: { SLOT: 'mem1' },
        },
      ],
    },
  ],
};
