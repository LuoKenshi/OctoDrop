import { drawPanel, drawButton, enamel, reefFont, type Enamel } from './ReefStyle';
import { configureTouchButton, onTouchLayout } from './TouchLayout';
import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, RENDER_SCALE } from '../config/constants';
import type {
  GameplayEvents,
  RunResult,
  ScoreSnapshot,
  SessionSnapshot,
} from '../contracts/playerTypes';
import type { TypedEventBus } from '../core/EventBus';

export interface TemporaryDebugHudOptions {
  readonly scene: Phaser.Scene;
  readonly eventBus: TypedEventBus<GameplayEvents>;
  readonly initialScore: ScoreSnapshot;
  readonly initialSession: SessionSnapshot;
  readonly onPauseToggle: () => void;
  readonly onQuitToMenu: () => void;
  readonly onPracticeRetry: () => void;
}

const ENDED_PANEL_WIDTH = 450;
const ENDED_PANEL_HEIGHT = 278;

/**
 * In-Phaser gameplay HUD, opaque Pause menu (RESUME / QUIT with confirmation),
 * and bounded end-of-run summary panels ("GAME OVER" / "SURVIVED 60s" / "PRACTICE ENDED").
 */
export class TemporaryDebugHud {
  private readonly root: Phaser.GameObjects.Container;
  private readonly statusBar: Phaser.GameObjects.Container;
  private readonly timeValue: Phaser.GameObjects.Text;
  private readonly scoreValue: Phaser.GameObjects.Text;
  private readonly trashValue: Phaser.GameObjects.Text;
  private practice = false;
  private readonly pauseBtn: Phaser.GameObjects.Container;

  private readonly pausedOverlay: Phaser.GameObjects.Container;
  private readonly pauseMenuGroup: Phaser.GameObjects.Container;
  private readonly quitConfirmGroup: Phaser.GameObjects.Container;

  private readonly endedOverlay: Phaser.GameObjects.Container;
  private readonly endedBg: Phaser.GameObjects.Graphics;
  private readonly endedTitle: Phaser.GameObjects.Text;
  private readonly endedScore: Phaser.GameObjects.Text;
  private readonly endedKeyStats: Phaser.GameObjects.Text;
  private readonly endedBreakdown: Phaser.GameObjects.Text;
  private readonly endedMainMenuBtn: Phaser.GameObjects.Container;
  private readonly endedRetryBtn: Phaser.GameObjects.Container;

  private readonly cleanups: Array<() => void> = [];
  private latestScore: ScoreSnapshot;
  private latestSession: SessionSnapshot;
  private confirmingQuit = false;
  private exitRequested = false;

