import { describe, expect, it } from 'vitest';
import {
  activateShield,
  BOSS_WAVE_SCHEDULE,
  buildGameSummary,
  GAME_DURATION_SEC,
  getStageForElapsed,
  SHIELD_COOLDOWN_SEC,
  SHIELD_DURATION_SEC,
  stepShieldTimers,
} from '../n95GameLogic';

describe('n95GameLogic', () => {
  it('maps the 30s timeline across the 3 real-data stages (0-9 HCM, 9-20 HN, 20-30 Boss HP)', () => {
    expect(GAME_DURATION_SEC).toBe(30);
    expect(getStageForElapsed(0).id).toBe('hcm');
    expect(getStageForElapsed(8.9).id).toBe('hcm');
    expect(getStageForElapsed(9.0).id).toBe('hanoi-2025');
    expect(getStageForElapsed(19.9).id).toBe('hanoi-2025');
    expect(getStageForElapsed(20.0).id).toBe('boss-haiphong');
    expect(getStageForElapsed(29.9).id).toBe('boss-haiphong');
  });

  it('enforces 2.5s active shield + 3.5s cooldown and allows blocking both Boss waves', () => {
    const start = { activeRemaining: 0, cooldownRemaining: 0 };
    const { next: active, activated } = activateShield(start);
    expect(activated).toBe(true);
    expect(active.activeRemaining).toBe(SHIELD_DURATION_SEC);

    // Cannot re-trigger while active
    expect(activateShield(active).activated).toBe(false);

    // Active finishes -> enters 3.5s cooldown
    const afterActive = stepShieldTimers(active, SHIELD_DURATION_SEC + 0.01);
    expect(afterActive.endedNow).toBe(true);
    expect(afterActive.next.cooldownRemaining).toBe(SHIELD_COOLDOWN_SEC);
    expect(activateShield(afterActive.next).activated).toBe(false);

    // Verify 2 boss waves are spaced >= active + cooldown so both are blockable
    expect(BOSS_WAVE_SCHEDULE).toHaveLength(2);
    const waveGap =
      BOSS_WAVE_SCHEDULE[1].impactSec - BOSS_WAVE_SCHEDULE[0].impactSec;
    expect(waveGap).toBeGreaterThanOrEqual(
      SHIELD_DURATION_SEC + SHIELD_COOLDOWN_SEC,
    );
  });

  it('produces WHO 2021 summary card metrics (15 ug/m3, 91.81% days) and S/A/B/C ranks', () => {
    const sSummary = buildGameSummary({
      score: 2650,
      perfectShields: 4,
      bossWavesBlocked: 2,
      ugBlocked: 785.4,
      healsCollected: 3,
      lungHp: 86,
      survivedSec: 30,
    });
    expect(sSummary.rank).toBe('S');
    expect(sSummary.whoLimitUg).toBe(15);
    expect(sSummary.whoExceedPct).toBeCloseTo(91.81, 2);
    expect(sSummary.whoMessageVi).toContain('91,81%');

    const cSummary = buildGameSummary({
      score: 420,
      perfectShields: 0,
      bossWavesBlocked: 0,
      ugBlocked: 0,
      healsCollected: 0,
      lungHp: 0,
      survivedSec: 12.4,
    });
    expect(cSummary.rank).toBe('C');
  });
});
