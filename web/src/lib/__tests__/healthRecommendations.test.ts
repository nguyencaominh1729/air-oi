import { describe, expect, it } from 'vitest';
import { buildHealthRecommendations } from '../healthRecommendations';

describe('buildHealthRecommendations', () => {
  it('returns 4 safe items for Good air quality (AQI <= 50)', () => {
    const res = buildHealthRecommendations(36, 9.2, 12);
    expect(res.items).toHaveLength(4);
    expect(res.items.every((i) => i.level === 'safe')).toBe(true);
  });

  it('escalates N95 mask warning for Unhealthy Sensitive / Unhealthy AQI and appends NO2 advice when NO2 >= 25', () => {
    const res = buildHealthRecommendations(138, 52.4, 31.8);
    expect(res.items).toHaveLength(4);
    expect(res.items[0].level).toBe('warning');
    expect(res.summary).toContain('NO₂');

    const severe = buildHealthRecommendations(215, 160, 20);
    expect(severe.items.every((i) => i.level === 'danger')).toBe(true);
  });
});
