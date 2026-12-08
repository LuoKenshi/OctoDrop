import Phaser from 'phaser';
import { DEFAULT_DEV_SEED } from '../config/constants';
import { TRASH_SPAWN_CONFIG, TRASH_WORLD_BOUNDS } from '../config/trashConfig';
import type {
  GameplayEvents,
  ScoreSnapshot,
  TrashType,
} from '../contracts/playerTypes';
import type { TypedEventBus } from '../core/EventBus';
import type { OctopusPlayer } from '../entities/OctopusPlayer';
import { TrashItem } from '../entities/TrashItem';
import { ScoreManager } from './ScoreManager';
import { doesSweptAabbOverlap } from './SweptCollision';
import { TrashSpawnScheduler } from './TrashSpawnScheduler';

export interface TrashManagerOptions {
  readonly scene: Phaser.Scene;
  readonly player: OctopusPlayer;
  readonly eventBus: TypedEventBus<GameplayEvents>;
  readonly seed?: string | number;
}

/**
 * Manages pooled trash lifecycle, deterministic seeded spawning,
 * anti-camping expiration fading, Arcade + swept-dash collection, and scoring events.
 */
export class TrashManager {
  private readonly scene: Phaser.Scene;
  private readonly player: OctopusPlayer;
  private readonly eventBus: TypedEventBus<GameplayEvents>;
  private readonly scheduler: TrashSpawnScheduler;
  setMultiplier(value: number): void { this.scoreManager.multiplier = value; }
  private readonly scoreManager = new ScoreManager();

  private readonly group: Phaser.Physics.Arcade.Group;
  private readonly pool: TrashItem[] = [];
  private readonly activeItems = new Set<TrashItem>();
  private overlapCollider: Phaser.Physics.Arcade.Collider;
  private spawningEnabled = true;
  private nextTutorialTrashId = 800_000;

  constructor({
    scene,
    player,
    eventBus,
    seed = DEFAULT_DEV_SEED,
  }: TrashManagerOptions) {
    this.scene = scene;
    this.player = player;
    this.eventBus = eventBus;
    this.scheduler = new TrashSpawnScheduler(seed);

    this.group = this.scene.physics.add.group({
      allowGravity: false,
      immovable: true,
    });

    for (let i = 0; i < TRASH_SPAWN_CONFIG.initialPoolSize; i += 1) {
      this.pool.push(new TrashItem(this.scene, this.group));
    }

    this.overlapCollider = this.scene.physics.add.overlap(
      this.player.getPhysicsObject(),
      this.group,
      (_playerObj, trashObj) => {
        if (!this.player.isAlive()) {
          return;
        }
        const gameObj = trashObj as Phaser.GameObjects.GameObject;
        const item = gameObj.getData('trashItem') as TrashItem | undefined;
        if (item && item.isCollectable()) {
          this.handleCollect(item);
        }
      },
    );
  }

  stepPhysics(deltaMs: number): void {
    if (!this.player.isAlive()) {
      return;
    }

    const spawnedList = this.spawningEnabled
      ? this.scheduler.advance(deltaMs)
      : [];

    for (const scheduled of spawnedList) {
      const item = this.acquireItem();
      if (!item) {
        continue;
      }
      const bounds = this.scene.physics.world.bounds;
      const margin = TRASH_SPAWN_CONFIG.horizontalMargin;
      const lane = (scheduled.x - margin) / (TRASH_WORLD_BOUNDS.maxX - margin);
      const spawn = {
        ...scheduled,
        x: bounds.left + margin + lane * (bounds.width - 2 * margin),
        y: bounds.top + scheduled.y,
      };
      item.activate(spawn);
      this.activeItems.add(item);

      this.eventBus.emit('trash:spawned', {
        id: spawn.id,
        type: spawn.type,
        position: { x: spawn.x, y: spawn.y },
        velocity: { x: spawn.driftSpeedX, y: spawn.fallSpeed },
        timestampMs: spawn.timestampMs,
      });
    }

    const swept = this.player.getSweptCollisionData();

    for (const item of [...this.activeItems]) {
      if (!item.isActive()) {
        this.activeItems.delete(item);
        continue;
      }

      item.step(deltaMs);

      if (item.isExpired()) {
        if (item.isFadeOutComplete()) {
          item.deactivate();
          this.activeItems.delete(item);
        }
        continue;
      }

      if (item.container.y >= item.getExpirationY()) {
        this.handleExpired(item);
        continue;
      }

      // Swept AABB check guarantees 550 px/s dashes cannot tunnel past valid collectibles.
      if (
        item.isCollectable() &&
        doesSweptAabbOverlap(
          swept.prevX,
          swept.prevY,
          swept.currX,
          swept.currY,
          swept.collectionHalfWidth,
          swept.collectionHalfHeight,
          item.getCenterX(),
          item.getCenterY(),
          item.getHalfWidth(),
          item.getHalfHeight(),
        )
      ) {
        this.handleCollect(item);
      }
    }
  }

