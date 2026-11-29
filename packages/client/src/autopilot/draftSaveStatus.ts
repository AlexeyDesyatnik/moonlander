import type { SyncStatus } from '../api/teamSync.js';

export const SYNC_STATUS_LABELS: Readonly<Record<SyncStatus, string>> = {
  saved: 'прогресс сохранён',
  saving: 'сохраняем…',
  offline: 'нет связи с сервером, повторяем…',
  draft_too_large: 'черновик слишком большой — уменьшите программу',
};

export function formatDraftSaveWarning(isPersisted: boolean, leagueName: string): string | null {
  return isPersisted ? null : `Не удалось сохранить черновик «${leagueName}» в браузере`;
}
