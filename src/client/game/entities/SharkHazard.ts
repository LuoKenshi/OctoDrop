import Phaser from 'phaser';
import { sound } from '../SoundManager';
import { ASSET_KEYS } from '../config/movementConfig';
import { SHARK_CONFIG } from '../config/sharkConfig';
import type { SharkDirection, SharkPattern } from '../contracts/playerTypes';
import type { ScheduledSharkSpawn } from '../systems/SharkSpawnScheduler';

/**
 * Pooled shark hazard driven by exact deterministic simulation coordinates (`logicalX`, `logicalY`)
 * rather than velocity-from-stale-container feedback, eliminating vertical wave jitter while
 * keeping the invariant physics body and mouth-animated child sprite in exact sync.
 */
export class SharkHazard {
  readonly container: Phaser.GameObjects.Container;
  readonly body: Phaser.Physics.Arcade.Body;
  private readonly visualSprite: Phaser.GameObjects.Image;

  private sharkId = 0;
  private pattern: SharkPattern = 'STRAIGHT';
  private direction: SharkDirection = 'left';
  private speed = 150;
  private baseY = 180;
  private waveAmplitudePx = 0;
  private wavePeriodMs = 3000;
  private wavePhaseRad = 0;
  private spawnTimestampMs = 0;

  private logicalX = -300;
  private logicalY = -300;
  private stepStartX = -300;
  private stepStartY = -300;

  private activeState = false;
  private paused = false;
  private mouthOpen = false;
  private mouthTimerMs = 0;
  private mouthToggleIntervalMs = 280;

  constructor(
    scene: Phaser.Scene,
    group: Phaser.Physics.Arcade.Group,
  ) {
    this.visualSprite = scene.add.image(0, 0, ASSET_KEYS.SHARK_CLOSED);
    this.container = scene.add.container(-300, -300, [this.visualSprite]);
    this.container.setDepth(8);
    this.container.setSize(
      SHARK_CONFIG.collisionWidth,
      SHARK_CONFIG.collisionHeight,
    );
    this.container.setData('sharkHazard', this);

    group.add(this.container);
    this.body = this.container.body as Phaser.Physics.Arcade.Body;
    this.body.setAllowGravity(false);
    this.body.setImmovable(true);
    // SharkHazard owns exact deterministic movement directly; prevents Arcade velocity feedback lag.
    this.body.moves = false;

    this.deactivate();
  }

  activate(spawn: ScheduledSharkSpawn): void {
    this.sharkId = spawn.id;
    this.pattern = spawn.pattern;
    this.direction = spawn.direction;
    this.speed = spawn.speed;
    this.baseY = spawn.y;
    this.waveAmplitudePx = spawn.waveAmplitudePx;
    this.wavePeriodMs = spawn.wavePeriodMs;
    this.wavePhaseRad = spawn.wavePhaseRad;
    this.spawnTimestampMs = spawn.timestampMs;

    this.activeState = true;
    this.paused = false;
    this.mouthOpen = spawn.initialMouthOpen;
    this.mouthTimerMs = 0;
    this.mouthToggleIntervalMs = spawn.mouthToggleIntervalMs;

    const initialY =
      this.pattern === 'WAVE_SWIMMER'
        ? this.computeWaveY(spawn.timestampMs)
        : spawn.y;

    this.logicalX = spawn.x;
    this.logicalY = initialY;

    // Source shark sprites face LEFT; flipX=true orients the shark RIGHT.
    const facingRight = this.direction === 'right';
    const offsetX = facingRight
      ? -SHARK_CONFIG.visualOffsetFromHitboxX
      : SHARK_CONFIG.visualOffsetFromHitboxX;

    this.visualSprite.setTexture(
      this.mouthOpen ? ASSET_KEYS.SHARK_OPEN : ASSET_KEYS.SHARK_CLOSED,
    );
    this.visualSprite.setOrigin(0.5, 0.5);
    this.visualSprite.setScale(SHARK_CONFIG.displayScale);
    this.visualSprite.setFlipX(facingRight);
    this.visualSprite.setPosition(
      offsetX,
      SHARK_CONFIG.visualOffsetFromHitboxY,
    );

    this.container.setSize(
      SHARK_CONFIG.collisionWidth,
      SHARK_CONFIG.collisionHeight,
    );
    this.container.setPosition(this.logicalX, this.logicalY);
    this.container.setActive(true);
    this.container.setVisible(true);

    this.body.enable = true;
    this.body.moves = false;
    this.body.reset(this.logicalX, this.logicalY);
    this.body.setSize(
      SHARK_CONFIG.collisionWidth,
      SHARK_CONFIG.collisionHeight,
      false,
    );
    this.body.updateFromGameObject();

    this.stepStartX = this.body.center.x;
    this.stepStartY = this.body.center.y;
  }

  capturePreStepPosition(): void {
    this.stepStartX = this.body.center.x;
    this.stepStartY = this.body.center.y;
  }

  step(deltaMs: number, simulationTimeMs: number): void {
    if (!this.activeState || this.paused) {
      return;
    }

    this.mouthTimerMs += deltaMs;
    if (this.mouthTimerMs >= this.mouthToggleIntervalMs) {
      this.mouthTimerMs -= this.mouthToggleIntervalMs;
      this.mouthOpen = !this.mouthOpen;
      this.visualSprite.setTexture(
        this.mouthOpen ? ASSET_KEYS.SHARK_OPEN : ASSET_KEYS.SHARK_CLOSED,
      );
      if (!this.mouthOpen && this.logicalX >= -40 && this.logicalX <= 890) {
        sound.playSharkChomp();
      }
    }

    const deltaSec = deltaMs / 1000;
    const vx = this.direction === 'right' ? this.speed : -this.speed;
    this.logicalX += vx * deltaSec;

    if (this.pattern === 'WAVE_SWIMMER') {
      this.logicalY = this.computeWaveY(simulationTimeMs);
    }

    this.container.setPosition(this.logicalX, this.logicalY);
    this.body.updateFromGameObject();
  }

  setPaused(paused: boolean): void {
    if (!this.activeState || this.paused === paused) {
      return;
    }
    this.paused = paused;
  }

  freeze(): void {
    this.paused = true;
  }

  deactivate(): void {
    this.activeState = false;
    this.paused = false;
    this.mouthTimerMs = 0;
    this.logicalX = -300;
    this.logicalY = -300;
    this.stepStartX = -300;
    this.stepStartY = -300;
    this.body.setVelocity(0, 0);
    this.body.enable = false;
    this.container.setActive(false);
    this.container.setVisible(false);
    this.container.setPosition(-300, -300);
  }

  getId(): number {
    return this.sharkId;
  }

  getPattern(): SharkPattern {
    return this.pattern;
  }

  getDirection(): SharkDirection {
    return this.direction;
  }

  isActive(): boolean {
    return this.activeState;
  }

  getPrevCenterX(): number {
    return this.stepStartX;
  }

  getPrevCenterY(): number {
    return this.stepStartY;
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

  /**
   * Computes exact continuous sine-wave Y position at simulation time.
   * Exposed cleanly so motion smoothness can also be verified deterministically.
   */
  computeWaveY(simulationTimeMs: number): number {
    const elapsedSinceSpawn = Math.max(0, simulationTimeMs - this.spawnTimestampMs);
    const angle =
      (elapsedSinceSpawn / this.wavePeriodMs) * Math.PI * 2 +
      this.wavePhaseRad;
    return this.baseY + Math.sin(angle) * this.waveAmplitudePx;
  }
}