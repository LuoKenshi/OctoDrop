import { describe, expect, it } from 'vitest';
import {
  DAILY_CHALLENGE_MODE_CONFIG,
  TUTORIAL_MODE_CONFIG,
  getModeConfig,
} from '../game/config/modeConfig';
import {
  UnavailableLeaderboardProvider,
  UnlimitedDailyAttemptPolicy,
} from '../game/contracts/attemptPolicy';
import { ScoreManager } from '../game/systems/ScoreManager';
import { SessionStateManager } from '../game/systems/SessionStateManager';

describe('Gameplay mode separation, unlimited daily policy, and leaderboard readiness', () => {
  it('keeps daily challenge and tutorial mode configurations strictly separated', () => {
    const daily = getModeConfig('DAILY_CHALLENGE');
    const tutorial = getModeConfig('TUTORIAL');

    expect(daily).toEqual(DAILY_CHALLENGE_MODE_CONFIG);
    expect(daily.durationMs).toBe(60_000);
    expect(daily.hasTimeLimit).toBe(true);
    expect(daily.scoreSubmissionEligible).toBe(true);
    expect(daily.consumesDailyAttempt).toBe(false);
    expect(daily.allowPlayerRestart).toBe(false);
    expect(daily.allowEndRetry).toBe(true);

    expect(tutorial).toEqual(TUTORIAL_MODE_CONFIG);
    expect(tutorial.durationMs).toBeNull();
    expect(tutorial.hasTimeLimit).toBe(false);
    expect(tutorial.scoreSubmissionEligible).toBe(false);
    expect(tutorial.consumesDailyAttempt).toBe(false);
    expect(tutorial.allowPlayerRestart).toBe(false);
    expect(tutorial.allowEndRetry).toBe(true);
  });

  it('runs tutorial sessions without a 60s limit and marks results ineligible for submission', () => {
    const score = new ScoreManager();
    score.recordCollection('bottle');

    const tutorialSession = new SessionStateManager(
      'octo-drop-practice-1',
      null,
      'TUTORIAL',
      'PRACTICE',
    );
    tutorialSession.start();

    const step90s = tutorialSession.advance(90_000);
    expect(step90s.expired).toBe(false);
    expect(step90s.elapsedMs).toBe(90_000);
    expect(tutorialSession.isActive()).toBe(true);

    const ended = tutorialSession.end('shark_collision', score.getSnapshot());
    expect(ended?.result.mode).toBe('TUTORIAL');
    expect(ended?.result.tutorialSubMode).toBe('PRACTICE');
    expect(ended?.result.scoreSubmissionEligible).toBe(false);
  });

  it('abandons an active daily run cleanly without producing a finalized RunResult', () => {
    const session = new SessionStateManager('octo-drop-utc-2026-12-03');
    session.start();
    session.advance(12_000);

    const abandoned = session.abandon();
    expect(abandoned.mode).toBe('DAILY_CHALLENGE');
    expect(abandoned.elapsedMs).toBe(12_000);
    expect(session.isReady()).toBe(true);
    expect(session.getRunResult()).toBeNull();
  });

  it('keeps daily attempts unlimited and returns an honest offline leaderboard snapshot', async () => {
    const policy = new UnlimitedDailyAttemptPolicy();
    const dailyEligibility = policy.checkEligibility(
      'octo-drop-utc-2026-12-03',
      'DAILY_CHALLENGE',
    );
    expect(dailyEligibility.eligible).toBe(true);
    expect(dailyEligibility.attemptsRemaining).toBeNull();

    const leaderboard = new UnavailableLeaderboardProvider();
    const snapshot = await leaderboard.fetchDailyLeaderboard(
      'octo-drop-utc-2026-12-03',
    );
    expect(snapshot.available).toBe(false);
    expect(snapshot.entries).toEqual([]);
    expect(snapshot.statusMessage).toContain('offline');
  });
});
