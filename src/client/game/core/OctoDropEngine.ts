import Phaser from 'phaser';
import type {
  DailyChallengeConfig,
  DailyInitResponse,
  ReefProgressSnapshot,
  ShareRunResponse,
} from '../../../shared/api';
import {
  buildDailyChallengeConfig,
  CHALLENGE_CONFIG_VERSION,
  DAILY_CHALLENGE_DURATION_MS,
} from '../../../shared/challenge';
import { SCENE_KEYS } from '../config/constants';
import { getCanvasSize } from '../config/viewport';
import { createPhaserConfig } from '../config/gameConfig';
import { getModeConfig } from '../config/modeConfig';
import { MOVEMENT_CONFIG, PLAYER_SPAWN_POSITION } from '../config/movementConfig';
import {
  UnavailableLeaderboardProvider,
  UnlimitedDailyAttemptPolicy,
  type DailyAttemptPolicy,
  type LeaderboardProvider,
} from '../contracts/attemptPolicy';
import type {
  DashStatus,
  FacingDirection,
  GameplayEventHandler,
  GameplayEventKey,
  GameplayEvents,
  GameplayMode,
  HorizontalDirection,
  NavigationScreen,
  OctoDropEngineApi,
  OctoDropEngineOptions,
  PlayerSnapshot,
  PlayerState,
  RunResult,
  RunSubmissionStatus,
  ScoreSnapshot,
  SessionEndReason,
  SessionSnapshot,
  TutorialStepId,
} from '../contracts/playerTypes';
import type { OctopusPlayer } from '../entities/OctopusPlayer';
import { InputController } from '../input/InputController';
import { BootScene } from '../scenes/BootScene';
import { LeaderboardScene } from '../scenes/LeaderboardScene';
import { MainMenuScene } from '../scenes/MainMenuScene';
import { PlayScene } from '../scenes/PlayScene';
import type { DevvitApiClient } from '../services/RedditApiClient';
import { SessionStateManager } from '../systems/SessionStateManager';
import type {
  SharkCollisionInfo,
  SharkManager,
} from '../systems/SharkManager';
import type { TrashManager } from '../systems/TrashManager';
import type { TutorialStateMachine } from '../systems/TutorialStateMachine';
import { TypedEventBus } from './EventBus';
import { createPracticeSeed } from './PracticeSeed';

const DEFAULT_DASH_STATUS: DashStatus = {
  isDashing: false,
  canDash: true,
  cooldownRemainingMs: 0,
  cooldownTotalMs: MOVEMENT_CONFIG.dashCooldownMs,
  dashRemainingMs: 0,
};

const DEFAULT_SNAPSHOT: PlayerSnapshot = {
  state: 'IDLE',
  facing: MOVEMENT_CONFIG.initialFacing,
  isAlive: true,
  position: {
    x: PLAYER_SPAWN_POSITION.x,
    y: PLAYER_SPAWN_POSITION.y,
  },
  velocity: { x: 0, y: 0 },
  dash: DEFAULT_DASH_STATUS,
};

const DEFAULT_SCORE_SNAPSHOT: ScoreSnapshot = {
  score: 0,
  totalCollected: 0,
  bottlesCollected: 0,
  ringsCollected: 0,
  cansCollected: 0,
  gearsCollected: 0,
  plasticCollected: 0,
  totalMissed: 0,
};

type CapturedCompetitiveRun = {
  readonly token: number;
  readonly runId: string | null;
  readonly challenge: DailyChallengeConfig;
  readonly result: RunResult;
};

/**
 * Facade owning the single Phaser.Game instance, scene navigation,
 * unlimited Daily Challenge lifecycle, server-authoritative seed/run tracking,
 * Today's Reef updates, and Share-to-Comments integration.
 */
export class OctoDropEngine implements OctoDropEngineApi {
  private readonly parentElement: HTMLElement;
  private readonly eventBus = new TypedEventBus<GameplayEvents>();
  private readonly inputController = new InputController();
  private readonly sessionStateManager: SessionStateManager;
  private readonly attemptPolicy: DailyAttemptPolicy;
  private readonly leaderboardProvider: LeaderboardProvider;
  private readonly apiClient: DevvitApiClient | null;
  private readonly game: Phaser.Game;

