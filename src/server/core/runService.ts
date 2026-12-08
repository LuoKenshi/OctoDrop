import { getPersonalProgress, personalDailyKey, personalAllTimeKey } from './reefStore';
import { randomUUID } from 'node:crypto';
import type {
  DailyInitResponse,
  FinalizeRunRequest,
  FinalizeRunResponse,
  ShareRunResponse,
  StartRunResponse,
} from '../../shared/api';
import {
  buildDailyChallengeConfig,
  buildDailySeed,
  CHALLENGE_CONFIG_VERSION,
  computeDeterministicMaxSpawns,
  computeTotalTrash,
  computeTrashScore,
  DAILY_CHALLENGE_DURATION_MS,
  isValidUtcDateString,
} from '../../shared/challenge';
import { decodeBaseScoreFromComposite, getDailyLeaderboard, leaderboardZsetKey, queuePersonalBest } from './leaderboardStore';
import type { RedisStore } from './redisTypes';
import { reefTrashKey, getReefProgress } from './reefStore';

const RUN_TTL_SECONDS = 48 * 60 * 60;
const WALL_CLOCK_JITTER_ALLOWANCE_MS = 2_500;
const TIME_EXPIRED_MIN_ELAPSED_MS = DAILY_CHALLENGE_DURATION_MS - 1_000;

export type CallerIdentity = {
  readonly userId: string | null;
  readonly username: string | null;
  readonly postId: string;
  readonly subredditName: string | null;
};

type StoredRunRecord = {
  readonly multiplier?: number;
  readonly runId: string;
  readonly userId: string | null;
  readonly username: string | null;
  readonly postId: string;
  readonly challengeDate: string;
  readonly seed: string;
  readonly configVersion: number;
  readonly startedAtMs: number;
  readonly status: 'active' | 'finalized';
  readonly finalizedResult?: StoredFinalizedResult;
  readonly sharedCommentId?: string;
  readonly sharedCommentUrl?: string;
};

type StoredFinalizedResult = {
  readonly challengeDate: string;
  readonly authenticated: boolean;
  readonly validatedScore: number;
  readonly totalCollected: number;
  readonly bottlesCollected: number;
  readonly ringsCollected: number;
  readonly cansCollected: number;
  readonly gearsCollected: number;
  readonly elapsedMs: number;
  readonly endReason: 'time_expired' | 'shark_collision';
  readonly personalBest: number | null;
  readonly isNewPersonalBest: boolean;
  readonly rank: number | null;
  readonly trashContributed: number;
};

export type ValidationFailure = {
  readonly ok: false;
  readonly statusCode: 400 | 403 | 404 | 409;
  readonly code: string;
  readonly message: string;
};

export type FinalizeServiceResult =
  | { readonly ok: true; readonly data: FinalizeRunResponse }
  | ValidationFailure;

function runKey(runId: string): string {
  return `run:${runId}`;
}

function parseRunRecord(raw: Record<string, string>): StoredRunRecord | null {
  const payload = raw.payload;
  if (!payload) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(payload);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const obj = parsed;
    if (
      !('runId' in obj) ||
      !('challengeDate' in obj) ||
      !('seed' in obj) ||
      !('startedAtMs' in obj) ||
      !('status' in obj)
    ) {
      return null;
    }
    if (
      typeof obj.runId !== 'string' ||
      typeof obj.challengeDate !== 'string' ||
      typeof obj.seed !== 'string' ||
      typeof obj.startedAtMs !== 'number'
    ) {
      return null;
    }
    const status = obj.status === 'finalized' ? 'finalized' : 'active';
    const userId = 'userId' in obj && typeof obj.userId === 'string' ? obj.userId : null;
    const username =
      'username' in obj && typeof obj.username === 'string' ? obj.username : null;
    const postId = 'postId' in obj && typeof obj.postId === 'string' ? obj.postId : '';
    const configVersion =
      'configVersion' in obj && typeof obj.configVersion === 'number'
        ? obj.configVersion
        : CHALLENGE_CONFIG_VERSION;
    const finalizedResult =
      'finalizedResult' in obj &&
      typeof obj.finalizedResult === 'object' &&
      obj.finalizedResult !== null
        ? parseStoredFinalized(obj.finalizedResult)
        : undefined;
    const sharedCommentId =
      'sharedCommentId' in obj && typeof obj.sharedCommentId === 'string'
        ? obj.sharedCommentId
        : undefined;
    const sharedCommentUrl =
      'sharedCommentUrl' in obj && typeof obj.sharedCommentUrl === 'string'
        ? obj.sharedCommentUrl
        : undefined;

    return {
      multiplier: 'multiplier' in obj && typeof obj.multiplier === 'number' ? obj.multiplier : 1,
      runId: obj.runId,
      userId,
      username,
      postId,
      challengeDate: obj.challengeDate,
      seed: obj.seed,
      configVersion,
      startedAtMs: obj.startedAtMs,
      status,
      ...(finalizedResult ? { finalizedResult } : {}),
      ...(sharedCommentId ? { sharedCommentId } : {}),
      ...(sharedCommentUrl ? { sharedCommentUrl } : {}),
    };
  } catch {
    return null;
  }
}

