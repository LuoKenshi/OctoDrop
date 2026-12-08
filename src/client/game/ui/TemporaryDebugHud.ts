import { sound } from '../SoundManager';
import { navigateTo, showToast } from '@devvit/web/client';
import { ASSET_KEYS } from '../config/movementConfig';
import Phaser from 'phaser';
import type {
  ReefProgressSnapshot,
  ShareRunResponse,
} from '../../../shared/api';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/constants';
import type {
  GameplayEvents,
  RunResult,
  RunSubmissionStatus,
  ScoreSnapshot,
  SessionSnapshot,
} from '../contracts/playerTypes';
import type { TypedEventBus } from '../core/EventBus';
import {
  createStatPill, createStrokedText, PALETTE, type StatPillHandle,
  drawButton,
  drawPanel,
  enamel,
  reefFont,
  TEXT_RESOLUTION,
  type Enamel,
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
  readonly onPlayAgain?: () => void;
  readonly onRetrySubmission?: () => void;
  readonly onShareRun?: () => Promise<ShareRunResponse>;
}

const ENDED_PANEL_WIDTH = 472;
const ENDED_PANEL_HEIGHT = 326;
const REEF_BAR_WIDTH = 340;

/**
 * In-Phaser gameplay HUD, Pause menu (RESUME / QUIT with confirmation),
 * and end-of-run summary panels ("GAME OVER" / "SURVIVED 60s" / "PRACTICE ENDED")
 * with Play Again, Today's Reef progress, submission retry, and Share to Comments.
 */
export class TemporaryDebugHud {
  private readonly root: Phaser.GameObjects.Container;
  private readonly statusBar: Phaser.GameObjects.Container;
  private readonly timeValue: Phaser.GameObjects.Text;
  private readonly scoreValue: StatPillHandle;
  private readonly trashValue: StatPillHandle;
  private practice = false;
  private readonly pauseBtn: Phaser.GameObjects.Container;

  private readonly pausedOverlay: Phaser.GameObjects.Container;
  private readonly pauseMenuGroup: Phaser.GameObjects.Container;
  private readonly quitConfirmGroup: Phaser.GameObjects.Container;

  private readonly endedOverlay: Phaser.GameObjects.Container;
  private readonly endedBg: Phaser.GameObjects.Graphics;
  private readonly endedSummaryGroup: Phaser.GameObjects.Container;
  private readonly endedTitle: Phaser.GameObjects.Text;
  private readonly endedStanding: Phaser.GameObjects.Text;
  private readonly endedScore: Phaser.GameObjects.Text;
  private readonly endedKeyStats: Phaser.GameObjects.Text;
  private readonly endedBreakdown: Phaser.GameObjects.Text;
  private readonly endedReefGroup: Phaser.GameObjects.Container;
  private readonly endedReefLabel: Phaser.GameObjects.Text;
  private readonly endedReefPct: Phaser.GameObjects.Text;
  private readonly endedReefFill: Phaser.GameObjects.Graphics;
  private readonly endedSubmissionStatus: Phaser.GameObjects.Text;
  private readonly endedRetrySaveBtn: Phaser.GameObjects.Container;

  private readonly endedMainMenuBtn: Phaser.GameObjects.Container;
  private readonly endedRetryBtn: Phaser.GameObjects.Container;
  private readonly endedPlayAgainBtn: Phaser.GameObjects.Container;
  private readonly endedShareBtn: Phaser.GameObjects.Container;

  private readonly shareGroup: Phaser.GameObjects.Container;
  private readonly shareHeading: Phaser.GameObjects.Text;
  private readonly sharePreviewText: Phaser.GameObjects.Text;
  private readonly shareMessageText: Phaser.GameObjects.Text;
  private readonly sharePostBtn: Phaser.GameObjects.Container;
  private readonly shareCopyBtn: Phaser.GameObjects.Container;
  private readonly shareOpenPostBtn: Phaser.GameObjects.Container;
  private readonly shareBackBtn: Phaser.GameObjects.Container;

