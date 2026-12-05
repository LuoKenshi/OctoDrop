import {
  SHARK_CONFIG,
  SHARK_DIFFICULTY_TIERS,
  SHARK_HORIZONTAL_BOUNDS,
  getDifficultyTierForElapsedMs,
  type DifficultyTier,
  type SharkConfig,
} from '../config/sharkConfig';
import type { SharkDirection, SharkPattern } from '../contracts/playerTypes';
import { SeededRandom } from '../core/SeededRandom';

export interface ScheduledSharkSpawn {
  readonly id: number;
  readonly pattern: SharkPattern;
  readonly direction: SharkDirection;
  readonly x: number;
  readonly y: number;
  readonly speed: number;
  readonly waveAmplitudePx: number;
  readonly wavePeriodMs: number;
  readonly wavePhaseRad: number;
  readonly mouthToggleIntervalMs: number;
  readonly initialMouthOpen: boolean;
  readonly timestampMs: number;
}

interface RecentSharkRecord {
  readonly y: number;
  readonly direction: SharkDirection;
  readonly timestampMs: number;
}

/**
 * Deterministic simulation-time shark hazard scheduler with progressive difficulty,
 * three movement patterns (STRAIGHT, SEABED_PATROL, WAVE_SWIMMER), and fair lane spacing.
 * Uses a dedicated SeededRandom stream (`${seed}:shark`) isolated from trash and player actions.
 */
export class SharkSpawnScheduler {
  private readonly rng: SeededRandom;
  private readonly config: SharkConfig;
  private tiers: readonly DifficultyTier[];
  private seedLabel: string;

  private simulationTimeMs = 0;
  private nextSpawnAtMs = 0;
  private nextId = 1;
  private lastSeabedPatrolAtMs: number | null = null;
  private recentSpawns: RecentSharkRecord[] = [];

  constructor(
    seed: string | number,
    config: SharkConfig = SHARK_CONFIG,
    tiers: readonly DifficultyTier[] = SHARK_DIFFICULTY_TIERS,
  ) {
    this.seedLabel = String(seed);
    this.rng = new SeededRandom(`${this.seedLabel}:shark`);
    this.config = config;
    this.tiers = tiers;
    this.scheduleNextSpawn(0);
  }

  getSeed(): string {
    return this.seedLabel;
  }

  getSimulationTimeMs(): number {
    return this.simulationTimeMs;
  }

  reset(
    seed?: string | number,
    tiers?: readonly DifficultyTier[],
  ): void {
    if (seed !== undefined) {
      this.seedLabel = String(seed);
    }
    if (tiers !== undefined) {
      this.tiers = tiers;
    }
    this.rng.reset(`${this.seedLabel}:shark`);
    this.simulationTimeMs = 0;
    this.nextId = 1;
    this.lastSeabedPatrolAtMs = null;
    this.recentSpawns = [];
    this.scheduleNextSpawn(0);
  }

  advance(deltaMs: number): ScheduledSharkSpawn[] {
    if (deltaMs <= 0) {
      return [];
    }

    this.simulationTimeMs += deltaMs;
    const spawned: ScheduledSharkSpawn[] = [];

    while (this.simulationTimeMs >= this.nextSpawnAtMs) {
      spawned.push(this.createSpawnAt(this.nextSpawnAtMs));
      this.scheduleNextSpawn(this.nextSpawnAtMs);
    }

    return spawned;
  }

  private scheduleNextSpawn(fromTimeMs: number): void {
    const tier = getDifficultyTierForElapsedMs(fromTimeMs, this.tiers);
    const interval = this.rng.range(tier.minIntervalMs, tier.maxIntervalMs);
    this.nextSpawnAtMs = fromTimeMs + interval;
  }

