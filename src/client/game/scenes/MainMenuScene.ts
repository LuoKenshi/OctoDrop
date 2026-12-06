import Phaser from 'phaser';
import type { ReefProgressSnapshot } from '../../../shared/api';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  RENDER_SCALE,
  SCENE_KEYS,
} from '../config/constants';
import { ASSET_KEYS } from '../config/movementConfig';
import { startBackgroundGameplayPreload } from '../core/AssetPreloader';
import {
  drawButton,
  drawPanel,
  enamel,
  reefFont,
  TEXT_RESOLUTION,
  type Enamel,
} from '../ui/ReefStyle';
import { onTouchLayout } from '../ui/TouchLayout';

export interface MainMenuSceneDependencies {
  readonly onPlayRequested: () => void | Promise<void>;
  readonly onTutorialRequested: () => void;
  readonly onLeaderboardsRequested: () => void;
  readonly getReefProgress: () => ReefProgressSnapshot | null;
}

/**
 * Clean Octo Drop main menu over background.webp with crisp title artwork,
 * compact Today's Reef community progress pill, and PLAY / TUTORIAL / LEADERBOARDS buttons.
 */
export class MainMenuScene extends Phaser.Scene {
  private readonly onPlayRequested: () => void | Promise<void>;
  private readonly onTutorialRequested: () => void;
  private readonly onLeaderboardsRequested: () => void;
  private readonly getReefProgress: () => ReefProgressSnapshot | null;
  private cleanupListeners: Array<() => void> = [];
  private navigating = false;

  private reefPercentText: Phaser.GameObjects.Text | null = null;
  private reefCountText: Phaser.GameObjects.Text | null = null;
  private reefFillBar: Phaser.GameObjects.Graphics | null = null;
  private reefTrackWidth = 172;
  private statusText: Phaser.GameObjects.Text | null = null;

