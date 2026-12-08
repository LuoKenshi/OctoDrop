export type TrashKind = 'bottle' | 'ring' | 'can' | 'gear';

export type TrashCollectionCounts = {
  readonly bottlesCollected: number;
  readonly ringsCollected: number;
  readonly cansCollected: number;
  readonly gearsCollected: number;
};

export type DailyChallengeConfig = {
  readonly challengeDate: string;
  readonly seed: string;
  readonly configVersion: number;
  readonly durationMs: number;
};

export type ReefProgressSnapshot = {
  readonly challengeDate: string;
  readonly totalTrashCleared: number;
  readonly targetTrash: number;
  readonly percentComplete: number;
  readonly percentRaw: number;
  readonly goalReached: boolean;
};

export type DailyLeaderboardEntry = {
  readonly rank: number;
  readonly userId: string;
  readonly username: string;
  readonly score: number;
  readonly totalCollected: number;
  readonly survived: boolean;
  readonly achievedAt: string;
};

export type PlayerDailyStanding = {
  readonly rank: number | null;
  readonly score: number | null;
  readonly totalCollected: number | null;
  readonly survived: boolean;
  readonly username: string | null;
};

export type DailyLeaderboardResponse = {
  readonly available: boolean;
  readonly challengeDate: string;
  readonly seed: string;
  readonly entries: readonly DailyLeaderboardEntry[];
  readonly totalPlayers: number;
  readonly currentUser: PlayerDailyStanding | null;
};

export type DailyInitResponse = {
  readonly type: 'daily_init';
  readonly postId: string;
  readonly username: string | null;
  readonly authenticated: boolean;
  readonly challenge: DailyChallengeConfig;
  readonly personal?: PersonalProgress;
  readonly appliedMultiplier?: number;
  readonly reef: ReefProgressSnapshot;
  readonly leaderboard: DailyLeaderboardResponse;
};

export type StartRunRequest = {
  readonly mode: 'DAILY_CHALLENGE';
  readonly requestedDate?: string;
};

export type StartRunResponse = {
  readonly multiplier?: number;
  readonly type: 'run_started';
  readonly runId: string;
  readonly challenge: DailyChallengeConfig;
  readonly username: string | null;
  readonly authenticated: boolean;
};

export type FinalizeRunRequest = {
  readonly runId: string;
  readonly challengeDate: string;
  readonly seed: string;
  readonly mode: 'DAILY_CHALLENGE';
  readonly endReason: 'time_expired' | 'shark_collision';
  readonly elapsedMs: number;
  readonly remainingMs: number;
  readonly bottlesCollected: number;
  readonly ringsCollected: number;
  readonly cansCollected: number;
  readonly gearsCollected: number;
  readonly plasticCollected: number;
  readonly totalMissed: number;
  readonly claimedScore?: number;
};

export type FinalizeRunResponse = {
  readonly type: 'run_finalized';
  readonly runId: string;
  readonly alreadyFinalized: boolean;
  readonly challengeDate: string;
  readonly authenticated: boolean;
  readonly validatedScore: number;
  readonly totalCollected: number;
  readonly personalBest: number | null;
  readonly isNewPersonalBest: boolean;
  readonly rank: number | null;
  readonly trashContributed: number;
  readonly personal?: PersonalProgress;
  readonly appliedMultiplier?: number;
  readonly reef: ReefProgressSnapshot;
  readonly leaderboard: DailyLeaderboardResponse;
  readonly warning?: string;
};

export type ShareRunRequest = {
  readonly runId: string;
};

export type ShareRunStatus =
  | 'shared'
  | 'already_shared'
  | 'permission_denied'
  | 'auth_required'
  | 'failed';

export type ShareRunResponse = {
  readonly ok: boolean;
  readonly status: ShareRunStatus;
  readonly commentId?: string;
  readonly commentUrl?: string;
  readonly postUrl?: string;
  readonly message: string;
  readonly fallbackText: string;
};

export type ApiErrorResponse = {
  readonly status: 'error';
  readonly code?: string;
  readonly message: string;
};

export type PersonalProgress = {
  readonly reef: ReefProgressSnapshot;
  readonly allTimeTrash: number;
  readonly multiplier: number;
};
export type ContributorEntry = {
  readonly rank: number;
  readonly username: string;
  readonly today: number;
  readonly allTime: number;
};
export type ContributorsResponse = {
  readonly entries: readonly ContributorEntry[];
  readonly currentUser: ContributorEntry | null;
};
