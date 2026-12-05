import {
  TRASH_SPAWN_CONFIG,
  TRASH_TYPE_LIST,
  TRASH_WORLD_BOUNDS,
  type TrashSpawnConfig,
  type TrashTypeDefinition,
} from '../config/trashConfig';
import type { TrashType } from '../contracts/playerTypes';
import { SeededRandom } from '../core/SeededRandom';

export interface ScheduledTrashSpawn {
  readonly id: number;
  readonly type: TrashType;
  readonly x: number;
  readonly y: number;
  readonly fallSpeed: number;
  readonly driftSpeedX: number;
  readonly timestampMs: number;
}

interface RecentSpawnRecord {
  readonly x: number;
  readonly timestampMs: number;
}

/**
 * Pure deterministic trash spawn scheduler driven strictly by simulation time
 * and a dedicated gameplay SeededRandom instance.
 *
 * Player collections, misses, and cosmetic effects never mutate this scheduler's PRNG state.
 */
export class TrashSpawnScheduler {
  private readonly rng: SeededRandom;
  private readonly seedLabel: string;
  private readonly config: TrashSpawnConfig;
  private readonly types: readonly TrashTypeDefinition[];

  private simulationTimeMs = 0;
  private nextSpawnAtMs = 0;
  private nextId = 1;
  private recentSpawns: RecentSpawnRecord[] = [];

  constructor(
    seed: string | number,
    config: TrashSpawnConfig = TRASH_SPAWN_CONFIG,
    types: readonly TrashTypeDefinition[] = TRASH_TYPE_LIST,
  ) {
    this.seedLabel = String(seed);
    this.rng = new SeededRandom(`${this.seedLabel}:trash`);
    this.config = config;
    this.types = types;
    this.scheduleNextSpawn();
  }

  getSeed(): string {
    return this.seedLabel;
  }

  getSimulationTimeMs(): number {
    return this.simulationTimeMs;
  }

  reset(seed?: string | number): void {
    const nextSeed = seed !== undefined ? String(seed) : this.seedLabel;
    this.rng.reset(`${nextSeed}:trash`);
    this.simulationTimeMs = 0;
    this.nextId = 1;
    this.recentSpawns = [];
    this.scheduleNextSpawn();
  }

  advance(deltaMs: number): ScheduledTrashSpawn[] {
    if (deltaMs <= 0) {
      return [];
    }

    this.simulationTimeMs += deltaMs;
    const spawned: ScheduledTrashSpawn[] = [];

    while (this.simulationTimeMs >= this.nextSpawnAtMs) {
      spawned.push(this.createSpawnAt(this.nextSpawnAtMs));
      this.scheduleNextSpawn(this.nextSpawnAtMs);
    }

    return spawned;
  }

  private scheduleNextSpawn(fromTimeMs = 0): void {
    const interval = this.rng.range(
      this.config.minIntervalMs,
      this.config.maxIntervalMs,
    );
    this.nextSpawnAtMs = fromTimeMs + interval;
  }

  private createSpawnAt(timestampMs: number): ScheduledTrashSpawn {
    const def = this.rng.pickWeighted(this.types);
    const rawX = this.rng.range(
      TRASH_WORLD_BOUNDS.minX,
      TRASH_WORLD_BOUNDS.maxX,
    );
    const x = this.resolveNonOverlappingX(rawX, timestampMs);
    const fallSpeed = this.rng.range(def.fallSpeedMin, def.fallSpeedMax);
    const driftSpeedX = this.rng.range(-def.driftSpeedMax, def.driftSpeedMax);

    this.recentSpawns = this.recentSpawns.filter(
      (record) =>
        timestampMs - record.timestampMs <= this.config.recentSpawnWindowMs,
    );
    this.recentSpawns.push({ x, timestampMs });

    const id = this.nextId;
    this.nextId += 1;

    return {
      id,
      type: def.type,
      x,
      y: this.config.spawnY,
      fallSpeed,
      driftSpeedX,
      timestampMs,
    };
  }

  /**
   * Adjusts candidate X deterministically without consuming extra PRNG draws
   * and without inspecting active pooled items (preserving player-independence).
   */
  private resolveNonOverlappingX(rawX: number, timestampMs: number): number {
    const minX = TRASH_WORLD_BOUNDS.minX;
    const maxX = TRASH_WORLD_BOUNDS.maxX;
    const span = maxX - minX;
    const minSep = this.config.minSpawnSeparationX;

    let candidate = rawX;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const collides = this.recentSpawns.some(
        (recent) =>
          timestampMs - recent.timestampMs <= this.config.recentSpawnWindowMs &&
          Math.abs(candidate - recent.x) < minSep,
      );
      if (!collides) {
        return candidate;
      }
      candidate = minX + ((candidate - minX + minSep) % span);
    }

    return candidate;
  }
}
