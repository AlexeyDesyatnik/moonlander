import {
  AUTOPILOT_PROGRAM_VERSION,
  LEAGUES,
  validateAutopilotProgram,
  type AutopilotProgram,
  type League,
  type TeamAutopilotDraft,
} from '@moonlander/shared';
import { programToBlocklyState, type BlocklyWorkspaceState } from './serializer.js';

export interface StoredAutopilotDraft {
  readonly version: 1;
  readonly league: League;
  readonly updatedAtIso: string;
  readonly program: AutopilotProgram;
  readonly blocklyState: BlocklyWorkspaceState;
  readonly isPersisted: boolean;
}

const STORAGE_KEY_PREFIX = 'moonlander:autopilot-draft:v1:';

function getDraftStorageKey(league: League): string {
  return `${STORAGE_KEY_PREFIX}${league}`;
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

export function loadAutopilotDraft(league: League): StoredAutopilotDraft {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(getDraftStorageKey(league));
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isPlainObject(parsed) && parsed.version === AUTOPILOT_PROGRAM_VERSION) {
          const updatedAtIso =
            typeof parsed.updatedAtIso === 'string'
              ? parsed.updatedAtIso
              : new Date().toISOString();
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
  };
}

export function saveAutopilotDraft(
  league: League,
  program: AutopilotProgram,
  blocklyState: BlocklyWorkspaceState,
): StoredAutopilotDraft {
  const draft: StoredAutopilotDraft = {
    version: 1,
    league,
    updatedAtIso: new Date().toISOString(),
    program,
    blocklyState,
    isPersisted: true,
  };

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        getDraftStorageKey(league),
        JSON.stringify({
          version: draft.version,
          league: draft.league,
          updatedAtIso: draft.updatedAtIso,
          program: draft.program,
          blocklyState: draft.blocklyState,
        }),
      );
    }
  } catch {
    // Ignore storage quota or private-mode failures
  }

  return draft;
}

/** Removes every locally stored League draft (used when the active Team changes). */
export function clearAutopilotDrafts(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (const league of LEAGUES) {
        window.localStorage.removeItem(getDraftStorageKey(league));
      }
    }
  } catch {
    // Ignore unavailable storage.
  }
}

/**
 * Replaces the local drafts with the Team's server-side drafts, so the constructor
 * opens exactly what the Team saved, on this or any other computer.
 */
export function hydrateAutopilotDrafts(
  drafts: Readonly<Partial<Record<League, TeamAutopilotDraft>>>,
): void {
  clearAutopilotDrafts();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (const league of LEAGUES) {
        const draft = drafts[league];
        if (!draft) {
          continue;
        }
        window.localStorage.setItem(
          getDraftStorageKey(league),
          JSON.stringify({
            version: 1,
            league,
            updatedAtIso: draft.updatedAtIso,
            program: draft.program,
            blocklyState: draft.blocklyState,
          }),
        );
      }
    }
  } catch {
    // Ignore storage quota or private-mode failures
  }
}
