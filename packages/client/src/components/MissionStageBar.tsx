import {
  MISSION_STAGE_LABELS,
  TRAINER_SKIP_AFTER_ATTEMPTS,
  canSkipTrainer,
  isStageUnlocked,
  type MissionProgression,
  type MissionStage,
} from '@moonlander/shared';

interface MissionStageBarProps {
  readonly progression: MissionProgression;
  readonly onSelectStage: (stage: MissionStage) => void;
  readonly onSkipTrainer?: () => void;
}

interface StageDescriptor {
  readonly id: MissionStage;
  readonly index: number;
  readonly label: string;
  readonly lockHint: string;
}

const STAGES: readonly StageDescriptor[] = [
  {
    id: 'trainer',
    index: 1,
    label: MISSION_STAGE_LABELS.trainer,
    lockHint: '',
  },
  {
    id: 'earth_control',
    index: 2,
    label: MISSION_STAGE_LABELS.earth_control,
    lockHint: `Откроется после 1 мягкой посадки в тренажёре или пропуска после ${TRAINER_SKIP_AFTER_ATTEMPTS} завершённых попыток`,
  },
  {
    id: 'autopilot',
    index: 3,
    label: MISSION_STAGE_LABELS.autopilot,
    lockHint: 'Откроется после 1 завершённой попытки на этапе «Управление с Земли»',
  },
];

export function MissionStageBar({
  progression,
  onSelectStage,
  onSkipTrainer,
}: MissionStageBarProps) {
  const showSkip = canSkipTrainer(progression) && Boolean(onSkipTrainer);

  return (
    <nav className="stage-bar" aria-label="Этапы миссии">
      <div className="stage-steps" role="list">
        {STAGES.map((stage, idx) => {
          const unlocked = isStageUnlocked(progression, stage.id);
          const active = progression.currentStage === stage.id;
          const completed =
            (stage.id === 'trainer' &&
              (progression.trainerSoftLandings > 0 || progression.trainerSkipped)) ||
            (stage.id === 'earth_control' && progression.earthControlAttempts > 0);

          return (
            <div key={stage.id} className="stage-step-wrap" role="listitem">
              {idx > 0 && (
                <span className="stage-arrow" aria-hidden="true">
                  →
                </span>
              )}
              <button
                type="button"
                className={[
                  'stage-pill',
                  active ? 'stage-pill--active' : '',
                  unlocked ? 'stage-pill--unlocked' : 'stage-pill--locked',
                  completed && !active ? 'stage-pill--completed' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                disabled={!unlocked}
                aria-current={active ? 'step' : undefined}
                title={unlocked ? `Перейти к этапу «${stage.label}»` : stage.lockHint}
                onClick={() => onSelectStage(stage.id)}
              >
                <span className="stage-pill-index">
                  {unlocked ? (completed ? '✓' : stage.index) : stage.index}
                </span>
                <span className="stage-pill-label">{stage.label}</span>
              </button>
            </div>
          );
        })}
      </div>

      {showSkip && onSkipTrainer && (
        <button
          type="button"
          className="btn btn--amber btn--small stage-skip-btn"
          onClick={onSkipTrainer}
        >
          Пропустить к «Управлению с Земли» →
        </button>
      )}
    </nav>
  );
}
