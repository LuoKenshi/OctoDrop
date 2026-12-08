import Phaser from 'phaser';
import {
  MOVEMENT_CONFIG,
  PLAYER_COLLISION_BODY,
  PLAYER_POSE_CONFIG,
  PLAYER_SHARK_HURTBOX,
  type MovementConfig,
} from '../config/movementConfig';
import type {
  DashStatus,
  FacingDirection,
  GameplayEvents,
  PlayerSnapshot,
  PlayerState,
} from '../contracts/playerTypes';
import type { TypedEventBus } from '../core/EventBus';
import type { InputController } from '../input/InputController';
import {
  getSpriteVisualTransform,
  resolvePlayerState,
  type SpriteVisualTransform,
} from './OctopusSpriteStateMachine';

export interface OctopusPlayerOptions {
  readonly scene: Phaser.Scene;
  readonly x: number;
  readonly y: number;
  readonly inputController: InputController;
  readonly eventBus: TypedEventBus<GameplayEvents>;
  readonly config?: MovementConfig;
}

export interface PlayerSweptCollisionData {
  readonly prevX: number;
  readonly prevY: number;
  readonly currX: number;
  readonly currY: number;
  readonly collectionHalfWidth: number;
  readonly collectionHalfHeight: number;
  readonly hurtboxHalfWidth: number;
  readonly hurtboxHalfHeight: number;
}

const TIMER_EPSILON_MS = 1e-4;

/**
 * Modular octopus player controller.
 * Separates the world/trash collision Container body, tighter shark hurtbox,
 * and visual sprite transformations so pose switches never shift hitboxes.
 */
export class OctopusPlayer {
  private readonly config: MovementConfig;
  private readonly inputController: InputController;
  private readonly eventBus: TypedEventBus<GameplayEvents>;
  private readonly spawnX: number;
  private readonly spawnY: number;

  private readonly physicsContainer: Phaser.GameObjects.Container;
  private readonly body: Phaser.Physics.Arcade.Body;
  private readonly visualSprite: Phaser.GameObjects.Image;

  private state: PlayerState = 'IDLE';
  private facing: FacingDirection;
  private visualFacing: FacingDirection;
  private activeTransform: SpriteVisualTransform;

  private alive = true;
  private suspended = true;
  private isDashing = false;
  private dashDirection: FacingDirection;
  private dashRemainingMs = 0;
  private cooldownRemainingMs = 0;

  private savedVelocityX = 0;
  private savedVelocityY = 0;
  private savedAllowGravity = true;

  private stepStartX: number;
  private stepStartY: number;

  constructor({
    scene,
    x,
    y,
    inputController,
    eventBus,
    config = MOVEMENT_CONFIG,
  }: OctopusPlayerOptions) {
    this.config = config;
    this.inputController = inputController;
    this.eventBus = eventBus;
    this.spawnX = x;
    this.spawnY = y;
    this.stepStartX = x;
    this.stepStartY = y;
    this.facing = config.initialFacing;
    this.visualFacing = config.initialFacing;
    this.dashDirection = config.initialFacing;

    const initialPose = PLAYER_POSE_CONFIG.IDLE;
    this.visualSprite = scene.add.image(0, 0, initialPose.textureKey);
    this.activeTransform = getSpriteVisualTransform(this.state, this.facing);

    // Container acts as the invariant physics anchor; visual transformations live exclusively on visualSprite.
    this.physicsContainer = scene.add.container(x, y, [this.visualSprite]);
    this.physicsContainer.setSize(
      PLAYER_COLLISION_BODY.width,
      PLAYER_COLLISION_BODY.height,
    );
    this.physicsContainer.setDepth(10);

    scene.physics.add.existing(this.physicsContainer);
    this.body = this.physicsContainer.body as Phaser.Physics.Arcade.Body;
    this.body.setSize(
      PLAYER_COLLISION_BODY.width,
      PLAYER_COLLISION_BODY.height,
      false,
    );
    this.body.setCollideWorldBounds(true);
    this.body.setBounce(0, 0);
    this.body.setGravityY(this.config.gravity);
    // Starts suspended in READY state until session starts.
    this.body.setAllowGravity(false);
    this.body.setVelocity(0, 0);

    this.applyVisualTransform(this.state, this.facing);
  }

