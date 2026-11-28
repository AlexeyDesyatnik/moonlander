import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  LEAGUES,
  LESSON_SESSION_CODE_ALPHABET,
  LESSON_SESSION_CODE_LENGTH,
  LESSON_SESSION_TITLE_MAX_LENGTH,
  TEAM_NAME_MAX_LENGTH,
  TEAM_PIN_LENGTH,
  compareLeagueRecords,
  createInitialMissionProgression,
  evaluateTestSeries,
  generateCraftConfig,
  generateTestSeries,
  validateAutopilotProgram,
  type AutopilotProgram,
  type CraftConfig,
  type League,
  type LessonSessionSummary,
  type MissionProgression,
  type MissionStage,
  type SessionTeamName,
  type TeamAutopilotDraft,
  type TeamJoinResponse,
  type TeamLeagueBestResult,
  type TeamSessionPayload,
  type TeamStateSnapshot,
  type TeamTestSeriesSubmissionResponse,
  type VictoryRank,
} from '@moonlander/shared';
import type { Database } from './db.js';
import { secretsMatch } from './secrets.js';

export class LessonError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'LessonError';
  }
}

export type TokenKind = 'teacher' | 'team';

const TEACHER_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const CODE_GENERATION_ATTEMPTS = 50;
const CRAFT_GENERATION_ATTEMPTS = 50;
const MAX_FAILED_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 60 * 1000;
const STAGES: readonly MissionStage[] = ['trainer', 'earth_control', 'autopilot'];
const MAX_COUNTER = 1_000_000;
const MAX_BLOCKLY_STATE_BYTES = 512 * 1024;

interface SessionRow {
  id: number;
  code: string;
  title: string;
  active: number;
  created_at: string;
  team_count: number;
}

interface TeamRow {
  id: number;
  session_id: number;
  name: string;
  pin: string;
  selected_league: string;
  progression_json: string;
  failed_pin_attempts: number;
  locked_until_ms: number;
  created_at: string;
}

