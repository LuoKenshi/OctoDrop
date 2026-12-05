import { describe, expect, it } from 'vitest';
import { InputController } from '../game/input/InputController';

describe('InputController', () => {
  it('merges keyboard and external horizontal inputs cleanly', () => {
    const input = new InputController();
    expect(input.getHorizontalAxis()).toBe(0);

    input.setKeyboardHorizontal('left', true);
    expect(input.getHorizontalAxis()).toBe(-1);

    input.setExternalHorizontal('right', true);
    expect(input.getHorizontalAxis()).toBe(0);

    input.setKeyboardHorizontal('left', false);
    expect(input.getHorizontalAxis()).toBe(1);

    input.setExternalHorizontal('right', false);
    expect(input.getHorizontalAxis()).toBe(0);
  });

  it('queues and consumes edge-triggered boost and dash actions once', () => {
    const input = new InputController();

    expect(input.consumeBoost()).toBe(false);
    expect(input.consumeDash()).toBe(false);

    input.queueBoost();
    input.queueDash();

    expect(input.consumeBoost()).toBe(true);
    expect(input.consumeBoost()).toBe(false);

    expect(input.consumeDash()).toBe(true);
    expect(input.consumeDash()).toBe(false);
  });

  it('clears all held and queued inputs on releaseAll()', () => {
    const input = new InputController();
    input.setKeyboardHorizontal('right', true);
    input.setExternalHorizontal('left', false);
    input.queueBoost();
    input.queueDash();

    input.releaseAll();

    expect(input.getHorizontalAxis()).toBe(0);
    expect(input.consumeBoost()).toBe(false);
    expect(input.consumeDash()).toBe(false);
  });
});
