import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  fetchSessionLeaderboard,
  fetchTeacherSessionDetail,
  fetchWeekLeaderboard,
  listLessonSessions,
} from '../src/api/lessonApi.js';
import { isAbortError, LatestRequestGuard } from '../src/api/latestRequest.js';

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
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('LatestRequestGuard and AbortSignal support in lessonApi', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('aborts the previous request signal and invalidates its handle when a newer request starts or cancel() is called', () => {
    const guard = new LatestRequestGuard();

    const first = guard.start();
    expect(first.isCurrent()).toBe(true);
    expect(first.signal.aborted).toBe(false);

    const second = guard.start();
    expect(first.signal.aborted).toBe(true);
    expect(first.isCurrent()).toBe(false);
    expect(second.signal.aborted).toBe(false);
    expect(second.isCurrent()).toBe(true);

    guard.cancel();
    expect(second.signal.aborted).toBe(true);
    expect(second.isCurrent()).toBe(false);
  });

  it('forwards AbortSignal through lessonApi read endpoints and propagates AbortError instead of ApiError', async () => {
    const signals: Array<AbortSignal | null | undefined> = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      signals.push(init?.signal);
      if (init?.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      return jsonResponse({ sessions: [] });
    }) as typeof fetch;

    const controller = new AbortController();
    await listLessonSessions('teacher-token', controller.signal);
    await fetchTeacherSessionDetail('teacher-token', 1, controller.signal);
    await fetchSessionLeaderboard('ABC123', controller.signal);
    await fetchWeekLeaderboard(controller.signal);

    expect(signals).toHaveLength(4);
    expect(signals.every((s) => s === controller.signal)).toBe(true);

    controller.abort();
    let caught: unknown;
    try {
      await fetchSessionLeaderboard('ABC123', controller.signal);
    } catch (err) {
      caught = err;
    }
    expect(isAbortError(caught)).toBe(true);
    expect(caught).not.toBeInstanceOf(ApiError);
  });

  function createSessionLoader() {
    const guard = new LatestRequestGuard();
    const state: { code: string | null; error: string | null } = { code: null, error: null };

    async function loadSession(code: string): Promise<void> {
      const req = guard.start();
      try {
        const res = await fetchSessionLeaderboard(code, req.signal);
        if (!req.isCurrent()) {
          return;
        }
        state.code = res.session.code;
        state.error = null;
      } catch (err) {
        if (!req.isCurrent() || isAbortError(err)) {
          return;
        }
        state.error = err instanceof Error ? err.message : 'error';
      }
    }

    return { state, loadSession };
  }

  it('prevents a stale session response or error from overwriting a newer session selection', async () => {
    const reqA = deferred<Response>();
    const reqB = deferred<Response>();
    const abortedUrls: string[] = [];

    globalThis.fetch = vi.fn((url, init) => {
      const path = String(url);
      init?.signal?.addEventListener('abort', () => {
        abortedUrls.push(path);
      });
      if (path.includes('AAAA')) {
        return reqA.promise;
      }
      return reqB.promise;
    }) as typeof fetch;

    const { state, loadSession } = createSessionLoader();

    // Start polling session A, then switch to session B before A finishes.
    const loadA = loadSession('AAAA');
    const loadB = loadSession('BBBB');

    expect(abortedUrls).toEqual(['/api/leaderboards/sessions/AAAA']);

    // Session B resolves first and commits.
    reqB.resolve(jsonResponse({ session: { code: 'BBBB' }, leagues: {}, generatedAtIso: '' }));
    await loadB;
    expect(state.code).toBe('BBBB');
    expect(state.error).toBeNull();

    // Even if stale session A still resolves later (e.g. response arrived right as abort fired),
    // monotonic request ID prevents it from overwriting B.
    reqA.resolve(jsonResponse({ session: { code: 'AAAA' }, leagues: {}, generatedAtIso: '' }));
    await loadA;
    expect(state.code).toBe('BBBB');
    expect(state.error).toBeNull();
  });

  it('prevents a stale failed request from setting error state after switching sessions', async () => {
    const reqA = deferred<Response>();
    const reqB = deferred<Response>();

    globalThis.fetch = vi.fn((url) => {
      return String(url).includes('AAAA') ? reqA.promise : reqB.promise;
    }) as typeof fetch;

    const { state, loadSession } = createSessionLoader();

    const loadA = loadSession('AAAA');
    const loadB = loadSession('BBBB');

    reqB.resolve(jsonResponse({ session: { code: 'BBBB' }, leagues: {}, generatedAtIso: '' }));
    await loadB;

    // Stale A rejects with a non-abort network/HTTP error.
    reqA.reject(new TypeError('network down'));
    await loadA;

    expect(state.code).toBe('BBBB');
    expect(state.error).toBeNull();
  });
});
