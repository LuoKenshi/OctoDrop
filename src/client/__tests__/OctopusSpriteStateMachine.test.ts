import { describe, expect, it } from 'vitest';
import {
  ASSET_KEYS,
  MOVEMENT_CONFIG,
  PLAYER_POSE_CONFIG,
} from '../game/config/movementConfig';
import type { PlayerState } from '../game/contracts/playerTypes';
import {
  getSpriteVisualTransform,
  resolvePlayerState,
} from '../game/entities/OctopusSpriteStateMachine';

describe('OctopusSpriteStateMachine', () => {
  it('follows the BOOSTING -> IDLE/SINKING transition curve', () => {
    expect(
      resolvePlayerState({
        isDashing: false,
        velocityY: MOVEMENT_CONFIG.boostVelocity,
        justBoosted: true,
      }),
    ).toBe('BOOSTING');

    expect(
      resolvePlayerState({
        isDashing: false,
        velocityY: -80,
        justBoosted: false,
      }),
    ).toBe('BOOSTING');

    expect(
      resolvePlayerState({
        isDashing: false,
        velocityY: MOVEMENT_CONFIG.idleVelocityMin,
        justBoosted: false,
      }),
    ).toBe('IDLE');

    expect(
      resolvePlayerState({
        isDashing: false,
        velocityY: 0,
        justBoosted: false,
      }),
    ).toBe('IDLE');

    expect(
      resolvePlayerState({
        isDashing: false,
        velocityY: MOVEMENT_CONFIG.idleVelocityMax + 1,
        justBoosted: false,
      }),
    ).toBe('SINKING');
  });

  it('overrides vertical states when DASHING and returns to vertical state afterward', () => {
    expect(
      resolvePlayerState({
        isDashing: true,
        velocityY: 150,
        justBoosted: false,
      }),
    ).toBe('DASHING');

    expect(
      resolvePlayerState({
        isDashing: false,
        velocityY: 0,
        justBoosted: false,
      }),
    ).toBe('IDLE');
  });

  it('uses octopus-flat for both IDLE and SINKING and excludes octopus-idle from swimming states', () => {
    const allStates: PlayerState[] = ['IDLE', 'SINKING', 'BOOSTING', 'DASHING'];
    for (const state of allStates) {
      expect(PLAYER_POSE_CONFIG[state].textureKey).not.toBe(
        ASSET_KEYS.OCTOPUS_IDLE,
      );
    }

    const idleRight = getSpriteVisualTransform('IDLE', 'right');
    const sinkRight = getSpriteVisualTransform('SINKING', 'right');
    expect(idleRight.textureKey).toBe(ASSET_KEYS.OCTOPUS_FLAT);
    expect(sinkRight.textureKey).toBe(ASSET_KEYS.OCTOPUS_FLAT);
    expect(idleRight).toEqual(sinkRight);

    const sinkLeft = getSpriteVisualTransform('SINKING', 'left');
    expect(sinkLeft.textureKey).toBe(ASSET_KEYS.OCTOPUS_FLAT);
    expect(sinkLeft.flipX).toBe(true);
    expect(sinkLeft.rotationRad).toBe(0);

    const boostRight = getSpriteVisualTransform('BOOSTING', 'right');
    expect(boostRight.textureKey).toBe(ASSET_KEYS.OCTOPUS_EXTENDED);
    expect(boostRight.flipX).toBe(false);
    expect(boostRight.rotationRad).toBe(0);

    const dashRight = getSpriteVisualTransform('DASHING', 'right');
    expect(dashRight.textureKey).toBe(ASSET_KEYS.OCTOPUS_STREAMLINED);
    expect(dashRight.flipX).toBe(false);
    expect(dashRight.rotationRad).toBeCloseTo(-Math.PI / 2);

    const dashLeft = getSpriteVisualTransform('DASHING', 'left');
    expect(dashLeft.textureKey).toBe(ASSET_KEYS.OCTOPUS_STREAMLINED);
    expect(dashLeft.flipX).toBe(true);
    expect(dashLeft.rotationRad).toBeCloseTo(Math.PI / 2);
  });
});
