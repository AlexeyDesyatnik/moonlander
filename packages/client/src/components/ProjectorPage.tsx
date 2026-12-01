import { useCallback, useEffect, useState } from 'react';
import {
  LEAGUES,
  LEAGUE_DESCRIPTORS,
  type League,
  type SessionLeaderboardResponse,
} from '@moonlander/shared';
import { fetchSessionLeaderboard } from '../api/lessonApi.js';
import { formatClockTime } from '../utils/format.js';
import { InProgressLeaderboardTable, LeaderboardTable } from './LeaderboardTable.js';

interface ProjectorPageProps {
  readonly sessionCode: string;
}

const POLL_INTERVAL_MS = 3000;
const PROJECTOR_THEME_KEY = 'moonlander:projector-theme';
type ProjectorTheme = 'dark' | 'daylight';

function readInitialTheme(): ProjectorTheme {
  try {
    return window.localStorage.getItem(PROJECTOR_THEME_KEY) === 'daylight' ? 'daylight' : 'dark';
  } catch {
    return 'dark';
  }
}

function readInitialLeague(): League {
  const raw = new URLSearchParams(window.location.search).get('league');
  if (raw && (LEAGUES as readonly string[]).includes(raw)) {
    return raw as League;
  }
  return 'cadets';
}

export function ProjectorPage({ sessionCode }: ProjectorPageProps) {
  const normalizedCode = sessionCode.trim().toUpperCase();
  const [theme, setTheme] = useState(readInitialTheme);
  const [selectedLeague, setSelectedLeague] = useState<League>(() => readInitialLeague());
  const [data, setData] = useState<SessionLeaderboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    Boolean(document.fullscreenElement),
  );

  const loadLeaderboard = useCallback(async () => {
    try {
      const next = await fetchSessionLeaderboard(normalizedCode);
      setData(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить табло сессии урока');
    }
  }, [normalizedCode]);

  useEffect(() => {
    void loadLeaderboard();
    const timer = window.setInterval(() => {
      void loadLeaderboard();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [loadLeaderboard]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Fullscreen may be blocked by browser policy or embedded context.
    }
  }, []);

  function selectTheme(nextTheme: ProjectorTheme) {
    setTheme(nextTheme);
    try {
      window.localStorage.setItem(PROJECTOR_THEME_KEY, nextTheme);
    } catch {
      // Theme switching still works in the current tab without storage.
    }
  }

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'daylight') {
      root.setAttribute('data-theme', 'daylight');
    } else {
      root.removeAttribute('data-theme');
    }
    return () => {
      root.removeAttribute('data-theme');
    };
  }, [theme]);

  const entries = data ? data.leagues[selectedLeague] : [];
  const inProgressEntries = data ? data.inProgress : [];
  const isLoading = !data && !error;

  return (
    <main
      className="projector-shell tabular-nums"
      data-theme={theme === 'daylight' ? theme : undefined}
    >
      <header className="projector-hero">
        <div className="projector-hero-main">
          <div className="brand-eyebrow">Экран проектора · Moonlander</div>
          <h1 className="projector-title">
            {data ? data.session.title : `Сессия урока ${normalizedCode}`}
          </h1>
          <div className="badge-row">
            {data && (
              <span className={`badge ${data.session.active ? 'badge--green' : 'badge--amber'}`}>
                {data.session.active ? 'Приём зачётов открыт' : 'Урок завершён'}
              </span>
            )}
            <span className="badge badge--cyan">
              Команд в уроке: {data ? data.session.teamCount : '—'}
            </span>
            {data && (
              <span className="badge">
                Обновлено: {formatClockTime(data.generatedAtIso)}
              </span>
            )}
          </div>
        </div>

        <div className="projector-code-box" aria-label="Код входа в сессию урока">
          <span className="projector-code-label">Код входа в сессию урока</span>
          <code className="projector-code">{data ? data.session.code : normalizedCode}</code>
        </div>

        <div className="projector-actions">
          <button
            type="button"
            className={`btn ${isFullscreen ? 'btn--secondary' : 'btn--primary'}`}
            onClick={() => void toggleFullscreen()}
          >
            {isFullscreen ? 'Выйти из полного экрана' : 'На весь экран'}
          </button>
          <a
            className="btn btn--secondary"
            href={`/leaderboard?session=${encodeURIComponent(normalizedCode)}`}
          >
            ← К табло урока
          </a>
          <div className="team-entry-tabs projector-theme-switch" role="group" aria-label="Тема табло">
            <button
              type="button"
              className={`team-entry-tab ${theme === 'dark' ? 'team-entry-tab--active' : ''}`}
              aria-pressed={theme === 'dark'}
              onClick={() => selectTheme('dark')}
            >
              Тёмный ЦУП
            </button>
            <button
              type="button"
              className={`team-entry-tab ${theme === 'daylight' ? 'team-entry-tab--active' : ''}`}
              aria-pressed={theme === 'daylight'}
              onClick={() => selectTheme('daylight')}
            >
              Светлое табло
            </button>
          </div>
        </div>
      </header>

      {error && (
        <div className="team-entry-error" role="alert">
          ⚠ {error}
        </div>
      )}

      <section className="projector-board" aria-label="Живой лидерборд сессии урока">
        <div className="projector-league-tabs" role="tablist" aria-label="Выбор лиги">
          {LEAGUES.map((leagueId) => {
            const descriptor = LEAGUE_DESCRIPTORS[leagueId];
            const active = selectedLeague === leagueId;
            const count = data ? data.leagues[leagueId].length : 0;
            return (
              <button
                key={leagueId}
                type="button"
                role="tab"
                aria-selected={active}
                className={`projector-league-tab ${active ? 'projector-league-tab--active' : ''}`}
                onClick={() => setSelectedLeague(leagueId)}
              >
                <span className="projector-league-name">{descriptor.name}</span>
                <span className="projector-league-meta">
                  допуск ≤ {descriptor.softLandingMaxSpeedMs} м/с · в зачёте: {count}
                </span>
              </button>
            );
          })}
        </div>

        <p className="lb-criteria-note">
          Сортировка: сначала <strong>ранг победы</strong> (<em>посадка с возвратом</em> выше{' '}
          <em>посадки в один конец</em>), затем <strong>КПД посадки</strong>, при равенстве КПД —
          меньшее время от входа команды в сессию урока.
        </p>

        {isLoading ? (
          <div className="fetch-status" role="status">
            Загружаются результаты сессии урока…
          </div>
        ) : (
          <>
            <LeaderboardTable
              entries={entries}
              league={selectedLeague}
              variant="projector"
              emptyMessage={`В лиге «${LEAGUE_DESCRIPTORS[selectedLeague].name}» пока нет сданных испытательных серий.`}
            />

            <InProgressLeaderboardTable entries={inProgressEntries} variant="projector" />
          </>
        )}
      </section>
    </main>
  );
}
