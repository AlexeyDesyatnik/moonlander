import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  LEAGUES,
  LEAGUE_DESCRIPTORS,
  LESSON_SESSION_TITLE_MAX_LENGTH,
  MISSION_STAGE_LABELS,
  TEAM_NAME_MAX_LENGTH,
  VICTORY_RANK_LABELS,
  formatElapsedDuration,
  type League,
  type LessonSessionSummary,
  type SessionLeaderboardResponse,
  type TeacherSessionDetail,
  type TeacherTeamSummary,
} from '@moonlander/shared';
import {
  ApiError,
  createLessonSession,
  downloadSessionCsv,
  downloadWeekCsv,
  fetchSessionLeaderboard,
  fetchTeacherSessionDetail,
  listLessonSessions,
  moderateTeacherTeam,
  setLessonSessionActive,
  teacherLogin,
} from '../api/lessonApi.js';
import { LeaderboardTable } from './LeaderboardTable.js';

const TEACHER_TOKEN_KEY = 'moonlander:teacher-token:v1';
const TEACHER_POLL_MS = 4000;

function readStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(TEACHER_TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(TEACHER_TOKEN_KEY, token);
    } else {
      window.sessionStorage.removeItem(TEACHER_TOKEN_KEY);
    }
  } catch {
    // Ignore unavailable storage.
  }
}

function formatCreatedAt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
}

