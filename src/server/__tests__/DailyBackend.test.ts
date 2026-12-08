import type { SetOptions, ZMember, ZRangeOptions } from '@devvit/redis';
import { describe, expect, it } from 'vitest';
import { computeDeterministicMaxSpawns, DAILY_TARGET_TRASH } from '../../shared/challenge';
import { getDailyLeaderboard } from '../core/leaderboardStore';
import type { RedisStore, RedisTxLike } from '../core/redisTypes';
import { getPersonalProgress, personalDailyKey, personalMultiplier, getReefProgress } from '../core/reefStore';
import {
  finalizeDailyRun,
  getDailyInitPayload,
  shareRunToComments,
  startDailyRun,
  type CallerIdentity,
} from '../core/runService';

class InMemoryRedis implements RedisStore {
  failExec = false;
  private readonly strings = new Map<string, string>();
  private readonly hashes = new Map<string, Map<string, string>>();
  private readonly zsets = new Map<string, Map<string, number>>();
  private readonly keyVersions = new Map<string, number>();

  private bumpVersion(key: string): void {
    this.keyVersions.set(key, (this.keyVersions.get(key) ?? 0) + 1);
  }

  private getOrCreateHash(key: string): Map<string, string> {
    let map = this.hashes.get(key);
    if (!map) {
      map = new Map<string, string>();
      this.hashes.set(key, map);
    }
    return map;
  }

  private getOrCreateZset(key: string): Map<string, number> {
    let map = this.zsets.get(key);
    if (!map) {
      map = new Map<string, number>();
      this.zsets.set(key, map);
    }
    return map;
  }

  async get(key: string): Promise<string | undefined> {
    return this.strings.get(key);
  }

  async set(key: string, value: string, options?: SetOptions): Promise<string> {
    if (options?.nx && this.strings.has(key)) {
      return '';
    }
    this.strings.set(key, value);
    this.bumpVersion(key);
    return 'OK';
  }

  async incrBy(key: string, value: number): Promise<number> {
    const current = Number.parseInt(this.strings.get(key) ?? '0', 10) || 0;
    const next = current + value;
    this.strings.set(key, String(next));
    this.bumpVersion(key);
    return next;
  }

  async expire(_key: string, _seconds: number): Promise<void> {}

  async hSet(key: string, fieldValues: Record<string, string>): Promise<number> {
    const hash = this.getOrCreateHash(key);
    let added = 0;
    for (const [field, val] of Object.entries(fieldValues)) {
      if (!hash.has(field)) {
        added += 1;
      }
      hash.set(field, val);
    }
    this.bumpVersion(key);
    return added;
  }

  async hDel(key: string, fields: string[]): Promise<number> {
    return fields.filter(field => this.hashes.get(key)?.delete(field)).length;
  }

  async hSetNX(key: string, field: string, value: string): Promise<number> {
    const hash = this.getOrCreateHash(key);
    if (hash.has(field)) {
      return 0;
    }
    hash.set(field, value);
    this.bumpVersion(key);
    return 1;
  }

  async hGet(key: string, field: string): Promise<string | undefined> {
    return this.hashes.get(key)?.get(field);
  }

  async hMGet(key: string, fields: string[]): Promise<(string | null)[]> {
    const hash = this.hashes.get(key);
    return fields.map((field) => hash?.get(field) ?? null);
  }

  async hGetAll(key: string): Promise<Record<string, string>> {
    const hash = this.hashes.get(key);
    if (!hash) {
      return {};
    }
    const result: Record<string, string> = {};
    for (const [field, val] of hash.entries()) {
      result[field] = val;
    }
    return result;
  }

  async zAdd(key: string, ...members: ZMember[]): Promise<number> {
    const zset = this.getOrCreateZset(key);
    let added = 0;
    for (const m of members) {
      if (!zset.has(m.member)) {
        added += 1;
      }
      zset.set(m.member, m.score);
    }
    this.bumpVersion(key);
    return added;
  }

  async zScore(key: string, member: string): Promise<number | undefined> {
    return this.zsets.get(key)?.get(member);
  }