  /**
   * Captures the player's body center before Arcade Physics integrates the next step.
   */
  capturePreStepPosition(): void {
    this.stepStartX = this.body.center.x;
    this.stepStartY = this.body.center.y;
  }

  setActiveSimulation(active: boolean): void {
    if (active) {
      if (!this.suspended || !this.alive) {
        return;
      }
      this.suspended = false;
      this.body.setAllowGravity(this.isDashing ? false : this.savedAllowGravity);
      this.body.setVelocity(this.savedVelocityX, this.savedVelocityY);
      return;
    }

    if (this.suspended) {
      return;
    }
    this.suspended = true;
    this.savedVelocityX = this.body.velocity.x;
    this.savedVelocityY = this.body.velocity.y;
    this.savedAllowGravity = this.body.allowGravity;
    this.body.setAllowGravity(false);
    this.body.setVelocity(0, 0);
  }

  /**
   * Advances movement, dash, cooldown, and sprite state by one fixed physics step.
   */
  stepPhysics(deltaMs: number): void {
    if (!this.alive || this.suspended) {
      return;
    }

    const previousCooldown = this.cooldownRemainingMs;
    if (this.cooldownRemainingMs > 0) {
      this.cooldownRemainingMs = Math.max(0, this.cooldownRemainingMs - deltaMs);
      if (this.cooldownRemainingMs <= TIMER_EPSILON_MS) {
        this.cooldownRemainingMs = 0;
      }
    }

    const horizontalAxis = this.inputController.getHorizontalAxis();
    if (horizontalAxis !== 0) {
      const nextFacing: FacingDirection = horizontalAxis > 0 ? 'right' : 'left';
      if (nextFacing !== this.facing) {
        const previous = this.facing;
        this.facing = nextFacing;
        this.eventBus.emit('player:facingChanged', {
          previous,
          current: this.facing,
          snapshot: this.getSnapshot(),
        });
      }
    }

    const wantsDash = this.inputController.consumeDash();
    const wantsBoost = this.inputController.consumeBoost();
    let justBoosted = false;
    let startedDashNow = false;

    if (wantsDash && !this.isDashing && this.cooldownRemainingMs <= 0) {
      this.startDash();
      startedDashNow = true;
    } else if (this.isDashing) {
      this.dashRemainingMs = Math.max(0, this.dashRemainingMs - deltaMs);
      if (this.dashRemainingMs <= TIMER_EPSILON_MS) {
        this.endDash(horizontalAxis);
      } else {
        const dirSign = this.dashDirection === 'right' ? 1 : -1;
        this.body.setVelocity(dirSign * this.config.dashSpeed, 0);
      }
    }

    if (!this.isDashing) {
      this.body.setVelocityX(horizontalAxis * this.config.horizontalSpeed);

      if (wantsBoost) {
        this.body.setVelocityY(this.config.boostVelocity);
        justBoosted = true;
      }

      // Clamp downward sinking speed manually so upward boostVelocity (-220) is never clipped.
      if (this.body.velocity.y > this.config.maxSinkSpeed) {
        this.body.setVelocityY(this.config.maxSinkSpeed);
      }
    }

    const previousState = this.state;
    const nextState = resolvePlayerState({
      isDashing: this.isDashing,
      velocityY: this.body.velocity.y,
      justBoosted,
      config: this.config,
    });

    const activeFacing = this.isDashing ? this.dashDirection : this.facing;

    if (nextState !== this.state || activeFacing !== this.visualFacing) {
      this.state = nextState;
      this.visualFacing = activeFacing;
      this.applyVisualTransform(this.state, activeFacing);
    }

    this.syncVisualBounds();

    const snapshot = this.getSnapshot();

    if (nextState !== previousState) {
      this.eventBus.emit('player:stateChanged', {
        previous: previousState,
        current: nextState,
        snapshot,
      });
    }

    if (justBoosted) {
      this.eventBus.emit('player:boosted', { snapshot });
    }

    if (startedDashNow) {
      this.eventBus.emit('player:dashed', {
        direction: this.dashDirection,
        snapshot,
      });
    }

    if (startedDashNow || previousCooldown !== this.cooldownRemainingMs) {
      this.eventBus.emit('player:dashCooldownChanged', snapshot.dash);
    }

    this.eventBus.emit('player:snapshot', snapshot);
  }

