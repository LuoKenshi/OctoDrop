import Phaser from 'phaser';
import { DEFAULT_DEV_SEED } from '../config/constants';
import {
  SHARK_CONFIG,
  type DifficultyTier,
} from '../config/sharkConfig';
import type {
  GameplayEvents,
  SharkDirection,
  SharkPattern,
} from '../contracts/playerTypes';
import type { TypedEventBus } from '../core/EventBus';
import type { OctopusPlayer } from '../entities/OctopusPlayer';
import { SharkHazard } from '../entities/SharkHazard';
import { SharkSpawnScheduler } from './SharkSpawnScheduler';
import { doesSweptAabbOverlap } from './SweptCollision';

export interface SharkCollisionInfo {
  readonly sharkId: number;
  readonly pattern: SharkPattern;
  readonly direction: SharkDirection;
  readonly position: { readonly x: number; readonly y: number };
  readonly timestampMs: number;
}

export interface SharkManagerOptions {
  readonly scene: Phaser.Scene;
  readonly player: OctopusPlayer;
  readonly eventBus: TypedEventBus<GameplayEvents>;
  readonly seed?: string | number;
  readonly onPlayerHitShark: (info: SharkCollisionInfo) => void;
}

/**
 * Manages pooled shark hazards, progressive difficulty spawning, mouth animations,
 * wave vertical kinematics, and relative swept-hurtbox fatal collisions.
 */
export class SharkManager {
  private readonly scene: Phaser.Scene;
  private readonly player: OctopusPlayer;
  private readonly eventBus: TypedEventBus<GameplayEvents>;
  private readonly scheduler: SharkSpawnScheduler;
  private readonly onPlayerHitShark: (info: SharkCollisionInfo) => void;

  private readonly group: Phaser.Physics.Arcade.Group;
  private readonly pool: SharkHazard[] = [];
  private readonly activeSharks = new Set<SharkHazard>();
  private spawningEnabled = true;
  private localElapsedMs = 0;
  private nextTutorialSharkId = 900_000;

  constructor({
    scene,
    player,
    eventBus,
    seed = DEFAULT_DEV_SEED,
    onPlayerHitShark,
  }: SharkManagerOptions) {
    this.scene = scene;
    this.player = player;
    this.eventBus = eventBus;
    this.scheduler = new SharkSpawnScheduler(seed);
    this.onPlayerHitShark = onPlayerHitShark;

    this.group = this.scene.physics.add.group({
      allowGravity: false,
      immovable: true,
    });

    for (let i = 0; i < SHARK_CONFIG.initialPoolSize; i += 1) {
      this.pool.push(new SharkHazard(this.scene, this.group));
    }
  }

  stepPhysics(deltaMs: number): void {
    if (!this.player.isAlive()) {
      return;
    }

    this.localElapsedMs += deltaMs;
    const spawnedList = this.spawningEnabled
      ? this.scheduler.advance(deltaMs)
      : [];
    const simTimeMs = this.spawningEnabled
      ? this.scheduler.getSimulationTimeMs()
      : this.localElapsedMs;

    for (const scheduled of spawnedList) {
      const shark = this.acquireShark();
      if (!shark) {
        continue;
      }
      const bounds = this.scene.physics.world.bounds;
      const expanded = this.scene.game.canvas.parentElement?.hasAttribute('data-expanded');
      const halfHeight = SHARK_CONFIG.collisionHeight / 2;
      const lane = (scheduled.y - SHARK_CONFIG.minSpawnY) /
        (SHARK_CONFIG.seabedPatrolMaxY - SHARK_CONFIG.minSpawnY);
      const spawn = {
        ...scheduled,
        x: scheduled.direction === 'right'
          ? bounds.left - SHARK_CONFIG.spawnMarginX
          : bounds.right + SHARK_CONFIG.spawnMarginX,
        y: expanded ? bounds.top + halfHeight + lane * (bounds.height - 2 * halfHeight) : scheduled.y,
      };
      shark.activate(spawn);
      this.activeSharks.add(shark);

      this.eventBus.emit('shark:spawned', {
        id: spawn.id,
        pattern: spawn.pattern,
        direction: spawn.direction,
        speed: spawn.speed,
        position: { x: spawn.x, y: spawn.y },
        mouthToggleIntervalMs: spawn.mouthToggleIntervalMs,
        timestampMs: spawn.timestampMs,
      });
    }

    const swept = this.player.getSweptCollisionData();

    for (const shark of [...this.activeSharks]) {
      if (!shark.isActive()) {
        this.activeSharks.delete(shark);
        continue;
      }

      shark.capturePreStepPosition();
      shark.step(deltaMs, simTimeMs);

      // Relative swept AABB in shark's rest frame captures simultaneous player dash + shark motion (including wave Y).
      const relPrevX = swept.prevX - shark.getPrevCenterX();
      const relPrevY = swept.prevY - shark.getPrevCenterY();
      const relCurrX = swept.currX - shark.getCenterX();
      const relCurrY = swept.currY - shark.getCenterY();

      if (
        doesSweptAabbOverlap(
          relPrevX,
          relPrevY,
          relCurrX,
          relCurrY,
          swept.hurtboxHalfWidth,
          swept.hurtboxHalfHeight,
          0,
          0,
          shark.getHalfWidth(),
          shark.getHalfHeight(),
        )
      ) {
        this.triggerFatalCollision(shark);
        return;
      }

      const direction = shark.getDirection();
      const isOffscreen =
        (direction === 'right' &&
          shark.container.x >= this.scene.physics.world.bounds.right + SHARK_CONFIG.despawnMarginX) ||
        (direction === 'left' &&
          shark.container.x <= this.scene.physics.world.bounds.left - SHARK_CONFIG.despawnMarginX);

      if (isOffscreen) {
        this.despawnShark(shark);
      }
    }
  }