  private readonly mainMenuScene: MainMenuScene;
  private readonly playScene: PlayScene;
  private mountedSceneKey: string = SCENE_KEYS.BOOT;
  private nextSceneKey: string | null = null;
  private activeChallenge: DailyChallengeConfig;
  private dailySeed: string;
  private runMultiplier = 1;
  private latestReefProgress: ReefProgressSnapshot | null;
  private latestPersonalBest: number | null = null;
  private activeRunId: string | null = null;
  private runToken = 0;
  private lastCompetitiveRun: CapturedCompetitiveRun | null = null;
  private submissionStatus: RunSubmissionStatus = { state: 'idle' };

  private practiceSequence = 0;
  private currentScreen: NavigationScreen;
  private pendingStartOnPlayReady = false;
  private fallbackOverlay: HTMLElement | null = null;

  private player: OctopusPlayer | null = null;
  private trashManager: TrashManager | null = null;
  private sharkManager: SharkManager | null = null;
  private tutorialStateMachine: TutorialStateMachine | null = null;
  private destroyed = false;

  constructor(parent: HTMLElement, options: OctoDropEngineOptions = {}) {
    this.parentElement = parent;
    const localDefaultChallenge = buildDailyChallengeConfig();
    const initialChallengeDate =
      options.challengeDate ?? localDefaultChallenge.challengeDate;
    this.dailySeed = String(options.seed ?? localDefaultChallenge.seed);
    this.activeChallenge = {
      challengeDate: initialChallengeDate,
      seed: this.dailySeed,
      configVersion: CHALLENGE_CONFIG_VERSION,
      durationMs: DAILY_CHALLENGE_DURATION_MS,
    };

    this.currentScreen = options.initialScreen ?? 'MAIN_MENU';
    this.apiClient = options.apiClient ?? null;
    this.latestReefProgress = options.initialReefProgress ?? null;
    this.attemptPolicy =
      options.attemptPolicy ?? new UnlimitedDailyAttemptPolicy();
    this.leaderboardProvider =
      options.leaderboardProvider ??
      this.apiClient ??
      new UnavailableLeaderboardProvider();

    const initialMode: GameplayMode =
      this.currentScreen === 'TUTORIAL_GUIDED' ||
      this.currentScreen === 'TUTORIAL_PRACTICE'
        ? 'TUTORIAL'
        : 'DAILY_CHALLENGE';
    const initialModeConfig = getModeConfig(initialMode);
    const initialSubMode =
      this.currentScreen === 'TUTORIAL_PRACTICE'
        ? 'PRACTICE'
        : initialModeConfig.defaultTutorialSubMode;

    this.sessionStateManager = new SessionStateManager(
      initialMode === 'TUTORIAL'
        ? createPracticeSeed(++this.practiceSequence)
        : this.dailySeed,
      initialModeConfig.durationMs,
      initialMode,
      initialSubMode,
    );

    if (
      this.currentScreen === 'DAILY_CHALLENGE' ||
      this.currentScreen === 'TUTORIAL_GUIDED' ||
      this.currentScreen === 'TUTORIAL_PRACTICE'
    ) {
      this.pendingStartOnPlayReady = true;
    }

    const bootScene = new BootScene({
      getInitialScreen: () => this.currentScreen,
      ...(options.onBootProgress
        ? { onProgress: options.onBootProgress }
        : {}),
      ...(options.onMenuReady ? { onMenuReady: options.onMenuReady } : {}),
      onLoadError: (error) => this.showNavigationFallback(SCENE_KEYS.BOOT, error),
      startScene: (key) => this.switchScene(key),
    });

    this.mainMenuScene = new MainMenuScene({
      onPlayRequested: () => this.startDailyChallengeAsync(),
      onTutorialRequested: () => this.startTutorial(false),
      onLeaderboardsRequested: () => this.openLeaderboards(),
      getReefProgress: () => this.latestReefProgress,
      getPersonalBest: () => this.latestPersonalBest,
    });

    const leaderboardScene = new LeaderboardScene({
      getDailySeed: () => this.dailySeed,
      getChallengeDate: () => this.activeChallenge.challengeDate,
      leaderboardProvider: this.leaderboardProvider,
      onBackRequested: () => this.goToMainMenu(),
    });

    this.playScene = new PlayScene({
      inputController: this.inputController,
      eventBus: this.eventBus,
      sessionStateManager: this.sessionStateManager,
      showTemporaryControls: options.showTemporaryControls ?? true,
      showDebugHud: options.showDebugHud ?? true,
      showDebugHitboxes: options.showDebugHitboxes ?? false,
      onAssetLoadError: (error) =>
        this.showNavigationFallback(SCENE_KEYS.PLAY, error),
      onSystemsAttached: ({
        player,
        trashManager,
        sharkManager,
        tutorialStateMachine,
      }) => {
        this.player = player;
        this.trashManager = trashManager;
        this.sharkManager = sharkManager;
        this.tutorialStateMachine = tutorialStateMachine;
      },
      onSceneReady: () => {
        if (this.pendingStartOnPlayReady) {
          this.pendingStartOnPlayReady = false;
          this.startSession(this.sessionStateManager.getSeed());
        }
      },
      onPauseRequested: () => {
        this.pauseSession();
      },
      onPauseToggleRequested: () => {
        if (this.sessionStateManager.isActive()) {
          this.pauseSession();
        } else if (this.sessionStateManager.isPaused()) {
          this.resumeSession();
        }
      },
      onQuitToMenuRequested: () => {
        this.abandonRunToMainMenu();
      },
      onPracticeRetryRequested: () => {
        this.startTutorial(true);
      },
      onPlayAgainRequested: () => {
        this.playAgainDailyChallenge();
      },
      onRetrySubmissionRequested: () => {
        this.retryRunSubmission();
      },
      onShareRequested: () => this.shareLatestRunToComments(),
      onPracticeModeEntered: () => {
        this.setScreen('TUTORIAL_PRACTICE');
      },
      onSessionEndRequested: (reason, sharkInfo) => {
        this.endSession(reason, sharkInfo);
      },
    });

    this.game = new Phaser.Game(
      createPhaserConfig(parent, [
        bootScene,
        this.mainMenuScene,
        leaderboardScene,
        this.playScene,
      ]),
    );
    // Phaser's default parent measurement includes CSS rotation. Layout needs the
    // untransformed box, while pointer mapping continues to use the visual bounds.
    this.game.scale.getParentBounds = () => {
      const size = this.game.scale.parentSize;
      const changed = size.width !== parent.clientWidth || size.height !== parent.clientHeight;
      size.setSize(parent.clientWidth, parent.clientHeight);
      return changed;
    };
    const input = this.game.input;
    const transform = input.transformPointer.bind(input);
    input.transformPointer = (pointer, pageX, pageY, wasMove) => {
      if (parent.hasAttribute('data-rotated')) {
        const rect = this.game.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const u = (pageY - window.scrollY - rect.top) / rect.height;
        const v = (rect.right - (pageX - window.scrollX)) / rect.width;
        const bounds = this.game.scale.canvasBounds;
        pageX = bounds.x + u * bounds.width;
        pageY = bounds.y + v * bounds.height;
      }
      transform(pointer, pageX, pageY, wasMove);
    };
  }

