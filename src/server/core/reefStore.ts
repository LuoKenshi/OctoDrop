import { PERSONAL_DAILY_TARGET, personalMultiplier } from '../../shared/challenge';
export { personalMultiplier } from '../../shared/challenge';
import type { ReefProgressSnapshot } from '../../shared/api';
import {
  computeReefProgress,
  DAILY_TARGET_TRASH,
} from '../../shared/challenge';
import type { RedisStore } from './redisTypes';

export function reefTrashKey(challengeDate: string): string {
  return `reef:trash:${challengeDate}`;
}

export async function getReefProgress(
  redis: RedisStore,
  challengeDate: string,
  targetTrash: number = DAILY_TARGET_TRASH,
): Promise<ReefProgressSnapshot> {
  const raw = await redis.get(reefTrashKey(challengeDate));
  const parsed = raw ? Number.parseInt(raw, 10) : 0;
  const total = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  return computeReefProgress(challengeDate, total, targetTrash);
}

/**
 * Atomically increments the UTC-date-keyed global Reef trash counter using Redis INCRBY
 * so concurrent run completions never overwrite each other's trash contributions.
 */
export async function addReefTrashContribution(
  redis: RedisStore,
  challengeDate: string,
  trashCount: number,
  targetTrash: number = DAILY_TARGET_TRASH,
): Promise<ReefProgressSnapshot> {
  const cleanCount = Math.max(0, Math.floor(trashCount));
  if (cleanCount === 0) {
    return getReefProgress(redis, challengeDate, targetTrash);
  }
  const updatedTotal = await redis.incrBy(reefTrashKey(challengeDate), cleanCount);
  return computeReefProgress(challengeDate, updatedTotal, targetTrash);
}

export function personalDailyKey(date: string, userId: string): string {
  return 'personal:trash:' + date + ':' + userId;
}
export function personalAllTimeKey(userId: string): string {
  return 'personal:all:' + userId;
}
export async function getPersonalProgress(redis: RedisStore, date: string, userId: string | null) {
  const daily = userId ? Number(await redis.get(personalDailyKey(date, userId)) ?? 0) : 0;
  const allTimeTrash = userId ? Number(await redis.get(personalAllTimeKey(userId)) ?? 0) : 0;
  return { reef: computeReefProgress(date, daily, PERSONAL_DAILY_TARGET), allTimeTrash, multiplier: personalMultiplier(daily) };
}

export async function getContributors(redis: RedisStore, date: string, userId: string | null) {
  const members = await redis.zRange('contributors:all', 0, 9, {reverse: true, by: 'rank'});
  async function entry(id: string, total: number, rank: number) {
    return {rank, username: await redis.hGet('contributors:names', id) ?? 'redditor',
      today: Number(await redis.get(personalDailyKey(date, id)) ?? 0), allTime: total};
  }
  const entries = await Promise.all(members.map((m, i) => entry(m.member, m.score, i + 1)));
  const rank = userId ? await redis.zRank('contributors:all', userId) : undefined;
  const currentUser = userId && rank !== undefined ? await entry(userId,
    Number(await redis.get(personalAllTimeKey(userId)) ?? 0),
    await redis.zCard('contributors:all') - rank) : null;
  return {entries, currentUser, community: await getReefProgress(redis, date)};
}
