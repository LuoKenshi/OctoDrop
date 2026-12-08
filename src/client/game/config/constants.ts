import { ASSET_KEYS } from './movementConfig';

export const GAME_WIDTH = 850;
export const GAME_HEIGHT = 393;

/**
 * Supersampled backing canvas multiplier (1700x786) keeping logical world coords at 850x393
 * while delivering crisp text, vector controls, and downscaled sprites across desktop and mobile.
 */
export const RENDER_SCALE = 2;

/**
 * Extra text texture oversampling so scaled HUD/menu labels stay sharp on high-DPI displays
 * and enlarged touch controls without blurring rasterized glyph textures.
 */
export const SHARP_TEXT_RESOLUTION = 3;

export const SESSION_DURATION_MS = 60_000;

export const DEFAULT_DEV_SEED = 'octo-drop-dev-seed-01';

export const UI_SVG_PATHS = {
  [ASSET_KEYS.UI_AUDIO_ON]: './assets/ui/audio-on.svg',
  [ASSET_KEYS.UI_AUDIO_OFF]: './assets/ui/audio-off.svg',
  [ASSET_KEYS.UI_HOME]: './assets/ui/home.svg',
  [ASSET_KEYS.UI_PAUSE]: './assets/ui/pause.svg',
  [ASSET_KEYS.UI_RESTART]: './assets/ui/restart.svg',
  [ASSET_KEYS.UI_RESUME]: './assets/ui/resume.svg',
} as const;

export const MENU_ASSET_PATHS = {
  [ASSET_KEYS.UI_AUDIO_ON]: UI_SVG_PATHS[ASSET_KEYS.UI_AUDIO_ON],
  [ASSET_KEYS.UI_AUDIO_OFF]: UI_SVG_PATHS[ASSET_KEYS.UI_AUDIO_OFF],
  [ASSET_KEYS.BACKGROUND_MENU]: './assets/backgrounds/background.webp',
  [ASSET_KEYS.TRASH_BOTTLE]: './assets/gameplay/trash-bottle.png',
  [ASSET_KEYS.UI_TROPHY]: './assets/ui/trophy.svg',
  [ASSET_KEYS.UI_TITLE]: './assets/ui/title.webp',
} as const;

export const GAMEPLAY_ASSET_PATHS = {
  ...UI_SVG_PATHS,
  [ASSET_KEYS.UI_STAR]: './assets/ui/Star.png',
  [ASSET_KEYS.BACKGROUND_PLAY]: './assets/backgrounds/play-screen.webp',
  [ASSET_KEYS.OCTOPUS_IDLE]: './assets/gameplay/octopus-idle.png',
  [ASSET_KEYS.OCTOPUS_FLAT]: './assets/gameplay/octopus-flat.png',
  [ASSET_KEYS.OCTOPUS_EXTENDED]: './assets/gameplay/octopus-extended.png',
  [ASSET_KEYS.OCTOPUS_STREAMLINED]: './assets/gameplay/octopus-streamlined.png',
  [ASSET_KEYS.TRASH_BOTTLE]: './assets/gameplay/trash-bottle.png',
  [ASSET_KEYS.TRASH_RING]: './assets/gameplay/trash-ring.png',
  [ASSET_KEYS.TRASH_CAN]: './assets/gameplay/trash-can.png',
  [ASSET_KEYS.TRASH_GEAR]: './assets/gameplay/trash-gear.png',
  [ASSET_KEYS.SHARK_CLOSED]: './assets/gameplay/shark-closed-mouth.png',
  [ASSET_KEYS.SHARK_OPEN]: './assets/gameplay/shark-open-mouth.png',
} as const;

export const ASSET_PATHS = {
  ...MENU_ASSET_PATHS,
  ...GAMEPLAY_ASSET_PATHS,
} as const;

export const SCENE_KEYS = {
  BOOT: 'BootScene',
  MAIN_MENU: 'MainMenuScene',
  LEADERBOARDS: 'LeaderboardScene',
  PLAY: 'PlayScene',
} as const;
