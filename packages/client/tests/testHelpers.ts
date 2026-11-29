import { AUTOPILOT_PROGRAM_VERSION, type AutopilotProgram } from '@moonlander/shared';

export class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>();
  throwOnSet = false;

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.store.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.throwOnSet) {
      throw new Error('QuotaExceededError');
    }
    this.store.set(key, value);
  }
}

export function installMemoryLocalStorage(): { storage: MemoryStorage; restore: () => void } {
  const originalWindow = globalThis.window;
  const storage = new MemoryStorage();
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
    writable: true,
  });

  return {
    storage,
    restore: () => {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, 'window', {
          value: originalWindow,
          configurable: true,
          writable: true,
        });
      }
    },
  };
}

export function makeProgram(throttle: number): AutopilotProgram {
  return {
    version: AUTOPILOT_PROGRAM_VERSION,
    statements: [{ kind: 'set_throttle', value: { kind: 'number', value: throttle } }],
  };
}