function parseStoredFinalized(raw: object): StoredFinalizedResult | undefined {
  if (
    !('challengeDate' in raw) ||
    !('validatedScore' in raw) ||
    !('totalCollected' in raw) ||
    !('trashContributed' in raw) ||
    !('endReason' in raw)
  ) {
    return undefined;
  }
  if (
    typeof raw.challengeDate !== 'string' ||
    typeof raw.validatedScore !== 'number' ||
    typeof raw.totalCollected !== 'number' ||
    typeof raw.trashContributed !== 'number'
  ) {
    return undefined;
  }
  const endReason =
    raw.endReason === 'time_expired' ? 'time_expired' : 'shark_collision';
  const authenticated =
    'authenticated' in raw && typeof raw.authenticated === 'boolean'
      ? raw.authenticated
      : false;
  const bottlesCollected =
    'bottlesCollected' in raw && typeof raw.bottlesCollected === 'number'
      ? raw.bottlesCollected
      : 0;
  const ringsCollected =
    'ringsCollected' in raw && typeof raw.ringsCollected === 'number'
      ? raw.ringsCollected
      : 0;
  const cansCollected =
    'cansCollected' in raw && typeof raw.cansCollected === 'number'
      ? raw.cansCollected
      : 0;
  const gearsCollected =
    'gearsCollected' in raw && typeof raw.gearsCollected === 'number'
      ? raw.gearsCollected
      : 0;
  const elapsedMs =
    'elapsedMs' in raw && typeof raw.elapsedMs === 'number' ? raw.elapsedMs : 0;
  const personalBest =
    'personalBest' in raw && typeof raw.personalBest === 'number'
      ? raw.personalBest
      : null;
  const isNewPersonalBest =
    'isNewPersonalBest' in raw && typeof raw.isNewPersonalBest === 'boolean'
      ? raw.isNewPersonalBest
      : false;
  const rank = 'rank' in raw && typeof raw.rank === 'number' ? raw.rank : null;

  return {
    challengeDate: raw.challengeDate,
    authenticated,
    validatedScore: raw.validatedScore,
    totalCollected: raw.totalCollected,
    bottlesCollected,
    ringsCollected,
    cansCollected,
    gearsCollected,
    elapsedMs,
    endReason,
    personalBest,
    isNewPersonalBest,
    rank,
    trashContributed: raw.trashContributed,
  };
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export async function getDailyInitPayload(
  redis: RedisStore,
  caller: CallerIdentity,
  now: Date = new Date(),
): Promise<DailyInitResponse> {
  const challenge = buildDailyChallengeConfig(now);
  const [reef, leaderboard] = await Promise.all([
    getReefProgress(redis, challenge.challengeDate),
    getDailyLeaderboard(
      redis,
      challenge.challengeDate,
      caller.userId,
      caller.username,
    ),
  ]);

  return {
    personal: await getPersonalProgress(redis, challenge.challengeDate, caller.userId),
    type: 'daily_init',
    postId: caller.postId,
    username: caller.username,
    authenticated: Boolean(caller.userId),
    challenge,
    reef,
    leaderboard,
  };
}

export async function startDailyRun(
  redis: RedisStore,
  caller: CallerIdentity,
  now: Date = new Date(),
): Promise<StartRunResponse> {
  const challenge = buildDailyChallengeConfig(now);
  const personal = await getPersonalProgress(redis, challenge.challengeDate, caller.userId);
  const runId = randomUUID();
  const record: StoredRunRecord = {
    runId,
    multiplier: personal.multiplier,
    userId: caller.userId,
    username: caller.username,
    postId: caller.postId,
    challengeDate: challenge.challengeDate,
    seed: challenge.seed,
    configVersion: challenge.configVersion,
    startedAtMs: now.getTime(),
    status: 'active',
  };

  const key = runKey(runId);
  await redis.hSet(key, {
    payload: JSON.stringify(record),
  });
  await redis.expire(key, RUN_TTL_SECONDS);

  return {
    multiplier: personal.multiplier,
    type: 'run_started',
    runId,
    challenge,
    username: caller.username,
    authenticated: Boolean(caller.userId),
  };
}

export async function finalizeDailyRun(
  redis: RedisStore,
  caller: CallerIdentity,
  body: FinalizeRunRequest,
  now: Date = new Date(),
): Promise<FinalizeServiceResult> {
  if (body.mode !== 'DAILY_CHALLENGE') {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_MODE',
      message: 'Only official Daily Challenge runs can be submitted.',
    };
  }

  if (!body.runId || !isValidUtcDateString(body.challengeDate)) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_RUN_METADATA',
      message: 'Run identifier or challenge date is invalid.',
    };
  }

  if (
    !isNonNegativeInt(body.bottlesCollected) ||
    !isNonNegativeInt(body.ringsCollected) ||
    !isNonNegativeInt(body.cansCollected) ||
    !isNonNegativeInt(body.gearsCollected) ||
    !isNonNegativeInt(body.totalMissed) ||
    typeof body.elapsedMs !== 'number' ||
    !Number.isFinite(body.elapsedMs) ||
    body.elapsedMs < 0 ||
    body.elapsedMs > DAILY_CHALLENGE_DURATION_MS
  ) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_METRICS',
      message: 'Submitted run counters or duration are out of bounds.',
    };
  }

  if (
    body.endReason !== 'time_expired' &&
    body.endReason !== 'shark_collision'
  ) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_END_REASON',
      message: 'Unsupported run completion reason.',
    };
  }

  if (
    body.endReason === 'time_expired' &&
    body.elapsedMs < TIME_EXPIRED_MIN_ELAPSED_MS
  ) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_DURATION',
      message: '60-second completion cannot finish early.',
    };
  }

  const key = runKey(body.runId);
  const existingHash = await redis.hGetAll(key);
  const record = parseRunRecord(existingHash);
  if (!record) {
    return {
      ok: false,
      statusCode: 404,
      code: 'RUN_NOT_FOUND',
      message: 'Run session not found or expired.',
    };
  }

  if (record.userId !== caller.userId || record.postId !== caller.postId) {
    return {
      ok: false,
      statusCode: 403,
      code: 'RUN_FORBIDDEN',
      message: 'Cannot finalize a run owned by another user.',
    };
  }

  if (
    record.challengeDate !== body.challengeDate ||
    record.seed !== body.seed ||
    buildDailySeed(record.challengeDate, record.configVersion) !== record.seed
  ) {
    return {
      ok: false,
      statusCode: 400,
      code: 'SEED_MISMATCH',
      message: 'Submitted challenge seed does not match the started run.',
    };
  }

  const nowMs = now.getTime();
  const wallElapsedMs = nowMs - record.startedAtMs;
  if (wallElapsedMs < body.elapsedMs - WALL_CLOCK_JITTER_ALLOWANCE_MS) {
    return {
      ok: false,
      statusCode: 400,
      code: 'ELAPSED_IMPLAUSIBLE',
      message: 'Run elapsed duration exceeds real time since start.',
    };
  }

  const spawnCap = computeDeterministicMaxSpawns(record.seed, body.elapsedMs);
  if (
    body.bottlesCollected > spawnCap.bottle ||
    body.ringsCollected > spawnCap.ring ||
    body.cansCollected > spawnCap.can ||
    body.gearsCollected > spawnCap.gear
  ) {
    return {
      ok: false,
      statusCode: 400,
      code: 'COLLECTION_EXCEEDS_SPAWNS',
      message: 'Collected trash exceeds deterministic spawns for this seed.',
    };
  }

  const counts = {
    bottlesCollected: body.bottlesCollected,
    ringsCollected: body.ringsCollected,
    cansCollected: body.cansCollected,
    gearsCollected: body.gearsCollected,
  };
  const validatedScore = Math.round(computeTrashScore(counts) * (record.multiplier ?? 1));
  const totalCollected = computeTotalTrash(counts);

  const zKey = leaderboardZsetKey(record.challengeDate);
  const userId = record.userId;
  const username = caller.username ?? record.username;
  for (let attempt = 0; attempt < 6; attempt++) {
    const tx = await redis.watch(key, zKey, personalAllTimeKey(userId ?? 'anonymous'));
    const latest = parseRunRecord(await redis.hGetAll(key));
    if (!latest || latest.finalizedResult) {
      await tx.unwatch();
      if (latest) return buildIdempotentResponse(redis, caller, latest, true);
      return { ok: false, statusCode: 404, code: 'RUN_NOT_FOUND', message: 'Run session expired.' };
    }
    const allTime = userId ? Number(await redis.get(personalAllTimeKey(userId)) ?? 0) : 0;
    const previous = userId ? await redis.zScore(zKey, userId) : undefined;
    const best = previous === undefined ? null : decodeBaseScoreFromComposite(previous);
    const improved = Boolean(userId) && (best === null || validatedScore > best);
    const finalizedResult: StoredFinalizedResult = {
      challengeDate: record.challengeDate, authenticated: Boolean(userId),
      validatedScore, totalCollected, ...counts, elapsedMs: Math.round(body.elapsedMs),
      endReason: body.endReason, personalBest: improved ? validatedScore : best,
      isNewPersonalBest: improved, rank: null, trashContributed: totalCollected,
    };
    const updated: StoredRunRecord = { ...record, status: 'finalized', finalizedResult };
    await tx.multi();
    await tx.hSet(key, { payload: JSON.stringify(updated) });
    await tx.incrBy(reefTrashKey(record.challengeDate), totalCollected);
    if (userId) {
      await tx.incrBy(personalDailyKey(record.challengeDate, userId), totalCollected);
      await tx.incrBy(personalAllTimeKey(userId), totalCollected);
      await tx.zAdd('contributors:all', {member: userId, score: allTime + totalCollected});
      await tx.hSet('contributors:names', {[userId]: username ?? 'redditor'});
    }
    if (improved && userId) {
      await queuePersonalBest(tx, { challengeDate: record.challengeDate, userId,
        username: username ?? 'redditor', score: validatedScore, totalCollected,
        survived: body.endReason === 'time_expired', achievedAtMs: nowMs });
    }
    try {
      const replies = await tx.exec();
      if (!replies.length || replies[0] == null) continue;
    } catch (error) {
      if (attempt === 5) throw error;
      continue;
    }
    return buildIdempotentResponse(redis, caller, updated, false);
  }
  return { ok: false, statusCode: 409, code: 'RUN_BUSY', message: 'Please retry saving this run.' };
}