interface TeamLeagueRow {
  league: string;
  seed: string;
  craft_json: string;
  draft_json: string | null;
  draft_updated_at: string | null;
  submissions_count: number;
  best_victory_rank: string | null;
  best_efficiency_percent: number | null;
  best_avg_remaining_fuel_kg: number | null;
  best_total_fuel_burned_kg: number | null;
  best_elapsed_time_s: number | null;
  best_submitted_at: string | null;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function generateSessionCode(): string {
  let code = '';
  for (let i = 0; i < LESSON_SESSION_CODE_LENGTH; i += 1) {
    code += LESSON_SESSION_CODE_ALPHABET[randomInt(LESSON_SESSION_CODE_ALPHABET.length)];
  }
  return code;
}

function generatePin(): string {
  return String(randomInt(10 ** TEAM_PIN_LENGTH)).padStart(TEAM_PIN_LENGTH, '0');
}

function generateCraftSeed(): string {
  return `team-${randomBytes(16).toString('hex')}`;
}

function isVictoryRank(value: unknown): value is VictoryRank {
  return value === 'one_way' || value === 'return_to_earth';
}

function rowToBestResult(row: Pick<
  TeamLeagueRow,
  | 'best_victory_rank'
  | 'best_efficiency_percent'
  | 'best_avg_remaining_fuel_kg'
  | 'best_total_fuel_burned_kg'
  | 'best_elapsed_time_s'
  | 'best_submitted_at'
>): TeamLeagueBestResult | null {
  if (
    !isVictoryRank(row.best_victory_rank) ||
    row.best_efficiency_percent === null ||
    row.best_avg_remaining_fuel_kg === null ||
    row.best_total_fuel_burned_kg === null ||
    row.best_elapsed_time_s === null ||
    row.best_submitted_at === null
  ) {
    return null;
  }
  return {
    victoryRank: row.best_victory_rank,
    efficiencyPercent: row.best_efficiency_percent,
    averageRemainingFuelKg: row.best_avg_remaining_fuel_kg,
    totalFuelBurnedKg: row.best_total_fuel_burned_kg,
    elapsedTimeS: row.best_elapsed_time_s,
    submittedAtIso: row.best_submitted_at,
  };
}

function normalizeSessionCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function normalizeTeamName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

function toSummary(row: SessionRow): LessonSessionSummary {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    active: row.active === 1,
    createdAtIso: row.created_at,
    teamCount: row.team_count,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCounter(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_COUNTER;
}

function isStage(value: unknown): value is MissionStage {
  return typeof value === 'string' && (STAGES as readonly string[]).includes(value);
}

export function isLeague(value: unknown): value is League {
  return typeof value === 'string' && (LEAGUES as readonly string[]).includes(value);
}

function parseProgression(value: unknown): MissionProgression {
  const invalid = new LessonError(400, 'Некорректный прогресс по Этапам миссии');
  if (!isPlainObject(value)) {
    throw invalid;
  }
  const {
    currentStage,
    unlockedStages,
    trainerAttempts,
    trainerSoftLandings,
    trainerSkipped,
    earthControlAttempts,
    earthControlSoftLandings,
  } = value;
  if (
    !isStage(currentStage) ||
    !Array.isArray(unlockedStages) ||
    !unlockedStages.every(isStage) ||
    !isCounter(trainerAttempts) ||
    !isCounter(trainerSoftLandings) ||
    typeof trainerSkipped !== 'boolean' ||
    !isCounter(earthControlAttempts) ||
    !isCounter(earthControlSoftLandings)
  ) {
    throw invalid;
  }
  const unlocked = STAGES.filter((stage) => unlockedStages.includes(stage));
  if (!unlocked.includes('trainer') || !unlocked.includes(currentStage)) {
    throw invalid;
  }
  return {
    currentStage,
    unlockedStages: unlocked,
    trainerAttempts,
    trainerSoftLandings,
    trainerSkipped,
    earthControlAttempts,
    earthControlSoftLandings,
  };
}

const SESSION_SELECT = `
  SELECT s.id, s.code, s.title, s.active, s.created_at,
         (SELECT COUNT(*) FROM teams t WHERE t.session_id = s.id) AS team_count
  FROM lesson_sessions s
`;

/** Persistence and rules for Lesson Sessions, Teams, auth tokens and autosaved progress. */
export class LessonStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {}

  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  // ---- auth tokens -------------------------------------------------------------------------

  issueToken(kind: TokenKind, teamId: number | null = null): string {
    const token = randomBytes(32).toString('hex');
    const expiresAtMs = kind === 'teacher' ? this.now() + TEACHER_TOKEN_TTL_MS : null;
    this.db
      .prepare(
        'INSERT INTO auth_tokens (token_hash, kind, team_id, expires_at_ms) VALUES (?, ?, ?, ?)',
      )
      .run(hashToken(token), kind, teamId, expiresAtMs);
    return token;
  }

  /** Returns the team id for a team token (or null for a teacher token); undefined when invalid. */
  resolveToken(token: string, kind: TokenKind): { teamId: number | null } | undefined {
    const row = this.db
      .prepare('SELECT kind, team_id, expires_at_ms FROM auth_tokens WHERE token_hash = ?')
      .get(hashToken(token)) as
      | { kind: string; team_id: number | null; expires_at_ms: number | null }
      | undefined;
    if (!row || row.kind !== kind) {
      return undefined;
    }
    if (row.expires_at_ms !== null && row.expires_at_ms <= this.now()) {
      this.db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').run(hashToken(token));
      return undefined;
    }
    return { teamId: row.team_id };
  }

  // ---- lesson sessions ---------------------------------------------------------------------

  createSession(rawTitle: string): LessonSessionSummary {
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new LessonError(400, 'Укажите название Сессии урока');
    }
    if (title.length > LESSON_SESSION_TITLE_MAX_LENGTH) {
      throw new LessonError(400, 'Название Сессии урока слишком длинное');
    }

    const insert = this.db.prepare(
      'INSERT INTO lesson_sessions (code, title, active, created_at) VALUES (?, ?, 1, ?)',
    );
    for (let attempt = 0; attempt < CODE_GENERATION_ATTEMPTS; attempt += 1) {
      const code = generateSessionCode();
      const taken = this.db.prepare('SELECT 1 FROM lesson_sessions WHERE code = ?').get(code);
      if (taken) {
        continue;
      }
      const result = insert.run(code, title, new Date(this.now()).toISOString());
      return this.getSessionSummary(Number(result.lastInsertRowid));
    }
    throw new LessonError(500, 'Не удалось сгенерировать уникальный код Сессии урока');
  }

