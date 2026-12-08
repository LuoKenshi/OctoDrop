import { Hono } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import type {
  ApiErrorResponse,
  FinalizeRunRequest,
  ShareRunRequest,
  StartRunRequest,
} from '../../shared/api';
import {
  buildDailyChallengeConfig,
  isValidUtcDateString,
} from '../../shared/challenge';
import { getDailyLeaderboard } from '../core/leaderboardStore';
import { getContributors, getReefProgress } from '../core/reefStore';
import {
  finalizeDailyRun,
  getDailyInitPayload,
  shareRunToComments,
  startDailyRun,
  type CallerIdentity,
} from '../core/runService';

export const api = new Hono();

async function resolveCallerIdentity(): Promise<CallerIdentity | null> {
  const { postId, userId, subredditName } = context;
  if (!postId) {
    return null;
  }

  let username: string | null = null;
  if (userId) {
    try {
      username = (await reddit.getCurrentUsername()) ?? null;
    } catch {
      username = null;
    }
  }

  return {
    postId,
    userId: userId ?? null,
    username,
    subredditName: subredditName ?? null,
  };
}

function normalizePostThingId(postId: string): `t3_${string}` {
  if (postId.startsWith('t3_')) {
    return `t3_${postId.slice(3)}`;
  }
  return `t3_${postId}`;
}

api.get('/daily', async (c) => {
  const caller = await resolveCallerIdentity();
  if (!caller) {
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'MISSING_POST_ID', message: 'postId is required.' },
      400,
    );
  }

  try {
    const payload = await getDailyInitPayload(redis, caller);
    return c.json(payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to initialize daily challenge.';
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'DAILY_INIT_FAILED', message },
      500,
    );
  }
});

api.get('/init', async (c) => {
  const caller = await resolveCallerIdentity();
  if (!caller) {
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'MISSING_POST_ID', message: 'postId is required.' },
      400,
    );
  }
  try {
    const payload = await getDailyInitPayload(redis, caller);
    return c.json(payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to initialize.';
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'INIT_FAILED', message },
      500,
    );
  }
});

api.get('/reef', async (c) => {
  const requestedDate = c.req.query('date');
  const challengeDate =
    requestedDate && isValidUtcDateString(requestedDate)
      ? requestedDate
      : buildDailyChallengeConfig().challengeDate;
  try {
    const reef = await getReefProgress(redis, challengeDate);
    return c.json(reef);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to read reef progress.';
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'REEF_READ_FAILED', message },
      500,
    );
  }
});

api.get('/leaderboard', async (c) => {
  const caller = await resolveCallerIdentity();
  const requestedDate = c.req.query('date');
  const challengeDate =
    requestedDate && isValidUtcDateString(requestedDate)
      ? requestedDate
      : buildDailyChallengeConfig().challengeDate;
  try {
    const leaderboard = await getDailyLeaderboard(
      redis,
      challengeDate,
      caller?.userId ?? null,
      caller?.username ?? null,
    );
    return c.json(leaderboard);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to read daily leaderboard.';
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'LEADERBOARD_FAILED', message },
      500,
    );
  }
});

api.post('/run/start', async (c) => {
  const caller = await resolveCallerIdentity();
  if (!caller) {
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'MISSING_POST_ID', message: 'postId is required.' },
      400,
    );
  }

  let body: Partial<StartRunRequest>;
  try {
    body = await c.req.json<Partial<StartRunRequest>>();
  } catch {
    body = {};
  }

  if (body.mode !== undefined && body.mode !== 'DAILY_CHALLENGE') {
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'INVALID_MODE', message: 'Only DAILY_CHALLENGE starts tracked runs.' },
      400,
    );
  }

  try {
    const started = await startDailyRun(redis, caller);
    return c.json(started);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to start daily run.';
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'RUN_START_FAILED', message },
      500,
    );
  }
});

api.post('/run/finalize', async (c) => {
  const caller = await resolveCallerIdentity();
  if (!caller) {
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'MISSING_POST_ID', message: 'postId is required.' },
      400,
    );
  }

  let body: FinalizeRunRequest;
  try {
    body = await c.req.json<FinalizeRunRequest>();
  } catch {
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'INVALID_JSON', message: 'Invalid JSON request body.' },
      400,
    );
  }

  try {
    const finalized = await finalizeDailyRun(redis, caller, body);
    if (!finalized.ok) {
      return c.json<ApiErrorResponse>(
        {
          status: 'error',
          code: finalized.code,
          message: finalized.message,
        },
        finalized.statusCode,
      );
    }
    return c.json(finalized.data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to finalize daily run.';
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'RUN_FINALIZE_FAILED', message },
      500,
    );
  }
});

api.post('/share', async (c) => {
  const caller = await resolveCallerIdentity();
  if (!caller) {
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'MISSING_POST_ID', message: 'postId is required.' },
      400,
    );
  }

  let body: Partial<ShareRunRequest>;
  try {
    body = await c.req.json<Partial<ShareRunRequest>>();
  } catch {
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'INVALID_JSON', message: 'Invalid JSON request body.' },
      400,
    );
  }

  try {
    const result = await shareRunToComments(
      redis,
      caller,
      body.runId ?? '',
      {
        async submitUserComment(postId, text) {
          const comment = await reddit.submitComment({
            id: normalizePostThingId(postId),
            text,
            runAs: 'USER',
          });
          return {
            commentId: comment.id,
            permalink: comment.permalink,
          };
        },
      },
    );
    return c.json(result.body, result.statusCode === 200 ? 200 : result.statusCode === 403 ? 403 : result.statusCode === 404 ? 404 : 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to share score.';
    return c.json<ApiErrorResponse>(
      { status: 'error', code: 'SHARE_FAILED', message },
      500,
    );
  }
});

api.get('/contributors', async (c) => {
  const caller = await resolveCallerIdentity();
  try {
    return c.json(await getContributors(redis, buildDailyChallengeConfig().challengeDate, caller?.userId ?? null));
  } catch {
    return c.json({message: 'Contributions temporarily unavailable'}, 503);
  }
});
