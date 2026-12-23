import type {
  AirQualityBundle,
  CityId,
  CityIndex,
  DailyRecord,
  MlFeatureName,
  MlNumericFeatureName,
} from '../types/airQuality';

export type NumericFeatureMap = Record<MlNumericFeatureName, number>;

export interface MlPresetScenario {
  id: 'clean-hcmc' | 'typical-hanoi' | 'haiphong-shock';
  label: string;
  badge: string;
  description: string;
  sourceDateLabel: string;
  city: CityId;
  values: NumericFeatureMap;
}

export interface LiveCurrentNow {
  timestamp: string;
  hourLabel: string;
  us_aqi: number;
  pm2_5: number;
  pm10: number;
  carbon_monoxide: number;
  nitrogen_dioxide: number;
  sulphur_dioxide: number;
  ozone: number;
  aerosol_optical_depth: number;
  uv_index: number;
}

export interface LiveCitySnapshot {
  city: CityId;
  cityNameVi: string;
  source: 'live-api' | 'offline-fallback';
  referenceDate: string;
  observedLabel: string;
  features: NumericFeatureMap;
  featureVector: number[];
  /** Hour-exact reading closest to current Vietnam time (falls back to daily mean when unavailable) */
  currentNow?: LiveCurrentNow;
}

export interface LiveFeedResult {
  source: 'live-api' | 'offline-fallback';
  fetchedAtIso: string;
  fallbackReason?: string;
  snapshots: LiveCitySnapshot[];
}

export interface OpenMeteoHourlyPayload {
  hourly?: {
    time?: string[];
    us_aqi?: Array<number | null>;
    pm2_5?: Array<number | null>;
    pm10?: Array<number | null>;
    carbon_monoxide?: Array<number | null>;
    nitrogen_dioxide?: Array<number | null>;
    sulphur_dioxide?: Array<number | null>;
    ozone?: Array<number | null>;
    aerosol_optical_depth?: Array<number | null>;
    uv_index?: Array<number | null>;
  };
}

const CITY_ID_TO_INDEX: Record<CityId, CityIndex> = {
  Hanoi: 0,
  Haiphong: 1,
  'Ho Chi Minh City': 2,
};

const OPEN_METEO_ENDPOINT = 'https://air-quality-api.open-meteo.com/v1/air-quality';

const OPEN_METEO_HOURLY_VARS = [
  'us_aqi',
  'pm2_5',
  'pm10',
  'carbon_monoxide',
  'nitrogen_dioxide',
  'sulphur_dioxide',
  'ozone',
  'aerosol_optical_depth',
  'uv_index',
].join(',');

export function buildFeatureVector(
  features: readonly MlFeatureName[],
  city: CityId,
  values: NumericFeatureMap,
): number[] {
  return features.map((feat) => {
    if (feat === 'city_name_Hanoi') return city === 'Hanoi' ? 1 : 0;
    if (feat === 'city_name_Haiphong') return city === 'Haiphong' ? 1 : 0;
    if (feat === 'city_name_Ho Chi Minh City') {
      return city === 'Ho Chi Minh City' ? 1 : 0;
    }
    return values[feat];
  });
}

export function defaultNumericFeatures(
  bundle: AirQualityBundle,
  city: CityId,
): NumericFeatureMap {
  const stats = bundle.ml.feature_stats[city];
  return {
    us_aqi: Number(stats.us_aqi.mean.toFixed(1)),
    pm2_5: Number(stats.pm2_5.mean.toFixed(1)),
    pm10: Number(stats.pm10.mean.toFixed(1)),
    carbon_monoxide: Number(stats.carbon_monoxide.mean.toFixed(1)),
    nitrogen_dioxide: Number(stats.nitrogen_dioxide.mean.toFixed(1)),
    sulphur_dioxide: Number(stats.sulphur_dioxide.mean.toFixed(1)),
    ozone: Number(stats.ozone.mean.toFixed(1)),
    aerosol_optical_depth: Number(stats.aerosol_optical_depth.mean.toFixed(2)),
    uv_index: Number(stats.uv_index.mean.toFixed(2)),
    aqi_lag1: Number(stats.aqi_lag1.mean.toFixed(1)),
    pm25_lag1: Number(stats.pm25_lag1.mean.toFixed(1)),
    month: Math.round(stats.month.mean),
  };
}

