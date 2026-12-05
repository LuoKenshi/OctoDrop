import { context, requestExpandedMode } from '@devvit/web/client';

function readUsername(): string | undefined {
  try {
    return context?.username;
  } catch {
    return undefined;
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
      requestExpandedMode(event, 'game');
    });
  }
}

initSplash();
