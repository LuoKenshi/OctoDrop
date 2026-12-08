import { describe, it, expect } from 'vitest';
import { computeDeterministicMaxSpawns } from '../../shared/challenge';
describe('daily pacing', () => {
 it('measures the collectible budget over thirty challenge seeds', () => {
 const totals = Array.from({length:30}, (_,i) => Object.values(computeDeterministicMaxSpawns('octo-drop-utc-2026-12-'+String(i+1).padStart(2,'0'),60000)).reduce((a,b)=>a+b,0));
 expect(Math.min(...totals)).toBeGreaterThanOrEqual(60);
 expect(Math.max(...totals)).toBeLessThan(80);
 });
});
