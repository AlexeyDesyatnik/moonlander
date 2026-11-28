import {
  EARTH_MOON_DISTANCE_KM,
  ONE_WAY_LIGHT_DELAY_S,
  ROUND_TRIP_LIGHT_DELAY_S,
  type CraftConfig,
  type League,
  type MissionProgression,
  type MissionStage,
} from '@moonlander/shared';
import { CraftPassportCard } from './CraftPassportCard.js';
import { LeagueTopbarSwitch } from './LeagueSwitcher.js';
import { MissionStageBar } from './MissionStageBar.js';

interface AutopilotStagePageProps {
  readonly craft: CraftConfig;
  readonly progression: MissionProgression;
  readonly onSelectLeague: (league: League) => void;
  readonly onSelectStage: (stage: MissionStage) => void;
  readonly onExitToHome: () => void;
}

export function AutopilotStagePage({
  craft,
  progression,
  onSelectLeague,
  onSelectStage,
  onExitToHome,
}: AutopilotStagePageProps) {
  return (
    <div className="flight-shell">
      <header className="topbar">
        <div className="topbar-left">
          <span className="topbar-title">Moonlander</span>
          <span className="badge badge--cyan">Свободный полёт</span>
          <LeagueTopbarSwitch selectedLeague={craft.league} onSelectLeague={onSelectLeague} />
        </div>
        <MissionStageBar progression={progression} onSelectStage={onSelectStage} />
        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn--secondary btn--small"
            onClick={onExitToHome}
          >
            На главную
          </button>
        </div>
      </header>

      <main className="autopilot-grid">
        <div className="left-column">
          <CraftPassportCard craft={craft} />
        </div>

        <section className="panel autopilot-ready-card" aria-label="Этап миссии Автопилот">
          <div className="badge-row">
            <span className="badge badge--green">Этап миссии открыт</span>
            <span className="badge badge--cyan">Задержка на борту: 0.0 с</span>
          </div>

          <h1 className="autopilot-title">Этап «Автопилот» разблокирован</h1>
          <p className="autopilot-lead">
            На этапе «Управление с Земли» радиосигнал проходил{' '}
            <strong>{EARTH_MOON_DISTANCE_KM.toLocaleString('ru-RU')} км</strong> до Луны и обратно с
            задержкой около <strong>{ONE_WAY_LIGHT_DELAY_S.toFixed(1)} с</strong> в одну сторону (
            <strong>~{ROUND_TRIP_LIGHT_DELAY_S.toFixed(1)} с</strong> полного контура отклика).
            Бортовой <strong>Автопилот</strong> выполняется прямо на{' '}
            <strong>Посадочном модуле</strong> на каждом <strong>Шаге симуляции</strong> без
            задержки сигнала.
          </p>

          <div className="autopilot-summary-grid">
            <div className="metric-card">
              <div className="metric-label">Тренажёр</div>
              <div className="metric-value">
                {progression.trainerSoftLandings > 0
                  ? 'Мягкая посадка'
                  : progression.trainerSkipped
                    ? 'Пропущен'
                    : 'Открыт'}
              </div>
              <div className="metric-sub">
                Завершённых попыток: {progression.trainerAttempts}
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Управление с Земли</div>
              <div className="metric-value">{progression.earthControlAttempts} попыт.</div>
              <div className="metric-sub">
                Мягких посадок: {progression.earthControlSoftLandings}
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Бортовой отклик</div>
              <div className="metric-value metric-value--ok">0.0 с</div>
              <div className="metric-sub">Управление на каждом Шаге симуляции (0.1 с)</div>
            </div>
          </div>

          <div className="autopilot-next-box">
            <h2 className="panel-title">Что ждёт в Конструкторе автопилота</h2>
            <p>
              Визуальный <strong>Конструктор автопилота</strong> с <strong>Блоком формулы</strong>,
              отладочный <strong>Полигон</strong> и зачётная <strong>Испытательная серия</strong>{' '}
              будут подключены на следующем этапе разработки. Вы можете в любой момент переключать{' '}
              <strong>Лигу</strong> или вернуться на ручные этапы, чтобы проверить поведение{' '}
              <strong>Посадочного модуля</strong>.
            </p>
            <div className="autopilot-actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => onSelectStage('earth_control')}
              >
                ← Вернуться в «Управление с Земли»
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => onSelectStage('trainer')}
              >
                ← Вернуться в «Тренажёр»
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
