import Phaser from 'phaser';
import { GAME_HEIGHT } from '../config/constants';
import {
  TRASH_EXPIRATION_CONFIG,
  TRASH_TYPES,
  TRASH_SPAWN_CONFIG,
  getTrashExpirationCenterY,
  type TrashTypeDefinition,
} from '../config/trashConfig';
import type { TrashType } from '../contracts/playerTypes';
import type { ScheduledTrashSpawn } from '../systems/TrashSpawnScheduler';

/**
 * Pooled falling trash collectible separating its invariant Arcade Physics AABB
 * from its gently swaying visual sprite and reef-fade expiration animation.
 */
export class TrashItem {
  readonly container: Phaser.GameObjects.Container;
  readonly body: Phaser.Physics.Arcade.Body;
  private readonly visualSprite: Phaser.GameObjects.Image;

  private itemId = 0;
  private trashType: TrashType = 'bottle';
  private definition: TrashTypeDefinition = TRASH_TYPES.bottle;
  private activeState = false;
  private collected = false;
  private expired = false;
  private baseExpirationY = getTrashExpirationCenterY('bottle');
  private fadeElapsedMs = 0;
  private ageSec = 0;
  private cosmeticPhase = 0;

  private savedVelocityX = 0;
  private savedVelocityY = 0;
  private paused = false;

  constructor(
    scene: Phaser.Scene,
    group: Phaser.Physics.Arcade.Group,
  ) {
    this.visualSprite = scene.add.image(0, 0, TRASH_TYPES.bottle.textureKey);
    this.container = scene.add.container(-200, -200, [this.visualSprite]);
    this.container.setDepth(5);
    this.container.setSize(
      TRASH_TYPES.bottle.collisionWidth,
      TRASH_TYPES.bottle.collisionHeight,
    );
    this.container.setData('trashItem', this);

    group.add(this.container);
    this.body = this.container.body as Phaser.Physics.Arcade.Body;
    this.body.setAllowGravity(false);
    this.body.setImmovable(true);

    this.deactivate();
  }

  activate(spawn: ScheduledTrashSpawn): void {
    const def = TRASH_TYPES[spawn.type];
    this.itemId = spawn.id;
    this.trashType = spawn.type;
    this.definition = def;
    this.activeState = true;
    this.collected = false;
    this.expired = false;
    this.paused = false;
    this.fadeElapsedMs = 0;
    this.baseExpirationY = getTrashExpirationCenterY(spawn.type);
    this.ageSec = 0;
    // Cosmetic-only sway phase derived from item ID without touching gameplay RNG.
    this.cosmeticPhase = (spawn.id * 1.6180339) % (Math.PI * 2);

    this.visualSprite.setTexture(def.textureKey);
    this.visualSprite.setOrigin(0.5, 0.5);
    this.visualSprite.setScale(def.displayScale);
    this.visualSprite.setAlpha(1);
    this.visualSprite.setPosition(0, 0);
    this.visualSprite.setRotation(0);

    this.container.setSize(def.collisionWidth, def.collisionHeight);
    this.container.setPosition(spawn.x, spawn.y);
    this.container.setActive(true);
    this.container.setVisible(true);

    this.savedVelocityX = spawn.driftSpeedX;
    this.savedVelocityY = spawn.fallSpeed;

    this.body.enable = true;
    this.body.reset(spawn.x, spawn.y);
    this.body.setSize(def.collisionWidth, def.collisionHeight, false);
    this.body.setAllowGravity(false);
    this.body.setVelocity(spawn.driftSpeedX, spawn.fallSpeed);
  }