  setPaused(paused: boolean): void {
    for (const item of this.activeItems) {
      item.setPaused(paused);
    }
  }

  freezeAll(): void {
    for (const item of this.activeItems) {
      item.freeze();
    }
  }

  getActiveItems(): ReadonlySet<TrashItem> {
    return this.activeItems;
  }

  getScoreSnapshot(): ScoreSnapshot {
    return this.scoreManager.getSnapshot();
  }

  getSeed(): string {
    return this.scheduler.getSeed();
  }

  setSeed(seed: string | number): void {
    this.reset(seed);
  }

  resetScore(): void {
    const snapshot = this.scoreManager.reset();
    this.eventBus.emit('score:changed', snapshot);
  }

  setSpawningEnabled(enabled: boolean): void {
    this.spawningEnabled = enabled;
  }

  spawnTutorialItem(options: {
    readonly type: TrashType;
    readonly x: number;
    readonly y: number;
    readonly fallSpeed?: number;
    readonly driftSpeedX?: number;
  }): number | null {
    const item = this.acquireItem();
    if (!item) {
      return null;
    }

    const id = this.nextTutorialTrashId;
    this.nextTutorialTrashId += 1;
    const fallSpeed = options.fallSpeed ?? 38;
    const driftSpeedX = options.driftSpeedX ?? 0;

    item.activate({
      id,
      type: options.type,
      x: options.x,
      y: options.y,
      fallSpeed,
      driftSpeedX,
      timestampMs: Math.round(this.scheduler.getSimulationTimeMs()),
    });
    this.activeItems.add(item);

    this.eventBus.emit('trash:spawned', {
      id,
      type: options.type,
      position: { x: options.x, y: options.y },
      velocity: { x: driftSpeedX, y: fallSpeed },
      timestampMs: Math.round(this.scheduler.getSimulationTimeMs()),
    });

    return id;
  }

  reset(seed?: string | number, spawningEnabled = true): void {
    for (const item of this.activeItems) {
      item.deactivate();
    }
    this.activeItems.clear();

    this.spawningEnabled = spawningEnabled;
    this.scheduler.reset(seed);
    const score = this.scoreManager.reset();
    this.eventBus.emit('score:changed', score);
  }

  destroy(): void {
    // ArcadePhysics.shutdown() may already destroy the world and clear collider.world.
    if (this.overlapCollider.world) {
      this.overlapCollider.destroy();
    }
    for (const item of this.pool) {
      item.destroy();
    }
    this.pool.length = 0;
    this.activeItems.clear();
    if (this.group.scene) {
      this.group.destroy(false);
    }
  }

  private acquireItem(): TrashItem | null {
    for (const item of this.pool) {
      if (!item.isActive()) {
        return item;
      }
    }

    if (this.pool.length < TRASH_SPAWN_CONFIG.maxPoolSize) {
      const created = new TrashItem(this.scene, this.group);
      this.pool.push(created);
      return created;
    }

    return null;
  }

  private handleCollect(item: TrashItem): void {
    if (!this.player.isAlive()) {
      return;
    }
    if (!item.markCollected()) {
      return;
    }

    const id = item.getId();
    const type = item.getType();
    const position = {
      x: Math.round(item.container.x * 100) / 100,
      y: Math.round(item.container.y * 100) / 100,
    };

    item.deactivate();
    this.activeItems.delete(item);

    const { pointsAwarded, snapshot } = this.scoreManager.recordCollection(type);

    this.eventBus.emit('trash:collected', {
      id,
      type,
      pointsAwarded,
      score: snapshot.score,
      stats: snapshot,
      position,
      timestampMs: Math.round(this.scheduler.getSimulationTimeMs()),
    });
    this.eventBus.emit('score:changed', snapshot);
  }

  private handleExpired(item: TrashItem): void {
    if (!item.beginExpiration()) {
      return;
    }

    const id = item.getId();
    const type = item.getType();
    const position = {
      x: Math.round(item.container.x * 100) / 100,
      y: Math.round(item.container.y * 100) / 100,
    };

    const stats = this.scoreManager.recordMiss();

    this.eventBus.emit('trash:missed', {
      id,
      type,
      stats,
      position,
      timestampMs: Math.round(this.scheduler.getSimulationTimeMs()),
    });
    this.eventBus.emit('score:changed', stats);
  }
}
