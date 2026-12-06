import type { InputModality } from '../contracts/playerTypes';

export type InputEnvironmentSnapshot = {
  readonly primaryPointerCoarse: boolean;
  readonly primaryPointerFine: boolean;
  readonly primaryHover: boolean;
  readonly anyPointerCoarse: boolean;
  readonly maxTouchPoints: number;
  readonly userAgent: string;
};

const MOBILE_UA_PATTERN = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;

function matchMediaSafe(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(query).matches;
}

export function readInputEnvironment(): InputEnvironmentSnapshot {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  return {
    primaryPointerCoarse: matchMediaSafe('(pointer: coarse)'),
    primaryPointerFine: matchMediaSafe('(pointer: fine)'),
    primaryHover: matchMediaSafe('(hover: hover)'),
    anyPointerCoarse: matchMediaSafe('(any-pointer: coarse)'),
    maxTouchPoints: typeof nav?.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0,
    userAgent: typeof nav?.userAgent === 'string' ? nav.userAgent : '',
  };
}

/**
 * True on phones/tablets whose primary input is coarse touch rather than a desktop mouse/trackpad.
 * Intentionally returns false on desktop PCs, narrow desktop browser windows, and hybrid
 * touchscreen laptops whose primary pointer has fine precision and hover capability.
 */
export function isMobileTouchDevice(
  env: InputEnvironmentSnapshot = readInputEnvironment(),
): boolean {
  const isMobileUa = MOBILE_UA_PATTERN.test(env.userAgent);
  const desktopMousePrimary = env.primaryPointerFine && env.primaryHover;

  if (env.primaryPointerCoarse && !desktopMousePrimary) {
    return true;
  }

  if (isMobileUa && (env.maxTouchPoints > 0 || env.anyPointerCoarse)) {
    return !desktopMousePrimary;
  }

  return false;
}

/**
 * True when touch controls exist on the device as a secondary/hybrid input (e.g. Windows
 * touchscreen laptop) alongside a fine mouse pointer. Controls remain hidden on PC until
 * an actual touch interaction occurs.
 */
export function isHybridTouchDevice(
  env: InputEnvironmentSnapshot = readInputEnvironment(),
): boolean {
  return (
    !isMobileTouchDevice(env) &&
    (env.maxTouchPoints > 0 || env.anyPointerCoarse)
  );
}

export function shouldShowTouchControlsInitially(
  env: InputEnvironmentSnapshot = readInputEnvironment(),
): boolean {
  return isMobileTouchDevice(env);
}

export function detectInitialInputModality(
  env: InputEnvironmentSnapshot = readInputEnvironment(),
): InputModality {
  return isMobileTouchDevice(env) ? 'touch' : 'keyboard';
}