  step(deltaMs: number): void {
    if (!this.activeState || this.collected || this.paused) {
      return;
    }

    const deltaSec = deltaMs / 1000;
    this.ageSec += deltaSec;
    const swayAngle =
      Math.sin(
        this.ageSec * this.definition.swayFrequencyHz * Math.PI * 2 +
          this.cosmeticPhase,
      ) * this.definition.swayAmplitudeRad;
    this.visualSprite.setRotation(swayAngle);

    if (this.expired) {
      this.fadeElapsedMs += deltaMs;
      const progress = Math.min(
        1,
        this.fadeElapsedMs / TRASH_EXPIRATION_CONFIG.fadeOutDurationMs,
      );
      this.visualSprite.setAlpha(
        TRASH_EXPIRATION_CONFIG.fadeWarningMinAlpha * (1 - progress),
      );
      this.visualSprite.setScale(
        this.definition.displayScale * (1 - 0.18 * progress),
      );
      return;
    }

    // Warn player visually before reaching the lower expiration cutoff.
    const warnStartY =
      this.getExpirationY() - TRASH_EXPIRATION_CONFIG.fadeWarningDistancePx;
    if (this.container.y > warnStartY) {
      const warnProgress = Math.min(
        1,
        Math.max(
          0,
          (this.container.y - warnStartY) /
            TRASH_EXPIRATION_CONFIG.fadeWarningDistancePx,
        ),
      );
      const alpha =
        1 -
        warnProgress * (1 - TRASH_EXPIRATION_CONFIG.fadeWarningMinAlpha);
      this.visualSprite.setAlpha(alpha);
    } else {
      this.visualSprite.setAlpha(1);
    }

    // Keep subtle horizontal drift inside valid playfield bounds.
    if (
      (this.container.x <= this.body.world.bounds.left + TRASH_SPAWN_CONFIG.horizontalMargin &&
        this.body.velocity.x < 0) ||
      (this.container.x >= this.body.world.bounds.right - TRASH_SPAWN_CONFIG.horizontalMargin &&
        this.body.velocity.x > 0)
    ) {
      this.body.setVelocityX(-this.body.velocity.x);
    }
  }

  beginExpiration(): boolean {
    if (!this.activeState || this.collected || this.expired) {
      return false;
    }

    this.expired = true;
    this.fadeElapsedMs = 0;
    // Immediately disable physics hitbox so swept/overlap checks can never collect expired trash.
    this.body.enable = false;
    this.body.setVelocity(0, this.body.velocity.y * 0.55);
    return true;
  }

  setPaused(paused: boolean): void {
    if (!this.activeState || this.paused === paused) {
      return;
    }
    this.paused = paused;
    if (paused) {
      this.savedVelocityX = this.body.velocity.x;
      this.savedVelocityY = this.body.velocity.y;
      this.body.setVelocity(0, 0);
    } else {
      this.body.setVelocity(this.savedVelocityX, this.savedVelocityY);
    }
  }

  freeze(): void {
    this.paused = true;
    this.body.setVelocity(0, 0);
  }

  markCollected(): boolean {
    if (!this.isCollectable()) {
      return false;
    }
    this.collected = true;
    return true;
  }

  deactivate(): void {
    this.activeState = false;
    this.collected = false;
    this.expired = false;
    this.paused = false;
    this.fadeElapsedMs = 0;
    this.savedVelocityX = 0;
    this.savedVelocityY = 0;
    this.body.setVelocity(0, 0);
    this.body.enable = false;
    this.container.setActive(false);
    this.container.setVisible(false);
    this.container.setPosition(-200, -200);
  }

  getId(): number {
    return this.itemId;
  }

  getType(): TrashType {
    return this.trashType;
  }

  getExpirationY(): number {
    return this.baseExpirationY + (this.body.world.bounds.bottom - GAME_HEIGHT);
  }

  isActive(): boolean {
    return this.activeState;
  }

  isCollected(): boolean {
    return this.collected;
  }

  isExpired(): boolean {
    return this.expired;
  }

  isCollectable(): boolean {
    return this.activeState && !this.collected && !this.expired;
  }

  isFadeOutComplete(): boolean {
    return (
      this.expired &&
      this.fadeElapsedMs >= TRASH_EXPIRATION_CONFIG.fadeOutDurationMs
    );
  }

  getCenterX(): number {
    return this.body.center.x;
  }

  getCenterY(): number {
    return this.body.center.y;
  }

  getHalfWidth(): number {
    return this.body.halfWidth;
  }

  getHalfHeight(): number {
    return this.body.halfHeight;
  }

  destroy(): void {
    this.container.destroy(true);
  }
}
