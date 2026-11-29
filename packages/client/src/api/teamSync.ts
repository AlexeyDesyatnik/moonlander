import type {
  League,
  TeamDraftUpdate,
  TeamProgressUpdate,
  TeamSessionPayload,
  TeamStateSnapshot,
} from '@moonlander/shared';
import {
  hydrateAutopilotDrafts,
  loadAutopilotDraft,
  markAutopilotDraftSynced,
  type DraftScope,
} from '../autopilot/draftStorage.js';
import { ApiError, putTeamDraft, putTeamProgress } from './lessonApi.js';

export type SyncStatus = 'saved' | 'saving' | 'offline' | 'draft_too_large';

export interface TeamSyncCallbacks {
  readonly onDraftSynced?: (league: League, localRevision?: string) => void;
  readonly onOversizedLeaguesChange?: (leagues: readonly League[]) => void;
}

interface PendingDraftEntry {
  readonly update: TeamDraftUpdate;
  readonly localRevision?: string;
}

const DEBOUNCE_MS = 600;
const RETRY_MS = 3000;

/**
 * Debounced, retrying autosave of a Team's mission progress and per-League Autopilot drafts.
 * Only the latest value of each kind is ever sent, and unchanged progress is skipped.
 */
export class TeamSyncClient {
  private pendingProgress: TeamProgressUpdate | null = null;
  private readonly pendingDrafts = new Map<League, PendingDraftEntry>();
  private readonly oversizedDraftLeagues = new Set<League>();
  private lastSentProgressJson: string;
  private inFlightProgressJson: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlightPromise: Promise<boolean> | null = null;
  private disposed = false;

  constructor(
    private readonly token: string,
    initial: TeamStateSnapshot,
    private readonly onStatus: (status: SyncStatus) => void,
    private readonly onUnauthorized: () => void,
    private readonly callbacks?: TeamSyncCallbacks,
  ) {
    this.lastSentProgressJson = JSON.stringify({
      progression: initial.progression,
      selectedLeague: initial.selectedLeague,
    });
  }

  queueProgress(update: TeamProgressUpdate): void {
    const effectiveProgressJson = this.inFlightProgressJson ?? this.lastSentProgressJson;
    if (JSON.stringify(update) === effectiveProgressJson) {
      this.pendingProgress = null;
      return;
    }
    this.pendingProgress = update;
    this.schedule(DEBOUNCE_MS);
  }

  queueDraft(league: League, update: TeamDraftUpdate, localRevision?: string): void {
    this.pendingDrafts.set(league, { update, localRevision });
    this.schedule(DEBOUNCE_MS);
  }

  /** Sends whatever is pending right now, waiting for any in-flight request to finish first. */
  async flush(keepalive = false): Promise<void> {
    while (!this.disposed) {
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      if (this.inFlightPromise !== null) {
        const ok = await this.inFlightPromise;
        if (!ok) {
          break;
        }
        continue;
      }
      if (this.pendingProgress === null && this.pendingDrafts.size === 0) {
        break;
      }
      const ok = await this.send(keepalive);
      if (!ok) {
        break;
      }
    }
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

  private send(keepalive: boolean): Promise<boolean> {
    if (this.disposed) {
      return Promise.resolve(false);
    }
    if (this.inFlightPromise !== null) {
      return this.inFlightPromise;
    }
    if (this.pendingProgress === null && this.pendingDrafts.size === 0) {
      this.onStatus(this.oversizedDraftLeagues.size > 0 ? 'draft_too_large' : 'saved');
      return Promise.resolve(true);
    }

    const run = this.executeSend(keepalive).finally(() => {
      if (this.inFlightPromise === run) {
        this.inFlightPromise = null;
      }
    });
    this.inFlightPromise = run;
    return run;
  }

  private async executeSend(keepalive: boolean): Promise<boolean> {
    let unsentProgress = this.pendingProgress;
    const drafts = new Map(this.pendingDrafts);
    this.pendingProgress = null;
    this.pendingDrafts.clear();

    try {
      if (unsentProgress) {
        const progressJson = JSON.stringify(unsentProgress);
        this.inFlightProgressJson = progressJson;
        await putTeamProgress(this.token, unsentProgress, keepalive);
        this.lastSentProgressJson = progressJson;
        this.inFlightProgressJson = null;
        unsentProgress = null;
      }
      for (const [league, entry] of drafts) {
        try {
          await putTeamDraft(this.token, league, entry.update, keepalive);
          drafts.delete(league);
          if (this.oversizedDraftLeagues.delete(league)) {
            this.callbacks?.onOversizedLeaguesChange?.([...this.oversizedDraftLeagues]);
          }
          if (!this.pendingDrafts.has(league)) {
            this.callbacks?.onDraftSynced?.(league, entry.localRevision);
          }
        } catch (draftError) {
          if (draftError instanceof ApiError && draftError.status === 413) {
            drafts.delete(league);
            if (!this.oversizedDraftLeagues.has(league)) {
              this.oversizedDraftLeagues.add(league);
              this.callbacks?.onOversizedLeaguesChange?.([...this.oversizedDraftLeagues]);
            }
            continue;
          }
          throw draftError;
        }
      }
      if (this.pendingProgress === null && this.pendingDrafts.size === 0) {
        this.onStatus(this.oversizedDraftLeagues.size > 0 ? 'draft_too_large' : 'saved');
      } else {
        this.schedule(DEBOUNCE_MS);
      }
      return true;
    } catch (error) {
      this.inFlightProgressJson = null;
      if (error instanceof ApiError && error.status === 401) {
        this.onUnauthorized();
        return false;
      }
      // Re-queue whatever was not delivered, unless something newer arrived in the meantime.
      if (unsentProgress && this.pendingProgress === null) {
        this.pendingProgress = unsentProgress;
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
      return false;
    }
  }
}

export interface InitializedTeamSync {
  readonly scope: DraftScope;
  readonly sync: TeamSyncClient;
  readonly initialStatus: SyncStatus;
}

/**
 * Hydrates a Team's local drafts from the server payload while preserving any unsynced
 * local edits, and returns a TeamSyncClient already queued to upload those unsynced drafts.
 */
export function initializeTeamSyncSession(
  payload: Pick<TeamSessionPayload, 'token' | 'team' | 'session' | 'state'>,
  onStatus: (status: SyncStatus) => void,
  onUnauthorized: () => void,
  onOversizedLeaguesChange?: (leagues: readonly League[]) => void,
): InitializedTeamSync {
  const scope: DraftScope = {
    kind: 'team',
    sessionCode: payload.session.code,
    teamId: payload.team.id,
  };
  const unsyncedDrafts = hydrateAutopilotDrafts(payload.state.drafts, scope);
  const sync = new TeamSyncClient(payload.token, payload.state, onStatus, onUnauthorized, {
    onDraftSynced: (league, localRevision) =>
      markAutopilotDraftSynced(league, scope, localRevision),
    onOversizedLeaguesChange,
  });
  const unsyncedEntries = Object.entries(unsyncedDrafts) as Array<[League, TeamDraftUpdate]>;
  for (const [league, draft] of unsyncedEntries) {
    const stored = loadAutopilotDraft(league, scope);
    const expectedRevision = stored.localRevision ?? (stored.updatedAtIso || undefined);
    sync.queueDraft(league, draft, expectedRevision);
  }
  return {
    scope,
    sync,
    initialStatus: unsyncedEntries.length > 0 ? 'saving' : 'saved',
  };
}
