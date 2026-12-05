import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/constants';
import { ASSET_KEYS } from '../config/movementConfig';
import type {
  GameplayEvents,
  RunResult,
  ScoreSnapshot,
  SessionSnapshot,
} from '../contracts/playerTypes';
import type { TypedEventBus } from '../core/EventBus';
import {
  createStatPill,
  createStrokedText,
  drawButton,
  drawPanel,
  drawReefProgressBar,
  enamel,
  PALETTE,
  type Enamel,
  type StatPillHandle,
} from './ReefStyle';
import { configureTouchButton, onTouchLayout } from './TouchLayout';

export interface TemporaryDebugHudOptions {
  readonly scene: Phaser.Scene;
  readonly eventBus: TypedEventBus<GameplayEvents>;
  readonly initialScore: ScoreSnapshot;
  readonly initialSession: SessionSnapshot;
  readonly onPauseToggle: () => void;
  readonly onQuitToMenu: () => void;
  readonly onPracticeRetry: () => void;
  readonly onDailyRetry?: () => void;
}

const ENDED_PANEL_WIDTH = 446;
const ENDED_PANEL_HEIGHT = 292;

function persistRunStats(score: number, trash: number): { bestScore: number; totalTrash: number } {
  try {
    const prevBest = Number(window.localStorage.getItem('octodrop_best_score') ?? '0') || 0;
    const prevTrash = Number(window.localStorage.getItem('octodrop_total_trash') ?? '0') || 0;
    const bestScore = Math.max(prevBest, Math.floor(score));
    const totalTrash = prevTrash + Math.max(0, Math.floor(trash));
    window.localStorage.setItem('octodrop_best_score', String(bestScore));
    window.localStorage.setItem('octodrop_total_trash', String(totalTrash));
    return { bestScore, totalTrash };
  } catch {
    return { bestScore: Math.floor(score), totalTrash: Math.floor(trash) };
  }
}

export class TemporaryDebugHud {
  private readonly root: Phaser.GameObjects.Container;
  private readonly statusBar: Phaser.GameObjects.Container;
  private readonly starPill: StatPillHandle;
  private readonly bottlePill: StatPillHandle;
  private readonly timerText: Phaser.GameObjects.Text;
  private practice = false;
  private readonly pauseBtn: Phaser.GameObjects.Container;

  private readonly pausedOverlay: Phaser.GameObjects.Container;
  private readonly audioIcon: Phaser.GameObjects.Image;

  private readonly endedOverlay: Phaser.GameObjects.Container;
  private readonly endedBg: Phaser.GameObjects.Graphics;
  private readonly endedTitle: Phaser.GameObjects.Text;
  private readonly endedStarPill: StatPillHandle;
  private readonly endedBottlePill: StatPillHandle;
  private readonly endedRankText: Phaser.GameObjects.Text;
  private readonly endedReefLabel: Phaser.GameObjects.Text;
  private readonly endedReefBar: Phaser.GameObjects.Graphics;
  private readonly endedPlayAgainBtn: Phaser.GameObjects.Container;
  private readonly endedShareBtn: Phaser.GameObjects.Container;
  private readonly endedShareLabel: Phaser.GameObjects.Text;

  private readonly cleanups: Array<() => void> = [];
  private latestScore: ScoreSnapshot;
  private latestSession: SessionSnapshot;
  private latestResult: RunResult | null = null;
  private exitRequested = false;

