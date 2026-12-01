import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearAutopilotDrafts,
  FREE_FLIGHT_DRAFT_SCOPE,
  hydrateAutopilotDrafts,
  loadAutopilotDraft,
  loadAutopilotDraftWithFallback,
  markAutopilotDraftSynced,
  saveAutopilotDraft,
  type DraftScope,
} from '../src/autopilot/draftStorage.js';
import {
  installMemoryLocalStorage,
  makeProgram,
  type MemoryStorage,
} from './testHelpers.js';

describe('draftStorage', () => {
  let storage: MemoryStorage;
  let restoreWindow: () => void;

  beforeEach(() => {
    ({ storage, restore: restoreWindow } = installMemoryLocalStorage());
  });

  afterEach(() => {
    restoreWindow();
  });

  it('returns isPersisted: false when localStorage.setItem throws', () => {
    storage.throwOnSet = true;

    const saved = saveAutopilotDraft('cadets', makeProgram(42), { blocks: { blocks: [] } });

    expect(saved.isPersisted).toBe(false);
  });

  it('keeps free-flight drafts isolated when hydrating and clearing a team session', () => {
    const freeFlightProgram = makeProgram(77);
    const teamScope: DraftScope = { kind: 'team', sessionCode: 'ABC123', teamId: 10 };
    const serverProgram = makeProgram(33);

    saveAutopilotDraft('cadets', freeFlightProgram, { blocks: { free: true } }, FREE_FLIGHT_DRAFT_SCOPE);

    hydrateAutopilotDrafts(
      {
        cadets: {
          updatedAtIso: '2026-11-29T10:00:00.000Z',
          program: serverProgram,
          blocklyState: { blocks: { team: true } },
        },
      },
      teamScope,
    );

    const teamLoaded = loadAutopilotDraft('cadets', teamScope);
    expect(teamLoaded.program).toEqual(serverProgram);
    expect(teamLoaded.isPersisted).toBe(true);

    clearAutopilotDrafts(teamScope);

    const freeFlightLoaded = loadAutopilotDraft('cadets', FREE_FLIGHT_DRAFT_SCOPE);
    expect(freeFlightLoaded.isPersisted).toBe(true);
    expect(freeFlightLoaded.program).toEqual(freeFlightProgram);

    const teamAfterClear = loadAutopilotDraft('cadets', teamScope);
    expect(teamAfterClear.isPersisted).toBe(false);
  });

  it('preserves unsynced local team drafts during hydration and returns them for re-sync', () => {
    const teamScope: DraftScope = { kind: 'team', sessionCode: 'ABC123', teamId: 10 };
    const offlineProgram = makeProgram(88);
    const offlineBlockly = { blocks: { offline: true } };
    const staleServerProgram = makeProgram(15);
    const syncedServerProgram = makeProgram(25);

    const saved = saveAutopilotDraft('cadets', offlineProgram, offlineBlockly, teamScope);
    expect(saved.pendingSync).toBe(true);

    const unsynced = hydrateAutopilotDrafts(
      {
        cadets: {
          updatedAtIso: '2026-11-29T09:00:00.000Z',
          program: staleServerProgram,
          blocklyState: { blocks: { stale: true } },
        },
        engineers: {
          updatedAtIso: '2026-11-29T09:30:00.000Z',
          program: syncedServerProgram,
          blocklyState: { blocks: { synced: true } },
        },
      },
      teamScope,
    );

    // Local dirty cadets draft must survive hydration and be returned for sync.
    expect(unsynced).toEqual({
      cadets: {
        program: offlineProgram,
        blocklyState: offlineBlockly,
      },
    });
    const cadetsLoaded = loadAutopilotDraft('cadets', teamScope);
    expect(cadetsLoaded.program).toEqual(offlineProgram);
    expect(cadetsLoaded.pendingSync).toBe(true);

    // Non-dirty engineers draft must be hydrated from server with pendingSync: false.
    const engineersLoaded = loadAutopilotDraft('engineers', teamScope);
    expect(engineersLoaded.program).toEqual(syncedServerProgram);
    expect(engineersLoaded.pendingSync).toBe(false);

    // Once marked synced, a subsequent hydration can replace it with a newer server version.
    markAutopilotDraftSynced('cadets', teamScope);
    expect(loadAutopilotDraft('cadets', teamScope).pendingSync).toBe(false);

    const newerServerProgram = makeProgram(99);
    const unsyncedAfterSync = hydrateAutopilotDrafts(
      {
        cadets: {
          updatedAtIso: '2026-11-29T10:30:00.000Z',
          program: newerServerProgram,
          blocklyState: { blocks: { newer: true } },
        },
      },
      teamScope,
    );
    expect(unsyncedAfterSync).toEqual({});
    expect(loadAutopilotDraft('cadets', teamScope).program).toEqual(newerServerProgram);
  });

  it('does not leak unsynced drafts from one team into another team', () => {
    const teamA: DraftScope = { kind: 'team', sessionCode: 'ABC123', teamId: 1 };
    const teamB: DraftScope = { kind: 'team', sessionCode: 'ABC123', teamId: 2 };
    const teamAProgram = makeProgram(61);
    const teamBServerProgram = makeProgram(12);

    saveAutopilotDraft('cadets', teamAProgram, { blocks: { team: 'A' } }, teamA);

    const unsyncedB = hydrateAutopilotDrafts(
      {
        cadets: {
          updatedAtIso: '2026-11-29T10:00:00.000Z',
          program: teamBServerProgram,
          blocklyState: { blocks: { team: 'B' } },
        },
      },
      teamB,
    );

    expect(unsyncedB).toEqual({});
    expect(loadAutopilotDraft('cadets', teamB).program).toEqual(teamBServerProgram);
    expect(loadAutopilotDraft('cadets', teamA).program).toEqual(teamAProgram);
  });

  it('preserves pendingSync drafts when clearing with preservePendingSync: true', () => {
    const teamScope: DraftScope = { kind: 'team', sessionCode: 'ABC123', teamId: 10 };
    const unsyncedProgram = makeProgram(91);
    const syncedProgram = makeProgram(44);

    saveAutopilotDraft('cadets', unsyncedProgram, { blocks: { unsynced: true } }, teamScope);
    const synced = saveAutopilotDraft(
      'engineers',
      syncedProgram,
      { blocks: { synced: true } },
      teamScope,
    );
    markAutopilotDraftSynced('engineers', teamScope, synced.localRevision);

    clearAutopilotDrafts(teamScope, { preservePendingSync: true });

    const cadetsAfter = loadAutopilotDraft('cadets', teamScope);
    expect(cadetsAfter.isPersisted).toBe(true);
    expect(cadetsAfter.pendingSync).toBe(true);
    expect(cadetsAfter.program).toEqual(unsyncedProgram);

    const engineersAfter = loadAutopilotDraft('engineers', teamScope);
    expect(engineersAfter.isPersisted).toBe(false);
  });

  it('does not clear pendingSync when markAutopilotDraftSynced receives an older revision', () => {
    const teamScope: DraftScope = { kind: 'team', sessionCode: 'ABC123', teamId: 10 };
    const draftX = saveAutopilotDraft('cadets', makeProgram(10), { blocks: { v: 'X' } }, teamScope);
    const draftY = saveAutopilotDraft('cadets', makeProgram(20), { blocks: { v: 'Y' } }, teamScope);

    // Tab A confirms X after Tab B already wrote Y to shared localStorage.
    markAutopilotDraftSynced('cadets', teamScope, draftX.localRevision);

    const afterStaleAck = loadAutopilotDraft('cadets', teamScope);
    expect(afterStaleAck.program).toEqual(makeProgram(20));
    expect(afterStaleAck.pendingSync).toBe(true);

    // Confirming Y clears pendingSync as expected.
    markAutopilotDraftSynced('cadets', teamScope, draftY.localRevision);
    expect(loadAutopilotDraft('cadets', teamScope).pendingSync).toBe(false);
  });

  it('carries over an existing program when switching to a league with no saved draft yet', () => {
    const cadetsProgram = makeProgram(65);
    const cadetsBlockly = { blocks: { from: 'cadets' } };
    saveAutopilotDraft('cadets', cadetsProgram, cadetsBlockly, FREE_FLIGHT_DRAFT_SCOPE);

    const inherited = loadAutopilotDraftWithFallback(
      'engineers',
      FREE_FLIGHT_DRAFT_SCOPE,
      'cadets',
    );
    expect(inherited.league).toBe('engineers');
    expect(inherited.isPersisted).toBe(false);
    expect(inherited.program).toEqual(cadetsProgram);
    expect(inherited.blocklyState).toEqual(cadetsBlockly);

    // Once the target league has its own persisted draft, it is preserved instead of overwritten.
    const engineersProgram = makeProgram(82);
    saveAutopilotDraft('engineers', engineersProgram, { blocks: { from: 'engineers' } }, FREE_FLIGHT_DRAFT_SCOPE);
    const ownDraft = loadAutopilotDraftWithFallback('engineers', FREE_FLIGHT_DRAFT_SCOPE, 'cadets');
    expect(ownDraft.isPersisted).toBe(true);
    expect(ownDraft.program).toEqual(engineersProgram);
  });

  it('does not carry over an explicitly cleared empty workspace into another league', () => {
    saveAutopilotDraft(
      'cadets',
      { version: 1, statements: [] },
      { blocks: { empty: true } },
      FREE_FLIGHT_DRAFT_SCOPE,
    );

    const fallback = loadAutopilotDraftWithFallback('engineers', FREE_FLIGHT_DRAFT_SCOPE, 'cadets');
    expect(fallback.isPersisted).toBe(false);
    expect(fallback.program.statements.length).toBeGreaterThan(0);
  });
});
