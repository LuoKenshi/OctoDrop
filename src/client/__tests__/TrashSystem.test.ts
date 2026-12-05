import { describe, expect, it } from 'vitest';
import { GAME_HEIGHT, SESSION_DURATION_MS } from '../game/config/constants';
import { PLAYER_COLLISION_BODY } from '../game/config/movementConfig';
import {
  TRASH_EXPIRATION_CONFIG,
  TRASH_SPAWN_CONFIG,
  TRASH_TYPES,
  TRASH_TYPE_LIST,
  getTrashExpirationCenterY,
} from '../game/config/trashConfig';
import { SeededRandom } from '../game/core/SeededRandom';
import { ScoreManager } from '../game/systems/ScoreManager';
import { doesSweptAabbOverlap } from '../game/systems/SweptCollision';
import { TrashSpawnScheduler } from '../game/systems/TrashSpawnScheduler';

describe('Trash configuration, gear collectible, and expiration bounds', () => {
  it('defines all four confirmed trash types with probabilities summing to 100%', () => {
    expect(TRASH_TYPES.bottle.points).toBe(10);
    expect(TRASH_TYPES.bottle.spawnWeight).toBe(0.6);
    expect(TRASH_TYPES.bottle.countsAsPlastic).toBe(true);

    expect(TRASH_TYPES.ring.points).toBe(20);
    expect(TRASH_TYPES.ring.spawnWeight).toBe(0.3);
    expect(TRASH_TYPES.ring.countsAsPlastic).toBe(true);

    expect(TRASH_TYPES.can.points).toBe(50);
    expect(TRASH_TYPES.can.spawnWeight).toBe(0.05);
    expect(TRASH_TYPES.can.fallSpeedMin).toBe(90);
    expect(TRASH_TYPES.can.fallSpeedMax).toBe(125);
    expect(TRASH_TYPES.can.countsAsPlastic).toBe(false);

    expect(TRASH_TYPES.gear.points).toBe(50);
    expect(TRASH_TYPES.gear.spawnWeight).toBe(0.05);
    expect(TRASH_TYPES.gear.fallSpeedMin).toBe(90);
    expect(TRASH_TYPES.gear.fallSpeedMax).toBe(125);
    expect(TRASH_TYPES.gear.countsAsPlastic).toBe(false);

    const totalWeight = TRASH_TYPE_LIST.reduce(
      (sum, item) => sum + item.spawnWeight,
      0,
    );
    expect(totalWeight).toBeCloseTo(1.0);

    expect(TRASH_SPAWN_CONFIG.minIntervalMs).toBe(650);
    expect(TRASH_SPAWN_CONFIG.maxIntervalMs).toBe(1100);
    expect(TRASH_EXPIRATION_CONFIG.baseCutoffCenterY).toBeLessThanOrEqual(310);
  });

  it('calculates trash expiration strictly above a stationary seabed player for every type', () => {
    const restingPlayerTopY = GAME_HEIGHT - PLAYER_COLLISION_BODY.height;

    for (const def of TRASH_TYPE_LIST) {
      const expirationCenterY = getTrashExpirationCenterY(def.type);
      const itemBottomAtExpiration =
        expirationCenterY + def.collisionHeight / 2;
      expect(itemBottomAtExpiration).toBeLessThan(restingPlayerTopY);
    }
  });

  it('reproduces identical 60-second schedules for identical seeds including gears', () => {
    const schedulerA = new TrashSpawnScheduler('daily-2026-12-02');
    const schedulerB = new TrashSpawnScheduler('daily-2026-12-02');

    const spawnsA = [];
    const spawnsB = [];

    for (let i = 0; i < 3600; i += 1) {
      spawnsA.push(...schedulerA.advance(1000 / 60));
    }
    for (let i = 0; i < 600; i += 1) {
      spawnsB.push(...schedulerB.advance(100));
    }

    expect(schedulerA.getSimulationTimeMs()).toBeCloseTo(
      SESSION_DURATION_MS,
      1,
    );
    expect(spawnsA.length).toBeGreaterThan(50);
    expect(spawnsA).toEqual(spawnsB);

    schedulerA.reset('daily-2026-12-02');
    const afterReset = [];
    for (let i = 0; i < 600; i += 1) {
      afterReset.push(...schedulerA.advance(100));
    }
    expect(afterReset).toEqual(spawnsB);
  });

  it('produces different spawn sequences for different seeds and spawns all four trash types', () => {
    const schedulerA = new TrashSpawnScheduler('seed-alpha');
    const schedulerB = new TrashSpawnScheduler('seed-beta');

    const spawnsA = [];
    const spawnsB = [];
    for (let i = 0; i < 1800; i += 1) {
      spawnsA.push(...schedulerA.advance(100));
      spawnsB.push(...schedulerB.advance(100));
    }

    expect(spawnsA).not.toEqual(spawnsB);

    const typesSeen = new Set(spawnsA.map((item) => item.type));
    expect(typesSeen.has('bottle')).toBe(true);
    expect(typesSeen.has('ring')).toBe(true);
    expect(typesSeen.has('can')).toBe(true);
    expect(typesSeen.has('gear')).toBe(true);

    const rng = new SeededRandom('check');
    for (let i = 0; i < 20; i += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('ScoreManager', () => {
  it('tracks gears separately, awards 50 pts without incrementing plastic count, and resets cleanly', () => {
    const score = new ScoreManager();

    score.recordCollection('bottle');
    score.recordCollection('ring');
    score.recordCollection('can');
    score.recordCollection('gear');
    score.recordMiss();

    expect(score.getSnapshot()).toEqual({
      score: 130,
      totalCollected: 4,
      bottlesCollected: 1,
      ringsCollected: 1,
      cansCollected: 1,
      gearsCollected: 1,
      plasticCollected: 2,
      totalMissed: 1,
    });

    expect(score.reset()).toEqual({
      score: 0,
      totalCollected: 0,
      bottlesCollected: 0,
      ringsCollected: 0,
      cansCollected: 0,
      gearsCollected: 0,
      plasticCollected: 0,
      totalMissed: 0,
    });
  });
});

describe('SweptCollision', () => {
  it('detects fast horizontal dash sweeps without tunneling through gears or other trash', () => {
    expect(
      doesSweptAabbOverlap(100, 180, 300, 180, 26, 24, 200, 180, 18, 19),
    ).toBe(true);

    expect(
      doesSweptAabbOverlap(100, 180, 300, 180, 26, 24, 200, 240, 18, 19),
    ).toBe(false);
  });
});
