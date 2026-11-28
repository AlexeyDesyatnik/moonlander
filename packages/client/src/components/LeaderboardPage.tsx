import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  LEAGUES,
  LEAGUE_DESCRIPTORS,
  LESSON_SESSION_CODE_LENGTH,
  type League,
  type SessionLeaderboardResponse,
  type WeekLeaderboardResponse,
} from '@moonlander/shared';
import {
  fetchSessionLeaderboard,
  fetchTeamSession,
  fetchWeekLeaderboard,
} from '../api/lessonApi.js';
import { loadStoredTeamSession } from '../api/teamSessionStorage.js';
import { LeaderboardTable } from './LeaderboardTable.js';

type LeaderboardMode = 'week' | 'session';

const WEEK_POLL_MS = 5000;
const SESSION_POLL_MS = 4000;

function readQueryState(): {
  readonly mode: LeaderboardMode;
  readonly sessionCode: string;
  readonly league: League;
} {
  const params = new URLSearchParams(window.location.search);
  const rawSession = (params.get('session') ?? '').trim().toUpperCase();
  const rawLeague = params.get('league');
  const league: League =
    rawLeague && (LEAGUES as readonly string[]).includes(rawLeague)
      ? (rawLeague as League)
      : 'cadets';
  return {
    mode: rawSession ? 'session' : 'week',
    sessionCode: rawSession,
    league,
  };
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function LeaderboardPage() {
  const [initialQuery] = useState(() => readQueryState());
  const [mode, setMode] = useState<LeaderboardMode>(initialQuery.mode);
  const [selectedLeague, setSelectedLeague] = useState<League>(initialQuery.league);
  const [codeInput, setCodeInput] = useState<string>(initialQuery.sessionCode);
  const [activeSessionCode, setActiveSessionCode] = useState<string>(initialQuery.sessionCode);

  const [weekData, setWeekData] = useState<WeekLeaderboardResponse | null>(null);
  const [sessionData, setSessionData] = useState<SessionLeaderboardResponse | null>(null);
  const [myTeam, setMyTeam] = useState<{
    readonly id: number;
    readonly name: string;
    readonly sessionCode: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stored = loadStoredTeamSession();
    if (!stored) {
      return;
    }
    let cancelled = false;
    fetchTeamSession(stored.token)
      .then((payload) => {
        if (cancelled) {
          return;
        }
        setMyTeam({
          id: payload.team.id,
          name: payload.team.name,
          sessionCode: payload.session.code,
        });
        setCodeInput((prev) => prev || payload.session.code);
      })
      .catch(() => {
        // Public page works without an active team token.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshWeek = useCallback(async () => {
    try {
      const next = await fetchWeekLeaderboard();
      setWeekData(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить табло Предметной недели');
    }
  }, []);

  const refreshSession = useCallback(async (code: string) => {
    const normalized = code.trim().toUpperCase();
    if (!normalized) {
      setSessionData(null);
      return;
    }
    try {
      const next = await fetchSessionLeaderboard(normalized);
      setSessionData(next);
      setError(null);
    } catch (err) {
      setSessionData(null);
      setError(err instanceof Error ? err.message : 'Не удалось загрузить табло Сессии урока');
    }
  }, []);

  useEffect(() => {
    if (mode === 'week') {
      void refreshWeek();
      const timer = window.setInterval(() => {
        void refreshWeek();
      }, WEEK_POLL_MS);
      return () => window.clearInterval(timer);
    }

    if (!activeSessionCode) {
      return;
    }
    void refreshSession(activeSessionCode);
    const timer = window.setInterval(() => {
      void refreshSession(activeSessionCode);
    }, SESSION_POLL_MS);
    return () => window.clearInterval(timer);
  }, [mode, activeSessionCode, refreshWeek, refreshSession]);

  function handleOpenSession(event: FormEvent) {
    event.preventDefault();
    const normalized = codeInput.trim().toUpperCase();
    if (!normalized) {
      return;
    }
    setActiveSessionCode(normalized);
    setError(null);
    const url = new URL(window.location.href);
    url.searchParams.set('session', normalized);
    window.history.replaceState(null, '', url.toString());
  }

  function handleSwitchMode(nextMode: LeaderboardMode) {
    setMode(nextMode);
    setError(null);
    if (nextMode === 'session' && !activeSessionCode && myTeam) {
      setCodeInput(myTeam.sessionCode);
      setActiveSessionCode(myTeam.sessionCode);
    }
  }

  const currentLeagues = mode === 'week' ? weekData?.leagues : sessionData?.leagues;
  const entries = currentLeagues ? currentLeagues[selectedLeague] : [];
  const updatedAtIso = mode === 'week' ? weekData?.generatedAtIso : sessionData?.generatedAtIso;

  return (
    <main className="home-page">
      <section className="home-card home-card--wide leaderboard-page">
        <div className="lb-header-row">
          <div>
            <div className="brand-eyebrow">Соревновательный рейтинг · Moonlander</div>
            <h1 className="home-title">
              {mode === 'week'
                ? 'Лидерборд Предметной недели'
                : sessionData
                  ? `Лидерборд урока: ${sessionData.session.title}`
                  : 'Лидерборд Сессии урока'}
            </h1>
          </div>
          <div className="lb-header-actions">
            {mode === 'session' && activeSessionCode && (
              <a
                className="btn btn--cyan btn--small"
                href={`/projector/${encodeURIComponent(activeSessionCode)}`}
              >
                Экран проектора
              </a>
            )}
            <button
              type="button"
              className="btn btn--secondary btn--small"
              onClick={() =>
                void (mode === 'week' ? refreshWeek() : refreshSession(activeSessionCode))
              }
            >
              Обновить
            </button>
          </div>
        </div>

        <div className="team-entry-tabs" role="tablist" aria-label="Область лидерборда">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'week'}
            className={`team-entry-tab ${mode === 'week' ? 'team-entry-tab--active' : ''}`}
            onClick={() => handleSwitchMode('week')}
          >
            Предметная неделя (вся школа)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'session'}
            className={`team-entry-tab ${mode === 'session' ? 'team-entry-tab--active' : ''}`}
            onClick={() => handleSwitchMode('session')}
          >
            Сессия урока
          </button>
        </div>

        {mode === 'session' && (
          <form className="team-entry-form" onSubmit={handleOpenSession}>
            <label className="field">
              <span className="field-label">Код Сессии урока</span>
              <input
                className="text-input text-input--code"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                maxLength={LESSON_SESSION_CODE_LENGTH}
                placeholder="K7M2QX"
                required
              />
            </label>
            <button type="submit" className="btn btn--primary">
              Открыть табло урока
            </button>
            {myTeam && myTeam.sessionCode !== activeSessionCode && (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  setCodeInput(myTeam.sessionCode);
                  setActiveSessionCode(myTeam.sessionCode);
                }}
              >
                Наш урок ({myTeam.sessionCode})
              </button>
            )}
          </form>
        )}

        <div className="badge-row">
          {mode === 'week' && weekData && (
            <span className="badge badge--cyan">Сессий уроков в зачёте: {weekData.sessionCount}</span>
          )}
          {mode === 'session' && sessionData && (
            <>
              <span className="badge badge--cyan">
                Код входа: {sessionData.session.code}
              </span>
              <span className={`badge ${sessionData.session.active ? 'badge--green' : 'badge--amber'}`}>
                {sessionData.session.active ? 'Сессия открыта' : 'Сессия закрыта'}
              </span>
              <span className="badge">Команд в уроке: {sessionData.session.teamCount}</span>
            </>
          )}
          {myTeam && (
            <span className="badge badge--green">Ваша Команда: «{myTeam.name}»</span>
          )}
          {updatedAtIso && <span className="badge">Обновлено: {formatTime(updatedAtIso)}</span>}
        </div>

        <div className="lb-league-tabs" role="tablist" aria-label="Выбор Лиги">
          {LEAGUES.map((leagueId) => {
            const descriptor = LEAGUE_DESCRIPTORS[leagueId];
            const active = selectedLeague === leagueId;
            const count = currentLeagues ? currentLeagues[leagueId].length : 0;
            return (
              <button
                key={leagueId}
                type="button"
                role="tab"
                aria-selected={active}
                className={`lb-league-tab ${active ? 'lb-league-tab--active' : ''}`}
                onClick={() => setSelectedLeague(leagueId)}
              >
                <span>{descriptor.name}</span>
                <span className="league-pill-limit">
                  ≤{descriptor.softLandingMaxSpeedMs} м/с · {count}
                </span>
              </button>
            );
          })}
        </div>

        <p className="lb-criteria-note">
          Места распределяются строго по убыванию <strong>Ранга победы</strong> (
          <em>Посадка с возвратом</em> выше <em>Посадки в один конец</em>), затем по убыванию{' '}
          <strong>КПД посадки</strong>, а при равенстве КПД — по меньшему времени от момента входа{' '}
          <strong>Команды</strong> в свою <strong>Сессию урока</strong>.
        </p>

        {error && (
          <div className="team-entry-error" role="alert">
            ⚠ {error}
          </div>
        )}

        <LeaderboardTable
          entries={entries}
          league={selectedLeague}
          showSessionColumn={mode === 'week'}
          highlightTeamId={myTeam?.id}
          emptyMessage={
            mode === 'session' && !activeSessionCode
              ? 'Введите 6-значный код Сессии урока, чтобы увидеть живой рейтинг класса.'
              : undefined
          }
        />

        <p className="home-footer-link lb-footer-links">
          <a href="/">← На главную</a>
          <span>·</span>
          <a href="/teacher">Панель учителя</a>
        </p>
      </section>
    </main>
  );
}