  getSessionSummary(id: number): LessonSessionSummary {
    const row = this.db.prepare(`${SESSION_SELECT} WHERE s.id = ?`).get(id) as
      | SessionRow
      | undefined;
    if (!row) {
      throw new LessonError(404, 'Сессия урока не найдена');
    }
    return toSummary(row);
  }

  listSessions(): LessonSessionSummary[] {
    const rows = this.db
      .prepare(`${SESSION_SELECT} ORDER BY s.id DESC`)
      .all() as unknown as SessionRow[];
    return rows.map(toSummary);
  }

  setSessionActive(id: number, active: boolean): LessonSessionSummary {
    const result = this.db
      .prepare('UPDATE lesson_sessions SET active = ? WHERE id = ?')
      .run(active ? 1 : 0, id);
    if (Number(result.changes) === 0) {
      throw new LessonError(404, 'Сессия урока не найдена');
    }
    return this.getSessionSummary(id);
  }

  private findSessionByCode(rawCode: string): SessionRow {
    const row = this.db
      .prepare(`${SESSION_SELECT} WHERE s.code = ?`)
      .get(normalizeSessionCode(rawCode)) as SessionRow | undefined;
    if (!row) {
      throw new LessonError(404, 'Сессия урока с таким кодом не найдена');
    }
    return row;
  }

  // ---- teams -------------------------------------------------------------------------------

  /** Names of the Teams in a Lesson Session, for picking one on the recovery screen. */
  listTeamNames(rawCode: string): SessionTeamName[] {
    const session = this.findSessionByCode(rawCode);
    const rows = this.db
      .prepare('SELECT id, name FROM teams WHERE session_id = ? ORDER BY name_key')
      .all(session.id) as unknown as Array<{ id: number; name: string }>;
    return rows.map((row) => ({ id: row.id, name: row.name }));
  }

