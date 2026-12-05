import { describe, expect, it } from 'vitest';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  SESSION_DURATION_MS,
} from '../game/config/constants';
import {
  MOVEMENT_CONFIG,
  PLAYER_COLLISION_BODY,
  PLAYER_SHARK_HURTBOX,
  PLAYER_SPAWN_POSITION,
} from '../game/config/movementConfig';
import { SHARK_CONFIG, SHARK_HORIZONTAL_BOUNDS } from '../game/config/sharkConfig';
import {
  TRASH_TYPES,
  TRASH_WORLD_BOUNDS,
  getTrashExpirationCenterY,
} from '../game/config/trashConfig';
import type { RunResult, TrashType } from '../game/contracts/playerTypes';
import { ScoreManager } from '../game/systems/ScoreManager';
import { SessionStateManager } from '../game/systems/SessionStateManager';
import { SharkSpawnScheduler } from '../game/systems/SharkSpawnScheduler';
import { doesSweptAabbOverlap } from '../game/systems/SweptCollision';
import { TrashSpawnScheduler } from '../game/systems/TrashSpawnScheduler';

type StrategyMode = 'bottom_idle' | 'bottom_horizontal' | 'active_swimmer';

interface SimTrash {
  id: number;
  type: TrashType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  halfW: number;
  halfH: number;
  expirationY: number;
  expired: boolean;
}

interface SimShark {
  id: number;
  pattern: 'STRAIGHT' | 'SEABED_PATROL' | 'WAVE_SWIMMER';
  direction: 'left' | 'right';
  x: number;
  y: number;
  baseY: number;
  speed: number;
  waveAmplitudePx: number;
  wavePeriodMs: number;
  wavePhaseRad: number;
  spawnTimestampMs: number;
}

