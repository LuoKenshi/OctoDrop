import { describe, expect, it, vi } from 'vitest';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  RENDER_SCALE,
  SESSION_DURATION_MS,
} from '../game/config/constants';
import {
  ASSET_KEYS,
  MOVEMENT_CONFIG,
  PLAYER_COLLISION_BODY,
  PLAYER_POSE_CONFIG,
  PLAYER_SHARK_HURTBOX,
} from '../game/config/movementConfig';
import type { GameplayEvents } from '../game/contracts/playerTypes';
import { TypedEventBus } from '../game/core/EventBus';

describe('Configuration and EventBus', () => {
  it('matches Phase 1.4 movement tuning, collision/hurtbox split, and 60s duration', () => {
    expect(GAME_WIDTH).toBe(850);
    expect(GAME_HEIGHT).toBe(393);
    expect(RENDER_SCALE).toBe(2);
    expect(SESSION_DURATION_MS).toBe(60_000);

    expect(MOVEMENT_CONFIG.horizontalSpeed).toBe(180);
    expect(MOVEMENT_CONFIG.gravity).toBe(390);
    expect(MOVEMENT_CONFIG.maxSinkSpeed).toBe(175);
    expect(MOVEMENT_CONFIG.boostVelocity).toBe(-220);
    expect(MOVEMENT_CONFIG.dashSpeed).toBe(550);
    expect(MOVEMENT_CONFIG.dashDurationMs).toBe(250);
    expect(MOVEMENT_CONFIG.dashCooldownMs).toBe(1100);
    expect(MOVEMENT_CONFIG.initialFacing).toBe('right');
    expect(MOVEMENT_CONFIG.physicsFps).toBe(60);

    // Stronger boost + higher gravity gives greater apex height than Phase 1.3 (51.57 px)
    const phase13Height = (190 * 190) / (2 * 350);
    const phase14Height =
      (MOVEMENT_CONFIG.boostVelocity * MOVEMENT_CONFIG.boostVelocity) /
      (2 * MOVEMENT_CONFIG.gravity);
    expect(phase14Height).toBeGreaterThan(phase13Height);

    expect(PLAYER_COLLISION_BODY).toEqual({ width: 52, height: 48 });
    expect(PLAYER_SHARK_HURTBOX).toEqual({ width: 34, height: 28 });
    expect(PLAYER_SHARK_HURTBOX.width).toBeLessThan(
      PLAYER_COLLISION_BODY.width,
    );
    expect(PLAYER_SHARK_HURTBOX.height).toBeLessThan(
      PLAYER_COLLISION_BODY.height,
    );

    expect(PLAYER_POSE_CONFIG.IDLE.textureKey).toBe(ASSET_KEYS.OCTOPUS_FLAT);
    expect(PLAYER_POSE_CONFIG.SINKING.textureKey).toBe(ASSET_KEYS.OCTOPUS_FLAT);
    expect(PLAYER_POSE_CONFIG.BOOSTING.textureKey).toBe(
      ASSET_KEYS.OCTOPUS_EXTENDED,
    );
    expect(PLAYER_POSE_CONFIG.DASHING.textureKey).toBe(
      ASSET_KEYS.OCTOPUS_STREAMLINED,
    );
  });

  it('delivers and unsubscribes typed session lifecycle and gear events cleanly', () => {
    const bus = new TypedEventBus<GameplayEvents>();
    const endedHandler = vi.fn();
    const collectedHandler = vi.fn();

    const unsubEnded = bus.on('session:ended', endedHandler);
    const unsubCollected = bus.on('trash:collected', collectedHandler);

    const score = {
      score: 130,
      totalCollected: 5,
      bottlesCollected: 1,
      ringsCollected: 1,
      cansCollected: 1,
      gearsCollected: 1,
      plasticCollected: 2,
      totalMissed: 2,
    };

    bus.emit('trash:collected', {
      id: 4,
      type: 'gear',
      pointsAwarded: 50,
      score: 130,
      stats: score,
      position: { x: 410, y: 180 },
      timestampMs: 12_000,
    });

    bus.emit('session:ended', {
      reason: 'time_expired',
      timestampMs: 60_000,
      player: {
        state: 'BOOSTING',
        facing: 'right',
        isAlive: true,
        position: { x: 410, y: 180 },
        velocity: { x: 0, y: -120 },
        dash: {
          isDashing: false,
          canDash: true,
          cooldownRemainingMs: 0,
          cooldownTotalMs: 1100,
          dashRemainingMs: 0,
        },
      },
      score,
      session: {
        phase: 'ENDED',
        mode: 'DAILY_CHALLENGE',
        tutorialSubMode: null,
        scoreSubmissionEligible: true,
        isReady: false,
        isActive: false,
        isPaused: false,
        isEnded: true,
        isAlive: true,
        endedBySharkCollision: false,
        endReason: 'time_expired',
        seed: 'test-seed',
        durationMs: 60_000,
        elapsedMs: 60_000,
        remainingMs: 0,
      },
      result: {
        seed: 'test-seed',
        mode: 'DAILY_CHALLENGE',
        tutorialSubMode: null,
        scoreSubmissionEligible: true,
        endReason: 'time_expired',
        survived: true,
        score: 130,
        elapsedMs: 60_000,
        remainingMs: 0,
        bottlesCollected: 1,
        ringsCollected: 1,
        cansCollected: 1,
        gearsCollected: 1,
        totalCollected: 5,
        plasticCollected: 2,
        totalMissed: 2,
      },
    });

    expect(collectedHandler).toHaveBeenCalledTimes(1);
    expect(endedHandler).toHaveBeenCalledTimes(1);

    unsubEnded();
    unsubCollected();
  });
});
