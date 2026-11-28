import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

const ORGANIZER_PASSWORD = 'correct-horse';

describe('Seam 2: lesson sessions, team entry, PIN recovery and server autosave', () => {
  const tempDirs: string[] = [];
  const openApps: FastifyInstance[] = [];

  afterEach(async () => {
    while (openApps.length > 0) {
      await openApps.pop()!.close();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function createTempDbPath(): string {
    const dir = mkdtempSync(join(tmpdir(), 'moonlander-db-'));
    tempDirs.push(dir);
    return join(dir, 'moonlander.db');
  }

  async function startApp(
    databasePath: string = createTempDbPath(),
    organizerPassword: string | undefined = ORGANIZER_PASSWORD,
  ): Promise<FastifyInstance> {
    const app = await createApp({ databasePath, organizerPassword });
    openApps.push(app);
    return app;
  }

  async function teacherToken(app: FastifyInstance): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/teacher/login',
      payload: { password: ORGANIZER_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    return res.json().token as string;
  }

  async function createLessonSession(
    app: FastifyInstance,
    token: string,
    title: string,
  ): Promise<{ id: number; code: string; title: string; active: boolean }> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/teacher/sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: { title },
    });
    expect(res.statusCode).toBe(201);
    return res.json();
  }

  async function joinTeam(
    app: FastifyInstance,
    code: string,
    teamName: string,
  ): Promise<{ statusCode: number; body: any }> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/teams/join',
      payload: { sessionCode: code, teamName },
    });
    return { statusCode: res.statusCode, body: res.json() };
  }

  describe('team entry', () => {
    it('lets a team join an active session by code and name and returns token, PIN and per-League crafts', async () => {
      const app = await startApp();
      const lesson = await createLessonSession(app, await teacherToken(app), '8Б физика');

      const { statusCode, body } = await joinTeam(app, lesson.code, 'Лунатики');

      expect(statusCode).toBe(201);
      expect(typeof body.token).toBe('string');
      expect(body.pin).toMatch(/^\d{4}$/);
      expect(body.team.name).toBe('Лунатики');
      expect(body.session).toEqual({ code: lesson.code, title: '8Б физика' });
      expect(Object.keys(body.crafts).sort()).toEqual(['cadets', 'engineers', 'testers']);
      expect(body.crafts.cadets.league).toBe('cadets');
      expect(body.crafts.engineers.softLandingMaxSpeedMs).toBe(2);
      expect(body.crafts.testers.maxThrustRateNPerS).toBeGreaterThan(0);
      expect(body.state.selectedLeague).toBe('cadets');
      expect(body.state.progression.currentStage).toBe('trainer');
      expect(body.state.progression.unlockedStages).toEqual(['trainer']);
      expect(body.state.drafts).toEqual({});
    });

    it('accepts the session code case-insensitively and counts the team for the teacher', async () => {
      const app = await startApp();
      const token = await teacherToken(app);
      const lesson = await createLessonSession(app, token, '8Б физика');

      const { statusCode } = await joinTeam(app, ` ${lesson.code.toLowerCase()} `, 'Орбита');
      expect(statusCode).toBe(201);

      const list = await app.inject({
        method: 'GET',
        url: '/api/teacher/sessions',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(list.json().sessions[0].teamCount).toBe(1);
    });

    it('issues different craft configurations to different teams', async () => {
      const app = await startApp();
      const lesson = await createLessonSession(app, await teacherToken(app), '8Б физика');

      const crafts = [];
      for (let i = 0; i < 12; i += 1) {
        const { statusCode, body } = await joinTeam(app, lesson.code, `Команда ${i}`);
        expect(statusCode).toBe(201);
        crafts.push(JSON.stringify(body.crafts.cadets));
      }
      expect(new Set(crafts).size).toBe(crafts.length);
    });

    it('rejects an unknown session code, a closed session and a duplicate or blank team name', async () => {
      const app = await startApp();
      const token = await teacherToken(app);
      const lesson = await createLessonSession(app, token, '8Б физика');

      expect((await joinTeam(app, 'ZZZZZZ', 'Лунатики')).statusCode).toBe(404);
      expect((await joinTeam(app, lesson.code, '   ')).statusCode).toBe(400);

      expect((await joinTeam(app, lesson.code, 'Лунатики')).statusCode).toBe(201);
      expect((await joinTeam(app, lesson.code, ' лунатики ')).statusCode).toBe(409);

      const close = await app.inject({
        method: 'PATCH',
        url: `/api/teacher/sessions/${lesson.id}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { active: false },
      });
      expect(close.statusCode).toBe(200);
      expect(close.json().active).toBe(false);
      expect((await joinTeam(app, lesson.code, 'Опоздавшие')).statusCode).toBe(403);
    });

    it('allows the same team name in parallel sessions', async () => {
      const app = await startApp();
      const token = await teacherToken(app);
      const a = await createLessonSession(app, token, '8Б физика');
      const b = await createLessonSession(app, token, '10А информатика');

      expect((await joinTeam(app, a.code, 'Лунатики')).statusCode).toBe(201);
      expect((await joinTeam(app, b.code, 'Лунатики')).statusCode).toBe(201);
    });
  });

  const TOKEN_HEADER = (token: string) => ({ authorization: `Bearer ${token}` });

  const SAMPLE_PROGRAM = {
    version: 1,
    statements: [{ kind: 'set_throttle', value: { kind: 'number', value: 42 } }],
  };
  const SAMPLE_BLOCKLY = { blocks: { languageVersion: 0, blocks: [{ type: 'sample', id: 'abc' }] } };

  async function saveDraft(
    app: FastifyInstance,
    token: string,
    league: string,
    payload: unknown,
  ) {
    return app.inject({
      method: 'PUT',
      url: `/api/team/drafts/${league}`,
      headers: TOKEN_HEADER(token),
      payload: payload as object,
    });
  }

  async function fetchTeamSession(app: FastifyInstance, token: string) {
    return app.inject({
      method: 'GET',
      url: '/api/team/session',
      headers: TOKEN_HEADER(token),
    });
  }

  describe('server autosave', () => {
    it('stores mission progress, selected League and per-League Autopilot drafts for the team', async () => {
      const app = await startApp();
      const lesson = await createLessonSession(app, await teacherToken(app), '8Б физика');
      const { body: team } = await joinTeam(app, lesson.code, 'Лунатики');

      const progression = {
        currentStage: 'earth_control',
        unlockedStages: ['trainer', 'earth_control'],
        trainerAttempts: 3,
        trainerSoftLandings: 1,
        trainerSkipped: false,
        earthControlAttempts: 2,
        earthControlSoftLandings: 0,
      };
      const progress = await app.inject({
        method: 'PUT',
        url: '/api/team/progress',
        headers: TOKEN_HEADER(team.token),
        payload: { progression, selectedLeague: 'engineers' },
      });
      expect(progress.statusCode).toBe(204);

      const cadetsDraft = await saveDraft(app, team.token, 'cadets', {
        program: SAMPLE_PROGRAM,
        blocklyState: SAMPLE_BLOCKLY,
      });
      expect(cadetsDraft.statusCode).toBe(200);
      expect(typeof cadetsDraft.json().updatedAtIso).toBe('string');

      const session = await fetchTeamSession(app, team.token);
      expect(session.statusCode).toBe(200);
      const state = session.json().state;
      expect(state.selectedLeague).toBe('engineers');
      expect(state.progression).toEqual(progression);
      expect(state.drafts.cadets.program).toEqual(SAMPLE_PROGRAM);
      expect(state.drafts.cadets.blocklyState).toEqual(SAMPLE_BLOCKLY);
      expect(state.drafts.engineers).toBeUndefined();
      expect(state.drafts.testers).toBeUndefined();
      expect(session.json().crafts).toEqual(team.crafts);
    });

    it('keeps drafts of different Leagues and different teams independent', async () => {
      const app = await startApp();
      const lesson = await createLessonSession(app, await teacherToken(app), '8Б физика');
      const { body: a } = await joinTeam(app, lesson.code, 'Лунатики');
      const { body: b } = await joinTeam(app, lesson.code, 'Орбита');

      const otherProgram = { version: 1, statements: [] };
      await saveDraft(app, a.token, 'cadets', { program: SAMPLE_PROGRAM, blocklyState: SAMPLE_BLOCKLY });
      await saveDraft(app, a.token, 'testers', { program: otherProgram, blocklyState: {} });

      const stateA = (await fetchTeamSession(app, a.token)).json().state;
      expect(stateA.drafts.cadets.program).toEqual(SAMPLE_PROGRAM);
      expect(stateA.drafts.testers.program).toEqual(otherProgram);
      expect(stateA.drafts.engineers).toBeUndefined();

      const stateB = (await fetchTeamSession(app, b.token)).json().state;
      expect(stateB.drafts).toEqual({});
    });

    it('rejects unauthenticated or malformed autosave requests', async () => {
      const app = await startApp();
      const lesson = await createLessonSession(app, await teacherToken(app), '8Б физика');
      const { body: team } = await joinTeam(app, lesson.code, 'Лунатики');

      const anon = await app.inject({
        method: 'PUT',
        url: '/api/team/drafts/cadets',
        payload: { program: SAMPLE_PROGRAM, blocklyState: SAMPLE_BLOCKLY },
      });
      expect(anon.statusCode).toBe(401);
      expect((await fetchTeamSession(app, 'bogus')).statusCode).toBe(401);

      const teacherAsTeam = await fetchTeamSession(app, await teacherToken(app));
      expect(teacherAsTeam.statusCode).toBe(401);

      const badLeague = await saveDraft(app, team.token, 'veterans', {
        program: SAMPLE_PROGRAM,
        blocklyState: SAMPLE_BLOCKLY,
      });
      expect(badLeague.statusCode).toBe(404);

      const badDraft = await saveDraft(app, team.token, 'cadets', { program: 'oops', blocklyState: {} });
      expect(badDraft.statusCode).toBe(400);

      const badProgress = await app.inject({
        method: 'PUT',
        url: '/api/team/progress',
        headers: TOKEN_HEADER(team.token),
        payload: {
          progression: { currentStage: 'autopilot', unlockedStages: ['trainer'] },
          selectedLeague: 'cadets',
        },
      });
      expect(badProgress.statusCode).toBe(400);

      const badProgressLeague = await app.inject({
        method: 'PUT',
        url: '/api/team/progress',
        headers: TOKEN_HEADER(team.token),
        payload: { progression: team.state.progression, selectedLeague: 'veterans' },
      });
      expect(badProgressLeague.statusCode).toBe(400);
    });
  });

  describe('PIN recovery', () => {
    async function recover(app: FastifyInstance, code: string, teamId: number, pin: string) {
      return app.inject({
        method: 'POST',
        url: '/api/teams/recover',
        payload: { sessionCode: code, teamId, pin },
      });
    }

    it('lists existing teams of a session by name so one can be picked for recovery', async () => {
      const app = await startApp();
      const lesson = await createLessonSession(app, await teacherToken(app), '8Б физика');
      await joinTeam(app, lesson.code, 'Орбита');
      await joinTeam(app, lesson.code, 'Лунатики');

      const res = await app.inject({ method: 'GET', url: `/api/lesson-sessions/${lesson.code}/teams` });
      expect(res.statusCode).toBe(200);
      const names = (res.json().teams as Array<{ id: number; name: string }>).map((t) => t.name);
      expect(names.sort()).toEqual(['Лунатики', 'Орбита']);
      expect(JSON.stringify(res.json())).not.toContain('pin');

      const unknown = await app.inject({ method: 'GET', url: '/api/lesson-sessions/ZZZZZZ/teams' });
      expect(unknown.statusCode).toBe(404);
    });

    it('restores progress, drafts and the same craft configurations with the correct PIN, even after a server restart', async () => {
      const databasePath = createTempDbPath();
      const firstApp = await startApp(databasePath);
      const lesson = await createLessonSession(firstApp, await teacherToken(firstApp), '8Б физика');
      const { body: team } = await joinTeam(firstApp, lesson.code, 'Лунатики');

      const progression = {
        currentStage: 'autopilot',
        unlockedStages: ['trainer', 'earth_control', 'autopilot'],
        trainerAttempts: 4,
        trainerSoftLandings: 2,
        trainerSkipped: false,
        earthControlAttempts: 3,
        earthControlSoftLandings: 1,
      };
      await firstApp.inject({
        method: 'PUT',
        url: '/api/team/progress',
        headers: TOKEN_HEADER(team.token),
        payload: { progression, selectedLeague: 'testers' },
      });
      await saveDraft(firstApp, team.token, 'testers', {
        program: SAMPLE_PROGRAM,
        blocklyState: SAMPLE_BLOCKLY,
      });
      await firstApp.close();
      openApps.pop();

      const secondApp = await startApp(databasePath);
      const res = await recover(secondApp, lesson.code.toLowerCase(), team.team.id, team.pin);
      expect(res.statusCode).toBe(200);
      const restored = res.json();

      expect(restored.team).toEqual(team.team);
      expect(restored.crafts).toEqual(team.crafts);
      expect(restored.state.selectedLeague).toBe('testers');
      expect(restored.state.progression).toEqual(progression);
      expect(restored.state.drafts.testers.program).toEqual(SAMPLE_PROGRAM);
      expect(restored.state.drafts.testers.blocklyState).toEqual(SAMPLE_BLOCKLY);

      // The freshly issued token works on the "new PC".
      expect(restored.token).not.toBe(team.token);
      expect((await fetchTeamSession(secondApp, restored.token)).statusCode).toBe(200);
    });

    it('refuses a wrong PIN without leaking any team data', async () => {
      const app = await startApp();
      const lesson = await createLessonSession(app, await teacherToken(app), '8Б физика');
      const { body: team } = await joinTeam(app, lesson.code, 'Лунатики');
      const wrongPin = team.pin === '0000' ? '0001' : '0000';

      const res = await recover(app, lesson.code, team.team.id, wrongPin);
      expect(res.statusCode).toBe(403);
      expect(res.json().token).toBeUndefined();
      expect(res.json().state).toBeUndefined();
      expect(res.json().crafts).toBeUndefined();
    });

    it('locks recovery of a team after repeated wrong PINs, even for the correct PIN', async () => {
      const app = await startApp();
      const lesson = await createLessonSession(app, await teacherToken(app), '8Б физика');
      const { body: team } = await joinTeam(app, lesson.code, 'Лунатики');
      const wrongPin = team.pin === '0000' ? '0001' : '0000';

      for (let i = 0; i < 5; i += 1) {
        expect((await recover(app, lesson.code, team.team.id, wrongPin)).statusCode).toBe(403);
      }
      expect((await recover(app, lesson.code, team.team.id, team.pin)).statusCode).toBe(429);
    });

    it('does not recover a team through another session code', async () => {
      const app = await startApp();
      const token = await teacherToken(app);
      const a = await createLessonSession(app, token, '8Б физика');
      const b = await createLessonSession(app, token, '10А информатика');
      const { body: team } = await joinTeam(app, a.code, 'Лунатики');

      expect((await recover(app, b.code, team.team.id, team.pin)).statusCode).toBe(404);
    });
  });

  describe('storage', () => {
    it('keeps the SQLite database in WAL mode', async () => {
      const databasePath = createTempDbPath();
      await startApp(databasePath);

      const db = new DatabaseSync(databasePath);
      try {
        expect(db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
      } finally {
        db.close();
      }
    });
  });

  describe('teacher panel', () => {
    it('rejects a wrong organizer password and accepts the configured one', async () => {
      const app = await startApp();

      const wrong = await app.inject({
        method: 'POST',
        url: '/api/teacher/login',
        payload: { password: 'nope' },
      });
      expect(wrong.statusCode).toBe(401);

      const ok = await app.inject({
        method: 'POST',
        url: '/api/teacher/login',
        payload: { password: ORGANIZER_PASSWORD },
      });
      expect(ok.statusCode).toBe(200);
      expect(typeof ok.json().token).toBe('string');
    });

    it('refuses teacher login when no organizer password is configured', async () => {
      const app = await startApp(undefined, '');
      const res = await app.inject({
        method: 'POST',
        url: '/api/teacher/login',
        payload: { password: '' },
      });
      expect(res.statusCode).toBe(503);
    });

    it('requires teacher authorization to create and list lesson sessions', async () => {
      const app = await startApp();

      const createAnon = await app.inject({
        method: 'POST',
        url: '/api/teacher/sessions',
        payload: { title: '8Б физика' },
      });
      expect(createAnon.statusCode).toBe(401);

      const listAnon = await app.inject({ method: 'GET', url: '/api/teacher/sessions' });
      expect(listAnon.statusCode).toBe(401);

      const listBadToken = await app.inject({
        method: 'GET',
        url: '/api/teacher/sessions',
        headers: { authorization: 'Bearer not-a-real-token' },
      });
      expect(listBadToken.statusCode).toBe(401);
    });

    it('creates parallel titled lesson sessions with distinct unambiguous short codes', async () => {
      const app = await startApp();
      const token = await teacherToken(app);

      const first = await createLessonSession(app, token, '8Б физика');
      const second = await createLessonSession(app, token, '10А информатика');

      expect(first.title).toBe('8Б физика');
      expect(first.active).toBe(true);
      for (const session of [first, second]) {
        expect(session.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
      }
      expect(first.code).not.toBe(second.code);

      const list = await app.inject({
        method: 'GET',
        url: '/api/teacher/sessions',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(list.statusCode).toBe(200);
      const sessions = list.json().sessions as Array<{ code: string; title: string; teamCount: number }>;
      expect(sessions.map((s) => s.code).sort()).toEqual([first.code, second.code].sort());
      expect(sessions.every((s) => s.teamCount === 0)).toBe(true);
    });

    it('rejects a blank lesson session title', async () => {
      const app = await startApp();
      const token = await teacherToken(app);
      const res = await app.inject({
        method: 'POST',
        url: '/api/teacher/sessions',
        headers: { authorization: `Bearer ${token}` },
        payload: { title: '   ' },
      });
      expect(res.statusCode).toBe(400);
    });
  });
});
