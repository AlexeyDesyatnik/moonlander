import { useCallback, useState } from 'react';
import {
  AUTOPILOT_MAX_DEPTH,
  AUTOPILOT_MAX_NODES,
  AUTOPILOT_PROGRAM_VERSION,
  LEAGUE_DESCRIPTORS,
  VICTORY_RANK_LABELS,
  type AutopilotProgram,
  type CraftConfig,
  type League,
  type MissionProgression,
  type MissionStage,
  type TeamLeagueBestResult,
  type TeamTestSeriesSubmissionResponse,
} from '@moonlander/shared';
import {
  formatDraftSavePill,
  resolveDraftSaveStatus,
  type DraftSaveStatus,
} from '../autopilot/draftSaveStatus.js';
import {
  createStarterScaffoldProgram,
  FREE_FLIGHT_DRAFT_SCOPE,
  loadAutopilotDraft,
  saveAutopilotDraft,
  type DraftScope,
} from '../autopilot/draftStorage.js';
import {
  programToBlocklyState,
  type BlocklyWorkspaceState,
  type WorkspaceExtractionResult,
} from '../autopilot/serializer.js';
import { formatClockTime } from '../utils/format.js';
import { AutopilotBlockEditor } from './AutopilotBlockEditor.js';
import { CraftPassportCard } from './CraftPassportCard.js';
import { LeagueTopbarSwitch } from './LeagueSwitcher.js';
import { MissionStageBar } from './MissionStageBar.js';
import { ProvingGroundPanel } from './ProvingGroundPanel.js';
import { TestSeriesResultModal } from './TestSeriesResultModal.js';

interface AutopilotStagePageProps {
  readonly craft: CraftConfig;
  readonly progression: MissionProgression;
  readonly onSelectLeague: (league: League) => void;
  readonly onSelectStage: (stage: MissionStage) => void;
  readonly onExitToHome: () => void;
  readonly modeLabel?: string;
  readonly isFreeFlight?: boolean;
  readonly draftScope?: DraftScope;
  readonly syncWarning?: string | null;
  readonly sessionCode?: string;
  readonly bestResult?: TeamLeagueBestResult | null;
  readonly onSubmitTestSeries: (
    league: League,
    program: AutopilotProgram,
  ) => Promise<TeamTestSeriesSubmissionResponse>;
  /** Called after every local draft save so a logged-in Team can mirror it to the server. */
  readonly onDraftSaved?: (
    league: League,
    program: AutopilotProgram,
    blocklyState: BlocklyWorkspaceState,
    localRevision?: string,
  ) => void;
}

const EMPTY_PROGRAM: AutopilotProgram = {
  version: AUTOPILOT_PROGRAM_VERSION,
  statements: [],
};

