import { PERSONAL_DAILY_TARGET, personalMultiplier } from '../../../shared/challenge';
import type Phaser from 'phaser';
import { SHARP_TEXT_RESOLUTION } from '../config/constants';

export const reefFont = '"Lilita One", "Trebuchet MS", system-ui, sans-serif';

export const PALETTE = {
  navy: 0x163351,
  navyHex: '#163351',
  cardBlue: 0x679fd0,
  skyPill: 0xb2e3ff,
  emerald: 0x00dc6c,
  emeraldHover: 0x24f086,
  emeraldHex: '#00DC6C',
  coral: 0xf2545b,
  coralHex: '#F2545B',
  whiteHex: '#FFFFFF',
} as const;

export interface Enamel {
  readonly face: number;
  readonly hover: number;
  readonly rim: number;
  readonly ink: string;
}

export const enamel: Record<'honey' | 'lagoon' | 'deep' | 'coral', Enamel> = {
  honey: { face: PALETTE.emerald, hover: PALETTE.emeraldHover, rim: PALETTE.navy, ink: PALETTE.whiteHex },
  lagoon: { face: PALETTE.skyPill, hover: 0xcdf0ff, rim: PALETTE.navy, ink: PALETTE.whiteHex },
  deep: { face: PALETTE.cardBlue, hover: 0x7db2e0, rim: PALETTE.navy, ink: PALETTE.whiteHex },
  coral: { face: PALETTE.coral, hover: 0xff6e74, rim: PALETTE.navy, ink: PALETTE.whiteHex },
};

export const DAILY_REEF_GOAL = PERSONAL_DAILY_TARGET;

export interface DailyReefState {
  readonly dateKey: string;
  readonly trashCleaned: number;
  readonly percent: number;
  readonly multiplier: number;
  readonly isComplete: boolean;
}

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function computeReefState(dateKey: string, trashCleaned: number): DailyReefState {
  const safeTrash = Math.max(0, Math.floor(trashCleaned));
  const percent = Math.min(100, Math.round((safeTrash / DAILY_REEF_GOAL) * 100));
  const multiplier = personalMultiplier(safeTrash);
  return {
    dateKey,
    trashCleaned: safeTrash,
    percent,
    multiplier,
    isComplete: percent >= 100,
  };
}

export function getDailyReefState(): DailyReefState {
  const dateKey = getUtcDateKey();
  if (typeof window === 'undefined') {
    return computeReefState(dateKey, 0);
  }
  try {
    const raw = window.localStorage.getItem(`octodrop_daily_reef_${dateKey}`);
    const parsed = raw ? Number(raw) : 0;
    return computeReefState(dateKey, Number.isFinite(parsed) ? parsed : 0);
  } catch {
    return computeReefState(dateKey, 0);
  }
}

export function recordDailyReefTrash(collectedCount: number): DailyReefState {
  const current = getDailyReefState();
  const nextTrash = current.trashCleaned + Math.max(0, Math.floor(collectedCount));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`octodrop_daily_reef_${current.dateKey}`, String(nextTrash));
    } catch {
      // Ignore storage quota errors in restricted webviews.
    }
  }
  return computeReefState(current.dateKey, nextTrash);
}

export function createStrokedText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  fontSize: string,
  color: string = PALETTE.whiteHex,
  strokeThickness = 5,
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, text, {
      fontFamily: reefFont,
      fontSize,
      color,
      stroke: PALETTE.navyHex,
      strokeThickness,
    })
    .setResolution(SHARP_TEXT_RESOLUTION);
}

export function drawButton(
  g: Phaser.GameObjects.Graphics,
  w: number,
  h: number,
  tone: Enamel,
  hover = false,
): void {
  const x = -w / 2;
  const y = -h / 2;
  const r = Math.min(14, h / 2);
  g.clear();
  g.fillStyle(hover ? tone.hover : tone.face).fillRoundedRect(x, y, w, h, r);
  g.lineStyle(4, PALETTE.navy).strokeRoundedRect(x, y, w, h, r);
}

export function drawPanel(
  g: Phaser.GameObjects.Graphics,
  w: number,
  h: number,
  _accent: number = PALETTE.navy,
): void {
  const x = -w / 2;
  const y = -h / 2;
  const outerR = 28;
  const border = 7;
  g.clear();
  g.fillStyle(PALETTE.navy).fillRoundedRect(x, y, w, h, outerR);
  g.fillStyle(PALETTE.cardBlue).fillRoundedRect(
    x + border,
    y + border,
    w - border * 2,
    h - border * 2,
    outerR - border,
  );
}

export interface StatPillHandle {
  readonly container: Phaser.GameObjects.Container;
  readonly setValue: (val: string | number) => void;
}

export function createStatPill(
  scene: Phaser.Scene,
  x: number,
  y: number,
  width: number,
  iconKey: string,
  iconSize: number,
  initialValue: string | number,
): StatPillHandle {
  const container = scene.add.container(x, y);
  const pillHeight = 32;
  const circleRadius = 21;

  const g = scene.add.graphics();
  g.fillStyle(PALETTE.skyPill).fillRoundedRect(circleRadius - 4, -pillHeight / 2, width - circleRadius + 4, pillHeight, pillHeight / 2);
  g.lineStyle(3.5, PALETTE.navy).strokeRoundedRect(circleRadius - 4, -pillHeight / 2, width - circleRadius + 4, pillHeight, pillHeight / 2);
  g.fillStyle(PALETTE.skyPill).fillCircle(circleRadius, 0, circleRadius);
  g.lineStyle(3.5, PALETTE.navy).strokeCircle(circleRadius, 0, circleRadius);

  const icon = scene.add.image(circleRadius, 0, iconKey).setOrigin(0.5, 0.5);
  const largestSide = Math.max(icon.width, icon.height) || 1;
  icon.setScale((iconKey === "trash-bottle" ? iconSize * 1.3 : iconSize) / largestSide);

  const valueText = createStrokedText(
    scene,
    circleRadius + 24 + (width - circleRadius * 2 - 12) / 2,
    0,
    String(initialValue),
    '20px',
    PALETTE.whiteHex,
    4,
  ).setOrigin(0.5);

  container.add([g, icon, valueText]);

  return {
    container,
    setValue: (val: string | number) => {
      valueText.setText(String(val));
    },
  };
}

export function drawReefProgressBar(
  g: Phaser.GameObjects.Graphics,
  width: number,
  height: number,
  percent: number,
): void {
  const clamped = Math.max(0, Math.min(100, percent));
  const x = -width / 2;
  const y = -height / 2;
  const r = height / 2;
  g.clear();
  g.fillStyle(PALETTE.skyPill).fillRoundedRect(x, y, width, height, r);
  if (clamped > 0) {
    const fillW = Math.max(height, (width * clamped) / 100);
    g.fillStyle(clamped >= 100 ? PALETTE.emerald : PALETTE.navy).fillRoundedRect(x, y, fillW, height, r);
  }
}
export { SHARP_TEXT_RESOLUTION as TEXT_RESOLUTION } from '../config/constants';
