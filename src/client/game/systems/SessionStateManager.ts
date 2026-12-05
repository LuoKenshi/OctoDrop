import { SESSION_DURATION_MS } from '../config/constants';
import type {
  GameplayMode,
  RunResult,
  ScoreSnapshot,
  SessionEndReason,
  SessionPhase,
  SessionSnapshot,
  TutorialSubMode,
} from '../contracts/playerTypes';

export interface SessionAdvanceResult {
  readonly elapsedMs: number;
  readonly remainingMs: number;
  readonly expired: boolean;
}

export interface SessionModeConfigInput {
  readonly mode: GameplayMode;
  readonly tutorialSubMode: TutorialSubMode | null;
  readonly durationMs: number | null;
  readonly seed?: string | number;
}

/**
 * Complete session lifecycle manager supporting both timed 60-second
 * DAILY_CHALLENGE runs and unlimited-duration TUTORIAL runs:
 * READY -> ACTIVE <-> PAUSED -> ENDED (`time_expired` | `shark_collision`).
 * Countdown uses strictly accumulated active simulation time.
 */
export class SessionStateManager {
  private phase: SessionPhase = 'READY';
  private mode: GameplayMode;
  private tutorialSubMode: TutorialSubMode | null;
  private alive = true;
  private endReason: SessionEndReason | null = null;
  private seed: string;
  private durationMs: number | null;
  private elapsedMs = 0;
  private finalResult: RunResult | null = null;

  constructor(
    seed: string | number,
    durationMs: number | null = SESSION_DURATION_MS,
    mode: GameplayMode = 'DAILY_CHALLENGE',
    tutorialSubMode: TutorialSubMode | null = null,
  ) {
    this.seed = String(seed);
    this.durationMs = durationMs;
    this.mode = mode;
    this.tutorialSubMode = tutorialSubMode;
  }

  configureMode({
    mode,
    tutorialSubMode,
    durationMs,
    seed,
  }: SessionModeConfigInput): SessionSnapshot {
    this.mode = mode;
    this.tutorialSubMode = tutorialSubMode;
    this.durationMs = durationMs;
    return this.reset(seed);
  }

  setTutorialSubMode(subMode: TutorialSubMode | null): void {
    this.tutorialSubMode = this.mode === 'TUTORIAL' ? subMode : null;
  }

  getMode(): GameplayMode {
    return this.mode;
  }

  getTutorialSubMode(): TutorialSubMode | null {
    return this.tutorialSubMode;
  }

  isScoreSubmissionEligible(): boolean {
    return this.mode === 'DAILY_CHALLENGE';
  }

  isReady(): boolean {
    return this.phase === 'READY';
  }

  isActive(): boolean {
    return this.phase === 'ACTIVE';
  }

  isPaused(): boolean {
    return this.phase === 'PAUSED';
  }

  isEnded(): boolean {
    return this.phase === 'ENDED';
  }

  isAlive(): boolean {
    return this.alive;
  }

  start(seed?: string | number): SessionSnapshot {
    if (seed !== undefined) {
      this.seed = String(seed);
    }
    this.phase = 'ACTIVE';
    this.alive = true;
    this.endReason = null;
    this.elapsedMs = 0;
    this.finalResult = null;
    return this.getSnapshot();
  }

  pause(): boolean {
    if (this.phase !== 'ACTIVE') {
      return false;
    }
    this.phase = 'PAUSED';
    return true;
  }

  resume(): boolean {
    if (this.phase !== 'PAUSED') {
      return false;
    }
    this.phase = 'ACTIVE';
    return true;
  }

