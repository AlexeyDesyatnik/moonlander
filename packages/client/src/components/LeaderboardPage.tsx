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
import { isAbortError, LatestRequestGuard } from '../api/latestRequest.js';
import { loadStoredTeamSession } from '../api/teamSessionStorage.js';
import { formatClockTime } from '../utils/format.js';
import {
  InProgressLeaderboardTable,
  LeaderboardTable,
  LeagueCountTabs,
} from './LeaderboardTable.js';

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

  const [requestGuard] = useState(() => new LatestRequestGuard());

  const refreshWeek = useCallback(async () => {
    const req = requestGuard.start();
    try {
      const next = await fetchWeekLeaderboard(req.signal);
      if (!req.isCurrent()) {
        return;
      }
      setWeekData(next);
      setError(null);
    } catch (err) {
      if (!req.isCurrent() || isAbortError(err)) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Не удалось загрузить табло предметной недели');
    }
  }, [requestGuard]);

  const refreshSession = useCallback(
    async (code: string) => {
      const normalized = code.trim().toUpperCase();
      if (!normalized) {
        requestGuard.cancel();
        setSessionData(null);
        return;
      }
      const req = requestGuard.start();
      try {
        const next = await fetchSessionLeaderboard(normalized, req.signal);
        if (!req.isCurrent()) {
          return;
        }
        setSessionData(next);
        setError(null);
      } catch (err) {
        if (!req.isCurrent() || isAbortError(err)) {
          return;
        }
        setSessionData(null);
        setError(err instanceof Error ? err.message : 'Не удалось загрузить табло сессии урока');
      }
    },
    [requestGuard],
  );

  useEffect(() => {
    let disposed = false;
    let timer: number | null = null;

    if (mode === 'week') {
      const poll = async () => {
        await refreshWeek();
        if (!disposed) {
          timer = window.setTimeout(() => {
            void poll();
          }, WEEK_POLL_MS);
        }
      };
      void poll();
      return () => {
        disposed = true;
        if (timer !== null) {
          window.clearTimeout(timer);
        }
        requestGuard.cancel();
      };
    }

    if (!activeSessionCode) {
      requestGuard.cancel();
      return;
    }

    const poll = async () => {
      await refreshSession(activeSessionCode);
      if (!disposed) {
        timer = window.setTimeout(() => {
          void poll();
        }, SESSION_POLL_MS);
      }
    };
    void poll();
    return () => {
      disposed = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      requestGuard.cancel();
    };
  }, [mode, activeSessionCode, refreshWeek, refreshSession, requestGuard]);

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

  const currentSession = sessionData?.session.code === activeSessionCode ? sessionData : null;
  const currentData = mode === 'week' ? weekData : currentSession;
  const currentLeagues = currentData?.leagues;
  const needsSessionCode = mode === 'session' && !activeSessionCode;
  const isLoading = !currentData && !needsSessionCode && !error;

  return (
    <main className="home-page">
      <section className="home-console home-console--wide">
        <header className="console-page-header lb-header-row">
          <div>
            <h1 className="home-title">
              {mode === 'week'
                ? 'Лидерборд предметной недели'
                : currentSession
                  ? `Лидерборд урока: ${currentSession.session.title}`
                  : 'Лидерборд сессии урока'}
            </h1>
            <p className="home-subtitle">Соревновательный рейтинг · Moonlander</p>
          </div>
          <div className="lb-header-actions">
            {mode === 'session' && activeSessionCode && (
              <a
                className="btn btn--secondary btn--small"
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
        </header>

        <div className="console-page-body leaderboard-page">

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
              <span className="field-label">Код сессии урока</span>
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
          {mode === 'session' && currentSession && (
            <>
              <span className="badge badge--cyan">
                Код входа: {currentSession.session.code}
              </span>
              <span className={`badge ${currentSession.session.active ? 'badge--green' : 'badge--amber'}`}>
                {currentSession.session.active ? 'Сессия открыта' : 'Сессия закрыта'}
              </span>
              <span className="badge">Команд в уроке: {currentSession.session.teamCount}</span>
            </>
          )}
          {myTeam && (
            <span className="badge badge--green">Ваша команда: «{myTeam.name}»</span>
          )}
          {currentData && <span className="badge">Обновлено: {formatClockTime(currentData.generatedAtIso)}</span>}
        </div>

        <LeagueCountTabs
          selectedLeague={selectedLeague}
          leagues={currentLeagues}
          onSelectLeague={setSelectedLeague}
        />

        <p className="lb-criteria-note">
          Места распределяются строго по убыванию <strong>ранга победы</strong> (
          <em>посадка с возвратом</em> выше <em>посадки в один конец</em>), затем по убыванию{' '}
          <strong>КПД посадки</strong>, а при равенстве КПД — по меньшему времени от момента входа{' '}
          <strong>команды</strong> в свою <strong>сессию урока</strong>.
        </p>

        {error && (
          <div className="team-entry-error" role="alert">
            ⚠ {error}
          </div>
        )}

        {isLoading && (
          <div className="fetch-status" role="status">
            {mode === 'week' ? 'Загружается табло предметной недели…' : 'Загружается табло сессии урока…'}
          </div>
        )}

        {(currentData || needsSessionCode) && (
          <LeaderboardTable
            entries={currentLeagues?.[selectedLeague] ?? []}
            league={selectedLeague}
            showSessionColumn={mode === 'week'}
            highlightTeamId={myTeam?.id}
            emptyMessage={
              needsSessionCode
                ? 'Введите 6-значный код сессии урока, чтобы увидеть живой рейтинг класса.'
                : undefined
            }
          />
        )}

        {currentData && (
          <InProgressLeaderboardTable
            entries={currentData.inProgress}
            showSessionColumn={mode === 'week'}
            highlightTeamId={myTeam?.id}
          />
        )}

        </div>

        <footer className="home-footer lb-footer-links">
          <a href="/">← На главную</a>
          <span>·</span>
          <a href="/teacher">Панель учителя</a>
        </footer>
      </section>
    </main>
  );
}