  joinTeam(rawCode: string, rawName: string): TeamJoinResponse {
    const name = normalizeTeamName(rawName);
    if (name.length === 0) {
      throw new LessonError(400, 'Укажите название Команды');
    }
    if (name.length > TEAM_NAME_MAX_LENGTH) {
      throw new LessonError(400, 'Название Команды слишком длинное');
    }
    const session = this.findSessionByCode(rawCode);
    if (session.active !== 1) {
      throw new LessonError(403, 'Сессия урока закрыта для входа');
    }

    return this.transaction(() => {
      const nameKey = name.toLowerCase();
      const duplicate = this.db
        .prepare('SELECT 1 FROM teams WHERE session_id = ? AND name_key = ?')
        .get(session.id, nameKey);
      if (duplicate) {
        throw new LessonError(
          409,
          'Команда с таким названием уже есть в этой Сессии урока. Если это ваша Команда, восстановите вход по ПИН-коду.',
        );
      }

      const { seed, crafts } = this.generateUniqueCrafts(session.id);
      const pin = generatePin();
      const progression = createInitialMissionProgression();
      const result = this.db
        .prepare(
          `INSERT INTO teams (session_id, name, name_key, pin, selected_league, progression_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          session.id,
          name,
          nameKey,
          pin,
          'cadets',
          JSON.stringify(progression),
          new Date(this.now()).toISOString(),
        );
      const teamId = Number(result.lastInsertRowid);

      const insertLeague = this.db.prepare(
        'INSERT INTO team_leagues (team_id, league, seed, craft_json) VALUES (?, ?, ?, ?)',
      );
      for (const league of LEAGUES) {
        insertLeague.run(teamId, league, seed, JSON.stringify(crafts[league]));
      }

      const token = this.issueToken('team', teamId);
      return { ...this.buildTeamPayload(teamId, token), pin };
    });
  }

  recoverTeam(rawCode: string, teamId: number, pin: string): TeamSessionPayload {
    const session = this.findSessionByCode(rawCode);
    const team = this.db
      .prepare('SELECT * FROM teams WHERE id = ? AND session_id = ?')
      .get(teamId, session.id) as TeamRow | undefined;
    if (!team) {
      throw new LessonError(404, 'Команда не найдена в этой Сессии урока');
    }
    if (team.locked_until_ms > this.now()) {
      throw new LessonError(429, 'Слишком много неверных попыток. Подождите минуту и повторите.');
    }

    if (!secretsMatch(pin, team.pin)) {
      const failed = team.failed_pin_attempts + 1;
      if (failed >= MAX_FAILED_PIN_ATTEMPTS) {
        this.db
          .prepare('UPDATE teams SET failed_pin_attempts = 0, locked_until_ms = ? WHERE id = ?')
          .run(this.now() + PIN_LOCKOUT_MS, team.id);
      } else {
        this.db.prepare('UPDATE teams SET failed_pin_attempts = ? WHERE id = ?').run(failed, team.id);
      }
      throw new LessonError(403, 'Неверный ПИН-код');
    }

    this.db
      .prepare('UPDATE teams SET failed_pin_attempts = 0, locked_until_ms = 0 WHERE id = ?')
      .run(team.id);
    return this.buildTeamPayload(team.id, this.issueToken('team', team.id));
  }

  /** Rebuilds the session payload for a team that already holds a valid token. */
  getTeamSession(teamId: number, token: string): TeamSessionPayload {
    return this.buildTeamPayload(teamId, token);
  }

  saveProgress(teamId: number, rawUpdate: unknown): void {
    if (!isPlainObject(rawUpdate)) {
      throw new LessonError(400, 'Ожидается JSON-объект');
    }
    const progression = parseProgression(rawUpdate.progression);
    const { selectedLeague } = rawUpdate;
    if (!isLeague(selectedLeague)) {
      throw new LessonError(400, 'Неизвестная Лига');
    }
    this.db
      .prepare('UPDATE teams SET selected_league = ?, progression_json = ? WHERE id = ?')
      .run(selectedLeague, JSON.stringify(progression), teamId);
  }

  saveDraft(teamId: number, league: string, rawUpdate: unknown): TeamAutopilotDraft {
    if (!isLeague(league)) {
      throw new LessonError(404, 'Неизвестная Лига');
    }
    if (!isPlainObject(rawUpdate)) {
      throw new LessonError(400, 'Ожидается JSON-объект');
    }
    const { program, blocklyState } = rawUpdate;
    if (
      !isPlainObject(program) ||
      program.version !== 1 ||
      !Array.isArray(program.statements) ||
      !isPlainObject(blocklyState)
    ) {
      throw new LessonError(400, 'Некорректный черновик Автопилота');
    }
    const draft: TeamAutopilotDraft = {
      updatedAtIso: new Date(this.now()).toISOString(),
      program: program as unknown as AutopilotProgram,
      blocklyState,
    };
    const serialized = JSON.stringify(draft);
    if (Buffer.byteLength(serialized) > MAX_BLOCKLY_STATE_BYTES) {
      throw new LessonError(413, 'Черновик Автопилота слишком большой');
    }
    this.db
      .prepare('UPDATE team_leagues SET draft_json = ?, draft_updated_at = ? WHERE team_id = ? AND league = ?')
      .run(serialized, draft.updatedAtIso, teamId, league);
    return draft;
  }

  submitTestSeries(
    teamId: number,
    league: string,
    rawBody: unknown,
  ): TeamTestSeriesSubmissionResponse {
    if (!isLeague(league)) {
      throw new LessonError(404, 'Неизвестная Лига');
    }
    if (!isPlainObject(rawBody)) {
      throw new LessonError(400, 'Ожидается JSON-объект');
    }

    const team = this.db
      .prepare('SELECT id, session_id, created_at FROM teams WHERE id = ?')
      .get(teamId) as { id: number; session_id: number; created_at: string } | undefined;
    if (!team) {
      throw new LessonError(404, 'Команда не найдена');
    }

    const session = this.db
      .prepare('SELECT active FROM lesson_sessions WHERE id = ?')
      .get(team.session_id) as { active: number } | undefined;
    if (!session || session.active !== 1) {
      throw new LessonError(403, 'Сессия урока закрыта. Приём зачётных попыток завершён.');
    }

    const validation = validateAutopilotProgram(rawBody.program);
    if (!validation.valid) {
      throw new LessonError(400, validation.errors.map((e) => e.message).join(' '));
    }

    const initialRow = this.db
      .prepare('SELECT seed, craft_json FROM team_leagues WHERE team_id = ? AND league = ?')
      .get(teamId, league) as { seed: string; craft_json: string } | undefined;
    if (!initialRow) {
      throw new LessonError(404, 'Конфигурация Лиги не найдена');
    }

    const craft = JSON.parse(initialRow.craft_json) as CraftConfig;
    const scenarios = generateTestSeries(initialRow.seed, league);
    const result = evaluateTestSeries(validation.program, craft, scenarios);

    const submittedAtMs = this.now();
    const submittedAtIso = new Date(submittedAtMs).toISOString();
    const createdAtMs = Date.parse(team.created_at);
    const elapsedTimeS = Number.isFinite(createdAtMs)
      ? Math.max(0, Math.round(((submittedAtMs - createdAtMs) / 1000) * 1000) / 1000)
      : 0;

    return this.transaction(() => {
      const currentRow = this.db
        .prepare(
          `SELECT submissions_count, best_victory_rank, best_efficiency_percent,
                  best_avg_remaining_fuel_kg, best_total_fuel_burned_kg,
                  best_elapsed_time_s, best_submitted_at
           FROM team_leagues WHERE team_id = ? AND league = ?`,
        )
        .get(teamId, league) as TeamLeagueRow | undefined;
      if (!currentRow) {
        throw new LessonError(404, 'Конфигурация Лиги не найдена');
      }

      const submissionsCount = currentRow.submissions_count + 1;
      const existingBest = rowToBestResult(currentRow);
      let isNewBest = false;
      let bestResult = existingBest;

      if (result.passed) {
        const candidate: TeamLeagueBestResult = {
          victoryRank: result.victoryRank,
          efficiencyPercent: result.efficiencyPercent,
          averageRemainingFuelKg: result.averageRemainingFuelKg,
          totalFuelBurnedKg: result.totalFuelBurnedKg,
          elapsedTimeS,
          submittedAtIso,
        };
        if (!existingBest || compareLeagueRecords(candidate, existingBest) < 0) {
          isNewBest = true;
          bestResult = candidate;
          this.db
            .prepare(
              `UPDATE team_leagues
               SET submissions_count = ?,
                   best_victory_rank = ?,
                   best_efficiency_percent = ?,
                   best_avg_remaining_fuel_kg = ?,
                   best_total_fuel_burned_kg = ?,
                   best_elapsed_time_s = ?,
                   best_submitted_at = ?
               WHERE team_id = ? AND league = ?`,
            )
            .run(
              submissionsCount,
              candidate.victoryRank,
              candidate.efficiencyPercent,
              candidate.averageRemainingFuelKg,
              candidate.totalFuelBurnedKg,
              candidate.elapsedTimeS,
              candidate.submittedAtIso,
              teamId,
              league,
            );
        } else {
          this.db
            .prepare('UPDATE team_leagues SET submissions_count = ? WHERE team_id = ? AND league = ?')
            .run(submissionsCount, teamId, league);
        }
      } else {
        this.db
          .prepare('UPDATE team_leagues SET submissions_count = ? WHERE team_id = ? AND league = ?')
          .run(submissionsCount, teamId, league);
      }

      this.db
        .prepare(
          `INSERT INTO submission_attempts
             (team_id, league, submitted_at, elapsed_time_s, passed, victory_rank, efficiency_percent, failed_scenario_number)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          teamId,
          league,
          submittedAtIso,
          elapsedTimeS,
          result.passed ? 1 : 0,
          result.passed ? result.victoryRank : null,
          result.passed ? result.efficiencyPercent : null,
          result.passed ? null : result.failedScenario.scenarioNumber,
        );

      return {
        result,
        submissionsCount,
        isNewBest,
        bestResult,
      };
    });
  }

