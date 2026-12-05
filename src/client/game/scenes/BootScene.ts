import Phaser from 'phaser';
import { ASSET_PATHS, GAME_HEIGHT, GAME_WIDTH, RENDER_SCALE, SCENE_KEYS, UI_SVG_PATHS } from '../config/constants';
import type { NavigationScreen } from '../contracts/playerTypes';
import { PALETTE, reefFont } from '../ui/ReefStyle';

export type BootSceneDependencies = {
  readonly onLoadError: (error: Error) => void;
  readonly startScene: (key: string) => void;
  readonly getInitialScreen: () => NavigationScreen;
};

export class BootScene extends Phaser.Scene {
  constructor(private readonly deps: BootSceneDependencies) {
    super({ key: SCENE_KEYS.BOOT });
  }

  preload(): void {
    this.cameras.main.setOrigin(0, 0).setZoom(RENDER_SCALE);
    this.cameras.main.setBackgroundColor('#092438');

    const barW = 320;
    const barH = 22;
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;

    const frame = this.add.graphics();
    frame.fillStyle(PALETTE.navy).fillRoundedRect(cx - barW / 2 - 4, cy - barH / 2 - 4, barW + 8, barH + 8, 15);
    frame.fillStyle(PALETTE.skyPill).fillRoundedRect(cx - barW / 2, cy - barH / 2, barW, barH, 11);

    const fill = this.add.graphics();
    const label = this.add
      .text(cx, cy - 30, 'DIVING IN... 0%', {
        fontFamily: reefFont,
        fontSize: '20px',
        color: '#FFFFFF',
        stroke: PALETTE.navyHex,
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setResolution(RENDER_SCALE);

    this.load.on(Phaser.Loader.Events.PROGRESS, (value: number) => {
      const pct = Math.round(value * 100);
      label.setText(`DIVING IN... ${pct}%`);
      fill.clear();
      const w = Math.max(barH, barW * value);
      fill.fillStyle(PALETTE.emerald).fillRoundedRect(cx - barW / 2, cy - barH / 2, w, barH, 11);
    });

    for (const [key, path] of Object.entries(ASSET_PATHS)) {
      if (!this.textures.exists(key)) {
        this.load.image(key, path);
      }
    }

    for (const [key, path] of Object.entries(UI_SVG_PATHS)) {
      if (!this.textures.exists(key)) {
        this.load.svg(key, path, { width: 128, height: 128 });
      }
    }
  }

  create(): void {
    const allKeys = [...Object.keys(ASSET_PATHS), ...Object.keys(UI_SVG_PATHS)];
    const missing = allKeys.filter((key) => !this.textures.exists(key));
    if (missing.length > 0) {
      this.deps.onLoadError(new Error(`Failed to load assets: ${missing.join(', ')}`));
      return;
    }

    const launch = (): void => {
      const initialScreen = this.deps.getInitialScreen();
      if (initialScreen === 'LEADERBOARDS') {
        this.deps.startScene(SCENE_KEYS.LEADERBOARDS);
        return;
      }
      if (
        initialScreen === 'DAILY_CHALLENGE' ||
        initialScreen === 'TUTORIAL_GUIDED' ||
        initialScreen === 'TUTORIAL_PRACTICE'
      ) {
        this.deps.startScene(SCENE_KEYS.PLAY);
        return;
      }
      this.deps.startScene(SCENE_KEYS.MAIN_MENU);
    };

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(launch);
    } else {
      launch();
    }
  }
}