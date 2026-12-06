import { describe, expect, it } from 'vitest';
import {
  detectInitialInputModality,
  isHybridTouchDevice,
  isMobileTouchDevice,
  shouldShowTouchControlsInitially,
  type InputEnvironmentSnapshot,
} from '../game/input/InputCapabilities';

describe('InputCapabilities desktop vs mobile vs hybrid detection', () => {
  it('hides touch controls and selects keyboard on standard desktop PCs', () => {
    const desktop: InputEnvironmentSnapshot = {
      primaryPointerCoarse: false,
      primaryPointerFine: true,
      primaryHover: true,
      anyPointerCoarse: false,
      maxTouchPoints: 0,
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    };

    expect(isMobileTouchDevice(desktop)).toBe(false);
    expect(isHybridTouchDevice(desktop)).toBe(false);
    expect(shouldShowTouchControlsInitially(desktop)).toBe(false);
    expect(detectInitialInputModality(desktop)).toBe('keyboard');
  });

  it('keeps touch controls hidden initially on Windows hybrid touchscreen laptops with a primary mouse', () => {
    const hybridLaptop: InputEnvironmentSnapshot = {
      primaryPointerCoarse: false,
      primaryPointerFine: true,
      primaryHover: true,
      anyPointerCoarse: true,
      maxTouchPoints: 10,
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    };

    expect(isMobileTouchDevice(hybridLaptop)).toBe(false);
    expect(isHybridTouchDevice(hybridLaptop)).toBe(true);
    expect(shouldShowTouchControlsInitially(hybridLaptop)).toBe(false);
    expect(detectInitialInputModality(hybridLaptop)).toBe('keyboard');
  });

  it('shows touch controls initially on mobile phones and touch tablets', () => {
    const mobilePhone: InputEnvironmentSnapshot = {
      primaryPointerCoarse: true,
      primaryPointerFine: false,
      primaryHover: false,
      anyPointerCoarse: true,
      maxTouchPoints: 5,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36',
    };

    expect(isMobileTouchDevice(mobilePhone)).toBe(true);
    expect(isHybridTouchDevice(mobilePhone)).toBe(false);
    expect(shouldShowTouchControlsInitially(mobilePhone)).toBe(true);
    expect(detectInitialInputModality(mobilePhone)).toBe('touch');
  });

  it('keeps mobile touch devices with coarse primary pointer active even if secondary devices exist', () => {
    const iosTablet: InputEnvironmentSnapshot = {
      primaryPointerCoarse: true,
      primaryPointerFine: false,
      primaryHover: false,
      anyPointerCoarse: true,
      maxTouchPoints: 5,
      userAgent:
        'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    };

    expect(isMobileTouchDevice(iosTablet)).toBe(true);
    expect(shouldShowTouchControlsInitially(iosTablet)).toBe(true);
  });
});
