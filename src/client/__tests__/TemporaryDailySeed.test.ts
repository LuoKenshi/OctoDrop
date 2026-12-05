import { describe, expect, it } from 'vitest';
import { getTemporaryUtcDailySeed } from '../game/core/TemporaryDailySeed';

describe('TemporaryDailySeed', () => {
  it('derives a deterministic seed from the UTC calendar date regardless of time of day', () => {
    const earlyUtc = new Date('2026-12-03T00:00:01.000Z');
    const lateUtc = new Date('2026-12-03T23:59:59.999Z');
    const nextDayUtc = new Date('2026-12-04T00:00:00.000Z');

    expect(getTemporaryUtcDailySeed(earlyUtc)).toBe('octo-drop-utc-2026-12-03');
    expect(getTemporaryUtcDailySeed(lateUtc)).toBe('octo-drop-utc-2026-12-03');
    expect(getTemporaryUtcDailySeed(nextDayUtc)).toBe('octo-drop-utc-2026-12-04');
  });
});
