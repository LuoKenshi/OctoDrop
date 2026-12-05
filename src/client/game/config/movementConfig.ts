import type { FacingDirection, PlayerState } from '../contracts/playerTypes';

export interface MovementConfig {
  readonly horizontalSpeed: number;
  readonly gravity: number;
  readonly maxSinkSpeed: number;
  readonly boostVelocity: number;
  readonly dashSpeed: number;
  readonly dashDurationMs: number;
  readonly dashCooldownMs: number;
  readonly initialFacing: FacingDirection;
  readonly physicsFps: number;
  readonly idleVelocityMin: number;
  readonly idleVelocityMax: number;
}

/**
 * Provisional Phase 1.4 movement tuning values (logical units: px, px/s, px/s^2, ms).
 * Boost velocity (-220) + gravity (390) + max sink (175) yields ~62 px peak gain per boost.
 */
export const MOVEMENT_CONFIG: MovementConfig = {
  horizontalSpeed: 180,
  gravity: 390,
  maxSinkSpeed: 175,
  boostVelocity: -220,
  dashSpeed: 550,
  dashDurationMs: 250,
  dashCooldownMs: 1100,
  initialFacing: 'right',
  physicsFps: 60,
  idleVelocityMin: -45,
  idleVelocityMax: 25,
};

export interface CollisionBodyConfig {
  readonly width: number;
  readonly height: number;
}

/**
 * Generous world-bounds & trash collection hitbox aligned with the active octopus poses.
 */
export const PLAYER_COLLISION_BODY: CollisionBodyConfig = {
  width: 52,
  height: 48,
};

/**
 * Tighter central hurtbox used strictly for fatal shark collisions so empty space
 * above/below the flat pose (77x37 px) never causes unfair phantom hits.
 */
export const PLAYER_SHARK_HURTBOX: CollisionBodyConfig = {
  width: 34,
  height: 28,
};

export const PLAYER_SPAWN_POSITION = {
  x: 425,
  y: 196,
} as const;

export const ASSET_KEYS = {
  BACKGROUND_MENU: 'bg-main-menu',
  BACKGROUND_PLAY: 'bg-play-screen',
  UI_TITLE: 'ui-title',
  UI_STAR: 'ui-star',
  UI_TROPHY: 'ui-trophy',
  UI_AUDIO_ON: 'ui-audio-on',
  UI_AUDIO_OFF: 'ui-audio-off',
  UI_HOME: 'ui-home',
  UI_PAUSE: 'ui-pause',
  UI_RESTART: 'ui-restart',
  UI_RESUME: 'ui-resume',
  // Retained in assets for future menu/UI use; excluded from active swimming loop.
  OCTOPUS_IDLE: 'octopus-idle',
  OCTOPUS_FLAT: 'octopus-flat',
  OCTOPUS_EXTENDED: 'octopus-extended',
  OCTOPUS_STREAMLINED: 'octopus-streamlined',
  TRASH_BOTTLE: 'trash-bottle',
  TRASH_RING: 'trash-ring',
  TRASH_CAN: 'trash-can',
  TRASH_GEAR: 'trash-gear',
  SHARK_CLOSED: 'shark-closed-mouth',
  SHARK_OPEN: 'shark-open-mouth',
} as const;

export interface PoseVisualConfig {
  readonly textureKey: string;
  readonly scale: number;
  readonly originX: number;
  readonly originY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly rightFacingRotationRad: number;
  readonly leftFacingRotationRad: number;
}

const PASSIVE_FLAT_POSE: PoseVisualConfig = {
  textureKey: ASSET_KEYS.OCTOPUS_FLAT,
  scale: 0.145,
  originX: 0.5,
  originY: 0.5,
  offsetX: 0,
  offsetY: 0,
  rightFacingRotationRad: 0,
  leftFacingRotationRad: 0,
};

/**
 * Active swimming pose calibration (Sprite 1 `octopus-idle.png` excluded):
 * - IDLE / SINKING: Sprite 2 (`octopus-flat.png`, ~77.1x37.1 px)
 * - BOOSTING: Sprite 3 (`octopus-extended.png`, ~34.1x86.9 px)
 * - DASHING: Sprite 4 (`octopus-streamlined.png`, ~84.1x38.8 px horizontal)
 */
export const PLAYER_POSE_CONFIG: Record<PlayerState, PoseVisualConfig> = {
  IDLE: PASSIVE_FLAT_POSE,
  SINKING: PASSIVE_FLAT_POSE,
  BOOSTING: {
    textureKey: ASSET_KEYS.OCTOPUS_EXTENDED,
    scale: 0.142,
    originX: 0.5,
    originY: 0.44,
    offsetX: 0,
    offsetY: 0,
    rightFacingRotationRad: 0,
    leftFacingRotationRad: 0,
  },
  DASHING: {
    textureKey: ASSET_KEYS.OCTOPUS_STREAMLINED,
    scale: 0.148,
    originX: 0.5,
    originY: 0.5,
    offsetX: 0,
    offsetY: 0,
    rightFacingRotationRad: -Math.PI / 2,
    leftFacingRotationRad: Math.PI / 2,
  },
};