function findDailyWithLag(
  daily: readonly DailyRecord[],
  city: CityId,
  targetDate: string,
): { day: DailyRecord; prev: DailyRecord } | null {
  const cityIdx = CITY_ID_TO_INDEX[city];
  const cityRows = daily
    .filter((row) => row.c === cityIdx)
    .sort((a, b) => a.d.localeCompare(b.d));

  if (cityRows.length === 0) return null;

  const idx = cityRows.findIndex((row) => row.d === targetDate);
  const resolvedIdx = idx >= 0 ? idx : cityRows.length - 1;
  const day = cityRows[resolvedIdx];
  const prev = resolvedIdx > 0 ? cityRows[resolvedIdx - 1] : day;
  return { day, prev };
}

function numericFromDailyPair(
  day: DailyRecord,
  prev: DailyRecord,
): NumericFeatureMap {
  const parsedMonth = Number(day.d.slice(5, 7));
  return {
    us_aqi: Number(day.aqi.toFixed(1)),
    pm2_5: Number(day.pm25.toFixed(1)),
    pm10: Number(day.pm10.toFixed(1)),
    carbon_monoxide: Number(day.co.toFixed(1)),
    nitrogen_dioxide: Number(day.no2.toFixed(1)),
    sulphur_dioxide: Number(day.so2.toFixed(1)),
    ozone: Number(day.o3.toFixed(1)),
    aerosol_optical_depth: Number(day.aod.toFixed(2)),
    uv_index: Number(day.uv.toFixed(2)),
    aqi_lag1: Number(prev.aqi.toFixed(1)),
    pm25_lag1: Number(prev.pm25.toFixed(1)),
    month: Number.isFinite(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12 ? parsedMonth : 1,
  };
}

export function buildMlPresets(bundle: AirQualityBundle): MlPresetScenario[] {
  const cleanHcmcPair = findDailyWithLag(
    bundle.daily,
    'Ho Chi Minh City',
    '2024-04-21',
  );
  const hpShockPair = findDailyWithLag(bundle.daily, 'Haiphong', '2023-05-19');

  const hcmcValues = cleanHcmcPair
    ? numericFromDailyPair(cleanHcmcPair.day, cleanHcmcPair.prev)
    : defaultNumericFeatures(bundle, 'Ho Chi Minh City');

  const typicalHanoiValues = defaultNumericFeatures(bundle, 'Hanoi');

  const hpShockValues = hpShockPair
    ? numericFromDailyPair(hpShockPair.day, hpShockPair.prev)
    : defaultNumericFeatures(bundle, 'Haiphong');

  return [
    {
      id: 'clean-hcmc',
      label: 'Ngày sạch TP.HCM',
      badge: 'Tốt · PM2.5 < WHO',
      description:
        'Ghi nhận thực tế 21/04/2024 tại TP.HCM (PM2.5 9,8 µg/m³, US AQI 38,5).',
      sourceDateLabel: cleanHcmcPair?.day.d ?? '2024-04-21',
      city: 'Ho Chi Minh City',
      values: hcmcValues,
    },
    {
      id: 'typical-hanoi',
      label: 'Ngày điển hình Hà Nội',
      badge: 'Nền ô nhiễm TB',
      description:
        'Trung bình đặc trưng tập huấn luyện Hà Nội (PM2.5 43,4 µg/m³, US AQI 116,0).',
      sourceDateLabel: 'Trung bình Hà Nội',
      city: 'Hanoi',
      values: typicalHanoiValues,
    },
    {
      id: 'haiphong-shock',
      label: 'Cú sốc Hải Phòng 19/05/2023',
      badge: 'Kỷ lục AQI 280,5',
      description:
        'Ngày đỉnh cực đoan lịch sử (PM2.5 228,0 µg/m³, PM10 330,0 µg/m³; thực tế 20/05 đạt 223,2).',
      sourceDateLabel: hpShockPair?.day.d ?? '2023-05-19',
      city: 'Haiphong',
      values: hpShockValues,
    },
  ];
}

export function buildOpenMeteoUrl(latitude: number, longitude: number): string {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    hourly: OPEN_METEO_HOURLY_VARS,
    past_days: '1',
    forecast_days: '1',
    timezone: 'Asia/Ho_Chi_Minh',
  });
  return `${OPEN_METEO_ENDPOINT}?${params.toString()}`;
}

