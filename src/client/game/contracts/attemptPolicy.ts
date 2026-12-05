import type { GameplayMode } from '../contracts/playerTypes';

export interface DailyAttemptEligibility {
  readonly eligible: boolean;
  readonly reason: string | null;
  readonly attemptsRemaining: number | null;
}

/**
 * Contract for the future server-authoritative daily attempt restriction.
 *
 * The backend developer should implement this interface against the Reddit user
 * + official daily challenge ID / Redis store once competitive restrictions
 * are enabled. Do NOT enforce client-side localStorage or time-based lockouts.
 */
export interface DailyAttemptPolicy {
  checkEligibility(
    dailySeed: string,
    mode: GameplayMode,
  ): Promise<DailyAttemptEligibility> | DailyAttemptEligibility;
}

/**
 * Phase 1.7 development policy: keeps official daily challenge attempts unlimited
 * for repeated testing while preserving the backend integration boundary.
 */
export class DevelopmentUnlimitedAttemptPolicy implements DailyAttemptPolicy {
  checkEligibility(
    _dailySeed: string,
    mode: GameplayMode,
  ): DailyAttemptEligibility {
    return {
      eligible: true,
      reason: null,
      attemptsRemaining: mode === 'TUTORIAL' ? null : null,
    };
  }
}

export interface LeaderboardEntry {
  readonly rank: number;
  readonly username: string;
  readonly score: number;
  readonly survived: boolean;
}

export interface LeaderboardSnapshot {
  readonly available: boolean;
  readonly challengeDateLabel: string | null;
  readonly entries: readonly LeaderboardEntry[];
  readonly statusMessage: string;
}

/**
 * Backend integration point for daily rankings.
 * Returns unavailable until the backend developer implements the leaderboard API.
 */
export interface LeaderboardProvider {
  fetchDailyLeaderboard(dailySeed: string): Promise<LeaderboardSnapshot>;
}

export class UnavailableLeaderboardProvider implements LeaderboardProvider {
  async fetchDailyLeaderboard(_dailySeed: string): Promise<LeaderboardSnapshot> {
    return {
      available: false,
      challengeDateLabel: null,
      entries: [],
      statusMessage:
        'Daily rankings are not available yet.\nCheck back once daily leaderboards go live!',
    };
  }
}
