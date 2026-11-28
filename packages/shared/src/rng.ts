function hashStringToUint32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function createSeededRng(seed: string): () => number {
  let state = hashStringToUint32(seed) || 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

export function pickStepped(rng: () => number, min: number, max: number, step: number): number {
  const count = Math.round((max - min) / step);
  const index = Math.floor(rng() * (count + 1));
  return Number((min + Math.min(count, index) * step).toFixed(6));
}
