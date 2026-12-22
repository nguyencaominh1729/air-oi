import { describe, expect, it } from 'vitest';
import {
  analyzeDarkChannelPrior,
  buildArPresets,
  buildLiveArPreset,
  buildSkySampleAssets,
  N95_PM25_ALERT_THRESHOLD,
} from '../dcpAnalyzer';

function makeSolidRgba(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = 255;
  }
  return data;
}

describe('dcpAnalyzer', () => {
  it('assigns much higher Haze Score and lower transmission to milky smog than vivid clear blue sky', () => {
    // Vivid azure sky (low R channel -> low dark channel)
    const clearImg = makeSolidRgba(64, 48, 22, 118, 215);
    // Dense milky grey-brown smog (high minimum RGB across all channels)
    const smogImg = makeSolidRgba(64, 48, 204, 198, 192);

    const clearRes = analyzeDarkChannelPrior(clearImg, 64, 48);
    const smogRes = analyzeDarkChannelPrior(smogImg, 64, 48);

    expect(clearRes.hazeScore).toBeLessThan(25);
    expect(smogRes.hazeScore).toBeGreaterThan(75);
    expect(smogRes.meanTransmission).toBeLessThan(clearRes.meanTransmission);
    expect(smogRes.estimatedAod).toBeGreaterThan(clearRes.estimatedAod);
    expect(clearRes.datasetAodAqiCorr).toBeCloseTo(0.484, 3);
    expect(smogRes.heatmapRgba.length).toBe(64 * 48 * 4);
  });

  it('builds 4 real AR presets with accurate N95 threshold alerts (> 35 ug/m3)', () => {
    const presets = buildArPresets(null);
    expect(presets).toHaveLength(4);

    const byId = Object.fromEntries(presets.map((p) => [p.id, p]));
    expect(byId['hcm-avg'].pm25).toBeCloseTo(26.33, 2);
    expect(byId['hcm-avg'].needsN95).toBe(false);

    expect(byId['hanoi-avg'].pm25).toBeCloseTo(44.8, 2);
    expect(byId['hanoi-avg'].pm25).toBeGreaterThan(N95_PM25_ALERT_THRESHOLD);
    expect(byId['hanoi-avg'].needsN95).toBe(true);

    expect(byId['haiphong-peak'].pm25).toBeCloseTo(228.02, 2);
    expect(byId['haiphong-peak'].needsN95).toBe(true);

    expect(byId['hcm-no2'].no2).toBeCloseTo(31.88, 2);
    expect(byId['hcm-no2'].mode).toBe('no2-spectrum');
  });

  it('builds a dynamic live-now AR preset from a real-time city snapshot', () => {
    const livePreset = buildLiveArPreset({
      city: 'Hanoi',
      cityNameVi: 'Hà Nội',
      source: 'live-api',
      referenceDate: '2026-12-23',
      observedLabel: 'LIVE Open-Meteo (2026-12-23 · 09:00)',
      features: {
        us_aqi: 142,
        pm2_5: 52.5,
        pm10: 71,
        carbon_monoxide: 620,
        nitrogen_dioxide: 29,
        sulphur_dioxide: 14,
        ozone: 45,
        aerosol_optical_depth: 0.61,
        uv_index: 1.1,
        aqi_lag1: 120,
        pm25_lag1: 42,
        month: 12,
      },
      featureVector: [],
      currentNow: {
        timestamp: '2026-12-23T09:00',
        hourLabel: '09:00',
        us_aqi: 158,
        pm2_5: 68.4,
        pm10: 84,
        carbon_monoxide: 710,
        nitrogen_dioxide: 33,
        sulphur_dioxide: 16,
        ozone: 40,
        aerosol_optical_depth: 0.68,
        uv_index: 1.2,
      },
    });
    expect(livePreset.id).toBe('live-now');
    expect(livePreset.pm25).toBeCloseTo(68.4, 1);
    expect(livePreset.usAqi).toBeCloseTo(158, 1);
    expect(livePreset.needsN95).toBe(true);
    expect(livePreset.label).toContain('Hà Nội');
  });

  it('resolves all 3 preloaded sky sample assets via BASE_URL for GitHub Pages /air-oi/', () => {
    const samples = buildSkySampleAssets('/air-oi/');
    expect(samples).toHaveLength(3);
    for (const s of samples) {
      expect(s.url.startsWith('/air-oi/images/sky/')).toBe(true);
    }
  });
});
