import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AirQualityBundle, RfModel } from '../../types/airQuality';
import { predictRandomForest } from '../mlEngine';
import {
  buildFeatureVector,
  buildMlPresets,
  buildOpenMeteoUrl,
  extractLiveNumericFeatures,
  extractOfflineFallbackSnapshots,
  fetchOpenMeteoLiveFeed,
  parseOpenMeteoCityPayload,
  sanitizeFeatureInput,
  type OpenMeteoHourlyPayload,
} from '../openMeteoLive';

const bundle = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'public/data/air_quality_bundle.json'),
    'utf-8',
  ),
) as AirQualityBundle;

const rfModel = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/data/rf_model.json'), 'utf-8'),
) as RfModel;

describe('buildMlPresets', () => {
  it('constructs the 3 required real-data presets matching bundle records and real RF predictions', () => {
    const presets = buildMlPresets(bundle);
    expect(presets.map((p) => p.label)).toEqual([
      'Ngày sạch TP.HCM',
      'Ngày điển hình Hà Nội',
      'Cú sốc Hải Phòng 19/05/2023',
    ]);

    const cleanHcmc = presets[0];
    expect(cleanHcmc.city).toBe('Ho Chi Minh City');
    expect(cleanHcmc.values.pm2_5).toBeLessThan(15);
    const cleanPred = predictRandomForest(
      rfModel,
      buildFeatureVector(bundle.ml.features, cleanHcmc.city, cleanHcmc.values),
    );
    expect(cleanPred).toBeLessThanOrEqual(55);

    const hpShock = presets[2];
    expect(hpShock.city).toBe('Haiphong');
    expect(hpShock.values.us_aqi).toBeCloseTo(280.5, 1);
    expect(hpShock.values.pm2_5).toBeCloseTo(228.0, 1);
    const shockPred = predictRandomForest(
      rfModel,
      buildFeatureVector(bundle.ml.features, hpShock.city, hpShock.values),
    );
    expect(shockPred).toBeGreaterThan(200);
  });
});

