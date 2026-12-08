import { TRASH_TYPES } from '../config/trashConfig';
import type { ScoreSnapshot, TrashType } from '../contracts/playerTypes';

/**
 * Pure scoring and collection statistics tracker independent of UI/HUD.
 * Keeps plastic cleanup items (bottle + ring) distinct from metal items (can + gear).
 */
export class ScoreManager {
  multiplier = 1;
  private score = 0;
  private totalCollected = 0;
  private bottlesCollected = 0;
  private ringsCollected = 0;
  private cansCollected = 0;
  private gearsCollected = 0;
  private plasticCollected = 0;
  private totalMissed = 0;

  recordCollection(type: TrashType): {
    readonly pointsAwarded: number;
    readonly snapshot: ScoreSnapshot;
  } {
    const def = TRASH_TYPES[type];
    this.score += def.points;
    this.totalCollected += 1;

    if (type === 'bottle') {
      this.bottlesCollected += 1;
    } else if (type === 'ring') {
      this.ringsCollected += 1;
    } else if (type === 'can') {
      this.cansCollected += 1;
    } else if (type === 'gear') {
      this.gearsCollected += 1;
    }

    if (def.countsAsPlastic) {
      this.plasticCollected += 1;
    }

    return {
      pointsAwarded: def.points,
      snapshot: this.getSnapshot(),
    };
  }

  recordMiss(): ScoreSnapshot {
    this.totalMissed += 1;
    return this.getSnapshot();
  }

  reset(): ScoreSnapshot {
    this.score = 0;
    this.totalCollected = 0;
    this.bottlesCollected = 0;
    this.ringsCollected = 0;
    this.cansCollected = 0;
    this.gearsCollected = 0;
    this.plasticCollected = 0;
    this.totalMissed = 0;
    return this.getSnapshot();
  }

  getSnapshot(): ScoreSnapshot {
    return {
      score: Math.round(this.score * this.multiplier),
      totalCollected: this.totalCollected,
      bottlesCollected: this.bottlesCollected,
      ringsCollected: this.ringsCollected,
      cansCollected: this.cansCollected,
      gearsCollected: this.gearsCollected,
      plasticCollected: this.plasticCollected,
      totalMissed: this.totalMissed,
    };
  }
}