  /**
   * Synchronizes server daily state without overwriting an already in-progress gameplay run.
   */
  applyRemoteDailyInit(init: DailyInitResponse): void {
    if (this.destroyed) {
      return;
    }
    this.latestReefProgress = (init.personal?.reef ?? init.reef);
    this.eventBus.emit('daily:reefUpdated', (init.personal?.reef ?? init.reef));

    // Do not change seed mid-run across active/paused sessions; update on menu or next run.
    if (
      this.currentScreen === 'MAIN_MENU' ||
      this.currentScreen === 'LEADERBOARDS'
    ) {
      this.activeChallenge = init.challenge;
      this.dailySeed = init.challenge.seed;
    }

    if (init.leaderboard.currentUser?.score !== undefined && init.leaderboard.currentUser?.score !== null) {
      this.latestPersonalBest = init.leaderboard.currentUser.score;
    }

    this.mainMenuScene.refreshReefProgress((init.personal?.reef ?? init.reef), this.latestPersonalBest);
  }

  getActiveChallenge(): DailyChallengeConfig {
    return this.activeChallenge;
  }

  getReefProgress(): ReefProgressSnapshot | null {
    return this.latestReefProgress;
  }

  getRunSubmissionStatus(): RunSubmissionStatus {
    return this.submissionStatus;
  }