function runHeadlessSimulation(seed: string, mode: StrategyMode): RunResult {
  const dtSec = 1 / MOVEMENT_CONFIG.physicsFps;
  const dtMs = dtSec * 1000;
  const totalSteps = Math.round(SESSION_DURATION_MS / dtMs);

  const session = new SessionStateManager(seed);
  const trashScheduler = new TrashSpawnScheduler(seed);
  const sharkScheduler = new SharkSpawnScheduler(seed);
  const scoreManager = new ScoreManager();

  session.start();

  let playerX: number = PLAYER_SPAWN_POSITION.x;
  let playerY: number = PLAYER_SPAWN_POSITION.y;
  let playerVy = 0;
  let sweepDir = 1;
  let dashRemainingMs = 0;
  let dashCooldownMs = 0;

  const pCollHalfW = PLAYER_COLLISION_BODY.width / 2;
  const pCollHalfH = PLAYER_COLLISION_BODY.height / 2;
  const pHurtHalfW = PLAYER_SHARK_HURTBOX.width / 2;
  const pHurtHalfH = PLAYER_SHARK_HURTBOX.height / 2;

  const activeTrash: SimTrash[] = [];
  const activeSharks: SimShark[] = [];

  for (let step = 0; step < totalSteps; step += 1) {
    const timer = session.advance(dtMs);
    const simTimeMs = session.getElapsedMs();

    const prevPlayerX = playerX;
    const prevPlayerY = playerY;

    if (dashCooldownMs > 0) {
      dashCooldownMs = Math.max(0, dashCooldownMs - dtMs);
    }

    let playerVx: number;
    if (mode === 'bottom_idle') {
      playerVx = 0;
      playerVy = Math.min(
        MOVEMENT_CONFIG.maxSinkSpeed,
        playerVy + MOVEMENT_CONFIG.gravity * dtSec,
      );
    } else if (mode === 'bottom_horizontal') {
      if (playerX <= 60) sweepDir = 1;
      if (playerX >= GAME_WIDTH - 60) sweepDir = -1;
      playerVx = sweepDir * MOVEMENT_CONFIG.horizontalSpeed;
      playerVy = Math.min(
        MOVEMENT_CONFIG.maxSinkSpeed,
        playerVy + MOVEMENT_CONFIG.gravity * dtSec,
      );
    } else {
      // Active swimmer: target highest-value valid un-expired trash while dodging nearby sharks
      const threateningShark = activeSharks.find(
        (s) => Math.abs(s.x - playerX) < 160 && Math.abs(s.y - playerY) < 62,
      );

      let targetX = GAME_WIDTH / 2;
      let targetY = 175;
      if (threateningShark) {
        targetY = threateningShark.y > 195 ? 95 : 275;
        targetX = threateningShark.x > playerX ? Math.max(80, playerX - 100) : Math.min(GAME_WIDTH - 80, playerX + 100);
        if (dashCooldownMs <= 0 && Math.abs(threateningShark.y - playerY) < 35) {
          dashRemainingMs = MOVEMENT_CONFIG.dashDurationMs;
          dashCooldownMs = MOVEMENT_CONFIG.dashCooldownMs;
        }
      } else if (activeTrash.length > 0) {
        const best = activeTrash
          .filter((t) => !t.expired && t.y < t.expirationY - 12)
          .sort(
            (a, b) =>
              Math.hypot(a.x - playerX, a.y - playerY) -
              Math.hypot(b.x - playerX, b.y - playerY),
          )[0];
        if (best) {
          targetX = best.x;
          targetY = Math.min(best.y, 260);
        }
      }

      if (dashRemainingMs > 0) {
        dashRemainingMs = Math.max(0, dashRemainingMs - dtMs);
        playerVx = (targetX >= playerX ? 1 : -1) * MOVEMENT_CONFIG.dashSpeed;
        playerVy = 0;
      } else {
        const dx = targetX - playerX;
        playerVx =
          Math.abs(dx) > 10
            ? Math.sign(dx) * MOVEMENT_CONFIG.horizontalSpeed
            : 0;
        if (playerY > targetY + 8 && playerVy > -40) {
          playerVy = MOVEMENT_CONFIG.boostVelocity;
        } else {
          playerVy = Math.min(
            MOVEMENT_CONFIG.maxSinkSpeed,
            playerVy + MOVEMENT_CONFIG.gravity * dtSec,
          );
        }
      }
    }

    playerX = Math.max(
      pCollHalfW,
      Math.min(GAME_WIDTH - pCollHalfW, playerX + playerVx * dtSec),
    );
    playerY = Math.max(
      pCollHalfH,
      Math.min(GAME_HEIGHT - pCollHalfH, playerY + playerVy * dtSec),
    );
    if (playerY === GAME_HEIGHT - pCollHalfH && playerVy > 0) {
      playerVy = 0;
    }

    // Spawn & step trash
    for (const spawn of trashScheduler.advance(dtMs)) {
      const def = TRASH_TYPES[spawn.type];
      activeTrash.push({
        id: spawn.id,
        type: spawn.type,
        x: spawn.x,
        y: spawn.y,
        vx: spawn.driftSpeedX,
        vy: spawn.fallSpeed,
        halfW: def.collisionWidth / 2,
        halfH: def.collisionHeight / 2,
        expirationY: getTrashExpirationCenterY(spawn.type),
        expired: false,
      });
    }

    for (let i = activeTrash.length - 1; i >= 0; i -= 1) {
      const item = activeTrash[i];
      if (!item) {
        continue;
      }
      item.x += item.vx * dtSec;
      if (
        (item.x <= TRASH_WORLD_BOUNDS.minX && item.vx < 0) ||
        (item.x >= TRASH_WORLD_BOUNDS.maxX && item.vx > 0)
      ) {
        item.vx = -item.vx;
      }
      item.y += item.vy * dtSec;

      if (item.y >= item.expirationY) {
        scoreManager.recordMiss();
        activeTrash.splice(i, 1);
        continue;
      }

      if (
        doesSweptAabbOverlap(
          prevPlayerX,
          prevPlayerY,
          playerX,
          playerY,
          pCollHalfW,
          pCollHalfH,
          item.x,
          item.y,
          item.halfW,
          item.halfH,
        )
      ) {
        scoreManager.recordCollection(item.type);
        activeTrash.splice(i, 1);
      }
    }

    // Spawn & step sharks with relative swept hurtbox collision
    for (const spawn of sharkScheduler.advance(dtMs)) {
      activeSharks.push({
        id: spawn.id,
        pattern: spawn.pattern,
        direction: spawn.direction,
        x: spawn.x,
        y: spawn.y,
        baseY: spawn.y,
        speed: spawn.speed,
        waveAmplitudePx: spawn.waveAmplitudePx,
        wavePeriodMs: spawn.wavePeriodMs,
        wavePhaseRad: spawn.wavePhaseRad,
        spawnTimestampMs: spawn.timestampMs,
      });
    }

    for (let i = activeSharks.length - 1; i >= 0; i -= 1) {
      const shark = activeSharks[i];
      if (!shark) {
        continue;
      }
      const prevSharkX = shark.x;
      const prevSharkY = shark.y;

      shark.x += (shark.direction === 'right' ? 1 : -1) * shark.speed * dtSec;
      if (shark.pattern === 'WAVE_SWIMMER') {
        const angle =
          ((simTimeMs - shark.spawnTimestampMs) / shark.wavePeriodMs) *
            Math.PI *
            2 +
          shark.wavePhaseRad;
        shark.y = shark.baseY + Math.sin(angle) * shark.waveAmplitudePx;
      }

      if (
        doesSweptAabbOverlap(
          prevPlayerX - prevSharkX,
          prevPlayerY - prevSharkY,
          playerX - shark.x,
          playerY - shark.y,
          pHurtHalfW,
          pHurtHalfH,
          0,
          0,
          SHARK_CONFIG.collisionWidth / 2,
          SHARK_CONFIG.collisionHeight / 2,
        )
      ) {
        return session.end('shark_collision', scoreManager.getSnapshot())!.result;
      }

      if (
        (shark.direction === 'right' &&
          shark.x >= SHARK_HORIZONTAL_BOUNDS.despawnRightX) ||
        (shark.direction === 'left' &&
          shark.x <= SHARK_HORIZONTAL_BOUNDS.despawnLeftX)
      ) {
        activeSharks.splice(i, 1);
      }
    }

    if (timer.expired) {
      return session.end('time_expired', scoreManager.getSnapshot())!.result;
    }
  }

  return session.end('time_expired', scoreManager.getSnapshot())!.result;
}

