import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AirQualityBundle } from '../../types/airQuality';
import { CITY_STAGE_POSITIONS } from '../../components/three/vietnamGeo';
import {
  buildAudioComparePresets,
  buildStoryChapters,
  buildTimelapseFrames,
  computePopulationRingRadius,
  stepChapterId,
} from '../stageStory';

const bundlePath = resolve(
  process.cwd(),
  'public/data/air_quality_bundle.json',
);
const realBundle = JSON.parse(
  readFileSync(bundlePath, 'utf-8'),
) as AirQualityBundle;

describe('stageStory (Mode 2A 5-Chapter Hologram Storytelling)', () => {
  it('builds all 5 chapters directly from real air_quality_bundle.json metrics', () => {
    const chapters = buildStoryChapters(realBundle);
    expect(chapters).toHaveLength(5);
    expect(chapters.map((c) => c.id)).toEqual([
      'overview',
      'hanoi',
      'haiphong',
      'hcmc',
      'outlook2025',
    ]);

    // Chapter 1: 3,882 days & Population Paradox (TP.HCM 14.00M -> AQI 81.56)
    const ch1 = chapters[0];
    expect(ch1.heroValue).toBe('3.882');
    expect(ch1.heroCaption).toContain('14,00M');
    expect(ch1.heroCaption).toContain('81,56');
    expect(ch1.snapshots['Ho Chi Minh City'].populationMillionsLabel).toBe(
      '14,00M',
    );
    expect(ch1.snapshots.Hanoi.populationMillionsLabel).toBe('8,05M');
    expect(ch1.snapshots.Haiphong.populationMillionsLabel).toBe('2,63M');

    // Chapter 2: Hanoi systemic baseline (118.06, 311 bad days = 24.03%, 10 Good days)
    const ch2 = chapters[1];
    expect(ch2.heroValue).toBe('118,06');
    expect(ch2.summary).toContain('311');
    expect(ch2.summary).toContain('24,03%');
    expect(ch2.summary).toContain('10 ngày Tốt');

    // Chapter 3: Haiphong extreme peak 19/05/2023 (280.54, PM2.5 228.02, 9/10 worst) + dispersion to Hanoi
    const ch3 = chapters[2];
    expect(ch3.heroValue).toBe('280,54');
    expect(ch3.heroCaption).toContain('228,02');
    expect(ch3.summary).toContain('9/10');
    expect(ch3.dispersionActive).toBe(true);
    expect(ch3.spectrumMode).toBe('dispersion');
    expect(ch3.snapshots.Haiphong.aqi).toBeCloseTo(280.54, 2);
    expect(ch3.snapshots.Hanoi.pinSubLabel).toContain('172,0');

    // Chapter 4: TP.HCM NO2 flip (31.88 ug/m3, 72.8% WHO exceedance) -> amber-red spectrum & tallest tower
    const ch4 = chapters[3];
    expect(ch4.heroValue).toBe('31,88');
    expect(ch4.heroCaption).toContain('72,8%');
    expect(ch4.spectrumMode).toBe('no2-amber-red');
    expect(ch4.snapshots['Ho Chi Minh City'].heightNorm).toBeGreaterThan(
      ch4.snapshots.Hanoi.heightNorm,
    );
    expect(ch4.snapshots.Hanoi.heightNorm).toBeGreaterThan(
      ch4.snapshots.Haiphong.heightNorm,
    );

    // Chapter 5: 2025 surge (HN 111.42 -> 129.13; HCM 73.01 -> 93.40) & Random Forest R2 = 0.84
    const ch5 = chapters[4];
    expect(ch5.heroValue).toBe('R² = 0,84');
    expect(ch5.summary).toContain('111,42');
    expect(ch5.summary).toContain('129,13');
    expect(ch5.summary).toContain('73,01');
    expect(ch5.summary).toContain('93,40');
    expect(ch5.snapshots.Hanoi.baselineHeightNorm).not.toBeNull();
    expect(ch5.snapshots.Hanoi.heightNorm).toBeGreaterThan(
      ch5.snapshots.Hanoi.baselineHeightNorm!,
    );
    expect(ch5.snapshots['Ho Chi Minh City'].heightNorm).toBeGreaterThan(
      ch5.snapshots['Ho Chi Minh City'].baselineHeightNorm!,
    );
  });

  it('scales population base rings proportionally to sqrt(population) without Hanoi/Haiphong overlap', () => {
    const cityMap = new Map(realBundle.cities.map((c) => [c.id, c]));
    const rHn = computePopulationRingRadius(cityMap.get('Hanoi')!.population);
    const rHp = computePopulationRingRadius(
      cityMap.get('Haiphong')!.population,
    );
    const rHcm = computePopulationRingRadius(
      cityMap.get('Ho Chi Minh City')!.population,
    );

    expect(rHcm).toBeGreaterThan(rHn);
    expect(rHn).toBeGreaterThan(rHp);

    // Verify area ratio matches population ratio (14.00M / 2.63M ≈ 5.33)
    const areaRatio = (rHcm * rHcm) / (rHp * rHp);
    const popRatio =
      cityMap.get('Ho Chi Minh City')!.population /
      cityMap.get('Haiphong')!.population;
    expect(areaRatio).toBeCloseTo(popRatio, 2);

    // Ensure Hanoi and Haiphong rings do not overlap on stage XZ plane
    const dx = CITY_STAGE_POSITIONS.Haiphong.x - CITY_STAGE_POSITIONS.Hanoi.x;
    const dz = CITY_STAGE_POSITIONS.Haiphong.z - CITY_STAGE_POSITIONS.Hanoi.z;
    const centerDist = Math.hypot(dx, dz);
    expect(rHn + rHp).toBeLessThan(centerDist);
  });

  it('wraps keyboard chapter stepping cleanly across all 5 chapters', () => {
    expect(stepChapterId('overview', 1)).toBe('hanoi');
    expect(stepChapterId('outlook2025', 1)).toBe('overview');
    expect(stepChapterId('overview', -1)).toBe('outlook2025');
    expect(stepChapterId('haiphong', -1)).toBe('hanoi');
  });

  it('builds the 3 quick-compare audio presets directly from bundle data', () => {
    const presets = buildAudioComparePresets(realBundle);
    expect(presets).toHaveLength(3);
    expect(presets[0].shortLabel).toBe('TP.HCM T4');
    expect(presets[0].displayAqi).toBe('67,3');
    expect(presets[1].shortLabel).toBe('Hà Nội T4');
    expect(presets[1].displayAqi).toBe('137,8');
    expect(presets[2].shortLabel).toBe('Hải Phòng Đỉnh');
    expect(presets[2].displayAqi).toBe('280,5');
  });

  it('builds chronological 43-month 3D Timelapse frames from 2022-08 to 2026-02 with 2023-05 dispersion flag', () => {
    const frames = buildTimelapseFrames(realBundle);
    expect(frames).toHaveLength(43);
    expect(frames[0].ym).toBe('2022-08');
    expect(frames[frames.length - 1].ym).toBe('2026-02');

    const may2023 = frames.find((f) => f.ym === '2023-05');
    expect(may2023).toBeDefined();
    expect(may2023?.dispersionActive).toBe(true);
    expect(may2023?.snapshots.Haiphong.aqi).toBeGreaterThan(100);
    expect(may2023?.snapshots.Hanoi.heightNorm).toBeGreaterThan(0);
    expect(may2023?.snapshots['Ho Chi Minh City'].pinMetricLabel).toContain('AQI');
  });
});
