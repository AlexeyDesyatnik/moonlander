import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInitialMissionProgression,
  type AutopilotProgram,
  type TeamStateSnapshot,
} from '@moonlander/shared';
import {
  loadAutopilotDraft,
  saveAutopilotDraft,
  type DraftScope,
} from '../src/autopilot/draftStorage.js';
import { initializeTeamSyncSession, type SyncStatus } from '../src/api/teamSync.js';
import {
  formatDraftSavePill,
  resolveDraftSaveStatus,
  SYNC_STATUS_LABELS,
} from '../src/autopilot/draftSaveStatus.js';
import { installMemoryLocalStorage, makeProgram } from './testHelpers.js';

describe('autopilot save & sync UI integration', () => {
  let restoreWindow: () => void;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    ({ restore: restoreWindow } = installMemoryLocalStorage());
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    restoreWindow();
  });

  it('shows save failure state without timestamp when localStorage persistence fails', () => {
    const status = resolveDraftSaveStatus(false);
    expect(status).toBe('save_failed');

    const pill = formatDraftSavePill(status, 'Курсанты', '14:30');
    expect(pill.isError).toBe(true);
    expect(pill.text).not.toContain('14:30');
    expect(pill.text).not.toContain('сохранён');
    expect(pill.text).toMatch(/не удалось сохранить/i);
  });

  it('shows saved timestamp when persistence succeeds and starter label before first edit', () => {
    const savedPill = formatDraftSavePill(resolveDraftSaveStatus(true), 'Инженеры', '14:35');
    expect(savedPill.isError).toBe(false);
    expect(savedPill.text).toBe('Черновик «Инженеры» сохранён · 14:35');

    const starterPill = formatDraftSavePill('starter', 'Инженеры', '');
    expect(starterPill.isError).toBe(false);
    expect(starterPill.text).toBe('Стартовый шаблон · Инженеры');
  });

  it('provides a clear non-offline label for 413 draft_too_large sync status', () => {
    const label = SYNC_STATUS_LABELS.draft_too_large;
    expect(label).toMatch(/слишком большой/i);
    expect(label).not.toMatch(/нет связи/i);
  });

  it('initializeTeamSyncSession re-uploads unsynced offline draft and clears pendingSync once saved', async () => {
    const teamScope: DraftScope = { kind: 'team', sessionCode: 'ROOM1', teamId: 7 };
    const offlineProgram = makeProgram(95);
    const offlineBlockly = { blocks: { offline: 95 } };
    const staleServerProgram = makeProgram(10);

    // 1. User edits offline; draft is saved locally with pendingSync: true.
    saveAutopilotDraft('cadets', offlineProgram, offlineBlockly, teamScope);

    // 2. User reopens tab when network is back; server returns older draft.
    const serverState: TeamStateSnapshot = {
      progression: createInitialMissionProgression(),
      selectedLeague: 'cadets',
      drafts: {
        cadets: {
          updatedAtIso: '2026-11-29T09:00:00.000Z',
          program: staleServerProgram,
          blocklyState: { blocks: { stale: 10 } },
        },
      },
      bestResults: {},
    };

    const uploadedDrafts: Array<{ url: string; program: AutopilotProgram }> = [];
    globalThis.fetch = vi.fn(async (url, init) => {
      const body = JSON.parse(String(init?.body)) as { program: AutopilotProgram };
      uploadedDrafts.push({ url: String(url), program: body.program });
      return new Response(JSON.stringify({ updatedAtIso: '2026-11-29T10:05:00.000Z' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const statuses: SyncStatus[] = [];
    const { sync, initialStatus } = initializeTeamSyncSession(
      {
        token: 'token-restore',
        team: { id: 7, name: 'Команда' },
        session: { code: 'ROOM1', title: 'Урок' },
        state: serverState,
      },
      (s) => statuses.push(s),
      () => undefined,
    );

    expect(initialStatus).toBe('saving');

    await vi.advanceTimersByTimeAsync(600);

    expect(uploadedDrafts).toEqual([
      { url: '/api/team/drafts/cadets', program: offlineProgram },
    ]);
    expect(statuses.at(-1)).toBe('saved');
    expect(loadAutopilotDraft('cadets', teamScope).pendingSync).toBe(false);
    expect(loadAutopilotDraft('cadets', teamScope).program).toEqual(offlineProgram);
    sync.dispose();
  });
});
