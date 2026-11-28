import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  LESSON_SESSION_TITLE_MAX_LENGTH,
  type LessonSessionSummary,
} from '@moonlander/shared';
import {
  ApiError,
  createLessonSession,
  listLessonSessions,
  setLessonSessionActive,
  teacherLogin,
} from '../api/lessonApi.js';

const TEACHER_TOKEN_KEY = 'moonlander:teacher-token:v1';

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
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const logout = useCallback(() => {
    writeStoredToken(null);
    setToken(null);
    setSessions([]);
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

  const refresh = useCallback(async () => {
    if (!token) {
      return;
    }
    try {
      setSessions(await listLessonSessions(token));
    } catch (err) {
      handleFailure(err);
    }
  }, [token, handleFailure]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
      await createLessonSession(token, title);
      setTitle('');
      await refresh();
    } catch (err) {
      handleFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggle(session: LessonSessionSummary) {
    if (!token) {
      return;
    }
    setError(null);
    try {
      await setLessonSessionActive(token, session.id, !session.active);
      await refresh();
    } catch (err) {
      handleFailure(err);
    }
  }

  return (
    <main className="home-page">
      <section className="home-card">
        <div className="brand-eyebrow">Панель учителя</div>
        <h1 className="home-title">Сессии уроков</h1>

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
              <button type="button" className="btn btn--secondary" onClick={() => void refresh()}>
                Обновить
              </button>
              <button type="button" className="btn btn--secondary" onClick={logout}>
                Выйти
              </button>
            </form>

            {sessions.length === 0 ? (
              <p>Сессий пока нет. Создайте первую — код для входа Команд появится в списке.</p>
            ) : (
              <table className="session-table">
                <thead>
                  <tr>
                    <th>Код</th>
                    <th>Название</th>
                    <th>Команд</th>
                    <th>Создана</th>
                    <th>Вход</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((session) => (
                    <tr key={session.id}>
                      <td>
                        <code className="session-code">{session.code}</code>
                      </td>
                      <td>{session.title}</td>
                      <td>{session.teamCount}</td>
                      <td>{formatCreatedAt(session.createdAtIso)}</td>
                      <td>
                        <button
                          type="button"
                          className={`btn btn--small ${session.active ? 'btn--cyan' : 'btn--secondary'}`}
                          onClick={() => void handleToggle(session)}
                          title={session.active ? 'Закрыть вход для новых Команд' : 'Открыть вход'}
                        >
                          {session.active ? 'Открыт' : 'Закрыт'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
