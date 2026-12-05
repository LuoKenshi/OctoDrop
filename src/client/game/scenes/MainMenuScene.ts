import { drawButton, enamel, reefFont, type Enamel } from '../ui/ReefStyle';
import { onTouchLayout } from '../ui/TouchLayout';
import Phaser from 'phaser';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  RENDER_SCALE,
  SCENE_KEYS,
} from '../config/constants';
import { ASSET_KEYS } from '../config/movementConfig';

export interface MainMenuSceneDependencies {
  readonly onPlayRequested: () => void;
  readonly onTutorialRequested: () => void;
  readonly onLeaderboardsRequested: () => void;
}

/**
 * Clean Octo Drop main menu over background.webp with title artwork and
 * PLAY, TUTORIAL, and LEADERBOARDS navigation buttons.
 */
export class MainMenuScene extends Phaser.Scene {
  private readonly onPlayRequested: () => void;
  private readonly onTutorialRequested: () => void;
  private readonly onLeaderboardsRequested: () => void;
  private cleanupListeners: Array<() => void> = [];
  private navigating = false;

  constructor({
    onPlayRequested,
    onTutorialRequested,
    onLeaderboardsRequested,
  }: MainMenuSceneDependencies) {
    super({ key: SCENE_KEYS.MAIN_MENU });
    this.onPlayRequested = onPlayRequested;
    this.onTutorialRequested = onTutorialRequested;
    this.onLeaderboardsRequested = onLeaderboardsRequested;
  }

  create(): void {
    this.navigating = false;
    this.cleanupListeners = [];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.teardown, this);
    this.cameras.main.setOrigin(0, 0).setZoom(RENDER_SCALE);

    this.add
      .image(GAME_WIDTH / 2, GAME_HEIGHT / 2, ASSET_KEYS.BACKGROUND_MENU)
      .setOrigin(0.5, 0.5)
      .setDisplaySize(GAME_WIDTH, GAME_HEIGHT)
      .setDepth(0);

    // Subtle dark scrim for crisp readability across mobile & desktop viewports.
    this.add
      .rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT / 2,
        GAME_WIDTH,
        GAME_HEIGHT,
        0x04131f,
        0.21,
      )
      .setDepth(1);

    const titleImage = this.add
      .image(GAME_WIDTH / 2, 102, ASSET_KEYS.UI_TITLE)
      .setOrigin(0.5, 0.5)
      .setDepth(2);

    // The source artwork has a transparent left gutter. Center the painted logo.
    titleImage.setOrigin(0.536, 0.513);
    const buttons = [
      this.createMenuButton('PLAY', '18px', enamel.honey, this.onPlayRequested),
      this.createMenuButton('TUTORIAL', '15px', enamel.lagoon, this.onTutorialRequested),
      this.createMenuButton('LEADERBOARDS', '15px', enamel.deep, this.onLeaderboardsRequested),
    ];

    onTouchLayout(titleImage, (minimum) => {
      // The scale parent already uses swapped dimensions in manual landscape.
      const { width, height } = this.scale.parentSize;
      const portrait = minimum > 0 && height > width;
      const scale = portrait
        ? Phaser.Math.Clamp(minimum / 64, 1, 1.82)
        : Phaser.Math.Clamp(minimum / 48, 1, 1.25);
      const visibleHeight = 48 * scale;
      const touchHeight = portrait
        ? Math.max(visibleHeight, Math.min(90, minimum * 40 / 44))
        : Math.max(visibleHeight, Math.min(64, minimum));
      const spacing = touchHeight + (portrait ? 2 : 9);
      const bottom = GAME_HEIGHT - (portrait ? 4 : 19);
      const firstY = bottom - touchHeight / 2 - 2 * spacing;

      buttons.forEach(({ container, hitArea, text }, index) => {
        container.setY(firstY + index * spacing).setScale(scale);
        text.setScale(portrait ? 1.25 : 1);
        const localHeight = touchHeight / scale;
        hitArea.setTo(0, (container.height - localHeight) / 2, container.width, localHeight);
      });

      const titleSpace = firstY - touchHeight / 2;
      titleImage.setY(titleSpace / 2);
      titleImage.setScale(Math.min(392 / titleImage.width, (titleSpace - 8) / titleImage.height));
    });
    this.bindResize();
  }

  private createMenuButton(
    label: string,
    fontSize: string,
    tone: Enamel,
    onClick: () => void,
  ) {
    const width = 224;
    const height = 48;
    const container = this.add.container(GAME_WIDTH / 2, 0).setDepth(3);
    const bg = this.add.graphics();

    const draw = (hovered: boolean): void => {
      drawButton(bg, width, height, tone, hovered);
      // Small geometric action marks share the label's ink.
      const ink = Phaser.Display.Color.HexStringToColor(tone.ink).color;
      bg.lineStyle(2, ink);
      bg.fillStyle(ink);
      if (label === 'PLAY') {
        bg.fillTriangle(-87, -8, -87, 8, -74, 0);
      } else if (label === 'TUTORIAL') {
        bg.strokeRoundedRect(-91, -7, 18, 14, 2);
        bg.lineBetween(-82, -7, -82, 7);
      } else {
        bg.fillRect(-91, 0, 4, 7).fillRect(-85, -7, 4, 14).fillRect(-79, -3, 4, 10);
      }
    };
    draw(false);

    const text = this.add
      .text(8, -1, label, {
        fontFamily: reefFont,
        fontSize,
        fontStyle: 'bold',
        color: tone.ink,
      })
      .setOrigin(0.5)
      .setResolution(RENDER_SCALE);

    container.add([bg, text]);
    container.setSize(width, height);
    const hitArea = new Phaser.Geom.Rectangle(0, 0, width, height);
    container.setInteractive({
      hitArea,
      hitAreaCallback: Phaser.Geom.Rectangle.Contains,
      useHandCursor: true,
    });

    container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => {
      draw(true);
    });
    container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
      draw(false);
    });
    container.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (
        _pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData,
      ) => {
        event.stopPropagation();
        if (this.navigating) {
          return;
        }
        this.navigating = true;
        onClick();
      },
    );

    return { container, hitArea, text };
  }

  private bindResize(): void {
    const refreshScale = (): void => {
      if (this.sys) {
        this.scale.refresh();
      }
    };
    window.addEventListener('resize', refreshScale);
    window.visualViewport?.addEventListener('resize', refreshScale);
    this.cleanupListeners.push(() => {
      window.removeEventListener('resize', refreshScale);
      window.visualViewport?.removeEventListener('resize', refreshScale);
    });
  }

  private teardown(): void {
    this.events.off(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);
    this.events.off(Phaser.Scenes.Events.DESTROY, this.teardown, this);
    for (const cleanup of this.cleanupListeners) {
      cleanup();
    }
    this.cleanupListeners = [];
  }
}
