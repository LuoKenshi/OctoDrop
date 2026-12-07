import { sound } from '../SoundManager';
import type { ShareRunResponse } from '../../../shared/api';
import Phaser from 'phaser';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  RENDER_SCALE,
  SCENE_KEYS,
} from '../config/constants';
import { getModeConfig } from '../config/modeConfig';
import {
  ASSET_KEYS,
  PLAYER_SPAWN_POSITION,
} from '../config/movementConfig';
import type {
  GameplayEvents,
  InputModality,
  SessionEndReason,
} from '../contracts/playerTypes';
import type { TypedEventBus } from '../core/EventBus';
import {
  getMissingAssetEntries,
  queueAssetBatch,
} from '../core/AssetPreloader';
import { createPracticeSeed } from '../core/PracticeSeed';
import { OctopusPlayer } from '../entities/OctopusPlayer';
import {
  detectInitialInputModality,
  isHybridTouchDevice,
  shouldShowTouchControlsInitially,
} from '../input/InputCapabilities';
import type { InputController } from '../input/InputController';
import type { SessionStateManager } from '../systems/SessionStateManager';
import {
  SharkManager,
  type SharkCollisionInfo,
} from '../systems/SharkManager';
import { TrashManager } from '../systems/TrashManager';
import { TutorialStateMachine } from '../systems/TutorialStateMachine';
import { DebugHitboxOverlay } from '../ui/DebugHitboxOverlay';
import { reefFont, TEXT_RESOLUTION } from '../ui/ReefStyle';
import { TemporaryDebugHud } from '../ui/TemporaryDebugHud';
import { TemporaryTouchControls } from '../ui/TemporaryTouchControls';
import { TutorialOverlay } from '../ui/TutorialOverlay';

export interface PlaySceneDependencies {
  readonly inputController: InputController;
  readonly eventBus: TypedEventBus<GameplayEvents>;
  readonly sessionStateManager: SessionStateManager;
  readonly showTemporaryControls?: boolean;
  readonly showDebugHud?: boolean;
  readonly showDebugHitboxes?: boolean;
  readonly onSystemsAttached: (systems: {
    readonly player: OctopusPlayer | null;
    readonly trashManager: TrashManager | null;
    readonly sharkManager: SharkManager | null;
    readonly tutorialStateMachine: TutorialStateMachine | null;
  }) => void;
  readonly onSceneReady: () => void;
  readonly onPauseRequested: () => void;
  readonly onPauseToggleRequested: () => void;
  readonly onQuitToMenuRequested: () => void;
  readonly onPracticeRetryRequested: () => void;
  readonly onPlayAgainRequested?: () => void;
  readonly onRetrySubmissionRequested?: () => void;
  readonly onShareRequested?: () => Promise<ShareRunResponse>;
  readonly onPracticeModeEntered: () => void;
  readonly onSessionEndRequested: (
    reason: SessionEndReason,
    sharkInfo?: SharkCollisionInfo,
  ) => void;
  readonly onAssetLoadError?: (error: Error) => void;
}

export class PlayScene extends Phaser.Scene {
  private readonly inputController: InputController;
  private readonly eventBus: TypedEventBus<GameplayEvents>;
  private readonly sessionStateManager: SessionStateManager;
  private readonly showTemporaryControls: boolean;
  private readonly showDebugHud: boolean;
  private readonly initialShowDebugHitboxes: boolean;
  private readonly onSystemsAttached: PlaySceneDependencies['onSystemsAttached'];
  private readonly onSceneReady: () => void;
  private readonly onPauseRequested: () => void;
  private readonly onPauseToggleRequested: () => void;
  private readonly onQuitToMenuRequested: () => void;
  private readonly onPracticeRetryRequested: () => void;
  private readonly onPlayAgainRequested: (() => void) | undefined;
  private readonly onRetrySubmissionRequested: (() => void) | undefined;
  private readonly onShareRequested:
    | (() => Promise<ShareRunResponse>)
    | undefined;
  private readonly onPracticeModeEntered: () => void;
  private readonly onSessionEndRequested: PlaySceneDependencies['onSessionEndRequested'];
  private readonly onAssetLoadError: ((error: Error) => void) | undefined;

