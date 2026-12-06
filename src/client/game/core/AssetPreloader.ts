import Phaser from 'phaser';
import {
  ASSET_PATHS,
  GAMEPLAY_ASSET_PATHS,
  MENU_ASSET_PATHS,
} from '../config/constants';

export type AssetBatch = 'menu' | 'gameplay' | 'all';

export function getAssetEntriesForBatch(
  batch: AssetBatch,
): ReadonlyArray<readonly [string, string]> {
  if (batch === 'menu') {
    return Object.entries(MENU_ASSET_PATHS);
  }
  if (batch === 'gameplay') {
    return Object.entries(GAMEPLAY_ASSET_PATHS);
  }
  return Object.entries(ASSET_PATHS);
}

export function getMissingAssetEntries(
  scene: Phaser.Scene,
  batch: AssetBatch,
): ReadonlyArray<readonly [string, string]> {
  return getAssetEntriesForBatch(batch).filter(
    ([key]) => !scene.textures.exists(key),
  );
}

export function queueAssetBatch(
  scene: Phaser.Scene,
  batch: AssetBatch,
): number {
  const missing = getMissingAssetEntries(scene, batch);
  for (const [key, path] of missing) {
    if (path.endsWith('.svg')) scene.load.svg(key, path, {width:128,height:128});
    else scene.load.image(key, path);
  }
  return missing.length;
}

/**
 * Progressively preloads unloaded gameplay textures on an already-active menu or
 * leaderboard scene using Phaser's native LoaderPlugin, without blocking UI input.
 */
export function startBackgroundGameplayPreload(
  scene: Phaser.Scene,
  onProgress?: (progress: number) => void,
): () => void {
  const missing = getMissingAssetEntries(scene, 'gameplay');
  if (missing.length === 0) {
    onProgress?.(1);
    return () => {};
  }

  let cancelled = false;
  const loader = scene.load;

  const handleProgress = (value: number): void => {
    if (!cancelled) {
      onProgress?.(value);
    }
  };

  const handleComplete = (): void => {
    if (!cancelled) {
      onProgress?.(1);
    }
  };

  const cleanup = (): void => {
    cancelled = true;
    loader.off(Phaser.Loader.Events.PROGRESS, handleProgress);
    loader.off(Phaser.Loader.Events.COMPLETE, handleComplete);
  };

  loader.on(Phaser.Loader.Events.PROGRESS, handleProgress);
  loader.once(Phaser.Loader.Events.COMPLETE, handleComplete);

  queueAssetBatch(scene, 'gameplay');

  if (!loader.isLoading()) {
    loader.start();
  }

  return cleanup;
}
