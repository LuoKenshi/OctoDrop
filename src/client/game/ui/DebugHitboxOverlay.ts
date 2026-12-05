import Phaser from 'phaser';
import { GAME_WIDTH } from '../config/constants';
import { TRASH_EXPIRATION_CONFIG } from '../config/trashConfig';
import type { OctopusPlayer } from '../entities/OctopusPlayer';
import type { SharkManager } from '../systems/SharkManager';
import type { TrashManager } from '../systems/TrashManager';

/**
 * Optional development-only hitbox visualizer (disabled by default; toggle with `H` key).
 */
export class DebugHitboxOverlay {
  private readonly graphics: Phaser.GameObjects.Graphics;
  private enabled: boolean;

  constructor(scene: Phaser.Scene, initialEnabled = false) {
    this.enabled = initialEnabled;
    this.graphics = scene.add
      .graphics()
      .setDepth(90)
      .setVisible(initialEnabled);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.graphics.setVisible(enabled);
    if (!enabled) {
      this.graphics.clear();
    }
  }

  toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  render(
    player: OctopusPlayer | null,
    trashManager: TrashManager | null,
    sharkManager: SharkManager | null,
  ): void {
    if (!this.enabled) {
      return;
    }

    this.graphics.clear();

    // Reference trash expiration cutoff line (dev-only)
    this.graphics.lineStyle(1, 0xffaa33, 0.45);
    this.graphics.lineBetween(
      0,
      TRASH_EXPIRATION_CONFIG.baseCutoffCenterY,
      GAME_WIDTH,
      TRASH_EXPIRATION_CONFIG.baseCutoffCenterY,
    );

    if (player) {
      const swept = player.getSweptCollisionData();
      // Player collection hitbox (green)
      this.graphics.lineStyle(1.5, 0x33ff88, 0.85);
      this.graphics.strokeRect(
        swept.currX - swept.collectionHalfWidth,
        swept.currY - swept.collectionHalfHeight,
        swept.collectionHalfWidth * 2,
        swept.collectionHalfHeight * 2,
      );
      // Player tighter shark hurtbox (cyan)
      this.graphics.lineStyle(1.5, 0x33e6ff, 0.95);
      this.graphics.strokeRect(
        swept.currX - swept.hurtboxHalfWidth,
        swept.currY - swept.hurtboxHalfHeight,
        swept.hurtboxHalfWidth * 2,
        swept.hurtboxHalfHeight * 2,
      );
    }

    if (trashManager) {
      for (const item of trashManager.getActiveItems()) {
        if (!item.isCollectable()) {
          continue;
        }
        this.graphics.lineStyle(1.5, 0xffdd44, 0.85);
        this.graphics.strokeRect(
          item.getCenterX() - item.getHalfWidth(),
          item.getCenterY() - item.getHalfHeight(),
          item.getHalfWidth() * 2,
          item.getHalfHeight() * 2,
        );
      }
    }

    if (sharkManager) {
      for (const shark of sharkManager.getActiveSharks()) {
        if (!shark.isActive()) {
          continue;
        }
        this.graphics.lineStyle(1.5, 0xff4455, 0.95);
        this.graphics.strokeRect(
          shark.getCenterX() - shark.getHalfWidth(),
          shark.getCenterY() - shark.getHalfHeight(),
          shark.getHalfWidth() * 2,
          shark.getHalfHeight() * 2,
        );
      }
    }
  }

  destroy(): void {
    this.graphics.destroy();
  }
}