  private player: OctopusPlayer | null = null;
  private trashManager: TrashManager | null = null;
  private sharkManager: SharkManager | null = null;
  private touchControls: TemporaryTouchControls | null = null;
  private debugHud: TemporaryDebugHud | null = null;
  private debugHitboxOverlay: DebugHitboxOverlay | null = null;
  private tutorialStateMachine: TutorialStateMachine | null = null;
  private tutorialOverlay: TutorialOverlay | null = null;
  private tutorialSharkSpawnTimerId: number | null = null;
  private tutorialTrashRespawnTimerId: number | null = null;
  private practiceSequence = 1;
  private lastTickSecond = -1;
  private cleanupListeners: Array<() => void> = [];
  private destroyed = false;
  private tornDown = false;

  constructor(deps: PlaySceneDependencies) {
    super({ key: SCENE_KEYS.PLAY });
    this.inputController = deps.inputController;
    this.eventBus = deps.eventBus;
    this.sessionStateManager = deps.sessionStateManager;
    this.showTemporaryControls = deps.showTemporaryControls ?? true;
    this.showDebugHud = deps.showDebugHud ?? true;
    this.initialShowDebugHitboxes = deps.showDebugHitboxes ?? false;
    this.onSystemsAttached = deps.onSystemsAttached;
    this.onSceneReady = deps.onSceneReady;
    this.onPauseRequested = deps.onPauseRequested;
    this.onPauseToggleRequested = deps.onPauseToggleRequested;
    this.onQuitToMenuRequested = deps.onQuitToMenuRequested;
    this.onPracticeRetryRequested = deps.onPracticeRetryRequested;
    this.onPlayAgainRequested = deps.onPlayAgainRequested;
    this.onRetrySubmissionRequested = deps.onRetrySubmissionRequested;
    this.onShareRequested = deps.onShareRequested;
    this.onPracticeModeEntered = deps.onPracticeModeEntered;
    this.onSessionEndRequested = deps.onSessionEndRequested;
    this.onAssetLoadError = deps.onAssetLoadError;
  }

