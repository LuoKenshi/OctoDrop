import type {
  DailyLeaderboardEntry,
  DailyLeaderboardResponse,
  PlayerDailyStanding,
} from '../../shared/api';
import { buildDailySeed } from '../../shared/challenge';
import type { RedisStore } from './redisTypes';

const LEADERBOARD_TOP_LIMIT = 10;
const COMPOSITE_TIME_BUCKET_MS = 100;
const COMPOSITE_TIME_MAX_OFFSET = 999_999_999;
const COMPOSITE_SCORE_MULTIPLIER = 1_000_000_000;
const MAX_WATCH_RETRIES = 6;

type StoredLeaderboardMeta = {
  readonly userId: string;
  readonly username: string;
  readonly score: number;
  readonly totalCollected: number;
  readonly survived: boolean;
  readonly achievedAt: string;
  readonly achievedAtMs: number;
};

function leaderboardZsetKey(challengeDate: string): string {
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

export type RecordLeaderboardResult = {
  readonly personalBest: number;
  readonly isNewPersonalBest: boolean;
  readonly rank: number | null;
};

/**
 * Atomically updates a player's personal best for `challengeDate` using Redis WATCH/MULTI/EXEC
 * so a fast or concurrent lower-scoring submission can never clobber a higher personal best.
 */
export async function recordLeaderboardPersonalBest(
  redis: RedisStore,
  input: RecordLeaderboardInput,
): Promise<RecordLeaderboardResult> {
  const zKey = leaderboardZsetKey(input.challengeDate);
  const metaKey = leaderboardMetaKey(input.challengeDate);

  let personalBest = input.score;
  let isNewPersonalBest = false;

  for (let attempt = 0; attempt < MAX_WATCH_RETRIES; attempt += 1) {
    const existingComposite = await redis.zScore(zKey, input.userId);
    const existingScore =
      existingComposite !== undefined
        ? decodeBaseScoreFromComposite(existingComposite)
        : null;

    if (existingScore !== null && input.score <= existingScore) {
      personalBest = existingScore;
      isNewPersonalBest = false;
      // Refresh username if needed in case caller previously had older casing, without changing PB/timestamp.
      const existingMetaRaw = await redis.hGet(metaKey, input.userId);
      const existingMeta = parseLeaderboardMeta(existingMetaRaw);
      if (existingMeta && existingMeta.username !== input.username) {
        const refreshedMeta: StoredLeaderboardMeta = {
          ...existingMeta,
          username: input.username,
        };
        await redis.hSet(metaKey, {
          [input.userId]: JSON.stringify(refreshedMeta),
        });
      }
      break;
    }

    const composite = encodeCompositeLeaderboardScore(
      input.score,
      input.challengeDate,
      input.achievedAtMs,
    );
    const nextMeta: StoredLeaderboardMeta = {
      userId: input.userId,
      username: input.username,
      score: input.score,
      totalCollected: input.totalCollected,
      survived: input.survived,
      achievedAt: new Date(input.achievedAtMs).toISOString(),
      achievedAtMs: input.achievedAtMs,
    };

    const tx = await redis.watch(zKey, metaKey);
    const recheckedComposite = await redis.zScore(zKey, input.userId);
    const recheckedScore =
      recheckedComposite !== undefined
        ? decodeBaseScoreFromComposite(recheckedComposite)
        : null;

    if (recheckedScore !== null && input.score <= recheckedScore) {
      await tx.unwatch();
      personalBest = recheckedScore;
      isNewPersonalBest = false;
      break;
    }

    await tx.multi();
    await tx.zAdd(zKey, { member: input.userId, score: composite });
    await tx.hSet(metaKey, { [input.userId]: JSON.stringify(nextMeta) });

    try {
      const result = await tx.exec();
      if (Array.isArray(result) && result.length > 0) {
        personalBest = input.score;
        isNewPersonalBest = true;
        break;
      }
    } catch {
      // Optimistic WATCH collision; retry with updated personal best.
    }
  }

  const standing = await getPlayerStanding(
    redis,
    input.challengeDate,
    input.userId,
    input.username,
  );
  return {
    personalBest: standing?.score ?? personalBest,
    isNewPersonalBest,
    rank: standing?.rank ?? null,
  };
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
