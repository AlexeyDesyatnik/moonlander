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
  readonly localRevision?: string;
}

const STORAGE_KEY_PREFIX = 'moonlander:autopilot-draft:v1:';
let localRevisionCounter = 0;

function createLocalRevision(updatedAtIso: string): string {
  localRevisionCounter += 1;
  return `${updatedAtIso}:${localRevisionCounter}:${Math.random().toString(36).slice(2, 8)}`;
}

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
          const localRevision =
            typeof parsed.localRevision === 'string' ? parsed.localRevision : undefined;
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
              ...(localRevision ? { localRevision } : {}),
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
              ...(localRevision ? { localRevision } : {}),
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

/**
 * Loads the draft for `league`. If `league` has no persisted draft yet in `scope`,
 * carries over a non-empty persisted program from `preferredSourceLeague` (or the most
 * recently updated league in the same scope) so students moving to a harder league can
 * build directly on their existing autopilot.
 */
export function loadAutopilotDraftWithFallback(
  league: League,
  scope: DraftScope = FREE_FLIGHT_DRAFT_SCOPE,
  preferredSourceLeague?: League,
): StoredAutopilotDraft {
  const direct = loadAutopilotDraft(league, scope);
  if (direct.isPersisted) {
    return direct;
  }

  const candidateLeagues: League[] = [];
  if (preferredSourceLeague && preferredSourceLeague !== league) {
    candidateLeagues.push(preferredSourceLeague);
  }

  const otherPersisted = LEAGUES.filter(
    (lg) => lg !== league && lg !== preferredSourceLeague,
  )
    .map((lg) => loadAutopilotDraft(lg, scope))
    .filter((draft) => draft.isPersisted && draft.program.statements.length > 0)
    .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));

  for (const sourceLeague of candidateLeagues) {
    const candidate = loadAutopilotDraft(sourceLeague, scope);
    if (candidate.isPersisted && candidate.program.statements.length > 0) {
      return {
        version: 1,
        league,
        updatedAtIso: '',
        program: candidate.program,
        blocklyState: candidate.blocklyState,
        isPersisted: false,
        pendingSync: false,
      };
    }
  }

  const latestOther = otherPersisted[0];
  if (latestOther) {
    return {
      version: 1,
      league,
      updatedAtIso: '',
      program: latestOther.program,
      blocklyState: latestOther.blocklyState,
      isPersisted: false,
      pendingSync: false,
    };
  }

  return direct;
}

export function saveAutopilotDraft(
  league: League,
  program: AutopilotProgram,
  blocklyState: BlocklyWorkspaceState,
  scope: DraftScope = FREE_FLIGHT_DRAFT_SCOPE,
): StoredAutopilotDraft {
  const updatedAtIso = new Date().toISOString();
  const pendingSync = scope.kind === 'team';
  const localRevision = createLocalRevision(updatedAtIso);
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
          localRevision,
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
    ...(isPersisted ? { localRevision } : {}),
  };
}

/**
 * Marks a locally stored draft as synchronized with the server.
 * When expectedRevision is provided, only clears pendingSync if the stored draft
 * still matches that exact revision (prevents a stale tab from clearing a newer edit).
 */
export function markAutopilotDraftSynced(
  league: League,
  scope: DraftScope,
  expectedRevision?: string,
): void {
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
    if (expectedRevision !== undefined) {
      const currentRevision =
        typeof parsed.localRevision === 'string'
          ? parsed.localRevision
          : typeof parsed.updatedAtIso === 'string'
            ? parsed.updatedAtIso
            : undefined;
      if (currentRevision !== expectedRevision) {
        return;
      }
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

export interface ClearAutopilotDraftsOptions {
  /** When true, keeps drafts that still have unsynced local edits (pendingSync === true). */
  readonly preservePendingSync?: boolean;
}

/** Removes locally stored League drafts within the given scope. */
export function clearAutopilotDrafts(
  scope: DraftScope = FREE_FLIGHT_DRAFT_SCOPE,
  options?: ClearAutopilotDraftsOptions,
): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (const league of LEAGUES) {
        const key = getDraftStorageKey(league, scope);
        if (options?.preservePendingSync) {
          const raw = window.localStorage.getItem(key);
          if (raw) {
            try {
              const parsed: unknown = JSON.parse(raw);
              if (isPlainObject(parsed) && parsed.pendingSync === true) {
                continue;
              }
            } catch {
              // Corrupted entry can safely be removed.
            }
          }
        }
        window.localStorage.removeItem(key);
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
