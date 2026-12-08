import type { ContributorsResponse, ReefProgressSnapshot } from '../../../shared/api';
import Phaser from 'phaser';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  RENDER_SCALE,
  SCENE_KEYS,
} from '../config/constants';
import { ASSET_KEYS } from '../config/movementConfig';
import type {
  LeaderboardEntry,
  LeaderboardProvider,
  LeaderboardSnapshot,
} from '../contracts/attemptPolicy';
import { startBackgroundGameplayPreload } from '../core/AssetPreloader';
import {
  drawButton,
  drawPanel,
  enamel,
  reefFont,
  TEXT_RESOLUTION,
  type Enamel,
} from '../ui/ReefStyle';
import { configureTouchButton, onTouchLayout } from '../ui/TouchLayout';

export interface LeaderboardSceneDependencies {
  readonly getDailySeed: () => string;
  readonly getChallengeDate: () => string;
  readonly leaderboardProvider: LeaderboardProvider;
  readonly onBackRequested: () => void;
}

/**
 * Live Daily Leaderboard screen showing Top 10 ranked players for the current UTC day,
 * highlights the caller's standing/personal best, and cleanly handles empty/offline states.
 */
export class LeaderboardScene extends Phaser.Scene {
  private readonly getDailySeed: () => string;
  private readonly getChallengeDate: () => string;
  private readonly leaderboardProvider: LeaderboardProvider;
  private readonly onBackRequested: () => void;
  private cleanupListeners: Array<() => void> = [];
  private disposed = false;
  private navigating = false;

  private subtitleText: Phaser.GameObjects.Text | null = null;
  private statusText: Phaser.GameObjects.Text | null = null;
  private rowsContainer: Phaser.GameObjects.Container | null = null;
  private standingText: Phaser.GameObjects.Text | null = null;
  private loading = false;
  private contributors = true;

  constructor({
    getDailySeed,
    getChallengeDate,
    leaderboardProvider,
    onBackRequested,
  }: LeaderboardSceneDependencies) {
    super({ key: SCENE_KEYS.LEADERBOARDS });
    this.getDailySeed = getDailySeed;
    this.getChallengeDate = getChallengeDate;
    this.leaderboardProvider = leaderboardProvider;
    this.onBackRequested = onBackRequested;
  }

  create(): void {
    this.disposed = false;
    this.navigating = false;
    this.cleanupListeners = [];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.teardown, this);
    this.cameras.main.setOrigin(0, 0).setZoom(RENDER_SCALE);

    this.add
      .image(GAME_WIDTH / 2, GAME_HEIGHT / 2, ASSET_KEYS.BACKGROUND_MENU)
      .setOrigin(0.5, 0.5)
      .setDisplaySize(GAME_WIDTH, GAME_HEIGHT)
      .setDepth(0);