  constructor({
    scene,
    eventBus,
    initialScore,
    initialSession,
    onPauseToggle,
    onQuitToMenu,
    onPracticeRetry,
  }: TemporaryDebugHudOptions) {
    const triggerQuit = (): void => {
      if (this.exitRequested) {
        return;
      }
      this.exitRequested = true;
      onQuitToMenu();
    };

    const triggerRetry = (): void => {
      if (this.exitRequested) {
        return;
      }
      this.exitRequested = true;
      onPracticeRetry();
    };

    this.latestScore = initialScore;
    this.latestSession = initialSession;

    this.root = scene.add.container(0, 0).setDepth(100);

    this.statusBar = scene.add.container(10, 5);
    const readout = (x: number, width: number, label: string, accent: number) => {
      const bg = scene.add.graphics();
      bg.fillStyle(0x052333, 0.94).fillRoundedRect(x, 0, width, 42, 11);
      bg.lineStyle(1, accent).strokeRoundedRect(x, 0, width, 42, 11);
      const heading = scene.add.text(x + 11, 3, label, {
        fontFamily: reefFont, fontSize: '11px', fontStyle: 'bold', color: '#b9e5e4',
      }).setResolution(RENDER_SCALE);
      const value = scene.add.text(x + 10, 15, '', {
        fontFamily: reefFont, fontSize: '20px', fontStyle: 'bold', color: '#fff5d8',
      }).setResolution(RENDER_SCALE);
      this.statusBar.add([bg, heading, value]);
      return value;
    };
    const tutorial = initialSession.mode === 'TUTORIAL';
    this.practice = initialSession.tutorialSubMode === 'PRACTICE';
    this.timeValue = readout(0, 110, tutorial ? 'MODE' : 'TIME', 0x87d6cd);
    this.scoreValue = readout(116, 84, 'SCORE', 0xe6bb72);
    this.trashValue = readout(206, 78, 'TRASH', 0x87d6cd);
    onTouchLayout(this.statusBar, minimum => {
      this.statusBar.setScale(Math.max(1, Math.min(1.63, minimum / 54)));
    });

    // Top-right Pause button (no Restart button in HUD)
    this.pauseBtn = this.createActionButton(
      scene,
      GAME_WIDTH - 52,
      24,
      80,
      48,
      enamel.deep,
      'PAUSE',
      onPauseToggle,
    );

    // PAUSED overlay with full-viewport opaque scrim obscuring sharks & positions
    this.pausedOverlay = scene.add.container(0, 0).setVisible(false);
    const pauseBackdrop = scene.add
      .rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT / 2,
        GAME_WIDTH,
        GAME_HEIGHT,
        0x04131f,
        0.93,
      )
      .setInteractive();
    pauseBackdrop.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (
        _pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData,
      ) => {
        event.stopPropagation();
      },
    );

    const pausedPanel = scene.add.container(GAME_WIDTH / 2, GAME_HEIGHT / 2);
    onTouchLayout(pausedPanel, minimum => pausedPanel.setScale(Math.max(1, Math.min(1.25, minimum / 64))));
    const pausedBg = scene.add.graphics();
    drawPanel(pausedBg, 412, 204);
    pausedBg.lineStyle(1, 0x45697a).lineBetween(-158, -12, 158, -12);

    // Primary pause options: RESUME and QUIT
    this.pauseMenuGroup = scene.add.container(0, 0);
    const pausedTitle = scene.add
      .text(0, -47, 'PAUSED', {
        fontFamily: reefFont,
        fontSize: '32px',
        fontStyle: 'bold',
        color: '#e7f6ff',
      })
      .setOrigin(0.5)
      .setResolution(RENDER_SCALE);
    const resumeBtn = this.createActionButton(
      scene,
      -68,
      32,
      118,
      48,
      enamel.honey,
      'RESUME',
      onPauseToggle,
    );
    const quitBtn = this.createActionButton(
      scene,
      68,
      32,
      118,
      48,
      enamel.deep,
      'QUIT',
      () => {
        if (this.latestSession.mode === 'DAILY_CHALLENGE') {
          this.setQuitConfirmation(true);
          return;
        }
        triggerQuit();
      },
    );
    this.pauseMenuGroup.add([pausedTitle, resumeBtn, quitBtn]);

    // Brief confirmation before abandoning an active Daily Challenge
    this.quitConfirmGroup = scene.add.container(0, 0).setVisible(false);
    const confirmTitle = scene.add
      .text(0, -54, 'QUIT DAILY CHALLENGE?', {
        fontFamily: reefFont,
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#ff9b9b',
      })
      .setOrigin(0.5)
      .setResolution(RENDER_SCALE);
    const confirmSub = scene.add
      .text(0, -1, 'Abandon this run and return to Main Menu?', {
        fontFamily: reefFont,
        fontSize: '16px',
        color: '#e7f6ff',
        align: 'center',
        wordWrap: { width: 370 },
      })
      .setOrigin(0.5)
      .setResolution(RENDER_SCALE);
    const confirmQuitBtn = this.createActionButton(
      scene,
      -68,
      53,
      124,
      48,
      enamel.coral,
      'CONFIRM QUIT',
      triggerQuit,
    );
    const cancelQuitBtn = this.createActionButton(
      scene,
      68,
      53,
      116,
      48,
      enamel.honey,
      'CANCEL',
      () => {
        this.setQuitConfirmation(false);
      },
    );
    this.quitConfirmGroup.add([
      confirmTitle,
      confirmSub,
      confirmQuitBtn,
      cancelQuitBtn,
    ]);

    pausedPanel.add([pausedBg, this.pauseMenuGroup, this.quitConfirmGroup]);
    this.pausedOverlay.add([pauseBackdrop, pausedPanel]);

    // ENDED summary overlay (strictly bounded inside 400x242 panel)
    this.endedOverlay = scene.add.container(0, 0).setVisible(false);
    const endedBackdrop = scene.add
      .rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT / 2,
        GAME_WIDTH,
        GAME_HEIGHT,
        0x04131f,
        0.69,
      )
      .setInteractive();
    endedBackdrop.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (
        _pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData,
      ) => {
        event.stopPropagation();
      },
    );

    const endedPanel = scene.add.container(
      GAME_WIDTH / 2,
      GAME_HEIGHT / 2 - 4,
    );
    onTouchLayout(endedPanel, minimum => endedPanel.setScale(Math.max(1, Math.min(1.23, minimum / 64))));
    this.endedBg = scene.add.graphics();
    this.endedTitle = scene.add
      .text(0, -103, '', {
        fontFamily: reefFont,
        fontSize: '28px',
        fontStyle: 'bold',
        color: '#ffffff',
        align: 'center',
      })
      .setOrigin(0.5)
      .setResolution(RENDER_SCALE);

    this.endedScore = scene.add.text(0, -54, '', {
      fontFamily: reefFont, fontSize: '32px', fontStyle: 'bold', color: '#ffda89',
    }).setOrigin(0.5).setResolution(RENDER_SCALE);
    this.endedKeyStats = scene.add
      .text(0, -14, '', {
        fontFamily: reefFont,
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#e7f6ff',
        align: 'center',
        lineSpacing: 6,
        wordWrap: { width: ENDED_PANEL_WIDTH - 44 },
      })
      .setOrigin(0.5)
      .setResolution(RENDER_SCALE);

    this.endedBreakdown = scene.add
      .text(0, 31, '', {
        fontFamily: reefFont,
        fontSize: '16px',
        color: '#b7dff2',
        align: 'center',
        lineSpacing: 6,
        wordWrap: { width: ENDED_PANEL_WIDTH - 44 },
      })
      .setOrigin(0.5)
      .setResolution(RENDER_SCALE);

    this.endedMainMenuBtn = this.createActionButton(
      scene,
      0,
      98,
      164,
      48,
      enamel.honey,
      'MAIN MENU',
      triggerQuit,
    );

    this.endedRetryBtn = this.createActionButton(
      scene,
      -82,
      98,
      146,
      48,
      enamel.honey,
      'RETRY PRACTICE',
      triggerRetry,
    );
    this.endedRetryBtn.setVisible(false);

    endedPanel.add([
      this.endedBg,
      this.endedTitle,
      this.endedScore,
      this.endedKeyStats,
      this.endedBreakdown,
      this.endedRetryBtn,
      this.endedMainMenuBtn,
    ]);
    this.endedOverlay.add([endedBackdrop, endedPanel]);

    this.root.add([
      this.statusBar,
      this.pauseBtn,
      this.pausedOverlay,
      this.endedOverlay,
    ]);

    this.syncUiState();

    const unsubScore = eventBus.on('score:changed', (snapshot) => {
      this.latestScore = snapshot;
      this.renderStatusBar();
    });

    const unsubTimer = eventBus.on('session:timerChanged', (timer) => {
      this.latestSession = {
        ...this.latestSession,
        elapsedMs: timer.elapsedMs,
        remainingMs: timer.remainingMs,
      };
      this.renderStatusBar();
    });

    const unsubStarted = eventBus.on('session:started', (session) => {
      this.latestSession = session;
      this.setQuitConfirmation(false);
      this.syncUiState();
    });

    const unsubPaused = eventBus.on('session:paused', (session) => {
      this.latestSession = session;
      this.setQuitConfirmation(false);
      this.syncUiState();
    });

    const unsubResumed = eventBus.on('session:resumed', (session) => {
      this.latestSession = session;
      this.setQuitConfirmation(false);
      this.syncUiState();
    });

    const unsubEnded = eventBus.on('session:ended', (payload) => {
      this.latestSession = payload.session;
      this.latestScore = payload.score;
      this.setQuitConfirmation(false);
      this.renderEndedOverlay(payload.result);
      this.syncUiState();
    });

    const unsubReset = eventBus.on('session:reset', (payload) => {
      this.latestSession = payload.session;
      this.latestScore = payload.score;
      this.setQuitConfirmation(false);
      this.syncUiState();
    });

    this.cleanups.push(
      eventBus.on('tutorial:stepChanged', ({ step }) => {
        this.practice = step === 'FREE_PRACTICE';
        this.renderStatusBar();
      }),
      unsubScore,
      unsubTimer,
      unsubStarted,
      unsubPaused,
      unsubResumed,
      unsubEnded,
      unsubReset,
    );
  }

  private setQuitConfirmation(confirming: boolean): void {
    this.confirmingQuit = confirming;
    this.pauseMenuGroup.setVisible(!this.confirmingQuit);
    this.quitConfirmGroup.setVisible(this.confirmingQuit);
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

    const text = scene.add
      .text(0, 0, label, {
        fontFamily: reefFont,
        fontSize: '16px',
        fontStyle: 'bold',
        color: tone.ink,
      })
      .setOrigin(0.5)
      .setResolution(RENDER_SCALE);

    container.add([bg, text]);
    configureTouchButton(container, bg, text, width, height, label === 'PAUSE');

    container.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (
        _pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData,
      ) => {
        event.stopPropagation();
        onClick();
      },
    );

    return container;
  }

  private syncUiState(): void {
    const { phase } = this.latestSession;
    this.pausedOverlay.setVisible(phase === 'PAUSED');
    this.endedOverlay.setVisible(phase === 'ENDED');
    this.pauseBtn.setVisible(phase === 'ACTIVE');
    this.statusBar.setVisible(phase === 'ACTIVE');

    this.renderStatusBar();
  }

  private renderStatusBar(): void {
    const isTutorial = this.latestSession.mode === 'TUTORIAL';
    const time = `${(this.latestSession.remainingMs / 1000).toFixed(1)}s`;
    this.timeValue.setText(isTutorial ? (this.practice ? 'Practice' : 'Guided') : time);
    this.scoreValue.setText(String(this.latestScore.score));
    this.trashValue.setText(String(this.latestScore.totalCollected));
  }

  private renderEndedOverlay(result: RunResult): void {
    const isPractice = result.mode === 'TUTORIAL';
    const survived = result.endReason === 'time_expired';
    const borderColor = isPractice
      ? 0x7dd8ff
      : survived
        ? 0x4be3ac
        : 0xff6b6b;

    drawPanel(this.endedBg, ENDED_PANEL_WIDTH, ENDED_PANEL_HEIGHT, borderColor);
    this.endedBg.lineStyle(1, 0x426675).lineBetween(-170, 1, 170, 1);

    if (isPractice) {
      this.endedTitle.setText('PRACTICE ENDED');
      this.endedTitle.setColor('#7dd8ff');
      this.endedRetryBtn.setVisible(true);
      this.endedRetryBtn.setPosition(-82, 98);
      this.endedMainMenuBtn.setPosition(86, 98);
    } else {
      this.endedTitle.setText(survived ? 'SURVIVED 60s' : 'GAME OVER');
      this.endedTitle.setColor(survived ? '#6ff7c6' : '#ff7b7b');
      this.endedRetryBtn.setVisible(false);
      this.endedMainMenuBtn.setPosition(0, 98);
    }

    const survivalSec = (result.elapsedMs / 1000).toFixed(1);
    this.endedScore.setText(`${result.score} points`);
    this.endedKeyStats.setText(`${survivalSec}s survived    \u2022    ${result.totalCollected} trash collected`);

    this.endedBreakdown.setText(
      [
        `Bottles: ${result.bottlesCollected}     Rings: ${result.ringsCollected}`,
        `Cans: ${result.cansCollected}        Gears: ${result.gearsCollected}`,
      ].join('\n'),
    );
  }

  destroy(): void {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.root.destroy(true);
  }
}
