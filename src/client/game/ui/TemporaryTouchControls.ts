import { drawButton, enamel, PALETTE, reefFont, TEXT_RESOLUTION } from './ReefStyle';
import { onTouchLayout } from './TouchLayout';
import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/constants';
import { MOVEMENT_CONFIG } from '../config/movementConfig';
import type {
  DashStatus,
  GameplayEvents,
  HorizontalDirection,
} from '../contracts/playerTypes';
import type { TypedEventBus } from '../core/EventBus';
import type { InputController } from '../input/InputController';

export interface TemporaryTouchControlsOptions {
  readonly scene: Phaser.Scene;
  readonly inputController: InputController;
  readonly eventBus: TypedEventBus<GameplayEvents>;
  readonly initiallyActive?: boolean;
  readonly initiallyVisible?: boolean;
  readonly onControlActivated?: (wasTouch: boolean) => void;
}

const DIRECTION_RADIUS = 39;
const DASH_WIDTH = 124;
const DASH_HEIGHT = 68;

/**
 * Temporary in-Phaser multitouch controls using pure geometric vector arrows
 * and origin-aligned Phaser hitAreas matching each visible button exactly.
 */
export class TemporaryTouchControls {
  private readonly scene: Phaser.Scene;
  private readonly inputController: InputController;
  private readonly root: Phaser.GameObjects.Container;

  private readonly leftPointers = new Set<number>();
  private readonly rightPointers = new Set<number>();
  private readonly dashPointers = new Set<number>();

  private readonly leftBtnContainer: Phaser.GameObjects.Container;
  private readonly rightBtnContainer: Phaser.GameObjects.Container;
  private readonly leftCircle: Phaser.GameObjects.Arc;
  private readonly rightCircle: Phaser.GameObjects.Arc;
  private readonly leftArrowGraphic: Phaser.GameObjects.Graphics;
  private readonly rightArrowGraphic: Phaser.GameObjects.Graphics;
  private readonly dashContainer: Phaser.GameObjects.Container;
  private readonly dashBg: Phaser.GameObjects.Graphics;
  private readonly dashLabel: Phaser.GameObjects.Text;

  private readonly cleanups: Array<() => void> = [];
  private controlsEnabled: boolean;
  private controlsVisible: boolean;
  private currentDashStatus: DashStatus = {
    isDashing: false,
    canDash: true,
    cooldownRemainingMs: 0,
    cooldownTotalMs: MOVEMENT_CONFIG.dashCooldownMs,
    dashRemainingMs: 0,
  };