  constructor({
    onPlayRequested,
    onTutorialRequested,
    onLeaderboardsRequested,
    getReefProgress,
  }: MainMenuSceneDependencies) {
    super({ key: SCENE_KEYS.MAIN_MENU });
    this.onPlayRequested = onPlayRequested;
    this.onTutorialRequested = onTutorialRequested;
    this.onLeaderboardsRequested = onLeaderboardsRequested;
    this.getReefProgress = getReefProgress;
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
      .setOrigin(0.536, 0.513)
      .setDepth(2);

    this.createReefWidget();

    this.statusText = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT - 12, '', {
        fontFamily: reefFont,
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#a8e6ff',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION)
      .setDepth(4);

    const buttons = [
      this.createMenuButton('PLAY', '18px', enamel.honey, () =>
        this.handlePlayClick(),
      ),
      this.createMenuButton('TUTORIAL', '15px', enamel.lagoon, () =>
        this.onTutorialRequested(),
      ),
      this.createMenuButton('LEADERBOARDS', '15px', enamel.deep, () =>
        this.onLeaderboardsRequested(),
      ),
    ];

    onTouchLayout(titleImage, (minimum) => {
      const { width, height } = this.scale.parentSize;
      const portrait = minimum > 0 && height > width;
      const scale = portrait
        ? Phaser.Math.Clamp(minimum / 64, 1, 1.82)
        : Phaser.Math.Clamp(minimum / 48, 1, 1.25);
      const visibleHeight = 48 * scale;
      const touchHeight = portrait
        ? Math.max(visibleHeight, Math.min(90, (minimum * 40) / 44))
        : Math.max(visibleHeight, Math.min(64, minimum));
      const spacing = touchHeight + (portrait ? 2 : 9);
      const bottom = GAME_HEIGHT - (portrait ? 16 : 20);
      const firstY = bottom - touchHeight / 2 - 2 * spacing;

      buttons.forEach(({ container, hitArea, text }, index) => {
        container.setY(firstY + index * spacing).setScale(scale);
        text.setScale(portrait ? 1.25 : 1);
        const localHeight = touchHeight / scale;
        hitArea.setTo(
          0,
          (container.height - localHeight) / 2,
          container.width,
          localHeight,
        );
      });

      const titleSpace = firstY - touchHeight / 2;
      titleImage.setY(titleSpace / 2);
      // Avoid upscaling the 325x153 title artwork above 1.0x logical width on PC.
      const maxTitleWidth = portrait ? 360 : 325;
      titleImage.setScale(
        Math.min(
          maxTitleWidth / titleImage.width,
          (titleSpace - 8) / titleImage.height,
        ),
      );
    });

    this.refreshReefProgress(this.getReefProgress());

    // Progressively preload remaining gameplay artwork while user is on the menu.
    const cancelPreload = startBackgroundGameplayPreload(this);
    this.cleanupListeners.push(cancelPreload);
    this.bindResize();
  }

  refreshReefProgress(reef: ReefProgressSnapshot | null): void {
    if (
      !this.reefPercentText?.scene ||
      !this.reefCountText?.scene ||
      !this.reefFillBar?.scene
    ) {
      return;
    }

    if (!reef) {
      this.reefPercentText.setText('--%');
      this.reefCountText.setText('Connecting...');
      this.drawReefFill(0);
      return;
    }

    const pctLabel =
      reef.percentComplete % 1 === 0
        ? `${reef.percentComplete.toFixed(0)}%`
        : `${reef.percentComplete.toFixed(1)}%`;
    this.reefPercentText.setText(reef.goalReached ? `100% ★` : pctLabel);
    this.reefPercentText.setColor(reef.goalReached ? '#6ff7c6' : '#ffda89');
    this.reefCountText.setText(
      `${reef.totalTrashCleared} / ${reef.targetTrash} trash`,
    );
    this.drawReefFill(reef.percentComplete / 100);
  }

  setNavigationBusy(busy: boolean, statusMessage = ''): void {
    this.navigating = busy;
    if (this.statusText?.scene) {
      this.statusText.setText(statusMessage);
    }
  }

  private handlePlayClick(): void {
    this.setNavigationBusy(true, 'Preparing Daily Challenge...');
    const outcome = this.onPlayRequested();
    if (outcome instanceof Promise) {
      void outcome.catch(() => {
        if (this.statusText?.scene) {
          this.setNavigationBusy(false, '');
        }
      });
    }
  }

  private createReefWidget(): void {
    const panelWidth = 196;
    const panelHeight = 58;
    const container = this.add
      .container(GAME_WIDTH - panelWidth / 2 - 14, panelHeight / 2 + 14)
      .setDepth(3);

    const bg = this.add.graphics();
    drawPanel(bg, panelWidth, panelHeight, 0x4be3ac);

    const title = this.add
      .text(-panelWidth / 2 + 12, -17, "TODAY'S REEF", {
        fontFamily: reefFont,
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#a8e6ff',
      })
      .setOrigin(0, 0.5)
      .setResolution(TEXT_RESOLUTION);

    this.reefPercentText = this.add
      .text(panelWidth / 2 - 12, -17, '--%', {
        fontFamily: reefFont,
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#ffda89',
      })
      .setOrigin(1, 0.5)
      .setResolution(TEXT_RESOLUTION);

    const track = this.add.graphics();
    track
      .fillStyle(0x041521, 0.92)
      .fillRoundedRect(-this.reefTrackWidth / 2, -3, this.reefTrackWidth, 9, 4.5);
    track
      .lineStyle(1, 0x4a7b8c, 0.9)
      .strokeRoundedRect(-this.reefTrackWidth / 2, -3, this.reefTrackWidth, 9, 4.5);

    this.reefFillBar = this.add.graphics();

    this.reefCountText = this.add
      .text(0, 16, 'Loading...', {
        fontFamily: reefFont,
        fontSize: '11px',
        color: '#d4f3f8',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    container.add([
      bg,
      title,
      this.reefPercentText,
      track,
      this.reefFillBar,
      this.reefCountText,
    ]);
  }

  private drawReefFill(ratio: number): void {
    if (!this.reefFillBar) {
      return;
    }
    this.reefFillBar.clear();
    const clamped = Math.max(0, Math.min(1, ratio));
    if (clamped <= 0) {
      return;
    }
    const width = Math.max(6, (this.reefTrackWidth - 2) * clamped);
    this.reefFillBar
      .fillStyle(clamped >= 1 ? 0x6ff7c6 : 0xffc55e, 1)
      .fillRoundedRect(-this.reefTrackWidth / 2 + 1, -2, width, 7, 3.5);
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
      const ink = Phaser.Display.Color.HexStringToColor(tone.ink).color;
      bg.lineStyle(2, ink);
      bg.fillStyle(ink);
      if (label === 'PLAY') {
        bg.fillTriangle(-87, -8, -87, 8, -74, 0);
      } else if (label === 'TUTORIAL') {
        bg.strokeRoundedRect(-91, -7, 18, 14, 2);
        bg.lineBetween(-82, -7, -82, 7);
      } else {
        bg.fillRect(-91, 0, 4, 7)
          .fillRect(-85, -7, 4, 14)
          .fillRect(-79, -3, 4, 10);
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
      .setResolution(TEXT_RESOLUTION);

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
    this.reefPercentText = null;
    this.reefCountText = null;
    this.reefFillBar = null;
    this.statusText = null;
    for (const cleanup of this.cleanupListeners) {
      cleanup();
    }
    this.cleanupListeners = [];
  }
}
