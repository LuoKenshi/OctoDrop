import type { TrashType } from '../contracts/playerTypes';
import { GAME_HEIGHT, GAME_WIDTH } from './constants';
import { ASSET_KEYS, PLAYER_COLLISION_BODY } from './movementConfig';

export interface TrashTypeDefinition {
  readonly type: TrashType;
  readonly textureKey: string;
  readonly points: number;
  readonly spawnWeight: number;
  readonly displayScale: number;
  readonly fallSpeedMin: number;
  readonly fallSpeedMax: number;
  readonly driftSpeedMax: number;
  readonly collisionWidth: number;
  readonly collisionHeight: number;
  readonly countsAsPlastic: boolean;
  readonly swayAmplitudeRad: number;
  readonly swayFrequencyHz: number;
}

/**
 * Centralized Phase 1.4 collectible balancing configuration.
 * All artwork scales preserve original aspect ratios:
 * - trash-bottle.png (228x475) @ 0.085 -> ~19.4x40.4 px (60%, 10 pts, plastic)
 * - trash-ring.png   (847x768) @ 0.044 -> ~37.3x33.8 px (30%, 20 pts, plastic)
 * - trash-can.png    (494x659) @ 0.056 -> ~27.7x36.9 px (5%,  50 pts, non-plastic)
 * - trash-gear.png   (639x686) @ 0.058 -> ~37.1x39.8 px (5%,  50 pts, non-plastic)
 */
export const TRASH_TYPES: Record<TrashType, TrashTypeDefinition> = {
  bottle: {
    type: 'bottle',
    textureKey: ASSET_KEYS.TRASH_BOTTLE,
    points: 10,
    spawnWeight: 0.6,
    displayScale: 0.085,
    fallSpeedMin: 55,
    fallSpeedMax: 85,
    driftSpeedMax: 12,
    collisionWidth: 22,
    collisionHeight: 42,
    countsAsPlastic: true,
    swayAmplitudeRad: 0.14,
    swayFrequencyHz: 1.35,
  },
  ring: {
    type: 'ring',
    textureKey: ASSET_KEYS.TRASH_RING,
    points: 20,
    spawnWeight: 0.3,
    displayScale: 0.044,
    fallSpeedMin: 45,
    fallSpeedMax: 75,
    driftSpeedMax: 18,
    collisionWidth: 38,
    collisionHeight: 34,
    countsAsPlastic: true,
    swayAmplitudeRad: 0.12,
    swayFrequencyHz: 1.15,
  },
  can: {
    type: 'can',
    textureKey: ASSET_KEYS.TRASH_CAN,
    points: 50,
    spawnWeight: 0.05,
    displayScale: 0.056,
    fallSpeedMin: 90,
    fallSpeedMax: 125,
    driftSpeedMax: 6,
    collisionWidth: 30,
    collisionHeight: 38,
    countsAsPlastic: false,
    swayAmplitudeRad: 0.08,
    swayFrequencyHz: 1.5,
  },
  gear: {
    type: 'gear',
    textureKey: ASSET_KEYS.TRASH_GEAR,
    points: 50,
    spawnWeight: 0.05,
    displayScale: 0.058,
    fallSpeedMin: 90,
    fallSpeedMax: 125,
    driftSpeedMax: 6,
    collisionWidth: 36,
    collisionHeight: 38,
    countsAsPlastic: false,
    swayAmplitudeRad: 0.22,
    swayFrequencyHz: 1.0,
  },
};

export const TRASH_TYPE_LIST: readonly TrashTypeDefinition[] = [
  TRASH_TYPES.bottle,
  TRASH_TYPES.ring,
  TRASH_TYPES.can,
  TRASH_TYPES.gear,
];

export interface TrashExpirationConfig {
  readonly baseCutoffCenterY: number;
  readonly seabedSafetyGapPx: number;
  readonly fadeWarningDistancePx: number;
  readonly fadeWarningMinAlpha: number;
  readonly fadeOutDurationMs: number;
}

/**
 * Anti-camping lower expiration boundary calculated above a seabed-resting player.
 * A resting player at y=369 has collection top edge at y=345; items expire at 308-310
 * (hitbox bottoms at 327-329 px), leaving a 16+ px gap unreachable from the seabed.
 */
export const TRASH_EXPIRATION_CONFIG: TrashExpirationConfig = {
  baseCutoffCenterY: 310,
  seabedSafetyGapPx: 16,
  fadeWarningDistancePx: 44,
  fadeWarningMinAlpha: 0.55,
  fadeOutDurationMs: 280,
};

export function getTrashExpirationCenterY(type: TrashType): number {
  const playerSeabedTopY = GAME_HEIGHT - PLAYER_COLLISION_BODY.height;
  const itemHalfHeight = TRASH_TYPES[type].collisionHeight / 2;
  return Math.min(
    TRASH_EXPIRATION_CONFIG.baseCutoffCenterY,
    playerSeabedTopY -
      itemHalfHeight -
      TRASH_EXPIRATION_CONFIG.seabedSafetyGapPx,
  );
}

export interface TrashSpawnConfig {
  readonly minIntervalMs: number;
  readonly maxIntervalMs: number;
  readonly spawnY: number;
  readonly horizontalMargin: number;
  readonly minSpawnSeparationX: number;
  readonly recentSpawnWindowMs: number;
  readonly initialPoolSize: number;
  readonly maxPoolSize: number;
}

export const TRASH_SPAWN_CONFIG: TrashSpawnConfig = {
  minIntervalMs: 650,
  maxIntervalMs: 1100,
  spawnY: -32,
  horizontalMargin: 36,
  minSpawnSeparationX: 76,
  recentSpawnWindowMs: 1400,
  initialPoolSize: 16,
  maxPoolSize: 48,
};

export const TRASH_WORLD_BOUNDS = {
  minX: TRASH_SPAWN_CONFIG.horizontalMargin,
  maxX: GAME_WIDTH - TRASH_SPAWN_CONFIG.horizontalMargin,
} as const;