  private createSpawnAt(timestampMs: number): ScheduledSharkSpawn {
    const tier = getDifficultyTierForElapsedMs(timestampMs, this.tiers);
    const pattern = this.choosePattern(tier, timestampMs);
    const direction: SharkDirection = this.rng.next() < 0.5 ? 'right' : 'left';
    const x =
      direction === 'right'
        ? SHARK_HORIZONTAL_BOUNDS.spawnLeftX
        : SHARK_HORIZONTAL_BOUNDS.spawnRightX;

    const speed = this.rng.range(tier.speedMin, tier.speedMax);
    const mouthToggleIntervalMs = this.rng.range(
      this.config.mouthToggleIntervalMinMs,
      this.config.mouthToggleIntervalMaxMs,
    );
    const initialMouthOpen = this.rng.next() >= 0.5;

    let waveAmplitudePx = 0;
    let wavePeriodMs = 3000;
    let wavePhaseRad = 0;
    let y: number;

    if (pattern === 'SEABED_PATROL') {
      y = this.rng.range(
        this.config.seabedPatrolMinY,
        this.config.seabedPatrolMaxY,
      );
      this.lastSeabedPatrolAtMs = timestampMs;
    } else if (pattern === 'WAVE_SWIMMER') {
      waveAmplitudePx = this.rng.range(
        this.config.waveAmplitudeMinPx,
        this.config.waveAmplitudeMaxPx,
      );
      wavePeriodMs = this.rng.range(
        this.config.wavePeriodMinMs,
        this.config.wavePeriodMaxMs,
      );
      wavePhaseRad = this.rng.range(0, Math.PI * 2);

      const minWaveBaseY = this.config.minSpawnY + waveAmplitudePx;
      const maxWaveBaseY = this.config.waveMaxY - waveAmplitudePx;
      const rawBaseY = this.rng.range(minWaveBaseY, maxWaveBaseY);
      y = this.resolveFairY(
        rawBaseY,
        minWaveBaseY,
        maxWaveBaseY,
        direction,
        timestampMs,
      );
    } else {
      const rawY = this.rng.range(
        this.config.minSpawnY,
        this.config.straightMaxSpawnY,
      );
      y = this.resolveFairY(
        rawY,
        this.config.minSpawnY,
        this.config.straightMaxSpawnY,
        direction,
        timestampMs,
      );
    }

    this.recentSpawns = this.recentSpawns.filter(
      (record) =>
        timestampMs - record.timestampMs <= this.config.recentSpawnWindowMs,
    );
    this.recentSpawns.push({ y, direction, timestampMs });

    const id = this.nextId;
    this.nextId += 1;

    return {
      id,
      pattern,
      direction,
      x,
      y,
      speed,
      waveAmplitudePx,
      wavePeriodMs,
      wavePhaseRad,
      mouthToggleIntervalMs,
      initialMouthOpen,
      timestampMs,
    };
  }

  private choosePattern(
    tier: DifficultyTier,
    timestampMs: number,
  ): SharkPattern {
    // Always consume one weighted RNG draw so PRNG consumption stays uniform.
    let totalWeight = 0;
    for (const entry of tier.patternWeights) {
      totalWeight += entry.weight;
    }
    let cursor = this.rng.next() * totalWeight;
    const firstWeight = tier.patternWeights[0];
    if (!firstWeight) {
      throw new Error(`Difficulty tier "${tier.name}" has no patternWeights.`);
    }
    let selected: SharkPattern = firstWeight.pattern;
    for (const entry of tier.patternWeights) {
      cursor -= entry.weight;
      if (cursor <= 0) {
        selected = entry.pattern;
        break;
      }
    }

    if (tier.seabedPatrolMaxGapMs !== null) {
      const lastPatrol = this.lastSeabedPatrolAtMs ?? tier.minElapsedMs;
      if (timestampMs - lastPatrol >= tier.seabedPatrolMaxGapMs) {
        return 'SEABED_PATROL';
      }
    }

    return selected;
  }

  /**
   * Keeps newly scheduled sharks separated vertically from recent spawns
   * (especially opposite-direction sharks) without consuming extra PRNG draws.
   */
  private resolveFairY(
    rawY: number,
    minY: number,
    maxY: number,
    direction: SharkDirection,
    timestampMs: number,
  ): number {
    const span = Math.max(1, maxY - minY);
    const minSep = this.config.minVerticalSeparationY;

    let candidate = rawY;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const tooClose = this.recentSpawns.some((recent) => {
        if (timestampMs - recent.timestampMs > this.config.recentSpawnWindowMs) {
          return false;
        }
        const requiredGap =
          recent.direction !== direction ? minSep + 12 : minSep;
        return Math.abs(candidate - recent.y) < requiredGap;
      });

      if (!tooClose) {
        return candidate;
      }
      candidate = minY + ((candidate - minY + minSep) % span);
    }

    return candidate;
  }
}
