import { GAME_WIDTH } from './constants';
import type { SharkPattern } from '../contracts/playerTypes';

export interface SharkPatternWeight {
  readonly pattern: SharkPattern;
  readonly weight: number;
}

export interface DifficultyTier {
  readonly name: string;
  readonly minElapsedMs: number;
  readonly maxElapsedMs: number;
  readonly speedMin: number;
  readonly speedMax: number;
  readonly minIntervalMs: number;
  readonly maxIntervalMs: number;
  readonly patternWeights: readonly SharkPatternWeight[];
  /**
   * Maximum simulation ms between guaranteed SEABED_PATROL sharks (null in warm-up).
   */
  readonly seabedPatrolMaxGapMs: number | null;
}

export interface SharkConfig {
  readonly displayScale: number;
  readonly collisionWidth: number;
  readonly collisionHeight: number;
  readonly visualOffsetFromHitboxX: number;
  readonly visualOffsetFromHitboxY: number;
  readonly spawnMarginX: number;
  readonly despawnMarginX: number;
  readonly minSpawnY: number;
  /**
   * Upper/mid-water ceiling for ordinary STRAIGHT sharks so they stay well above
   * the trash expiration band (~308-310 px) while SEABED_PATROL guards the bottom.
   */
  readonly straightMaxSpawnY: number;
  /**
   * Maximum peak Y reached by WAVE_SWIMMER sharks to avoid clustering at trash fade depth.
   */
  readonly waveMaxY: number;
  readonly seabedPatrolMinY: number;
  readonly seabedPatrolMaxY: number;
  readonly waveAmplitudeMinPx: number;
  readonly waveAmplitudeMaxPx: number;
  readonly wavePeriodMinMs: number;
  readonly wavePeriodMaxMs: number;
  readonly minVerticalSeparationY: number;
  readonly recentSpawnWindowMs: number;
  readonly mouthToggleIntervalMinMs: number;
  readonly mouthToggleIntervalMaxMs: number;
  readonly initialPoolSize: number;
  readonly maxPoolSize: number;
}

/**
 * Centralized Phase 1.5 shark hazard balancing, lane distribution & hitbox config.
 * Lane distribution:
 * - STRAIGHT:      48 - 248 px (upper & mid water, clear of 308-310 trash expiration depth)
 * - WAVE_SWIMMER:  48 - 278 px (smooth oscillation above trash expiration band)
 * - SEABED_PATROL: 352 - 360 px (threatens seabed campers)
 */
export const SHARK_CONFIG: SharkConfig = {
  displayScale: 0.145,
  collisionWidth: 74,
  collisionHeight: 28,
  visualOffsetFromHitboxX: 8,
  visualOffsetFromHitboxY: -2,
  spawnMarginX: 80,
  despawnMarginX: 95,
  minSpawnY: 48,
  straightMaxSpawnY: 248,
  waveMaxY: 278,
  seabedPatrolMinY: 352,
  seabedPatrolMaxY: 360,
  waveAmplitudeMinPx: 22,
  waveAmplitudeMaxPx: 40,
  wavePeriodMinMs: 2200,
  wavePeriodMaxMs: 3800,
  minVerticalSeparationY: 56,
  recentSpawnWindowMs: 2400,
  mouthToggleIntervalMinMs: 220,
  mouthToggleIntervalMaxMs: 340,
  initialPoolSize: 8,
  maxPoolSize: 20,
};

/**
 * Four 15-second progressive difficulty tiers across the 60-second run.
 */
export const SHARK_DIFFICULTY_TIERS: readonly DifficultyTier[] = [
  {
    name: 'Warm-up',
    minElapsedMs: 0,
    maxElapsedMs: 15_000,
    speedMin: 120,
    speedMax: 170,
    minIntervalMs: 2800,
    maxIntervalMs: 3800,
    patternWeights: [{ pattern: 'STRAIGHT', weight: 1 }],
    seabedPatrolMaxGapMs: null,
  },
  {
    name: 'Increasing Pressure',
    minElapsedMs: 15_000,
    maxElapsedMs: 30_000,
    speedMin: 140,
    speedMax: 200,
    minIntervalMs: 2300,
    maxIntervalMs: 3200,
    patternWeights: [
      { pattern: 'STRAIGHT', weight: 0.6 },
      { pattern: 'SEABED_PATROL', weight: 0.25 },
      { pattern: 'WAVE_SWIMMER', weight: 0.15 },
    ],
    seabedPatrolMaxGapMs: 7500,
  },
  {
    name: 'Challenging',
    minElapsedMs: 30_000,
    maxElapsedMs: 45_000,
    speedMin: 170,
    speedMax: 240,
    minIntervalMs: 1800,
    maxIntervalMs: 2600,
    patternWeights: [
      { pattern: 'STRAIGHT', weight: 0.55 },
      { pattern: 'SEABED_PATROL', weight: 0.25 },
      { pattern: 'WAVE_SWIMMER', weight: 0.2 },
    ],
    seabedPatrolMaxGapMs: 7500,
  },
  {
    name: 'Final Stretch',
    minElapsedMs: 45_000,
    maxElapsedMs: 60_000,
    speedMin: 200,
    speedMax: 280,
    minIntervalMs: 1300,
    maxIntervalMs: 2100,
    patternWeights: [
      { pattern: 'STRAIGHT', weight: 0.5 },
      { pattern: 'SEABED_PATROL', weight: 0.25 },
      { pattern: 'WAVE_SWIMMER', weight: 0.25 },
    ],
    seabedPatrolMaxGapMs: 7000,
  },
];

export function getDifficultyTierForElapsedMs(
  elapsedMs: number,
  tiers: readonly DifficultyTier[] = SHARK_DIFFICULTY_TIERS,
): DifficultyTier {
  for (const tier of tiers) {
    if (elapsedMs < tier.maxElapsedMs) {
      return tier;
    }
  }
  const fallbackTier = tiers[tiers.length - 1];
  if (!fallbackTier) {
    throw new Error('Shark difficulty tiers cannot be empty.');
  }
  return fallbackTier;
}

export const SHARK_HORIZONTAL_BOUNDS = {
  spawnLeftX: -SHARK_CONFIG.spawnMarginX,
  spawnRightX: GAME_WIDTH + SHARK_CONFIG.spawnMarginX,
  despawnLeftX: -SHARK_CONFIG.despawnMarginX,
  despawnRightX: GAME_WIDTH + SHARK_CONFIG.despawnMarginX,
} as const;