  preload(): void {
    const queued = queueAssetBatch(this, 'gameplay');
    if (queued === 0) {
      return;
    }

    this.cameras.main.setOrigin(0, 0).setZoom(RENDER_SCALE);
    const barWidth = 260;
    const barHeight = 14;
    const bg = this.add.graphics().setDepth(200);
    bg.fillStyle(0x061826, 0.96).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    const barTrack = this.add.graphics().setDepth(201);
    barTrack.fillStyle(0x0b293b, 1).fillRoundedRect(
      GAME_WIDTH / 2 - barWidth / 2,
      GAME_HEIGHT / 2 + 6,
      barWidth,
      barHeight,
      7,
    );
    barTrack.lineStyle(1.5, 0x81d7cc, 0.85).strokeRoundedRect(
      GAME_WIDTH / 2 - barWidth / 2,
      GAME_HEIGHT / 2 + 6,
      barWidth,
      barHeight,
      7,
    );
    const barFill = this.add.graphics().setDepth(202);
    const label = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 18, 'Loading reef gameplay...', {
        fontFamily: reefFont,
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#e7f6ff',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION)
      .setDepth(202);

    const drawProgress = (value: number): void => {
      const clamped = Math.max(0, Math.min(1, value));
      const fillWidth = Math.max(8, (barWidth - 4) * clamped);
      barFill.clear();
      barFill
        .fillStyle(0xffc55e, 1)
        .fillRoundedRect(
          GAME_WIDTH / 2 - barWidth / 2 + 2,
          GAME_HEIGHT / 2 + 8,
          fillWidth,
          barHeight - 4,
          5,
        );
      label.setText(`Loading reef gameplay... ${Math.round(clamped * 100)}%`);
    };

    drawProgress(0);
    const failedFiles: string[] = [];
    const onProgress = (value: number): void => drawProgress(value);
    const onFileError = (file: Phaser.Loader.File): void => {
      failedFiles.push(file.key);
    };

    this.load.on(Phaser.Loader.Events.PROGRESS, onProgress);
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, onFileError);
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      this.load.off(Phaser.Loader.Events.PROGRESS, onProgress);
      this.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, onFileError);
      bg.destroy();
      barTrack.destroy();
      barFill.destroy();
      label.destroy();
      if (failedFiles.length > 0) {
        this.onAssetLoadError?.(
          new Error(`Failed to load gameplay assets: ${failedFiles.join(', ')}`),
        );
      }
    });
  }

  create(): void {
    const missingGameplay = getMissingAssetEntries(this, 'gameplay');
    if (missingGameplay.length > 0) {
      this.onAssetLoadError?.(
        new Error(
          `Missing gameplay assets: ${missingGameplay.map(([k]) => k).join(', ')}`,
        ),
      );
      return;
    }
    this.destroyed = false;
    this.tornDown = false;
    this.cleanupListeners = [];
    this.lastTickSecond = -1;
    sound.unlock();
    sound.playBgm();

    const unsubAudioDash = this.eventBus.on('player:dashed', () => {
      sound.playDash();
    });
    const unsubAudioBoost = this.eventBus.on('player:boosted', () => {
      sound.playClick();
    });
    const unsubAudioTrash = this.eventBus.on('trash:collected', (payload) => {
      const data = payload as unknown as { points?: number; value?: number };
      sound.playCollect(data?.points ?? data?.value ?? 10);
    });
    this.cleanupListeners.push(unsubAudioDash, unsubAudioBoost, unsubAudioTrash);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.leaveSession, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.leaveSession, this);

    // Supersampled 2x camera zoomed from top-left (0,0) keeps logical world coords at 850x393.
    this.cameras.main.setOrigin(0, 0).setZoom(RENDER_SCALE);
    this.physics.world.setBounds(0, 0, GAME_WIDTH, GAME_HEIGHT);

    // Stationary gameplay background aligned 1:1 with the 850x393 logical canvas.
    this.add
      .image(GAME_WIDTH / 2, GAME_HEIGHT / 2, ASSET_KEYS.BACKGROUND_PLAY)
      .setOrigin(0.5, 0.5)
      .setDisplaySize(GAME_WIDTH, GAME_HEIGHT)
      .setDepth(0);

    // A light blue wash separates the warm octopus and pickups from the detailed reef.
    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x072438, 0.1).setDepth(0);
    const seed = this.sessionStateManager.getSeed();
    const isTutorial = this.sessionStateManager.getMode() === 'TUTORIAL';

    this.player = new OctopusPlayer({
      scene: this,
      x: PLAYER_SPAWN_POSITION.x,
      y: PLAYER_SPAWN_POSITION.y,
      inputController: this.inputController,
      eventBus: this.eventBus,
    });

    this.trashManager = new TrashManager({
      scene: this,
      player: this.player,
      eventBus: this.eventBus,
      seed,
    });

    this.sharkManager = new SharkManager({
      scene: this,
      player: this.player,
      eventBus: this.eventBus,
      seed,
      onPlayerHitShark: (info) => this.handleSharkCollision(info),
    });

    this.debugHitboxOverlay = new DebugHitboxOverlay(
      this,
      this.initialShowDebugHitboxes,
    );

    if (this.showTemporaryControls) {
      this.touchControls = new TemporaryTouchControls({
        scene: this,
        inputController: this.inputController,
        eventBus: this.eventBus,
        initiallyActive: this.sessionStateManager.isActive(),
        initiallyVisible: shouldShowTouchControlsInitially(),
        onControlActivated: (wasTouch) => {
          if (wasTouch) {
            this.touchControls?.setControlsVisible(true);
            this.updateTutorialInputModality('touch');
          }
        },
      });
    }

    if (this.showDebugHud) {
      this.debugHud = new TemporaryDebugHud({
        scene: this,
        eventBus: this.eventBus,
        initialScore: this.trashManager.getScoreSnapshot(),
        initialSession: this.sessionStateManager.getSnapshot(),
        onPauseToggle: this.onPauseToggleRequested,
        onQuitToMenu: this.onQuitToMenuRequested,
        onPracticeRetry: this.onPracticeRetryRequested,
        ...(this.onPlayAgainRequested
          ? { onPlayAgain: this.onPlayAgainRequested }
          : {}),
        ...(this.onRetrySubmissionRequested
          ? { onRetrySubmission: this.onRetrySubmissionRequested }
          : {}),
        ...(this.onShareRequested
          ? { onShareRun: this.onShareRequested }
          : {}),
      });
    }

    if (isTutorial) {
      this.setupTutorialSystems();
    }

    this.onSystemsAttached({
      player: this.player,
      trashManager: this.trashManager,
      sharkManager: this.sharkManager,
      tutorialStateMachine: this.tutorialStateMachine,
    });

    this.eventBus.emit('player:ready', this.player.getSnapshot());
    this.eventBus.emit('score:changed', this.trashManager.getScoreSnapshot());

    this.bindKeyboardInput();
    this.bindPointerInput();
    this.bindPhysicsStep();
    this.bindWindowFocusCleanup();
    this.bindResizeAndOrientation();

    this.onSceneReady();
    if (this.tutorialStateMachine) {
      this.syncTutorialEnvironment(false);
    }
  }

  override update(): void {
    this.player?.syncVisualBounds();
    this.debugHitboxOverlay?.render(
      this.player,
      this.trashManager,
      this.sharkManager,
    );
  }

  private setupTutorialSystems(): void {
    const startInPractice =
      this.sessionStateManager.getTutorialSubMode() === 'PRACTICE';
    const initialStep = startInPractice ? 'FREE_PRACTICE' : 'MOVE_HORIZONTAL';

    this.tutorialStateMachine = new TutorialStateMachine(
      initialStep,
      detectInitialInputModality(),
    );

    if (this.showDebugHud) {
      this.tutorialOverlay = new TutorialOverlay({
        scene: this,
        onSkipToPractice: () => {
          this.skipTutorialToPractice();
        },
      });
    }

    const emitTutorialStep = (isRetryHighlight = false): void => {
      if (!this.tutorialStateMachine) {
        return;
      }
      const payload = this.tutorialStateMachine.getPayload();
      this.tutorialOverlay?.updateStep(payload, isRetryHighlight);
      this.eventBus.emit('tutorial:stepChanged', payload);
    };

    const unsubSnapshot = this.eventBus.on('player:snapshot', (snapshot) => {
      if (this.tutorialStateMachine?.recordPlayerSnapshot(snapshot)) {
        emitTutorialStep();
        this.syncTutorialEnvironment(true);
      }
    });

    const unsubBoost = this.eventBus.on('player:boosted', () => {
      if (this.tutorialStateMachine?.recordBoost()) {
        emitTutorialStep();
        this.syncTutorialEnvironment(true);
      }
    });

    const unsubDash = this.eventBus.on('player:dashed', () => {
      if (this.tutorialStateMachine?.recordDash()) {
        emitTutorialStep();
        this.syncTutorialEnvironment(true);
      }
    });

    const unsubTrashCollected = this.eventBus.on('trash:collected', () => {
      if (this.tutorialStateMachine?.recordTrashCollected()) {
        emitTutorialStep();
        this.syncTutorialEnvironment(true);
      }
    });

    const unsubTrashMissed = this.eventBus.on('trash:missed', () => {
      if (
        this.tutorialStateMachine?.getStep() === 'COLLECT_TRASH' &&
        this.trashManager &&
        this.trashManager.getActiveItems().size <= 1
      ) {
        this.scheduleTutorialTrashReplenish();
      }
    });

    const unsubSharkDespawned = this.eventBus.on('shark:despawned', (info) => {
      if (this.tutorialStateMachine?.recordSharkDespawned(info.id)) {
        this.enterPracticeModeFromTutorial();
      }
    });

    const unsubStarted = this.eventBus.on('session:started', () => {
      if (this.tutorialStateMachine) {
        emitTutorialStep();
      }
    });

    const unsubPaused = this.eventBus.on('session:paused', () => {
      this.tutorialOverlay?.setVisible(false);
    });

    const unsubResumed = this.eventBus.on('session:resumed', () => {
      this.tutorialOverlay?.setVisible(true);
    });

    const unsubEnded = this.eventBus.on('session:ended', () => {
      this.tutorialOverlay?.setVisible(false);
    });

    this.cleanupListeners.push(
      unsubSnapshot,
      unsubBoost,
      unsubDash,
      unsubTrashCollected,
      unsubTrashMissed,
      unsubSharkDespawned,
      unsubStarted,
      unsubPaused,
      unsubResumed,
      unsubEnded,
    );
  }

  private skipTutorialToPractice(): void {
    if (!this.tutorialStateMachine) {
      return;
    }
    if (this.tutorialStateMachine.skipToFreePractice()) {
      this.enterPracticeModeFromTutorial();
    }
  }

  private enterPracticeModeFromTutorial(): void {
    this.clearTutorialTimers();
    this.practiceSequence += 1;
    const practiceSeed = createPracticeSeed(this.practiceSequence);
    const practiceConfig = getModeConfig('TUTORIAL');

    this.sessionStateManager.setTutorialSubMode('PRACTICE');
    this.trashManager?.reset(practiceSeed, true);
    this.sharkManager?.reset(practiceSeed, practiceConfig.sharkTiers, true);
    this.player?.reset(this.sessionStateManager.isActive());

    if (this.tutorialStateMachine) {
      const payload = this.tutorialStateMachine.getPayload();
      this.tutorialOverlay?.updateStep(payload, false);
      this.eventBus.emit('tutorial:stepChanged', payload);
    }

    this.onPracticeModeEntered();
  }

  private syncTutorialEnvironment(emitEvent: boolean): void {
    if (
      !this.tutorialStateMachine ||
      !this.trashManager ||
      !this.sharkManager
    ) {
      return;
    }

    const step = this.tutorialStateMachine.getStep();
    this.clearTutorialTimers();

    if (emitEvent) {
      const payload = this.tutorialStateMachine.getPayload();
      this.tutorialOverlay?.updateStep(payload, false);
      this.eventBus.emit('tutorial:stepChanged', payload);
    }

    if (step === 'FREE_PRACTICE') {
      const practiceConfig = getModeConfig('TUTORIAL');
      const practiceSeed = this.sessionStateManager.getSeed();
      this.trashManager.setSpawningEnabled(true);
      this.sharkManager.reset(practiceSeed, practiceConfig.sharkTiers, true);
      return;
    }

    // Guided tutorial steps 1-4 disable unpredictable shark spawning.
    this.trashManager.setSpawningEnabled(false);
    this.sharkManager.setSpawningEnabled(false);

    if (step === 'COLLECT_TRASH') {
      this.spawnTutorialTrashCluster();
    } else if (step === 'AVOID_SHARK') {
      this.spawnGuidedTutorialShark(350);
    }
  }

  private spawnTutorialTrashCluster(): void {
    if (!this.trashManager || this.destroyed) {
      return;
    }
    this.trashManager.spawnTutorialItem({
      type: 'bottle',
      x: 240,
      y: 70,
      fallSpeed: 34,
    });
    this.trashManager.spawnTutorialItem({
      type: 'ring',
      x: 425,
      y: 50,
      fallSpeed: 32,
    });
    this.trashManager.spawnTutorialItem({
      type: 'can',
      x: 610,
      y: 70,
      fallSpeed: 38,
    });
  }

  private scheduleTutorialTrashReplenish(): void {
    if (this.tutorialTrashRespawnTimerId !== null || this.destroyed) {
      return;
    }
    this.tutorialTrashRespawnTimerId = window.setTimeout(() => {
      this.tutorialTrashRespawnTimerId = null;
      if (
        !this.destroyed &&
        this.tutorialStateMachine?.getStep() === 'COLLECT_TRASH'
      ) {
        this.spawnTutorialTrashCluster();
      }
    }, 350);
  }

  private spawnGuidedTutorialShark(delayMs: number): void {
    if (this.tutorialSharkSpawnTimerId !== null) {
      window.clearTimeout(this.tutorialSharkSpawnTimerId);
      this.tutorialSharkSpawnTimerId = null;
    }
    this.tutorialSharkSpawnTimerId = window.setTimeout(() => {
      this.tutorialSharkSpawnTimerId = null;
      if (
        this.destroyed ||
        !this.sharkManager ||
        this.tutorialStateMachine?.getStep() !== 'AVOID_SHARK'
      ) {
        return;
      }
      const playerY = this.player?.getPhysicsObject().y ?? PLAYER_SPAWN_POSITION.y;
      const sharkY = playerY > 200 ? 120 : 250;
      const sharkId = this.sharkManager.spawnTutorialShark({
        direction: 'left',
        y: sharkY,
        speed: 135,
      });
      this.tutorialStateMachine.setActiveTutorialSharkId(sharkId);
    }, delayMs);
  }

  private handleSharkCollision(info: SharkCollisionInfo): void {
    sound.playSharkHit();
    const isGuidedTutorial =
      this.sessionStateManager.getMode() === 'TUTORIAL' &&
      this.tutorialStateMachine?.isGuided();

    if (
      isGuidedTutorial &&
      this.tutorialStateMachine?.recordSharkCollisionInGuidedStep()
    ) {
      // Forgiving Step 5 retry: reset player + clear tutorial shark without restarting Steps 1-4.
      this.inputController.releaseAll();
      this.player?.reset(true);
      this.sharkManager?.reset(this.sessionStateManager.getSeed(), undefined, false);

      const payload = this.tutorialStateMachine.getPayload();
      this.tutorialOverlay?.updateStep(payload, true);
      this.eventBus.emit('tutorial:stepChanged', payload);

      this.spawnGuidedTutorialShark(900);
      return;
    }

    this.onSessionEndRequested('shark_collision', info);
  }

  private handleKeyboardGameplayActivity(): void {
    this.updateTutorialInputModality('keyboard');
    if (isHybridTouchDevice() && this.touchControls?.isControlsVisible()) {
      this.touchControls.setControlsVisible(false);
    }
  }

  private updateTutorialInputModality(modality: InputModality): void {
    if (!this.tutorialStateMachine) {
      return;
    }
    if (this.tutorialStateMachine.setInputModality(modality)) {
      const payload = this.tutorialStateMachine.getPayload();
      this.tutorialOverlay?.updateStep(
        payload,
        this.tutorialStateMachine.getRetryMessage() !== null,
      );
      this.eventBus.emit('tutorial:stepChanged', payload);
    }
  }

  private clearTutorialTimers(): void {
    if (this.tutorialSharkSpawnTimerId !== null) {
      window.clearTimeout(this.tutorialSharkSpawnTimerId);
      this.tutorialSharkSpawnTimerId = null;
    }
    if (this.tutorialTrashRespawnTimerId !== null) {
      window.clearTimeout(this.tutorialTrashRespawnTimerId);
      this.tutorialTrashRespawnTimerId = null;
    }
  }

  private bindKeyboardInput(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) {
      return;
    }

    keyboard.addCapture([
      Phaser.Input.Keyboard.KeyCodes.SPACE,
      Phaser.Input.Keyboard.KeyCodes.LEFT,
      Phaser.Input.Keyboard.KeyCodes.RIGHT,
      Phaser.Input.Keyboard.KeyCodes.UP,
      Phaser.Input.Keyboard.KeyCodes.DOWN,
    ]);

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.code === 'KeyP' || event.code === 'Escape') {
        if (!event.repeat) {
          this.onPauseToggleRequested();
        }
        return;
      }

      if (event.code === 'KeyH') {
        if (!event.repeat) {
          this.debugHitboxOverlay?.toggle();
        }
        return;
      }

      if (!this.sessionStateManager.isActive()) {
        return;
      }

      switch (event.code) {
        case 'KeyA':
        case 'ArrowLeft':
          this.handleKeyboardGameplayActivity();
          this.inputController.setKeyboardHorizontal('left', true);
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.handleKeyboardGameplayActivity();
          this.inputController.setKeyboardHorizontal('right', true);
          break;
        case 'Space':
          event.preventDefault();
          this.handleKeyboardGameplayActivity();
          if (!event.repeat) {
            this.inputController.queueBoost();
          }
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.handleKeyboardGameplayActivity();
          if (!event.repeat) {
            this.inputController.queueDash();
          }
          break;
      }
    };

    const onKeyUp = (event: KeyboardEvent): void => {
      switch (event.code) {
        case 'KeyA':
        case 'ArrowLeft':
          this.inputController.setKeyboardHorizontal('left', false);
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.inputController.setKeyboardHorizontal('right', false);
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    this.cleanupListeners.push(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    });
  }

  private bindPointerInput(): void {
    const onPointerDown = (
      pointer: Phaser.Input.Pointer,
      currentlyOver: Phaser.GameObjects.GameObject[],
    ): void => {
      if (!this.sessionStateManager.isActive()) {
        return;
      }
      // Never trigger upward boost when tapping/clicking interactive overlay controls.
      if (currentlyOver.length > 0) {
        return;
      }
      if (!pointer.wasTouch && pointer.rightButtonDown()) {
        return;
      }
      if (pointer.wasTouch) {
        this.touchControls?.setControlsVisible(true);
        this.updateTutorialInputModality('touch');
      }
      this.inputController.queueBoost();
    };

    this.input.on(Phaser.Input.Events.POINTER_DOWN, onPointerDown);
    this.cleanupListeners.push(() => {
      this.input?.off(Phaser.Input.Events.POINTER_DOWN, onPointerDown);
    });
  }

  private bindPhysicsStep(): void {
    const onWorldStep = (deltaSeconds: number): void => {
      if (
        !this.sessionStateManager.isActive() ||
        !this.player ||
        !this.trashManager ||
        !this.sharkManager
      ) {
        return;
      }

      const deltaMs = deltaSeconds * 1000;
      const timerStep = this.sessionStateManager.advance(deltaMs);

      this.player.stepPhysics(deltaMs);
      this.trashManager.stepPhysics(deltaMs);
      this.sharkManager.stepPhysics(deltaMs);

      // Deterministic collision-before-timer precedence within the same 60 Hz step.
      if (this.sessionStateManager.isActive() && timerStep.expired) {
        sound.playWin();
        this.onSessionEndRequested('time_expired');
        return;
      }

      if (this.sessionStateManager.isActive()) {
        if (timerStep.remainingMs <= 5000 && timerStep.remainingMs > 0) {
          const sec = Math.ceil(timerStep.remainingMs / 1000);
          if (sec !== this.lastTickSecond) {
            this.lastTickSecond = sec;
            sound.playTick();
          }
        }
        this.player.capturePreStepPosition();
        this.eventBus.emit('session:timerChanged', {
          elapsedMs: timerStep.elapsedMs,
          remainingMs: timerStep.remainingMs,
          durationMs: this.sessionStateManager.getDurationMs(),
        });
      }
    };

    this.physics.world.on(Phaser.Physics.Arcade.Events.WORLD_STEP, onWorldStep);
    this.cleanupListeners.push(() => {
      // ArcadePhysics.shutdown() nulls this.physics.world before scene SHUTDOWN listeners finish.
      this.physics?.world?.off(
        Phaser.Physics.Arcade.Events.WORLD_STEP,
        onWorldStep,
      );
    });
  }

  private bindWindowFocusCleanup(): void {
    const onBlur = (): void => {
      this.inputController.releaseAll();
    };

    const onVisibilityChange = (): void => {
      if (document.hidden) {
        this.inputController.releaseAll();
        this.onPauseRequested();
      }
    };

    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);

    this.cleanupListeners.push(() => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    });
  }

  private bindResizeAndOrientation(): void {
    let orientationTimerId: number | null = null;

    const refreshScale = (): void => {
      if (this.destroyed || !this.sys) {
        return;
      }
      this.scale.refresh();
    };

    const handleOrientationChange = (): void => {
      refreshScale();
      if (orientationTimerId !== null) {
        window.clearTimeout(orientationTimerId);
      }
      // Mobile browser toolbars settle ~100-150ms after rotation; refresh again cleanly.
      orientationTimerId = window.setTimeout(() => {
        orientationTimerId = null;
        refreshScale();
      }, 150);
    };

    window.addEventListener('resize', refreshScale);
    window.addEventListener('orientationchange', handleOrientationChange);
    window.visualViewport?.addEventListener('resize', refreshScale);
    screen.orientation?.addEventListener?.('change', handleOrientationChange);

    this.cleanupListeners.push(() => {
      if (orientationTimerId !== null) {
        window.clearTimeout(orientationTimerId);
        orientationTimerId = null;
      }
      window.removeEventListener('resize', refreshScale);
      window.removeEventListener('orientationchange', handleOrientationChange);
      window.visualViewport?.removeEventListener('resize', refreshScale);
      screen.orientation?.removeEventListener?.(
        'change',
        handleOrientationChange,
      );
    });
  }

  leaveSession(): void {
    if (this.tornDown) {
      return;
    }
    this.events.off(Phaser.Scenes.Events.SHUTDOWN, this.leaveSession, this);
    this.events.off(Phaser.Scenes.Events.DESTROY, this.leaveSession, this);
    this.tornDown = true;
    this.destroyed = true;
    this.clearTutorialTimers();

    for (const cleanup of this.cleanupListeners) {
      cleanup();
    }
    this.cleanupListeners = [];

    this.inputController.releaseAll();
    this.onSystemsAttached({
      player: null,
      trashManager: null,
      sharkManager: null,
      tutorialStateMachine: null,
    });

    this.tutorialOverlay?.destroy();
    this.tutorialOverlay = null;
    this.tutorialStateMachine = null;

    this.debugHitboxOverlay?.destroy();
    this.debugHitboxOverlay = null;

    this.touchControls?.destroy();
    this.touchControls = null;

    this.debugHud?.destroy();
    this.debugHud = null;

    this.sharkManager?.destroy();
    this.sharkManager = null;

    this.trashManager?.destroy();
    this.trashManager = null;

    this.player?.destroy();
    this.player = null;
  }
}
