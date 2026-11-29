import type { AutopilotProgram } from './autopilot.js';
import type { LeagueBestResult, TestSeriesResult, VictoryRank } from './testSeries.js';
import type { CraftConfig, League, MissionProgression, MissionStage } from './types.js';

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

export type TeamLeagueBestResult = LeagueBestResult;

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

export interface LeaderboardEntry {
  readonly place: number;
  readonly teamId: number;
  readonly teamName: string;
  readonly sessionCode: string;
  readonly sessionTitle: string;
  readonly league: League;
  readonly victoryRank: VictoryRank;
  readonly efficiencyPercent: number;
  readonly totalFuelBurnedKg: number;
  readonly averageRemainingFuelKg: number;
  readonly elapsedTimeS: number;
  readonly submittedAtIso: string;
}

export interface InProgressLeaderboardEntry {
  readonly teamId: number;
  readonly teamName: string;
  readonly sessionCode: string;
  readonly sessionTitle: string;
  readonly selectedLeague: League;
  readonly currentStage: MissionStage;
  readonly createdAtIso: string;
}

export type LeagueLeaderboards = Readonly<Record<League, readonly LeaderboardEntry[]>>;

export interface SessionLeaderboardResponse {
  readonly session: LessonSessionSummary;
  readonly generatedAtIso: string;
  readonly leagues: LeagueLeaderboards;
  readonly inProgress: readonly InProgressLeaderboardEntry[];
}

export interface WeekLeaderboardResponse {
  readonly generatedAtIso: string;
  readonly sessionCount: number;
  readonly leagues: LeagueLeaderboards;
  readonly inProgress: readonly InProgressLeaderboardEntry[];
}

export interface TeacherLastSubmission {
  readonly league: League;
  readonly submittedAtIso: string;
  readonly passed: boolean;
  readonly victoryRank: VictoryRank | null;
  readonly efficiencyPercent: number | null;
  readonly failedScenarioNumber: number | null;
}

export interface TeacherTeamSummary {
  readonly id: number;
  readonly name: string;
  readonly pin: string;
  readonly hidden: boolean;
  readonly createdAtIso: string;
  readonly selectedLeague: League;
  readonly currentStage: MissionStage;
  readonly unlockedStages: readonly MissionStage[];
  readonly trainerAttempts: number;
  readonly earthControlAttempts: number;
  readonly submissionsByLeague: Readonly<Record<League, number>>;
  readonly totalSubmissions: number;
  readonly totalAttempts: number;
  readonly bestResults: Readonly<Partial<Record<League, TeamLeagueBestResult>>>;
  readonly lastSubmission: TeacherLastSubmission | null;
}

export interface TeacherSessionDetail {
  readonly session: LessonSessionSummary;
  readonly teams: readonly TeacherTeamSummary[];
}

export interface TeacherTeamModerationUpdate {
  readonly name?: string;
  readonly hidden?: boolean;
}
