import Phaser from 'phaser';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  RENDER_SCALE,
  SCENE_KEYS,
} from '../config/constants';
import { ASSET_KEYS } from '../config/movementConfig';
import type { LeaderboardProvider } from '../contracts/attemptPolicy';
import {
  createStrokedText,
  drawButton,
  drawPanel,
  enamel,
  PALETTE,
  reefFont,
} from '../ui/ReefStyle';
import { configureTouchButton, onTouchLayout } from '../ui/TouchLayout';

export interface LeaderboardSceneDependencies {
  readonly getDailySeed: () => string;
  readonly leaderboardProvider: LeaderboardProvider;
  readonly onBackRequested: () => void;
}

export class LeaderboardScene extends Phaser.Scene {
  private readonly getDailySeed: () => string;
  private readonly leaderboardProvider: LeaderboardProvider;
  private readonly onBackRequested: () => void;
  private cleanupListeners: Array<() => void> = [];
  private disposed = false;
  private navigating = false;

  constructor({
    getDailySeed,
    leaderboardProvider,
    onBackRequested,
  }: LeaderboardSceneDependencies) {
    super({ key: SCENE_KEYS.LEADERBOARDS });
    this.getDailySeed = getDailySeed;
    this.leaderboardProvider = leaderboardProvider;
    this.onBackRequested = onBackRequested;
  }

  create(): void {
    this.disposed = false;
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
        0.45,
      )
      .setDepth(1);

    const panelWidth = 490;
    const panelHeight = 276;
    const panel = this.add.container(GAME_WIDTH / 2, GAME_HEIGHT / 2).setDepth(2);

    onTouchLayout(panel, (minimum) =>
      panel.setScale(Math.max(1, Math.min(1.22, minimum / 64))),
    );
    const bg = this.add.graphics();
    drawPanel(bg, panelWidth, panelHeight);

    const heading = createStrokedText(
      this,
      0,
      -96,
      'DAILY LEADERBOARDS',
      '28px',
      PALETTE.whiteHex,
      5,
    ).setOrigin(0.5);

    const bodyText = this.add
      .text(0, -10, 'Loading daily rankings...', {
        fontFamily: reefFont,
        fontSize: '18px',
        color: PALETTE.whiteHex,
        stroke: PALETTE.navyHex,
        strokeThickness: 3,
        align: 'center',
        lineSpacing: 8,
        wordWrap: { width: panelWidth - 56 },
      })
      .setOrigin(0.5)
      .setResolution(RENDER_SCALE);

    const backButton = this.createBackButton(0, 92);
    panel.add([bg, heading, bodyText, backButton]);

    void this.loadLeaderboard(bodyText);

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.code === 'Escape' || event.code === 'Backspace') {
        this.onBackRequested();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const refreshScale = (): void => {
      if (this.sys) {
        this.scale.refresh();
      }
    };
    window.addEventListener('resize', refreshScale);
    window.visualViewport?.addEventListener('resize', refreshScale);

    this.cleanupListeners.push(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', refreshScale);
      window.visualViewport?.removeEventListener('resize', refreshScale);
    });
  }

  private async loadLeaderboard(
    bodyText: Phaser.GameObjects.Text,
  ): Promise<void> {
    try {
      const snapshot = await this.leaderboardProvider.fetchDailyLeaderboard(
        this.getDailySeed(),
      );
      if (this.disposed || !bodyText.scene) {
        return;
      }

      if (!snapshot.available || snapshot.entries.length === 0) {
        bodyText.setText(snapshot.statusMessage);
        return;
      }

      const lines = snapshot.entries
        .slice(0, 5)
        .map(
          (entry) =>
            `#${entry.rank}  u/${entry.username} : ${entry.score} pts`,
        );
      bodyText.setText(lines.join('\n'));
    } catch {
      if (!this.disposed && bodyText.scene) {
        bodyText.setText(
          'Daily rankings are not available yet.\nCheck back once daily leaderboards go live!',
        );
      }
    }
  }

  private createBackButton(x: number, y: number): Phaser.GameObjects.Container {
    const width = 160;
    const height = 46;
    const container = this.add.container(x, y);
    const bg = this.add.graphics();
    drawButton(bg, width, height, enamel.honey);

    const text = createStrokedText(
      this,
      0,
      0,
      'BACK',
      '20px',
      PALETTE.whiteHex,
      4,
    ).setOrigin(0.5);

    container.add([bg, text]);
    configureTouchButton(container, bg, text, width, height);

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
        this.onBackRequested();
      },
    );

    return container;
  }

  private teardown(): void {
    this.events.off(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);
    this.events.off(Phaser.Scenes.Events.DESTROY, this.teardown, this);
    this.disposed = true;
    for (const cleanup of this.cleanupListeners) {
      cleanup();
    }
    this.cleanupListeners = [];
  }
}