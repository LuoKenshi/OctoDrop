import type {
  DailyLeaderboardResponse,
  ReefProgressSnapshot,
} from '../../../shared/api';
import type { GameplayMode } from '../contracts/playerTypes';

export interface DailyAttemptEligibility {
  readonly eligible: boolean;
  readonly reason: string | null;
  readonly attemptsRemaining: number | null;
}

/**
 * Contract for daily attempt eligibility. In Phase 2.0+, Daily Challenge attempts are
 * unlimited and always return eligible: true across modes while tracking personal bests.
 */
export interface DailyAttemptPolicy {
  checkEligibility(
    dailySeed: string,
    mode: GameplayMode,
  ): Promise<DailyAttemptEligibility> | DailyAttemptEligibility;
}

export class UnlimitedDailyAttemptPolicy implements DailyAttemptPolicy {
  checkEligibility(
    _dailySeed: string,
    _mode: GameplayMode,
  ): DailyAttemptEligibility {
    return {
      eligible: true,
      reason: null,
      attemptsRemaining: null,
    };
  }
}

export interface LeaderboardEntry {
  readonly rank: number;
  readonly username: string;
  readonly score: number;
  readonly totalCollected: number;
  readonly survived: boolean;
}

export interface PlayerLeaderboardStanding {
  readonly rank: number | null;
  readonly score: number | null;
  readonly totalCollected: number | null;
  readonly survived: boolean;
  readonly username: string | null;
}

export interface LeaderboardSnapshot {
  readonly available: boolean;
  readonly challengeDateLabel: string | null;
  readonly entries: readonly LeaderboardEntry[];
  readonly totalPlayers: number;
  readonly currentUser: PlayerLeaderboardStanding | null;
  readonly statusMessage: string;
}

export interface LeaderboardProvider {
  fetchDailyLeaderboard(dailySeed: string): Promise<LeaderboardSnapshot>;
}

export function mapLeaderboardResponseToSnapshot(
  response: DailyLeaderboardResponse,
): LeaderboardSnapshot {
  const entries: LeaderboardEntry[] = response.entries.map((entry) => ({
    rank: entry.rank,
    username: entry.username,
    score: entry.score,
    totalCollected: entry.totalCollected,
    survived: entry.survived,
  }));

  return {
    available: response.available,
    challengeDateLabel: response.challengeDate,
    entries,
    totalPlayers: response.totalPlayers,
    currentUser: response.currentUser,
    statusMessage:
      entries.length === 0
        ? 'No Daily Challenge runs recorded yet today.\nPlay a run to claim #1!'
        : '',
  };
}

export type ReefProvider = {
  fetchReefProgress(date?: string): Promise<ReefProgressSnapshot | null>;
};

export class UnavailableLeaderboardProvider implements LeaderboardProvider {
  async fetchDailyLeaderboard(_dailySeed: string): Promise<LeaderboardSnapshot> {
    return {
      available: false,
      challengeDateLabel: null,
      entries: [],
      totalPlayers: 0,
      currentUser: null,
      statusMessage:
        'Daily rankings are currently offline.\nPlay anytime or check back shortly!',
    };
  }
}