  getCurrentScreen(): NavigationScreen {
    return this.currentScreen;
  }

  getGameplayMode(): GameplayMode {
    return this.sessionStateManager.getMode();
  }

  getTutorialStep(): TutorialStepId | null {
    return this.tutorialStateMachine?.getStep() ?? null;
  }

  goToMainMenu(): void {
    if (this.destroyed) {
      return;
    }
    this.runToken += 1;
    this.activeRunId = null;
    this.lastCompetitiveRun = null;
    this.submissionStatus = { state: 'idle' };
    this.stopActiveGameplayToReady();
    this.setScreen('MAIN_MENU');
    this.switchScene(SCENE_KEYS.MAIN_MENU);
    void this.apiClient?.fetchDailyInit().then(init => this.applyRemoteDailyInit(init)).catch(() => {
      // Preserve last known reef progress on transient offline blips.
    });
  }

  openLeaderboards(): void {
    if (this.destroyed) {
      return;
    }
    this.stopActiveGameplayToReady();
    this.setScreen('LEADERBOARDS');
    this.switchScene(SCENE_KEYS.LEADERBOARDS);
  }

  startDailyChallenge(seed?: string | number): void {
    void this.startDailyChallengeAsync(seed);
  }

  playAgainDailyChallenge(): void {
    if (this.destroyed) {
      return;
    }
    void this.startDailyChallengeAsync();
  }

  private async startDailyChallengeAsync(seedOverride?: string | number): Promise<void> {
    if (this.destroyed) {
      return;
    }

    const token = ++this.runToken;
    this.activeRunId = null;
    this.lastCompetitiveRun = null;
    this.submissionStatus = { state: 'idle' };

    if (seedOverride !== undefined) {
      this.dailySeed = String(seedOverride);
      this.activeChallenge = {
        ...this.activeChallenge,
        seed: this.dailySeed,
      };
    } else if (this.apiClient) {
      const outcome = await this.apiClient.startDailyRun(
        this.activeChallenge.challengeDate,
      );
      if (this.destroyed || token !== this.runToken) {
        return;
      }
      if (outcome.tracked) {
        this.runMultiplier = outcome.multiplier;
        this.activeChallenge = outcome.challenge;
        this.dailySeed = outcome.challenge.seed;
        this.activeRunId = outcome.runId;
      } else {
        this.showNavigationFallback(SCENE_KEYS.MAIN_MENU, new Error(outcome.reason),
          'Could not start a daily attempt. Check your connection and try PLAY again.');
        return;
      }
    } else {
      const refreshedLocal = buildDailyChallengeConfig();
      this.activeChallenge = refreshedLocal;
      this.dailySeed = refreshedLocal.seed;
    }

    const eligibility = await Promise.resolve(
      this.attemptPolicy.checkEligibility(this.dailySeed, 'DAILY_CHALLENGE'),
    );
    if (this.destroyed || token !== this.runToken || !eligibility.eligible) {
      return;
    }

    this.launchDailyChallengeNow();
  }

  startTutorial(startInPractice = false): void {
    if (this.destroyed) {
      return;
    }

    this.runToken += 1;
    this.activeRunId = null;
    this.lastCompetitiveRun = null;
    this.submissionStatus = { state: 'idle' };
    this.inputController.releaseAll();
    this.practiceSequence += 1;
    const practiceSeed = createPracticeSeed(this.practiceSequence);
    const config = getModeConfig('TUTORIAL');
    const subMode = startInPractice ? 'PRACTICE' : 'GUIDED';

    this.sessionStateManager.configureMode({
      mode: 'TUTORIAL',
      tutorialSubMode: subMode,
      durationMs: config.durationMs,
      seed: practiceSeed,
    });

    this.pendingStartOnPlayReady = true;
    this.setScreen(startInPractice ? 'TUTORIAL_PRACTICE' : 'TUTORIAL_GUIDED');
    this.switchScene(SCENE_KEYS.PLAY);
  }

