import { afterEach, expect, it, vi } from 'vitest';
import { sound } from '../game/SoundManager';
afterEach(() => { sound.stopBgm(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it('music preference leaves gameplay effects available and avoids duplicate music loops', () => {
  vi.useFakeTimers();
  const oscillator = {type: '', frequency: {setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn()}, connect: vi.fn(), start: vi.fn(), stop: vi.fn()};
  const createOscillator = vi.fn(() => oscillator);
  class AudioContext {
    state = 'running';
    currentTime = 0;
    destination = {};
    createOscillator = createOscillator;
    createGain() { return {gain: {setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn()}, connect: vi.fn()}; }
  }
  vi.stubGlobal('window', {AudioContext, setInterval, clearInterval});
  sound.setMuted(true);
  sound.playBgm();
  expect(vi.getTimerCount()).toBe(0);
  sound.playClick();
  expect(createOscillator).toHaveBeenCalled();
  sound.setMuted(false);
  sound.playBgm();
  sound.playBgm();
  expect(vi.getTimerCount()).toBe(1);
});
