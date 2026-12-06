import { context, requestExpandedMode } from '@devvit/web/client';
import type { ReefProgressSnapshot } from '../shared/api';

function readUsername(): string | undefined {
  try {
    return context?.username;
  } catch {
    return undefined;
  }
}

async function fetchNonBlockingReefPreview(): Promise<void> {
  const container = document.getElementById('splash-reef');
  const pctLabel = document.getElementById('splash-reef-pct');
  const fill = document.getElementById('splash-reef-fill');
  if (
    !(container instanceof HTMLElement) ||
    !(pctLabel instanceof HTMLElement) ||
    !(fill instanceof HTMLElement)
  ) {
    return;
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 2500);

  try {
    const response = await fetch('/api/reef', {
      method: 'GET',
      signal: controller.signal,
    });
    if (!response.ok) {
      return;
    }
    const data: unknown = await response.json().catch(() => null);
    if (
      typeof data !== 'object' ||
      data === null ||
      !('percentComplete' in data) ||
      !('totalTrashCleared' in data) ||
      !('targetTrash' in data)
    ) {
      return;
    }
    const reef: ReefProgressSnapshot = JSON.parse(JSON.stringify(data));
    const pct = Number.isFinite(reef.percentComplete)
      ? reef.percentComplete.toFixed(reef.percentComplete % 1 === 0 ? 0 : 1)
      : '0';
    pctLabel.textContent = `${pct}% (${reef.totalTrashCleared}/${reef.targetTrash})`;
    fill.style.width = `${Math.max(0, Math.min(100, reef.percentComplete))}%`;
    container.hidden = false;
  } catch {
    // Non-blocking: ignore offline or timeout on lightweight splash preview.
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function initSplash(): void {
  const greetingElement = document.getElementById('greeting');
  if (greetingElement) {
    const username = readUsername();
    greetingElement.textContent = username
      ? `Ready to dive, u/${username}?`
      : 'Ready to dive?';
  }

  const startButton = document.getElementById('start-button');
  if (startButton instanceof HTMLButtonElement) {
    startButton.addEventListener('click', (event) => {
      void requestExpandedMode(event, 'game');
    });
  }

  void fetchNonBlockingReefPreview();
}

initSplash();
