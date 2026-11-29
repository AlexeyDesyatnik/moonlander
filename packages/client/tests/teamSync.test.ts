import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInitialMissionProgression,
  type League,
  type TeamStateSnapshot,
} from '@moonlander/shared';
import { TeamSyncClient, type SyncStatus } from '../src/api/teamSync.js';
import { makeProgram } from './testHelpers.js';

function makeInitialState(): TeamStateSnapshot {
  return {
    progression: createInitialMissionProgression(),
    selectedLeague: 'cadets',
    drafts: {},
    bestResults: {},
  };
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: status === 204 ? undefined : { 'content-type': 'application/json' },
  });
}

describe('TeamSyncClient', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('flush waits for in-flight request and sends edits queued during flight', async () => {
    const firstReq = deferred<Response>();
    const secondReq = deferred<Response>();
    const sentBodies: unknown[] = [];

    globalThis.fetch = vi.fn(async (_url, init) => {
      sentBodies.push(JSON.parse(String(init?.body)));
      if (sentBodies.length === 1) {
        return firstReq.promise;
      }
      return secondReq.promise;
    }) as typeof fetch;

    const statuses: SyncStatus[] = [];
    const client = new TeamSyncClient(
      'token-1',
      makeInitialState(),
      (s) => statuses.push(s),
      () => undefined,
    );

    // Queue edit #1 and let debounce start the first request.
    client.queueDraft('cadets', {
      program: makeProgram(10),
      blocklyState: { edit: 1 },
    });
    await vi.advanceTimersByTimeAsync(600);
    expect(sentBodies).toHaveLength(1);

    // While edit #1 is in flight, queue edit #2 and immediately call flush() (e.g. leaveTeam).
    client.queueDraft('cadets', {
      program: makeProgram(20),
      blocklyState: { edit: 2 },
    });

    let flushed = false;
    const flushPromise = client.flush().then(() => {
      flushed = true;
    });

    // Must NOT resolve before both edit #1 and edit #2 finish.
    await Promise.resolve();
    expect(flushed).toBe(false);

    firstReq.resolve(jsonResponse({ updatedAtIso: '2026-11-29T10:00:00.000Z' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(sentBodies).toHaveLength(2);
    expect(flushed).toBe(false);

    secondReq.resolve(jsonResponse({ updatedAtIso: '2026-11-29T10:00:01.000Z' }));
    await flushPromise;

    expect(flushed).toBe(true);
    expect(sentBodies).toHaveLength(2);
    expect((sentBodies[1] as { blocklyState: { edit: number } }).blocklyState.edit).toBe(2);
    expect(statuses.at(-1)).toBe('saved');
    client.dispose();
  });

  it('does not cancel returning to initial league while switch to another league is in flight', async () => {
    const firstReq = deferred<Response>();
    const secondReq = deferred<Response>();
    const sentLeagues: string[] = [];

    globalThis.fetch = vi.fn(async (_url, init) => {
      const parsed = JSON.parse(String(init?.body)) as { selectedLeague: string };
      sentLeagues.push(parsed.selectedLeague);
      if (sentLeagues.length === 1) {
        return firstReq.promise;
      }
      return secondReq.promise;
    }) as typeof fetch;

    const initial = makeInitialState(); // selectedLeague === 'cadets'
    const client = new TeamSyncClient(
      'token-1',
      initial,
      () => undefined,
      () => undefined,
    );

    // Switch cadets -> engineers and start sending engineers.
    client.queueProgress({ progression: initial.progression, selectedLeague: 'engineers' });
    await vi.advanceTimersByTimeAsync(600);
    expect(sentLeagues).toEqual(['engineers']);

    // While engineers is still in flight, switch back engineers -> cadets.
    client.queueProgress({ progression: initial.progression, selectedLeague: 'cadets' });

    // Finish engineers request; client must still send cadets afterwards.
    firstReq.resolve(jsonResponse(null, 204));
    await vi.advanceTimersByTimeAsync(600);
    expect(sentLeagues).toEqual(['engineers', 'cadets']);

    secondReq.resolve(jsonResponse(null, 204));
    await vi.advanceTimersByTimeAsync(0);
    client.dispose();
  });

  it('does not retry 413 drafts, does not block other leagues, and reports draft_too_large', async () => {
    const requestedUrls: string[] = [];
    let cadetsAttempt = 0;

    globalThis.fetch = vi.fn(async (url) => {
      const path = String(url);
      requestedUrls.push(path);
      if (path.endsWith('/cadets')) {
        cadetsAttempt += 1;
        if (cadetsAttempt === 1) {
          return jsonResponse({ error: 'Черновик автопилота слишком большой' }, 413);
        }
      }
      return jsonResponse({ updatedAtIso: '2026-11-29T10:00:00.000Z' }, 200);
    }) as typeof fetch;

    const statuses: SyncStatus[] = [];
    const oversizedSnapshots: Array<readonly League[]> = [];
    const client = new TeamSyncClient(
      'token-1',
      makeInitialState(),
      (s) => statuses.push(s),
      () => undefined,
      { onOversizedLeaguesChange: (leagues) => oversizedSnapshots.push(leagues) },
    );

    client.queueDraft('cadets', { program: makeProgram(1), blocklyState: { huge: true } });
    client.queueDraft('engineers', { program: makeProgram(2), blocklyState: { ok: true } });

    await vi.advanceTimersByTimeAsync(600);

    // Both leagues were attempted in the same flush; engineers was NOT blocked by cadets 413.
    expect(requestedUrls).toEqual(['/api/team/drafts/cadets', '/api/team/drafts/engineers']);
    expect(statuses.at(-1)).toBe('draft_too_large');
    expect(oversizedSnapshots).toEqual([['cadets']]);

    // Advancing time well past retry interval must NOT trigger any retry for cadets.
    await vi.advanceTimersByTimeAsync(15_000);
    expect(requestedUrls).toEqual(['/api/team/drafts/cadets', '/api/team/drafts/engineers']);

    // A new smaller edit to cadets succeeds and clears the draft_too_large status.
    client.queueDraft('cadets', { program: makeProgram(3), blocklyState: { small: true } });
    await vi.advanceTimersByTimeAsync(600);
    expect(requestedUrls).toEqual([
      '/api/team/drafts/cadets',
      '/api/team/drafts/engineers',
      '/api/team/drafts/cadets',
    ]);
    expect(statuses.at(-1)).toBe('saved');
    expect(oversizedSnapshots).toEqual([['cadets'], []]);
    client.dispose();
  });

  it('calls onDraftSynced only when no newer edit for that league is pending', async () => {
    const firstReq = deferred<Response>();
    const secondReq = deferred<Response>();
    let callCount = 0;

    globalThis.fetch = vi.fn(async () => {
      callCount += 1;
      return callCount === 1 ? firstReq.promise : secondReq.promise;
    }) as typeof fetch;

    const syncedCalls: Array<{ league: string; revision?: string }> = [];
    const client = new TeamSyncClient(
      'token-1',
      makeInitialState(),
      () => undefined,
      () => undefined,
      { onDraftSynced: (league, revision) => syncedCalls.push({ league, revision }) },
    );

    client.queueDraft('cadets', { program: makeProgram(1), blocklyState: { v: 1 } }, 'rev-1');
    await vi.advanceTimersByTimeAsync(600);

    // Queue newer edit for the same league while v1 is in flight.
    client.queueDraft('cadets', { program: makeProgram(2), blocklyState: { v: 2 } }, 'rev-2');

    firstReq.resolve(jsonResponse({ updatedAtIso: '2026-11-29T10:00:00.000Z' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(syncedCalls).toEqual([]);

    // Now let v2 send and succeed.
    await vi.advanceTimersByTimeAsync(600);
    secondReq.resolve(jsonResponse({ updatedAtIso: '2026-11-29T10:00:01.000Z' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(syncedCalls).toEqual([{ league: 'cadets', revision: 'rev-2' }]);
    client.dispose();
  });
});
