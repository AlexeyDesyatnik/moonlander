import type {
  League,
  TeamDraftUpdate,
  TeamProgressUpdate,
  TeamStateSnapshot,
} from '@moonlander/shared';
import { ApiError, putTeamDraft, putTeamProgress } from './lessonApi.js';

export type SyncStatus = 'saved' | 'saving' | 'offline';

const DEBOUNCE_MS = 600;
const RETRY_MS = 3000;

/**
 * Debounced, retrying autosave of a Team's mission progress and per-League Autopilot drafts.
 * Only the latest value of each kind is ever sent, and unchanged progress is skipped.
 */
export class TeamSyncClient {
  private pendingProgress: TeamProgressUpdate | null = null;
  private readonly pendingDrafts = new Map<League, TeamDraftUpdate>();
  private lastSentProgressJson: string;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private disposed = false;

  constructor(
    private readonly token: string,
    initial: TeamStateSnapshot,
    private readonly onStatus: (status: SyncStatus) => void,
    private readonly onUnauthorized: () => void,
  ) {
    this.lastSentProgressJson = JSON.stringify({
      progression: initial.progression,
      selectedLeague: initial.selectedLeague,
    });
  }

  queueProgress(update: TeamProgressUpdate): void {
    if (JSON.stringify(update) === this.lastSentProgressJson) {
      this.pendingProgress = null;
      return;
    }
    this.pendingProgress = update;
    this.schedule(DEBOUNCE_MS);
  }

  queueDraft(league: League, update: TeamDraftUpdate): void {
    this.pendingDrafts.set(league, update);
    this.schedule(DEBOUNCE_MS);
  }

  /** Sends whatever is pending right now (used on page hide / logout). */
  async flush(keepalive = false): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.send(keepalive);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(delayMs: number): void {
    if (this.disposed) {
      return;
    }
    this.onStatus('saving');
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.send(false);
    }, delayMs);
  }

  private async send(keepalive: boolean): Promise<void> {
    if (this.inFlight || this.disposed) {
      return;
    }
    if (this.pendingProgress === null && this.pendingDrafts.size === 0) {
      this.onStatus('saved');
      return;
    }

    this.inFlight = true;
    const progress = this.pendingProgress;
    const drafts = new Map(this.pendingDrafts);
    this.pendingProgress = null;
    this.pendingDrafts.clear();

    try {
      if (progress) {
        await putTeamProgress(this.token, progress, keepalive);
        this.lastSentProgressJson = JSON.stringify(progress);
      }
      for (const [league, draft] of drafts) {
        await putTeamDraft(this.token, league, draft, keepalive);
        drafts.delete(league);
      }
      this.inFlight = false;
      if (this.pendingProgress === null && this.pendingDrafts.size === 0) {
        this.onStatus('saved');
      } else {
        this.schedule(DEBOUNCE_MS);
      }
    } catch (error) {
      this.inFlight = false;
      if (error instanceof ApiError && error.status === 401) {
        this.onUnauthorized();
        return;
      }
      // Re-queue whatever was not delivered, unless something newer arrived in the meantime.
      if (progress && this.pendingProgress === null) {
        this.pendingProgress = progress;
      }
      for (const [league, draft] of drafts) {
        if (!this.pendingDrafts.has(league)) {
          this.pendingDrafts.set(league, draft);
        }
      }
      this.onStatus('offline');
      if (!this.disposed && this.timer === null) {
        this.timer = setTimeout(() => {
          this.timer = null;
          void this.send(false);
        }, RETRY_MS);
      }
    }
  }
}