  setPaused(paused: boolean): void {
    for (const shark of this.activeSharks) {
      shark.setPaused(paused);
    }
  }

  freezeAll(): void {
    for (const shark of this.activeSharks) {
      shark.freeze();
    }
  }

  getActiveSharks(): ReadonlySet<SharkHazard> {
    return this.activeSharks;
  }

  getSeed(): string {
    return this.scheduler.getSeed();
  }

  setSpawningEnabled(enabled: boolean): void {
    this.spawningEnabled = enabled;
  }

  spawnTutorialShark(options?: {
    readonly direction?: SharkDirection;
    readonly y?: number;
    readonly speed?: number;
  }): number | null {
    const shark = this.acquireShark();
    if (!shark) {
      return null;
    }
    const direction = options?.direction ?? 'left';
    const id = this.nextTutorialSharkId;
    this.nextTutorialSharkId += 1;

    const spawnX =
      direction === 'right'
        ? this.scene.physics.world.bounds.left - SHARK_CONFIG.spawnMarginX
        : this.scene.physics.world.bounds.right + SHARK_CONFIG.spawnMarginX;
    const y = options?.y ?? 140;
    const speed = options?.speed ?? 135;

    shark.activate({
      id,
      pattern: 'STRAIGHT',
      direction,
      x: spawnX,
      y,
      speed,
      waveAmplitudePx: 0,
      wavePeriodMs: 3000,
      wavePhaseRad: 0,
      mouthToggleIntervalMs: 280,
      initialMouthOpen: false,
      timestampMs: this.localElapsedMs,
    });
    this.activeSharks.add(shark);

    this.eventBus.emit('shark:spawned', {
      id,
      pattern: 'STRAIGHT',
      direction,
      speed,
      position: { x: spawnX, y },
      mouthToggleIntervalMs: 280,
      timestampMs: Math.round(this.localElapsedMs),
    });

    return id;
  }

  reset(
    seed?: string | number,
    tiers?: readonly DifficultyTier[],
    spawningEnabled = true,
  ): void {
    for (const shark of this.activeSharks) {
      shark.deactivate();
    }
    this.activeSharks.clear();
    this.spawningEnabled = spawningEnabled;
    this.localElapsedMs = 0;
    this.scheduler.reset(seed, tiers);
  }

  destroy(): void {
    for (const shark of this.pool) {
      shark.destroy();
    }
    this.pool.length = 0;
    this.activeSharks.clear();
    if (this.group.scene) {
      this.group.destroy(false);
    }
  }

  private acquireShark(): SharkHazard | null {
    for (const shark of this.pool) {
      if (!shark.isActive()) {
        return shark;
      }
    }

    if (this.pool.length < SHARK_CONFIG.maxPoolSize) {
      const created = new SharkHazard(this.scene, this.group);
      this.pool.push(created);
      return created;
    }

    return null;
  }

  private triggerFatalCollision(shark: SharkHazard): void {
    if (!this.player.isAlive() || !shark.isActive()) {
      return;
    }

    this.onPlayerHitShark({
      sharkId: shark.getId(),
      pattern: shark.getPattern(),
      direction: shark.getDirection(),
      position: {
        x: Math.round(this.player.getPhysicsObject().x * 100) / 100,
        y: Math.round(this.player.getPhysicsObject().y * 100) / 100,
      },
      timestampMs: Math.round(this.scheduler.getSimulationTimeMs()),
    });
  }

  private despawnShark(shark: SharkHazard): void {
    const id = shark.getId();
    const pattern = shark.getPattern();
    const direction = shark.getDirection();
    const position = {
      x: Math.round(shark.container.x * 100) / 100,
      y: Math.round(shark.container.y * 100) / 100,
    };

    shark.deactivate();
    this.activeSharks.delete(shark);

    this.eventBus.emit('shark:despawned', {
      id,
      pattern,
      direction,
      position,
      timestampMs: Math.round(this.scheduler.getSimulationTimeMs()),
    });
  }
}
