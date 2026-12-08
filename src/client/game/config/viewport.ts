import { GAME_HEIGHT, GAME_WIDTH, RENDER_SCALE } from './constants';

export function getCanvasSize(width: number, height: number, expanded: boolean) {
  if (!expanded || width <= 0 || height <= 0) {
    return { width: GAME_WIDTH * RENDER_SCALE, height: GAME_HEIGHT * RENDER_SCALE };
  }
  const fit = Math.min(width / GAME_WIDTH, height / GAME_HEIGHT);
  return {
    width: Math.round(width * RENDER_SCALE / fit),
    height: Math.round(height * RENDER_SCALE / fit),
  };
}

export function getVisibleBounds(canvas: { width: number; height: number }) {
  const width = canvas.width / RENDER_SCALE;
  const height = canvas.height / RENDER_SCALE;
  const left = (GAME_WIDTH - width) / 2;
  const top = (GAME_HEIGHT - height) / 2;
  return { left, top, right: left + width, bottom: top + height, width, height };
}
