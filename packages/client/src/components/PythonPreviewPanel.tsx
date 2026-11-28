import { useMemo, type ReactNode } from 'react';
import { generatePythonPreview, type AutopilotProgram } from '@moonlander/shared';

interface PythonPreviewPanelProps {
  readonly program: AutopilotProgram;
  readonly programValid: boolean;
  readonly onCollapse: () => void;
}

const PYTHON_KEYWORDS = new Set([
  'import',
  'def',
  'if',
  'elif',
  'else',
  'and',
  'or',
  'not',
  'return',
  'pass',
]);

const PYTHON_BUILTINS = new Set(['min', 'max', 'abs', 'math']);

const TOKEN_PATTERN =
  /(#.*$)|("[^"]*")|(\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

function highlightPythonLine(line: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  TOKEN_PATTERN.lastIndex = 0;

  while ((match = TOKEN_PATTERN.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }

    const [full, comment, str, num, ident] = match;
    const key = `${match.index}-${full}`;

    if (comment) {
      parts.push(
        <span key={key} className="py-comment">
          {comment}
        </span>,
      );
    } else if (str) {
      parts.push(
        <span key={key} className="py-str">
          {str}
        </span>,
      );
    } else if (num) {
      parts.push(
        <span key={key} className="py-num">
          {num}
        </span>,
      );
    } else if (ident) {
      if (PYTHON_KEYWORDS.has(ident)) {
        parts.push(
          <span key={key} className="py-kw">
            {ident}
          </span>,
        );
      } else if (PYTHON_BUILTINS.has(ident)) {
        parts.push(
          <span key={key} className="py-fn">
            {ident}
          </span>,
        );
      } else {
        parts.push(ident);
      }
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }

  return parts.length > 0 ? parts : [' '];
}

export function PythonPreviewPanel({
  program,
  programValid,
  onCollapse,
}: PythonPreviewPanelProps) {
  const pythonCode = useMemo(() => generatePythonPreview(program), [program]);
  const lines = useMemo(() => pythonCode.split('\n'), [pythonCode]);

  return (
    <aside
      className="python-preview-panel"
      aria-label="Как это выглядит на Python (только для чтения)"
    >
      <div className="python-preview-header">
        <div className="python-preview-title-row">
          <h2 className="python-preview-title">Как это выглядит на Python</h2>
          <span className="python-readonly-badge">только чтение</span>
        </div>
        <button
          type="button"
          className="btn btn--secondary btn--small"
          onClick={onCollapse}
          title="Свернуть панель предпросмотра Python"
        >
          Свернуть
        </button>
      </div>

      {!programValid && (
        <div className="python-preview-notice" role="status">
          В блоках или формулах есть ошибки — код обновится сразу после исправления.
        </div>
      )}

      <div className="python-preview-body">
        <pre
          className="python-preview-code"
          tabIndex={0}
          aria-readonly="true"
          aria-label="Эквивалентный код Автопилота на языке Python"
        >
          <code>
            {lines.map((line, index) => (
              <div key={index} className="py-line">
                <span className="py-line-num" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="py-line-content">{highlightPythonLine(line)}</span>
              </div>
            ))}
          </code>
        </pre>
      </div>

      <p className="python-preview-footer">
        <code>state</code> — датчики · <code>craft</code> — паспорт аппарата · <code>mem</code> —
        межшаговая память (<code>mem1</code>–<code>mem4</code>).
      </p>
    </aside>
  );
}