  /**
   * Freezes player physics and input response when session ends.
   */
  freezeOnEnd(died: boolean): void {
    this.alive = !died;
    this.suspended = true;
    this.isDashing = false;
    this.dashRemainingMs = 0;
    this.savedVelocityX = 0;
    this.savedVelocityY = 0;
    this.savedAllowGravity = false;
    this.body.setAllowGravity(false);
    this.body.setVelocity(0, 0);
    if (died) {
      this.visualSprite.setAlpha(0.75);
    }
    this.syncVisualBounds();
  }

  isAlive(): boolean {
    return this.alive;
  }

  /**
   * Keeps the visual sprite inside the 850x393 gameplay frame at world boundaries
   * without modifying physics collision dimensions.
   */
  syncVisualBounds(): void {
    const t = this.activeTransform;
    const isRotatedQuarterTurn = Math.abs(t.rotationRad) > 0.1;

    const halfWidthLeft = isRotatedQuarterTurn
      ? this.visualSprite.displayHeight * 0.5
      : this.visualSprite.displayWidth * (t.flipX ? 1 - t.originX : t.originX);
    const halfWidthRight = isRotatedQuarterTurn
      ? this.visualSprite.displayHeight * 0.5
      : this.visualSprite.displayWidth - halfWidthLeft;

    const halfHeightTop = isRotatedQuarterTurn
      ? this.visualSprite.displayWidth * 0.5
      : this.visualSprite.displayHeight * t.originY;
    const halfHeightBottom = isRotatedQuarterTurn
      ? this.visualSprite.displayWidth * 0.5
      : this.visualSprite.displayHeight - halfHeightTop;

    const baseX = this.physicsContainer.x + t.offsetX;
    const baseY = this.physicsContainer.y + t.offsetY;

    const bounds = this.body.world.bounds;
    let clampDx = 0;
    if (baseX - halfWidthLeft < bounds.left) {
      clampDx = bounds.left + halfWidthLeft - baseX;
    } else if (baseX + halfWidthRight > bounds.right) {
      clampDx = bounds.right - (baseX + halfWidthRight);
    }

    let clampDy = 0;
    if (baseY - halfHeightTop < bounds.top) {
      clampDy = bounds.top + halfHeightTop - baseY;
    } else if (baseY + halfHeightBottom > bounds.bottom) {
      clampDy = bounds.bottom - (baseY + halfHeightBottom);
    }

    this.visualSprite.setPosition(t.offsetX + clampDx, t.offsetY + clampDy);
  }

  getPhysicsObject(): Phaser.GameObjects.Container {
    return this.physicsContainer;
  }

  getSweptCollisionData(): PlayerSweptCollisionData {
    return {
      prevX: this.stepStartX,
      prevY: this.stepStartY,
      currX: this.body.center.x,
      currY: this.body.center.y,
      collectionHalfWidth: PLAYER_COLLISION_BODY.width / 2,
      collectionHalfHeight: PLAYER_COLLISION_BODY.height / 2,
      hurtboxHalfWidth: PLAYER_SHARK_HURTBOX.width / 2,
      hurtboxHalfHeight: PLAYER_SHARK_HURTBOX.height / 2,
    };
  }

