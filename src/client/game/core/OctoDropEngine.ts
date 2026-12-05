import Phaser from 'phaser';
import { DEFAULT_DEV_SEED, SCENE_KEYS } from '../config/constants';
import { createPhaserConfig } from '../config/gameConfig';
import { getModeConfig } from '../config/modeConfig';
import { MOVEMENT_CONFIG, PLAYER_SPAWN_POSITION } from '../config/movementConfig';
import {
  DevelopmentUnlimitedAttemptPolicy,
  UnavailableLeaderboardProvider,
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

/**
 * React-independent facade owning the single Phaser.Game instance, screen navigation
 * (MAIN_MENU / TUTORIAL_GUIDED / TUTORIAL_PRACTICE / DAILY_CHALLENGE / LEADERBOARDS),
 * and the 60-second / tutorial session lifecycle.
 */
export class OctoDropEngine implements OctoDropEngineApi {
  private readonly parentElement: HTMLElement;
  private readonly eventBus = new TypedEventBus<GameplayEvents>();
  private readonly inputController = new InputController();
  private readonly sessionStateManager: SessionStateManager;
  private readonly attemptPolicy: DailyAttemptPolicy;
  private readonly leaderboardProvider: LeaderboardProvider;
  private readonly game: Phaser.Game;

  private readonly playScene: PlayScene;
  private mountedSceneKey: string = SCENE_KEYS.BOOT;
  private nextSceneKey: string | null = null;
  private dailySeed: string;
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
    this.dailySeed = String(options.seed ?? DEFAULT_DEV_SEED);
    this.currentScreen = options.initialScreen ?? 'MAIN_MENU';
    this.attemptPolicy =
      options.attemptPolicy ?? new DevelopmentUnlimitedAttemptPolicy();
    this.leaderboardProvider =
      options.leaderboardProvider ?? new UnavailableLeaderboardProvider();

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
      onLoadError: (error) => this.showNavigationFallback(SCENE_KEYS.BOOT, error),
      startScene: (key) => this.switchScene(key),
    });

    const mainMenuScene = new MainMenuScene({
      onPlayRequested: () => this.startDailyChallenge(),
      onTutorialRequested: () => this.startTutorial(false),
      onLeaderboardsRequested: () => this.openLeaderboards(),
    });

    const leaderboardScene = new LeaderboardScene({
      getDailySeed: () => this.dailySeed,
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
        mainMenuScene,
        leaderboardScene,
        this.playScene,
      ]),
    );
    const input = this.game.input;
    const transform = input.transformPointer.bind(input);
    input.transformPointer = (pointer, pageX, pageY, wasMove) => {
      if (parent.hasAttribute('data-rotated')) {
        const rect = this.game.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        // Invert the clockwise quarter turn in normalized canvas space. Feed
        // Phaser its equivalent page point for smoothing, backing scale and camera hit tests.
        const u = (pageY - window.scrollY - rect.top) / rect.height;
        const v = (rect.right - (pageX - window.scrollX)) / rect.width;
        const bounds = this.game.scale.canvasBounds;
        pageX = bounds.x + u * bounds.width;
        pageY = bounds.y + v * bounds.height;
      }
      transform(pointer, pageX, pageY, wasMove);
    };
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
    this.stopActiveGameplayToReady();
    this.setScreen('MAIN_MENU');
    this.switchScene(SCENE_KEYS.MAIN_MENU);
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
    if (this.destroyed) {
      return;
    }
    if (seed !== undefined) {
      this.dailySeed = String(seed);
    }

    const eligibility = this.attemptPolicy.checkEligibility(
      this.dailySeed,
      'DAILY_CHALLENGE',
    );
    if (eligibility instanceof Promise) {
      void eligibility.then((resolved) => {
        if (!this.destroyed && resolved.eligible) {
          this.launchDailyChallengeNow();
        }
      });
      return;
    }

    if (!eligibility.eligible) {
      return;
    }

    this.launchDailyChallengeNow();
  }

  startTutorial(startInPractice = false): void {
    if (this.destroyed) {
      return;
    }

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
    this.game.scale.getParentBounds();
    this.game.scale.refresh();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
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
    this.eventBus.emit('navigation:changed', {
      previous,
      current: nextScreen,
    });
  }

  private switchScene(targetKey: string): void {
    // Run after pointer dispatch, before Phaser updates or renders either scene.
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
      // Remember even a partially created destination so recovery can stop it.
      this.mountedSceneKey = targetKey;
      this.game.scene.start(targetKey);
      if (targetKey !== SCENE_KEYS.BOOT && !this.game.scene.isActive(targetKey)) {
        throw new Error(`Scene ${targetKey} did not start.`);
      }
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

  private showNavigationFallback(targetKey: string, error: unknown): void {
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
    const loading = targetKey === SCENE_KEYS.BOOT;
    message.textContent = loading
      ? 'Octo Drop could not load its artwork.'
      : 'Navigation interrupted. Return to the Main Menu to continue.';
    message.style.margin = '0';
    message.style.fontSize = '15px';

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.textContent = loading ? 'Retry loading' : 'Return to Main Menu';
    retryBtn.style.padding = '10px 20px';
    retryBtn.style.borderRadius = '999px';
    retryBtn.style.border = '2px solid #a8e6ff';
    retryBtn.style.backgroundColor = '#2298c6';
    retryBtn.style.color = '#ffffff';
    retryBtn.style.fontWeight = '700';
    retryBtn.style.cursor = 'pointer';
    retryBtn.addEventListener('click', () => {
      if (loading) {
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

    this.eventBus.emit('session:ended', {
      reason,
      timestampMs: finalized.session.elapsedMs,
      player: playerSnapshot,
      score,
      session: finalized.session,
      result: finalized.result,
    });
  }
}
