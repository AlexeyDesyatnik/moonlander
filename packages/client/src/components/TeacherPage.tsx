import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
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
import { isAbortError, LatestRequestGuard } from '../api/latestRequest.js';
import { LeaderboardTable, LeagueCountTabs } from './LeaderboardTable.js';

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

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for HTTP LAN or restricted clipboard permissions.
    }
  }
  if (typeof document === 'undefined') {
    return false;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return copied;
}

export function TeacherPage() {
  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [password, setPassword] = useState('');
  const [title, setTitle] = useState('');
  const [sessions, setSessions] = useState<readonly LessonSessionSummary[] | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [sessionDetail, setSessionDetail] = useState<TeacherSessionDetail | null>(null);
  const [sessionLeaderboard, setSessionLeaderboard] =
    useState<SessionLeaderboardResponse | null>(null);
  const [previewLeague, setPreviewLeague] = useState<League>('cadets');

  const [editingTeamId, setEditingTeamId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState<string>('');
  const [moderatingTeamId, setModeratingTeamId] = useState<number | null>(null);
  const [confirmCloseSessionId, setConfirmCloseSessionId] = useState<number | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedSessionIdRef = useRef<number | null>(null);
  const [listGuard] = useState(() => new LatestRequestGuard());
  const [detailGuard] = useState(() => new LatestRequestGuard());

  const selectSessionId = useCallback((id: number | null) => {
    selectedSessionIdRef.current = id;
    setSelectedSessionId(id);
  }, []);

  const logout = useCallback(() => {
    listGuard.cancel();
    detailGuard.cancel();
    writeStoredToken(null);
    setToken(null);
    setSessions(null);
    selectSessionId(null);
    setSessionDetail(null);
    setSessionLeaderboard(null);
    setEditingTeamId(null);
  }, [detailGuard, listGuard, selectSessionId]);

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
    async (authToken: string, targetSession: LessonSessionSummary): Promise<boolean> => {
      const req = detailGuard.start();
      try {
        const [detail, leaderboard] = await Promise.all([
          fetchTeacherSessionDetail(authToken, targetSession.id, req.signal),
          fetchSessionLeaderboard(targetSession.code, req.signal),
        ]);
        if (!req.isCurrent()) {
          return false;
        }
        setSessionDetail(detail);
        setSessionLeaderboard(leaderboard);
        return true;
      } catch (err) {
        if (!req.isCurrent() || isAbortError(err)) {
          return false;
        }
        throw err;
      }
    },
    [detailGuard],
  );

  const refresh = useCallback(
    async (preferredId?: number | null) => {
      if (!token) {
        return;
      }
      const listReq = listGuard.start();
      try {
        const list = await listLessonSessions(token, listReq.signal);
        if (!listReq.isCurrent()) {
          return;
        }
        setSessions(list);
        const targetId = preferredId !== undefined ? preferredId : selectedSessionIdRef.current;
        const resolved =
          (targetId !== null ? list.find((s) => s.id === targetId) : undefined) ?? list[0] ?? null;

        if (resolved) {
          if (resolved.id !== selectedSessionIdRef.current) {
            selectSessionId(resolved.id);
          }
          const committed = await refreshSelectedSession(token, resolved);
          if (!committed || !listReq.isCurrent()) {
            return;
          }
        } else {
          detailGuard.cancel();
          selectSessionId(null);
          setSessionDetail(null);
          setSessionLeaderboard(null);
        }
        setError(null);
      } catch (err) {
        if (!listReq.isCurrent() || isAbortError(err)) {
          return;
        }
        handleFailure(err);
      }
    },
    [token, listGuard, detailGuard, selectSessionId, refreshSelectedSession, handleFailure],
  );

  useEffect(() => {
    if (!token) {
      return;
    }
    let disposed = false;
    let timer: number | null = null;

    const poll = async () => {
      await refresh();
      if (!disposed) {
        timer = window.setTimeout(() => {
          void poll();
        }, TEACHER_POLL_MS);
      }
    };
    void poll();

    return () => {
      disposed = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      listGuard.cancel();
      detailGuard.cancel();
    };
  }, [token, refresh, listGuard, detailGuard]);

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
      listGuard.cancel();
      detailGuard.cancel();
      setSessionDetail(null);
      setSessionLeaderboard(null);
      selectSessionId(created.id);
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
      await refresh(selectedSessionIdRef.current);
    } catch (err) {
      handleFailure(err);
    }
  }

  async function handleSelectSession(session: LessonSessionSummary) {
    if (!token) {
      return;
    }
    listGuard.cancel();
    detailGuard.cancel();
    if (session.id !== selectedSessionIdRef.current) {
      setSessionDetail(null);
      setSessionLeaderboard(null);
    }
    selectSessionId(session.id);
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
      await refresh(selectedSessionIdRef.current);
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
      await refresh(selectedSessionIdRef.current);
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
      <section className="home-console home-console--wide">
        <header className="console-page-header lb-header-row">
          <div>
            <h1 className="home-title">Сессии уроков и мониторинг</h1>
            <p className="home-subtitle">Панель учителя · Moonlander</p>
          </div>
          {token && (
            <div className="lb-header-actions">
              <button
                type="button"
                className="btn btn--secondary btn--small"
                onClick={() => void handleDownloadWeekCsv()}
              >
                Скачать CSV предметной недели
              </button>
              <a
                className="btn btn--secondary btn--small"
                href="/leaderboard"
                target="_blank"
                rel="noopener noreferrer"
              >
                Табло предметной недели
              </a>
              <button type="button" className="btn btn--secondary btn--small" onClick={() => void refresh()}>
                Обновить
              </button>
              <button type="button" className="btn btn--ghost btn--small" onClick={logout}>
                Выйти
              </button>
            </div>
          )}
        </header>

        <div className="console-page-body">
          {error && (
            <div className="team-entry-error" role="alert">
              ⚠ {error}
            </div>
          )}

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
            <div className="teacher-stack">
              <form className="team-entry-form" onSubmit={handleCreate}>
                <label className="field field--grow">
                  <span className="field-label">Название новой сессии урока</span>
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
                  Создать сессию
                </button>
              </form>

              {sessions === null ? (
                !error && (
                  <div className="fetch-status" role="status">Загружаются сессии уроков…</div>
                )
              ) : sessions.length === 0 ? (
                <p>Сессий пока нет. Создайте первую — код для входа команд появится в списке.</p>
              ) : (
                <div className="ts-table-wrap">
                  <table className="session-table tabular-nums">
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
                              <div className="session-code-cell">
                                <code className="session-code">{session.code}</code>
                                <button
                                  type="button"
                                  className="btn btn--ghost btn--small"
                                  onClick={() => {
                                    void copyTextToClipboard(session.code).then((ok) => {
                                      if (ok) {
                                        setCopiedCode(session.code);
                                        window.setTimeout(() => {
                                          setCopiedCode((curr) =>
                                            curr === session.code ? null : curr,
                                          );
                                        }, 1800);
                                      } else {
                                        setError(
                                          `Не удалось скопировать код автоматически — перепишите код ${session.code} вручную.`,
                                        );
                                      }
                                    });
                                  }}
                                  title="Скопировать код сессии урока"
                                >
                                  {copiedCode === session.code ? 'Скопировано' : 'Копировать'}
                                </button>
                              </div>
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
                                  className={`btn btn--small ${selected ? 'btn--cyan' : 'btn--secondary'}`}
                                  aria-pressed={selected}
                                  onClick={() => void handleSelectSession(session)}
                                >
                                  Мониторинг
                                </button>
                                <a
                                  className="btn btn--secondary btn--small"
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
                                {session.active && confirmCloseSessionId === session.id ? (
                                  <div className="inline-confirm" role="group" aria-label="Подтвердить завершение урока">
                                    <span className="inline-confirm-text">Завершить?</span>
                                    <button
                                      type="button"
                                      className="btn btn--danger btn--small"
                                      onClick={() => {
                                        setConfirmCloseSessionId(null);
                                        void handleToggleSession(session);
                                      }}
                                    >
                                      Да
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn--secondary btn--small"
                                      onClick={() => setConfirmCloseSessionId(null)}
                                    >
                                      Отмена
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    className={`btn btn--small ${session.active ? 'btn--amber' : 'btn--secondary'}`}
                                    onClick={() => {
                                      if (session.active) {
                                        setConfirmCloseSessionId(session.id);
                                      } else {
                                        void handleToggleSession(session);
                                      }
                                    }}
                                    title={
                                      session.active
                                        ? 'Закрыть вход и приём зачётных попыток'
                                        : 'Открыть сессию урока заново'
                                    }
                                  >
                                    {session.active ? 'Завершить урок' : 'Открыть урок'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {selectedSessionId !== null && sessionDetail?.session.id !== selectedSessionId && !error && (
                <div className="fetch-status" role="status">Загружается мониторинг команд…</div>
              )}

              {sessionDetail && sessionDetail.session.id === selectedSessionId && (
                <section className="teacher-detail-section" aria-label="Мониторинг команд класса">
                  <div className="teacher-detail-header">
                    <div>
                      <h2>
                        Мониторинг класса: {sessionDetail.session.title} (
                        <code>{sessionDetail.session.code}</code>)
                      </h2>
                      <p className="home-section-hint">
                        Статус: {sessionDetail.session.active ? 'урок активен' : 'сессия закрыта'} ·
                        Команд в уроке: {sessionDetail.teams.length}
                      </p>
                    </div>
                  </div>

                  {sessionDetail.teams.length === 0 ? (
                    <p>
                      Пока ни одна команда не вошла по коду{' '}
                      <code>{sessionDetail.session.code}</code>.
                    </p>
                  ) : (
                    <div className="ts-table-wrap">
                      <table className="session-table teacher-teams-table tabular-nums">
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
                                        aria-label="Новое название команды"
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

                  {sessionLeaderboard &&
                    sessionLeaderboard.session.code === sessionDetail.session.code && (
                    <div className="teacher-lb-preview">
                      <div className="teacher-detail-header">
                        <h3>Публичный лидерборд урока (предпросмотр)</h3>
                        <LeagueCountTabs
                          selectedLeague={previewLeague}
                          leagues={sessionLeaderboard.leagues}
                          onSelectLeague={setPreviewLeague}
                          ariaLabel="Лиги предпросмотра"
                          showSpeedLimit={false}
                        />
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
        </div>

        <footer className="home-footer lb-footer-links">
          <a href="/">← На главную</a>
        </footer>
      </section>
    </main>
  );
}