    this.add
      .rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT / 2,
        GAME_WIDTH,
        GAME_HEIGHT,
        0x04131f,
        0.4,
      )
      .setDepth(1);

    const panelWidth = 580;
    const panelHeight = 336;
    const panel = this.add
      .container(GAME_WIDTH / 2, GAME_HEIGHT / 2)
      .setDepth(2);

    onTouchLayout(panel, (minimum) =>
      panel.setScale(Math.max(1, Math.min(1.12, minimum / 64))),
    );

    const bg = this.add.graphics();
    drawPanel(bg, panelWidth, panelHeight, 0x80d9cc);
    bg.lineStyle(1, 0x598695).lineBetween(-250, -104, 250, -104);
    bg.lineStyle(1, 0x426675).lineBetween(-250, 94, 250, 94);

    const heading = this.add
      .text(0, -142, 'REEF RANKINGS', {
        stroke: '#163351', strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '24px',
        fontStyle: 'bold',
        color: '#e7f6ff',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.subtitleText = this.add
      .text(0, -118, `UTC Challenge: ${this.getChallengeDate()}`, {
        stroke: '#163351', strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '13px',
        color: '#a8e6ff',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.rowsContainer = this.add.container(0, -88);

    this.statusText = this.add
      .text(0, -10, 'Loading daily rankings...', {
        stroke: '#163351', strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '15px',
        color: '#b7dff2',
        align: 'center',
        lineSpacing: 8,
        wordWrap: { width: panelWidth - 64 },
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.standingText = this.add
      .text(0, 108, '', {
        stroke: '#163351', strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#ffda89',
        align: 'center',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    const refreshButton = this.createActionButton(
      -174,
      138,
      142,
      40,
      enamel.deep,
      'REFRESH',
      () => {
        if (!this.loading) {
          void this.loadLeaderboard();
        }
      },
    );

    const backButton = this.createActionButton(
      174,
      138,
      142,
      40,
      enamel.lagoon,
      'BACK',
      () => {
        if (this.navigating) {
          return;
        }
        this.navigating = true;
        this.onBackRequested();
      },
    );

    const toggle = this.createActionButton(0, 138, 170, 40, enamel.deep, 'DAILY SCORES', () => {
      if (this.loading) return;
      this.contributors = !this.contributors;
      for (const child of toggle.list) if (child instanceof Phaser.GameObjects.Text) child.setText(this.contributors ? 'DAILY SCORES' : 'CONTRIBUTORS');
      void this.loadLeaderboard();
    });
    panel.add([
      bg,
      toggle,
      heading,
      this.subtitleText,
      this.rowsContainer,
      this.statusText,
      this.standingText,
      refreshButton,
      backButton,
    ]);

    void this.loadLeaderboard();

    const cancelPreload = startBackgroundGameplayPreload(this);

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.code === 'Escape' || event.code === 'Backspace') {
        this.onBackRequested();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const refreshScale = (): void => {
      if (this.sys) {
        this.scale.refresh();
      }
    };
    window.addEventListener('resize', refreshScale);
    window.visualViewport?.addEventListener('resize', refreshScale);

    this.cleanupListeners.push(() => {
      cancelPreload();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', refreshScale);
      window.visualViewport?.removeEventListener('resize', refreshScale);
    });
  }

  private async loadLeaderboard(): Promise<void> {
    if (this.disposed || this.loading) {
      return;
    }
    this.loading = true;
    this.rowsContainer?.removeAll(true);
    this.statusText?.setVisible(true).setText('Loading daily rankings...');
    this.standingText?.setText('');

    try {
      if (this.contributors) {
        const response = await fetch('/api/contributors');
        if (!response.ok) throw new Error('Unavailable');
        const data: ContributorsResponse & {community: ReefProgressSnapshot} = await response.json();
        if (this.disposed || !this.scene?.isActive()) return;
        const convert = (e: ContributorsResponse['entries'][number]) => ({
          rank: e.rank, username: e.username, score: e.allTime, totalCollected: e.today, survived: false,
        });
        this.renderSnapshot({available: true, challengeDateLabel: null,
          entries: data.entries.map(convert), totalPlayers: data.entries.length,
          currentUser: data.currentUser ? convert(data.currentUser) : null,
          statusMessage: 'No contributions recorded yet.'});
        this.subtitleText?.setText('CONTRIBUTORS | Community today ' + data.community.totalTrashCleared + '/' + data.community.targetTrash);
        return;
      }
      const snapshot = await this.leaderboardProvider.fetchDailyLeaderboard(
        this.getDailySeed(),
      );
      if (this.disposed || !this.scene?.isActive()) {
        return;
      }
      this.renderSnapshot(snapshot);
    } catch {
      if (!this.disposed && this.scene?.isActive()) {
        this.rowsContainer?.removeAll(true);
        this.statusText
          ?.setVisible(true)
          .setText(
            'Could not load daily rankings right now.\nTap REFRESH to try again.',
          );
        this.standingText?.setText('');
      }
    } finally {
      this.loading = false;
    }
  }

  private renderSnapshot(snapshot: LeaderboardSnapshot): void {
    if (snapshot.challengeDateLabel) {
      this.subtitleText?.setText(
        `UTC Challenge: ${snapshot.challengeDateLabel}  •  ${snapshot.totalPlayers} ${snapshot.totalPlayers === 1 ? 'player' : 'players'}`,
      );
    }

    if (!snapshot.available || snapshot.entries.length === 0) {
      this.rowsContainer?.removeAll(true);
      this.statusText?.setVisible(true).setText(snapshot.statusMessage);
      this.renderStandingFooter(snapshot);
      return;
    }

    this.statusText?.setVisible(false);
    this.renderTopRows(snapshot.entries, snapshot.currentUser?.username ?? null);
    this.renderStandingFooter(snapshot);
  }

  private renderTopRows(
    entries: readonly LeaderboardEntry[],
    currentUsername: string | null,
  ): void {
    const container = this.rowsContainer;
    if (!container) {
      return;
    }
    container.removeAll(true);

    const rowHeight = 17.5;
    entries.slice(0, 10).forEach((entry, index) => {
      const y = index * rowHeight;
      const isCurrentUser =
        currentUsername !== null &&
        entry.username.toLowerCase() === currentUsername.toLowerCase();

      if (isCurrentUser || index % 2 === 0) {
        const highlight = this.add.graphics();
        highlight
          .fillStyle(
            isCurrentUser ? 0x22687e : 0x0f3246,
            isCurrentUser ? 0.72 : 0.45,
          )
          .fillRoundedRect(-248, y - 8, 496, 16, 4);
        container.add(highlight);
      }

      const rankColor =
        entry.rank === 1
          ? '#ffd86b'
          : entry.rank === 2
            ? '#d9e8f5'
            : entry.rank === 3
              ? '#e7b089'
              : '#9cd6eb';

      const rankText = this.add
        .text(-238, y, `#${entry.rank}`, {
          stroke: '#163351', strokeThickness: 3,
        fontFamily: reefFont,
          fontSize: '12px',
          fontStyle: 'bold',
          color: rankColor,
        })
        .setOrigin(0, 0.5)
        .setResolution(TEXT_RESOLUTION);

      const userLabel =
        entry.username.length > 20
          ? `u/${entry.username.slice(0, 18)}..`
          : `u/${entry.username}`;
      const nameText = this.add
        .text(-190, y, isCurrentUser ? `${userLabel} (You)` : userLabel, {
          stroke: '#163351', strokeThickness: 3,
        fontFamily: reefFont,
          fontSize: '12px',
          fontStyle: isCurrentUser ? 'bold' : 'normal',
          color: isCurrentUser ? '#ffda89' : '#f0faff',
        })
        .setOrigin(0, 0.5)
        .setResolution(TEXT_RESOLUTION);

      const detailText = this.add
        .text(
          238,
          y,
          `${entry.score} ${this.contributors ? "all-time" : "pts"}  (${entry.totalCollected} ${this.contributors ? "today" : "trash"}${entry.survived ? ' ★' : ''})`,
          {
            stroke: '#163351', strokeThickness: 3,
        fontFamily: reefFont,
            fontSize: '12px',
            fontStyle: 'bold',
            color: isCurrentUser ? '#ffda89' : '#bce6f7',
          },
        )
        .setOrigin(1, 0.5)
        .setResolution(TEXT_RESOLUTION);

      container.add([rankText, nameText, detailText]);
    });
  }

  private renderStandingFooter(snapshot: LeaderboardSnapshot): void {
    if (!this.standingText) {
      return;
    }
    const me = snapshot.currentUser;
    if (!me) {
      this.standingText.setText(
        'Sign in to Reddit to save scores to the daily leaderboard.',
      );
      this.standingText.setColor('#a8e6ff');
      return;
    }
    if (me.rank !== null && me.score !== null) {
      const trashPart =
        me.totalCollected !== null ? ` • ${me.totalCollected} trash` : '';
      this.standingText.setText(
        `${this.contributors ? "Your contribution" : "Your Best Today"}: #${me.rank} — ${me.score} ${this.contributors ? "all-time" : "pts"}${trashPart}`,
      );
      this.standingText.setColor('#ffda89');
      return;
    }
    this.standingText.setText(
      `Ready, u/${me.username ?? 'player'}! Complete a Daily run to set your rank.`,
    );
    this.standingText.setColor('#a8e6ff');
  }

  private createActionButton(
    x: number,
    y: number,
    width: number,
    height: number,
    tone: Enamel,
    label: string,
    onClick: () => void,
  ): Phaser.GameObjects.Container {
    const container = this.add.container(x, y);
    const bg = this.add.graphics();
    drawButton(bg, width, height, tone);

    const text = this.add
      .text(0, 0, label, {
        stroke: '#163351', strokeThickness: 3,
        fontFamily: reefFont,
        fontSize: '15px',
        fontStyle: 'bold',
        color: tone.ink,
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    container.add([bg, text]);
    configureTouchButton(container, bg, text, width, height);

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

  private teardown(): void {
    this.events.off(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);
    this.events.off(Phaser.Scenes.Events.DESTROY, this.teardown, this);
    this.disposed = true;
    this.subtitleText = null;
    this.statusText = null;
    this.rowsContainer = null;
    this.standingText = null;
    for (const cleanup of this.cleanupListeners) {
      cleanup();
    }
    this.cleanupListeners = [];
  }
}