  // ---- internals ---------------------------------------------------------------------------

  /** Picks a craft seed whose Craft Configuration differs from every other Team in the session. */
  private generateUniqueCrafts(sessionId: number): {
    readonly seed: string;
    readonly crafts: Record<League, CraftConfig>;
  } {
    const existing = new Set(
      (
        this.db
          .prepare(
            `SELECT tl.craft_json FROM team_leagues tl
             JOIN teams t ON t.id = tl.team_id
             WHERE t.session_id = ? AND tl.league = 'cadets'`,
          )
          .all(sessionId) as unknown as Array<{ craft_json: string }>
      ).map((row) => row.craft_json),
    );

    for (let attempt = 0; attempt < CRAFT_GENERATION_ATTEMPTS; attempt += 1) {
      const seed = generateCraftSeed();
      const cadets = generateCraftConfig(seed, 'cadets');
      if (existing.has(JSON.stringify(cadets))) {
        continue;
      }
      return {
        seed,
        crafts: {
          cadets,
          engineers: generateCraftConfig(seed, 'engineers'),
          testers: generateCraftConfig(seed, 'testers'),
        },
      };
    }
    throw new LessonError(500, 'Не удалось подобрать уникальную Конфигурацию аппарата');
  }

  private buildTeamPayload(teamId: number, token: string): TeamSessionPayload {
    const team = this.db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId) as
      | TeamRow
      | undefined;
    if (!team) {
      throw new LessonError(404, 'Команда не найдена');
    }
    const session = this.db
      .prepare('SELECT code, title FROM lesson_sessions WHERE id = ?')
      .get(team.session_id) as { code: string; title: string };
    const leagueRows = this.db
      .prepare(
        `SELECT league, craft_json, draft_json, draft_updated_at,
                best_victory_rank, best_efficiency_percent, best_avg_remaining_fuel_kg,
                best_total_fuel_burned_kg, best_elapsed_time_s, best_submitted_at
         FROM team_leagues WHERE team_id = ?`,
      )
      .all(teamId) as unknown as TeamLeagueRow[];

    const crafts = {} as Record<League, CraftConfig>;
    const drafts: Partial<Record<League, TeamAutopilotDraft>> = {};
    const bestResults: Partial<Record<League, TeamLeagueBestResult>> = {};
    for (const row of leagueRows) {
      if (!isLeague(row.league)) {
        continue;
      }
      crafts[row.league] = JSON.parse(row.craft_json) as CraftConfig;
      if (row.draft_json) {
        drafts[row.league] = JSON.parse(row.draft_json) as TeamAutopilotDraft;
      }
      const best = rowToBestResult(row);
      if (best) {
        bestResults[row.league] = best;
      }
    }

    const state: TeamStateSnapshot = {
      progression: JSON.parse(team.progression_json) as MissionProgression,
      selectedLeague: isLeague(team.selected_league) ? team.selected_league : 'cadets',
      drafts,
      bestResults,
    };

    return {
      token,
      team: { id: team.id, name: team.name },
      session: { code: session.code, title: session.title },
      crafts,
      state,
    };
  }
}
