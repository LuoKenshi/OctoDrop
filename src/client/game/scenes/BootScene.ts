import Phaser from 'phaser';
import {
  MENU_ASSET_PATHS,
  SCENE_KEYS,
} from '../config/gameConfig';
import type { NavigationScreen } from '../contracts/playerTypes';
import {
  getMissingAssetEntries,
  queueAssetBatch,
  type AssetBatch,
} from '../core/AssetPreloader';

export type BootSceneDependencies = {
  readonly onProgress?: (progress: number) => void;
  readonly onMenuReady?: () => void;
  readonly onLoadError: (error: Error) => void;
  readonly startScene: (key: string) => void;
  readonly getInitialScreen: () => NavigationScreen;
};

export class BootScene extends Phaser.Scene {
  private failedFiles: string[] = [];

  constructor(private readonly deps: BootSceneDependencies) {
    super({ key: SCENE_KEYS.BOOT });
  }

  private getRequiredBatch(): AssetBatch {
    const initial = this.deps.getInitialScreen();
    if (
      initial === 'DAILY_CHALLENGE' ||
      initial === 'TUTORIAL_GUIDED' ||
      initial === 'TUTORIAL_PRACTICE'
    ) {
      return 'all';
    }
    return 'menu';
  }

  preload(): void {
    this.failedFiles = [];
    const batch = this.getRequiredBatch();
    const queuedCount = queueAssetBatch(this, batch);

    if (queuedCount === 0) {
      this.deps.onProgress?.(1);
      return;
    }

    const onProgress = (value: number): void => {
      this.deps.onProgress?.(value);
    };
    const onFileError = (file: Phaser.Loader.File): void => {
      this.failedFiles.push(file.key);
    };

    this.load.on(Phaser.Loader.Events.PROGRESS, onProgress);
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, onFileError);
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      this.load.off(Phaser.Loader.Events.PROGRESS, onProgress);
      this.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, onFileError);
    });
  }

  create(): void {
    const batch = this.getRequiredBatch();
    const missing = getMissingAssetEntries(this, batch).map(([key]) => key);
    if (this.failedFiles.length > 0 || missing.length > 0) {
      const broken = [...new Set([...this.failedFiles, ...missing])];
      this.deps.onLoadError(new Error(`Failed to load assets: ${broken.join(', ')}`));
      return;
    }

    // Ensure menu-essential textures exist even if route checks later diverge.
    for (const key of Object.keys(MENU_ASSET_PATHS)) {
      if (!this.textures.exists(key)) {
        this.deps.onLoadError(new Error(`Missing essential menu asset: ${key}`));
        return;
      }
    }

    void document.fonts.load('16px "Lilita One"').catch(() => {}).then(() => this.launch());
  }

  private launch(): void {
    if (!this.sys.isActive()) return;
    this.deps.onMenuReady?.();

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
