const STORAGE_KEY = 'moonlander:team-session:v1';

export interface StoredTeamSession {
  readonly token: string;
  readonly pin: string;
}

export function loadStoredTeamSession(): StoredTeamSession | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as StoredTeamSession).token === 'string' &&
      typeof (parsed as StoredTeamSession).pin === 'string'
    ) {
      return { token: (parsed as StoredTeamSession).token, pin: (parsed as StoredTeamSession).pin };
    }
  } catch {
    // Corrupted or unavailable storage: behave as if nobody is logged in.
  }
  return null;
}

export function storeTeamSession(session: StoredTeamSession): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Private mode / quota: the team can still recover by PIN.
  }
}

export function clearStoredTeamSession(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore.
  }
}