async function buildIdempotentResponse(
  redis: RedisStore,
  caller: CallerIdentity,
  record: StoredRunRecord,
  alreadyFinalized: boolean,
): Promise<FinalizeServiceResult> {
  const result = record.finalizedResult;
  if (!result) {
    return {
      ok: false,
      statusCode: 404,
      code: 'RUN_NOT_FOUND',
      message: 'Finalized run record missing.',
    };
  }
  const effectiveUserId = record.userId ?? caller.userId;
  const effectiveUsername = caller.username ?? record.username;
  const [reef, leaderboard] = await Promise.all([
    getReefProgress(redis, record.challengeDate),
    getDailyLeaderboard(
      redis,
      record.challengeDate,
      effectiveUserId,
      effectiveUsername,
    ),
  ]);

  return {
    ok: true,
    data: {
      personal: await getPersonalProgress(redis, record.challengeDate, record.userId),
      appliedMultiplier: record.multiplier ?? 1,
      type: 'run_finalized',
      runId: record.runId,
      alreadyFinalized,
      challengeDate: record.challengeDate,
      authenticated: result.authenticated,
      validatedScore: result.validatedScore,
      totalCollected: result.totalCollected,
      personalBest: leaderboard.currentUser?.score ?? result.personalBest,
      isNewPersonalBest: result.isNewPersonalBest,
      rank: leaderboard.currentUser?.rank ?? result.rank,
      trashContributed: result.trashContributed,
      reef,
      leaderboard,
    },
  };
}

