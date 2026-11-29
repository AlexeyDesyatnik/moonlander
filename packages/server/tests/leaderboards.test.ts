import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AutopilotProgram } from '@moonlander/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

const ORGANIZER_PASSWORD = 'correct-horse';

/**
 * In Cadets (soft-landing limit 5 m/s), touching down around ~3.3 m/s uses strictly less fuel
 * than the reference zero-speed burn, so landing efficiency clamps to exact 100% with Return Reserve met
 * across any generated craft config — enabling deterministic elapsed-time tie-break tests.
 */
function makeCadetsHundredPercentProgram(): AutopilotProgram {
  return {
    version: 1,
    statements: [
      {
        kind: 'set_local',
        name: 'a_brake',
        value: { kind: 'formula', expression: 'F_max / m_0 - g' },
      },
      {
        kind: 'set_local',
        name: 'h_stop',
        value: { kind: 'formula', expression: 'max(0, (v^2 - 11.0) / (2 * a_brake))' },
      },
      {
        kind: 'if',
        branches: [
          {
            condition: {
              kind: 'logical',
              op: 'and',
              left: {
                kind: 'compare',
                op: 'gt',
                left: { kind: 'sensor', sensor: 'descent_speed' },
                right: { kind: 'number', value: 3.3 },
              },
              right: {
                kind: 'compare',
                op: 'lte',
                left: { kind: 'sensor', sensor: 'altitude' },
                right: { kind: 'formula', expression: 'h_stop + v * 0.12' },
              },
            },
            body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
          },
        ],
        elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
      },
    ],
  };
}

function makeEngineersOptimalProgram(burnLeadFactor = 0.96): AutopilotProgram {
  return {
    version: 1,
    statements: [
      {
        kind: 'set_local',
        name: 'a_brake',
        value: { kind: 'formula', expression: 'F_max / m_0 - g' },
      },
      {
        kind: 'set_local',
        name: 'h_stop',
        value: { kind: 'formula', expression: 'v^2 / (2 * a_brake)' },
      },
      {
        kind: 'if',
        branches: [
          {
            condition: {
              kind: 'logical',
              op: 'and',
              left: {
                kind: 'compare',
                op: 'lt',
                left: { kind: 'sensor', sensor: 'altitude' },
                right: { kind: 'number', value: 15 },
              },
              right: {
                kind: 'compare',
                op: 'gt',
                left: { kind: 'sensor', sensor: 'descent_speed' },
                right: { kind: 'number', value: 0.8 },
              },
            },
            body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
          },
          {
            condition: {
              kind: 'logical',
              op: 'and',
              left: {
                kind: 'compare',
                op: 'gt',
                left: { kind: 'sensor', sensor: 'descent_speed' },
                right: { kind: 'number', value: 1 },
              },
              right: {
                kind: 'compare',
                op: 'gte',
                left: { kind: 'local_var', name: 'h_stop' },
                right: { kind: 'formula', expression: `h * ${burnLeadFactor}` },
              },
            },
            body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
          },
        ],
        elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
      },
    ],
  };
}

function makeWastefulOneWayProgram(): AutopilotProgram {
  return {
    version: 1,
    statements: [
      {
        kind: 'if',
        branches: [
          {
            condition: {
              kind: 'logical',
              op: 'and',
              left: {
                kind: 'compare',
                op: 'lt',
                left: { kind: 'sensor', sensor: 'altitude' },
                right: { kind: 'number', value: 45 },
              },
              right: {
                kind: 'compare',
                op: 'gt',
                left: { kind: 'sensor', sensor: 'descent_speed' },
                right: { kind: 'number', value: 1.2 },
              },
            },
            body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
          },
          {
            condition: {
              kind: 'logical',
              op: 'and',
              left: {
                kind: 'compare',
                op: 'lt',
                left: { kind: 'sensor', sensor: 'altitude' },
                right: { kind: 'number', value: 320 },
              },
              right: {
                kind: 'compare',
                op: 'gt',
                left: { kind: 'sensor', sensor: 'descent_speed' },
                right: { kind: 'number', value: 12 },
              },
            },
            body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
          },
        ],
        elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
      },
    ],
  };
}