  constructor({
    scene,
    eventBus,
    initialScore,
    initialSession,
    onPauseToggle,
    onQuitToMenu,
    onPracticeRetry,
    onDailyRetry,
  }: TemporaryDebugHudOptions) {
    const triggerQuit = (): void => {
      if (this.exitRequested) return;
      this.exitRequested = true;
      onQuitToMenu();
    };

    const triggerRetry = (): void => {
      if (this.exitRequested) return;
      this.exitRequested = true;
      if (this.latestSession.mode === 'TUTORIAL') {
        onPracticeRetry();
      } else {
        (onDailyRetry ?? onPracticeRetry)();
      }
    };

    this.latestScore = initialScore;
    this.latestSession = initialSession;
    this.practice = initialSession.tutorialSubMode === 'PRACTICE';

    this.root = scene.add.container(0, 0).setDepth(100);

    // Top-left Star (Score) & Bottle (Trash) HUD pills
    this.statusBar = scene.add.container(16, 30);
    this.starPill = createStatPill(scene, 0, 0, 142, ASSET_KEYS.UI_STAR, 24, initialScore.score);
    this.bottlePill = createStatPill(scene, 158, 0, 142, ASSET_KEYS.TRASH_BOTTLE, 24, initialScore.totalCollected);
    this.statusBar.add([this.starPill.container, this.bottlePill.container]);
    onTouchLayout(this.statusBar, (minimum) => {
      this.statusBar.setScale(Math.max(1, Math.min(1.35, minimum / 56)));
    });

    // Top-right Countdown Timer + Circular Pause Button
    this.timerText = createStrokedText(
      scene,
      GAME_WIDTH - 86,
      30,
      '0:60',
      '32px',
      PALETTE.whiteHex,
      5,
    ).setOrigin(1, 0.5);

    this.pauseBtn = this.createIconCircleButton(
      scene,
      GAME_WIDTH - 42,
      30,
      46,
      ASSET_KEYS.UI_PAUSE,
      onPauseToggle,
    );

    // PAUSED MODAL
    this.pausedOverlay = scene.add.container(0, 0).setVisible(false);
    const pauseBackdrop = scene.add
      .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x04131f, 0.72)
      .setInteractive();
    pauseBackdrop.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (_p: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
      },
    );

    const pausedPanel = scene.add.container(GAME_WIDTH / 2, GAME_HEIGHT / 2);
    onTouchLayout(pausedPanel, (minimum) => pausedPanel.setScale(Math.max(1, Math.min(1.22, minimum / 64))));
    const pausedBg = scene.add.graphics();
    drawPanel(pausedBg, 376, 274);

    const pausedTitle = createStrokedText(scene, 0, -96, 'PAUSED', '36px', PALETTE.whiteHex, 5).setOrigin(0.5);
    const resumeCircleBtn = this.createIconCircleButton(scene, 0, -14, 86, ASSET_KEYS.UI_RESUME, onPauseToggle);
    const restartCircleBtn = this.createIconCircleButton(scene, -92, 82, 56, ASSET_KEYS.UI_RESTART, triggerRetry);
    const homeCircleBtn = this.createIconCircleButton(scene, 0, 82, 56, ASSET_KEYS.UI_HOME, triggerQuit);

    const initialAudioKey = scene.sound.mute ? ASSET_KEYS.UI_AUDIO_OFF : ASSET_KEYS.UI_AUDIO_ON;
    const audioCircleBtn = this.createIconCircleButton(scene, 92, 82, 56, initialAudioKey, () => {
      scene.sound.mute = !scene.sound.mute;
      this.audioIcon.setTexture(scene.sound.mute ? ASSET_KEYS.UI_AUDIO_OFF : ASSET_KEYS.UI_AUDIO_ON);
    });
    this.audioIcon = audioCircleBtn.getAt(0) as Phaser.GameObjects.Image;

    pausedPanel.add([
      pausedBg,
      pausedTitle,
      resumeCircleBtn,
      restartCircleBtn,
      homeCircleBtn,
      audioCircleBtn,
    ]);
    this.pausedOverlay.add([pauseBackdrop, pausedPanel]);

    // GAME OVER / ENDED MODAL
    this.endedOverlay = scene.add.container(0, 0).setVisible(false);
    const endedBackdrop = scene.add
      .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x04131f, 0.72)
      .setInteractive();
    endedBackdrop.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (_p: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
      },
    );

    const endedPanel = scene.add.container(GAME_WIDTH / 2, GAME_HEIGHT / 2);
    onTouchLayout(endedPanel, (minimum) => endedPanel.setScale(Math.max(1, Math.min(1.2, minimum / 64))));
    this.endedBg = scene.add.graphics();
    drawPanel(this.endedBg, ENDED_PANEL_WIDTH, ENDED_PANEL_HEIGHT);

    const endedHomeBtn = this.createIconCircleButton(
      scene,
      ENDED_PANEL_WIDTH / 2 - 30,
      -ENDED_PANEL_HEIGHT / 2 + 30,
      36,
      ASSET_KEYS.UI_HOME,
      triggerQuit,
    );

    this.endedTitle = createStrokedText(scene, 0, -104, 'GAME OVER', '36px', PALETTE.whiteHex, 5).setOrigin(0.5);

    this.endedStarPill = createStatPill(scene, -166, -44, 148, ASSET_KEYS.UI_STAR, 24, 0);
    this.endedBottlePill = createStatPill(scene, 18, -44, 148, ASSET_KEYS.TRASH_BOTTLE, 24, 0);

    this.endedRankText = createStrokedText(scene, 0, 6, 'DAILY RANK : #1', '22px', PALETTE.whiteHex, 4).setOrigin(0.5);
    this.endedReefLabel = createStrokedText(scene, 0, 34, "TODAY'S REEF : 60% CLEANED", '13px', PALETTE.whiteHex, 3).setOrigin(0.5);
    this.endedReefBar = scene.add.graphics();
    this.endedReefBar.setPosition(0, 54);
    drawReefProgressBar(this.endedReefBar, 276, 14, 60);

    this.endedPlayAgainBtn = this.createActionButton(
      scene,
      -96,
      102,
      168,
      46,
      enamel.honey,
      'PLAY AGAIN',
      triggerRetry,
    );

    this.endedShareBtn = this.createActionButton(
      scene,
      96,
      102,
      168,
      46,
      enamel.honey,
      'SHARE',
      () => this.handleShareScore(),
    );
    this.endedShareLabel = this.endedShareBtn.getAt(1) as Phaser.GameObjects.Text;

    endedPanel.add([
      this.endedBg,
      endedHomeBtn,
      this.endedTitle,
      this.endedStarPill.container,
      this.endedBottlePill.container,
      this.endedRankText,
      this.endedReefLabel,
      this.endedReefBar,
      this.endedPlayAgainBtn,
      this.endedShareBtn,
    ]);
    this.endedOverlay.add([endedBackdrop, endedPanel]);

    this.root.add([
      this.statusBar,
      this.timerText,
      this.pauseBtn,
      this.pausedOverlay,
      this.endedOverlay,
    ]);

    this.syncUiState();

    this.cleanups.push(
      eventBus.on('tutorial:stepChanged', ({ step }) => {
        this.practice = step === 'FREE_PRACTICE';
        this.renderStatusBar();
      }),
      eventBus.on('score:changed', (snapshot) => {
        this.latestScore = snapshot;
        this.renderStatusBar();
      }),
      eventBus.on('session:timerChanged', (timer) => {
        this.latestSession = {
          ...this.latestSession,
          elapsedMs: timer.elapsedMs,
          remainingMs: timer.remainingMs,
        };
        this.renderStatusBar();
      }),
      eventBus.on('session:started', (session) => {
        this.latestSession = session;
        this.syncUiState();
      }),
      eventBus.on('session:paused', (session) => {
        this.latestSession = session;
        this.syncUiState();
      }),
      eventBus.on('session:resumed', (session) => {
        this.latestSession = session;
        this.syncUiState();
      }),
      eventBus.on('session:ended', (payload) => {
        this.latestSession = payload.session;
        this.latestScore = payload.score;
        this.latestResult = payload.result;
        this.renderEndedOverlay(payload.result);
        this.syncUiState();
      }),
      eventBus.on('session:reset', (payload) => {
        this.latestSession = payload.session;
        this.latestScore = payload.score;
        this.syncUiState();
      }),
    );
  }

  private createIconCircleButton(
    scene: Phaser.Scene,
    x: number,
    y: number,
    diameter: number,
    iconKey: string,
    onClick: () => void,
  ): Phaser.GameObjects.Container {
    const container = scene.add.container(x, y);
    const radius = diameter / 2;
    const icon = scene.add.image(0, 0, iconKey).setDisplaySize(diameter, diameter);
    container.add(icon);
    container.setSize(diameter, diameter);
    container.setInteractive({
      hitArea: new Phaser.Geom.Circle(radius, radius, radius + 4),
      hitAreaCallback: Phaser.Geom.Circle.Contains,
      useHandCursor: true,
    });

    container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => {
      container.setScale(1.06);
    });
    container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
      container.setScale(1);
    });
    container.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (_p: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        onClick();
      },
    );

    return container;
  }
  private createActionButton(
    scene: Phaser.Scene,
    x: number,
    y: number,
    width: number,
    height: number,
    tone: Enamel,
    label: string,
    onClick: () => void,
  ): Phaser.GameObjects.Container {
    const container = scene.add.container(x, y);
    const bg = scene.add.graphics();
    drawButton(bg, width, height, tone);

    const text = createStrokedText(scene, 0, 0, label, '22px', tone.ink, 4).setOrigin(0.5);

    container.add([bg, text]);
    configureTouchButton(container, bg, text, width, height, false);

    container.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (_p: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        onClick();
      },
    );

    return container;
  }

  private handleShareScore(): void {
    const score = this.latestResult?.score ?? this.latestScore.score;
    const trash = this.latestResult?.totalCollected ?? this.latestScore.totalCollected;
    const summary = `Octo Drop - Score: ${score} | Trash Collected: ${trash}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(summary).catch(() => undefined);
    }
    this.endedShareLabel.setText('COPIED!');
    window.setTimeout(() => {
      if (this.endedShareLabel.scene) {
        this.endedShareLabel.setText('SHARE');
      }
    }, 1800);
  }

  private syncUiState(): void {
    const { phase } = this.latestSession;
    const active = phase === 'ACTIVE';
    this.pausedOverlay.setVisible(phase === 'PAUSED');
    this.endedOverlay.setVisible(phase === 'ENDED');
    this.pauseBtn.setVisible(active);
    this.timerText.setVisible(active);
    this.statusBar.setVisible(active);

    this.renderStatusBar();
  }

  private renderStatusBar(): void {
    const isTutorial = this.latestSession.mode === 'TUTORIAL';
    const totalSeconds = Math.max(0, Math.ceil(this.latestSession.remainingMs / 1000));
    const mins = Math.floor(totalSeconds / 60);
    const secs = String(totalSeconds % 60).padStart(2, '0');

    this.timerText.setText(isTutorial ? (this.practice ? 'PRACTICE' : 'TUTORIAL') : `${mins}:${secs}`);
    this.starPill.setValue(this.latestScore.score);
    this.bottlePill.setValue(this.latestScore.totalCollected);
  }

  private renderEndedOverlay(result: RunResult): void {
    const isPractice = result.mode === 'TUTORIAL';
    const survived = result.endReason === 'time_expired';

    if (isPractice) {
      this.endedTitle.setText('PRACTICE ENDED');
    } else {
      this.endedTitle.setText(survived ? 'SURVIVED 60s' : 'GAME OVER');
    }

    const stats = isPractice
      ? { bestScore: result.score, totalTrash: result.totalCollected }
      : persistRunStats(result.score, result.totalCollected);

    const reefPercent = Math.min(100, Math.max(20, Math.round(stats.totalTrash / 25)));

    this.endedStarPill.setValue(result.score);
    this.endedBottlePill.setValue(result.totalCollected);
    this.endedRankText.setText(isPractice ? 'MODE : PRACTICE' : 'DAILY RANK : #1');
    this.endedReefLabel.setText(`TODAY'S REEF : ${reefPercent}% CLEANED`);
    drawReefProgressBar(this.endedReefBar, 276, 14, reefPercent);
  }

  destroy(): void {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.root.destroy(true);
  }
}