describe('Anti-camping strategy simulations across multiple seeds', () => {
  const seeds = ['daily-2026-12-02', 'seed-alpha', 'seed-beta'];

  it('prevents bottom stationary and horizontal camping from scoring and kills campers via seabed patrols', () => {
    for (const seed of seeds) {
      const stationary = runHeadlessSimulation(seed, 'bottom_idle');
      const horizontalCamper = runHeadlessSimulation(seed, 'bottom_horizontal');
      const activeSwimmer = runHeadlessSimulation(seed, 'active_swimmer');

      // Bottom stationary campers score 0 and get hit by seabed patrol sharks
      expect(stationary.score).toBe(0);
      expect(stationary.totalCollected).toBe(0);
      expect(stationary.endReason).toBe('shark_collision');

      // Bottom horizontal campers cannot collect expired trash either
      expect(horizontalCamper.score).toBe(0);
      expect(horizontalCamper.totalCollected).toBe(0);
      expect(horizontalCamper.endReason).toBe('shark_collision');

      // Active swimming scores meaningfully higher and survives far longer
      expect(activeSwimmer.score).toBeGreaterThan(100);
      expect(activeSwimmer.totalCollected).toBeGreaterThan(5);
      expect(activeSwimmer.elapsedMs).toBeGreaterThan(stationary.elapsedMs);
    }
  });
});
