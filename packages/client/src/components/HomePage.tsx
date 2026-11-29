import {
  LEAGUE_DESCRIPTORS,
  VICTORY_RANK_LABELS,
  type CraftConfig,
  type League,
  type TeamLeagueBestResult,
  type TeamSessionPayload,
} from '@moonlander/shared';
import { LeagueSelectionCards } from './LeagueSwitcher.js';
import { TeamEntryPanel } from './TeamEntryPanel.js';

export interface HomeTeamInfo {
  readonly name: string;
  readonly sessionTitle: string;
  readonly sessionCode: string;
  readonly pin: string;
}

interface HomePageProps {
  readonly craft: CraftConfig;
  readonly team: HomeTeamInfo | null;
  readonly bestResult?: TeamLeagueBestResult | null;
  readonly onSelectLeague: (league: League) => void;
  readonly onStartFlight: () => void;
  readonly onTeamEntered: (payload: TeamSessionPayload, pin: string) => void;
  readonly onTeamLogout: () => void;
}

export function HomePage({
  craft,
  team,
  bestResult = null,
  onSelectLeague,
  onStartFlight,
  onTeamEntered,
  onTeamLogout,
}: HomePageProps) {
  const descriptor = LEAGUE_DESCRIPTORS[craft.league];

  return (
    <main className="home-page">
      <section className="home-console">
        <header className="home-header">
          <div className="home-header-main">
            <h1 className="home-title">Moonlander</h1>
            <p className="home-subtitle">
              Симуляция вертикальной посадки посадочного модуля на Луну: от ручного пилотирования к
              бортовому автопилоту.
            </p>
          </div>
          <div className="status-strip" aria-label="Статус миссии">
            <div className="status-strip-cell">
              <span className="status-strip-key">Режим</span>
              <span
                className={`status-strip-val ${
                  team ? 'status-strip-val--ok' : 'status-strip-val--telemetry'
                }`}
              >
                {team ? `Команда «${team.name}»` : 'Свободный полёт'}
              </span>
            </div>
            <div className="status-strip-cell">
              <span className="status-strip-key">Лига</span>
              <span className="status-strip-val">{descriptor.name}</span>
            </div>
            {bestResult && (
              <div className="status-strip-cell">
                <span className="status-strip-key">Лучший зачёт</span>
                <span
                  className={`status-strip-val tabular-nums ${
                    bestResult.victoryRank === 'return_to_earth'
                      ? 'status-strip-val--ok'
                      : 'status-strip-val--amber'
                  }`}
                >
                  {VICTORY_RANK_LABELS[bestResult.victoryRank]} ·{' '}
                  {bestResult.efficiencyPercent.toFixed(1)}%
                </span>
              </div>
            )}
          </div>
        </header>

        <div className="home-grid">
          <div className="home-col home-col--entry">
            <div className="home-section-head">
              <h2>{team ? 'Активная сессия урока' : 'Вход в сессию урока'}</h2>
              <p className="home-section-hint">
                {team
                  ? 'Прогресс, конфигурация аппарата и черновики автопилота сохраняются на сервере.'
                  : 'Введите код от учителя для зачёта класса или сразу запустите свободный полёт справа.'}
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

            <div className="home-stages-brief" aria-label="Этапы миссии">
              <span className="home-stages-label">Маршрут миссии</span>
              <ol className="home-stages-list">
                <li>
                  <strong>1. Тренажёр</strong> — ручная посадка без задержки
                </li>
                <li>
                  <strong>2. Управление с Земли</strong> — радиозадержка 2,6 с
                </li>
                <li>
                  <strong>3. Автопилот</strong> — бортовая программа и испытательная серия
                </li>
              </ol>
            </div>
          </div>

          <div className="home-col home-col--mission">
            <div className="home-section-head">
              <h2>Соревновательная лига</h2>
              <p className="home-section-hint">
                Конфигурация посадочного модуля едина во всех трёх лигах — меняется реализм физики и
                допустимая скорость посадки.
              </p>
            </div>

            <LeagueSelectionCards
              selectedLeague={craft.league}
              onSelectLeague={onSelectLeague}
            />

            <div className="craft-preview-strip" aria-label="Сводка конфигурации аппарата">
              <span className="craft-preview-title">Аппарат</span>
              <span className="craft-preview-specs tabular-nums">
                m<sub>сух</sub> {craft.dryMassKg} кг · m<sub>топл</sub> {craft.initialFuelKg} кг
                (резерв {craft.returnReserveFuelKg} кг) · F<sub>max</sub> {craft.maxThrustN} Н · v
                <sub>max</sub> ≤ {craft.softLandingMaxSpeedMs} м/с
                {craft.maxThrustRateNPerS !== null
                  ? ` · dF/dt ±${craft.maxThrustRateNPerS} Н/с · uₘᵢₙ ${craft.minThrottlePercent}%`
                  : ' · отклик мгновенный'}
              </span>
            </div>

            <div className="home-launch-bar">
              <button
                type="button"
                className="btn btn--primary home-launch-btn"
                onClick={onStartFlight}
              >
                {team
                  ? `Продолжить миссию (${descriptor.name})`
                  : `Запустить свободный полёт (${descriptor.name})`}
              </button>
            </div>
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
