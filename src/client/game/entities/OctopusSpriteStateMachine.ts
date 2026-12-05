import {
  MOVEMENT_CONFIG,
  PLAYER_POSE_CONFIG,
  type MovementConfig,
} from '../config/movementConfig';
import type { FacingDirection, PlayerState } from '../contracts/playerTypes';

export interface StateResolutionInput {
  readonly isDashing: boolean;
  readonly velocityY: number;
  readonly justBoosted: boolean;
  readonly config?: MovementConfig;
}

export interface SpriteVisualTransform {
  readonly textureKey: string;
  readonly scale: number;
  readonly originX: number;
  readonly originY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly flipX: boolean;
  readonly rotationRad: number;
}

/**
 * Pure state machine resolving the player's visual state from movement & dash state.
 * Default vertical cycle: BOOSTING -> IDLE (near apex) -> SINKING.
 * DASHING temporarily overrides normal vertical states.
 */
export function resolvePlayerState({
  isDashing,
  velocityY,
  justBoosted,
  config = MOVEMENT_CONFIG,
}: StateResolutionInput): PlayerState {
  if (isDashing) {
    return 'DASHING';
  }

  if (justBoosted || velocityY < config.idleVelocityMin) {
    return 'BOOSTING';
  }

  if (velocityY <= config.idleVelocityMax) {
    return 'IDLE';
  }

  return 'SINKING';
}

/**
 * Maps a resolved PlayerState + FacingDirection to visual sprite properties
 * without touching physics body dimensions or offsets.
 */
export function getSpriteVisualTransform(
  state: PlayerState,
  facing: FacingDirection,
): SpriteVisualTransform {
  const pose = PLAYER_POSE_CONFIG[state];
  const isLeft = facing === 'left';

  return {
    textureKey: pose.textureKey,
    scale: pose.scale,
    originX: pose.originX,
    originY: pose.originY,
    offsetX: isLeft ? -pose.offsetX : pose.offsetX,
    offsetY: pose.offsetY,
    flipX: isLeft,
    rotationRad: isLeft ? pose.leftFacingRotationRad : pose.rightFacingRotationRad,
  };
}
