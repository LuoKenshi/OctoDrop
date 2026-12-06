import type Phaser from 'phaser';
import { SHARP_TEXT_RESOLUTION } from '../config/constants';

export const reefFont = '"Trebuchet MS", system-ui, sans-serif';
export const TEXT_RESOLUTION = SHARP_TEXT_RESOLUTION;

export const enamel = {
  honey: { face: 0xffc55e, rim: 0xffe5a2, ink: '#182c38' },
  lagoon: { face: 0x17657a, rim: 0x85dbd6, ink: '#f3fffb' },
  deep: { face: 0x203e5c, rim: 0x86b5d0, ink: '#edf9ff' },
  coral: { face: 0x963f48, rim: 0xffaaaa, ink: '#fff8eb' },
};

export type Enamel = typeof enamel.honey;

export function drawButton(
  g: Phaser.GameObjects.Graphics, w: number, h: number, tone: Enamel, hover = false,
): void {
  const x = -w / 2;
  const y = -h / 2;
  const r = Math.min(16, h / 2);
  g.clear();
  g.fillStyle(0x031a2b).fillRoundedRect(x, y + 3, w, h, r);
  g.fillStyle(tone.face).fillRoundedRect(x, y, w, h - 2, r);
  g.lineStyle(2, hover ? 0xffffff : tone.rim).strokeRoundedRect(x + 1, y + 1, w - 2, h - 3, r);
  g.lineStyle(1, 0xffffff, hover ? 0.75 : 0.36).lineBetween(x + r, y + 4, -x - r, y + 4);
  g.lineStyle(2, 0x05253b, 0.28).lineBetween(x + r, -y - 6, -x - r, -y - 6);
}

export function drawPanel(
  g: Phaser.GameObjects.Graphics, w: number, h: number, accent = 0x80d9cc,
): void {
  const x = -w / 2;
  const y = -h / 2;
  g.clear();
  g.fillStyle(0x001722, 0.66).fillRoundedRect(x, y + 5, w, h, 20);
  g.fillStyle(0x0b293b, 0.98).fillRoundedRect(x, y, w, h, 20);
  g.lineStyle(2, accent, 0.88).strokeRoundedRect(x, y, w, h, 20);
  g.lineStyle(1, 0x406478).strokeRoundedRect(x + 5, y + 5, w - 10, h - 10, 16);
  g.fillStyle(accent).fillRoundedRect(-22, y - 1, 44, 4, 2);
}
