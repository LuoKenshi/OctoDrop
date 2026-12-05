import Phaser from 'phaser';
import { ASSET_PATHS, SCENE_KEYS } from '../config/gameConfig';
import type { NavigationScreen } from '../contracts/playerTypes';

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
    for (const [key, path] of Object.entries(ASSET_PATHS)) {
      if (!this.textures.exists(key)) {
        this.load.image(key, path);
      }
    }
  }

  create(): void {
    const missing = Object.keys(ASSET_PATHS).filter((key) => !this.textures.exists(key));
    if (missing.length > 0) {
      this.deps.onLoadError(new Error(`Failed to load assets: ${missing.join(', ')}`));
      return;
    }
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
  }
}