function meanOfValid(values: ReadonlyArray<number | null> | undefined): number | null {
  if (!values || values.length === 0) return null;
  let sum = 0;
  let count = 0;
  for (const val of values) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      sum += val;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

export function parseOpenMeteoCityPayload(
  bundle: AirQualityBundle,
  city: CityId,
  payload: OpenMeteoHourlyPayload,
): LiveCitySnapshot | null {
  const hourly = payload.hourly;
  if (!hourly || !Array.isArray(hourly.time) || hourly.time.length === 0) {
    return null;
  }

  // Group indices by YYYY-MM-DD (past_days=1 + forecast_days=1 yields yesterday & today)
  const indicesByDate = new Map<string, number[]>();
  hourly.time.forEach((timestamp, idx) => {
    const dayKey = timestamp.slice(0, 10);
    const list = indicesByDate.get(dayKey);
    if (list) {
      list.push(idx);
    } else {
      indicesByDate.set(dayKey, [idx]);
    }
  });

  const sortedDates = Array.from(indicesByDate.keys()).sort();
  if (sortedDates.length === 0) return null;

  const todayKey = sortedDates[sortedDates.length - 1];
  const yesterdayKey =
    sortedDates.length >= 2 ? sortedDates[sortedDates.length - 2] : todayKey;

  const todayIndices = indicesByDate.get(todayKey) ?? [];
  const yesterdayIndices = indicesByDate.get(yesterdayKey) ?? todayIndices;

  const sliceMean = (
    arr: ReadonlyArray<number | null> | undefined,
    indices: readonly number[],
  ): number | null => {
    if (!arr) return null;
    const picked = indices.map((i) => arr[i] ?? null);
    return meanOfValid(picked);
  };

  const usAqi = sliceMean(hourly.us_aqi, todayIndices);
  const pm25 = sliceMean(hourly.pm2_5, todayIndices);
  const pm10 = sliceMean(hourly.pm10, todayIndices);

  if (usAqi === null || pm25 === null || pm10 === null) {
    return null;
  }

  const fallbackMeans = defaultNumericFeatures(bundle, city);
  const aqiLag1 = sliceMean(hourly.us_aqi, yesterdayIndices) ?? usAqi;
  const pm25Lag1 = sliceMean(hourly.pm2_5, yesterdayIndices) ?? pm25;
  const parsedMonth = Number(todayKey.slice(5, 7));

  const features: NumericFeatureMap = {
    us_aqi: Number(usAqi.toFixed(1)),
    pm2_5: Number(pm25.toFixed(1)),
    pm10: Number(pm10.toFixed(1)),
    carbon_monoxide: Number(
      (
        sliceMean(hourly.carbon_monoxide, todayIndices) ??
        fallbackMeans.carbon_monoxide
      ).toFixed(1),
    ),
    nitrogen_dioxide: Number(
      (
        sliceMean(hourly.nitrogen_dioxide, todayIndices) ??
        fallbackMeans.nitrogen_dioxide
      ).toFixed(1),
    ),
    sulphur_dioxide: Number(
      (
        sliceMean(hourly.sulphur_dioxide, todayIndices) ??
        fallbackMeans.sulphur_dioxide
      ).toFixed(1),
    ),
    ozone: Number(
      (sliceMean(hourly.ozone, todayIndices) ?? fallbackMeans.ozone).toFixed(1),
    ),
    aerosol_optical_depth: Number(
      (
        sliceMean(hourly.aerosol_optical_depth, todayIndices) ??
        fallbackMeans.aerosol_optical_depth
      ).toFixed(2),
    ),
    uv_index: Number(
      (
        sliceMean(hourly.uv_index, todayIndices) ?? fallbackMeans.uv_index
      ).toFixed(2),
    ),
    aqi_lag1: Number(aqiLag1.toFixed(1)),
    pm25_lag1: Number(pm25Lag1.toFixed(1)),
    month:
      Number.isFinite(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
        ? parsedMonth
        : fallbackMeans.month,
  };

  const citySummary = bundle.cities.find((c) => c.id === city);

  // Pick the latest valid hourly observation <= current Vietnam local time (UTC+7)
  const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const vnIsoHour = `${vnNow.toISOString().slice(0, 13)}:00`;
  let nowIdx = todayIndices[todayIndices.length - 1] ?? 0;
  for (let k = todayIndices.length - 1; k >= 0; k--) {
    const idx = todayIndices[k];
    const ts = hourly.time[idx];
    const aqiVal = hourly.us_aqi?.[idx];
    const pmVal = hourly.pm2_5?.[idx];
    if (
      ts &&
      typeof aqiVal === 'number' &&
      Number.isFinite(aqiVal) &&
      typeof pmVal === 'number' &&
      Number.isFinite(pmVal)
    ) {
      if (ts <= vnIsoHour) {
        nowIdx = idx;
        break;
      }
      nowIdx = idx;
    }
  }

  const pickAt = (
    arr: ReadonlyArray<number | null> | undefined,
    fallback: number,
    digits: number,
  ): number => {
    const v = arr?.[nowIdx];
    const resolved =
      typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    return Number(resolved.toFixed(digits));
  };

  const nowTs = hourly.time[nowIdx] ?? `${todayKey}T12:00`;
  const currentNow: LiveCurrentNow = {
    timestamp: nowTs,
    hourLabel: nowTs.length >= 16 ? nowTs.slice(11, 16) : 'Hiện tại',
    us_aqi: pickAt(hourly.us_aqi, features.us_aqi, 1),
    pm2_5: pickAt(hourly.pm2_5, features.pm2_5, 1),
    pm10: pickAt(hourly.pm10, features.pm10, 1),
    carbon_monoxide: pickAt(hourly.carbon_monoxide, features.carbon_monoxide, 1),
    nitrogen_dioxide: pickAt(hourly.nitrogen_dioxide, features.nitrogen_dioxide, 1),
    sulphur_dioxide: pickAt(hourly.sulphur_dioxide, features.sulphur_dioxide, 1),
    ozone: pickAt(hourly.ozone, features.ozone, 1),
    aerosol_optical_depth: pickAt(
      hourly.aerosol_optical_depth,
      features.aerosol_optical_depth,
      2,
    ),
    uv_index: pickAt(hourly.uv_index, features.uv_index, 2),
  };

  return {
    city,
    cityNameVi: citySummary?.name_vi ?? city,
    source: 'live-api',
    referenceDate: todayKey,
    observedLabel: `LIVE Open-Meteo (${todayKey} · ${currentNow.hourLabel})`,
    features,
    featureVector: buildFeatureVector(bundle.ml.features, city, features),
    currentNow,
  };
}

export function extractOfflineFallbackSnapshots(
  bundle: AirQualityBundle,
): LiveCitySnapshot[] {
  const lastDate = bundle.meta.date_end; // 2026-02-18

  return bundle.cities.map((citySummary) => {
    const pair = findDailyWithLag(bundle.daily, citySummary.id, lastDate);
    const features = pair
      ? numericFromDailyPair(pair.day, pair.prev)
      : defaultNumericFeatures(bundle, citySummary.id);
    const refDate = pair?.day.d ?? lastDate;

    return {
      city: citySummary.id,
      cityNameVi: citySummary.name_vi,
      source: 'offline-fallback',
      referenceDate: refDate,
      observedLabel: `Ngày cuối bundle (${refDate})`,
      features,
      featureVector: buildFeatureVector(
        bundle.ml.features,
        citySummary.id,
        features,
      ),
      currentNow: {
        timestamp: `${refDate}T12:00`,
        hourLabel: refDate,
        us_aqi: features.us_aqi,
        pm2_5: features.pm2_5,
        pm10: features.pm10,
        carbon_monoxide: features.carbon_monoxide,
        nitrogen_dioxide: features.nitrogen_dioxide,
        sulphur_dioxide: features.sulphur_dioxide,
        ozone: features.ozone,
        aerosol_optical_depth: features.aerosol_optical_depth,
        uv_index: features.uv_index,
      },
    };
  });
}

export async function fetchOpenMeteoLiveFeed(
  bundle: AirQualityBundle,
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<LiveFeedResult> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const fetchFn = options.fetchImpl ?? fetch;
  const nowIso = new Date().toISOString();

  // Short-circuit cleanly when browser is offline (avoids red net::ERR_INTERNET_DISCONNECTED console spam)
  if (
    !options.fetchImpl &&
    typeof navigator !== 'undefined' &&
    navigator.onLine === false
  ) {
    return {
      source: 'offline-fallback',
      fetchedAtIso: nowIso,
      fallbackReason:
        'Trình duyệt đang ngoại tuyến (Offline) — tự động dùng dữ liệu ngày cuối trong bundle.',
      snapshots: extractOfflineFallbackSnapshots(bundle),
    };
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const snapshots = await Promise.all(
      bundle.cities.map(async (citySummary) => {
        const url = buildOpenMeteoUrl(
          citySummary.latitude,
          citySummary.longitude,
        );
        const response = await fetchFn(url, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(
            `Open-Meteo HTTP ${response.status} (${citySummary.name_vi})`,
          );
        }
        const payload = (await response.json()) as OpenMeteoHourlyPayload;
        const parsed = parseOpenMeteoCityPayload(
          bundle,
          citySummary.id,
          payload,
        );
        if (!parsed) {
          throw new Error(
            `Dữ liệu Open-Meteo không đầy đủ (${citySummary.name_vi})`,
          );
        }
        return parsed;
      }),
    );

    return {
      source: 'live-api',
      fetchedAtIso: nowIso,
      snapshots,
    };
  } catch (error: unknown) {
    const reason =
      error instanceof Error
        ? error.name === 'AbortError'
          ? 'Quá thời gian kết nối Open-Meteo API'
          : error.message
        : 'Không thể kết nối Open-Meteo API';

    return {
      source: 'offline-fallback',
      fetchedAtIso: nowIso,
      fallbackReason: reason,
      snapshots: extractOfflineFallbackSnapshots(bundle),
    };
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}

export interface LiveMlInputSnapshot {
  features: NumericFeatureMap;
  observedLabel: string;
  referenceDate: string;
  isLiveApi: boolean;
  hourLabel?: string;
}

const FEATURE_HARD_MAX: Record<MlNumericFeatureName, number> = {
  us_aqi: 500,
  pm2_5: 500,
  pm10: 800,
  carbon_monoxide: 10000,
  nitrogen_dioxide: 500,
  sulphur_dioxide: 500,
  ozone: 500,
  aerosol_optical_depth: 5,
  uv_index: 16,
  aqi_lag1: 500,
  pm25_lag1: 500,
  month: 12,
};

export function sanitizeFeatureInput(
  key: MlNumericFeatureName,
  rawValue: number,
): number {
  if (!Number.isFinite(rawValue)) {
    return key === 'month' ? 1 : 0;
  }
  if (key === 'month') {
    return Math.max(1, Math.min(12, Math.round(rawValue)));
  }
  const maxAllowed = FEATURE_HARD_MAX[key];
  return Math.max(0, Math.min(maxAllowed, rawValue));
}

export function extractLiveNumericFeatures(
  bundle: AirQualityBundle,
  city: CityId,
  liveFeed: LiveFeedResult | null | undefined,
): LiveMlInputSnapshot {
  const fromFeed = liveFeed?.snapshots.find((s) => s.city === city);
  const snap =
    fromFeed ??
    extractOfflineFallbackSnapshots(bundle).find((s) => s.city === city);

  if (!snap) {
    return {
      features: defaultNumericFeatures(bundle, city),
      observedLabel: `TB ${bundle.meta.date_end}`,
      referenceDate: bundle.meta.date_end,
      isLiveApi: false,
    };
  }

  return {
    features: { ...snap.features },
    observedLabel: snap.observedLabel,
    referenceDate: snap.referenceDate,
    isLiveApi: snap.source === 'live-api',
    hourLabel: snap.currentNow?.hourLabel,
  };
}