  abandonRunToMainMenu(): void {
    if (this.destroyed) {
      return;
    }

    if (
      this.sessionStateManager.isActive() ||
      this.sessionStateManager.isPaused()
    ) {
      const abandoned = this.sessionStateManager.abandon();
      this.eventBus.emit('session:abandoned', abandoned);
    }

    this.goToMainMenu();
  }

  startSession(seed?: string | number): void {
    if (this.destroyed) {
      return;
    }

    const session = this.sessionStateManager.start(seed);
    const activeSeed = session.seed;
    const modeConfig = getModeConfig(session.mode);
    const isGuidedTutorial =
      session.mode === 'TUTORIAL' && session.tutorialSubMode === 'GUIDED';

    this.inputController.releaseAll();
    this.player?.reset(true);
    this.trashManager?.setMultiplier(session.mode === 'DAILY_CHALLENGE' ? this.runMultiplier : 1);
    this.trashManager?.reset(activeSeed, !isGuidedTutorial);
    this.sharkManager?.reset(
      activeSeed,
      modeConfig.sharkTiers,
      !isGuidedTutorial,
    );

    this.eventBus.emit('session:timerChanged', {
      elapsedMs: session.elapsedMs,
      remainingMs: session.remainingMs,
      durationMs: session.durationMs,
    });
    this.eventBus.emit('session:started', session);
  }

  pauseSession(): void {
    if (this.destroyed || !this.sessionStateManager.pause()) {
      return;
    }

    this.inputController.releaseAll();
    this.player?.setActiveSimulation(false);
    this.trashManager?.setPaused(true);
    this.sharkManager?.setPaused(true);

    this.eventBus.emit('session:paused', this.sessionStateManager.getSnapshot());
  }

  resumeSession(): void {
    if (this.destroyed || !this.sessionStateManager.resume()) {
      return;
    }

    this.inputController.releaseAll();
    this.player?.setActiveSimulation(true);
    this.trashManager?.setPaused(false);
    this.sharkManager?.setPaused(false);

    this.eventBus.emit(
      'session:resumed',
      this.sessionStateManager.getSnapshot(),
    );
  }

  retryRunSubmission(): void {
    if (
      this.destroyed ||
      !this.lastCompetitiveRun ||
      this.submissionStatus.state === 'submitting'
    ) {
      return;
    }
    void this.submitCompetitiveRun(this.lastCompetitiveRun);
  }

  async shareLatestRunToComments(): Promise<ShareRunResponse> {
    if (
      !this.apiClient ||
      this.submissionStatus.state !== 'submitted'
    ) {
      return {
        ok: false,
        status: 'failed',
        message: 'Wait for your run to finish saving before sharing.',
        fallbackText: '',
      };
    }
    return this.apiClient.shareRunToComments(this.submissionStatus.runId);
  }

  setHorizontalInput(direction: HorizontalDirection, active: boolean): void {
    if (this.destroyed || !this.sessionStateManager.isActive()) {
      return;
    }
    this.inputController.setExternalHorizontal(direction, active);
  }

  triggerBoost(): void {
    if (this.destroyed || !this.sessionStateManager.isActive()) {
      return;
    }
    this.inputController.queueBoost();
  }

  triggerDash(): void {
    if (this.destroyed || !this.sessionStateManager.isActive()) {
      return;
    }
    this.inputController.queueDash();
  }

  releaseAllInputs(): void {
    this.inputController.releaseAll();
  }

  resetPlayer(): void {
    if (this.destroyed) {
      return;
    }
    this.inputController.releaseAll();
    this.player?.reset(this.sessionStateManager.isActive());
  }