function makeTestersClosedLoopProgram(): AutopilotProgram {
  return {
    version: 1,
    statements: [
      {
        kind: 'set_local',
        name: 'a_ref',
        value: { kind: 'formula', expression: '0.85 * (F_max / m_0 - g)' },
      },
      {
        kind: 'set_local',
        name: 't_ramp',
        value: { kind: 'formula', expression: '(F_max - F) / max(dF_dt, 1)' },
      },
      {
        kind: 'set_local',
        name: 'dv_spool',
        value: { kind: 'formula', expression: '(0.5 * (F_max - F) * t_ramp) / m' },
      },
      {
        kind: 'set_local',
        name: 'v_eff',
        value: { kind: 'formula', expression: 'max(0, v + dv_spool)' },
      },
      {
        kind: 'set_local',
        name: 'h_burn',
        value: { kind: 'formula', expression: '(v_eff^2 - 0.25) / (2 * a_ref)' },
      },
      {
        kind: 'if',
        branches: [
          {
            condition: {
              kind: 'compare',
              op: 'lte',
              left: { kind: 'sensor', sensor: 'altitude' },
              right: { kind: 'formula', expression: 'h_burn + v * 0.1' },
            },
            body: [{ kind: 'set_memory', slot: 'mem1', value: { kind: 'number', value: 1 } }],
          },
        ],
      },
      {
        kind: 'if',
        branches: [
          {
            condition: {
              kind: 'compare',
              op: 'eq',
              left: { kind: 'memory_get', slot: 'mem1' },
              right: { kind: 'number', value: 1 },
            },
            body: [
              {
                kind: 'set_local',
                name: 'v_target',
                value: { kind: 'formula', expression: 'sqrt(0.45^2 + 2 * a_ref * max(0, h))' },
              },
              {
                kind: 'set_local',
                name: 'u_cmd',
                value: {
                  kind: 'formula',
                  expression: '(m * (g + a_ref + (v - v_target) * 2.5) / F_max) * 100',
                },
              },
              {
                kind: 'if',
                branches: [
                  {
                    condition: {
                      kind: 'compare',
                      op: 'lt',
                      left: { kind: 'local_var', name: 'u_cmd' },
                      right: { kind: 'formula', expression: 'u_min * 0.5' },
                    },
                    body: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
                  },
                ],
                elseBody: [{ kind: 'set_throttle', value: { kind: 'local_var', name: 'u_cmd' } }],
              },
            ],
          },
        ],
        elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
      },
    ],
  };
}

const CRASH_PROGRAM: AutopilotProgram = {
  version: 1,
  statements: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
};

