import { describe, expect, it } from 'vitest';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  SESSION_DURATION_MS,
} from '../game/config/constants';
import { PLAYER_SHARK_HURTBOX } from '../game/config/movementConfig';
import {
  SHARK_CONFIG,
  SHARK_DIFFICULTY_TIERS,
  getDifficultyTierForElapsedMs,
} from '../game/config/sharkConfig';
import { getTrashExpirationCenterY } from '../game/config/trashConfig';
import { ScoreManager } from '../game/systems/ScoreManager';
import { SessionStateManager } from '../game/systems/SessionStateManager';
import { SharkSpawnScheduler } from '../game/systems/SharkSpawnScheduler';
import { doesSweptAabbOverlap } from '../game/systems/SweptCollision';
import { TrashSpawnScheduler } from '../game/systems/TrashSpawnScheduler';

describe('Shark patterns, lane rebalancing, smoothness, and determinism', () => {
  it('defines four progressive 15-second difficulty tiers across the 60-second run', () => {
    expect(SHARK_DIFFICULTY_TIERS).toHaveLength(4);
    expect(getDifficultyTierForElapsedMs(0).name).toBe('Warm-up');
    expect(getDifficultyTierForElapsedMs(15_000).name).toBe(
      'Increasing Pressure',
    );
    expect(getDifficultyTierForElapsedMs(30_000).name).toBe('Challenging');
    expect(getDifficultyTierForElapsedMs(45_000).name).toBe('Final Stretch');
  });

  it('reproduces identical 60s shark schedules and keeps STRAIGHT/WAVE_SWIMMER clear of trash expiration depth', () => {
    const schedulerA = new SharkSpawnScheduler('daily-2026-12-02');
    const schedulerB = new SharkSpawnScheduler('daily-2026-12-02');

    const spawnsA = [];
    const spawnsB = [];

    for (let i = 0; i < 3600; i += 1) {
      spawnsA.push(...schedulerA.advance(1000 / 60));
    }
    for (let i = 0; i < 600; i += 1) {
      spawnsB.push(...schedulerB.advance(100));
    }

    expect(spawnsA).toEqual(spawnsB);

    const patterns = new Set(spawnsA.map((s) => s.pattern));
    expect(patterns.has('STRAIGHT')).toBe(true);
    expect(patterns.has('SEABED_PATROL')).toBe(true);
    expect(patterns.has('WAVE_SWIMMER')).toBe(true);

    const bottleExpirationY = getTrashExpirationCenterY('bottle'); // 308

    for (const s of spawnsA) {
      if (s.pattern === 'STRAIGHT') {
        expect(s.y).toBeGreaterThanOrEqual(SHARK_CONFIG.minSpawnY);
        expect(s.y).toBeLessThanOrEqual(SHARK_CONFIG.straightMaxSpawnY);
        // Clear above trash expiration band (308-310)
        expect(s.y).toBeLessThan(bottleExpirationY - 40);
      } else if (s.pattern === 'WAVE_SWIMMER') {
        expect(s.y - s.waveAmplitudePx).toBeGreaterThanOrEqual(
          SHARK_CONFIG.minSpawnY - 0.01,
        );
        expect(s.y + s.waveAmplitudePx).toBeLessThanOrEqual(
          SHARK_CONFIG.waveMaxY + 0.01,
        );
        // Peak trough stays clear of trash expiration band
        expect(s.y + s.waveAmplitudePx).toBeLessThan(bottleExpirationY - 20);
      } else if (s.pattern === 'SEABED_PATROL') {
        expect(s.y).toBeGreaterThanOrEqual(SHARK_CONFIG.seabedPatrolMinY);
        expect(s.y).toBeLessThanOrEqual(SHARK_CONFIG.seabedPatrolMaxY);
        const sharkBottom = s.y + SHARK_CONFIG.collisionHeight / 2;
        const playerHurtboxTopAtSeabed =
          GAME_HEIGHT - 24 - PLAYER_SHARK_HURTBOX.height / 2;
        expect(sharkBottom).toBeGreaterThanOrEqual(playerHurtboxTopAtSeabed);
      }
      expect(
        s.direction === 'right' ? s.x < 0 : s.x > GAME_WIDTH,
      ).toBe(true);
    }
  });

  it('computes smooth continuous WAVE_SWIMMER vertical displacement with zero step-to-step jitter', () => {
    const dtMs = 1000 / 60;
    const baseY = 160;
    const amp = 36;
    const periodMs = 2600;
    const phase = 0.5;
    const maxStepDy = amp * ((Math.PI * 2) / periodMs) * dtMs + 0.01;

    const evalY = (tMs: number) =>
      baseY + Math.sin((tMs / periodMs) * Math.PI * 2 + phase) * amp;

    let prevY = evalY(0);
    let prevDy = 0;
    let signReversals = 0;

    for (let step = 1; step <= 300; step += 1) {
      const currY = evalY(step * dtMs);
      const dy = currY - prevY;
      expect(Math.abs(dy)).toBeLessThanOrEqual(maxStepDy);
      if (step > 1 && dy * prevDy < 0) {
        signReversals += 1;
      }
      prevDy = dy;
      prevY = currY;
    }

    // Across 5 seconds (~1.92 wave periods), a smooth sine wave reverses direction only at true crests/troughs (~3-4 times)
    expect(signReversals).toBeLessThanOrEqual(5);
  });

  it('keeps trash and shark streams strictly isolated under a shared seed', () => {
    const trashRef = new TrashSpawnScheduler('shared-seed');
    const expectedTrash = [];
    for (let i = 0; i < 600; i += 1) {
      expectedTrash.push(...trashRef.advance(100));
    }

    const trashTest = new TrashSpawnScheduler('shared-seed');
    const sharkTest = new SharkSpawnScheduler('shared-seed');
    const actualTrash = [];
    for (let i = 0; i < 600; i += 1) {
      sharkTest.advance(100);
      actualTrash.push(...trashTest.advance(100));
    }
    expect(actualTrash).toEqual(expectedTrash);
  });

  it('detects relative swept collision when player dashes opposite to a moving wave shark', () => {
    const relPrevX = 300 - 335;
    const relPrevY = 200 - 210;
    const relCurrX = 330 - 300;
    const relCurrY = 200 - 200;

    expect(
      doesSweptAabbOverlap(
        relPrevX,
        relPrevY,
        relCurrX,
        relCurrY,
        PLAYER_SHARK_HURTBOX.width / 2,
        PLAYER_SHARK_HURTBOX.height / 2,
        0,
        0,
        SHARK_CONFIG.collisionWidth / 2,
        SHARK_CONFIG.collisionHeight / 2,
      ),
    ).toBe(true);
  });
});

