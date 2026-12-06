import Phaser from 'phaser';
import {
  ASSET_PATHS,
  GAME_HEIGHT,
  GAME_WIDTH,
  GAMEPLAY_ASSET_PATHS,
  MENU_ASSET_PATHS,
  RENDER_SCALE,
  SCENE_KEYS,
  SHARP_TEXT_RESOLUTION,
} from './constants';
import { MOVEMENT_CONFIG } from './movementConfig';

export {
  ASSET_PATHS,
  GAME_HEIGHT,
  GAME_WIDTH,
  GAMEPLAY_ASSET_PATHS,
  MENU_ASSET_PATHS,
  RENDER_SCALE,
  SCENE_KEYS,
  SHARP_TEXT_RESOLUTION,
};

export function createPhaserConfig(
  parent: HTMLElement,
  scenes: Phaser.Types.Scenes.SceneType[],
): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    parent,
    width: GAME_WIDTH * RENDER_SCALE,
    height: GAME_HEIGHT * RENDER_SCALE,
    backgroundColor: '#092438',
    pixelArt: false,
    antialias: true,
    antialiasGL: true,
    roundPixels: false,
    mipmapFilter: 'LINEAR_MIPMAP_LINEAR',
    transparent: false,
    scale: {
      mode: Phaser.Scale.FIT,
      // The webview may start at zero size. CSS owns the host bounds after it opens.
      expandParent: false,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: GAME_WIDTH * RENDER_SCALE,
      height: GAME_HEIGHT * RENDER_SCALE,
    },
    loader: {
      imageLoadType: 'HTMLImageElement',
    },
    input: {
      activePointers: 4,
      touch: {
        capture: false,
      },
    },
    physics: {
      default: 'arcade',
      arcade: {
        fps: MOVEMENT_CONFIG.physicsFps,
        fixedStep: true,
        gravity: { x: 0, y: 0 },
        debug: false,
      },
    },
    scene: scenes,
  };
}