describe('Open-Meteo LIVE parsing & offline fallback (2026-02-18)', () => {
  it('builds Open-Meteo Air Quality URL with past_days=1 and Asia/Ho_Chi_Minh timezone', () => {
    const url = buildOpenMeteoUrl(21.0245, 105.8412);
    expect(url).toContain('https://air-quality-api.open-meteo.com/v1/air-quality');
    expect(url).toContain('latitude=21.0245');
    expect(url).toContain('longitude=105.8412');
    expect(url).toContain('past_days=1');
    expect(url).toContain('timezone=Asia%2FHo_Chi_Minh');
  });

  it('parses 2-day hourly Open-Meteo response into today means + yesterday lag1 and runs predictRandomForest', () => {
    const mockPayload: OpenMeteoHourlyPayload = {
      hourly: {
        time: [
          '2026-05-01T00:00',
          '2026-05-01T12:00',
          '2026-05-02T00:00',
          '2026-05-02T12:00',
        ],
        us_aqi: [90, 110, 120, 140],
        pm2_5: [30, 50, 45, 55],
        pm10: [40, 60, 55, 65],
        carbon_monoxide: [500, 600, 700, 800],
        nitrogen_dioxide: [20, 30, 22, 28],
        sulphur_dioxide: [12, 16, 15, 25],
        ozone: [50, 70, 60, 80],
        aerosol_optical_depth: [0.4, 0.6, 0.5, 0.7],
        uv_index: [0.5, 1.5, 0.6, 1.4],
      },
    };

    const snap = parseOpenMeteoCityPayload(bundle, 'Hanoi', mockPayload);
    expect(snap).not.toBeNull();
    expect(snap?.source).toBe('live-api');
    expect(snap?.referenceDate).toBe('2026-05-02');
    expect(snap?.features.us_aqi).toBe(130);
    expect(snap?.features.aqi_lag1).toBe(100);
    expect(snap?.features.pm2_5).toBe(50);
    expect(snap?.features.pm25_lag1).toBe(40);
    expect(snap?.features.month).toBe(5);
    expect(snap?.featureVector).toHaveLength(bundle.ml.features.length);

    const pred = predictRandomForest(rfModel, snap!.featureVector);
    expect(Number.isFinite(pred)).toBe(true);
    expect(pred).toBeGreaterThan(20);
  });

  it('extracts offline fallback snapshots from last bundle day 2026-02-18 for all 3 cities', () => {
    const snapshots = extractOfflineFallbackSnapshots(bundle);
    expect(snapshots).toHaveLength(3);

    for (const snap of snapshots) {
      expect(snap.source).toBe('offline-fallback');
      expect(snap.referenceDate).toBe('2026-02-18');
      expect(snap.featureVector).toHaveLength(15);
      const pred = predictRandomForest(rfModel, snap.featureVector);
      expect(pred).toBeGreaterThan(0);
    }

    const hanoi = snapshots.find((s) => s.city === 'Hanoi');
    expect(hanoi?.features.us_aqi).toBeCloseTo(97.6, 1);
    expect(hanoi?.features.aqi_lag1).toBeCloseTo(116.6, 1);
    expect(predictRandomForest(rfModel, hanoi!.featureVector)).toBe(149.28);
  });

  it('automatically falls back to 2026-02-18 bundle data when network fails', async () => {
    const failingFetch = vi.fn<typeof fetch>().mockRejectedValue(
      new TypeError('Failed to fetch'),
    );

    const result = await fetchOpenMeteoLiveFeed(bundle, {
      fetchImpl: failingFetch,
    });

    expect(result.source).toBe('offline-fallback');
    expect(result.fallbackReason).toContain('Failed to fetch');
    expect(result.snapshots).toHaveLength(3);
    expect(result.snapshots.every((s) => s.referenceDate === '2026-02-18')).toBe(
      true,
    );
  });

  it('short-circuits to offline-fallback without firing fetch when navigator.onLine is false', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    vi.stubGlobal('navigator', { onLine: false });
    try {
      const result = await fetchOpenMeteoLiveFeed(bundle);
      expect(result.source).toBe('offline-fallback');
      expect(result.fallbackReason).toContain('Offline');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.snapshots).toHaveLength(3);
    } finally {
      vi.unstubAllGlobals();
      fetchSpy.mockRestore();
    }
  });

  it('extracts 12 live ML features for AI Lab 3D and falls back cleanly when liveFeed is null', () => {
    const fallback = extractLiveNumericFeatures(bundle, 'Hanoi', null);
    expect(fallback.isLiveApi).toBe(false);
    expect(fallback.referenceDate).toBe(bundle.meta.date_end);
    expect(fallback.features.pm2_5).toBeGreaterThan(0);
    expect(fallback.features.aqi_lag1).toBeGreaterThan(0);

    const mockLiveSnap = extractOfflineFallbackSnapshots(bundle)[0];
    const live = extractLiveNumericFeatures(bundle, 'Hanoi', {
      source: 'live-api',
      fetchedAtIso: '2026-12-23T11:00:00Z',
      snapshots: [
        {
          ...mockLiveSnap,
          source: 'live-api',
          referenceDate: '2026-12-23',
          features: { ...mockLiveSnap.features, pm2_5: 63.4, us_aqi: 155 },
        },
      ],
    });
    expect(live.isLiveApi).toBe(true);
    expect(live.features.pm2_5).toBe(63.4);
    expect(live.features.us_aqi).toBe(155);
  });

  it('sanitizes manually entered real-world sensor values safely', () => {
    expect(sanitizeFeatureInput('pm2_5', -10)).toBe(0);
    expect(sanitizeFeatureInput('pm2_5', 63.4)).toBe(63.4);
    expect(sanitizeFeatureInput('us_aqi', 999)).toBe(500);
    expect(sanitizeFeatureInput('month', 15.6)).toBe(12);
    expect(sanitizeFeatureInput('month', Number.NaN)).toBe(1);
  });
});
