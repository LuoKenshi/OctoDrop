import { describe, expect, it } from 'vitest';
import { PRACTICE_SHARK_TIERS } from '../game/config/modeConfig';
import { SHARK_CONFIG } from '../game/config/sharkConfig';
import type { PlayerSnapshot } from '../game/contracts/playerTypes';
import { createPracticeSeed } from '../game/core/PracticeSeed';
import { SharkSpawnScheduler } from '../game/systems/SharkSpawnScheduler';
import { TutorialStateMachine } from '../game/systems/TutorialStateMachine';

function makePlayerSnapshot(x: number, y = 196): PlayerSnapshot {
  return {
    state: 'SINKING',
    facing: 'right',
    isAlive: true,
    position: { x, y },
    velocity: { x: 0, y: 0 },
    dash: {
      isDashing: false,
      canDash: true,
      cooldownRemainingMs: 0,
      cooldownTotalMs: 1100,
      dashRemainingMs: 0,
    },
  };
}

describe('TutorialStateMachine and Practice configuration', () => {
  it('advances guided tutorial steps only after valid actions and supports forgiving shark retry', () => {
    const tutorial = new TutorialStateMachine('MOVE_HORIZONTAL', 'keyboard');

    expect(tutorial.getStep()).toBe('MOVE_HORIZONTAL');
    expect(tutorial.getPayload().instruction).toContain('A / D');

    // Stationary snapshots do not advance Step 1.
    expect(tutorial.recordPlayerSnapshot(makePlayerSnapshot(425))).toBe(false);
    expect(tutorial.recordPlayerSnapshot(makePlayerSnapshot(425))).toBe(false);
    expect(tutorial.getStep()).toBe('MOVE_HORIZONTAL');

    // Moving only right is insufficient until left movement is also demonstrated.
    expect(tutorial.recordPlayerSnapshot(makePlayerSnapshot(460))).toBe(false);
    expect(tutorial.getStep()).toBe('MOVE_HORIZONTAL');

    // Moving left >= 20px completes both directions and advances to BOOST_UPWARD.
    expect(tutorial.recordPlayerSnapshot(makePlayerSnapshot(430))).toBe(true);
    expect(tutorial.getStep()).toBe('BOOST_UPWARD');

    // Step 2 -> Step 3
    expect(tutorial.recordDash()).toBe(false);
    expect(tutorial.recordBoost()).toBe(true);
    expect(tutorial.getStep()).toBe('DASH_HORIZONTAL');

    // Step 3 -> Step 4
    expect(tutorial.recordDash()).toBe(true);
    expect(tutorial.getStep()).toBe('COLLECT_TRASH');
    expect(tutorial.getPayload().instruction).toContain('+10');
    expect(tutorial.getPayload().instruction).toContain('+20');
    expect(tutorial.getPayload().instruction).toContain('+50');

    // Step 4 -> Step 5
    expect(tutorial.recordTrashCollected()).toBe(true);
    expect(tutorial.getStep()).toBe('AVOID_SHARK');

    // Forgiving retry keeps the player at AVOID_SHARK instead of resetting to Step 1.
    tutorial.setActiveTutorialSharkId(900_001);
    expect(tutorial.recordSharkCollisionInGuidedStep()).toBe(true);
    expect(tutorial.getStep()).toBe('AVOID_SHARK');
    expect(tutorial.getRetryMessage()).not.toBeNull();

    // Despawning the newly spawned tutorial shark advances to FREE_PRACTICE.
    tutorial.setActiveTutorialSharkId(900_002);
    expect(tutorial.recordSharkDespawned(900_002)).toBe(true);
    expect(tutorial.getStep()).toBe('FREE_PRACTICE');
    expect(tutorial.isPractice()).toBe(true);
  });

  it('updates instructions cleanly for hybrid keyboard/touch input and supports skipping', () => {
    const tutorial = new TutorialStateMachine('MOVE_HORIZONTAL', 'keyboard');
    expect(tutorial.getPayload().inputModality).toBe('keyboard');
    expect(tutorial.getPayload().instruction).toContain('A / D');

    expect(tutorial.setInputModality('touch')).toBe(true);
    expect(tutorial.getPayload().inputModality).toBe('touch');
    expect(tutorial.getPayload().instruction).toContain('Left and Right arrow');

    expect(tutorial.skipToFreePractice()).toBe(true);
    expect(tutorial.getStep()).toBe('FREE_PRACTICE');
  });

  it('uses reduced practice shark frequency with no 4-tier escalation and isolated practice seeds', () => {
    const dailySeed = 'octo-drop-utc-2026-12-03';
    const practiceSeed = createPracticeSeed(1);

    expect(practiceSeed).toContain('octo-drop-practice-');
    expect(practiceSeed).not.toBe(dailySeed);

    const practiceScheduler = new SharkSpawnScheduler(
      practiceSeed,
      SHARK_CONFIG,
      PRACTICE_SHARK_TIERS,
    );
    const dailyScheduler = new SharkSpawnScheduler(dailySeed);

    const practiceSpawns = practiceScheduler.advance(120_000);
    const dailySpawns = dailyScheduler.advance(60_000);

    // Practice has ~5-8s interval (15-24 sharks over 120s), far slower than 60s daily challenge.
    expect(practiceSpawns.length).toBeGreaterThanOrEqual(12);
    expect(practiceSpawns.length).toBeLessThanOrEqual(26);
    expect(practiceSpawns).not.toEqual(dailySpawns);

    for (const spawn of practiceSpawns) {
      expect(spawn.speed).toBeGreaterThanOrEqual(120);
      expect(spawn.speed).toBeLessThanOrEqual(170);
    }
  });
});