export function TeacherPage() {
  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [password, setPassword] = useState('');
  const [title, setTitle] = useState('');
  const [sessions, setSessions] = useState<readonly LessonSessionSummary[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [sessionDetail, setSessionDetail] = useState<TeacherSessionDetail | null>(null);
  const [sessionLeaderboard, setSessionLeaderboard] =
    useState<SessionLeaderboardResponse | null>(null);
  const [previewLeague, setPreviewLeague] = useState<League>('cadets');

  const [editingTeamId, setEditingTeamId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState<string>('');
  const [moderatingTeamId, setModeratingTeamId] = useState<number | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const logout = useCallback(() => {
    writeStoredToken(null);
    setToken(null);
    setSessions([]);
    setSelectedSessionId(null);
    setSessionDetail(null);
    setSessionLeaderboard(null);
    setEditingTeamId(null);
  }, []);

  const handleFailure = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401 && token) {
        logout();
        setError('Сеанс организатора истёк. Войдите снова.');
        return;
      }
      setError(err instanceof Error ? err.message : 'Не удалось выполнить запрос');
    },
    [logout, token],
  );

  const refreshSelectedSession = useCallback(
    async (authToken: string, targetSession: LessonSessionSummary) => {
      const [detail, leaderboard] = await Promise.all([
        fetchTeacherSessionDetail(authToken, targetSession.id),
        fetchSessionLeaderboard(targetSession.code),
      ]);
      setSessionDetail(detail);
      setSessionLeaderboard(leaderboard);
    },
    [],
  );

  const refresh = useCallback(
    async (preferredId?: number | null) => {
      if (!token) {
        return;
      }
      try {
        const list = await listLessonSessions(token);
        setSessions(list);
        const targetId = preferredId !== undefined ? preferredId : selectedSessionId;
        const resolved =
          (targetId !== null ? list.find((s) => s.id === targetId) : undefined) ?? list[0] ?? null;

        if (resolved) {
          if (resolved.id !== selectedSessionId) {
            setSelectedSessionId(resolved.id);
          }
          await refreshSelectedSession(token, resolved);
        } else {
          setSelectedSessionId(null);
          setSessionDetail(null);
          setSessionLeaderboard(null);
        }
        setError(null);
      } catch (err) {
        handleFailure(err);
      }
    },
    [token, selectedSessionId, refreshSelectedSession, handleFailure],
  );

  useEffect(() => {
    if (!token) {
      return;
    }
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, TEACHER_POLL_MS);
    return () => window.clearInterval(timer);
  }, [token, refresh]);

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const nextToken = await teacherLogin(password);
      writeStoredToken(nextToken);
      setToken(nextToken);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить вход');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!token) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await createLessonSession(token, title);
      setTitle('');
      setSelectedSessionId(created.id);
      await refresh(created.id);
    } catch (err) {
      handleFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleSession(session: LessonSessionSummary) {
    if (!token) {
      return;
    }
    setError(null);
    try {
      await setLessonSessionActive(token, session.id, !session.active);
      await refresh(selectedSessionId);
    } catch (err) {
      handleFailure(err);
    }
  }

  async function handleSelectSession(session: LessonSessionSummary) {
    if (!token) {
      return;
    }
    setSelectedSessionId(session.id);
    setEditingTeamId(null);
    setError(null);
    try {
      await refreshSelectedSession(token, session);
    } catch (err) {
      handleFailure(err);
    }
  }

  async function handleToggleTeamHidden(team: TeacherTeamSummary) {
    if (!token) {
      return;
    }
    setModeratingTeamId(team.id);
    setError(null);
    try {
      await moderateTeacherTeam(token, team.id, { hidden: !team.hidden });
      await refresh(selectedSessionId);
    } catch (err) {
      handleFailure(err);
    } finally {
      setModeratingTeamId(null);
    }
  }

  async function handleRenameSubmit(event: FormEvent, teamId: number) {
    event.preventDefault();
    if (!token) {
      return;
    }
    setModeratingTeamId(teamId);
    setError(null);
    try {
      await moderateTeacherTeam(token, teamId, { name: editingName });
      setEditingTeamId(null);
      setEditingName('');
      await refresh(selectedSessionId);
    } catch (err) {
      handleFailure(err);
    } finally {
      setModeratingTeamId(null);
    }
  }

  async function handleDownloadSessionCsv(session: LessonSessionSummary) {
    if (!token) {
      return;
    }
    setError(null);
    try {
      await downloadSessionCsv(token, session.id, session.code);
    } catch (err) {
      handleFailure(err);
    }
  }

  async function handleDownloadWeekCsv() {
    if (!token) {
      return;
    }
    setError(null);
    try {
      await downloadWeekCsv(token);
    } catch (err) {
      handleFailure(err);
    }
  }

  return (
    <main className="home-page">
      <section className="home-card home-card--wide">
        <div className="lb-header-row">
          <div>
            <div className="brand-eyebrow">Панель учителя</div>
            <h1 className="home-title">Сессии уроков и мониторинг</h1>
          </div>
          {token && (
            <div className="lb-header-actions">
              <button
                type="button"
                className="btn btn--cyan btn--small"
                onClick={() => void handleDownloadWeekCsv()}
              >
                Скачать CSV Предметной недели
              </button>
              <a
                className="btn btn--secondary btn--small"
                href="/leaderboard"
                target="_blank"
                rel="noopener noreferrer"
              >
                Табло Предметной недели
              </a>
              <button type="button" className="btn btn--secondary btn--small" onClick={() => void refresh()}>
                Обновить
              </button>
              <button type="button" className="btn btn--secondary btn--small" onClick={logout}>
                Выйти
              </button>
            </div>
          )}
        </div>

        {!token ? (
          <form className="team-entry-form" onSubmit={handleLogin}>
            <label className="field field--grow">
              <span className="field-label">Пароль организатора</span>
              <input
                className="text-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              Войти
            </button>
          </form>
        ) : (
          <div className="mode-panel">
            <form className="team-entry-form" onSubmit={handleCreate}>
              <label className="field field--grow">
                <span className="field-label">Название новой Сессии урока</span>
                <input
                  className="text-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={LESSON_SESSION_TITLE_MAX_LENGTH}
                  placeholder="Например, «8Б · физика · 2-й урок»"
                  required
                />
              </label>
              <button type="submit" className="btn btn--primary" disabled={busy}>
                Создать Сессию
              </button>
            </form>

            {sessions.length === 0 ? (
              <p>Сессий пока нет. Создайте первую — код для входа Команд появится в списке.</p>
            ) : (
              <div className="ts-table-wrap">
                <table className="session-table">
                  <thead>
                    <tr>
                      <th>Код</th>
                      <th>Название</th>
                      <th>Команд</th>
                      <th>Создана</th>
                      <th>Статус</th>
                      <th>Действия</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((session) => {
                      const selected = session.id === selectedSessionId;
                      return (
                        <tr
                          key={session.id}
                          className={selected ? 'teacher-session-row--selected' : undefined}
                        >
                          <td>
                            <code className="session-code">{session.code}</code>
                          </td>
                          <td>{session.title}</td>
                          <td>{session.teamCount}</td>
                          <td>{formatCreatedAt(session.createdAtIso)}</td>
                          <td>
                            <span
                              className={`badge ${session.active ? 'badge--green' : 'badge--amber'}`}
                            >
                              {session.active ? 'Активна' : 'Закрыта'}
                            </span>
                          </td>
                          <td>
                            <div className="teacher-actions-row">
                              <button
                                type="button"
                                className={`btn btn--small ${selected ? 'btn--primary' : 'btn--secondary'}`}
                                onClick={() => void handleSelectSession(session)}
                              >
                                Мониторинг
                              </button>
                              <a
                                className="btn btn--cyan btn--small"
                                href={`/projector/${encodeURIComponent(session.code)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Экран проектора
                              </a>
                              <button
                                type="button"
                                className="btn btn--secondary btn--small"
                                onClick={() => void handleDownloadSessionCsv(session)}
                              >
                                CSV урока
                              </button>
                              <button
                                type="button"
                                className={`btn btn--small ${session.active ? 'btn--amber' : 'btn--secondary'}`}
                                onClick={() => void handleToggleSession(session)}
                                title={
                                  session.active
                                    ? 'Закрыть вход и приём зачётных попыток'
                                    : 'Открыть Сессию урока заново'
                                }
                              >
                                {session.active ? 'Завершить урок' : 'Открыть урок'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {sessionDetail && (
              <section className="teacher-detail-section" aria-label="Мониторинг Команд класса">
                <div className="teacher-detail-header">
                  <div>
                    <h2>
                      Мониторинг класса: {sessionDetail.session.title} (
                      <code>{sessionDetail.session.code}</code>)
                    </h2>
                    <p>
                      Статус: {sessionDetail.session.active ? 'урок активен' : 'сессия закрыта'} ·
                      Команд в уроке: {sessionDetail.teams.length}
                    </p>
                  </div>
                  <div className="teacher-actions-row">
                    <a
                      className="btn btn--cyan btn--small"
                      href={`/projector/${encodeURIComponent(sessionDetail.session.code)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Открыть проектор
                    </a>
                    <button
                      type="button"
                      className="btn btn--secondary btn--small"
                      onClick={() => void handleDownloadSessionCsv(sessionDetail.session)}
                    >
                      Скачать CSV урока
                    </button>
                  </div>
                </div>

                {sessionDetail.teams.length === 0 ? (
                  <p>
                    Пока ни одна Команда не вошла по коду{' '}
                    <code>{sessionDetail.session.code}</code>.
                  </p>
                ) : (
                  <div className="ts-table-wrap">
                    <table className="session-table teacher-teams-table">
                      <thead>
                        <tr>
                          <th>Команда</th>
                          <th>ПИН-код</th>
                          <th>Этап миссии</th>
                          <th>Лига</th>
                          <th>Попытки</th>
                          <th>Лучший результат</th>
                          <th>Модерация</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sessionDetail.teams.map((team) => {
                          const isEditing = editingTeamId === team.id;
                          const isBusy = moderatingTeamId === team.id;
                          const earnedLeagues = LEAGUES.filter((lg) => Boolean(team.bestResults[lg]));

                          return (
                            <tr
                              key={team.id}
                              className={team.hidden ? 'team-row--hidden' : undefined}
                            >
                              <td>
                                {isEditing ? (
                                  <form
                                    className="inline-rename-form"
                                    onSubmit={(e) => void handleRenameSubmit(e, team.id)}
                                  >
                                    <input
                                      className="text-input text-input--compact"
                                      value={editingName}
                                      onChange={(e) => setEditingName(e.target.value)}
                                      maxLength={TEAM_NAME_MAX_LENGTH}
                                      required
                                      autoFocus
                                    />
                                    <button
                                      type="submit"
                                      className="btn btn--primary btn--small"
                                      disabled={isBusy}
                                    >
                                      Сохранить
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn--secondary btn--small"
                                      onClick={() => {
                                        setEditingTeamId(null);
                                        setEditingName('');
                                      }}
                                    >
                                      Отмена
                                    </button>
                                  </form>
                                ) : (
                                  <div className="teacher-team-name-cell">
                                    <strong>{team.name}</strong>
                                    {team.hidden && (
                                      <span className="badge badge--amber">Скрыта</span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td>
                                <code className="teacher-pin">{team.pin}</code>
                              </td>
                              <td>{MISSION_STAGE_LABELS[team.currentStage]}</td>
                              <td>{LEAGUE_DESCRIPTORS[team.selectedLeague].name}</td>
                              <td>
                                <div className="teacher-attempts-cell">
                                  <span>Всего: {team.totalAttempts}</span>
                                  <span className="teacher-submeta">
                                    Ручные: {team.trainerAttempts + team.earthControlAttempts} ·
                                    Зачёт: {team.totalSubmissions}
                                  </span>
                                  {team.lastSubmission && !team.lastSubmission.passed && (
                                    <span className="teacher-submeta teacher-submeta--warn">
                                      Сбой на спуске №{team.lastSubmission.failedScenarioNumber} (
                                      {LEAGUE_DESCRIPTORS[team.lastSubmission.league].name})
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td>
                                {earnedLeagues.length === 0 ? (
                                  <span className="teacher-submeta">Нет зачёта</span>
                                ) : (
                                  <div className="teacher-best-list">
                                    {earnedLeagues.map((lg) => {
                                      const best = team.bestResults[lg]!;
                                      return (
                                        <div key={lg} className="teacher-best-item">
                                          <span className="teacher-best-league">
                                            {LEAGUE_DESCRIPTORS[lg].name}:
                                          </span>{' '}
                                          <span>{VICTORY_RANK_LABELS[best.victoryRank]}</span> ·{' '}
                                          <span className="lb-mono">
                                            КПД {best.efficiencyPercent.toFixed(2)}%
                                          </span>{' '}
                                          ·{' '}
                                          <span className="lb-mono">
                                            {formatElapsedDuration(best.elapsedTimeS)}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </td>
                              <td>
                                <div className="teacher-actions-row">
                                  <button
                                    type="button"
                                    className="btn btn--secondary btn--small"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setEditingTeamId(team.id);
                                      setEditingName(team.name);
                                    }}
                                  >
                                    Переименовать
                                  </button>
                                  <button
                                    type="button"
                                    className={`btn btn--small ${team.hidden ? 'btn--cyan' : 'btn--amber'}`}
                                    disabled={isBusy}
                                    onClick={() => void handleToggleTeamHidden(team)}
                                  >
                                    {team.hidden ? 'Вернуть' : 'Скрыть'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {sessionLeaderboard && (
                  <div className="teacher-lb-preview">
                    <div className="teacher-detail-header">
                      <h3>Публичный лидерборд урока (предпросмотр)</h3>
                      <div className="lb-league-tabs" role="tablist" aria-label="Лиги предпросмотра">
                        {LEAGUES.map((leagueId) => {
                          const descriptor = LEAGUE_DESCRIPTORS[leagueId];
                          const active = previewLeague === leagueId;
                          return (
                            <button
                              key={leagueId}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              className={`lb-league-tab ${active ? 'lb-league-tab--active' : ''}`}
                              onClick={() => setPreviewLeague(leagueId)}
                            >
                              <span>{descriptor.name}</span>
                              <span className="league-pill-limit">
                                {sessionLeaderboard.leagues[leagueId].length}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <LeaderboardTable
                      entries={sessionLeaderboard.leagues[previewLeague]}
                      league={previewLeague}
                    />
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {error && (
          <div className="team-entry-error" role="alert">
            ⚠ {error}
          </div>
        )}

        <p className="home-footer-link">
          <a href="/">← На главную</a>
        </p>
      </section>
    </main>
  );
}