export function AutopilotStagePage({
  craft,
  progression,
  onSelectLeague,
  onSelectStage,
  onExitToHome,
  modeLabel = 'Свободный полёт',
  isFreeFlight = true,
  draftScope = FREE_FLIGHT_DRAFT_SCOPE,
  syncWarning = null,
  sessionCode,
  bestResult = null,
  onSubmitTestSeries,
  onDraftSaved,
}: AutopilotStagePageProps) {
  const [initialDraft] = useState(() => loadAutopilotDraft(craft.league, draftScope));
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
  const [draftSaveStatus, setDraftSaveStatus] = useState<DraftSaveStatus>(() =>
    initialDraft.isPersisted ? 'saved' : 'starter',
  );
  const [lastSavedAt, setLastSavedAt] = useState<string>(() =>
    initialDraft.isPersisted ? formatClockTime(initialDraft.updatedAtIso) : '',
  );
  const [showPassport, setShowPassport] = useState<boolean>(false);
  const [pendingConfirm, setPendingConfirm] = useState<'clear' | 'starter' | null>(null);
  const [activeInputHint, setActiveInputHint] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submissionModal, setSubmissionModal] =
    useState<TeamTestSeriesSubmissionResponse | null>(null);

  const persistDraft = useCallback(
    (program: AutopilotProgram, blocklyState: BlocklyWorkspaceState) => {
      const saved = saveAutopilotDraft(craft.league, program, blocklyState, draftScope);
      onDraftSaved?.(craft.league, program, blocklyState, saved.localRevision);
      setDraftSaveStatus(resolveDraftSaveStatus(saved.isPersisted));
      setLastSavedAt(saved.isPersisted ? formatClockTime(saved.updatedAtIso) : '');
      setProgramRevision((rev) => rev + 1);
    },
    [craft.league, draftScope, onDraftSaved],
  );

  const handleWorkspaceChange = useCallback(
    (
      nextExtraction: WorkspaceExtractionResult,
      blocklyState: BlocklyWorkspaceState,
      isUserEdit: boolean,
    ) => {
      setExtraction(nextExtraction);
      if (isUserEdit) {
        persistDraft(nextExtraction.program, blocklyState);
      }
    },
    [persistDraft],
  );

  const applyProgramTemplate = useCallback(
    (template: AutopilotProgram) => {
      const nextBlocklyState = programToBlocklyState(template);
      setEditorState(nextBlocklyState);
      setEditorVersion((v) => v + 1);
      persistDraft(template, nextBlocklyState);
    },
    [persistDraft],
  );

  const handleResetToStarter = useCallback(() => {
    setPendingConfirm(null);
    applyProgramTemplate(createStarterScaffoldProgram());
  }, [applyProgramTemplate]);

  const handleClearWorkspace = useCallback(() => {
    setPendingConfirm(null);
    applyProgramTemplate(EMPTY_PROGRAM);
  }, [applyProgramTemplate]);

  const handleSubmitSeries = useCallback(async () => {
    if (!extraction.valid || isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const response = await onSubmitTestSeries(craft.league, extraction.program);
      setSubmissionModal(response);
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : 'Не удалось отправить программу в испытательную серию.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }, [craft.league, extraction.program, extraction.valid, isSubmitting, onSubmitTestSeries]);

  const leagueName = LEAGUE_DESCRIPTORS[craft.league].name;
  const savePill = formatDraftSavePill(draftSaveStatus, leagueName, lastSavedAt);
  const nodesOverLimit = extraction.stats.nodeCount > AUTOPILOT_MAX_NODES;
  const depthOverLimit = extraction.stats.maxDepth > AUTOPILOT_MAX_DEPTH;
  const startMassKg = craft.dryMassKg + craft.initialFuelKg;

  return (
    <div className="flight-shell autopilot-shell">
      <header className="topbar topbar--autopilot">
        <div className="topbar-left">
          <span className="topbar-title">Moonlander</span>
          <span className="topbar-mode-tag">{modeLabel}</span>
          <LeagueTopbarSwitch selectedLeague={craft.league} onSelectLeague={onSelectLeague} />
        </div>
        <MissionStageBar progression={progression} onSelectStage={onSelectStage} />
        <div className="topbar-actions">
          {bestResult && (
            <span
              className={`best-result-pill tabular-nums ${
                bestResult.victoryRank === 'return_to_earth' ? 'best-result-pill--return' : ''
              }`}
              title={`Ваш лучший сохранённый результат: ${VICTORY_RANK_LABELS[bestResult.victoryRank]}`}
            >
              {VICTORY_RANK_LABELS[bestResult.victoryRank]} · {bestResult.efficiencyPercent.toFixed(1)}%
            </span>
          )}
          <button
            type="button"
            className="btn btn--primary btn--small submit-series-btn"
            onClick={() => void handleSubmitSeries()}
            disabled={!extraction.valid || isSubmitting}
            title="Проверить автопилот на 5 скрытых сценариях испытательной серии"
          >
            {isSubmitting ? 'Проверяем…' : 'Сдать в зачёт'}
          </button>
          <button
            type="button"
            className={`btn btn--small ${showPassport ? 'btn--cyan' : 'btn--secondary'}`}
            onClick={() => setShowPassport((prev) => !prev)}
            aria-expanded={showPassport}
          >
            {showPassport ? 'Скрыть паспорт' : 'Паспорт'}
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

      {submitError && (
        <div className="constructor-errors" role="alert">
          <div>⚠ {submitError}</div>
        </div>
      )}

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
                title="Лимиты сложности дерева программы на один шаг симуляции"
              >
                Узлов: {extraction.stats.nodeCount}/{AUTOPILOT_MAX_NODES} · Глубина:{' '}
                {extraction.stats.maxDepth}/{AUTOPILOT_MAX_DEPTH}
              </span>
              <span
                className={`constructor-save-pill ${
                  savePill.isError ? 'constructor-save-pill--error' : ''
                }`}
                role="status"
              >
                {savePill.text}
              </span>
            </div>
            <div className="constructor-actions">
              {pendingConfirm ? (
                <div className="inline-confirm" role="group" aria-label="Подтверждение действия">
                  <span className="inline-confirm-text">
                    {pendingConfirm === 'clear' ? 'Точно очистить?' : 'Заменить шаблоном?'}
                  </span>
                  <button
                    type="button"
                    className="btn btn--danger btn--small"
                    onClick={pendingConfirm === 'clear' ? handleClearWorkspace : handleResetToStarter}
                  >
                    Да
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary btn--small"
                    onClick={() => setPendingConfirm(null)}
                  >
                    Отмена
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn--secondary btn--small"
                    onClick={() => setPendingConfirm('starter')}
                    title="Загрузить стартовый шаблон автопилота для текущей лиги"
                  >
                    Базовый шаблон
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary btn--small"
                    onClick={() => setPendingConfirm('clear')}
                    title="Очистить рабочую область конструктора"
                  >
                    Очистить
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="craft-constants-bar tabular-nums" aria-label="Ключевые константы аппарата">
            <span className="craft-constants-label">Константы</span>
            <span>
              m<sub>0</sub> = <strong>{startMassKg.toFixed(0)}</strong> кг
            </span>
            <span>
              F<sub>max</sub> = <strong>{craft.maxThrustN.toFixed(0)}</strong> Н
            </span>
            <span>
              g = <strong>{craft.gravityMs2.toFixed(2)}</strong> м/с²
            </span>
            <span>
              v<sub>max</sub> ≤ <strong>{craft.softLandingMaxSpeedMs.toFixed(1)}</strong> м/с
            </span>
            <span>
              m<sub>рез</sub> = <strong>{craft.returnReserveFuelKg.toFixed(0)}</strong> кг
            </span>
          </div>

          <div className="formula-cheatsheet" aria-label="Справка по блоку формулы">
            <span className="formula-cheatsheet-tag">ƒ Формулы:</span>
            <span>
              <code>+ − * / ^</code>, <code>sqrt</code>, <code>ln</code>, <code>exp</code>,{' '}
              <code>abs</code>, <code>min</code>, <code>max</code> · Датчики:{' '}
              <code>h, v, m, m_fuel, F, u, t</code> · Паспорт:{' '}
              <code>F_max, m_0, m_dry, m_fuel_0, g, v_max, m_res, k, u_min, dF_dt</code> ·
              Память: <code>mem1–mem4</code>
            </span>
          </div>

          {(syncWarning || activeInputHint || extraction.errors.length > 0) && (
            <div className="constructor-errors" role="alert">
              {syncWarning && <div>⚠ {syncWarning}</div>}
              {activeInputHint && <div>⚠ {activeInputHint}</div>}
              {extraction.errors.map((err, idx) => (
                <div key={`${idx}-${err}`}>⚠ {err}</div>
              ))}
            </div>
          )}

          <div className="constructor-canvas-wrap">
            <AutopilotBlockEditor
              key={`${craft.league}-${editorVersion}`}
              initialBlocklyState={editorState}
              onWorkspaceChange={handleWorkspaceChange}
              onInputHintChange={setActiveInputHint}
            />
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

      {submissionModal && (
        <TestSeriesResultModal
          craft={craft}
          submission={submissionModal}
          isFreeFlight={isFreeFlight}
          sessionCode={sessionCode}
          onClose={() => setSubmissionModal(null)}
        />
      )}
    </div>
  );
}