  private sortedAsc(key: string): Array<{ member: string; score: number }> {
    const zset = this.zsets.get(key);
    if (!zset) {
      return [];
    }
    return Array.from(zset.entries())
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) =>
        a.score !== b.score
          ? a.score - b.score
          : a.member.localeCompare(b.member),
      );
  }

  async zRank(key: string, member: string): Promise<number | undefined> {
    const sorted = this.sortedAsc(key);
    const idx = sorted.findIndex((item) => item.member === member);
    return idx >= 0 ? idx : undefined;
  }

  async zCard(key: string): Promise<number> {
    return this.zsets.get(key)?.size ?? 0;
  }

  async zRange(
    key: string,
    start: number | string,
    stop: number | string,
    options?: ZRangeOptions,
  ): Promise<Array<{ member: string; score: number }>> {
    const asc = this.sortedAsc(key);
    const ordered = options?.reverse ? [...asc].reverse() : asc;
    const s = typeof start === 'number' ? start : 0;
    const e = typeof stop === 'number' ? stop : ordered.length - 1;
    return ordered.slice(s, e + 1);
  }

  async watch(...keys: string[]): Promise<RedisTxLike> {
    const snapshot = new Map<string, number>();
    for (const key of keys) {
      snapshot.set(key, this.keyVersions.get(key) ?? 0);
    }
    const queued: Array<() => Promise<unknown>> = [];
    let inMulti = false;

    return {
      multi: async () => {
        inMulti = true;
      },
      discard: async () => {
        queued.length = 0;
        inMulti = false;
      },
      watch: async () => {},
      unwatch: async () => {
        snapshot.clear();
      },
      get: async (key) => this.get(key),
      set: async (key, value, opts) => {
        if (inMulti) {
          queued.push(() => this.set(key, value, opts));
          return;
        }
        return this.set(key, value, opts);
      },
      incrBy: async (key, value) => {
        if (inMulti) {
          queued.push(() => this.incrBy(key, value));
          return;
        }
        return this.incrBy(key, value);
      },
      hSet: async (key, fieldValues) => {
        if (inMulti) {
          queued.push(() => this.hSet(key, fieldValues));
          return;
        }
        return this.hSet(key, fieldValues);
      },
      hGet: async (key, field) => this.hGet(key, field),
      zAdd: async (key, ...members) => {
        if (inMulti) {
          queued.push(() => this.zAdd(key, ...members));
          return;
        }
        return this.zAdd(key, ...members);
      },
      expire: async (key, seconds) => {
        if (inMulti) {
          queued.push(() => this.expire(key, seconds));
        }
      },
      exec: async () => {
        if (this.failExec) throw new Error('Redis unavailable');
        for (const [key, version] of snapshot.entries()) {
          if ((this.keyVersions.get(key) ?? 0) !== version) {
            throw new Error('WATCH transaction aborted');
          }
        }
        const results: unknown[] = [];
        for (const op of queued) {
          results.push(await op());
        }
        return results;
      },
    };
  }
}

function makeCaller(userId: string | null, username: string | null): CallerIdentity {
  return {
    userId,
    username,
    postId: 't3_abc123',
    subredditName: 'octo_drop_dev2',
  };
}

