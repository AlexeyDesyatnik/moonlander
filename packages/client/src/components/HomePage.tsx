import {
  LEAGUE_DESCRIPTORS,
  MISSION_STAGE_LABELS,
  VICTORY_RANK_LABELS,
  type League,
  type TeamLeagueBestResult,
  type TeamSessionPayload,
} from '@moonlander/shared';
import { HomeHeroCanvas } from './HomeHeroCanvas.js';
import { LeagueSelectionList } from './LeagueSwitcher.js';
import { TeamEntryPanel } from './TeamEntryPanel.js';

const MISSION_ROUTE = [
  {
    title: MISSION_STAGE_LABELS.trainer,
    instruction: 'Управляйте тягой вручную и добейтесь мягкой посадки.',
  },
  {
    title: MISSION_STAGE_LABELS.earth_control,
    instruction: 'Попробуйте посадить модуль с задержкой отклика около 2,6 с.',
  },
  {
    title: MISSION_STAGE_LABELS.autopilot,
    instruction: 'Соберите автопилот и пройдите испытательную серию.',
  },
] as const;

export interface HomeTeamInfo {
  readonly name: string;
  readonly sessionTitle: string;
  readonly sessionCode: string;
  readonly pin: string;
}

interface HomePageProps {
  readonly selectedLeague: League;
  readonly team: HomeTeamInfo | null;
  readonly bestResult?: TeamLeagueBestResult | null;
  readonly onSelectLeague: (league: League) => void;
  readonly onStartFlight: () => void;
  readonly onTeamEntered: (payload: TeamSessionPayload, pin: string) => void;
  readonly onTeamLogout: () => void;
}

export function HomePage({
  selectedLeague,
  team,
  bestResult = null,
  onSelectLeague,
  onStartFlight,
  onTeamEntered,
  onTeamLogout,
}: HomePageProps) {
  const descriptor = LEAGUE_DESCRIPTORS[selectedLeague];

  return (
    <main className="home-page">
      <section className="home-console">
        <header className="home-header home-header--hero">
          <HomeHeroCanvas />
          <div className="home-header-scrim" aria-hidden="true" />
          <div className="home-header-content">
            <h1 className="home-title">Moonlander</h1>
            <p className="home-subtitle">
              Учебный симулятор посадки на Луну: от ручного торможения к бортовому автопилоту.
            </p>
          </div>
        </header>

        <section className="home-route" aria-labelledby="home-route-heading">
          <h2 id="home-route-heading">Маршрут миссии</h2>
          <ol className="home-stages-list" role="list">
            {MISSION_ROUTE.map(({ title, instruction }, index) => (
              <li key={title}>
                <span className="home-stage-number" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{instruction}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <div className="home-grid">
          <div className="home-col home-col--entry">
            <div className="home-section-head">
              <h2>{team ? 'Активная сессия урока' : 'Вход в сессию урока'}</h2>
              <p className="home-section-hint">
                {team
                  ? 'Прогресс, конфигурация аппарата и черновики автопилота сохраняются на сервере.'
                  : 'Для участия в зачёте введите код от учителя.'}
              </p>
            </div>

            {team ? (
              <div className="team-card" aria-label="Ваша команда">
                <div>
                  <div className="team-card-title">Команда «{team.name}»</div>
                  <div className="team-card-meta">
                    Сессия урока: {team.sessionTitle} · код <code>{team.sessionCode}</code>
                  </div>
                  <div className="team-card-pin">
                    ПИН-код восстановления: <code>{team.pin}</code> — запишите его, чтобы открыть
                    прогресс на любом компьютере класса.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  onClick={onTeamLogout}
                >
                  Выйти из команды
                </button>
              </div>
            ) : (
              <TeamEntryPanel onEntered={onTeamEntered} />
            )}
          </div>

          <div className="home-col home-col--mission">
            <div className="home-section-head">
              <h2>Выберите лигу</h2>
              <p className="home-section-hint">
                Конфигурация аппарата одинакова во всех лигах.
              </p>
            </div>

            <LeagueSelectionList selectedLeague={selectedLeague} onSelectLeague={onSelectLeague} />

            <p className="home-league-note">{descriptor.description}</p>

            <div className="home-launch-bar">
              <button
                type="button"
                className={`btn ${team ? 'btn--primary' : 'btn--secondary'} home-launch-btn`}
                onClick={onStartFlight}
              >
                {team
                  ? `Продолжить миссию (${descriptor.name})`
                  : `Запустить свободный полёт (${descriptor.name})`}
              </button>
            </div>
            {bestResult && (
              <p className="home-best-result tabular-nums">
                Лучший зачёт — {VICTORY_RANK_LABELS[bestResult.victoryRank]} ·{' '}
                {bestResult.efficiencyPercent.toFixed(2)}%
              </p>
            )}
          </div>
        </div>

        <footer className="home-footer lb-footer-links">
          <a href="/leaderboard">Табло предметной недели</a>
          {team ? (
            <>
              <span>·</span>
              <a href={`/leaderboard?session=${encodeURIComponent(team.sessionCode)}`}>
                Лидерборд вашего урока
              </a>
            </>
          ) : (
            <>
              <span>·</span>
              <a href="/teacher">Панель учителя</a>
            </>
          )}
        </footer>
      </section>
    </main>
  );
}