  advance(deltaMs: number): SessionAdvanceResult {
    if (this.phase !== 'ACTIVE' || deltaMs <= 0) {
      return {
        elapsedMs: this.getElapsedMs(),
        remainingMs: this.getRemainingMs(),
        expired: false,
      };
    }

    if (this.durationMs === null) {
      this.elapsedMs += deltaMs;
      return {
        elapsedMs: this.getElapsedMs(),
        remainingMs: 0,
        expired: false,
      };
    }

    this.elapsedMs = Math.min(this.durationMs, this.elapsedMs + deltaMs);
    const remainingMs = this.getRemainingMs();

    return {
      elapsedMs: this.getElapsedMs(),
      remainingMs,
      expired: this.elapsedMs >= this.durationMs,
    };
  }

  /**
   * Idempotently finalizes the run and freezes an immutable RunResult snapshot.
   */
  end(
    reason: SessionEndReason,
    score: ScoreSnapshot,
  ): { readonly session: SessionSnapshot; readonly result: RunResult } | null {
    if (this.phase === 'ENDED' || this.phase === 'READY') {
      return null;
    }

    this.phase = 'ENDED';
    this.endReason = reason;
    this.alive = reason === 'time_expired';

    const elapsedMs = this.getElapsedMs();
    const remainingMs = this.getRemainingMs();
    const scoreSubmissionEligible = this.isScoreSubmissionEligible();

    this.finalResult = Object.freeze({
      seed: this.seed,
      mode: this.mode,
      tutorialSubMode: this.tutorialSubMode,
      scoreSubmissionEligible,
      endReason: reason,
      survived: reason === 'time_expired',
      score: score.score,
      elapsedMs,
      remainingMs,
      bottlesCollected: score.bottlesCollected,
      ringsCollected: score.ringsCollected,
      cansCollected: score.cansCollected,
      gearsCollected: score.gearsCollected,
      totalCollected: score.totalCollected,
      plasticCollected: score.plasticCollected,
      totalMissed: score.totalMissed,
    });

    return {
      session: this.getSnapshot(),
      result: { ...this.finalResult },
    };
  }

  /**
   * Abandons an active or paused session cleanly without finalizing a RunResult.
   */
  abandon(): { readonly elapsedMs: number; readonly mode: GameplayMode; readonly tutorialSubMode: TutorialSubMode | null } {
    const elapsedMs = this.getElapsedMs();
    const mode = this.mode;
    const tutorialSubMode = this.tutorialSubMode;
    this.reset();
    return { elapsedMs, mode, tutorialSubMode };
  }

  reset(seed?: string | number): SessionSnapshot {
    if (seed !== undefined) {
      this.seed = String(seed);
    }
    this.phase = 'READY';
    this.alive = true;
    this.endReason = null;
    this.elapsedMs = 0;
    this.finalResult = null;
    return this.getSnapshot();
  }

  getSeed(): string {
    return this.seed;
  }

  getDurationMs(): number | null {
    return this.durationMs;
  }

  getElapsedMs(): number {
    return Math.round(this.elapsedMs);
  }

  getRemainingMs(): number {
    if (this.durationMs === null) {
      return 0;
    }
    return Math.max(0, Math.round(this.durationMs - this.elapsedMs));
  }

  getRunResult(): RunResult | null {
    return this.finalResult ? { ...this.finalResult } : null;
  }

  getSnapshot(): SessionSnapshot {
    const elapsedMs = this.getElapsedMs();
    const remainingMs = this.getRemainingMs();

    return {
      phase: this.phase,
      mode: this.mode,
      tutorialSubMode: this.tutorialSubMode,
      scoreSubmissionEligible: this.isScoreSubmissionEligible(),
      isReady: this.phase === 'READY',
      isActive: this.phase === 'ACTIVE',
      isPaused: this.phase === 'PAUSED',
      isEnded: this.phase === 'ENDED',
      isAlive: this.alive,
      endedBySharkCollision:
        this.phase === 'ENDED' && this.endReason === 'shark_collision',
      endReason: this.endReason,
      seed: this.seed,
      durationMs: this.durationMs,
      elapsedMs,
      remainingMs,
    };
  }
}
