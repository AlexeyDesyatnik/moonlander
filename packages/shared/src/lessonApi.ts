import type { AutopilotProgram } from './autopilot.js';
import type { TestSeriesResult, VictoryRank } from './testSeries.js';
import type { CraftConfig, League, MissionProgression } from './types.js';

/** Alphabet of Lesson Session codes: no 0/O, 1/I/L so a code is read out loud unambiguously. */
export const LESSON_SESSION_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const LESSON_SESSION_CODE_LENGTH = 6;
export const TEAM_PIN_LENGTH = 4;
export const TEAM_NAME_MAX_LENGTH = 40;
export const LESSON_SESSION_TITLE_MAX_LENGTH = 80;

export interface LessonSessionSummary {
  readonly id: number;
  readonly code: string;
  readonly title: string;
  readonly active: boolean;
  readonly createdAtIso: string;
  readonly teamCount: number;
}

/** Opaque serialized Blockly workspace; the server stores it as-is. */
export type StoredBlocklyState = Readonly<Record<string, unknown>>;

export interface TeamAutopilotDraft {
  readonly updatedAtIso: string;
  readonly program: AutopilotProgram;
  readonly blocklyState: StoredBlocklyState;
}

export interface TeamLeagueBestResult {
  readonly victoryRank: VictoryRank;
  readonly efficiencyPercent: number;
  readonly averageRemainingFuelKg: number;
  readonly totalFuelBurnedKg: number;
  readonly elapsedTimeS: number;
  readonly submittedAtIso: string;
}

export interface TeamStateSnapshot {
  readonly progression: MissionProgression;
  readonly selectedLeague: League;
  readonly drafts: Readonly<Partial<Record<League, TeamAutopilotDraft>>>;
  readonly bestResults: Readonly<Partial<Record<League, TeamLeagueBestResult>>>;
}

export interface TeamTestSeriesSubmissionRequest {
  readonly program: AutopilotProgram;
}

export interface TeamTestSeriesSubmissionResponse {
  readonly result: TestSeriesResult;
  readonly submissionsCount: number;
  readonly isNewBest: boolean;
  readonly bestResult: TeamLeagueBestResult | null;
}

export interface TeamSessionPayload {
  readonly token: string;
  readonly team: { readonly id: number; readonly name: string };
  readonly session: { readonly code: string; readonly title: string };
  /** Server-pinned individual Craft Configuration for every League. */
  readonly crafts: Readonly<Record<League, CraftConfig>>;
  readonly state: TeamStateSnapshot;
}

export interface TeamJoinResponse extends TeamSessionPayload {
  /** 4-digit recovery PIN for restoring the team session on another browser or PC. */
  readonly pin: string;
}

export interface TeamProgressUpdate {
  readonly progression: MissionProgression;
  readonly selectedLeague: League;
}

export interface TeamDraftUpdate {
  readonly program: AutopilotProgram;
  readonly blocklyState: StoredBlocklyState;
}

export interface SessionTeamName {
  readonly id: number;
  readonly name: string;
}
