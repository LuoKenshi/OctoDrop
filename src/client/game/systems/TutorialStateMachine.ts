import type {
  InputModality,
  PlayerSnapshot,
  TutorialStepId,
  TutorialStepPayload,
} from '../contracts/playerTypes';

export interface TutorialStepCopy {
  readonly title: string;
  readonly keyboardInstruction: string;
  readonly touchInstruction: string;
}

const STEP_COPY: Record<TutorialStepId, TutorialStepCopy> = {
  MOVE_HORIZONTAL: {
    title: 'STEP 1/5 — MOVE LEFT & RIGHT',
    keyboardInstruction:
      'Press A / D or Left / Right Arrow keys to swim horizontally.',
    touchInstruction:
      'Hold the Left and Right arrow buttons below to swim horizontally.',
  },
  BOOST_UPWARD: {
    title: 'STEP 2/5 — SWIM UPWARD',
    keyboardInstruction:
      'Press Space or click the water to boost up. You sink automatically when idle.',
    touchInstruction:
      'Tap anywhere in the water to boost up. You sink automatically when idle.',
  },
  DASH_HORIZONTAL: {
    title: 'STEP 3/5 — HORIZONTAL DASH',
    keyboardInstruction:
      'Press Shift to dash in your facing direction (short 1.1s cooldown).',
    touchInstruction:
      'Press DASH to burst in your facing direction (short 1.1s cooldown).',
  },
  COLLECT_TRASH: {
    title: 'STEP 4/5 — COLLECT TRASH',
    keyboardInstruction:
      'Touch trash: Bottle +10, Ring +20, Can/Gear +50. Trash fades before the seabed!',
    touchInstruction:
      'Touch trash: Bottle +10, Ring +20, Can/Gear +50. Trash fades before the seabed!',
  },
  AVOID_SHARK: {
    title: 'STEP 5/5 — DODGE SHARKS',
    keyboardInstruction:
      'Avoid the shark! Touching a shark ends an official Daily Challenge.',
    touchInstruction:
      'Avoid the shark! Touching a shark ends an official Daily Challenge.',
  },
  FREE_PRACTICE: {
    title: 'FREE PRACTICE',
    keyboardInstruction:
      'Controls learned! Practice freely or press P / Pause -> Quit to return to Menu.',
    touchInstruction:
      'Controls learned! Practice freely or tap Pause -> Quit to return to Menu.',
  },
};

const HORIZONTAL_MOVE_THRESHOLD_PX = 20;

/**
 * Pure state machine driving the interactive 5-step guided tutorial and
 * seamless transition into unlimited free practice.
 */
export class TutorialStateMachine {
  private step: TutorialStepId;
  private inputModality: InputModality;

  private lastPlayerX: number | null = null;
  private movedLeftPx = 0;
  private movedRightPx = 0;
  private activeTutorialSharkId: number | null = null;
  private retryMessage: string | null = null;

  constructor(
    initialStep: TutorialStepId = 'MOVE_HORIZONTAL',
    initialModality: InputModality = 'keyboard',
  ) {
    this.step = initialStep;
    this.inputModality = initialModality;
  }

  reset(initialStep: TutorialStepId = 'MOVE_HORIZONTAL'): TutorialStepPayload {
    this.step = initialStep;
    this.lastPlayerX = null;
    this.movedLeftPx = 0;
    this.movedRightPx = 0;
    this.activeTutorialSharkId = null;
    this.retryMessage = null;
    return this.getPayload();
  }

  getStep(): TutorialStepId {
    return this.step;
  }

  getInputModality(): InputModality {
    return this.inputModality;
  }

  isGuided(): boolean {
    return this.step !== 'FREE_PRACTICE';
  }

  isPractice(): boolean {
    return this.step === 'FREE_PRACTICE';
  }

  getRetryMessage(): string | null {
    return this.retryMessage;
  }

  setInputModality(modality: InputModality): boolean {
    if (this.inputModality === modality) {
      return false;
    }
    this.inputModality = modality;
    return true;
  }

  skipToFreePractice(): boolean {
    if (this.step === 'FREE_PRACTICE') {
      return false;
    }
    this.step = 'FREE_PRACTICE';
    this.activeTutorialSharkId = null;
    this.retryMessage = null;
    return true;
  }

  setActiveTutorialSharkId(sharkId: number | null): void {
    this.activeTutorialSharkId = sharkId;
  }

  getActiveTutorialSharkId(): number | null {
    return this.activeTutorialSharkId;
  }

  /**
   * Advances Step 1 only once real leftward and rightward displacement occurs.
   */
  recordPlayerSnapshot(snapshot: PlayerSnapshot): boolean {
    if (this.step !== 'MOVE_HORIZONTAL') {
      this.lastPlayerX = snapshot.position.x;
      return false;
    }

    if (this.lastPlayerX === null) {
      this.lastPlayerX = snapshot.position.x;
      return false;
    }

    const dx = snapshot.position.x - this.lastPlayerX;
    this.lastPlayerX = snapshot.position.x;

    if (dx < -0.1) {
      this.movedLeftPx += -dx;
    } else if (dx > 0.1) {
      this.movedRightPx += dx;
    }

    if (
      this.movedLeftPx >= HORIZONTAL_MOVE_THRESHOLD_PX &&
      this.movedRightPx >= HORIZONTAL_MOVE_THRESHOLD_PX
    ) {
      this.step = 'BOOST_UPWARD';
      return true;
    }

    return false;
  }

  recordBoost(): boolean {
    if (this.step !== 'BOOST_UPWARD') {
      return false;
    }
    this.step = 'DASH_HORIZONTAL';
    return true;
  }

  recordDash(): boolean {
    if (this.step !== 'DASH_HORIZONTAL') {
      return false;
    }
    this.step = 'COLLECT_TRASH';
    return true;
  }

  recordTrashCollected(): boolean {
    if (this.step !== 'COLLECT_TRASH') {
      return false;
    }
    this.step = 'AVOID_SHARK';
    this.retryMessage = null;
    return true;
  }

  recordSharkDespawned(sharkId: number): boolean {
    if (this.step !== 'AVOID_SHARK') {
      return false;
    }
    if (
      this.activeTutorialSharkId !== null &&
      sharkId !== this.activeTutorialSharkId
    ) {
      return false;
    }
    this.activeTutorialSharkId = null;
    this.retryMessage = null;
    this.step = 'FREE_PRACTICE';
    return true;
  }

  /**
   * Forgiving retry during Step 5: keeps the player at AVOID_SHARK instead of
   * restarting the guided tutorial from Step 1.
   */
  recordSharkCollisionInGuidedStep(): boolean {
    if (this.step !== 'AVOID_SHARK') {
      return false;
    }
    this.activeTutorialSharkId = null;
    this.retryMessage =
      'Shark hit! In the Daily Challenge that ends your run. Try dodging again!';
    return true;
  }

  getPayload(): TutorialStepPayload {
    const copy = STEP_COPY[this.step];
    const baseInstruction =
      this.inputModality === 'touch'
        ? copy.touchInstruction
        : copy.keyboardInstruction;

    const instruction =
      this.step === 'AVOID_SHARK' && this.retryMessage
        ? this.retryMessage
        : baseInstruction;

    return {
      step: this.step,
      title: copy.title,
      instruction,
      inputModality: this.inputModality,
    };
  }
}
