import type { SyncStatus } from '../api/teamSync.js';

export type DraftSaveStatus = 'starter' | 'saved' | 'save_failed';

export const SYNC_STATUS_LABELS: Readonly<Record<SyncStatus, string>> = {
  saved: 'прогресс сохранён',
  saving: 'сохраняем…',
  offline: 'нет связи с сервером, повторяем…',
  draft_too_large: 'черновик слишком большой — уменьшите программу',
};

export interface DraftSavePillView {
  readonly text: string;
  readonly isError: boolean;
}

export function resolveDraftSaveStatus(isPersisted: boolean): DraftSaveStatus {
  return isPersisted ? 'saved' : 'save_failed';
}

export function formatDraftSavePill(
  status: DraftSaveStatus,
  leagueName: string,
  lastSavedAt: string,
): DraftSavePillView {
  if (status === 'save_failed') {
    return {
      text: `Не удалось сохранить черновик «${leagueName}» в браузере`,
      isError: true,
    };
  }
  if (status === 'saved') {
    return {
      text: `Черновик «${leagueName}» сохранён${lastSavedAt ? ` · ${lastSavedAt}` : ''}`,
      isError: false,
    };
  }
  return {
    text: `Стартовый шаблон · ${leagueName}`,
    isError: false,
  };
}