  private readonly cleanups: Array<() => void> = [];
  private latestScore: ScoreSnapshot;
  private latestSession: SessionSnapshot;
  private latestResult: RunResult | null = null;
  private latestSubmission: RunSubmissionStatus = { state: 'idle' };
  private latestShareResponse: ShareRunResponse | null = null;
  private shareCompleted = false;
  private sharePending = false;
  private confirmingQuit = false;
  private exitRequested = false;

  private readonly onRetrySubmission?: (() => void) | undefined;
  private readonly onShareRun?: (() => Promise<ShareRunResponse>) | undefined;

  constructor({
    scene,
    eventBus,
    initialScore,
    initialSession,
    onPauseToggle,
    onQuitToMenu,
    onPracticeRetry,
    onPlayAgain,
    onRetrySubmission,
    onShareRun,
  }: TemporaryDebugHudOptions) {
    this.onRetrySubmission = onRetrySubmission;
    this.onShareRun = onShareRun;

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

    const triggerPlayAgain = (): void => {
      if (this.exitRequested || !onPlayAgain) {
        return;
      }
      this.exitRequested = true;
      onPlayAgain();
    };

    this.latestScore = initialScore;
    this.latestSession = initialSession;

    this.root = scene.add.container(0, 0).setDepth(100);

    this.practice = initialSession.tutorialSubMode === 'PRACTICE';
    this.statusBar = scene.add.container(16, 30);
    this.scoreValue = createStatPill(scene, 0, 0, 142, ASSET_KEYS.UI_STAR, 24, initialScore.score);
    this.trashValue = createStatPill(scene, 158, 0, 142, ASSET_KEYS.TRASH_BOTTLE, 24, initialScore.totalCollected);
    this.statusBar.add([this.scoreValue.container, this.trashValue.container]);
    onTouchLayout(this.statusBar, minimum => this.statusBar.setScale(Math.max(1, Math.min(1.35, minimum / 56))));
    this.timeValue = createStrokedText(scene, GAME_WIDTH - 86, 30, '', '32px', PALETTE.whiteHex, 5).setOrigin(1, 0.5);
    this.pauseBtn = this.createIconCircleButton(scene, GAME_WIDTH - 42, 30, 46, ASSET_KEYS.UI_PAUSE, onPauseToggle);

    // PAUSED overlay with opaque backdrop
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
    onTouchLayout(pauseBackdrop, (_minimum, bounds) => {
      const expanded = scene.game.canvas.parentElement?.hasAttribute('data-expanded');
      const y = bounds.top + (expanded ? 26 : 30);
      this.statusBar.setPosition(bounds.left + 16, y);
      this.timeValue.setPosition(bounds.right - 86, y);
      this.pauseBtn.setPosition(bounds.right - 42, y);
      pauseBackdrop.setSize(bounds.width, bounds.height);
    });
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
    onTouchLayout(pausedPanel, (minimum) =>
      pausedPanel.setScale(Math.max(1, Math.min(1.25, minimum / 64))),
    );
    const pausedBg = scene.add.graphics();
    drawPanel(pausedBg, 412, 204);
    pausedBg.lineStyle(1, 0x45697a).lineBetween(-158, -12, 158, -12);

    this.pauseMenuGroup = scene.add.container(0, 0);
    const pausedTitle = scene.add
      .text(0, -47, 'PAUSED', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '32px',
        fontStyle: 'bold',
        color: '#e7f6ff',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);
    const resumeBtn = this.createIconCircleButton(scene, 0, 24, 68, ASSET_KEYS.UI_RESUME, onPauseToggle);
    const quitBtn = this.createIconCircleButton(scene, -92, 30, 52, ASSET_KEYS.UI_HOME, () => {
      if (this.latestSession.mode === 'DAILY_CHALLENGE') {
        this.setQuitConfirmation(true);
        return;
      }
      triggerQuit();
    });
    const audioBtn = this.createIconCircleButton(scene, 92, 30, 52,
      sound.getMuted() ? ASSET_KEYS.UI_AUDIO_OFF : ASSET_KEYS.UI_AUDIO_ON, () => {
        const muted = sound.toggleMute();
        const icon = audioBtn.first;
        if (icon instanceof Phaser.GameObjects.Image) {
          icon.setTexture(muted ? ASSET_KEYS.UI_AUDIO_OFF : ASSET_KEYS.UI_AUDIO_ON);
        }
      });
    this.pauseMenuGroup.add([pausedTitle, resumeBtn, quitBtn, audioBtn]);

    this.quitConfirmGroup = scene.add.container(0, 0).setVisible(false);
    const confirmTitle = scene.add
      .text(0, -54, 'QUIT DAILY CHALLENGE?', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#ff9b9b',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);
    const confirmSub = scene.add
      .text(0, -1, 'Abandon this run and return to Main Menu?', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '16px',
        color: '#e7f6ff',
        align: 'center',
        wordWrap: { width: 370 },
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);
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

    // ENDED summary overlay
    this.endedOverlay = scene.add.container(0, 0).setVisible(false);
    const endedBackdrop = scene.add
      .rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT / 2,
        GAME_WIDTH,
        GAME_HEIGHT,
        0x04131f,
        0.72,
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

    const endedPanel = scene.add.container(GAME_WIDTH / 2, GAME_HEIGHT / 2);
    onTouchLayout(endedPanel, (minimum) =>
      endedPanel.setScale(Math.max(1, Math.min(1.12, minimum / 64))),
    );
    this.endedBg = scene.add.graphics();

    this.endedSummaryGroup = scene.add.container(0, 0);
    this.endedTitle = scene.add
      .text(0, -132, '', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '26px',
        fontStyle: 'bold',
        color: '#ffffff',
        align: 'center',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.endedScore = scene.add
      .text(0, -96, '', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '30px',
        fontStyle: 'bold',
        color: '#ffda89',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.endedStanding = scene.add
      .text(0, -69, '', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#80e6c7',
        align: 'center',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.endedKeyStats = scene.add
      .text(0, -40, '', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#e7f6ff',
        align: 'center',
        wordWrap: { width: ENDED_PANEL_WIDTH - 44 },
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.endedBreakdown = scene.add
      .text(0, -4, '', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '14px',
        color: '#b7dff2',
        align: 'center',
        lineSpacing: 5,
        wordWrap: { width: ENDED_PANEL_WIDTH - 44 },
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    // Today's Reef compact progress inside ended panel (Daily Challenge only)
    this.endedReefGroup = scene.add.container(0, 44);
    const reefTrack = scene.add.graphics();
    reefTrack
      .fillStyle(0x041521, 0.94)
      .fillRoundedRect(-REEF_BAR_WIDTH / 2, 0, REEF_BAR_WIDTH, 11, 5.5);
    reefTrack
      .lineStyle(1, 0x56899a, 0.9)
      .strokeRoundedRect(-REEF_BAR_WIDTH / 2, 0, REEF_BAR_WIDTH, 11, 5.5);
    this.endedReefFill = scene.add.graphics();
    this.endedReefLabel = scene.add
      .text(-REEF_BAR_WIDTH / 2, -12, "YOUR REEF TODAY", {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#a8e6ff',
      })
      .setOrigin(0, 0.5)
      .setResolution(TEXT_RESOLUTION);
    this.endedReefPct = scene.add
      .text(REEF_BAR_WIDTH / 2, -12, '', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffda89',
      })
      .setOrigin(1, 0.5)
      .setResolution(TEXT_RESOLUTION);
    this.endedReefGroup.add([
      reefTrack,
      this.endedReefFill,
      this.endedReefLabel,
      this.endedReefPct,
    ]);

    this.endedSubmissionStatus = scene.add
      .text(0, 74, '', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '12px',
        color: '#a8e6ff',
        align: 'center',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.endedRetrySaveBtn = this.createActionButton(
      scene,
      155,
      74,
      96,
      26,
      enamel.coral,
      'RETRY SAVE',
      () => this.onRetrySubmission?.(),
      '11px',
    ).setVisible(false);

    this.endedPlayAgainBtn = this.createActionButton(
      scene,
      -140,
      120,
      126,
      44,
      enamel.honey,
      'PLAY AGAIN',
      triggerPlayAgain,
      '14px',
    );
    this.endedShareBtn = this.createActionButton(
      scene,
      0,
      120,
      132,
      44,
      enamel.lagoon,
      'SHARE SCORE',
      () => this.openShareConfirmation(),
      '14px',
    );
    this.endedMainMenuBtn = this.createActionButton(
      scene,
      140,
      120,
      126,
      44,
      enamel.deep,
      'MAIN MENU',
      triggerQuit,
      '14px',
    );
    this.endedRetryBtn = this.createActionButton(
      scene,
      -82,
      118,
      146,
      46,
      enamel.honey,
      'RETRY PRACTICE',
      triggerRetry,
      '14px',
    ).setVisible(false);

    this.endedSummaryGroup.add([
      this.endedTitle,
      this.endedScore,
      this.endedStanding,
      this.endedKeyStats,
      this.endedBreakdown,
      this.endedReefGroup,
      this.endedSubmissionStatus,
      this.endedRetrySaveBtn,
      this.endedPlayAgainBtn,
      this.endedShareBtn,
      this.endedRetryBtn,
      this.endedMainMenuBtn,
    ]);

    // Share confirmation / fallback sub-view inside endedPanel
    this.shareGroup = scene.add.container(0, 0).setVisible(false);
    this.shareHeading = scene.add
      .text(0, -124, 'SHARE TO COMMENTS', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '21px',
        fontStyle: 'bold',
        color: '#e7f6ff',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.sharePreviewText = scene.add
      .text(0, -28, '', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '13px',
        color: '#d8f4ff',
        align: 'center',
        lineSpacing: 5,
        wordWrap: { width: ENDED_PANEL_WIDTH - 56 },
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.shareMessageText = scene.add
      .text(0, 62, '', {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffda89',
        align: 'center',
        wordWrap: { width: ENDED_PANEL_WIDTH - 52 },
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.sharePostBtn = this.createActionButton(
      scene,
      -74,
      118,
      138,
      44,
      enamel.honey,
      'POST COMMENT',
      () => {
        void this.executeShareToComments();
      },
      '13px',
    );
    this.shareCopyBtn = this.createActionButton(
      scene,
      -134,
      118,
      118,
      44,
      enamel.honey,
      'COPY RECAP',
      () => {
        void this.copyFallbackRecap();
      },
      '13px',
    ).setVisible(false);
    this.shareOpenPostBtn = this.createActionButton(
      scene,
      0,
      118,
      118,
      44,
      enamel.lagoon,
      'OPEN POST',
      () => this.openFallbackPost(),
      '13px',
    ).setVisible(false);
    this.shareBackBtn = this.createActionButton(
      scene,
      74,
      118,
      118,
      44,
      enamel.deep,
      'BACK',
      () => this.closeSharePanel(),
      '14px',
    );

    this.shareGroup.add([
      this.shareHeading,
      this.sharePreviewText,
      this.shareMessageText,
      this.sharePostBtn,
      this.shareCopyBtn,
      this.shareOpenPostBtn,
      this.shareBackBtn,
    ]);

    endedPanel.add([this.endedBg, this.endedSummaryGroup, this.shareGroup]);
    this.endedOverlay.add([endedBackdrop, endedPanel]);

    this.root.add([
      this.timeValue,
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
      this.latestResult = null;
      this.latestSubmission = { state: 'idle' };
      this.latestShareResponse = null;
      this.shareCompleted = false;
      this.sharePending = false;
      this.setQuitConfirmation(false);
      this.closeSharePanel();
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
      this.latestResult = payload.result;
      this.setQuitConfirmation(false);
      this.closeSharePanel();
      this.renderEndedOverlay(payload.result);
      this.syncUiState();
    });

    const unsubReset = eventBus.on('session:reset', (payload) => {
      this.latestSession = payload.session;
      this.latestScore = payload.score;
      this.latestResult = null;
      this.latestSubmission = { state: 'idle' };
      this.setQuitConfirmation(false);
      this.closeSharePanel();
      this.syncUiState();
    });

    const unsubSubmission = eventBus.on('run:submissionChanged', (status) => {
      this.latestSubmission = status;
      if (this.latestResult) {
        this.renderSubmissionState();
      }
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
      unsubSubmission,
    );
  }

  private setQuitConfirmation(confirming: boolean): void {
    this.confirmingQuit = confirming;
    this.pauseMenuGroup.setVisible(!this.confirmingQuit);
    this.quitConfirmGroup.setVisible(this.confirmingQuit);
  }

  private openShareConfirmation(): void {
    if (
      !this.latestResult ||
      this.latestResult.mode !== 'DAILY_CHALLENGE' ||
      this.latestSubmission.state !== 'submitted' ||
      this.shareCompleted
    ) {
      return;
    }

    const sub = this.latestSubmission;
    const survivedStr =
      this.latestResult.endReason === 'time_expired'
        ? 'Survived 60s!'
        : `Caught at ${(this.latestResult.elapsedMs / 1000).toFixed(1)}s`;
    const rankStr = sub.rank !== null ? ` • Daily Rank #${sub.rank}` : '';

    this.endedSummaryGroup.setVisible(false);
    this.shareGroup.setVisible(true);
    this.shareHeading.setText('POST SCORE TO COMMENTS?');
    this.sharePreviewText.setText(
      [
        `Octo Drop Daily — ${sub.validatedScore} pts (${survivedStr}${rankStr})`,
        `Cleared ${this.latestResult.totalCollected} trash • Reef at ${sub.reef.percentComplete}%`,
      ].join('\n'),
    );
    this.shareMessageText.setText(
      sub.authenticated
        ? 'This posts a comment under your Reddit account (if permitted by Reddit).'
        : 'Reddit login needed to post directly; you can still copy your recap.',
    );
    this.sharePostBtn.setVisible(sub.authenticated && !this.sharePending);
    this.shareCopyBtn.setVisible(!sub.authenticated);
    this.shareOpenPostBtn.setVisible(false);
    this.shareBackBtn.setPosition(74, 118);
  }

  private closeSharePanel(): void {
    this.shareGroup.setVisible(false);
    this.endedSummaryGroup.setVisible(true);
  }

  private async executeShareToComments(): Promise<void> {
    if (this.sharePending || this.shareCompleted || !this.onShareRun) {
      return;
    }
    this.sharePending = true;
    this.sharePostBtn.setVisible(false);
    this.shareMessageText.setText('Posting comment to Reddit...');

    try {
      const res = await this.onShareRun();
      this.latestShareResponse = res;
      if (res.ok) {
        this.shareCompleted = true;
        this.shareHeading.setText('SHARED TO COMMENTS ✓');
        this.shareMessageText.setColor('#6ff7c6').setText(res.message);
        this.shareOpenPostBtn.setVisible(Boolean(res.commentUrl ?? res.postUrl));
        this.shareOpenPostBtn.setPosition(-74, 118);
        this.shareCopyBtn.setVisible(false);
        this.shareBackBtn.setPosition(74, 118);
        this.updateShareButtonLabel('SHARED ✓');
        return;
      }

      this.shareHeading.setText('SHARE RECAP');
      this.shareMessageText.setColor('#ffda89').setText(res.message);
      this.sharePreviewText.setText(res.fallbackText || this.sharePreviewText.text);
      this.shareCopyBtn.setVisible(true).setPosition(-134, 118);
      this.shareOpenPostBtn.setVisible(Boolean(res.postUrl)).setPosition(0, 118);
      this.shareBackBtn.setPosition(134, 118);
    } catch {
      this.shareMessageText
        .setColor('#ff9b9b')
        .setText('Failed to post comment right now. Please try again.');
      this.sharePostBtn.setVisible(true);
    } finally {
      this.sharePending = false;
    }
  }

  private async copyFallbackRecap(): Promise<void> {
    const text =
      this.latestShareResponse?.fallbackText ?? this.sharePreviewText.text;
    try {
      await navigator.clipboard.writeText(text);
      this.shareMessageText.setColor('#6ff7c6').setText('Copied recap to clipboard!');
      try {
        showToast('Score recap copied to clipboard!');
      } catch {
        // Standalone test environment without Devvit client bridge.
      }
    } catch {
      this.shareMessageText
        .setColor('#ff9b9b')
        .setText('Clipboard blocked by browser; select recap above manually.');
    }
  }

  private openFallbackPost(): void {
    const targetUrl =
      this.latestShareResponse?.commentUrl ?? this.latestShareResponse?.postUrl;
    if (!targetUrl) {
      return;
    }
    try {
      navigateTo(targetUrl);
    } catch {
      // Ignore outside Devvit runtime.
    }
  }

  private updateShareButtonLabel(label: string): void {
    const children = this.endedShareBtn.list;
    for (const child of children) {
      if (child instanceof Phaser.GameObjects.Text) {
        child.setText(label);
      }
    }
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
    fontSize = '16px',
  ): Phaser.GameObjects.Container {
    const container = scene.add.container(x, y);
    const bg = scene.add.graphics();
    drawButton(bg, width, height, tone);

    const text = scene.add
      .text(0, 0, label, {
        stroke: PALETTE.navyHex, strokeThickness: 3,
        fontFamily: reefFont,
        fontSize,
        fontStyle: 'bold',
        color: tone.ink,
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    container.add([bg, text]);
    configureTouchButton(container, bg, text, width, height, label === 'PAUSE');

    container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => {
      drawButton(bg, width, height, tone, true);
    });
    container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
      drawButton(bg, width, height, tone, false);
    });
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
    this.root.scene.game.canvas.parentElement?.toggleAttribute('data-paused', phase === 'PAUSED');
    this.pausedOverlay.setVisible(phase === 'PAUSED');
    this.endedOverlay.setVisible(phase === 'ENDED');
    this.pauseBtn.setVisible(phase === 'ACTIVE');
    this.timeValue.setVisible(phase === 'ACTIVE');
    this.statusBar.setVisible(phase === 'ACTIVE');

    this.renderStatusBar();
  }

  private renderStatusBar(): void {
    const isTutorial = this.latestSession.mode === 'TUTORIAL';
    const time = `${(this.latestSession.remainingMs / 1000).toFixed(1)}s`;
    this.timeValue.setText(
      isTutorial ? (this.practice ? 'Practice' : 'Guided') : time,
    );
    this.scoreValue.setValue(String(this.latestScore.score));
    this.trashValue.setValue(String(this.latestScore.totalCollected));
  }

  private renderEndedOverlay(result: RunResult): void {
    const isPractice = result.mode === 'TUTORIAL';
    const survived = result.endReason === 'time_expired';
    const borderColor = isPractice
      ? 0x7dd8ff
      : survived
        ? 0x4be3ac
        : 0xff6b6b;

    drawPanel(
      this.endedBg,
      ENDED_PANEL_WIDTH,
      ENDED_PANEL_HEIGHT,
      borderColor,
    );
    this.endedBg.lineStyle(1, 0x426675).lineBetween(-196, 20, 196, 20);

    if (isPractice) {
      this.endedTitle.setText('PRACTICE ENDED').setColor('#7dd8ff');
      this.endedStanding.setText('Practice runs do not affect daily rankings.');
      this.endedReefGroup.setVisible(false);
      this.endedSubmissionStatus.setText('');
      this.endedRetrySaveBtn.setVisible(false);
      this.endedPlayAgainBtn.setVisible(false);
      this.endedShareBtn.setVisible(false);
      this.endedRetryBtn.setVisible(true).setPosition(-82, 118);
      this.endedMainMenuBtn.setPosition(86, 118);
    } else {
      this.endedTitle
        .setText(survived ? 'SURVIVED 60s' : 'GAME OVER')
        .setColor(survived ? '#6ff7c6' : '#ff7b7b');
      this.endedReefGroup.setVisible(true);
      this.endedRetryBtn.setVisible(false);
      this.endedPlayAgainBtn.setVisible(true).setPosition(-140, 120);
      this.endedShareBtn.setVisible(true).setPosition(0, 120);
      this.endedMainMenuBtn.setPosition(140, 120);
      this.updateShareButtonLabel(this.shareCompleted ? 'SHARED ✓' : 'SHARE SCORE');
      this.renderSubmissionState();
    }

    const survivalSec = (result.elapsedMs / 1000).toFixed(1);
    this.endedScore.setText(`${result.score} points`);
    this.endedKeyStats.setText(
      `${survivalSec}s survived    \u2022    ${result.totalCollected} trash collected`,
    );

    this.endedBreakdown.setText(
      [
        `Bottles: ${result.bottlesCollected}     Rings: ${result.ringsCollected}`,
        `Cans: ${result.cansCollected}        Gears: ${result.gearsCollected}`,
      ].join('\n'),
    );
  }

  private renderSubmissionState(): void {
    if (!this.latestResult || this.latestResult.mode !== 'DAILY_CHALLENGE') {
      return;
    }
    const status = this.latestSubmission;
    if (status.state === 'idle' || status.state === 'submitting') {
      this.endedStanding.setColor('#a8e6ff').setText('Saving daily run...');
      this.endedSubmissionStatus
        .setColor('#a8e6ff')
        .setText('Calculating Reef contribution...');
      this.endedRetrySaveBtn.setVisible(false);
      this.endedShareBtn.setAlpha(0.55);
      return;
    }

    if (status.state === 'submitted') {
      this.endedScore.setText(status.validatedScore + ' points | ' + (status.appliedMultiplier ?? 1) + 'x');
      this.endedRetrySaveBtn.setVisible(false);
      this.endedShareBtn.setAlpha(1);
      if (status.authenticated) {
        const pbText =
          status.personalBest !== null ? `PB: ${status.personalBest}` : '';
        const rankText = status.rank !== null ? `Rank #${status.rank}` : '';
        const prefix = status.isNewPersonalBest ? 'NEW PERSONAL BEST! • ' : '';
        this.endedStanding
          .setColor(status.isNewPersonalBest ? '#6ff7c6' : '#ffda89')
          .setText(`${prefix}${[rankText, pbText].filter(Boolean).join(' • ')}`);
      } else {
        this.endedStanding
          .setColor('#a8e6ff')
          .setText('Trash counted for Reef! Sign in to rank on leaderboard.');
      }

      this.drawEndedReefBar(status.reef, status.trashContributed);
      this.endedSubmissionStatus
        .setColor('#80e6c7')
        .setText(
          `${status.reef.totalTrashCleared} today | ${status.allTimeTrash ?? 0} all-time | Next run ${status.nextMultiplier ?? 1}x`,
        );
      return;
    }

    if (status.state === 'error') {
      this.endedStanding
        .setColor('#ff9b9b')
        .setText('Could not reach server to save score.');
      this.endedSubmissionStatus
        .setColor('#ff9b9b')
        .setText(status.message);
      this.endedRetrySaveBtn.setVisible(status.canRetry);
      this.endedShareBtn.setAlpha(0.5);
      return;
    }

    // offline state
    this.endedStanding
      .setColor('#a8e6ff')
      .setText('Offline preview — score not submitted.');
    this.endedSubmissionStatus
      .setColor('#a8e6ff')
      .setText('Play in Reddit to update Today\'s Reef & Daily Leaderboard.');
    this.endedRetrySaveBtn.setVisible(false);
    this.endedShareBtn.setAlpha(0.45);
  }

  private drawEndedReefBar(
    reef: ReefProgressSnapshot,
    added: number,
  ): void {
    const pctStr =
      reef.percentComplete % 1 === 0
        ? `${reef.percentComplete.toFixed(0)}%`
        : `${reef.percentComplete.toFixed(1)}%`;
    this.endedReefLabel.setText(
      `YOUR REEF TODAY (+${added})`,
    );
    this.endedReefPct
      .setColor(reef.goalReached ? '#6ff7c6' : '#ffda89')
      .setText(`${pctStr} (${reef.totalTrashCleared}/${reef.targetTrash})`);

    this.endedReefFill.clear();
    const ratio = Math.max(0, Math.min(1, reef.percentComplete / 100));
    if (ratio > 0) {
      const fillWidth = Math.max(8, (REEF_BAR_WIDTH - 2) * ratio);
      this.endedReefFill
        .fillStyle(reef.goalReached ? 0x6ff7c6 : 0xffc55e, 1)
        .fillRoundedRect(-REEF_BAR_WIDTH / 2 + 1, 1, fillWidth, 9, 4.5);
    }
  }

  destroy(): void {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.root.scene?.game.canvas.parentElement?.removeAttribute('data-paused');
    this.root.destroy(true);
  }
}
