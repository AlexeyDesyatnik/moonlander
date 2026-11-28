import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { LessonError, type LessonStore } from './lessonStore.js';

export interface LessonRoutesOptions {
  readonly store: LessonStore;
  readonly organizerPassword: string | undefined;
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

function passwordsMatch(provided: string, expected: string): boolean {
  return timingSafeEqual(digest(provided), digest(expected));
}

function bearerToken(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  if (typeof header !== 'string') {
    return undefined;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match?.[1];
}

function bodyObject(request: FastifyRequest): Record<string, unknown> {
  const body = request.body;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new LessonError(400, 'Ожидается JSON-объект');
  }
  return body as Record<string, unknown>;
}

function requireString(body: Record<string, unknown>, field: string): string {
  const value = body[field];
  if (typeof value !== 'string') {
    throw new LessonError(400, `Поле «${field}» должно быть строкой`);
  }
  return value;
}

export function registerLessonRoutes(app: FastifyInstance, options: LessonRoutesOptions): void {
  const { store, organizerPassword } = options;

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof LessonError) {
      return reply.code(error.statusCode).send({ error: error.message });
    }
    return reply.send(error);
  });

  function requireTeacher(request: FastifyRequest): void {
    const token = bearerToken(request);
    if (!token || !store.resolveToken(token, 'teacher')) {
      throw new LessonError(401, 'Требуется вход организатора');
    }
  }

  app.post('/api/teacher/login', async (request, reply) => {
    if (!organizerPassword) {
      throw new LessonError(503, 'Пароль организатора не задан в окружении сервера');
    }
    const password = requireString(bodyObject(request), 'password');
    if (!passwordsMatch(password, organizerPassword)) {
      throw new LessonError(401, 'Неверный пароль организатора');
    }
    return reply.send({ token: store.issueToken('teacher') });
  });

  app.post('/api/teacher/sessions', async (request, reply) => {
    requireTeacher(request);
    const title = requireString(bodyObject(request), 'title');
    return reply.code(201).send(store.createSession(title));
  });

  app.get('/api/teacher/sessions', async (request) => {
    requireTeacher(request);
    return { sessions: store.listSessions() };
  });

  app.patch('/api/teacher/sessions/:id', async (request) => {
    requireTeacher(request);
    const id = Number((request.params as { id: string }).id);
    const { active } = bodyObject(request);
    if (!Number.isInteger(id) || typeof active !== 'boolean') {
      throw new LessonError(400, 'Ожидается поле «active» типа boolean');
    }
    return store.setSessionActive(id, active);
  });

  // ---- team entry and recovery (no accounts: session code + team name / PIN) -------------------

  app.get('/api/lesson-sessions/:code/teams', async (request) => {
    const { code } = request.params as { code: string };
    return { teams: store.listTeamNames(code) };
  });

  app.post('/api/teams/join', async (request, reply) => {
    const body = bodyObject(request);
    const response = store.joinTeam(
      requireString(body, 'sessionCode'),
      requireString(body, 'teamName'),
    );
    return reply.code(201).send(response);
  });

  app.post('/api/teams/recover', async (request) => {
    const body = bodyObject(request);
    const teamId = body.teamId;
    if (typeof teamId !== 'number' || !Number.isInteger(teamId)) {
      throw new LessonError(400, 'Выберите Команду');
    }
    return store.recoverTeam(
      requireString(body, 'sessionCode'),
      teamId,
      requireString(body, 'pin'),
    );
  });

  // ---- authenticated team endpoints -----------------------------------------------------------

  function requireTeam(request: FastifyRequest): { teamId: number; token: string } {
    const token = bearerToken(request);
    const resolved = token ? store.resolveToken(token, 'team') : undefined;
    if (!token || !resolved || resolved.teamId === null) {
      throw new LessonError(401, 'Сеанс Команды недействителен. Войдите заново.');
    }
    return { teamId: resolved.teamId, token };
  }

  app.get('/api/team/session', async (request) => {
    const { teamId, token } = requireTeam(request);
    return store.getTeamSession(teamId, token);
  });

  app.put('/api/team/progress', async (request, reply) => {
    const { teamId } = requireTeam(request);
    store.saveProgress(teamId, request.body);
    return reply.code(204).send();
  });

  app.put('/api/team/drafts/:league', async (request) => {
    const { teamId } = requireTeam(request);
    const { league } = request.params as { league: string };
    const draft = store.saveDraft(teamId, league, request.body);
    return { updatedAtIso: draft.updatedAtIso };
  });
}