export type ShareCommentSubmitter = {
  submitUserComment(postId: string, text: string): Promise<{
    readonly commentId: string;
    readonly permalink?: string;
  }>;
};

export function buildPostUrl(
  postId: string,
  subredditName: string | null,
): string {
  const shortId = postId.replace(/^t3_/, '');
  if (subredditName) {
    return `https://www.reddit.com/r/${subredditName}/comments/${shortId}/`;
  }
  return `https://www.reddit.com/comments/${shortId}/`;
}

export function buildShareRecapMarkdown(
  finalized: StoredFinalizedResult,
  reefPercent: number,
  postRank: number | null,
): string {
  const survivedLabel =
    finalized.endReason === 'time_expired'
      ? 'Survived full 60s!'
      : `Caught at ${(finalized.elapsedMs / 1000).toFixed(1)}s`;
  const rankPart = postRank !== null ? ` • Daily Rank #${postRank}` : '';
  return [
    `**Octo Drop Daily (${finalized.challengeDate})** — **${finalized.validatedScore} pts** (${survivedLabel}${rankPart})`,
    `Cleared **${finalized.totalCollected} trash** (Bottles: ${finalized.bottlesCollected}, Rings: ${finalized.ringsCollected}, Cans: ${finalized.cansCollected}, Gears: ${finalized.gearsCollected})`,
    `Today's Reef cleanup is now at **${reefPercent}%**!`,
  ].join('\n\n');
}

