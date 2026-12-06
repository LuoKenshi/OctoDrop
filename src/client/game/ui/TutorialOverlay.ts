import { drawPanel, drawButton, enamel, reefFont, TEXT_RESOLUTION } from './ReefStyle';
import { configureTouchButton, onTouchLayout } from './TouchLayout';
import Phaser from 'phaser';
import { GAME_WIDTH } from '../config/constants';
import type { TutorialStepPayload } from '../contracts/playerTypes';

export interface TutorialOverlayOptions {
  readonly scene: Phaser.Scene;
  readonly onSkipToPractice: () => void;
}

const BANNER_WIDTH = 560;
const BANNER_HEIGHT = 76;
const BANNER_Y = 108;

/**
 * Unobtrusive top-center instruction banner and "SKIP TUTORIAL" action shown
 * only in TUTORIAL mode, kept clear of bottom touch controls and top HUD badges.
 */
export class TutorialOverlay {
  private readonly root: Phaser.GameObjects.Container;
  private readonly bannerContainer: Phaser.GameObjects.Container;
  private readonly bannerBg: Phaser.GameObjects.Graphics;
  private readonly titleText: Phaser.GameObjects.Text;
  private readonly instructionText: Phaser.GameObjects.Text;
  private readonly skipButton: Phaser.GameObjects.Container;
  private practiceBannerHideTimer: number | null = null;

  constructor({ scene, onSkipToPractice }: TutorialOverlayOptions) {
    this.root = scene.add.container(0, 0).setDepth(95);

    this.bannerContainer = scene.add.container(GAME_WIDTH / 2, BANNER_Y);
    onTouchLayout(this.bannerContainer, minimum => {
      const scale = Math.max(1, Math.min(1.18, minimum / 62));
      this.bannerContainer.setScale(scale);
      // Keep the prompt between the HUD artwork and the player spawn.
      const top = Math.min(88, minimum * 0.82 + 3);
      this.bannerContainer.y = Math.max(BANNER_Y, top + BANNER_HEIGHT * scale / 2);
    });
    this.bannerBg = scene.add.graphics();
    this.drawBannerBg(0x81d7cc);

    this.titleText = scene.add
      .text(0, -21, '', {
        fontFamily: reefFont,
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#ffdc8a',
        align: 'center',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.instructionText = scene.add
      .text(0, 9, '', {
        fontFamily: reefFont,
        fontSize: '16px',
        color: '#f3fbff',
        align: 'center',
        wordWrap: { width: BANNER_WIDTH - 28 },
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    this.bannerContainer.add([
      this.bannerBg,
      this.titleText,
      this.instructionText,
    ]);

    this.skipButton = this.createSkipButton(scene, onSkipToPractice);
    this.root.add([this.bannerContainer, this.skipButton]);
  }

  updateStep(payload: TutorialStepPayload, isRetryHighlight = false): void {
    this.clearPracticeHideTimer();
    this.bannerContainer.setVisible(true);

    this.titleText.setText(payload.title);
    this.titleText.setColor(isRetryHighlight ? '#ff9b9b' : '#7dd8ff');
    this.instructionText.setText(payload.instruction);
    this.drawBannerBg(isRetryHighlight ? 0xff7b7b : 0x81d7cc);

    const isPractice = payload.step === 'FREE_PRACTICE';
    this.skipButton.setVisible(!isPractice);

    if (isPractice) {
      this.practiceBannerHideTimer = window.setTimeout(() => {
        this.practiceBannerHideTimer = null;
        this.bannerContainer.setVisible(false);
      }, 5500);
    }
  }

  setVisible(visible: boolean): void {
    this.root.setVisible(visible);
  }

  destroy(): void {
    this.clearPracticeHideTimer();
    this.root.destroy(true);
  }

  private drawBannerBg(borderColor: number): void {
    drawPanel(this.bannerBg, BANNER_WIDTH, BANNER_HEIGHT, borderColor);
  }

  private createSkipButton(
    scene: Phaser.Scene,
    onSkipToPractice: () => void,
  ): Phaser.GameObjects.Container {
    const width = 138;
    const height = 48;
    const container = scene.add.container(GAME_WIDTH - 178, 24);
    const bg = scene.add.graphics();
    drawButton(bg, width, height, enamel.deep);

    const label = scene.add
      .text(0, 0, 'SKIP TO PRACTICE', {
        fontFamily: reefFont,
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#e7f6ff',
      })
      .setOrigin(0.5)
      .setResolution(TEXT_RESOLUTION);

    container.add([bg, label]);
    configureTouchButton(container, bg, label, width, height, true);

    container.on(
      Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN,
      (
        _pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData,
      ) => {
        event.stopPropagation();
        onSkipToPractice();
      },
    );

    return container;
  }

  private clearPracticeHideTimer(): void {
    if (this.practiceBannerHideTimer !== null) {
      window.clearTimeout(this.practiceBannerHideTimer);
      this.practiceBannerHideTimer = null;
    }
  }
}