  constructor({
    scene,
    inputController,
    eventBus,
    initiallyActive = false,
    initiallyVisible = true,
    onControlActivated,
  }: TemporaryTouchControlsOptions) {
    this.scene = scene;
    this.inputController = inputController;
    this.controlsEnabled = initiallyActive;
    this.controlsVisible = initiallyVisible;

    this.root = scene.add
      .container(0, 0)
      .setDepth(100)
      .setAlpha(initiallyActive ? 1 : 0.45)
      .setVisible(initiallyVisible);

    const buttonY = GAME_HEIGHT - 48;
    const leftX = 52;
    const rightX = 138;
    const dashX = GAME_WIDTH - 76;

    this.leftBtnContainer = scene.add.container(leftX, buttonY);
    this.leftCircle = scene.add
      .circle(0, 0, DIRECTION_RADIUS, 0x103749, 0.86)
      .setStrokeStyle(2.5, 0x8ad7cc, 0.9);
    this.leftArrowGraphic = scene.add.graphics();
    this.drawGeometricArrow(this.leftArrowGraphic, 'left', false);
    this.leftBtnContainer.add([this.leftCircle, this.leftArrowGraphic]);
    this.leftBtnContainer.setSize(DIRECTION_RADIUS * 2, DIRECTION_RADIUS * 2);
    this.leftBtnContainer.setInteractive({
      hitArea: new Phaser.Geom.Circle(
        DIRECTION_RADIUS,
        DIRECTION_RADIUS,
        DIRECTION_RADIUS + 4,
      ),
      hitAreaCallback: Phaser.Geom.Circle.Contains,
      useHandCursor: true,
    });

    this.rightBtnContainer = scene.add.container(rightX, buttonY);
    this.rightCircle = scene.add
      .circle(0, 0, DIRECTION_RADIUS, 0x103749, 0.86)
      .setStrokeStyle(2.5, 0x8ad7cc, 0.9);
    this.rightArrowGraphic = scene.add.graphics();
    this.drawGeometricArrow(this.rightArrowGraphic, 'right', false);
    this.rightBtnContainer.add([this.rightCircle, this.rightArrowGraphic]);
    this.rightBtnContainer.setSize(DIRECTION_RADIUS * 2, DIRECTION_RADIUS * 2);
    this.rightBtnContainer.setInteractive({
      hitArea: new Phaser.Geom.Circle(
        DIRECTION_RADIUS,
        DIRECTION_RADIUS,
        DIRECTION_RADIUS + 4,
      ),
      hitAreaCallback: Phaser.Geom.Circle.Contains,
      useHandCursor: true,
    });

    this.dashContainer = scene.add.container(dashX, buttonY);
    this.dashBg = scene.add.graphics();
    this.dashLabel = scene.add
      .text(0, 0, 'DASH', {
        fontFamily: reefFont,
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: PALETTE.navyHex,
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);
    this.dashContainer.add([this.dashBg, this.dashLabel]);
    this.dashContainer.setSize(DASH_WIDTH, DASH_HEIGHT);
    this.dashContainer.setInteractive({
      hitArea: new Phaser.Geom.Rectangle(
        -2,
        -2,
        DASH_WIDTH + 4,
        DASH_HEIGHT + 4,
      ),
      hitAreaCallback: Phaser.Geom.Rectangle.Contains,
      useHandCursor: true,
    });

    this.root.add([
      this.leftBtnContainer,
      this.rightBtnContainer,
      this.dashContainer,
    ]);

    onTouchLayout(this.root, (minimum, bounds) => {
      const inset = scene.game.canvas.parentElement?.hasAttribute('data-expanded') ? 6 : 0;
      const directionScale = Math.max(1, minimum * 1.06 / (2 * DIRECTION_RADIUS));
      const radius = DIRECTION_RADIUS * directionScale;
      const dashScale = Math.max(1, minimum * 1.06 / DASH_HEIGHT);
      this.leftBtnContainer.setScale(directionScale).setPosition(bounds.left + 16 + radius, bounds.bottom - 12 + inset - radius);
      this.rightBtnContainer.setScale(directionScale).setPosition(bounds.left + 30 + 3 * radius, bounds.bottom - 12 + inset - radius);
      this.dashContainer.setScale(dashScale).setPosition(bounds.right - 18 - DASH_WIDTH * dashScale / 2, bounds.bottom - 16 + inset - DASH_HEIGHT * dashScale / 2);
    });

    this.drawDashButton(false);
    this.syncButtonHitboxes();

    this.leftBtnContainer.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (
        pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData,
      ) => {
        event.stopPropagation();
        if (!this.controlsEnabled) {
          return;
        }
        onControlActivated?.(pointer.wasTouch);
        this.pressDirection('left', pointer.id);
      },
    );

    this.rightBtnContainer.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (
        pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData,
      ) => {
        event.stopPropagation();
        if (!this.controlsEnabled) {
          return;
        }
        onControlActivated?.(pointer.wasTouch);
        this.pressDirection('right', pointer.id);
      },
    );

