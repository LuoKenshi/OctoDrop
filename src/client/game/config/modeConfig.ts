import type {
  GameplayMode,
  TutorialSubMode,
} from '../contracts/playerTypes';
import { SESSION_DURATION_MS } from './constants';
import { SHARK_DIFFICULTY_TIERS, type DifficultyTier } from './sharkConfig';

export interface ModeRuntimeConfig {
  readonly mode: GameplayMode;
  readonly defaultTutorialSubMode: TutorialSubMode | null;
  readonly durationMs: number | null;
  readonly hasTimeLimit: boolean;
  readonly scoreSubmissionEligible: boolean;
  readonly consumesDailyAttempt: boolean;
  readonly allowPlayerRestart: boolean;
  readonly allowEndRetry: boolean;
  readonly sharkTiers: readonly DifficultyTier[];
}

/**
 * Practice mode uses a single gentle tier (5-8s interval, 120-170 px/s,
 * primarily straight swimmers, no 4-tier escalation).
 */
export const PRACTICE_SHARK_TIERS: readonly DifficultyTier[] = [
  {
    name: 'Practice',
    minElapsedMs: 0,
    maxElapsedMs: Number.POSITIVE_INFINITY,
    speedMin: 120,
    speedMax: 170,
    minIntervalMs: 5000,
    maxIntervalMs: 8000,
    patternWeights: [
      { pattern: 'STRAIGHT', weight: 0.7 },
      { pattern: 'SEABED_PATROL', weight: 0.15 },
      { pattern: 'WAVE_SWIMMER', weight: 0.15 },
    ],
    seabedPatrolMaxGapMs: null,
  },
];

export const DAILY_CHALLENGE_MODE_CONFIG: ModeRuntimeConfig = {
  mode: 'DAILY_CHALLENGE',
  defaultTutorialSubMode: null,
  durationMs: SESSION_DURATION_MS,
  hasTimeLimit: true,
  scoreSubmissionEligible: true,
  consumesDailyAttempt: false,
  allowPlayerRestart: false,
  allowEndRetry: true,
  sharkTiers: SHARK_DIFFICULTY_TIERS,
};

export const TUTORIAL_MODE_CONFIG: ModeRuntimeConfig = {
  mode: 'TUTORIAL',
  defaultTutorialSubMode: 'GUIDED',
  durationMs: null,
  hasTimeLimit: false,
  scoreSubmissionEligible: false,
  consumesDailyAttempt: false,
  allowPlayerRestart: false,
  allowEndRetry: true,
  sharkTiers: PRACTICE_SHARK_TIERS,
};

export function getModeConfig(mode: GameplayMode): ModeRuntimeConfig {
  return mode === 'TUTORIAL'
    ? TUTORIAL_MODE_CONFIG
    : DAILY_CHALLENGE_MODE_CONFIG;
}