  reset(startActive = false): void {
    const previousState = this.state;
    const previousFacing = this.facing;

    this.alive = true;
    this.suspended = !startActive;
    this.isDashing = false;
    this.dashRemainingMs = 0;
    this.cooldownRemainingMs = 0;
    this.savedVelocityX = 0;
    this.savedVelocityY = 0;
    this.savedAllowGravity = true;
    this.facing = this.config.initialFacing;
    this.visualFacing = this.config.initialFacing;
    this.dashDirection = this.config.initialFacing;
    this.state = 'IDLE';
    this.stepStartX = this.spawnX;
    this.stepStartY = this.spawnY;

    this.visualSprite.setAlpha(1);
    this.physicsContainer.setPosition(this.spawnX, this.spawnY);
    this.body.reset(this.spawnX, this.spawnY);
    this.body.setSize(
      PLAYER_COLLISION_BODY.width,
      PLAYER_COLLISION_BODY.height,
      false,
    );
    this.body.setGravityY(this.config.gravity);
    this.body.setAllowGravity(startActive);
    this.body.setVelocity(0, 0);

    this.applyVisualTransform(this.state, this.facing);
    this.syncVisualBounds();

    const snapshot = this.getSnapshot();

    if (previousFacing !== this.facing) {
      this.eventBus.emit('player:facingChanged', {
        previous: previousFacing,
        current: this.facing,
        snapshot,
      });
    }

    if (previousState !== this.state) {
      this.eventBus.emit('player:stateChanged', {
        previous: previousState,
        current: this.state,
        snapshot,
      });
    }

    this.eventBus.emit('player:dashCooldownChanged', snapshot.dash);
    this.eventBus.emit('player:reset', snapshot);
    this.eventBus.emit('player:snapshot', snapshot);
  }

  getState(): PlayerState {
    return this.state;
  }

  getFacing(): FacingDirection {
    return this.facing;
  }

  getDashStatus(): DashStatus {
    return {
      isDashing: this.isDashing,
      canDash:
        this.alive &&
        !this.suspended &&
        !this.isDashing &&
        this.cooldownRemainingMs <= 0,
      cooldownRemainingMs: Math.ceil(this.cooldownRemainingMs),
      cooldownTotalMs: this.config.dashCooldownMs,
      dashRemainingMs: Math.ceil(this.dashRemainingMs),
    };
  }

  getSnapshot(): PlayerSnapshot {
    return {
      state: this.state,
      facing: this.facing,
      isAlive: this.alive,
      position: {
        x: Math.round(this.physicsContainer.x * 100) / 100,
        y: Math.round(this.physicsContainer.y * 100) / 100,
      },
      velocity: {
        x: Math.round(this.body.velocity.x * 100) / 100,
        y: Math.round(this.body.velocity.y * 100) / 100,
      },
      dash: this.getDashStatus(),
    };
  }

  destroy(): void {
    this.physicsContainer.destroy(true);
  }

  private startDash(): void {
    this.isDashing = true;
    this.dashDirection = this.facing;
    this.dashRemainingMs = this.config.dashDurationMs;
    this.cooldownRemainingMs = this.config.dashCooldownMs;

    const dirSign = this.dashDirection === 'right' ? 1 : -1;
    this.body.setAllowGravity(false);
    this.body.setVelocity(dirSign * this.config.dashSpeed, 0);
  }

  private endDash(horizontalAxis: -1 | 0 | 1): void {
    this.isDashing = false;
    this.dashRemainingMs = 0;

    this.body.setAllowGravity(true);
    this.body.setVelocity(horizontalAxis * this.config.horizontalSpeed, 0);
  }

  private applyVisualTransform(
    state: PlayerState,
    facing: FacingDirection,
  ): void {
    const transform = getSpriteVisualTransform(state, facing);
    this.activeTransform = transform;
    this.visualSprite.setTexture(transform.textureKey);
    this.visualSprite.setOrigin(transform.originX, transform.originY);
    this.visualSprite.setScale(transform.scale);
    this.visualSprite.setPosition(transform.offsetX, transform.offsetY);
    this.visualSprite.setFlipX(transform.flipX);
    this.visualSprite.setRotation(transform.rotationRad);
  }
}
