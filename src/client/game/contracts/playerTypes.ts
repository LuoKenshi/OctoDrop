import type {
  DailyAttemptPolicy,
  LeaderboardProvider,
} from './attemptPolicy';
import type {
  DailyChallengeConfig,
  ReefProgressSnapshot,
  ShareRunResponse,
} from '../../../shared/api';
import type { DevvitApiClient } from '../services/RedditApiClient';

export type PlayerState = 'IDLE' | 'SINKING' | 'BOOSTING' | 'DASHING';

export type FacingDirection = 'left' | 'right';

export type HorizontalDirection = 'left' | 'right';

export type TrashType = 'bottle' | 'ring' | 'can' | 'gear';

export type SharkDirection = 'left' | 'right';

export type SharkPattern = 'STRAIGHT' | 'SEABED_PATROL' | 'WAVE_SWIMMER';

export type SessionPhase = 'READY' | 'ACTIVE' | 'PAUSED' | 'ENDED';

export type NavigationScreen =
  | 'MAIN_MENU'
  | 'TUTORIAL_GUIDED'
  | 'TUTORIAL_PRACTICE'
  | 'DAILY_CHALLENGE'
  | 'LEADERBOARDS';

export type GameplayMode = 'DAILY_CHALLENGE' | 'TUTORIAL';

export type TutorialSubMode = 'GUIDED' | 'PRACTICE';

export type InputModality = 'keyboard' | 'touch';

export type TutorialStepId =
  | 'MOVE_HORIZONTAL'
  | 'BOOST_UPWARD'
  | 'DASH_HORIZONTAL'
  | 'COLLECT_TRASH'
  | 'AVOID_SHARK'
  | 'FREE_PRACTICE';

export type SessionEndReason = 'time_expired' | 'shark_collision';

export type DeathCause = 'shark_collision';

export interface Vector2Like {
  readonly x: number;
  readonly y: number;
}

export interface DashStatus {
  readonly isDashing: boolean;
  readonly canDash: boolean;
  readonly cooldownRemainingMs: number;
  readonly cooldownTotalMs: number;
  readonly dashRemainingMs: number;
}

export interface PlayerSnapshot {
  readonly state: PlayerState;
  readonly facing: FacingDirection;
  readonly isAlive: boolean;
  readonly position: Vector2Like;
  readonly velocity: Vector2Like;
  readonly dash: DashStatus;
}

export interface ScoreSnapshot {
  readonly score: number;
  readonly totalCollected: number;
  readonly bottlesCollected: number;
  readonly ringsCollected: number;
  readonly cansCollected: number;
  readonly gearsCollected: number;
  readonly plasticCollected: number;
  readonly totalMissed: number;
}

export interface SessionSnapshot {
  readonly phase: SessionPhase;
  readonly mode: GameplayMode;
  readonly tutorialSubMode: TutorialSubMode | null;
  readonly scoreSubmissionEligible: boolean;
  readonly isReady: boolean;
  readonly isActive: boolean;
  readonly isPaused: boolean;
  readonly isEnded: boolean;
  readonly isAlive: boolean;
  readonly endedBySharkCollision: boolean;
  readonly endReason: SessionEndReason | null;
  readonly seed: string;
  readonly durationMs: number | null;
  readonly elapsedMs: number;
  readonly remainingMs: number;
}

export interface RunResult {
  readonly seed: string;
  readonly mode: GameplayMode;
  readonly tutorialSubMode: TutorialSubMode | null;
  readonly scoreSubmissionEligible: boolean;
  readonly endReason: SessionEndReason;
  readonly survived: boolean;
  readonly score: number;
  readonly elapsedMs: number;
  readonly remainingMs: number;
  readonly bottlesCollected: number;
  readonly ringsCollected: number;
  readonly cansCollected: number;
  readonly gearsCollected: number;
  readonly totalCollected: number;
  readonly plasticCollected: number;
  readonly totalMissed: number;
}

export interface TrashSpawnedPayload {
  readonly id: number;
  readonly type: TrashType;
  readonly position: Vector2Like;
  readonly velocity: Vector2Like;
  readonly timestampMs: number;
}

export interface TrashCollectedPayload {
  readonly id: number;
  readonly type: TrashType;
  readonly pointsAwarded: number;
  readonly score: number;
  readonly stats: ScoreSnapshot;
  readonly position: Vector2Like;
  readonly timestampMs: number;
}

export interface TrashMissedPayload {
  readonly id: number;
  readonly type: TrashType;
  readonly stats: ScoreSnapshot;
  readonly position: Vector2Like;
  readonly timestampMs: number;
}

export interface SharkSpawnedPayload {
  readonly id: number;
  readonly pattern: SharkPattern;
  readonly direction: SharkDirection;
  readonly speed: number;
  readonly position: Vector2Like;
  readonly mouthToggleIntervalMs: number;
  readonly timestampMs: number;
}

export interface SharkDespawnedPayload {
  readonly id: number;
  readonly pattern: SharkPattern;
  readonly direction: SharkDirection;
  readonly position: Vector2Like;
  readonly timestampMs: number;
}

export interface PlayerDiedPayload {
  readonly cause: DeathCause;
  readonly sharkId: number;
  readonly sharkPattern: SharkPattern;
  readonly sharkDirection: SharkDirection;
  readonly position: Vector2Like;
  readonly timestampMs: number;
  readonly score: ScoreSnapshot;
}

export interface SessionTimerPayload {
  readonly elapsedMs: number;
  readonly remainingMs: number;
  readonly durationMs: number | null;
}

export interface NavigationChangedPayload {
  readonly previous: NavigationScreen;
  readonly current: NavigationScreen;
}

