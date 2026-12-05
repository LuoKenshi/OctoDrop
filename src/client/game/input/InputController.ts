import type { HorizontalDirection } from '../contracts/playerTypes';

interface DirectionalPair {
  left: boolean;
  right: boolean;
}

/**
 * Aggregates keyboard, pointer/canvas, and external (React/UI) inputs cleanly.
 * Boost and dash are edge-triggered queues so fast taps between physics steps are never dropped.
 */
export class InputController {
  private readonly keyboardHeld: DirectionalPair = { left: false, right: false };
  private readonly externalHeld: DirectionalPair = { left: false, right: false };

  private boostQueued = false;
  private dashQueued = false;

  setKeyboardHorizontal(direction: HorizontalDirection, active: boolean): void {
    this.keyboardHeld[direction] = active;
  }

  setExternalHorizontal(direction: HorizontalDirection, active: boolean): void {
    this.externalHeld[direction] = active;
  }

  queueBoost(): void {
    this.boostQueued = true;
  }

  queueDash(): void {
    this.dashQueued = true;
  }

  consumeBoost(): boolean {
    const queued = this.boostQueued;
    this.boostQueued = false;
    return queued;
  }

  consumeDash(): boolean {
    const queued = this.dashQueued;
    this.dashQueued = false;
    return queued;
  }

  getHorizontalAxis(): -1 | 0 | 1 {
    const left = this.keyboardHeld.left || this.externalHeld.left;
    const right = this.keyboardHeld.right || this.externalHeld.right;

    if (left === right) {
      return 0;
    }

    return right ? 1 : -1;
  }

  releaseAll(): void {
    this.keyboardHeld.left = false;
    this.keyboardHeld.right = false;
    this.externalHeld.left = false;
    this.externalHeld.right = false;
    this.boostQueued = false;
    this.dashQueued = false;
  }
}
