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
      <section className="home-card">
        <div className="brand-eyebrow">Предметная неделя физики и информатики</div>
        <h1 className="home-title">Moonlander</h1>
        <p className="home-subtitle">
          Образовательная симуляция вертикальной посадки Посадочного модуля на поверхность Луны: от
          ручного пилотирования к бортовому автопилоту.
        </p>

        <div className="mode-panel">
          <div className="badge-row">
            {team ? (
              <span className="badge badge--green">Команда «{team.name}»</span>
            ) : (
              <span className="badge badge--cyan">Внеконкурсный режим</span>
            )}
            <span className="badge">Лига: {descriptor.name}</span>
            <span className="badge badge--amber">
              Тренажёр → Управление с Земли → Автопилот
            </span>
            {bestResult && (
              <span
                className={`badge ${
                  bestResult.victoryRank === 'return_to_earth' ? 'badge--green' : 'badge--amber'
                }`}
              >
                Лучший зачёт: {VICTORY_RANK_LABELS[bestResult.victoryRank]} · КПД{' '}
                {bestResult.efficiencyPercent.toFixed(1)}%
              </span>
            )}
          </div>

          {team ? (
            <div className="team-card" aria-label="Ваша Команда">
              <div>
                <div className="team-card-title">Команда «{team.name}»</div>
                <div className="team-card-meta">
                  Сессия урока: {team.sessionTitle} · код <code>{team.sessionCode}</code>
                </div>
                <div className="team-card-pin">
                  ПИН-код для восстановления входа: <code>{team.pin}</code> — запишите его: с ним
                  прогресс и черновики Автопилота откроются на любом компьютере класса.
                </div>
              </div>
              <button type="button" className="btn btn--secondary btn--small" onClick={onTeamLogout}>
                Выйти из Команды
              </button>
            </div>
          ) : (
            <TeamEntryPanel onEntered={onTeamEntered} />
          )}

          <div>
            <h2>Выберите соревновательную Лигу</h2>
            <p className="league-section-hint">
              Конфигурация Посадочного модуля едина во всех трёх Лигах — переключайте Лигу в любой
              момент, чтобы сравнить управление одним и тем же аппаратом при росте реализма физики.
            </p>
          </div>

          <LeagueSelectionCards
            selectedLeague={craft.league}
            onSelectLeague={onSelectLeague}
          />

          <div className="craft-preview-strip" aria-label="Сводка Конфигурации аппарата">
            <span>
              <strong>Ваш Посадочный модуль (един для всех Лиг):</strong> сухая масса{' '}
              {craft.dryMassKg} кг · топливо {craft.initialFuelKg} кг (Резерв возврата{' '}
              {craft.returnReserveFuelKg} кг) · F_max {craft.maxThrustN} Н · порог в «
              {descriptor.name}» ≤ {craft.softLandingMaxSpeedMs} м/с
              {craft.maxThrustRateNPerS !== null
                ? ` · набор/сброс ±${craft.maxThrustRateNPerS} Н/с · мин. тяга ${craft.minThrottlePercent}%`
                : ' · отклик тяги мгновенный'}
            </span>
          </div>

          <div>
            <button type="button" className="btn btn--primary" onClick={onStartFlight}>
              {team
                ? `Продолжить миссию (${descriptor.name})`
                : `Запустить «Свободный полёт» (${descriptor.name})`}
            </button>
          </div>
        </div>
        <p className="home-footer-link lb-footer-links">
          <a href="/leaderboard">Табло Предметной недели</a>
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
        </p>
      </section>
    </main>
  );
}