  resetScore(): void {
    if (this.destroyed) {
      return;
    }
    this.trashManager?.resetScore();
  }

  resetSession(seed?: string | number): void {
    if (this.destroyed) {
      return;
    }

    const session = this.sessionStateManager.reset(seed);
    const activeSeed = session.seed;
    const modeConfig = getModeConfig(session.mode);
    const isGuidedTutorial =
      session.mode === 'TUTORIAL' && session.tutorialSubMode === 'GUIDED';

    this.inputController.releaseAll();
    this.player?.reset(false);
    this.trashManager?.setMultiplier(session.mode === 'DAILY_CHALLENGE' ? this.runMultiplier : 1);
    this.trashManager?.reset(activeSeed, !isGuidedTutorial);
    this.sharkManager?.reset(
      activeSeed,
      modeConfig.sharkTiers,
      !isGuidedTutorial,
    );

    this.eventBus.emit('session:timerChanged', {
      elapsedMs: session.elapsedMs,
      remainingMs: session.remainingMs,
      durationMs: session.durationMs,
    });
    this.eventBus.emit('session:reset', {
      seed: activeSeed,
      player: this.getPlayerSnapshot(),
      score: this.getScoreSnapshot(),
      session,
    });
  }

  setSeed(seed: string | number): void {
    this.dailySeed = String(seed);
    this.activeChallenge = {
      ...this.activeChallenge,
      seed: this.dailySeed,
    };
    this.resetSession(this.dailySeed);
  }

  getSeed(): string {
    return this.sessionStateManager.getSeed();
  }

  getPlayerState(): PlayerState {
    return this.player?.getState() ?? 'IDLE';
  }

  getPlayerFacing(): FacingDirection {
    return this.player?.getFacing() ?? MOVEMENT_CONFIG.initialFacing;
  }

  getDashStatus(): DashStatus {
    return this.player?.getDashStatus() ?? DEFAULT_DASH_STATUS;
  }

  getPlayerSnapshot(): PlayerSnapshot {
    return this.player?.getSnapshot() ?? DEFAULT_SNAPSHOT;
  }

  getScoreSnapshot(): ScoreSnapshot {
    return this.trashManager?.getScoreSnapshot() ?? DEFAULT_SCORE_SNAPSHOT;
  }

  getSessionSnapshot(): SessionSnapshot {
    return this.sessionStateManager.getSnapshot();
  }

  getRemainingTimeMs(): number {
    return this.sessionStateManager.getRemainingMs();
  }

  getRunResult(): RunResult | null {
    return this.sessionStateManager.getRunResult();
  }

  on<K extends GameplayEventKey>(
    event: K,
    handler: GameplayEventHandler<K>,
  ): () => void {
    return this.eventBus.on(event, handler);
  }

