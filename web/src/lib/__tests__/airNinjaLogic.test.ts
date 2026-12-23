import { describe, expect, it } from 'vitest';
import {
  AIR_NINJA_DURATION_SEC,
  BOSS_CORE_MAX_HP,
  BOSS_DEFEAT_BONUS_SCORE,
  BOSS_ENRAGE_HP_THRESHOLD,
  buildAirNinjaSummary,
  buildNinjaStages,
  computeComboMultiplier,
  computeNormalizedSlashSpeed,
  getNinjaStageForElapsed,
  MAX_BLADE_TRAIL_POINTS,
  projectWebcamNormToCanvasPx,
  pushBladeTrailSample,
  segmentIntersectsCircle,
} from '../airNinjaLogic';

describe('airNinjaLogic', () => {
  it('maps the 35s timeline across the 3 real-data stages (0-10 HCM, 10-22 HN, 22-35 Boss HP)', () => {
    const stages = buildNinjaStages(null);
    expect(AIR_NINJA_DURATION_SEC).toBe(35);
    expect(BOSS_CORE_MAX_HP).toBe(42);
    expect(BOSS_ENRAGE_HP_THRESHOLD).toBe(21);
    expect(BOSS_DEFEAT_BONUS_SCORE).toBe(1200);

    expect(getNinjaStageForElapsed(0, stages).id).toBe('hcm');
    expect(getNinjaStageForElapsed(9.9, stages).id).toBe('hcm');
    expect(getNinjaStageForElapsed(10.0, stages).id).toBe('hanoi');
    expect(getNinjaStageForElapsed(21.9, stages).id).toBe('hanoi');
    expect(getNinjaStageForElapsed(22.0, stages).id).toBe('boss-haiphong');
    expect(getNinjaStageForElapsed(34.9, stages).id).toBe('boss-haiphong');

    expect(stages[0].hudNoteVi).toContain('26.33');
    expect(stages[0].hudNoteVi).toContain('31.88');
    expect(stages[1].hudNoteVi).toContain('311 ngày xấu — 24.03%');
    expect(stages[2].hudNoteVi).toContain('BOSS 19/05/2023 • US AQI 280.54 • PM2.5 228.02 µg/m³');
  });

  it('detects line-segment vs circle slash collisions accurately without tunneling', () => {
    // Fast slash cutting straight through center of a circle
    expect(
      segmentIntersectsCircle(
        { x: 0, y: 100 },
        { x: 300, y: 100 },
        { x: 150, y: 112 },
        20,
      ),
    ).toBe(true);

    // Parallel miss outside radius
    expect(
      segmentIntersectsCircle(
        { x: 0, y: 100 },
        { x: 300, y: 100 },
        { x: 150, y: 135 },
        20,
      ),
    ).toBe(false);

    // Segment stops short before reaching circle
    expect(
      segmentIntersectsCircle(
        { x: 0, y: 100 },
        { x: 100, y: 100 },
        { x: 150, y: 100 },
        20,
      ),
    ).toBe(false);

    // Zero-length continuous contact (stationary tracked blade touching incoming dust)
    expect(
      segmentIntersectsCircle(
        { x: 158, y: 105 },
        { x: 158, y: 105 },
        { x: 150, y: 100 },
        20,
      ),
    ).toBe(true);

    // Normalized slash speed calculation
    const speed = computeNormalizedSlashSpeed(
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      0.04,
      500,
    );
    expect(speed).toBeCloseTo(10, 4);
  });

  it('caps blade trails at 8 recent points and prunes expired samples', () => {
    let trail: Array<{ x: number; y: number; t: number }> = [];
    for (let i = 0; i < 12; i++) {
      trail = pushBladeTrailSample(trail, { x: i * 10, y: 50, t: 1000 + i * 15 });
    }
    expect(trail).toHaveLength(MAX_BLADE_TRAIL_POINTS);
    expect(trail[0].x).toBe(40);
    expect(trail[7].x).toBe(110);

    // Points older than TTL get pruned
    const afterPause = pushBladeTrailSample(trail, { x: 200, y: 50, t: 2000 });
    expect(afterPause).toHaveLength(1);
  });

  it('projects mirrored webcam coordinates to match CSS object-cover framing', () => {
    // 4:3 video (640x480) inside 16:9 canvas (1280x720): height cropped equally top/bottom
    const center = projectWebcamNormToCanvasPx(0.5, 0.5, 640, 480, 1280, 720);
    expect(center.x).toBeCloseTo(640, 2);
    expect(center.y).toBeCloseTo(360, 2);

    const top = projectWebcamNormToCanvasPx(0.5, 0, 640, 480, 1280, 720);
    // drawW=1280, drawH=960 -> offsetY = (720-960)/2 = -120
    expect(top.y).toBeCloseTo(-120, 2);
  });

  it('builds Air Ninja summary with S/A/B/C ranks, Boss status, and WHO 2021 card (15 ug/m3, 91.81%)', () => {
    expect(computeComboMultiplier(1)).toBe(1);
    expect(computeComboMultiplier(6)).toBe(2);
    expect(computeComboMultiplier(20)).toBe(3);

    const sRank = buildAirNinjaSummary({
      score: 3650,
      maxCombo: 18,
      pm25SlashedCount: 42,
      pm25DestroyedUg: 742.6,
      no2Dodged: 9,
      no2Mistakes: 0,
      healsSliced: 3,
      bossDefeated: true,
      bossHitsLanded: BOSS_CORE_MAX_HP,
      bossReached: true,
      lungHp: 88,
      survivedSec: 35,
    });
    expect(sRank.rank).toBe('S');
    expect(sRank.bossDefeated).toBe(true);
    expect(sRank.whoLimitUg).toBe(15);
    expect(sRank.whoExceedPct).toBeCloseTo(91.81, 2);
    expect(sRank.whoMessageVi).toContain('91,81%');
    expect(sRank.whoMessageVi).toContain('15 µg/m³');

    const cRank = buildAirNinjaSummary({
      score: 480,
      maxCombo: 2,
      pm25SlashedCount: 6,
      pm25DestroyedUg: 88.2,
      no2Dodged: 1,
      no2Mistakes: 4,
      healsSliced: 0,
      bossDefeated: false,
      bossHitsLanded: 0,
      bossReached: false,
      lungHp: 0,
      survivedSec: 11.3,
    });
    expect(cRank.rank).toBe('C');
  });
});
