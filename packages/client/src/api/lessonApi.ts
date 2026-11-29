import type {
  AutopilotProgram,
  League,
  LessonSessionSummary,
  SessionLeaderboardResponse,
  SessionTeamName,
  TeacherSessionDetail,
  TeacherTeamModerationUpdate,
  TeacherTeamSummary,
  TeamDraftUpdate,
  TeamJoinResponse,
  TeamProgressUpdate,
  TeamSessionPayload,
  TeamTestSeriesSubmissionResponse,
  WeekLeaderboardResponse,
} from '@moonlander/shared';
import { isAbortError } from './latestRequest.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const NETWORK_ERROR_MESSAGE = 'Нет связи с сервером';

interface RequestOptions {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
  readonly token?: string;
  readonly body?: unknown;
  readonly keepalive?: boolean;
  readonly signal?: AbortSignal;
}

async function fetchChecked(path: string, options: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (options.token) {
    headers.authorization = `Bearer ${options.token}`;
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      keepalive: options.keepalive,
      signal: options.signal,
    });
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    throw new ApiError(0, NETWORK_ERROR_MESSAGE);
  }

  if (!response.ok) {
    let message = `Ошибка сервера (${response.status})`;
    try {
      const payload: unknown = await response.json();
      if (typeof payload === 'object' && payload !== null && 'error' in payload) {
        message = String((payload as { error: unknown }).error);
      }
    } catch (err) {
      if (isAbortError(err)) {
        throw err;
      }
      // Non-JSON body (e.g. a proxy error page): fall through to status fallback.
    }
    throw new ApiError(response.status, message);
  }

  return response;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await fetchChecked(path, options);
  if (response.status === 204) {
    return undefined as T;
  }
  try {
    return (await response.json()) as T;
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    throw new ApiError(response.status, `Ошибка сервера (${response.status})`);
  }
}

// ---- teacher panel ---------------------------------------------------------------------------

export async function teacherLogin(password: string): Promise<string> {
  const result = await request<{ token: string }>('/api/teacher/login', {
    method: 'POST',
    body: { password },
  });
  return result.token;
}

export async function listLessonSessions(
  token: string,
  signal?: AbortSignal,
): Promise<LessonSessionSummary[]> {
  const result = await request<{ sessions: LessonSessionSummary[] }>('/api/teacher/sessions', {
    token,
    signal,
  });
  return result.sessions;
}

export function createLessonSession(token: string, title: string): Promise<LessonSessionSummary> {
  return request<LessonSessionSummary>('/api/teacher/sessions', {
    method: 'POST',
    token,
    body: { title },
  });
}

export function setLessonSessionActive(
  token: string,
  sessionId: number,
  active: boolean,
): Promise<LessonSessionSummary> {
  return request<LessonSessionSummary>(`/api/teacher/sessions/${sessionId}`, {
    method: 'PATCH',
    token,
    body: { active },
  });
}

// ---- team entry and recovery -----------------------------------------------------------------

export function joinTeam(sessionCode: string, teamName: string): Promise<TeamJoinResponse> {
  return request<TeamJoinResponse>('/api/teams/join', {
    method: 'POST',
    body: { sessionCode, teamName },
  });
}

export async function listSessionTeams(sessionCode: string): Promise<SessionTeamName[]> {
  const result = await request<{ teams: SessionTeamName[] }>(
    `/api/lesson-sessions/${encodeURIComponent(sessionCode.trim())}/teams`,
  );
  return result.teams;
}

export function recoverTeam(
  sessionCode: string,
  teamId: number,
  pin: string,
): Promise<TeamSessionPayload> {
  return request<TeamSessionPayload>('/api/teams/recover', {
    method: 'POST',
    body: { sessionCode, teamId, pin },
  });
}

// ---- authenticated team endpoints ------------------------------------------------------------

export function fetchTeamSession(token: string): Promise<TeamSessionPayload> {
  return request<TeamSessionPayload>('/api/team/session', { token });
}

export function putTeamProgress(
  token: string,
  update: TeamProgressUpdate,
  keepalive = false,
): Promise<void> {
  return request<void>('/api/team/progress', { method: 'PUT', token, body: update, keepalive });
}

export function putTeamDraft(
  token: string,
  league: string,
  update: TeamDraftUpdate,
  keepalive = false,
): Promise<{ updatedAtIso: string }> {
  return request<{ updatedAtIso: string }>(`/api/team/drafts/${league}`, {
    method: 'PUT',
    token,
    body: update,
    keepalive,
  });
}

export function submitTeamTestSeries(
  token: string,
  league: League,
  program: AutopilotProgram,
): Promise<TeamTestSeriesSubmissionResponse> {
  return request<TeamTestSeriesSubmissionResponse>(`/api/team/submissions/${league}`, {
    method: 'POST',
    token,
    body: { program },
  });
}

// ---- public leaderboards & teacher monitoring / moderation / CSV -----------------------------

export function fetchSessionLeaderboard(
  sessionCode: string,
  signal?: AbortSignal,
): Promise<SessionLeaderboardResponse> {
  return request<SessionLeaderboardResponse>(
    `/api/leaderboards/sessions/${encodeURIComponent(sessionCode.trim())}`,
    { signal },
  );
}

export function fetchWeekLeaderboard(signal?: AbortSignal): Promise<WeekLeaderboardResponse> {
  return request<WeekLeaderboardResponse>('/api/leaderboards/week', { signal });
}

export function fetchTeacherSessionDetail(
  token: string,
  sessionId: number,
  signal?: AbortSignal,
): Promise<TeacherSessionDetail> {
  return request<TeacherSessionDetail>(`/api/teacher/sessions/${sessionId}`, { token, signal });
}

export function moderateTeacherTeam(
  token: string,
  teamId: number,
  update: TeacherTeamModerationUpdate,
): Promise<TeacherTeamSummary> {
  return request<TeacherTeamSummary>(`/api/teacher/teams/${teamId}`, {
    method: 'PATCH',
    token,
    body: update,
  });
}

async function downloadAuthenticatedCsv(
  path: string,
  token: string,
  filename: string,
): Promise<void> {
  const response = await fetchChecked(path, { token });
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

export function downloadSessionCsv(
  token: string,
  sessionId: number,
  sessionCode: string,
): Promise<void> {
  return downloadAuthenticatedCsv(
    `/api/teacher/sessions/${sessionId}/export.csv`,
    token,
    `moonlander-session-${sessionCode}.csv`,
  );
}

export function downloadWeekCsv(token: string): Promise<void> {
  return downloadAuthenticatedCsv('/api/teacher/export/week.csv', token, 'moonlander-week.csv');
}
