import './game.css';
import type { DailyInitResponse } from '../shared/api';
import { buildDailyChallengeConfig } from '../shared/challenge';
import { OctoDropEngine } from './game/core/OctoDropEngine';
import { isMobileTouchDevice } from './game/input/InputCapabilities';
import { DevvitApiClient } from './game/services/RedditApiClient';

const MAX_SIZE_WAIT_MS = 250;

let activeEngine: OctoDropEngine | null = null;
let mountObserver: ResizeObserver | null = null;
let mountRafId: number | null = null;
let mountTimeoutId: number | null = null;
let settleTimeoutId: number | null = null;
let loaderHideTimeoutId: number | null = null;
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
  if (loaderHideTimeoutId !== null) {
    window.clearTimeout(loaderHideTimeoutId);
    loaderHideTimeoutId = null;
  }
  if (activeEngine) {
    activeEngine.destroy();
    activeEngine = null;
  }
}

function setBootLoaderProgress(progress: number): void {
  const fill = document.getElementById('boot-progress-fill');
  const status = document.getElementById('boot-status');
  if (fill instanceof HTMLElement) {
    fill.classList.remove('is-indeterminate');
    const clamped = Math.max(8, Math.min(100, Math.round(progress * 100)));
    fill.style.width = `${clamped}%`;
  }
  if (status instanceof HTMLElement) {
    status.textContent =
      progress >= 0.99
        ? 'Opening menu...'
        : `Loading menu art... ${Math.round(progress * 100)}%`;
  }
}

function hideBootLoader(): void {
  const loader = document.getElementById('boot-loader');
  if (!(loader instanceof HTMLElement) || loader.hidden) {
    return;
  }
  loader.classList.add('is-ready');
  if (loaderHideTimeoutId !== null) {
    window.clearTimeout(loaderHideTimeoutId);
  }
  loaderHideTimeoutId = window.setTimeout(() => {
    loaderHideTimeoutId = null;
    loader.hidden = true;
  }, 0);
}

function showMountError(rootElement: HTMLElement, error: unknown): void {
  const message =
    error instanceof Error ? error.message : 'Unable to start Octo Drop.';
  console.error('[OctoDrop] Failed to initialize Phaser engine:', error);

  const status = document.getElementById('boot-status');
  const retry = document.getElementById('boot-retry');
  if (status instanceof HTMLElement && retry instanceof HTMLButtonElement) {
    status.textContent = `Could not start game: ${message}`;
    retry.hidden = false;
    retry.addEventListener(
      'click',
      () => {
        retry.hidden = true;
        status.textContent = 'Retrying startup...';
        createEngineWhenReady(rootElement);
      },
      { once: true },
    );
    return;
  }

  const errorNotice = document.createElement('p');
  errorNotice.textContent = `Octo Drop failed to load: ${message}`;
  errorNotice.style.color = '#e7f6ff';
  errorNotice.style.padding = '16px';
  errorNotice.style.textAlign = 'center';
  const fallbackRetry = document.createElement('button');
  fallbackRetry.type = 'button';
  fallbackRetry.textContent = 'Retry';
  fallbackRetry.addEventListener('click', () => createEngineWhenReady(rootElement), {
    once: true,
  });
  rootElement.replaceChildren(errorNotice, fallbackRetry);
}

function createEngineWhenReady(rootElement: HTMLElement): void {
  if (isDisposed || activeEngine) {
    return;
  }

  const apiClient = new DevvitApiClient();
  const initialDaily = buildDailyChallengeConfig();
  let latestRemoteInit: DailyInitResponse | null = null;

  // Start server daily init fetch immediately without blocking menu render.
  void apiClient.recoverPendingRuns();
  void apiClient
    .fetchDailyInit()
    .then((dailyInit) => {
      latestRemoteInit = dailyInit;
      activeEngine?.applyRemoteDailyInit(dailyInit);
    })
    .catch(() => {
      // Offline/local preview continues cleanly using local UTC fallback seed.
    });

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
      activeEngine = new OctoDropEngine(rootElement, {
        seed: latestRemoteInit?.challenge.seed ?? initialDaily.seed,
        challengeDate:
          latestRemoteInit?.challenge.challengeDate ?? initialDaily.challengeDate,
        initialReefProgress: latestRemoteInit?.personal?.reef ?? null,
        apiClient,
        onBootProgress: setBootLoaderProgress,
        onMenuReady: hideBootLoader,
        showTemporaryControls: true,
        showDebugHud: true,
        showDebugHitboxes: false,
      });
    } catch (error) {
      showMountError(rootElement, error);
      return;
    }

    if (latestRemoteInit) {
      activeEngine.applyRemoteDailyInit(latestRemoteInit);
    }

    const rotate = document.getElementById('rotate-screen');
    if (rotate instanceof HTMLButtonElement) {
      rotate.hidden = activeEngine.getCurrentScreen() !== 'MAIN_MENU';
      activeEngine.on('navigation:changed', ({ current }) => {
        rotate.hidden = current !== 'MAIN_MENU';
      });
    }

    settleTimeoutId = window.setTimeout(() => {
      settleTimeoutId = null;
      activeEngine?.refreshScale();
    }, 150);
  };

  if (hasValidDimensions(rootElement)) {
    mountNow();
    return;
  }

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

function bindDisplay(
  root: HTMLElement,
  area: HTMLElement,
  button: HTMLButtonElement,
): () => void {
  const coarsePrimary = window.matchMedia('(pointer: coarse)');
  const finePrimary = window.matchMedia('(pointer: fine)');
  const hoverPrimary = window.matchMedia('(hover: hover)');
  let manual = false;
  let previousPortrait = window.innerHeight > window.innerWidth;
  const update = (): void => {
    const touchUi = isMobileTouchDevice();
    document.documentElement.dataset.touchUi = touchUi ? 'true' : 'false';
    if (!area.clientWidth || !area.clientHeight) return;
    const portrait = area.clientHeight > area.clientWidth;
    const rotate = manual && touchUi && portrait;
    if (
      rotate !== root.hasAttribute('data-rotated') ||
      portrait !== previousPortrait
    ) {
      activeEngine?.releaseAllInputs();
      activeEngine?.pauseSession();
    }
    previousPortrait = portrait;
    root.style.width = (rotate ? area.clientHeight : area.clientWidth) + 'px';
    root.style.height = (rotate ? area.clientWidth : area.clientHeight) + 'px';
    root.toggleAttribute('data-rotated', rotate);
    root.toggleAttribute('data-expanded', touchUi && (rotate || !portrait));
    button.setAttribute('aria-pressed', String(manual));
    activeEngine?.refreshScale();
  };
  const toggle = (): void => {
    manual = !manual;
    update();
  };
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  button.addEventListener('click', toggle, options);
  for (const type of [
    'touchstart',
    'touchend',
    'touchcancel',
    'mousedown',
    'mouseup',
  ]) {
    button.addEventListener(type, (event) => event.stopPropagation(), options);
  }
  root.addEventListener(
    'touchend',
    (event) => {
      if (event.target instanceof HTMLCanvasElement && event.cancelable) {
        event.preventDefault();
      }
    },
    { ...options, passive: false },
  );
  const observer =
    typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
  if (observer) {
    observer.observe(area);
  } else {
    window.addEventListener('resize', update, options);
  }
  coarsePrimary.addEventListener('change', update, options);
  finePrimary.addEventListener('change', update, options);
  hoverPrimary.addEventListener('change', update, options);
  update();
  return () => {
    observer?.disconnect();
    listeners.abort();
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