export interface TutorialStepPayload {
  readonly step: TutorialStepId;
  readonly title: string;
  readonly instruction: string;
  readonly inputModality: InputModality;
}

export interface SessionAbandonedPayload {
  readonly mode: GameplayMode;
  readonly tutorialSubMode: TutorialSubMode | null;
  readonly elapsedMs: number;
}

export interface SessionEndedPayload {
  readonly reason: SessionEndReason;
  readonly timestampMs: number;
  readonly player: PlayerSnapshot;
  readonly score: ScoreSnapshot;
  readonly session: SessionSnapshot;
  readonly result: RunResult;
}

export interface SessionResetPayload {
  readonly seed: string;
  readonly player: PlayerSnapshot;
  readonly score: ScoreSnapshot;
  readonly session: SessionSnapshot;
}

export type RunSubmissionStatus =
  | { readonly state: 'idle' }
  | { readonly state: 'submitting' }
  | {
      readonly state: 'submitted';
      readonly appliedMultiplier?: number;
      readonly nextMultiplier?: number;
      readonly allTimeTrash?: number;
      readonly validatedScore: number;
      readonly personalBest: number | null;
      readonly isNewPersonalBest: boolean;
      readonly rank: number | null;
      readonly trashContributed: number;
      readonly reef: ReefProgressSnapshot;
      readonly authenticated: boolean;
      readonly runId: string;
    }
  | {
      readonly state: 'error';
      readonly message: string;
      readonly canRetry: boolean;
    }
  | {
      readonly state: 'offline';
      readonly message: string;
    };

export interface GameplayEvents {
  'player:ready': PlayerSnapshot;
  'player:stateChanged': {
    readonly previous: PlayerState;
    readonly current: PlayerState;
    readonly snapshot: PlayerSnapshot;
  };
  'player:facingChanged': {
    readonly previous: FacingDirection;
    readonly current: FacingDirection;
    readonly snapshot: PlayerSnapshot;
  };
  'player:boosted': {
    readonly snapshot: PlayerSnapshot;
  };
  'player:dashed': {
    readonly direction: FacingDirection;
    readonly snapshot: PlayerSnapshot;
  };
  'player:dashCooldownChanged': DashStatus;
  'player:died': PlayerDiedPayload;
  'player:reset': PlayerSnapshot;
  'player:snapshot': PlayerSnapshot;
  'trash:spawned': TrashSpawnedPayload;
  'trash:collected': TrashCollectedPayload;
  'trash:missed': TrashMissedPayload;
  'shark:spawned': SharkSpawnedPayload;
  'shark:despawned': SharkDespawnedPayload;
  'score:changed': ScoreSnapshot;
  'session:started': SessionSnapshot;
  'session:paused': SessionSnapshot;
  'session:resumed': SessionSnapshot;
  'session:timerChanged': SessionTimerPayload;
  'session:ended': SessionEndedPayload;
  'session:reset': SessionResetPayload;
  'session:abandoned': SessionAbandonedPayload;
  'navigation:changed': NavigationChangedPayload;
  'tutorial:stepChanged': TutorialStepPayload;
  'daily:reefUpdated': ReefProgressSnapshot;
  'run:submissionChanged': RunSubmissionStatus;
}

export type GameplayEventKey = keyof GameplayEvents;

export type GameplayEventHandler<K extends GameplayEventKey> = (
  payload: GameplayEvents[K],
) => void;

export interface OctoDropEngineOptions {
  readonly seed?: string | number;
  readonly challengeDate?: string;
  readonly initialScreen?: NavigationScreen;
  readonly attemptPolicy?: DailyAttemptPolicy;
  readonly leaderboardProvider?: LeaderboardProvider;
  readonly apiClient?: DevvitApiClient | null;
  readonly initialReefProgress?: ReefProgressSnapshot | null;
  readonly onBootProgress?: (progress: number) => void;
  readonly onMenuReady?: () => void;
  readonly showTemporaryControls?: boolean;
  readonly showDebugHud?: boolean;
  readonly showDebugHitboxes?: boolean;
}

export interface OctoDropEngineApi {
  getCurrentScreen(): NavigationScreen;
  getGameplayMode(): GameplayMode;
  goToMainMenu(): void;
  startDailyChallenge(seed?: string | number): void;
  playAgainDailyChallenge(): void;
  retryRunSubmission(): void;
  shareLatestRunToComments(): Promise<ShareRunResponse>;
  getActiveChallenge(): DailyChallengeConfig;
  getReefProgress(): ReefProgressSnapshot | null;
  getRunSubmissionStatus(): RunSubmissionStatus;
  startTutorial(startInPractice?: boolean): void;
  openLeaderboards(): void;
  abandonRunToMainMenu(): void;
  getTutorialStep(): TutorialStepId | null;
  startSession(seed?: string | number): void;
  pauseSession(): void;
  resumeSession(): void;
  setHorizontalInput(direction: HorizontalDirection, active: boolean): void;
  triggerBoost(): void;
  triggerDash(): void;
  releaseAllInputs(): void;
  resetPlayer(): void;
  resetScore(): void;
  resetSession(seed?: string | number): void;
  setSeed(seed: string | number): void;
  getSeed(): string;
  getPlayerState(): PlayerState;
  getPlayerFacing(): FacingDirection;
  getDashStatus(): DashStatus;
  getPlayerSnapshot(): PlayerSnapshot;
  getScoreSnapshot(): ScoreSnapshot;
  getSessionSnapshot(): SessionSnapshot;
  getRemainingTimeMs(): number;
  getRunResult(): RunResult | null;
  on<K extends GameplayEventKey>(
    event: K,
    handler: GameplayEventHandler<K>,
  ): () => void;
  refreshScale(): void;
  destroy(): void;
}