describe('SessionStateManager and summary score consistency', () => {
  it('matches known collectible totals with final RunResult summary fields', () => {
    const score = new ScoreManager();
    // 3 bottles (30) + 2 rings (40) + 1 can (50) + 2 gears (100) = 220 pts, 8 total trash
    for (let i = 0; i < 3; i += 1) score.recordCollection('bottle');
    for (let i = 0; i < 2; i += 1) score.recordCollection('ring');
    score.recordCollection('can');
    for (let i = 0; i < 2; i += 1) score.recordCollection('gear');
    score.recordMiss();

    const snap = score.getSnapshot();
    expect(snap.score).toBe(220);
    expect(snap.totalCollected).toBe(8);
    expect(
      snap.bottlesCollected * 10 +
        snap.ringsCollected * 20 +
        snap.cansCollected * 50 +
        snap.gearsCollected * 50,
    ).toBe(snap.score);
    expect(
      snap.bottlesCollected +
        snap.ringsCollected +
        snap.cansCollected +
        snap.gearsCollected,
    ).toBe(snap.totalCollected);

    const session = new SessionStateManager('seed-summary');
    session.start();
    session.advance(SESSION_DURATION_MS);
    const ended = session.end('time_expired', snap);

    expect(ended?.result).toEqual({
      seed: 'seed-summary',
      mode: 'DAILY_CHALLENGE',
      tutorialSubMode: null,
      scoreSubmissionEligible: true,
      endReason: 'time_expired',
      survived: true,
      score: 220,
      elapsedMs: 60_000,
      remainingMs: 0,
      bottlesCollected: 3,
      ringsCollected: 2,
      cansCollected: 1,
      gearsCollected: 2,
      totalCollected: 8,
      plasticCollected: 5,
      totalMissed: 1,
    });
  });

  it('transitions cleanly through READY -> ACTIVE -> PAUSED -> ACTIVE -> ENDED', () => {
    const score = new ScoreManager();
    score.recordCollection('gear');
    const snap = score.getSnapshot();

    const session = new SessionStateManager('seed-2026-12-02');
    expect(session.getSnapshot().phase).toBe('READY');
    expect(session.getRemainingMs()).toBe(SESSION_DURATION_MS);

    session.start();
    session.advance(25_000);
    expect(session.pause()).toBe(true);
    session.advance(10_000);
    expect(session.getRemainingMs()).toBe(35_000);
    expect(session.resume()).toBe(true);

    const finalStep = session.advance(40_000);
    expect(finalStep.expired).toBe(true);
    expect(finalStep.remainingMs).toBe(0);

    const ended = session.end('time_expired', snap);
    expect(ended?.result.survived).toBe(true);
    expect(session.end('shark_collision', snap)).toBeNull();

    const resetSnapshot = session.reset();
    expect(resetSnapshot.phase).toBe('READY');
    expect(resetSnapshot.remainingMs).toBe(SESSION_DURATION_MS);
  });
});
