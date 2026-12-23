import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AirQualityBundle, RfModel } from '../../types/airQuality';
import {
  buildDataUrl,
  clearDataCache,
  getCachedRfModel,
  loadAirQualityBundle,
  loadRfModel,
} from '../dataLoader';

const mockBundle = {
  meta: { total_records: 3882 },
} as unknown as AirQualityBundle;

const mockRf = {
  model_type: 'RandomForestRegressor',
  n_estimators: 150,
  features: [],
  trees: [],
} as unknown as RfModel;

describe('buildDataUrl', () => {
  it('joins BASE_URL with relative data paths cleanly with or without trailing slash', () => {
    expect(buildDataUrl('data/air_quality_bundle.json', '/air-oi/')).toBe(
      '/air-oi/data/air_quality_bundle.json',
    );
    expect(buildDataUrl('data/rf_model.json', '/air-oi')).toBe(
      '/air-oi/data/rf_model.json',
    );
    expect(buildDataUrl('/data/rf_model.json', '/air-oi/')).toBe(
      '/air-oi/data/rf_model.json',
    );
  });
});

describe('dataLoader caching and lazy loading', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    clearDataCache();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('caches loadAirQualityBundle and deduplicates concurrent requests without loading rf_model', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(mockBundle), { status: 200 }),
    );

    const [first, second] = await Promise.all([
      loadAirQualityBundle(),
      loadAirQualityBundle(),
    ]);
    const third = await loadAirQualityBundle();

    expect(first.meta.total_records).toBe(3882);
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(
      /data\/air_quality_bundle\.json$/,
    );
  });

  it('clears cached promise on fetch failure so retry succeeds', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('Server Error', { status: 500 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify(mockBundle), { status: 200 }),
      );

    await expect(loadAirQualityBundle()).rejects.toThrow(/500/);

    const recovered = await loadAirQualityBundle();
    expect(recovered.meta.total_records).toBe(3882);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('lazy-loads and caches rf_model.json only when loadRfModel is invoked', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(mockRf), { status: 200 }),
    );

    expect(getCachedRfModel()).toBeNull();
    const first = await loadRfModel();
    const second = await loadRfModel();

    expect(first.n_estimators).toBe(150);
    expect(second).toBe(first);
    expect(getCachedRfModel()).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(
      /data\/rf_model\.json$/,
    );

    clearDataCache();
    expect(getCachedRfModel()).toBeNull();
  });
});
