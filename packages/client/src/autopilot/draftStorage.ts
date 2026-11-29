import {
  AUTOPILOT_PROGRAM_VERSION,
  LEAGUES,
  validateAutopilotProgram,
  type AutopilotProgram,
  type League,
  type TeamAutopilotDraft,
  type TeamDraftUpdate,
} from '@moonlander/shared';
import { programToBlocklyState, type BlocklyWorkspaceState } from './serializer.js';

export type DraftScope =
  | { readonly kind: 'free_flight' }
  | { readonly kind: 'team'; readonly sessionCode: string; readonly teamId: number };

export const FREE_FLIGHT_DRAFT_SCOPE: DraftScope = { kind: 'free_flight' };

export interface StoredAutopilotDraft {
  readonly version: 1;
  readonly league: League;
  readonly updatedAtIso: string;
  readonly program: AutopilotProgram;
  readonly blocklyState: BlocklyWorkspaceState;
  readonly isPersisted: boolean;
  readonly pendingSync: boolean;
}

const STORAGE_KEY_PREFIX = 'moonlander:autopilot-draft:v1:';

export function getDraftScopeKey(scope: DraftScope): string {
  if (scope.kind === 'free_flight') {
    return 'free-flight';
  }
  return `team:${encodeURIComponent(scope.sessionCode)}:${scope.teamId}`;
}

function getDraftStorageKey(league: League, scope: DraftScope): string {
  return `${STORAGE_KEY_PREFIX}${getDraftScopeKey(scope)}:${league}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Minimal non-solving starter scaffold demonstrating how blocks connect without giving away
 * a winning solution in any League.
 */
export function createStarterScaffoldProgram(): AutopilotProgram {
  return {
    version: AUTOPILOT_PROGRAM_VERSION,
    statements: [
      {
        kind: 'if',
        branches: [
          {
            condition: {
              kind: 'compare',
              op: 'gt',
              left: { kind: 'sensor', sensor: 'descent_speed' },
              right: { kind: 'number', value: 20 },
            },
            body: [{ kind: 'set_throttle', value: { kind: 'number', value: 50 } }],
          },
        ],
        elseBody: [{ kind: 'set_throttle', value: { kind: 'number', value: 0 } }],
      },
    ],
  };
}

export function loadAutopilotDraft(
  league: League,
  scope: DraftScope = FREE_FLIGHT_DRAFT_SCOPE,
): StoredAutopilotDraft {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(getDraftStorageKey(league, scope));
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isPlainObject(parsed) && parsed.version === AUTOPILOT_PROGRAM_VERSION) {
          const updatedAtIso =
            typeof parsed.updatedAtIso === 'string'
              ? parsed.updatedAtIso
              : new Date().toISOString();
          const pendingSync = parsed.pendingSync === true;
          const validation = validateAutopilotProgram(parsed.program);
          if (validation.valid) {
            const blocklyState = isPlainObject(parsed.blocklyState)
              ? parsed.blocklyState
              : programToBlocklyState(validation.program);
            return {
              version: 1,
              league,
              updatedAtIso,
              program: validation.program,
              blocklyState,
              isPersisted: true,
              pendingSync,
            };
          }
          if (isPlainObject(parsed.blocklyState)) {
            return {
              version: 1,
              league,
              updatedAtIso,
              program: { version: AUTOPILOT_PROGRAM_VERSION, statements: [] },
              blocklyState: parsed.blocklyState,
              isPersisted: true,
              pendingSync,
            };
          }
        }
      }
    }
  } catch {
    // Ignore corrupted storage or disabled localStorage and fall back to starter scaffold
  }

  const starter = createStarterScaffoldProgram();
  return {
    version: 1,
    league,
    updatedAtIso: '',
    program: starter,
    blocklyState: programToBlocklyState(starter),
    isPersisted: false,
    pendingSync: false,
  };
}

export function saveAutopilotDraft(
  league: League,
  program: AutopilotProgram,
  blocklyState: BlocklyWorkspaceState,
  scope: DraftScope = FREE_FLIGHT_DRAFT_SCOPE,
): StoredAutopilotDraft {
  const updatedAtIso = new Date().toISOString();
  const pendingSync = scope.kind === 'team';
  let isPersisted = false;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        getDraftStorageKey(league, scope),
        JSON.stringify({
          version: 1,
          league,
          updatedAtIso,
          program,
          blocklyState,
          pendingSync,
        }),
      );
      isPersisted = true;
    }
  } catch {
    // Ignore storage quota or private-mode failures
  }

  return {
    version: 1,
    league,
    updatedAtIso: isPersisted ? updatedAtIso : '',
    program,
    blocklyState,
    isPersisted,
    pendingSync: isPersisted ? pendingSync : false,
  };
}

/** Marks a locally stored draft as synchronized with the server. */
export function markAutopilotDraftSynced(league: League, scope: DraftScope): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    const key = getDraftStorageKey(league, scope);
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed) || parsed.pendingSync !== true) {
      return;
    }
    window.localStorage.setItem(
      key,
      JSON.stringify({
        ...parsed,
        pendingSync: false,
      }),
    );
  } catch {
    // Ignore storage failures.
  }
}

/** Removes every locally stored League draft within the given scope. */
export function clearAutopilotDrafts(scope: DraftScope = FREE_FLIGHT_DRAFT_SCOPE): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (const league of LEAGUES) {
        window.localStorage.removeItem(getDraftStorageKey(league, scope));
      }
    }
  } catch {
    // Ignore unavailable storage.
  }
}

/**
 * Replaces the team's local drafts with server-side drafts, preserving any locally edited
 * drafts that have not yet been synced to the server. Returns those unsynced drafts so the
 * caller can re-queue them immediately.
 */
export function hydrateAutopilotDrafts(
  drafts: Readonly<Partial<Record<League, TeamAutopilotDraft>>>,
  scope: DraftScope = FREE_FLIGHT_DRAFT_SCOPE,
): Partial<Record<League, TeamDraftUpdate>> {
  const unsynced: Partial<Record<League, TeamDraftUpdate>> = {};

  for (const league of LEAGUES) {
    const existing = loadAutopilotDraft(league, scope);
    if (existing.isPersisted && existing.pendingSync) {
      unsynced[league] = {
        program: existing.program,
        blocklyState: existing.blocklyState,
      };
      continue;
    }

    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const key = getDraftStorageKey(league, scope);
        const draft = drafts[league];
        if (!draft) {
          window.localStorage.removeItem(key);
          continue;
        }
        window.localStorage.setItem(
          key,
          JSON.stringify({
            version: 1,
            league,
            updatedAtIso: draft.updatedAtIso,
            program: draft.program,
            blocklyState: draft.blocklyState,
            pendingSync: false,
          }),
        );
      }
    } catch {
      // Ignore storage quota or private-mode failures
    }
  }

  return unsynced;
}
