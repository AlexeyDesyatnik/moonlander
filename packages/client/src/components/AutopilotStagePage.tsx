import { useCallback, useState } from 'react';
import {
  AUTOPILOT_MAX_DEPTH,
  AUTOPILOT_MAX_NODES,
  AUTOPILOT_PROGRAM_VERSION,
  LEAGUE_DESCRIPTORS,
  type AutopilotProgram,
  type CraftConfig,
  type League,
  type MissionProgression,
  type MissionStage,
} from '@moonlander/shared';
import {
  createStarterScaffoldProgram,
  loadAutopilotDraft,
  saveAutopilotDraft,
} from '../autopilot/draftStorage.js';
import {
  programToBlocklyState,
  type BlocklyWorkspaceState,
  type WorkspaceExtractionResult,
} from '../autopilot/serializer.js';
import { AutopilotBlockEditor } from './AutopilotBlockEditor.js';
import { CraftPassportCard } from './CraftPassportCard.js';
import { LeagueTopbarSwitch } from './LeagueSwitcher.js';
import { MissionStageBar } from './MissionStageBar.js';
import { ProvingGroundPanel } from './ProvingGroundPanel.js';
import { PythonPreviewPanel } from './PythonPreviewPanel.js';

interface AutopilotStagePageProps {
  readonly craft: CraftConfig;
  readonly progression: MissionProgression;
  readonly onSelectLeague: (league: League) => void;
  readonly onSelectStage: (stage: MissionStage) => void;
  readonly onExitToHome: () => void;
}

const EMPTY_PROGRAM: AutopilotProgram = {
  version: AUTOPILOT_PROGRAM_VERSION,
  statements: [],
};

function formatSavedTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function AutopilotStagePage({
  craft,
  progression,
  onSelectLeague,
  onSelectStage,
  onExitToHome,
}: AutopilotStagePageProps) {
  const [initialDraft] = useState(() => loadAutopilotDraft(craft.league));
  const [editorState, setEditorState] = useState<BlocklyWorkspaceState>(
    () => initialDraft.blocklyState,
  );
  const [editorVersion, setEditorVersion] = useState<number>(0);
  const [extraction, setExtraction] = useState<WorkspaceExtractionResult>(() => ({
    program: initialDraft.program,
    valid: true,
    errors: [],
    stats: { nodeCount: 0, maxDepth: 0 },
  }));
  const [programRevision, setProgramRevision] = useState<number>(0);
  const [isDraftSaved, setIsDraftSaved] = useState<boolean>(() => initialDraft.isPersisted);
  const [lastSavedAt, setLastSavedAt] = useState<string>(() =>
    initialDraft.isPersisted ? formatSavedTime(initialDraft.updatedAtIso) : '',
  );
  const [showPassport, setShowPassport] = useState<boolean>(false);
  const [showPythonPreview, setShowPythonPreview] = useState<boolean>(false);

  const handleWorkspaceChange = useCallback(
    (
      nextExtraction: WorkspaceExtractionResult,
      blocklyState: BlocklyWorkspaceState,
      isUserEdit: boolean,
    ) => {
      setExtraction(nextExtraction);
      if (isUserEdit) {
        const saved = saveAutopilotDraft(craft.league, nextExtraction.program, blocklyState);
        setIsDraftSaved(true);
        setLastSavedAt(formatSavedTime(saved.updatedAtIso));
        setProgramRevision((rev) => rev + 1);
      }
    },
    [craft.league],
  );

  const applyProgramTemplate = useCallback(
    (template: AutopilotProgram) => {
      const nextBlocklyState = programToBlocklyState(template);
      const saved = saveAutopilotDraft(craft.league, template, nextBlocklyState);
      setEditorState(nextBlocklyState);
      setEditorVersion((v) => v + 1);
      setIsDraftSaved(true);
      setLastSavedAt(formatSavedTime(saved.updatedAtIso));
      setProgramRevision((rev) => rev + 1);
    },
    [craft.league],
  );

  const handleResetToStarter = useCallback(
    () => applyProgramTemplate(createStarterScaffoldProgram()),
    [applyProgramTemplate],
  );

  const handleClearWorkspace = useCallback(
    () => applyProgramTemplate(EMPTY_PROGRAM),
    [applyProgramTemplate],
  );

  const leagueName = LEAGUE_DESCRIPTORS[craft.league].name;
  const nodesOverLimit = extraction.stats.nodeCount > AUTOPILOT_MAX_NODES;
  const depthOverLimit = extraction.stats.maxDepth > AUTOPILOT_MAX_DEPTH;

  return (
    <div className="flight-shell autopilot-shell">
      <header className="topbar">
        <div className="topbar-left">
          <span className="topbar-title">Moonlander</span>
          <span className="badge badge--cyan">Свободный полёт</span>
          <LeagueTopbarSwitch selectedLeague={craft.league} onSelectLeague={onSelectLeague} />
          <span className="badge badge--green">Бортовой отклик: 0.0 с</span>
        </div>
        <MissionStageBar progression={progression} onSelectStage={onSelectStage} />
        <div className="topbar-actions">
          <button
            type="button"
            className={`btn btn--small ${showPassport ? 'btn--cyan' : 'btn--secondary'}`}
            onClick={() => setShowPassport((prev) => !prev)}
            aria-expanded={showPassport}
          >
            {showPassport ? 'Скрыть паспорт' : 'Паспорт аппарата'}
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--small"
            onClick={onExitToHome}
          >
            На главную
          </button>
        </div>
      </header>

      <main className="autopilot-workspace">
        <section
          className="panel panel--grow constructor-panel"
          aria-label="Конструктор автопилота"
        >
          <div className="constructor-header">
            <div className="constructor-title-group">
              <h1 className="panel-title">Конструктор автопилота</h1>
              <span
                className={`constructor-stat-pill ${
                  nodesOverLimit || depthOverLimit ? 'constructor-stat-pill--error' : ''
                }`}
                title="Лимиты сложности дерева программы на один Шаг симуляции"
              >
                Узлов: {extraction.stats.nodeCount}/{AUTOPILOT_MAX_NODES} · Глубина:{' '}
                {extraction.stats.maxDepth}/{AUTOPILOT_MAX_DEPTH}
              </span>
              <span className="constructor-save-pill" role="status">
                {isDraftSaved
                  ? `Черновик «${leagueName}» сохранён${lastSavedAt ? ` · ${lastSavedAt}` : ''}`
                  : `Стартовый шаблон · ${leagueName}`}
              </span>
            </div>
            <div className="constructor-actions">
              <button
                type="button"
                className={`btn btn--small ${showPythonPreview ? 'btn--cyan' : 'btn--secondary'}`}
                onClick={() => setShowPythonPreview((prev) => !prev)}
                aria-expanded={showPythonPreview}
                title="Показать или скрыть предпросмотр эквивалентного кода на Python (только чтение)"
              >
                {showPythonPreview ? 'Скрыть Python' : 'Как это выглядит на Python'}
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--small"
                onClick={handleResetToStarter}
                title="Загрузить стартовый шаблон Автопилота для текущей Лиги"
              >
                Базовый шаблон
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--small"
                onClick={handleClearWorkspace}
                title="Очистить рабочую область конструктора"
              >
                Очистить
              </button>
            </div>
          </div>

          <div className="formula-cheatsheet" aria-label="Справка по Блоку формулы">
            <span className="formula-cheatsheet-tag">ƒ Формулы:</span>
            <span>
              <code>+ − * / ^</code>, <code>sqrt</code>, <code>ln</code>, <code>exp</code>,{' '}
              <code>abs</code>, <code>min</code>, <code>max</code> · Датчики:{' '}
              <code>h, v, m, m_fuel, F, u, t</code> · Паспорт:{' '}
              <code>F_max, m_0, m_dry, m_fuel_0, g, v_max, m_res, k, u_min, dF_dt</code> ·
              Память: <code>mem1–mem4</code>
            </span>
          </div>

          {extraction.errors.length > 0 && (
            <div className="constructor-errors" role="alert">
              {extraction.errors.map((err, idx) => (
                <div key={`${idx}-${err}`}>⚠ {err}</div>
              ))}
            </div>
          )}

          <div
            className={`constructor-body ${showPythonPreview ? 'constructor-body--with-python' : ''}`}
          >
            <div className="constructor-canvas-wrap">
              <AutopilotBlockEditor
                key={`${craft.league}-${editorVersion}`}
                initialBlocklyState={editorState}
                onWorkspaceChange={handleWorkspaceChange}
              />
            </div>

            {showPythonPreview && (
              <PythonPreviewPanel
                program={extraction.program}
                programValid={extraction.valid}
                onCollapse={() => setShowPythonPreview(false)}
              />
            )}
          </div>
        </section>

        <div className="autopilot-right-col">
          {showPassport && (
            <div className="autopilot-passport-drawer">
              <CraftPassportCard craft={craft} />
            </div>
          )}

          <ProvingGroundPanel
            craft={craft}
            program={extraction.program}
            programValid={extraction.valid}
            programRevision={programRevision}
          />
        </div>
      </main>
    </div>
  );
}
