/**
 * Deterministic 32-bit seeded PRNG (FNV-1a seed hash + Mulberry32 generator).
 * Designed so gameplay spawn schedules can later accept daily seeds from Devvit.
 */
export class SeededRandom {
  private seedLabel: string;
  private state: number;

  constructor(seed: string | number) {
    this.seedLabel = String(seed);
    this.state = hashSeed(this.seedLabel);
  }

  getSeed(): string {
    return this.seedLabel;
  }

  reset(seed?: string | number): void {
    if (seed !== undefined) {
      this.seedLabel = String(seed);
    }
    this.state = hashSeed(this.seedLabel);
  }

  /**
   * Returns a deterministic float in [0, 1).
   */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  int(minInclusive: number, maxInclusive: number): number {
    return Math.floor(this.range(minInclusive, maxInclusive + 1));
  }

  pickWeighted<T extends { readonly spawnWeight: number }>(
    items: readonly T[],
  ): T {
    if (items.length === 0) {
      throw new Error('Cannot pick weighted item from empty list.');
    }

    let totalWeight = 0;
    for (const item of items) {
      totalWeight += item.spawnWeight;
    }

    let cursor = this.next() * totalWeight;
    for (const item of items) {
      cursor -= item.spawnWeight;
      if (cursor <= 0) {
        return item;
      }
    }

    const fallback = items[items.length - 1];
    if (fallback === undefined) {
      throw new Error('Cannot pick weighted item from empty list.');
    }
    return fallback;
  }
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0 || 0x9e3779b9;
}