export async function shareRunToComments(
  redis: RedisStore,
  caller: CallerIdentity,
  runId: string,
  submitter: ShareCommentSubmitter,
): Promise<{ readonly statusCode: number; readonly body: ShareRunResponse }> {
  const postUrl = buildPostUrl(caller.postId, caller.subredditName);
  if (!runId) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        status: 'failed',
        postUrl,
        message: 'Missing finalized run identifier to share.',
        fallbackText: '',
      },
    };
  }

  const key = runKey(runId);
  const hash = await redis.hGetAll(key);
  const record = parseRunRecord(hash);
  if (!record || record.status !== 'finalized' || !record.finalizedResult) {
    return {
      statusCode: 404,
      body: {
        ok: false,
        status: 'failed',
        postUrl,
        message: 'Only completed Daily Challenge runs can be shared.',
        fallbackText: '',
      },
    };
  }

  if (record.userId !== caller.userId || record.postId !== caller.postId) {
    return {
      statusCode: 403,
      body: {
        ok: false,
        status: 'failed',
        postUrl,
        message: 'Cannot share a run owned by another user.',
        fallbackText: '',
      },
    };
  }

  const [reef, leaderboard] = await Promise.all([
    getReefProgress(redis, record.challengeDate),
    getDailyLeaderboard(
      redis,
      record.challengeDate,
      record.userId,
      record.username,
    ),
  ]);
  const currentRank =
    leaderboard.currentUser?.rank ?? record.finalizedResult.rank;
  const personal = await getPersonalProgress(redis, record.challengeDate, record.userId);
  const fallbackText = buildShareRecapMarkdown(
    record.finalizedResult,
    reef.percentComplete,
    currentRank,
  ) + `\n\nPersonal reef: ${personal.reef.percentComplete}% | ${personal.reef.totalTrashCleared} trash today. Run multiplier: ${record.multiplier ?? 1}x. Next run: ${personal.multiplier}x. All-time contribution: ${personal.allTimeTrash} trash.`;

  if (record.sharedCommentId) {
    return {
      statusCode: 200,
      body: {
        ok: true,
        status: 'already_shared',
        commentId: record.sharedCommentId,
        ...(record.sharedCommentUrl ? { commentUrl: record.sharedCommentUrl } : {}),
        postUrl,
        message: 'Score already shared in the post comments!',
        fallbackText,
      },
    };
  }

  if (!caller.userId) {
    return {
      statusCode: 200,
      body: {
        ok: false,
        status: 'auth_required',
        postUrl,
        message: 'Sign in to Reddit to post directly, or copy your recap below.',
        fallbackText,
      },
    };
  }

  if (!(await redis.hSetNX(key, 'sharePending', '1'))) {
    return { statusCode: 200, body: { ok: false, status: 'failed', postUrl, fallbackText,
      message: 'A posting attempt already started. Check the post or copy the recap.' } };
  }
  try {
    const submitted = await submitter.submitUserComment(caller.postId, fallbackText);
    const commentUrl = submitted.permalink
      ? `https://www.reddit.com${submitted.permalink}`
      : postUrl;
    const updated: StoredRunRecord = {
      ...record,
      sharedCommentId: submitted.commentId,
      sharedCommentUrl: commentUrl,
    };
    await redis.hSet(key, {
      payload: JSON.stringify(updated),
    });

    return {
      statusCode: 200,
      body: {
        ok: true,
        status: 'shared',
        commentId: submitted.commentId,
        commentUrl,
        postUrl,
        message: 'Shared your run to the post comments!',
        fallbackText,
      },
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const permissionLike =
      /permission|unapproved|asUser|scope|403|unauthorized|not allowed/i.test(
        msg,
      );
    if (permissionLike) await redis.hDel(key, ['sharePending']);
    return {
      statusCode: 200,
      body: {
        ok: false,
        status: permissionLike ? 'permission_denied' : 'failed',
        postUrl,
        message: permissionLike
          ? 'Direct user commenting requires app approval in this Reddit environment. Copy your recap or open the post to comment!'
          : `Could not post comment automatically (${msg}). Copy your recap below!`,
        fallbackText,
      },
    };
  }
}