describe('Seam 2: leaderboards, projector screen, teacher monitoring, moderation and CSV export', () => {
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
    const dir = mkdtempSync(join(tmpdir(), 'moonlander-lb-'));
    tempDirs.push(dir);
    return join(dir, 'moonlander.db');
  }

  async function startApp(clock: { ms: number }, databasePath = createTempDbPath()): Promise<FastifyInstance> {
    const app = await createApp({
      databasePath,
      organizerPassword: ORGANIZER_PASSWORD,
      now: () => clock.ms,
    });
    openApps.push(app);
    return app;
  }

  async function loginTeacher(app: FastifyInstance): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/teacher/login',
      payload: { password: ORGANIZER_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    return res.json().token as string;
  }

  async function createLessonSession(app: FastifyInstance, teacherToken: string, title: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/teacher/sessions',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { title },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: number; code: string; title: string; active: boolean; teamCount: number };
  }

  async function joinTeam(app: FastifyInstance, sessionCode: string, teamName: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/teams/join',
      payload: { sessionCode, teamName },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as {
      token: string;
      pin: string;
      team: { id: number; name: string };
    };
  }

  async function submitProgram(
    app: FastifyInstance,
    teamToken: string,
    league: 'cadets' | 'engineers' | 'testers',
    program: AutopilotProgram,
  ) {
    const res = await app.inject({
      method: 'POST',
      url: `/api/team/submissions/${league}`,
      headers: { authorization: `Bearer ${teamToken}` },
      payload: { program },
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  }

  it('orders session and week leaderboards strictly by Victory Rank, Efficiency, and elapsed time from team entry per League', async () => {
    const clock = { ms: Date.UTC(2026, 9, 19, 9, 0, 0) };
    const app = await startApp(clock);
    const teacherToken = await loginTeacher(app);
    const session = await createLessonSession(app, teacherToken, '8Б физика');

    // Empty session and week leaderboards initially; unknown code returns 404
    const emptySessionLb = await app.inject({
      method: 'GET',
      url: `/api/leaderboards/sessions/${session.code.toLowerCase()}`,
    });
    expect(emptySessionLb.statusCode).toBe(200);
    expect(emptySessionLb.json().leagues).toEqual({ cadets: [], engineers: [], testers: [] });

    const emptyWeekLb = await app.inject({ method: 'GET', url: '/api/leaderboards/week' });
    expect(emptyWeekLb.statusCode).toBe(200);
    expect(emptyWeekLb.json().leagues).toEqual({ cadets: [], engineers: [], testers: [] });

    const unknownSessionLb = await app.inject({ method: 'GET', url: '/api/leaderboards/sessions/ZZZZZZ' });
    expect(unknownSessionLb.statusCode).toBe(404);

    // Join 4 teams at different times
    const slowTeam = await joinTeam(app, session.code, 'Медленные');
    clock.ms += 60_000;
    const fastTeam = await joinTeam(app, session.code, 'Быстрые');
    clock.ms += 60_000;
    const oneWayTeam = await joinTeam(app, session.code, 'В один конец');
    const crashOnlyTeam = await joinTeam(app, session.code, 'Аварийные');

    // Crash-only team should never appear in ranked entries, though counted in session.teamCount
    await submitProgram(app, crashOnlyTeam.token, 'cadets', CRASH_PROGRAM);

    // In Cadets: slowTeam submits 100% return_to_earth after 300s; fastTeam submits 100% return_to_earth after 120s
    clock.ms += 180_000; // slowTeam elapsed = 60+60+180 = 300s; fastTeam elapsed = 60+180 = 240s
    const slowCadetRes = await submitProgram(app, slowTeam.token, 'cadets', makeCadetsHundredPercentProgram());
    expect(slowCadetRes.result.victoryRank).toBe('return_to_earth');
    expect(slowCadetRes.result.efficiencyPercent).toBe(100);

    // fastTeam waits 60s from join -> total elapsed = 240s? Wait: fastTeam joined at +60s, now at +300s -> 240s elapsed
    // Let's submit for fastTeam now at 240s elapsed (< 300s)
    const fastCadetRes = await submitProgram(app, fastTeam.token, 'cadets', makeCadetsHundredPercentProgram());
    expect(fastCadetRes.result.victoryRank).toBe('return_to_earth');
    expect(fastCadetRes.result.efficiencyPercent).toBe(100);

    // In Engineers: oneWayTeam gets one_way quickly; slowTeam gets lower-efficiency return_to_earth; fastTeam gets higher-efficiency return_to_earth later
    clock.ms += 30_000;
    await submitProgram(app, oneWayTeam.token, 'engineers', makeWastefulOneWayProgram());
    clock.ms += 30_000;
    const lowEffRes = await submitProgram(app, slowTeam.token, 'engineers', makeEngineersOptimalProgram(0.84));
    clock.ms += 30_000;
    const highEffRes = await submitProgram(app, fastTeam.token, 'engineers', makeEngineersOptimalProgram(0.96));
    expect(highEffRes.result.efficiencyPercent).toBeGreaterThan(lowEffRes.result.efficiencyPercent);

    // In Testers: fastTeam completes return_to_earth independently of its Cadets/Engineers ranks
    await submitProgram(app, fastTeam.token, 'testers', makeTestersClosedLoopProgram());

    const sessionLbRes = await app.inject({
      method: 'GET',
      url: `/api/leaderboards/sessions/${session.code.toLowerCase()}`,
    });
    expect(sessionLbRes.statusCode).toBe(200);
    const sessionLb = sessionLbRes.json();
    expect(sessionLb.session.teamCount).toBe(4);

    // Cadets: fastTeam (240s) beats slowTeam (300s) on elapsed-time tie-break at identical 100% return_to_earth
    expect(sessionLb.leagues.cadets.map((e: any) => [e.place, e.teamName, e.elapsedTimeS])).toEqual([
      [1, 'Быстрые', 240],
      [2, 'Медленные', 300],
    ]);

    // Engineers: return_to_earth ordered by efficiency desc, then one_way below them
    expect(sessionLb.leagues.engineers.map((e: any) => [e.place, e.teamName, e.victoryRank])).toEqual([
      [1, 'Быстрые', 'return_to_earth'],
      [2, 'Медленные', 'return_to_earth'],
      [3, 'В один конец', 'one_way'],
    ]);

    // Testers: only fastTeam
    expect(sessionLb.leagues.testers.map((e: any) => [e.place, e.teamName, e.victoryRank])).toEqual([
      [1, 'Быстрые', 'return_to_earth'],
    ]);

    // Week leaderboard matches and public endpoints never leak PIN, token, or seed
    const weekLbRes = await app.inject({ method: 'GET', url: '/api/leaderboards/week' });
    expect(weekLbRes.statusCode).toBe(200);
    const weekLb = weekLbRes.json();
    expect(weekLb.sessionCount).toBe(1);
    expect(weekLb.leagues).toEqual(sessionLb.leagues);
    const serialized = JSON.stringify({ sessionLb, weekLb });
    expect(serialized).not.toContain('"pin"');
    expect(serialized).not.toContain('"token"');
    expect(serialized).not.toContain('"seed"');
  });

  it('isolates parallel sessions across teachers and ranks closed Monday vs active Friday sessions fairly by elapsed time from team entry', async () => {
    const clock = { ms: Date.UTC(2026, 9, 19, 9, 0, 0) }; // Monday 09:00 UTC
    const app = await startApp(clock);
    const teacherTokenA = await loginTeacher(app);

    const mondaySession = await createLessonSession(app, teacherTokenA, '8Б физика · понедельник');
    const mondayTeam = await joinTeam(app, mondaySession.code, 'Лунатики');

    // Monday team submits 100% return_to_earth after 300s from joining Monday session
    clock.ms += 300_000;
    const mondaySubmit = await submitProgram(app, mondayTeam.token, 'cadets', makeCadetsHundredPercentProgram());
    expect(mondaySubmit.result.victoryRank).toBe('return_to_earth');
    expect(mondaySubmit.result.efficiencyPercent).toBe(100);

    // Close Monday session after the bell
    const closeMonday = await app.inject({
      method: 'PATCH',
      url: `/api/teacher/sessions/${mondaySession.id}`,
      headers: { authorization: `Bearer ${teacherTokenA}` },
      payload: { active: false },
    });
    expect(closeMonday.statusCode).toBe(200);
    expect(closeMonday.json().active).toBe(false);

    // Further submissions into closed Monday session are forbidden (403)
    const closedSubmitRes = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/engineers',
      headers: { authorization: `Bearer ${mondayTeam.token}` },
      payload: { program: makeEngineersOptimalProgram(0.96) },
    });
    expect(closedSubmitRes.statusCode).toBe(403);

    // Friday 11:00 UTC: parallel teacher session with the same team name "Лунатики"
    clock.ms = Date.UTC(2026, 9, 23, 11, 0, 0);
    const teacherTokenB = await loginTeacher(app);
    const fridaySession = await createLessonSession(app, teacherTokenB, '8В физика · пятница');
    const fridayTeam = await joinTeam(app, fridaySession.code, 'Лунатики');

    // Friday team submits 100% return_to_earth after 180s from joining Friday session (< 300s)
    clock.ms += 180_000;
    const fridaySubmit = await submitProgram(app, fridayTeam.token, 'cadets', makeCadetsHundredPercentProgram());
    expect(fridaySubmit.result.victoryRank).toBe('return_to_earth');
    expect(fridaySubmit.result.efficiencyPercent).toBe(100);

    // Session leaderboards remain strictly isolated
    const mondayLb = (await app.inject({ method: 'GET', url: `/api/leaderboards/sessions/${mondaySession.code}` })).json();
    const fridayLb = (await app.inject({ method: 'GET', url: `/api/leaderboards/sessions/${fridaySession.code}` })).json();
    expect(mondayLb.session.active).toBe(false);
    expect(mondayLb.leagues.cadets).toHaveLength(1);
    expect(mondayLb.leagues.cadets[0].sessionCode).toBe(mondaySession.code);
    expect(mondayLb.leagues.cadets[0].elapsedTimeS).toBe(300);

    expect(fridayLb.session.active).toBe(true);
    expect(fridayLb.leagues.cadets).toHaveLength(1);
    expect(fridayLb.leagues.cadets[0].sessionCode).toBe(fridaySession.code);
    expect(fridayLb.leagues.cadets[0].elapsedTimeS).toBe(180);

    // Subject Week leaderboard includes both closed Monday & active Friday sessions and puts Friday #1 (180s < 300s)
    const weekLb = (await app.inject({ method: 'GET', url: '/api/leaderboards/week' })).json();
    expect(weekLb.sessionCount).toBe(2);
    expect(
      weekLb.leagues.cadets.map((e: any) => [e.place, e.sessionCode, e.teamName, e.elapsedTimeS]),
    ).toEqual([
      [1, fridaySession.code, 'Лунатики', 180],
      [2, mondaySession.code, 'Лунатики', 300],
    ]);
  });

  it('provides teacher session detail with each team Mission Stage, League, attempt counts, best results, last submission, and recovery PIN', async () => {
    const clock = { ms: Date.UTC(2026, 9, 20, 10, 0, 0) };
    const app = await startApp(clock);
    const teacherToken = await loginTeacher(app);
    const session = await createLessonSession(app, teacherToken, '9А · физика');
    const teamA = await joinTeam(app, session.code, 'Комета');
    const teamB = await joinTeam(app, session.code, 'Восток');

    // Requires teacher auth; rejects team token; 404 for missing session
    expect(
      (await app.inject({ method: 'GET', url: `/api/teacher/sessions/${session.id}` })).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/teacher/sessions/${session.id}`,
          headers: { authorization: `Bearer ${teamA.token}` },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/teacher/sessions/99999',
          headers: { authorization: `Bearer ${teacherToken}` },
        })
      ).statusCode,
    ).toBe(404);

    // Update teamA progress to autopilot in engineers and submit 1 failing then 1 passing attempt
    const progressRes = await app.inject({
      method: 'PUT',
      url: '/api/team/progress',
      headers: { authorization: `Bearer ${teamA.token}` },
      payload: {
        selectedLeague: 'engineers',
        progression: {
          currentStage: 'autopilot',
          unlockedStages: ['trainer', 'earth_control', 'autopilot'],
          trainerAttempts: 2,
          trainerSoftLandings: 1,
          trainerSkipped: false,
          earthControlAttempts: 1,
          earthControlSoftLandings: 0,
        },
      },
    });
    expect(progressRes.statusCode).toBe(204);

    clock.ms += 60_000;
    await submitProgram(app, teamA.token, 'engineers', CRASH_PROGRAM);
    clock.ms += 60_000;
    const passRes = await submitProgram(app, teamA.token, 'engineers', makeEngineersOptimalProgram(0.96));

    // teamB only has 1 failed attempt in cadets
    await submitProgram(app, teamB.token, 'cadets', CRASH_PROGRAM);

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/teacher/sessions/${session.id}`,
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json();
    expect(detail.session.id).toBe(session.id);
    expect(detail.teams).toHaveLength(2);

    const viewA = detail.teams.find((t: any) => t.id === teamA.team.id);
    expect(viewA).toBeDefined();
    expect(viewA.pin).toBe(teamA.pin);
    expect(viewA.hidden).toBe(false);
    expect(viewA.selectedLeague).toBe('engineers');
    expect(viewA.currentStage).toBe('autopilot');
    expect(viewA.unlockedStages).toEqual(['trainer', 'earth_control', 'autopilot']);
    expect(viewA.trainerAttempts).toBe(2);
    expect(viewA.earthControlAttempts).toBe(1);
    expect(viewA.submissionsByLeague).toEqual({ cadets: 0, engineers: 2, testers: 0 });
    expect(viewA.totalSubmissions).toBe(2);
    expect(viewA.totalAttempts).toBe(5);
    expect(viewA.bestResults.engineers).toEqual(passRes.bestResult);
    expect(viewA.lastSubmission).toEqual({
      league: 'engineers',
      submittedAtIso: new Date(clock.ms).toISOString(),
      passed: true,
      victoryRank: 'return_to_earth',
      efficiencyPercent: passRes.result.efficiencyPercent,
      failedScenarioNumber: null,
    });

    const viewB = detail.teams.find((t: any) => t.id === teamB.team.id);
    expect(viewB.pin).toBe(teamB.pin);
    expect(viewB.bestResults).toEqual({});
    expect(viewB.lastSubmission).toEqual({
      league: 'cadets',
      submittedAtIso: new Date(clock.ms).toISOString(),
      passed: false,
      victoryRank: null,
      efficiencyPercent: null,
      failedScenarioNumber: 1,
    });
  });

  it('allows the teacher to rename, hide, and unhide a team with immediate reflection in public leaderboards while keeping PIN recovery available', async () => {
    const clock = { ms: Date.UTC(2026, 9, 20, 12, 0, 0) };
    const app = await startApp(clock);
    const teacherToken = await loginTeacher(app);
    const sessionA = await createLessonSession(app, teacherToken, '8А физика');
    const sessionB = await createLessonSession(app, teacherToken, '8Б физика');

    const badTeam = await joinTeam(app, sessionA.code, 'хулиганы');
    clock.ms += 30_000;
    const goodTeam = await joinTeam(app, sessionA.code, 'Гагарин');
    const parallelTeam = await joinTeam(app, sessionB.code, 'хулиганы');

    clock.ms += 60_000;
    await submitProgram(app, badTeam.token, 'cadets', makeCadetsHundredPercentProgram());
    clock.ms += 30_000;
    await submitProgram(app, goodTeam.token, 'cadets', makeCadetsHundredPercentProgram());
    await submitProgram(app, parallelTeam.token, 'cadets', makeCadetsHundredPercentProgram());

    // Auth, 404, 400, 409 checks
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/teacher/teams/${badTeam.team.id}`,
          payload: { hidden: true },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/teacher/teams/99999',
          headers: { authorization: `Bearer ${teacherToken}` },
          payload: { hidden: true },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/teacher/teams/${badTeam.team.id}`,
          headers: { authorization: `Bearer ${teacherToken}` },
          payload: { name: '   ' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/teacher/teams/${badTeam.team.id}`,
          headers: { authorization: `Bearer ${teacherToken}` },
          payload: { name: 'гагарин' },
        })
      ).statusCode,
    ).toBe(409);

    // Case-only rename of the same team succeeds
    const caseRename = await app.inject({
      method: 'PATCH',
      url: `/api/teacher/teams/${badTeam.team.id}`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { name: 'Хулиганы' },
    });
    expect(caseRename.statusCode).toBe(200);
    expect(caseRename.json().name).toBe('Хулиганы');

    // Rename to clean name (allowed even if another session has "Юность")
    const rename = await app.inject({
      method: 'PATCH',
      url: `/api/teacher/teams/${badTeam.team.id}`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { name: 'Аполлон-11' },
    });
    expect(rename.statusCode).toBe(200);
    expect(rename.json().name).toBe('Аполлон-11');

    // Reflected in teacher detail, team session, session leaderboard, and week leaderboard
    const teamSessionAfterRename = await app.inject({
      method: 'GET',
      url: '/api/team/session',
      headers: { authorization: `Bearer ${badTeam.token}` },
    });
    expect(teamSessionAfterRename.json().team.name).toBe('Аполлон-11');

    const lbAfterRename = (
      await app.inject({ method: 'GET', url: `/api/leaderboards/sessions/${sessionA.code}` })
    ).json();
    expect(lbAfterRename.leagues.cadets.map((e: any) => [e.place, e.teamName])).toEqual([
      [1, 'Аполлон-11'],
      [2, 'Гагарин'],
    ]);

    // Hide badTeam -> immediately excluded from session/week leaderboards (recomputing places),
    // but remains selectable in the PIN recovery list and recoverable by PIN.
    const hideRes = await app.inject({
      method: 'PATCH',
      url: `/api/teacher/teams/${badTeam.team.id}`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { hidden: true },
    });
    expect(hideRes.statusCode).toBe(200);
    expect(hideRes.json().hidden).toBe(true);

    const lbHidden = (
      await app.inject({ method: 'GET', url: `/api/leaderboards/sessions/${sessionA.code}` })
    ).json();
    expect(lbHidden.session.teamCount).toBe(1);
    expect(lbHidden.leagues.cadets.map((e: any) => [e.place, e.teamName])).toEqual([[1, 'Гагарин']]);

    const weekHidden = (await app.inject({ method: 'GET', url: '/api/leaderboards/week' })).json();
    expect(weekHidden.leagues.cadets.map((e: any) => [e.sessionCode, e.teamName])).toEqual([
      [sessionA.code, 'Гагарин'],
      [sessionB.code, 'хулиганы'],
    ]);

    const recoveryNames = (
      await app.inject({ method: 'GET', url: `/api/lesson-sessions/${sessionA.code}/teams` })
    ).json().teams;
    expect(recoveryNames.map((t: any) => t.name)).toEqual(['Аполлон-11', 'Гагарин']);

    const recoverHiddenRes = await app.inject({
      method: 'POST',
      url: '/api/teams/recover',
      payload: {
        sessionCode: sessionA.code,
        teamId: badTeam.team.id,
        pin: badTeam.pin,
      },
    });
    expect(recoverHiddenRes.statusCode).toBe(200);
    expect(recoverHiddenRes.json().team.id).toBe(badTeam.team.id);
    expect(recoverHiddenRes.json().team.name).toBe('Аполлон-11');

    // Teacher detail still shows hidden team
    const teacherDetail = (
      await app.inject({
        method: 'GET',
        url: `/api/teacher/sessions/${sessionA.id}`,
        headers: { authorization: `Bearer ${teacherToken}` },
      })
    ).json();
    expect(teacherDetail.teams.find((t: any) => t.id === badTeam.team.id).hidden).toBe(true);

    // Unhide restores team to public leaderboards at its earned rank
    const unhideRes = await app.inject({
      method: 'PATCH',
      url: `/api/teacher/teams/${badTeam.team.id}`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { hidden: false },
    });
    expect(unhideRes.statusCode).toBe(200);
    expect(unhideRes.json().hidden).toBe(false);

    const lbRestored = (
      await app.inject({ method: 'GET', url: `/api/leaderboards/sessions/${sessionA.code}` })
    ).json();
    expect(lbRestored.session.teamCount).toBe(2);
    expect(lbRestored.leagues.cadets.map((e: any) => [e.place, e.teamName])).toEqual([
      [1, 'Аполлон-11'],
      [2, 'Гагарин'],
    ]);
  });

  it('exports lesson session and subject week leaderboards as RFC-4180 UTF-8 BOM CSV for awards, excluding hidden teams and keeping closed sessions', async () => {
    const clock = { ms: Date.UTC(2026, 9, 21, 9, 0, 0) };
    const app = await startApp(clock);
    const teacherToken = await loginTeacher(app);

    const sessionA = await createLessonSession(app, teacherToken, '8Б, "физика"');
    const sessionB = await createLessonSession(app, teacherToken, '9В информатика');

    const quotedTeam = await joinTeam(app, sessionA.code, 'Команда "Восток", 8Б');
    const hiddenTeam = await joinTeam(app, sessionA.code, 'Скрытая');
    clock.ms += 60_000;
    const weekWinner = await joinTeam(app, sessionB.code, 'Лидер недели');

    clock.ms += 180_000; // quotedTeam elapsed 240s; weekWinner elapsed 180s
    await submitProgram(app, quotedTeam.token, 'cadets', makeCadetsHundredPercentProgram());
    await submitProgram(app, hiddenTeam.token, 'cadets', makeCadetsHundredPercentProgram());
    await submitProgram(app, weekWinner.token, 'cadets', makeCadetsHundredPercentProgram());
    await submitProgram(app, quotedTeam.token, 'engineers', makeEngineersOptimalProgram(0.96));

    // Hide hiddenTeam and close sessionA
    await app.inject({
      method: 'PATCH',
      url: `/api/teacher/teams/${hiddenTeam.team.id}`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { hidden: true },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/teacher/sessions/${sessionA.id}`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { active: false },
    });

    // Auth & 404 checks
    expect(
      (await app.inject({ method: 'GET', url: `/api/teacher/sessions/${sessionA.id}/export.csv` })).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: '/api/teacher/export/week.csv' })).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/teacher/sessions/99999/export.csv',
          headers: { authorization: `Bearer ${teacherToken}` },
        })
      ).statusCode,
    ).toBe(404);

    // Session A CSV export
    const sessionCsvRes = await app.inject({
      method: 'GET',
      url: `/api/teacher/sessions/${sessionA.id}/export.csv`,
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(sessionCsvRes.statusCode).toBe(200);
    expect(sessionCsvRes.headers['content-type']).toMatch(/^text\/csv\b/i);
    expect(sessionCsvRes.headers['content-disposition']).toContain(`moonlander-session-${sessionA.code}.csv`);

    const sessionCsv = sessionCsvRes.body;
    expect(sessionCsv.startsWith('\uFEFF')).toBe(true);
    expect(sessionCsv).toContain('\r\n');
    const sessionLines = sessionCsv.slice(1).trimEnd().split('\r\n');
    expect(sessionLines[0]).toBe(
      'Лига,Место,Команда,Сессия урока,Код сессии,Ранг победы,КПД посадки (%),Расход топлива за серию (кг),Средний остаток топлива (кг),Время от входа (с),Время фиксации (UTC)',
    );
    // Only quotedTeam in Cadets and Engineers; hiddenTeam and sessionB excluded; quotes/commas RFC 4180 escaped
    expect(sessionLines).toHaveLength(3);
    expect(sessionLines[1]).toContain(
      `Курсанты,1,"Команда ""Восток"", 8Б","8Б, ""физика""",${sessionA.code},Посадка с возвратом,100.00,`,
    );
    expect(sessionLines[2]).toContain(
      `Инженеры,1,"Команда ""Восток"", 8Б","8Б, ""физика""",${sessionA.code},Посадка с возвратом,`,
    );
    expect(sessionCsv).not.toContain('Скрытая');
    expect(sessionCsv).not.toContain('Лидер недели');

    // Subject Week CSV export includes closed sessionA + active sessionB, excludes hiddenTeam, ranks weekWinner #1 in Cadets
    const weekCsvRes = await app.inject({
      method: 'GET',
      url: '/api/teacher/export/week.csv',
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(weekCsvRes.statusCode).toBe(200);
    expect(weekCsvRes.headers['content-type']).toMatch(/^text\/csv\b/i);
    expect(weekCsvRes.headers['content-disposition']).toContain('moonlander-week.csv');

    const weekCsv = weekCsvRes.body;
    expect(weekCsv.startsWith('\uFEFF')).toBe(true);
    const weekLines = weekCsv.slice(1).trimEnd().split('\r\n');
    expect(weekLines).toHaveLength(4);
    expect(weekLines[1]).toContain(`Курсанты,1,Лидер недели,9В информатика,${sessionB.code},Посадка с возвратом,100.00,`);
    expect(weekLines[2]).toContain(
      `Курсанты,2,"Команда ""Восток"", 8Б","8Б, ""физика""",${sessionA.code},Посадка с возвратом,100.00,`,
    );
    expect(weekLines[3]).toContain(
      `Инженеры,1,"Команда ""Восток"", 8Б","8Б, ""физика""",${sessionA.code},Посадка с возвратом,`,
    );
    expect(weekCsv).not.toContain('Скрытая');
  });

  it('neutralizes formula-prefixed team and session names in HTTP CSV exports while keeping numeric columns numeric', async () => {
    const clock = { ms: Date.UTC(2026, 9, 21, 10, 0, 0) };
    const app = await startApp(clock);
    const teacherToken = await loginTeacher(app);

    const session = await createLessonSession(app, teacherToken, '+1+2, "физика"');
    const formulaTeam = await joinTeam(app, session.code, '=SUM(A1:A2)');

    clock.ms += 120_000;
    await submitProgram(app, formulaTeam.token, 'cadets', makeCadetsHundredPercentProgram());

    const sessionCsvRes = await app.inject({
      method: 'GET',
      url: `/api/teacher/sessions/${session.id}/export.csv`,
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(sessionCsvRes.statusCode).toBe(200);
    const sessionLines = sessionCsvRes.body.slice(1).trimEnd().split('\r\n');
    expect(sessionLines).toHaveLength(2);
    expect(sessionLines[1]).toContain(
      `Курсанты,1,'=SUM(A1:A2),"'+1+2, ""физика""",${session.code},Посадка с возвратом,100.00,`,
    );

    const weekCsvRes = await app.inject({
      method: 'GET',
      url: '/api/teacher/export/week.csv',
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(weekCsvRes.statusCode).toBe(200);
    const weekLines = weekCsvRes.body.slice(1).trimEnd().split('\r\n');
    expect(weekLines).toHaveLength(2);
    expect(weekLines[1]).toBe(sessionLines[1]);
  });

  it('lists unranked participants in inProgress for session and week leaderboards sorted by stage progress while keeping CSV exports ranked-only', async () => {
    const clock = { ms: Date.UTC(2026, 9, 22, 9, 0, 0) };
    const app = await startApp(clock);
    const teacherToken = await loginTeacher(app);

    const sessionA = await createLessonSession(app, teacherToken, '8А урок');
    const sessionB = await createLessonSession(app, teacherToken, '8Б урок');

    const teamTrainerFirst = await joinTeam(app, sessionA.code, 'Новички-1');
    clock.ms += 10_000;
    const teamEarth = await joinTeam(app, sessionA.code, 'Радиоканал');
    clock.ms += 10_000;
    const teamAutopilot = await joinTeam(app, sessionA.code, 'Алгоритм');
    clock.ms += 10_000;
    const teamTrainerSecond = await joinTeam(app, sessionA.code, 'Новички-2');
    clock.ms += 10_000;
    const teamHidden = await joinTeam(app, sessionA.code, 'Скрытая команда');
    clock.ms += 10_000;
    const teamOtherSession = await joinTeam(app, sessionB.code, 'Соседний класс');

    // Advance stages for teamEarth (earth_control) and teamAutopilot (autopilot, engineers league)
    const earthUpdateRes = await app.inject({
      method: 'PUT',
      url: '/api/team/progress',
      headers: { authorization: `Bearer ${teamEarth.token}` },
      payload: {
        selectedLeague: 'cadets',
        progression: {
          currentStage: 'earth_control',
          unlockedStages: ['trainer', 'earth_control'],
          trainerAttempts: 1,
          trainerSoftLandings: 1,
          trainerSkipped: false,
          earthControlAttempts: 0,
          earthControlSoftLandings: 0,
        },
      },
    });
    expect(earthUpdateRes.statusCode).toBe(204);

    const autoUpdateRes = await app.inject({
      method: 'PUT',
      url: '/api/team/progress',
      headers: { authorization: `Bearer ${teamAutopilot.token}` },
      payload: {
        selectedLeague: 'engineers',
        progression: {
          currentStage: 'autopilot',
          unlockedStages: ['trainer', 'earth_control', 'autopilot'],
          trainerAttempts: 1,
          trainerSoftLandings: 1,
          trainerSkipped: false,
          earthControlAttempts: 1,
          earthControlSoftLandings: 0,
        },
      },
    });
    expect(autoUpdateRes.statusCode).toBe(204);

    // Hide teamHidden
    const hideRes = await app.inject({
      method: 'PATCH',
      url: `/api/teacher/teams/${teamHidden.team.id}`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { hidden: true },
    });
    expect(hideRes.statusCode).toBe(200);

    // Session A leaderboard: ranked leagues empty, inProgress has 4 visible teams sorted autopilot -> earth_control -> trainer (createdAt ASC)
    const sessionLbRes = await app.inject({
      method: 'GET',
      url: `/api/leaderboards/sessions/${sessionA.code}`,
    });
    expect(sessionLbRes.statusCode).toBe(200);
    const sessionLb = sessionLbRes.json();
    expect(sessionLb.leagues.cadets).toEqual([]);
    expect(sessionLb.inProgress.map((e: { teamName: string }) => e.teamName)).toEqual([
      'Алгоритм',
      'Радиоканал',
      'Новички-1',
      'Новички-2',
    ]);
    expect(sessionLb.inProgress[0]).toMatchObject({
      teamId: teamAutopilot.team.id,
      selectedLeague: 'engineers',
      currentStage: 'autopilot',
      sessionCode: sessionA.code,
    });
    // Public payload must not leak PIN or token
    expect(JSON.stringify(sessionLb.inProgress)).not.toContain(teamAutopilot.pin);
    expect(JSON.stringify(sessionLb.inProgress)).not.toContain(teamAutopilot.token);

    // Week leaderboard includes teams from both sessions, excludes hidden
    const weekLbRes = await app.inject({ method: 'GET', url: '/api/leaderboards/week' });
    expect(weekLbRes.statusCode).toBe(200);
    const weekLb = weekLbRes.json();
    expect(weekLb.inProgress.map((e: { teamName: string }) => e.teamName)).toEqual([
      'Алгоритм',
      'Радиоканал',
      'Новички-1',
      'Новички-2',
      'Соседний класс',
    ]);
    expect(weekLb.inProgress.some((e: { teamId: number }) => e.teamId === teamOtherSession.team.id)).toBe(true);

    // Once teamAutopilot passes Cadets test series, it leaves inProgress and enters leagues.cadets
    clock.ms += 60_000;
    const submitRes = await submitProgram(
      app,
      teamAutopilot.token,
      'cadets',
      makeCadetsHundredPercentProgram(),
    );
    expect(submitRes.result.passed).toBe(true);

    const sessionLbAfter = (
      await app.inject({ method: 'GET', url: `/api/leaderboards/sessions/${sessionA.code}` })
    ).json();
    expect(sessionLbAfter.leagues.cadets.map((e: { teamName: string }) => e.teamName)).toEqual([
      'Алгоритм',
    ]);
    expect(sessionLbAfter.inProgress.map((e: { teamName: string }) => e.teamName)).toEqual([
      'Радиоканал',
      'Новички-1',
      'Новички-2',
    ]);

    // CSV export stays ranked-only (does not include inProgress teams)
    const sessionCsvRes = await app.inject({
      method: 'GET',
      url: `/api/teacher/sessions/${sessionA.id}/export.csv`,
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(sessionCsvRes.statusCode).toBe(200);
    const csvLines = sessionCsvRes.body.slice(1).trimEnd().split('\r\n');
    expect(csvLines).toHaveLength(2); // header + 1 ranked team only
    expect(csvLines[1]).toContain('Алгоритм');
    expect(sessionCsvRes.body).not.toContain('Радиоканал');
    expect(sessionCsvRes.body).not.toContain('Новички-1');
  });
});
