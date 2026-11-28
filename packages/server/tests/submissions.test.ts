import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AutopilotProgram, CraftConfig } from '@moonlander/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

const ORGANIZER_PASSWORD = 'correct-horse';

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

describe('Seam 2: authoritative Test Series submissions & best-result retention', () => {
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
    const dir = mkdtempSync(join(tmpdir(), 'moonlander-sub-'));
    tempDirs.push(dir);
    return join(dir, 'moonlander.db');
  }

  async function setupSessionAndTeam(nowRef: { ms: number }) {
    const app = await createApp({
      databasePath: createTempDbPath(),
      organizerPassword: ORGANIZER_PASSWORD,
      now: () => nowRef.ms,
    });
    openApps.push(app);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/teacher/login',
      payload: { password: ORGANIZER_PASSWORD },
    });
    const teacherToken = loginRes.json().token as string;

    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/teacher/sessions',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { title: '10А физика' },
    });
    const session = sessionRes.json() as { id: number; code: string };

    const joinRes = await app.inject({
      method: 'POST',
      url: '/api/teams/join',
      payload: { sessionCode: session.code, teamName: 'Кеплер' },
    });
    const team = joinRes.json() as {
      token: string;
      pin: string;
      team: { id: number; name: string };
      crafts: Record<'cadets' | 'engineers' | 'testers', CraftConfig>;
    };

    return { app, teacherToken, session, team };
  }

  it('evaluates Test Series authoritatively on the server, records elapsed time from join, and persists bestResults across session fetch and PIN recovery', async () => {
    const clock = { ms: Date.UTC(2026, 9, 15, 9, 0, 0) };
    const { app, session, team } = await setupSessionAndTeam(clock);

    // Advance 425.5 seconds after team joined
    clock.ms += 425_500;

    const res = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/engineers',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: makeEngineersOptimalProgram(0.96) },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.submissionsCount).toBe(1);
    expect(body.isNewBest).toBe(true);
    expect(body.result.passed).toBe(true);
    expect(body.result.victoryRank).toBe('return_to_earth');
    expect(body.result.efficiencyPercent).toBeGreaterThan(80);
    expect(body.result.efficiencyPercent).toBeLessThanOrEqual(100);
    expect(body.result.scenarios).toHaveLength(5);
    // PassedScenarioSummary must never expose hidden initialConditions
    expect(JSON.stringify(body.result.scenarios)).not.toContain('altitudeM');
    expect(body.bestResult).toEqual({
      victoryRank: 'return_to_earth',
      efficiencyPercent: body.result.efficiencyPercent,
      averageRemainingFuelKg: body.result.averageRemainingFuelKg,
      totalFuelBurnedKg: body.result.totalFuelBurnedKg,
      elapsedTimeS: 425.5,
      submittedAtIso: new Date(clock.ms).toISOString(),
    });

    // Persists in GET /api/team/session
    const sessionFetch = await app.inject({
      method: 'GET',
      url: '/api/team/session',
      headers: { authorization: `Bearer ${team.token}` },
    });
    expect(sessionFetch.statusCode).toBe(200);
    expect(sessionFetch.json().state.bestResults.engineers).toEqual(body.bestResult);
    expect(sessionFetch.json().state.bestResults.cadets).toBeUndefined();

    // Persists across PIN recovery on another PC
    const recoverRes = await app.inject({
      method: 'POST',
      url: '/api/teams/recover',
      payload: { sessionCode: session.code, teamId: team.team.id, pin: team.pin },
    });
    expect(recoverRes.statusCode).toBe(200);
    expect(recoverRes.json().state.bestResults.engineers).toEqual(body.bestResult);
  });

  it('returns only the first failed descent telemetry on failure without leaking other hidden scenarios', async () => {
    const clock = { ms: Date.UTC(2026, 9, 15, 9, 0, 0) };
    const { app, team } = await setupSessionAndTeam(clock);

    // Program that lands safely only when initial altitude <= 530 (cutoff 255 m) and crashes on higher scenarios
    const partialProgram: AutopilotProgram = {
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
                  right: { kind: 'number', value: 255 },
                },
                right: {
                  kind: 'compare',
                  op: 'gt',
                  left: { kind: 'sensor', sensor: 'descent_speed' },
                  right: { kind: 'number', value: 3 },
                },
              },
              body: [{ kind: 'set_throttle', value: { kind: 'number', value: 100 } }],
            },
          ],
          elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
        },
      ],
    };

    const res = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/cadets',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: partialProgram },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.submissionsCount).toBe(1);
    expect(body.isNewBest).toBe(false);
    expect(body.bestResult).toBeNull();
    expect(body.result.passed).toBe(false);
    expect(body.result.totalScenarios).toBe(5);
    expect(body.result.passedScenarioCount).toBeLessThan(5);
    expect(body.result.failedScenario.scenarioNumber).toBe(body.result.passedScenarioCount + 1);
    expect(body.result.failedScenario.finalState.outcome.kind).toBe('hard_crash');
    expect(body.result.failedScenario.samples[0].altitudeM).toBe(
      body.result.failedScenario.initialConditions.altitudeM,
    );
    // Only the single failed scenario is returned — no `scenarios` list, no other initialConditions, no seed
    expect(body.result.scenarios).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('"seed"');
  });

  it('retains the best result per League (higher rank wins, higher efficiency wins, earlier tie wins, failures never overwrite)', async () => {
    const clock = { ms: Date.UTC(2026, 9, 15, 9, 0, 0) };
    const { app, team } = await setupSessionAndTeam(clock);

    // 1. First passing submission: one_way at t = 120 s
    clock.ms += 120_000;
    const first = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/engineers',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: makeWastefulOneWayProgram() },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().result.victoryRank).toBe('one_way');
    expect(first.json().isNewBest).toBe(true);
    const oneWayBest = first.json().bestResult;
    expect(oneWayBest.elapsedTimeS).toBe(120);

    // 2. Upgrade to return_to_earth at t = 300 s (even with slightly conservative lead 0.90)
    clock.ms += 180_000;
    const upgrade = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/engineers',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: makeEngineersOptimalProgram(0.90) },
    });
    expect(upgrade.statusCode).toBe(200);
    expect(upgrade.json().result.victoryRank).toBe('return_to_earth');
    expect(upgrade.json().isNewBest).toBe(true);
    const returnBest90 = upgrade.json().bestResult;
    expect(returnBest90.elapsedTimeS).toBe(300);

    // 3. Weaker rank (one_way) later at t = 360 s must NOT overwrite return_to_earth
    clock.ms += 60_000;
    const downgrade = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/engineers',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: makeWastefulOneWayProgram() },
    });
    expect(downgrade.statusCode).toBe(200);
    expect(downgrade.json().isNewBest).toBe(false);
    expect(downgrade.json().bestResult).toEqual(returnBest90);

    // 4. Lower efficiency within return_to_earth (lead 0.85) must NOT overwrite lead 0.90
    clock.ms += 60_000;
    const weakerReturn = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/engineers',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: makeEngineersOptimalProgram(0.85) },
    });
    expect(weakerReturn.statusCode).toBe(200);
    expect(weakerReturn.json().result.efficiencyPercent).toBeLessThan(returnBest90.efficiencyPercent);
    expect(weakerReturn.json().isNewBest).toBe(false);
    expect(weakerReturn.json().bestResult).toEqual(returnBest90);

    // 5. Identical program later (tie on rank & efficiency) preserves earlier elapsedTimeS (300 s)
    clock.ms += 60_000;
    const tiedReturn = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/engineers',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: makeEngineersOptimalProgram(0.90) },
    });
    expect(tiedReturn.statusCode).toBe(200);
    expect(tiedReturn.json().isNewBest).toBe(false);
    expect(tiedReturn.json().bestResult).toEqual(returnBest90);

    // 6. Higher efficiency within return_to_earth (lead 0.96) DOES update bestResult and elapsedTimeS
    clock.ms += 60_000;
    const betterReturn = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/engineers',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: makeEngineersOptimalProgram(0.96) },
    });
    expect(betterReturn.statusCode).toBe(200);
    expect(betterReturn.json().result.efficiencyPercent).toBeGreaterThan(
      returnBest90.efficiencyPercent,
    );
    expect(betterReturn.json().isNewBest).toBe(true);
    const returnBest96 = betterReturn.json().bestResult;
    expect(returnBest96.elapsedTimeS).toBe(540);

    // 7. Failing submission preserves existing bestResult and increments submissionsCount
    clock.ms += 30_000;
    const crashProgram: AutopilotProgram = {
      version: 1,
      statements: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
    };
    const failed = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/engineers',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: crashProgram },
    });
    expect(failed.statusCode).toBe(200);
    expect(failed.json().submissionsCount).toBe(7);
    expect(failed.json().isNewBest).toBe(false);
    expect(failed.json().bestResult).toEqual(returnBest96);

    // 8. Other Leagues remain independent
    const sessionFetch = await app.inject({
      method: 'GET',
      url: '/api/team/session',
      headers: { authorization: `Bearer ${team.token}` },
    });
    expect(sessionFetch.json().state.bestResults.engineers).toEqual(returnBest96);
    expect(sessionFetch.json().state.bestResults.cadets).toBeUndefined();
  });

  it('forbids submissions into a closed Lesson Session and rejects unauthorized or invalid requests', async () => {
    const clock = { ms: Date.UTC(2026, 9, 15, 9, 0, 0) };
    const { app, teacherToken, session, team } = await setupSessionAndTeam(clock);

    // Unauthorized & unknown league & malformed program
    const anon = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/cadets',
      payload: { program: makeEngineersOptimalProgram(0.96) },
    });
    expect(anon.statusCode).toBe(401);

    const badLeague = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/veterans',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: makeEngineersOptimalProgram(0.96) },
    });
    expect(badLeague.statusCode).toBe(404);

    const badProgram = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/cadets',
      headers: { authorization: `Bearer ${team.token}` },
      payload: {
        program: {
          version: 1,
          statements: [{ kind: 'set_throttle', value: { kind: 'formula', expression: 'unknown_var + 1' } }],
        },
      },
    });
    expect(badProgram.statusCode).toBe(400);

    // Close the Lesson Session
    const closeRes = await app.inject({
      method: 'PATCH',
      url: `/api/teacher/sessions/${session.id}`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { active: false },
    });
    expect(closeRes.statusCode).toBe(200);

    // Submission into closed session returns 403 and does not record a best result
    const closedSubmit = await app.inject({
      method: 'POST',
      url: '/api/team/submissions/engineers',
      headers: { authorization: `Bearer ${team.token}` },
      payload: { program: makeEngineersOptimalProgram(0.96) },
    });
    expect(closedSubmit.statusCode).toBe(403);

    const sessionFetch = await app.inject({
      method: 'GET',
      url: '/api/team/session',
      headers: { authorization: `Bearer ${team.token}` },
    });
    expect(sessionFetch.json().state.bestResults).toEqual({});
  });
});