describe('Daily challenge backend services, validation, Redis persistence, and sharing', () => {

  it('locks personal tiers at run start and keeps actual contributions independent', async () => {
    expect([0,1249,1250,2499,2500,3000].map(personalMultiplier)).toEqual([1,1,1.25,1.25,1.5,1.5]);
    const redis = new InMemoryRedis();
    const caller = makeCaller('t2_progress', 'diver');
    const date = '2026-12-05';
    await redis.set(personalDailyKey(date, caller.userId!), '1249');
    const started = await startDailyRun(redis, caller, new Date(date + 'T12:00:00Z'));
    expect(started.multiplier).toBe(1);
    const request = {runId: started.runId, challengeDate: date, seed: started.challenge.seed,
      mode: 'DAILY_CHALLENGE' as const, endReason: 'time_expired' as const, elapsedMs: 60000,
      remainingMs: 0, bottlesCollected: 2, ringsCollected: 0, cansCollected: 0,
      gearsCollected: 0, plasticCollected: 2, totalMissed: 0};
    const finished = await finalizeDailyRun(redis, caller, request, new Date(date + 'T12:01:00Z'));
    expect(finished.ok && finished.data.validatedScore).toBe(20);
    const personal = await getPersonalProgress(redis, date, caller.userId);
    expect(personal.reef.totalTrashCleared).toBe(1251);
    expect(personal.multiplier).toBe(1.25);
    expect(personal.allTimeTrash).toBe(2);
    await finalizeDailyRun(redis, caller, request, new Date(date + 'T12:01:01Z'));
    expect((await getPersonalProgress(redis, date, caller.userId)).allTimeTrash).toBe(2);
    expect((await getPersonalProgress(redis, date, 't2_other')).multiplier).toBe(1);
    const tomorrow = await getPersonalProgress(redis, '2026-12-06', caller.userId);
    expect(tomorrow.reef.totalTrashCleared).toBe(0);
    expect(tomorrow.allTimeTrash).toBe(2);
    expect((await startDailyRun(redis, caller, new Date(date + 'T13:00:00Z'))).multiplier).toBe(1.25);
  });

  it('derives authoritative UTC daily seeds and preserves an active run across midnight rollover', async () => {
    const redis = new InMemoryRedis();
    const caller = makeCaller('t2_u1', 'coral_diver');

    const beforeMidnight = new Date('2026-12-05T23:59:50.000Z');
    const started = await startDailyRun(redis, caller, beforeMidnight);
    expect(started.challenge.challengeDate).toBe('2026-12-05');
    expect(started.challenge.seed).toBe('octo-drop-utc-2026-12-05');

    // Run finishes 60s later across UTC midnight into 2026-12-06.
    const afterMidnight = new Date('2026-12-06T00:00:50.000Z');
    const finalized = await finalizeDailyRun(
      redis,
      caller,
      {
        runId: started.runId,
        challengeDate: started.challenge.challengeDate,
        seed: started.challenge.seed,
        mode: 'DAILY_CHALLENGE',
        endReason: 'time_expired',
        elapsedMs: 60_000,
        remainingMs: 0,
        bottlesCollected: 2,
        ringsCollected: 1,
        cansCollected: 0,
        gearsCollected: 0,
        plasticCollected: 3,
        totalMissed: 4,
      },
      afterMidnight,
    );

    expect(finalized.ok).toBe(true);
    if (finalized.ok) {
      expect(finalized.data.challengeDate).toBe('2026-12-05');
      expect(finalized.data.validatedScore).toBe(40);
      expect(finalized.data.reef.challengeDate).toBe('2026-12-05');
    }

    // Starting a new Play Again run after midnight switches cleanly to 2026-12-06.
    const nextRun = await startDailyRun(redis, caller, afterMidnight);
    expect(nextRun.challenge.challengeDate).toBe('2026-12-06');
    expect(nextRun.challenge.seed).toBe('octo-drop-utc-2026-12-06');
  });

  it('rejects spoofed scores, speedhacks, impossible item counts, and cross-user tampering', async () => {
    const redis = new InMemoryRedis();
    const owner = makeCaller('t2_u1', 'octo_fan');
    const attacker = makeCaller('t2_u2', 'cheater');

    const startTime = new Date('2026-12-05T12:00:00.000Z');
    const started = await startDailyRun(redis, owner, startTime);

    // Cross-user submission rejected.
    const stolen = await finalizeDailyRun(
      redis,
      attacker,
      {
        runId: started.runId,
        challengeDate: started.challenge.challengeDate,
        seed: started.challenge.seed,
        mode: 'DAILY_CHALLENGE',
        endReason: 'shark_collision',
        elapsedMs: 10_000,
        remainingMs: 50_000,
        bottlesCollected: 1,
        ringsCollected: 0,
        cansCollected: 0,
        gearsCollected: 0,
        plasticCollected: 1,
        totalMissed: 0,
      },
      new Date('2026-12-05T12:00:12.000Z'),
    );
    expect(stolen.ok).toBe(false);
    if (!stolen.ok) expect(stolen.statusCode).toBe(403);

    // Speedhack (claiming 60s elapsed 5s after start) rejected.
    const speedhack = await finalizeDailyRun(
      redis,
      owner,
      {
        runId: started.runId,
        challengeDate: started.challenge.challengeDate,
        seed: started.challenge.seed,
        mode: 'DAILY_CHALLENGE',
        endReason: 'time_expired',
        elapsedMs: 60_000,
        remainingMs: 0,
        bottlesCollected: 1,
        ringsCollected: 0,
        cansCollected: 0,
        gearsCollected: 0,
        plasticCollected: 1,
        totalMissed: 0,
      },
      new Date('2026-12-05T12:00:05.000Z'),
    );
    expect(speedhack.ok).toBe(false);
    if (!speedhack.ok) expect(speedhack.code).toBe('ELAPSED_IMPLAUSIBLE');

    // Forged count exceeding deterministic spawns for the seed rejected.
    const maxSpawns = computeDeterministicMaxSpawns(started.challenge.seed, 60_000);
    const impossible = await finalizeDailyRun(
      redis,
      owner,
      {
        runId: started.runId,
        challengeDate: started.challenge.challengeDate,
        seed: started.challenge.seed,
        mode: 'DAILY_CHALLENGE',
        endReason: 'time_expired',
        elapsedMs: 60_000,
        remainingMs: 0,
        bottlesCollected: maxSpawns.bottle,
        ringsCollected: maxSpawns.ring,
        cansCollected: maxSpawns.can + 10,
        gearsCollected: maxSpawns.gear,
        plasticCollected: maxSpawns.bottle + maxSpawns.ring,
        totalMissed: 0,
      },
      new Date('2026-12-05T12:01:02.000Z'),
    );
    expect(impossible.ok).toBe(false);
    if (!impossible.ok) expect(impossible.code).toBe('COLLECTION_EXCEEDS_SPAWNS');
  });

  it('guarantees idempotent concurrent finalization so Reef trash cannot be double-counted', async () => {
    const redis = new InMemoryRedis();
    const player = makeCaller('t2_u1', 'reef_cleaner');
    const started = await startDailyRun(
      redis,
      player,
      new Date('2026-12-05T14:00:00.000Z'),
    );

    const req = {
      runId: started.runId,
      challengeDate: started.challenge.challengeDate,
      seed: started.challenge.seed,
      mode: 'DAILY_CHALLENGE' as const,
      endReason: 'shark_collision' as const,
      elapsedMs: 25_000,
      remainingMs: 35_000,
      bottlesCollected: 4,
      ringsCollected: 2,
      cansCollected: 0,
      gearsCollected: 0,
      plasticCollected: 6,
      totalMissed: 1,
      claimedScore: 999999, // Ignored: server recomputes exact score = 4*10 + 2*20 = 80
    };

    const submitAt = new Date('2026-12-05T14:00:26.000Z');
    redis.failExec = true;
    await expect(finalizeDailyRun(redis, player, req, submitAt)).rejects.toThrow('Redis unavailable');
    expect((await getReefProgress(redis, req.challengeDate)).totalTrashCleared).toBe(0);
    redis.failExec = false;
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => finalizeDailyRun(redis, player, req, submitAt)),
    );

    const successes = responses.filter((r) => r.ok);
    expect(successes.length).toBeGreaterThanOrEqual(1);

    const freshWinner = successes.filter((r) => !r.data.alreadyFinalized);
    expect(freshWinner).toHaveLength(1);
    expect(freshWinner[0]?.data.validatedScore).toBe(80);
    expect(freshWinner[0]?.data.trashContributed).toBe(6);

    const reef = await getReefProgress(redis, '2026-12-05', DAILY_TARGET_TRASH);
    expect(reef.totalTrashCleared).toBe(6);
  });

  it('tracks unlimited runs for Reef progress while retaining highest personal best and deterministic tie-breaks', async () => {
    const redis = new InMemoryRedis();
    const alice = makeCaller('t2_alice', 'alice');
    const bob = makeCaller('t2_bob', 'bob');

    // Alice scores 80 first, then 20 later: PB remains 80, Reef accumulates 6 + 2 = 8.
    const a1 = await startDailyRun(redis, alice, new Date('2026-12-05T10:00:00.000Z'));
    await finalizeDailyRun(
      redis,
      alice,
      {
        runId: a1.runId,
        challengeDate: a1.challenge.challengeDate,
        seed: a1.challenge.seed,
        mode: 'DAILY_CHALLENGE',
        endReason: 'shark_collision',
        elapsedMs: 20_000,
        remainingMs: 40_000,
        bottlesCollected: 4,
        ringsCollected: 2,
        cansCollected: 0,
        gearsCollected: 0,
        plasticCollected: 6,
        totalMissed: 0,
      },
      new Date('2026-12-05T10:00:21.000Z'),
    );

    const a2 = await startDailyRun(redis, alice, new Date('2026-12-05T10:01:00.000Z'));
    const a2Res = await finalizeDailyRun(
      redis,
      alice,
      {
        runId: a2.runId,
        challengeDate: a2.challenge.challengeDate,
        seed: a2.challenge.seed,
        mode: 'DAILY_CHALLENGE',
        endReason: 'shark_collision',
        elapsedMs: 12_000,
        remainingMs: 48_000,
        bottlesCollected: 2,
        ringsCollected: 0,
        cansCollected: 0,
        gearsCollected: 0,
        plasticCollected: 2,
        totalMissed: 0,
      },
      new Date('2026-12-05T10:01:13.000Z'),
    );
    expect(a2Res.ok).toBe(true);
    if (a2Res.ok) {
      expect(a2Res.data.personalBest).toBe(80);
      expect(a2Res.data.isNewPersonalBest).toBe(false);
    }

    // Bob ties Alice at 80 pts, achieved later -> ranks #2 behind Alice.
    const b1 = await startDailyRun(redis, bob, new Date('2026-12-05T10:05:00.000Z'));
    await finalizeDailyRun(
      redis,
      bob,
      {
        runId: b1.runId,
        challengeDate: b1.challenge.challengeDate,
        seed: b1.challenge.seed,
        mode: 'DAILY_CHALLENGE',
        endReason: 'shark_collision',
        elapsedMs: 20_000,
        remainingMs: 40_000,
        bottlesCollected: 4,
        ringsCollected: 2,
        cansCollected: 0,
        gearsCollected: 0,
        plasticCollected: 6,
        totalMissed: 0,
      },
      new Date('2026-12-05T10:05:22.000Z'),
    );

    const lb = await getDailyLeaderboard(redis, '2026-12-05', 't2_bob', 'bob');
    expect(lb.entries.map((e) => e.username)).toEqual(['alice', 'bob']);
    expect(lb.currentUser?.rank).toBe(2);

    const init = await getDailyInitPayload(
      redis,
      bob,
      new Date('2026-12-05T11:00:00.000Z'),
    );
    expect(init.reef.totalTrashCleared).toBe(14);
  });

  it('handles Share to Comments success, idempotency, and permission fallback gracefully', async () => {
    const redis = new InMemoryRedis();
    const player = makeCaller('t2_u1', 'reef_hero');
    const started = await startDailyRun(
      redis,
      player,
      new Date('2026-12-05T15:00:00.000Z'),
    );
    await finalizeDailyRun(
      redis,
      player,
      {
        runId: started.runId,
        challengeDate: started.challenge.challengeDate,
        seed: started.challenge.seed,
        mode: 'DAILY_CHALLENGE',
        endReason: 'shark_collision',
        elapsedMs: 15_000,
        remainingMs: 45_000,
        bottlesCollected: 2,
        ringsCollected: 1,
        cansCollected: 0,
        gearsCollected: 0,
        plasticCollected: 3,
        totalMissed: 0,
      },
      new Date('2026-12-05T15:00:16.000Z'),
    );

    // Permission error returns clean fallbackText + postUrl rather than throwing.
    const denied = await shareRunToComments(redis, player, started.runId, {
      async submitUserComment() {
        throw new Error('403 Forbidden: asUser SUBMIT_COMMENT requires app approval');
      },
    });
    expect(denied.statusCode).toBe(200);
    expect(denied.body.ok).toBe(false);
    expect(denied.body.status).toBe('permission_denied');
    expect(denied.body.fallbackText).toContain('40 pts');
    expect(denied.body.postUrl).toContain('octo_drop_dev2');

    // Authorized submit posts once and subsequent share clicks are idempotent.
    let commentCalls = 0;
    const okShare = await shareRunToComments(redis, player, started.runId, {
      async submitUserComment() {
        commentCalls += 1;
        return { commentId: 't1_xyz', permalink: '/r/octo_drop_dev2/comments/abc123/xyz/' };
      },
    });
    expect(okShare.body.ok).toBe(true);
    expect(okShare.body.status).toBe('shared');

    const dupShare = await shareRunToComments(redis, player, started.runId, {
      async submitUserComment() {
        commentCalls += 1;
        return { commentId: 't1_dup' };
      },
    });
    expect(dupShare.body.ok).toBe(true);
    expect(dupShare.body.status).toBe('already_shared');
    expect(commentCalls).toBe(1);
  });
});
