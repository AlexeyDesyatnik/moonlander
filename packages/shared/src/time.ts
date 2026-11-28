export function roundTime(t: number): number {
  return Math.round(t * 1e9) / 1e9;
}
