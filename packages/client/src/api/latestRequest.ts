export interface LatestRequestHandle {
  readonly signal: AbortSignal;
  isCurrent(): boolean;
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

/**
 * Coordinates a single logical async stream so only the most recent request can commit state.
 * Starting a new request or calling cancel() aborts the previous AbortController and
 * invalidates earlier handles via a monotonic request ID.
 */
export class LatestRequestGuard {
  private currentId = 0;
  private controller: AbortController | null = null;

  start(): LatestRequestHandle {
    this.controller?.abort();
    const id = ++this.currentId;
    const controller = new AbortController();
    this.controller = controller;
    return {
      signal: controller.signal,
      isCurrent: () => this.currentId === id && !controller.signal.aborted,
    };
  }

  cancel(): void {
    this.currentId += 1;
    this.controller?.abort();
    this.controller = null;
  }
}
