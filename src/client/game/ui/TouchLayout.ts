import Phaser from 'phaser';
import { getVisibleBounds } from '../config/viewport';
import { isMobileTouchDevice } from '../input/InputCapabilities';

/** Convert a CSS touch target into world units using the unrotated FIT width. */
export function onTouchLayout(
  owner: Phaser.GameObjects.GameObject,
  layout: (minimum: number, bounds: ReturnType<typeof getVisibleBounds>) => void
): void {
  const scale = owner.scene.scale;
  const update = (): void => {
    const mobile = isMobileTouchDevice();
    const width = scale.displaySize.width;
    const bounds = getVisibleBounds(scale.gameSize);
    layout(mobile && width > 0 ? (44 * bounds.width) / width : 0, bounds);
  };
  update();
  scale.on(Phaser.Scale.Events.RESIZE, update);
  owner.once(Phaser.GameObjects.Events.DESTROY, () =>
    scale.off(Phaser.Scale.Events.RESIZE, update)
  );
}

export function configureTouchButton(
  button: Phaser.GameObjects.Container,
  background: Phaser.GameObjects.Graphics,
  label: Phaser.GameObjects.Text,
  width: number,
  height: number,
  atTop = false
): void {
  const hitArea = new Phaser.Geom.Rectangle();
  button.setInteractive({
    hitArea,
    hitAreaCallback: Phaser.Geom.Rectangle.Contains,
    useHandCursor: true,
  });
  const originalY = button.y;
  onTouchLayout(button, (minimum) => {
    const w = Math.max(width, minimum);
    const h = Math.max(height, minimum);
    button.setSize(w, h);
    hitArea.setTo(0, 0, w, h);
    // Keep compact panel artwork clear of adjacent text while allowing a larger tap area.
    background.setScale(w / width, Math.min(h / height, 1.25));
    label.setScale(
      Math.min(1.45, Math.max(1, minimum / height), (w - 16) / label.width)
    );
    if (atTop) button.y = Math.max(originalY, h / 2);
  });
}