    this.dashContainer.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (
        pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData,
      ) => {
        event.stopPropagation();
        if (!this.controlsEnabled) {
          return;
        }
        onControlActivated?.(pointer.wasTouch);
        this.dashPointers.add(pointer.id);
        this.drawDashButton(true);
        this.inputController.queueDash();
      },
    );

    const onGlobalPointerUp = (pointer: Phaser.Input.Pointer) => {
      this.releasePointer(pointer.id);
    };

    const onGameOut = () => {
      this.releaseAll();
    };

    const onWindowBlur = () => {
      this.releaseAll();
    };

    const onWindowPointerCancel = () => {
      this.releaseAll();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        this.releaseAll();
      }
    };

    this.scene.input.on(Phaser.Input.Events.POINTER_UP, onGlobalPointerUp);
    this.scene.input.on(
      Phaser.Input.Events.POINTER_UP_OUTSIDE,
      onGlobalPointerUp,
    );
    this.scene.input.on(Phaser.Input.Events.GAME_OUT, onGameOut);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('pointercancel', onWindowPointerCancel);
    document.addEventListener('visibilitychange', onVisibilityChange);

    const unsubCooldown = eventBus.on(
      'player:dashCooldownChanged',
      (status) => {
        this.currentDashStatus = status;
        this.drawDashButton(this.dashPointers.size > 0);
      },
    );

    const setEnabled = (enabled: boolean) => {
      this.controlsEnabled = enabled;
      this.root.setAlpha(enabled ? 1 : 0.45);
      if (!enabled) {
        this.releaseAll();
      }
      this.drawDashButton(false);
    this.syncButtonHitboxes();
    };

    const unsubStarted = eventBus.on('session:started', () => setEnabled(true));
    const unsubResumed = eventBus.on('session:resumed', () => setEnabled(true));
    const unsubPaused = eventBus.on('session:paused', () => setEnabled(false));
    const unsubEnded = eventBus.on('session:ended', () => setEnabled(false));
    const unsubReset = eventBus.on('session:reset', (payload) => {
      this.currentDashStatus = payload.player.dash;
      setEnabled(payload.session.isActive);
    });

    this.cleanups.push(() => {
      this.scene?.input?.off(Phaser.Input.Events.POINTER_UP, onGlobalPointerUp);
      this.scene?.input?.off(
        Phaser.Input.Events.POINTER_UP_OUTSIDE,
        onGlobalPointerUp,
      );
      this.scene?.input?.off(Phaser.Input.Events.GAME_OUT, onGameOut);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('pointercancel', onWindowPointerCancel);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      unsubCooldown();
      unsubStarted();
      unsubResumed();
      unsubPaused();
      unsubEnded();
      unsubReset();
    });
  }

  private drawGeometricArrow(
    graphics: Phaser.GameObjects.Graphics,
    direction: HorizontalDirection,
    pressed: boolean,
  ): void {
    graphics.clear();
    graphics.fillStyle(pressed ? 0xffffff : 0xf3fbff, 1);

    if (direction === 'left') {
      graphics.fillTriangle(-11, 0, 7, -12, 7, 12);
    } else {
      graphics.fillTriangle(11, 0, -7, -12, -7, 12);
    }
  }

  private pressDirection(
    direction: HorizontalDirection,
    pointerId: number,
  ): void {
    const set = direction === 'left' ? this.leftPointers : this.rightPointers;
    set.add(pointerId);
    this.updateDirectionVisual(direction, true);
    this.inputController.setExternalHorizontal(direction, true);
  }

  private releasePointer(pointerId: number): void {
    if (this.leftPointers.delete(pointerId) && this.leftPointers.size === 0) {
      this.updateDirectionVisual('left', false);
      this.inputController.setExternalHorizontal('left', false);
    }
    if (this.rightPointers.delete(pointerId) && this.rightPointers.size === 0) {
      this.updateDirectionVisual('right', false);
      this.inputController.setExternalHorizontal('right', false);
    }
    if (this.dashPointers.delete(pointerId) && this.dashPointers.size === 0) {
      this.drawDashButton(false);
    this.syncButtonHitboxes();
    }
  }

  private releaseAll(): void {
    this.leftPointers.clear();
    this.rightPointers.clear();
    this.dashPointers.clear();
    this.updateDirectionVisual('left', false);
    this.updateDirectionVisual('right', false);
    this.drawDashButton(false);
    this.syncButtonHitboxes();
    this.inputController.setExternalHorizontal('left', false);
    this.inputController.setExternalHorizontal('right', false);
  }

  private updateDirectionVisual(
    direction: HorizontalDirection,
    pressed: boolean,
  ): void {
    const circle = direction === 'left' ? this.leftCircle : this.rightCircle;
    const arrow =
      direction === 'left' ? this.leftArrowGraphic : this.rightArrowGraphic;
    const scale = pressed ? 0.93 : 1;

    if (pressed) {
      circle.setFillStyle(0x2298c6, 0.88);
      circle.setStrokeStyle(2.5, 0xffffff, 1);
    } else {
      circle.setFillStyle(0x103749, 0.86);
      circle.setStrokeStyle(2.5, 0x8ad7cc, 0.9);
    }
    circle.setScale(scale);
    arrow.setScale(scale);
    this.drawGeometricArrow(arrow, direction, pressed);
  }

  private drawDashButton(pressed: boolean): void {
    const { isDashing, canDash, cooldownRemainingMs } = this.currentDashStatus;
    drawButton(this.dashBg, DASH_WIDTH, DASH_HEIGHT, enamel.lagoon, pressed || isDashing);
    this.dashBg.setAlpha(canDash || isDashing ? 0.92 : 0.58);

    const visualScale = pressed ? 0.94 : 1;
    this.dashBg.setScale(visualScale);
    this.dashLabel.setScale(visualScale);

    if (isDashing) {
      this.dashLabel.setText('DASH!');
      this.dashLabel.setAlpha(1);
    } else if (canDash || !this.controlsEnabled) {
      this.dashLabel.setText('DASH');
      this.dashLabel.setAlpha(1);
    } else {
      this.dashLabel.setText(`${(cooldownRemainingMs / 1000).toFixed(1)}s`);
      this.dashLabel.setAlpha(0.8);
    }
  }

  isControlsVisible(): boolean {
    return this.controlsVisible;
  }

  setControlsVisible(visible: boolean): void {
    if (this.controlsVisible === visible) {
      return;
    }
    this.controlsVisible = visible;
    this.root.setVisible(visible);
    if (!visible) {
      this.releaseAll();
    }
    this.syncButtonHitboxes();
  }

  private syncButtonHitboxes(): void {
    const enabled = this.controlsVisible;
    for (const button of [
      this.leftBtnContainer,
      this.rightBtnContainer,
      this.dashContainer,
    ]) {
      if (button.input) {
        button.input.enabled = enabled;
      }
    }
  }

  destroy(): void {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.root.destroy(true);
  }
}
