export function roundTime(t: number): number {
  return Math.round(t * 1e9) / 1e9;
}

/** Formats an elapsed duration in seconds as `MM:SS.d` so tenth-second tie-breaks stay visible. */
export function formatElapsedDuration(elapsedTimeS: number): string {
  const safeSeconds = Number.isFinite(elapsedTimeS) ? Math.max(0, elapsedTimeS) : 0;
  const totalTenths = Math.round(safeSeconds * 10);
  const minutes = Math.floor(totalTenths / 600);
  const remTenths = totalTenths % 600;
  const secs = Math.floor(remTenths / 10);
  const tenths = remTenths % 10;
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}
