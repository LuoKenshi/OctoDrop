import Phaser from 'phaser';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  RENDER_SCALE,
  SCENE_KEYS,
} from '../config/constants';
import { ASSET_KEYS } from '../config/movementConfig';
import {
  createStatPill,
  createStrokedText,
  drawButton,
  enamel,
  PALETTE,
  reefFont,
  type Enamel,
} from '../ui/ReefStyle';
import { onTouchLayout } from '../ui/TouchLayout';

export interface MainMenuSceneDependencies {
  readonly onPlayRequested: () => void;
  readonly onTutorialRequested: () => void;
  readonly onLeaderboardsRequested: () => void;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function readSavedStat(key: string): number {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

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

    const bestScore = readSavedStat('octodrop_best_score');
    const totalTrash = readSavedStat('octodrop_total_trash');
    const reefPercent = Math.min(100, Math.max(20, Math.round(totalTrash / 25)));

    // Top-left Trophy & Bottle stat pills
    const topLeftHud = this.add.container(18, 34).setDepth(3);
    const trophyPill = createStatPill(this, 0, 0, 146, ASSET_KEYS.UI_TROPHY, 24, bestScore);
    const bottlePill = createStatPill(this, 0, 52, 146, ASSET_KEYS.TRASH_BOTTLE, 24, totalTrash);
    topLeftHud.add([trophyPill.container, bottlePill.container]);

    // Top-right circular Date badge (display only)
    const now = new Date();
    const monthStr = MONTHS[now.getUTCMonth()] ?? 'DEC';
    const dayStr = String(now.getUTCDate());
    const dateBadge = this.createDateBadge(GAME_WIDTH - 52, 48, monthStr, dayStr);

    // Center OCTO DROP logo
    const titleImage = this.add
      .image(GAME_WIDTH / 2, 126, ASSET_KEYS.UI_TITLE)
      .setOrigin(0.536, 0.513)
      .setDepth(2);
    titleImage.setScale(Math.min(350 / titleImage.width, 195 / titleImage.height));

    // "TODAY'S REEF: X% CLEANED" dark navy pill bar
    const reefBar = this.createReefStatusBar(GAME_WIDTH / 2, 268, reefPercent);

    // Primary emerald green PLAY button
    const playBtn = this.createPillButton(
      GAME_WIDTH / 2,
      328,
      196,
      50,
      '26px',
      'PLAY',
      enamel.honey,
      this.onPlayRequested,
    );

    // Secondary compact Tutorial & Leaderboards pills in bottom corners
    this.createPillButton(
      82,
      GAME_HEIGHT - 30,
      130,
      38,
      '15px',
      'TUTORIAL',
      enamel.deep,
      this.onTutorialRequested,
    );
    this.createPillButton(
      GAME_WIDTH - 82,
      GAME_HEIGHT - 30,
      130,
      38,
      '15px',
      'RANKS',
      enamel.lagoon,
      this.onLeaderboardsRequested,
    );

    onTouchLayout(titleImage, (minimum) => {
      const scale = Phaser.Math.Clamp(minimum / 58, 1, 1.2);
      topLeftHud.setScale(scale);
      dateBadge.setScale(scale);
      playBtn.setScale(scale);
      reefBar.setScale(scale);
    });

    this.bindResize();
  }

  private createDateBadge(
    x: number,
    y: number,
    month: string,
    day: string,
  ): Phaser.GameObjects.Container {
    const container = this.add.container(x, y).setDepth(3);
    const g = this.add.graphics();
    g.fillStyle(PALETTE.navy).fillCircle(0, 0, 34);
    g.fillStyle(PALETTE.skyPill).fillCircle(0, 0, 29);
    g.lineStyle(3, PALETTE.navy).strokeCircle(0, 0, 22);
    g.fillStyle(PALETTE.cardBlue).fillCircle(0, 0, 20.5);

    const monthText = createStrokedText(this, 0, -7, month, '13px', PALETTE.whiteHex, 3).setOrigin(0.5);
    const dayText = createStrokedText(this, 0, 8, day, '16px', PALETTE.whiteHex, 3).setOrigin(0.5);

    container.add([g, monthText, dayText]);
    return container;
  }

  private createReefStatusBar(
    x: number,
    y: number,
    percent: number,
  ): Phaser.GameObjects.Container {
    const container = this.add.container(x, y).setDepth(3);
    const w = 396;
    const h = 36;
    const g = this.add.graphics();
    g.fillStyle(PALETTE.navy, 0.96).fillRoundedRect(-w / 2, -h / 2, w, h, 10);
    g.lineStyle(2, PALETTE.skyPill, 0.9).strokeRoundedRect(-w / 2, -h / 2, w, h, 10);

    const prefix = this.add
      .text(0, 0, "TODAY'S REEF: ", {
        fontFamily: reefFont,
        fontSize: '21px',
        color: PALETTE.whiteHex,
      })
      .setResolution(RENDER_SCALE);

    const status = this.add
      .text(0, 0, `${percent}% CLEANED`, {
        fontFamily: reefFont,
        fontSize: '21px',
        color: PALETTE.coralHex,
      })
      .setResolution(RENDER_SCALE);

    const totalW = prefix.width + status.width;
    prefix.setPosition(-totalW / 2, -prefix.height / 2);
    status.setPosition(-totalW / 2 + prefix.width, -status.height / 2);

    container.add([g, prefix, status]);
    return container;
  }

  private createPillButton(
    x: number,
    y: number,
    width: number,
    height: number,
    fontSize: string,
    label: string,
    tone: Enamel,
    onClick: () => void,
  ): Phaser.GameObjects.Container {
    const container = this.add.container(x, y).setDepth(3);
    const bg = this.add.graphics();
    drawButton(bg, width, height, tone, false);

    const text = createStrokedText(
      this,
      0,
      0,
      label,
      fontSize,
      tone.ink,
      height >= 44 ? 4 : 3,
    ).setOrigin(0.5);

    container.add([bg, text]);
    container.setSize(width, height);
    const hitArea = new Phaser.Geom.Rectangle(-8, -8, width + 16, height + 16);
    container.setInteractive({
      hitArea,
      hitAreaCallback: Phaser.Geom.Rectangle.Contains,
      useHandCursor: true,
    });

    container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => {
      drawButton(bg, width, height, tone, true);
    });
    container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
      drawButton(bg, width, height, tone, false);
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
        if (this.navigating) return;
        this.navigating = true;
        onClick();
      },
    );

    return container;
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