  refreshScale(): void {
    if (this.destroyed || !this.game.scale.canvas) {
      return;
    }
    const scale = this.game.scale;
    const host = this.parentElement;
    const expanded = host.hasAttribute('data-expanded') && this.currentScreen !== 'LEADERBOARDS';
    const size = getCanvasSize(host.clientWidth, host.clientHeight, expanded);
    scale.getParentBounds();
    if (scale.gameSize.width !== size.width || scale.gameSize.height !== size.height) {
      scale.setGameSize(size.width, size.height);
    } else {
      scale.refresh();
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.runToken += 1;
    this.pendingStartOnPlayReady = false;
    this.clearFallbackOverlay();
    this.inputController.releaseAll();
    this.player = null;
    this.trashManager = null;
    this.sharkManager = null;
    this.tutorialStateMachine = null;
    this.game.destroy(true);
    this.eventBus.clear();
  }

  private launchDailyChallengeNow(): void {
    this.inputController.releaseAll();
    const config = getModeConfig('DAILY_CHALLENGE');
    this.sessionStateManager.configureMode({
      mode: 'DAILY_CHALLENGE',
      tutorialSubMode: null,
      durationMs: config.durationMs,
      seed: this.dailySeed,
    });

    this.pendingStartOnPlayReady = true;
    this.setScreen('DAILY_CHALLENGE');
    this.switchScene(SCENE_KEYS.PLAY);
  }

  private stopActiveGameplayToReady(): void {
    this.pendingStartOnPlayReady = false;
    this.inputController.releaseAll();
    this.sessionStateManager.reset();
  }

  private setScreen(nextScreen: NavigationScreen): void {
    if (this.currentScreen === nextScreen) {
      return;
    }
    const previous = this.currentScreen;
    this.currentScreen = nextScreen;
    this.parentElement.toggleAttribute('data-gameplay', nextScreen === 'DAILY_CHALLENGE' || nextScreen.startsWith('TUTORIAL'));
    this.refreshScale();
    this.eventBus.emit('navigation:changed', {
      previous,
      current: nextScreen,
    });
  }

  private switchScene(targetKey: string): void {
    if (this.nextSceneKey === null) {
      this.game.events.once(Phaser.Core.Events.STEP, this.applySceneChange, this);
    }
    this.nextSceneKey = targetKey;
  }

  private applySceneChange(): void {
    const targetKey = this.nextSceneKey;
    this.nextSceneKey = null;
    if (this.destroyed || targetKey === null) {
      return;
    }

    this.clearFallbackOverlay();
    try {
      if (this.mountedSceneKey === SCENE_KEYS.PLAY) {
        this.playScene.leaveSession();
      }
      this.game.scene.stop(this.mountedSceneKey);
      this.mountedSceneKey = targetKey;
      this.game.scene.start(targetKey);

    } catch (error) {
      this.showNavigationFallback(targetKey, error);
    }
  }

  private clearFallbackOverlay(): void {
    if (this.fallbackOverlay) {
      this.fallbackOverlay.remove();
      this.fallbackOverlay = null;
    }
  }

  private showNavigationFallback(targetKey: string, error: unknown, description?: string): void {
    console.error(
      `[OctoDrop] Navigation transition to "${targetKey}" failed:`,
      error,
    );
    this.clearFallbackOverlay();

    const overlay = document.createElement('div');
    overlay.style.position = 'fixed';
    overlay.style.inset = '0';
    overlay.style.display = 'flex';
    overlay.style.flexDirection = 'column';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.style.gap = '12px';
    overlay.style.padding = '20px';
    overlay.style.backgroundColor = 'rgba(6, 24, 38, 0.94)';
    overlay.style.color = '#e7f6ff';
    overlay.style.zIndex = '9999';
    overlay.style.textAlign = 'center';

    const message = document.createElement('p');
    const loading = targetKey === SCENE_KEYS.BOOT || targetKey === SCENE_KEYS.PLAY;
    message.textContent = description ?? (loading
      ? 'Octo Drop could not load all required ocean artwork.'
      : 'Navigation interrupted. Return to the Main Menu to continue.');
    message.style.margin = '0';
    message.style.fontSize = '15px';

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.textContent =
      targetKey === SCENE_KEYS.BOOT
        ? 'Retry Loading'
        : targetKey === SCENE_KEYS.PLAY
          ? 'Return to Menu'
          : 'Return to Main Menu';
    retryBtn.style.padding = '10px 20px';
    retryBtn.style.borderRadius = '999px';
    retryBtn.style.border = '2px solid #a8e6ff';
    retryBtn.style.backgroundColor = '#2298c6';
    retryBtn.style.color = '#ffffff';
    retryBtn.style.fontWeight = '700';
    retryBtn.style.cursor = 'pointer';
    retryBtn.addEventListener('click', () => {
      if (targetKey === SCENE_KEYS.BOOT) {
        this.switchScene(SCENE_KEYS.BOOT);
      } else {
        this.goToMainMenu();
      }
    });

    overlay.append(message, retryBtn);
    this.parentElement.appendChild(overlay);
    this.fallbackOverlay = overlay;
  }

  private endSession(
    reason: SessionEndReason,
    sharkInfo?: SharkCollisionInfo,
  ): void {
    const score = this.getScoreSnapshot();
    const finalized = this.sessionStateManager.end(reason, score);
    if (!finalized) {
      return;
    }

    const died = reason === 'shark_collision';
    this.inputController.releaseAll();
    this.player?.freezeOnEnd(died);
    this.trashManager?.freezeAll();
    this.sharkManager?.freezeAll();

    const playerSnapshot = this.getPlayerSnapshot();

    this.eventBus.emit('session:timerChanged', {
      elapsedMs: finalized.session.elapsedMs,
      remainingMs: finalized.session.remainingMs,
      durationMs: finalized.session.durationMs,
    });

    if (died && sharkInfo) {
      this.eventBus.emit('player:died', {
        cause: 'shark_collision',
        sharkId: sharkInfo.sharkId,
        sharkPattern: sharkInfo.pattern,
        sharkDirection: sharkInfo.direction,
        position: sharkInfo.position,
        timestampMs: sharkInfo.timestampMs,
        score,
      });
    }

    if (finalized.result.mode === 'DAILY_CHALLENGE') {
      const captured: CapturedCompetitiveRun = {
        token: this.runToken,
        runId: this.activeRunId,
        challenge: { ...this.activeChallenge },
        result: finalized.result,
      };
      this.lastCompetitiveRun = captured;

      this.eventBus.emit('session:ended', {
        reason,
        timestampMs: finalized.session.elapsedMs,
        player: playerSnapshot,
        score,
        session: finalized.session,
        result: finalized.result,
      });

      if (captured.runId && this.apiClient) {
        void this.submitCompetitiveRun(captured);
      } else {
        this.setSubmissionStatus({
          state: 'offline',
          message: 'Offline preview — score not submitted.',
        });
      }
      return;
    }

    this.eventBus.emit('session:ended', {
      reason,
      timestampMs: finalized.session.elapsedMs,
      player: playerSnapshot,
      score,
      session: finalized.session,
      result: finalized.result,
    });
  }

  private async submitCompetitiveRun(
    captured: CapturedCompetitiveRun,
  ): Promise<void> {
    if (!this.apiClient || !captured.runId) {
      return;
    }

    this.setSubmissionStatus({ state: 'submitting' });
    try {
      const response = await this.apiClient.finalizeDailyRun({
        runId: captured.runId,
        challengeDate: captured.challenge.challengeDate,
        seed: captured.challenge.seed,
        mode: 'DAILY_CHALLENGE',
        endReason: captured.result.endReason,
        elapsedMs: captured.result.elapsedMs,
        remainingMs: captured.result.remainingMs,
        bottlesCollected: captured.result.bottlesCollected,
        ringsCollected: captured.result.ringsCollected,
        cansCollected: captured.result.cansCollected,
        gearsCollected: captured.result.gearsCollected,
        plasticCollected: captured.result.plasticCollected,
        totalMissed: captured.result.totalMissed,
        claimedScore: captured.result.score,
      });

      if (this.destroyed || captured.token !== this.runToken) {
        return;
      }

      this.latestReefProgress = (response.personal?.reef ?? response.reef);
      if (response.personalBest !== null) {
        this.latestPersonalBest = response.personalBest;
      }
      this.eventBus.emit('daily:reefUpdated', (response.personal?.reef ?? response.reef));
      this.setSubmissionStatus({
        state: 'submitted',
        appliedMultiplier: response.appliedMultiplier ?? 1,
        nextMultiplier: response.personal?.multiplier ?? 1,
        allTimeTrash: response.personal?.allTimeTrash ?? 0,
        validatedScore: response.validatedScore,
        personalBest: response.personalBest,
        isNewPersonalBest: response.isNewPersonalBest,
        rank: response.rank,
        trashContributed: response.trashContributed,
        reef: (response.personal?.reef ?? response.reef),
        authenticated: response.authenticated,
        runId: response.runId,
      });
    } catch (error) {
      if (this.destroyed || captured.token !== this.runToken) {
        return;
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to save run. Tap RETRY SAVE.';
      this.setSubmissionStatus({
        state: 'error',
        message,
        canRetry: true,
      });
    }
  }

  private setSubmissionStatus(status: RunSubmissionStatus): void {
    this.submissionStatus = status;
    this.eventBus.emit('run:submissionChanged', status);
  }
}
