import { SeededRandom } from './SeededRandom';
import type {
  DailyChallengeConfig,
  ReefProgressSnapshot,
  TrashCollectionCounts,
  TrashKind,
} from './api';

// Pacing assumption: 50 collected items from a roughly 68-item daily spawn budget.
export const REPRESENTATIVE_GOOD_RUN_TRASH = 50;
export const PERSONAL_DAILY_TARGET = REPRESENTATIVE_GOOD_RUN_TRASH * 50;
export const DAILY_TARGET_TRASH = PERSONAL_DAILY_TARGET * 20;
export function personalMultiplier(total: number): number {
  return total >= PERSONAL_DAILY_TARGET ? 1.5 : total >= PERSONAL_DAILY_TARGET / 2 ? 1.25 : 1;
}
export const DAILY_CHALLENGE_DURATION_MS = 60_000;
export const CHALLENGE_CONFIG_VERSION = 1;

export const TRASH_POINTS_TABLE: Record<TrashKind, number> = {
  bottle: 10,
  ring: 20,
  can: 50,
  gear: 50,
};

const TRASH_SPAWN_PROFILE: ReadonlyArray<{
  readonly type: TrashKind;
  readonly spawnWeight: number;
  readonly fallSpeedMin: number;
  readonly fallSpeedMax: number;
  readonly driftSpeedMax: number;
}> = [
  { type: 'bottle', spawnWeight: 0.6, fallSpeedMin: 55, fallSpeedMax: 85, driftSpeedMax: 12 },
  { type: 'ring', spawnWeight: 0.3, fallSpeedMin: 45, fallSpeedMax: 75, driftSpeedMax: 18 },
  { type: 'can', spawnWeight: 0.05, fallSpeedMin: 90, fallSpeedMax: 125, driftSpeedMax: 6 },
  { type: 'gear', spawnWeight: 0.05, fallSpeedMin: 90, fallSpeedMax: 125, driftSpeedMax: 6 },
];

const SPAWN_MIN_INTERVAL_MS = 650;
const SPAWN_MAX_INTERVAL_MS = 1100;

export function formatUtcDateString(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidUtcDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parts = value.split('-').map((part) => Number.parseInt(part, 10));
  const year = parts[0] ?? 0;
  const month = parts[1] ?? 0;
  const day = parts[2] ?? 0;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() + 1 === month &&
    parsed.getUTCDate() === day
  );
}

export function buildDailySeed(
  challengeDate: string,
  configVersion: number = CHALLENGE_CONFIG_VERSION,
): string {
  return configVersion <= 1
    ? `octo-drop-utc-${challengeDate}`
    : `octo-drop-utc-${challengeDate}-v${configVersion}`;
}

export function buildDailyChallengeConfig(
  date: Date = new Date(),
  configVersion: number = CHALLENGE_CONFIG_VERSION,
): DailyChallengeConfig {
  const challengeDate = formatUtcDateString(date);
  return {
    challengeDate,
    seed: buildDailySeed(challengeDate, configVersion),
    configVersion,
    durationMs: DAILY_CHALLENGE_DURATION_MS,
  };
}

export function computeTrashScore(counts: TrashCollectionCounts): number {
  return (
    counts.bottlesCollected * TRASH_POINTS_TABLE.bottle +
    counts.ringsCollected * TRASH_POINTS_TABLE.ring +
    counts.cansCollected * TRASH_POINTS_TABLE.can +
    counts.gearsCollected * TRASH_POINTS_TABLE.gear
  );
}

export function computeTotalTrash(counts: TrashCollectionCounts): number {
  return (
    counts.bottlesCollected +
    counts.ringsCollected +
    counts.cansCollected +
    counts.gearsCollected
  );
}

export function computePlasticCollected(counts: TrashCollectionCounts): number {
  return counts.bottlesCollected + counts.ringsCollected;
}

export function computeReefProgress(
  challengeDate: string,
  totalTrashCleared: number,
  targetTrash: number = DAILY_TARGET_TRASH,
): ReefProgressSnapshot {
  const safeTotal = Math.max(0, Math.floor(totalTrashCleared));
  const safeTarget = Math.max(1, Math.floor(targetTrash));
  const percentRaw = Math.round((safeTotal / safeTarget) * 10000) / 100;
  const percentComplete = Math.min(100, percentRaw);
  return {
    challengeDate,
    totalTrashCleared: safeTotal,
    targetTrash: safeTarget,
    percentComplete,
    percentRaw,
    goalReached: safeTotal >= safeTarget,
  };
}

/**
 * Mirrors TrashSpawnScheduler PRNG sequence exactly on the shared RNG so the server can
 * verify how many items of each type could possibly have spawned during `elapsedMs`.
 */
export function computeDeterministicMaxSpawns(
  seed: string,
  elapsedMs: number,
): Record<TrashKind, number> {
  const counts: Record<TrashKind, number> = {
    bottle: 0,
    ring: 0,
    can: 0,
    gear: 0,
  };
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return counts;
  }

  const rng = new SeededRandom(`${seed}:trash`);
  let nextSpawnAtMs = rng.range(SPAWN_MIN_INTERVAL_MS, SPAWN_MAX_INTERVAL_MS);
  const horizonMs = Math.min(DAILY_CHALLENGE_DURATION_MS + 100, elapsedMs + 100);

  while (horizonMs >= nextSpawnAtMs) {
    const picked = rng.pickWeighted(TRASH_SPAWN_PROFILE);
    // Match exact PRNG draws in TrashSpawnScheduler.createSpawnAt: x, fallSpeed, driftSpeedX.
    rng.next();
    rng.next();
    rng.next();
    counts[picked.type] += 1;

    const interval = rng.range(SPAWN_MIN_INTERVAL_MS, SPAWN_MAX_INTERVAL_MS);
    nextSpawnAtMs += interval;
  }

  return counts;
}
