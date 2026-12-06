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
