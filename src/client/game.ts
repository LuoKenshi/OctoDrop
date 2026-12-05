import { OctoDropEngine } from './game/core/OctoDropEngine';
import { getTemporaryUtcDailySeed } from './game/core/TemporaryDailySeed';

const MAX_SIZE_WAIT_MS = 250;

let activeEngine: OctoDropEngine | null = null;
let mountObserver: ResizeObserver | null = null;
let mountRafId: number | null = null;
let mountTimeoutId: number | null = null;
let settleTimeoutId: number | null = null;
let isDisposed = false;
let disposeDisplay: (() => void) | undefined;

function hasValidDimensions(element: HTMLElement): boolean {
  return element.clientWidth > 0 && element.clientHeight > 0;
}

function clearPendingMount(): void {
  if (mountObserver) {
    mountObserver.disconnect();
    mountObserver = null;
  }
  if (mountRafId !== null) {
    window.cancelAnimationFrame(mountRafId);
    mountRafId = null;
  }
  if (mountTimeoutId !== null) {
    window.clearTimeout(mountTimeoutId);
    mountTimeoutId = null;
  }
}

function destroyEngine(): void {
  isDisposed = true;
  disposeDisplay?.();
  disposeDisplay = undefined;
  clearPendingMount();
  if (settleTimeoutId !== null) {
    window.clearTimeout(settleTimeoutId);
    settleTimeoutId = null;
  }
  if (activeEngine) {
    activeEngine.destroy();
    activeEngine = null;
  }
}

function showMountError(rootElement: HTMLElement, error: unknown): void {
  const message =
    error instanceof Error ? error.message : 'Unable to start Octo Drop.';
  console.error('[OctoDrop] Failed to initialize Phaser engine:', error);

  const errorNotice = document.createElement('p');
  errorNotice.textContent = `Octo Drop failed to load: ${message}`;
  errorNotice.style.color = '#e7f6ff';
  errorNotice.style.padding = '16px';
  errorNotice.style.textAlign = 'center';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = 'Retry';
  retry.addEventListener('click', () => createEngineWhenReady(rootElement), { once: true });
  rootElement.replaceChildren(errorNotice, retry);
}

function createEngineWhenReady(rootElement: HTMLElement): void {
  if (isDisposed || activeEngine) {
    return;
  }

  const mountNow = (forceMount = false): void => {
    if (isDisposed || activeEngine) {
      return;
    }
    if (!forceMount && !hasValidDimensions(rootElement)) {
      return;
    }

    clearPendingMount();
    rootElement.replaceChildren();

    try {
      const dailySeed = getTemporaryUtcDailySeed();
      activeEngine = new OctoDropEngine(rootElement, {
        seed: dailySeed,
        showTemporaryControls: true,
        showDebugHud: true,
        showDebugHitboxes: false,
      });
    } catch (error) {
      showMountError(rootElement, error);
      return;
    }

    const rotate = document.getElementById('rotate-screen');
    if (rotate instanceof HTMLButtonElement) {
      rotate.hidden = activeEngine.getCurrentScreen() !== 'MAIN_MENU';
      activeEngine.on('navigation:changed', ({ current }) => {
        rotate.hidden = current !== 'MAIN_MENU';
      });
    }

    // Refresh scale after initial webview modal animation settles.
    settleTimeoutId = window.setTimeout(() => {
      settleTimeoutId = null;
      activeEngine?.refreshScale();
    }, 150);
  };

  if (hasValidDimensions(rootElement)) {
    mountNow();
    return;
  }

  // Wait briefly for delayed Devvit webview sizing, then force-mount so we never stall.
  if (typeof ResizeObserver !== 'undefined') {
    mountObserver = new ResizeObserver(() => {
      if (hasValidDimensions(rootElement)) {
        mountNow();
      }
    });
    mountObserver.observe(rootElement);
  }

  const pollFrame = (): void => {
    if (isDisposed || activeEngine) {
      mountRafId = null;
      return;
    }
    if (hasValidDimensions(rootElement)) {
      mountNow();
      return;
    }
    mountRafId = window.requestAnimationFrame(pollFrame);
  };
  mountRafId = window.requestAnimationFrame(pollFrame);

  mountTimeoutId = window.setTimeout(() => {
    mountTimeoutId = null;
    mountNow(true);
  }, MAX_SIZE_WAIT_MS);
}

function bindDisplay(root: HTMLElement, area: HTMLElement, button: HTMLButtonElement): () => void {
  const mobile = window.matchMedia('(any-pointer: coarse)');
  let manual = false;
  let previousPortrait = window.innerHeight > window.innerWidth;
  const update = (): void => {
    if (!area.clientWidth || !area.clientHeight) return;
    const portrait = window.innerHeight > window.innerWidth;
    const rotate = manual && mobile.matches && portrait;
    if (rotate !== root.hasAttribute('data-rotated') || portrait !== previousPortrait) {
      activeEngine?.releaseAllInputs();
      activeEngine?.pauseSession();
    }
    previousPortrait = portrait;
    root.toggleAttribute('data-rotated', rotate);
    button.setAttribute('aria-pressed', String(manual));
    activeEngine?.refreshScale();
  };
  const toggle = (): void => {
    manual = !manual;
    update();
  };
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  // Complete the button gesture before moving the canvas underneath the finger.
  button.addEventListener('click', toggle, options);
  for (const type of ['touchstart', 'touchend', 'touchcancel', 'mousedown', 'mouseup']) {
    button.addEventListener(type, (event) => event.stopPropagation(), options);
  }
  // Suppress compatibility mouse clicks after Phaser has consumed the touch.
  root.addEventListener('touchend', (event) => {
    if (event.target instanceof HTMLCanvasElement && event.cancelable) event.preventDefault();
  }, { ...options, passive: false });
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
  if (observer) {
    observer.observe(area);
  } else {
    window.addEventListener('resize', update, options);
  }
  mobile.addEventListener('change', update);
  update();
  return () => {
    observer?.disconnect();
    listeners.abort();
    mobile.removeEventListener('change', update);
  };
}

function mountGameplayView(): void {
  const rootElement = document.getElementById('game-root');
  if (!(rootElement instanceof HTMLElement)) {
    throw new Error('Could not find #game-root container element.');
  }

  const area = document.getElementById('display-area');
  const rotate = document.getElementById('rotate-screen');
  if (area instanceof HTMLElement && rotate instanceof HTMLButtonElement) {
    disposeDisplay = bindDisplay(rootElement, area, rotate);
  }
  isDisposed = false;
  createEngineWhenReady(rootElement);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountGameplayView, {
    once: true,
  });
} else {
  mountGameplayView();
}

window.addEventListener('pagehide', (event) => {
  if (!event.persisted) {
    destroyEngine();
  }
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    activeEngine?.refreshScale();
  }
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    destroyEngine();
  });
}
