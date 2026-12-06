import type {
  DailyLeaderboardEntry,
  DailyLeaderboardResponse,
  PlayerDailyStanding,
} from '../../shared/api';
import { buildDailySeed } from '../../shared/challenge';
import type { RedisStore, RedisTxLike } from './redisTypes';

const LEADERBOARD_TOP_LIMIT = 10;
const COMPOSITE_TIME_BUCKET_MS = 100;
const COMPOSITE_TIME_MAX_OFFSET = 999_999_999;
const COMPOSITE_SCORE_MULTIPLIER = 1_000_000_000;


type StoredLeaderboardMeta = {
  readonly userId: string;
  readonly username: string;
  readonly score: number;
  readonly totalCollected: number;
  readonly survived: boolean;
  readonly achievedAt: string;
  readonly achievedAtMs: number;
};

export function leaderboardZsetKey(challengeDate: string): string {
  return `lb:${challengeDate}`;
}

function leaderboardMetaKey(challengeDate: string): string {
  return `lb:meta:${challengeDate}`;
}

/**
 * Encodes (score, earlier-timestamp) into a safe-integer Redis sorted-set score:
 * 1) Higher validated score always sorts first.
 * 2) Equal validated scores sort earlier achievedAtMs ahead of later entries.
 * All arithmetic remains well below Number.MAX_SAFE_INTEGER (9e15).
 */
export function encodeCompositeLeaderboardScore(
  score: number,
  challengeDate: string,
  achievedAtMs: number,
): number {
  const dayStartMs = Date.parse(`${challengeDate}T00:00:00.000Z`);
  const elapsedInDay = Number.isFinite(dayStartMs)
    ? Math.max(0, achievedAtMs - dayStartMs)
    : 0;
  const bucket = Math.min(
    COMPOSITE_TIME_MAX_OFFSET,
    Math.floor(elapsedInDay / COMPOSITE_TIME_BUCKET_MS),
  );
  const tieBonus = COMPOSITE_TIME_MAX_OFFSET - bucket;
  return score * COMPOSITE_SCORE_MULTIPLIER + tieBonus;
}

export function decodeBaseScoreFromComposite(compositeScore: number): number {
  return Math.floor(compositeScore / COMPOSITE_SCORE_MULTIPLIER);
}

function parseLeaderboardMeta(
  raw: string | null | undefined,
): StoredLeaderboardMeta | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const obj = parsed;
    if (
      !('userId' in obj) ||
      !('username' in obj) ||
      !('score' in obj) ||
      !('totalCollected' in obj) ||
      !('survived' in obj) ||
      !('achievedAt' in obj) ||
      !('achievedAtMs' in obj)
    ) {
      return null;
    }
    if (
      typeof obj.userId !== 'string' ||
      typeof obj.username !== 'string' ||
      typeof obj.score !== 'number' ||
      typeof obj.totalCollected !== 'number' ||
      typeof obj.survived !== 'boolean' ||
      typeof obj.achievedAt !== 'string' ||
      typeof obj.achievedAtMs !== 'number'
    ) {
      return null;
    }
    return {
      userId: obj.userId,
      username: obj.username,
      score: obj.score,
      totalCollected: obj.totalCollected,
      survived: obj.survived,
      achievedAt: obj.achievedAt,
      achievedAtMs: obj.achievedAtMs,
    };
  } catch {
    return null;
  }
}

export type RecordLeaderboardInput = {
  readonly challengeDate: string;
  readonly userId: string;
  readonly username: string;
  readonly score: number;
  readonly totalCollected: number;
  readonly survived: boolean;
  readonly achievedAtMs: number;
};

// The caller watches the daily sorted set and commits this update with the run receipt.
export async function queuePersonalBest(tx: RedisTxLike, input: RecordLeaderboardInput): Promise<void> {
  const { userId, username, score, totalCollected, survived, achievedAtMs, challengeDate } = input;
  const meta: StoredLeaderboardMeta = {
    userId, username, score, totalCollected, survived, achievedAtMs,
    achievedAt: new Date(achievedAtMs).toISOString(),
  };
  await tx.zAdd(leaderboardZsetKey(challengeDate), {
    member: userId, score: encodeCompositeLeaderboardScore(score, challengeDate, achievedAtMs),
  });
  await tx.hSet(leaderboardMetaKey(challengeDate), { [userId]: JSON.stringify(meta) });
}

export async function getPlayerStanding(
  redis: RedisStore,
  challengeDate: string,
  userId: string,
  fallbackUsername: string | null = null,
): Promise<PlayerDailyStanding | null> {
  const zKey = leaderboardZsetKey(challengeDate);
  const metaKey = leaderboardMetaKey(challengeDate);

  const [ascRank, totalPlayers, metaRaw, zScoreValue] = await Promise.all([
    redis.zRank(zKey, userId),
    redis.zCard(zKey),
    redis.hGet(metaKey, userId),
    redis.zScore(zKey, userId),
  ]);

  if (ascRank === undefined || zScoreValue === undefined) {
    return {
      rank: null,
      score: null,
      totalCollected: null,
      survived: false,
      username: fallbackUsername,
    };
  }

  const meta = parseLeaderboardMeta(metaRaw);
  const rank = Math.max(1, totalPlayers - ascRank);
  return {
    rank,
    score: meta?.score ?? decodeBaseScoreFromComposite(zScoreValue),
    totalCollected: meta?.totalCollected ?? null,
    survived: meta?.survived ?? false,
    username: meta?.username ?? fallbackUsername,
  };
}

export async function getDailyLeaderboard(
  redis: RedisStore,
  challengeDate: string,
  currentUserId: string | null,
  currentUsername: string | null,
  limit: number = LEADERBOARD_TOP_LIMIT,
): Promise<DailyLeaderboardResponse> {
  const zKey = leaderboardZsetKey(challengeDate);
  const metaKey = leaderboardMetaKey(challengeDate);
  const seed = buildDailySeed(challengeDate);

  const [topMembers, totalPlayers, currentUserStanding] = await Promise.all([
    redis.zRange(zKey, 0, Math.max(0, limit - 1), {
      reverse: true,
      by: 'rank',
    }),
    redis.zCard(zKey),
    currentUserId
      ? getPlayerStanding(redis, challengeDate, currentUserId, currentUsername)
      : Promise.resolve(null),
  ]);

  if (topMembers.length === 0) {
    return {
      available: true,
      challengeDate,
      seed,
      entries: [],
      totalPlayers,
      currentUser: currentUserStanding,
    };
  }

  const memberIds = topMembers.map((entry) => entry.member);
  const metaRows = await redis.hMGet(metaKey, memberIds);

  const entries: DailyLeaderboardEntry[] = topMembers.map((item, index) => {
    const meta = parseLeaderboardMeta(metaRows[index]);
    return {
      rank: index + 1,
      userId: item.member,
      username: meta?.username ?? 'redditor',
      score: meta?.score ?? decodeBaseScoreFromComposite(item.score),
      totalCollected: meta?.totalCollected ?? 0,
      survived: meta?.survived ?? false,
      achievedAt: meta?.achievedAt ?? '',
    };
  });

  return {
    available: true,
    challengeDate,
    seed,
    entries,
    totalPlayers,
    currentUser: currentUserStanding,
  };
}
