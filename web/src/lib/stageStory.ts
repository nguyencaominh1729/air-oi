import type { AirQualityBundle, CityId } from '../types/airQuality';
import { getAqiStyle } from './aqiScale';

export type StoryChapterId =
  | 'overview'
  | 'hanoi'
  | 'haiphong'
  | 'hcmc'
  | 'outlook2025';

export type ParticleSpectrumMode = 'aqi' | 'dispersion' | 'no2-amber-red' | 'forecast2025';

export interface CityTowerSnapshot {
  id: CityId;
  nameVi: string;
  population: number;
  populationMillionsLabel: string;
  aqi: number;
  pm25: number;
  no2: number;
  /** Metric controlling vertical hologram height (normalized 0..1) */
  heightNorm: number;
  /** Optional 2024 baseline height norm rendered as a ghost reference ring in Chapter 5 */
  baselineHeightNorm: number | null;
  /** Real concentration intensity driving particle density & swirl speed (0..1) */
  particleIntensity: number;
  /** Hex color driving hologram tower & particle tint */
  accentHex: string;
  /** Short badge metric displayed on projected 3D pin */
  pinMetricLabel: string;
  pinSubLabel: string;
  /** Whether this city is the focal spotlight of the active chapter */
  focused: boolean;
}

export interface HeroStatItem {
  label: string;
  value: string;
  tone?: 'sky' | 'emerald' | 'amber' | 'orange' | 'red' | 'purple' | 'slate';
}

export interface StoryChapterData {
  id: StoryChapterId;
  index: number;
  chapterCode: string;
  shortLabel: string;
  badgeLabel: string;
  title: string;
  summary: string;
  heroValue: string;
  heroUnit: string;
  heroCaption: string;
  heroAccentHex: string;
  stats: readonly HeroStatItem[];
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  spectrumMode: ParticleSpectrumMode;
  dispersionActive: boolean;
  defaultSonifierAqi: number;
  defaultSonifierContext: string;
  snapshots: Record<CityId, CityTowerSnapshot>;
}

export interface AudioComparePreset {
  id: 'hcm-apr' | 'hanoi-apr' | 'haiphong-peak';
  label: string;
  shortLabel: string;
  cityId: CityId;
  aqi: number;
  displayAqi: string;
  detail: string;
}

export const CITY_IDS: readonly CityId[] = [
  'Hanoi',
  'Haiphong',
  'Ho Chi Minh City',
];

export const STORY_CHAPTER_ORDER: readonly StoryChapterId[] = [
  'overview',
  'hanoi',
  'haiphong',
  'hcmc',
  'outlook2025',
];

/**
 * Area-proportional radius scaling for city population rings underneath pedestals:
 * radius = k * sqrt(population / 1e6).
 * Chosen so Haiphong (2.63M -> 0.85) + Hanoi (8.05M -> 1.49) = 2.34 < 2.55 spacing
 * (zero ring overlap) while TP.HCM (14.00M -> 1.96) visibly dominates area (5.33x HP).
 */
export const POPULATION_RING_K = 0.525;

export function computePopulationRingRadius(population: number): number {
  const millions = Math.max(population / 1_000_000, 0.2);
  return POPULATION_RING_K * Math.sqrt(millions);
}

export function formatViNumber(value: number, decimals = 2): string {
  return value.toLocaleString('vi-VN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatPopulationMillionsVi(population: number): string {
  return `${formatViNumber(population / 1_000_000, 2)}M`;
}

export function getNo2SpectrumHex(no2: number): string {
  if (no2 >= 30) return '#ef4444'; // Deep traffic NO2 crimson-red (TP.HCM 31.88)
  if (no2 >= 24) return '#f97316'; // Saturated amber-orange (Hanoi 27.14)
  return '#fbbf24'; // Warm muted amber (Haiphong 14.64)
}

export function getChapterIndex(id: StoryChapterId): number {
  const idx = STORY_CHAPTER_ORDER.indexOf(id);
  return idx >= 0 ? idx : 0;
}

export function stepChapterId(
  current: StoryChapterId,
  delta: -1 | 1,
): StoryChapterId {
  const total = STORY_CHAPTER_ORDER.length;
  const nextIdx = (getChapterIndex(current) + delta + total) % total;
  return STORY_CHAPTER_ORDER[nextIdx];
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function aqiToHeightNorm(aqi: number): number {
  return clamp01((aqi - 20) / 265);
}

function no2ToHeightNorm(no2: number): number {
  return clamp01((no2 - 4) / 31);
}

export function buildAudioComparePresets(
  bundle: AirQualityBundle,
): readonly AudioComparePreset[] {
  const cityMap = new Map(bundle.cities.map((c) => [c.id, c]));
  const hcmApr = bundle.aggregates.pivot_month['Ho Chi Minh City']?.['4'] ?? 67.25;
  const hanoiApr = bundle.aggregates.pivot_month.Hanoi?.['4'] ?? 137.78;
  const hpPeak =
    bundle.aggregates.top10_worst[0]?.us_aqi ??
    cityMap.get('Haiphong')?.aqi_max ??
    280.54;

  return [
    {
      id: 'hcm-apr',
      label: `TP.HCM T4 (${formatViNumber(hcmApr, 1)})`,
      shortLabel: 'TP.HCM T4',
      cityId: 'Ho Chi Minh City',
      aqi: hcmApr,
      displayAqi: formatViNumber(hcmApr, 1),
      detail: 'AQI < 80 · Hòa âm trong trẻo, nhịp thở êm',
    },
    {
      id: 'hanoi-apr',
      label: `Hà Nội T4 (${formatViNumber(hanoiApr, 1)})`,
      shortLabel: 'Hà Nội T4',
      cityId: 'Hanoi',
      aqi: hanoiApr,
      displayAqi: formatViNumber(hanoiApr, 1),
      detail: 'Đỉnh mùa giao mùa · Lệch pha nhẹ, nhiễu nền rõ',
    },
    {
      id: 'haiphong-peak',
      label: `Hải Phòng Đỉnh (${formatViNumber(hpPeak, 1)})`,
      shortLabel: 'Hải Phòng Đỉnh',
      cityId: 'Haiphong',
      aqi: hpPeak,
      displayAqi: formatViNumber(hpPeak, 1),
      detail: '19/05/2023 · Trầm lệch pha mạnh + nhiễu nhịp thở gấp',
    },
  ];
}

export function buildStoryChapters(
  bundle: AirQualityBundle,
): readonly StoryChapterData[] {
  const cityMap = new Map(bundle.cities.map((c) => [c.id, c]));
  const hanoi = cityMap.get('Hanoi')!;
  const haiphong = cityMap.get('Haiphong')!;
  const hcm = cityMap.get('Ho Chi Minh City')!;

  const totalRecords = bundle.meta.total_records;
  const hanoiGoodDays = bundle.aggregates.aqi_categories.Hanoi?.Good?.days ?? 10;
  const hanoiGoodPct = bundle.aggregates.aqi_categories.Hanoi?.Good?.pct ?? 0.77;

  // Chapter 3: 19/05/2023 extreme event & HP -> HN propagation
  const peakTop = bundle.aggregates.top10_worst[0];
  const peakDate = peakTop?.date ?? haiphong.aqi_max_date;
  const hpWorstCount = bundle.aggregates.top10_worst.filter(
    (item) => item.city === 'Haiphong',
  ).length;
  const peakDailyRows = bundle.daily.filter((row) => row.d === peakDate);
  const peakByCityIdx = new Map(peakDailyRows.map((row) => [row.c, row]));
  const peakHanoiRow = peakByCityIdx.get(0);
  const peakHpRow = peakByCityIdx.get(1);
  const peakHcmRow = peakByCityIdx.get(2);

  const hpPeakWeek = bundle.aggregates.hp_peak_week;
  const day19 = hpPeakWeek.find((d) => d.date === '2023-05-19');
  const day20 = hpPeakWeek.find((d) => d.date === '2023-05-20');
  const hnDay19Aqi = day19?.Hanoi ?? peakHanoiRow?.aqi ?? 162.88;
  const hnDay20Aqi = day20?.Hanoi ?? 172.0;

  // Chapter 4: NO2 flip at TP.HCM
  const no2Who = bundle.aggregates.who_exceedance.find(
    (item) => item.metric === 'nitrogen_dioxide',
  );
  const whoNo2Limit = bundle.meta.who_2021_limits.nitrogen_dioxide ?? 25;
  const hcmNo2ExceedPct = no2Who?.by_city['Ho Chi Minh City']?.pct ?? 72.8;
  const hcmNo2ExceedDays = no2Who?.by_city['Ho Chi Minh City']?.days ?? 942;
  const hanoiNo2ExceedPct = no2Who?.by_city.Hanoi?.pct ?? 50.85;
  const hpNo2ExceedPct = no2Who?.by_city.Haiphong?.pct ?? 8.27;

  // Chapter 5: 2025 surge & Random Forest R2
  const hn2024 = bundle.aggregates.pivot_year.Hanoi?.['2024'] ?? 111.42;
  const hn2025 = bundle.aggregates.pivot_year.Hanoi?.['2025'] ?? 129.13;
  const hp2024 = bundle.aggregates.pivot_year.Haiphong?.['2024'] ?? 82.71;
  const hp2025 = bundle.aggregates.pivot_year.Haiphong?.['2025'] ?? 93.19;
  const hcm2024 =
    bundle.aggregates.pivot_year['Ho Chi Minh City']?.['2024'] ?? 73.01;
  const hcm2025 =
    bundle.aggregates.pivot_year['Ho Chi Minh City']?.['2025'] ?? 93.4;

  const rfMetric =
    bundle.ml.metrics.find((m) =>
      m.model.toLowerCase().includes('random forest'),
    ) ?? bundle.ml.metrics[0];
  const rfR2 = rfMetric?.r2 ?? 0.8434;
  const rfMae = rfMetric?.mae ?? 10.348;

  const mean3CityAqi =
    (hanoi.aqi_mean + haiphong.aqi_mean + hcm.aqi_mean) / 3;

  const makeMeanSnapshots = (
    focusedCity: CityId | 'all',
  ): Record<CityId, CityTowerSnapshot> => {
    const buildOne = (city: typeof hanoi): CityTowerSnapshot => {
      const style = getAqiStyle(city.aqi_mean);
      return {
        id: city.id,
        nameVi: city.name_vi,
        population: city.population,
        populationMillionsLabel: formatPopulationMillionsVi(city.population),
        aqi: city.aqi_mean,
        pm25: city.means.pm2_5,
        no2: city.means.nitrogen_dioxide,
        heightNorm: aqiToHeightNorm(city.aqi_mean),
        baselineHeightNorm: null,
        particleIntensity: clamp01(city.means.pm2_5 / 75),
        accentHex: style.hex,
        pinMetricLabel: `AQI ${formatViNumber(city.aqi_mean, 1)}`,
        pinSubLabel: `PM2.5 ${formatViNumber(city.means.pm2_5, 1)} · Dân số ${formatPopulationMillionsVi(city.population)}`,
        focused: focusedCity === 'all' || focusedCity === city.id,
      };
    };

    return {
      Hanoi: buildOne(hanoi),
      Haiphong: buildOne(haiphong),
      'Ho Chi Minh City': buildOne(hcm),
    };
  };

  // Chapter 3 snapshots (19/05/2023)
  const hpPeakAqi = peakTop?.us_aqi ?? peakHpRow?.aqi ?? haiphong.aqi_max;
  const hpPeakPm25 = peakTop?.pm2_5 ?? peakHpRow?.pm25 ?? 228.02;
  const hpPeakNo2 = peakTop?.no2 ?? peakHpRow?.no2 ?? 35.73;
  const hnPeakPm25 = peakHanoiRow?.pm25 ?? 76.0;
  const hnPeakNo2 = peakHanoiRow?.no2 ?? 26.8;
  const hcmPeakAqi = day19?.['Ho Chi Minh City'] ?? peakHcmRow?.aqi ?? 78.17;
  const hcmPeakPm25 = peakHcmRow?.pm25 ?? 24.8;
  const hcmPeakNo2 = peakHcmRow?.no2 ?? 24.5;

  const chapter3Snapshots: Record<CityId, CityTowerSnapshot> = {
    Hanoi: {
      id: 'Hanoi',
      nameVi: hanoi.name_vi,
      population: hanoi.population,
      populationMillionsLabel: formatPopulationMillionsVi(hanoi.population),
      aqi: hnDay19Aqi,
      pm25: hnPeakPm25,
      no2: hnPeakNo2,
      heightNorm: aqiToHeightNorm(hnDay19Aqi),
      baselineHeightNorm: null,
      particleIntensity: 0.78,
      accentHex: getAqiStyle(hnDay19Aqi).hex,
      pinMetricLabel: `AQI ${formatViNumber(hnDay19Aqi, 1)}`,
      pinSubLabel: `20/05 vọt ${formatViNumber(hnDay20Aqi, 1)} (lan truyền)`,
      focused: true,
    },
    Haiphong: {
      id: 'Haiphong',
      nameVi: haiphong.name_vi,
      population: haiphong.population,
      populationMillionsLabel: formatPopulationMillionsVi(haiphong.population),
      aqi: hpPeakAqi,
      pm25: hpPeakPm25,
      no2: hpPeakNo2,
      heightNorm: 1.0,
      baselineHeightNorm: null,
      particleIntensity: 1.0,
      accentHex: getAqiStyle(hpPeakAqi).hex,
      pinMetricLabel: `ĐỈNH ${formatViNumber(hpPeakAqi, 2)}`,
      pinSubLabel: `PM2.5 ${formatViNumber(hpPeakPm25, 2)} µg/m³ · 19/05/2023`,
      focused: true,
    },
    'Ho Chi Minh City': {
      id: 'Ho Chi Minh City',
      nameVi: hcm.name_vi,
      population: hcm.population,
      populationMillionsLabel: formatPopulationMillionsVi(hcm.population),
      aqi: hcmPeakAqi,
      pm25: hcmPeakPm25,
      no2: hcmPeakNo2,
      heightNorm: aqiToHeightNorm(hcmPeakAqi),
      baselineHeightNorm: null,
      particleIntensity: 0.25,
      accentHex: getAqiStyle(hcmPeakAqi).hex,
      pinMetricLabel: `AQI ${formatViNumber(hcmPeakAqi, 1)}`,
      pinSubLabel: '19/05/2023 · Phía Nam ổn định',
      focused: false,
    },
  };

  // Chapter 4 snapshots (NO2 amber-red spectral flip — TP.HCM surges tallest!)
  const chapter4Snapshots: Record<CityId, CityTowerSnapshot> = {
    Hanoi: {
      id: 'Hanoi',
      nameVi: hanoi.name_vi,
      population: hanoi.population,
      populationMillionsLabel: formatPopulationMillionsVi(hanoi.population),
      aqi: hanoi.aqi_mean,
      pm25: hanoi.means.pm2_5,
      no2: hanoi.means.nitrogen_dioxide,
      heightNorm: no2ToHeightNorm(hanoi.means.nitrogen_dioxide),
      baselineHeightNorm: null,
      particleIntensity: 0.68,
      accentHex: getNo2SpectrumHex(hanoi.means.nitrogen_dioxide),
      pinMetricLabel: `NO2 ${formatViNumber(hanoi.means.nitrogen_dioxide, 2)}`,
      pinSubLabel: `Vượt WHO ${formatViNumber(hanoiNo2ExceedPct, 1)}% số ngày`,
      focused: false,
    },
    Haiphong: {
      id: 'Haiphong',
      nameVi: haiphong.name_vi,
      population: haiphong.population,
      populationMillionsLabel: formatPopulationMillionsVi(haiphong.population),
      aqi: haiphong.aqi_mean,
      pm25: haiphong.means.pm2_5,
      no2: haiphong.means.nitrogen_dioxide,
      heightNorm: no2ToHeightNorm(haiphong.means.nitrogen_dioxide),
      baselineHeightNorm: null,
      particleIntensity: 0.28,
      accentHex: getNo2SpectrumHex(haiphong.means.nitrogen_dioxide),
      pinMetricLabel: `NO2 ${formatViNumber(haiphong.means.nitrogen_dioxide, 2)}`,
      pinSubLabel: `Vượt WHO ${formatViNumber(hpNo2ExceedPct, 1)}% số ngày`,
      focused: false,
    },
    'Ho Chi Minh City': {
      id: 'Ho Chi Minh City',
      nameVi: hcm.name_vi,
      population: hcm.population,
      populationMillionsLabel: formatPopulationMillionsVi(hcm.population),
      aqi: hcm.aqi_mean,
      pm25: hcm.means.pm2_5,
      no2: hcm.means.nitrogen_dioxide,
      heightNorm: no2ToHeightNorm(hcm.means.nitrogen_dioxide),
      baselineHeightNorm: null,
      particleIntensity: 0.96,
      accentHex: getNo2SpectrumHex(hcm.means.nitrogen_dioxide),
      pinMetricLabel: `NO2 ${formatViNumber(hcm.means.nitrogen_dioxide, 2)} #1`,
      pinSubLabel: `Vượt WHO ${formatViNumber(hcmNo2ExceedPct, 1)}% (${hcmNo2ExceedDays} ngày)`,
      focused: true,
    },
  };

  // Chapter 5 snapshots (2025 surge vs 2024 baseline ghost ring + RF R2=0.84)
  const chapter5Snapshots: Record<CityId, CityTowerSnapshot> = {
    Hanoi: {
      id: 'Hanoi',
      nameVi: hanoi.name_vi,
      population: hanoi.population,
      populationMillionsLabel: formatPopulationMillionsVi(hanoi.population),
      aqi: hn2025,
      pm25: hanoi.means.pm2_5 * (hn2025 / hanoi.aqi_mean),
      no2: hanoi.means.nitrogen_dioxide,
      heightNorm: aqiToHeightNorm(hn2025),
      baselineHeightNorm: aqiToHeightNorm(hn2024),
      particleIntensity: 0.78,
      accentHex: getAqiStyle(hn2025).hex,
      pinMetricLabel: `2025: ${formatViNumber(hn2025, 2)}`,
      pinSubLabel: `2024: ${formatViNumber(hn2024, 2)} (+${formatViNumber(hn2025 - hn2024, 2)})`,
      focused: true,
    },
    Haiphong: {
      id: 'Haiphong',
      nameVi: haiphong.name_vi,
      population: haiphong.population,
      populationMillionsLabel: formatPopulationMillionsVi(haiphong.population),
      aqi: hp2025,
      pm25: haiphong.means.pm2_5 * (hp2025 / haiphong.aqi_mean),
      no2: haiphong.means.nitrogen_dioxide,
      heightNorm: aqiToHeightNorm(hp2025),
      baselineHeightNorm: aqiToHeightNorm(hp2024),
      particleIntensity: 0.52,
      accentHex: getAqiStyle(hp2025).hex,
      pinMetricLabel: `2025: ${formatViNumber(hp2025, 2)}`,
      pinSubLabel: `2024: ${formatViNumber(hp2024, 2)} (+${formatViNumber(hp2025 - hp2024, 2)})`,
      focused: true,
    },
    'Ho Chi Minh City': {
      id: 'Ho Chi Minh City',
      nameVi: hcm.name_vi,
      population: hcm.population,
      populationMillionsLabel: formatPopulationMillionsVi(hcm.population),
      aqi: hcm2025,
      pm25: hcm.means.pm2_5 * (hcm2025 / hcm.aqi_mean),
      no2: hcm.means.nitrogen_dioxide,
      heightNorm: aqiToHeightNorm(hcm2025),
      baselineHeightNorm: aqiToHeightNorm(hcm2024),
      particleIntensity: 0.56,
      accentHex: getAqiStyle(hcm2025).hex,
      pinMetricLabel: `2025: ${formatViNumber(hcm2025, 2)}`,
      pinSubLabel: `2024: ${formatViNumber(hcm2024, 2)} (+${formatViNumber(hcm2025 - hcm2024, 2)})`,
      focused: true,
    },
  };

  return [
    {
      id: 'overview',
      index: 0,
      chapterCode: '01 / 05',
      shortLabel: 'Toàn cảnh',
      badgeLabel: 'NGHỊCH LÝ DÂN SỐ',
      title: `Toàn cảnh ${totalRecords.toLocaleString('vi-VN')} ngày & Nghịch lý dân số`,
      summary: `Vòng chân đế tỷ lệ diện tích theo dân số cho thấy nghịch lý rõ rệt: TP.HCM đông nhất (${formatPopulationMillionsVi(hcm.population)}) nhưng AQI TB thấp nhất (${formatViNumber(hcm.aqi_mean, 2)}), còn Hà Nội (${formatPopulationMillionsVi(hanoi.population)}) dẫn đầu mức ô nhiễm nền.`,
      heroValue: totalRecords.toLocaleString('vi-VN'),
      heroUnit: 'ngày quan trắc',
      heroCaption: `TP.HCM ${formatPopulationMillionsVi(hcm.population)} dân · AQI TB ${formatViNumber(hcm.aqi_mean, 2)}`,
      heroAccentHex: '#38bdf8',
      stats: [
        {
          label: 'TP.HCM (14,00M)',
          value: `AQI ${formatViNumber(hcm.aqi_mean, 2)}`,
          tone: 'emerald',
        },
        {
          label: 'Hà Nội (8,05M)',
          value: `AQI ${formatViNumber(hanoi.aqi_mean, 2)}`,
          tone: 'orange',
        },
        {
          label: 'Hải Phòng (2,63M)',
          value: `AQI ${formatViNumber(haiphong.aqi_mean, 2)}`,
          tone: 'amber',
        },
      ],
      cameraPos: [9.8, 11.6, 16.6],
      cameraTarget: [0.0, 1.35, 0.3],
      spectrumMode: 'aqi',
      dispersionActive: false,
      defaultSonifierAqi: mean3CityAqi,
      defaultSonifierContext: 'Trung bình 3 đô thị (2022–2026)',
      snapshots: makeMeanSnapshots('all'),
    },
    {
      id: 'hanoi',
      index: 1,
      chapterCode: '02 / 05',
      shortLabel: 'Hà Nội nền',
      badgeLabel: 'Ô NHIỄM NỀN HỆ THỐNG',
      title: 'Hà Nội — Ô nhiễm nền hệ thống quanh năm',
      summary: `Không chỉ có đỉnh nhất thời, Hà Nội chịu áp lực tích tụ quanh năm với ${hanoi.days_over_150} ngày vượt ngưỡng Xấu (${formatViNumber(hanoi.pct_over_150, 2)}%) và chỉ vỏn vẹn ${hanoiGoodDays} ngày Tốt trong gần 4 năm.`,
      heroValue: formatViNumber(hanoi.aqi_mean, 2),
      heroUnit: 'US AQI trung bình',
      heroCaption: `PM2.5 TB ${formatViNumber(hanoi.means.pm2_5, 2)} µg/m³ · Gấp ${formatViNumber(hanoi.means.pm2_5 / bundle.meta.who_2021_limits.pm2_5, 1)}× chuẩn WHO`,
      heroAccentHex: '#f97316',
      stats: [
        {
          label: 'Ngày Xấu (>150)',
          value: `${hanoi.days_over_150} (${formatViNumber(hanoi.pct_over_150, 2)}%)`,
          tone: 'red',
        },
        {
          label: 'Ngày Tốt (≤50)',
          value: `${hanoiGoodDays} ngày (${formatViNumber(hanoiGoodPct, 2)}%)`,
          tone: 'emerald',
        },
        {
          label: 'Dân số vùng lõi',
          value: formatPopulationMillionsVi(hanoi.population),
          tone: 'sky',
        },
      ],
      cameraPos: [-6.6, 5.1, -0.8],
      cameraTarget: [-1.15, 2.2, -6.35],
      spectrumMode: 'aqi',
      dispersionActive: false,
      defaultSonifierAqi: hanoi.aqi_mean,
      defaultSonifierContext: 'Hà Nội — AQI trung bình hệ thống',
      snapshots: makeMeanSnapshots('Hanoi'),
    },
    {
      id: 'haiphong',
      index: 2,
      chapterCode: '03 / 05',
      shortLabel: 'Hải Phòng 19/05',
      badgeLabel: 'ĐỈNH CỰC ĐOAN & LAN TRUYỀN',
      title: 'Hải Phòng — Đỉnh cực đoan 19/05/2023 & Lan truyền sang Hà Nội',
      summary: `Hải Phòng chiếm ${hpWorstCount}/10 ngày tệ nhất toàn tập dữ liệu. Đỉnh 19/05/2023 đạt AQI ${formatViNumber(hpPeakAqi, 2)} (PM2.5 ${formatViNumber(hpPeakPm25, 2)} µg/m³), kéo luồng hạt ô nhiễm lan sang Hà Nội đẩy AQI lên ${formatViNumber(hnDay20Aqi, 2)} vào 20/05.`,
      heroValue: formatViNumber(hpPeakAqi, 2),
      heroUnit: 'US AQI đỉnh 19/05',
      heroCaption: `PM2.5 ${formatViNumber(hpPeakPm25, 2)} µg/m³ · Gấp ${formatViNumber(hpPeakPm25 / bundle.meta.who_2021_limits.pm2_5, 1)}× chuẩn WHO`,
      heroAccentHex: '#a855f7',
      stats: [
        {
          label: 'Top 10 tệ nhất',
          value: `${hpWorstCount}/10 tại Hải Phòng`,
          tone: 'purple',
        },
        {
          label: 'PM2.5 ngày 19/05',
          value: `${formatViNumber(hpPeakPm25, 2)} µg/m³`,
          tone: 'red',
        },
        {
          label: 'Lan sang Hà Nội',
          value: `${formatViNumber(hnDay19Aqi, 1)} → ${formatViNumber(hnDay20Aqi, 1)}`,
          tone: 'orange',
        },
      ],
      cameraPos: [7.6, 6.4, 0.9],
      cameraTarget: [0.25, 2.8, -6.05],
      spectrumMode: 'dispersion',
      dispersionActive: true,
      defaultSonifierAqi: hpPeakAqi,
      defaultSonifierContext: 'Hải Phòng — Đỉnh cực đoan 19/05/2023',
      snapshots: chapter3Snapshots,
    },
    {
      id: 'hcmc',
      index: 3,
      chapterCode: '04 / 05',
      shortLabel: 'Lật kèo NO2',
      badgeLabel: 'QUANG PHỔ CAM-ĐỎ · NO2',
      title: 'Lật kèo NO2 tại TP.HCM — Áp lực giao thông đô thị',
      summary: `Chuyển hệ quy chiếu sang NO2, bức tranh đảo ngược hoàn toàn: TP.HCM vươn lên đứng đầu (${formatViNumber(hcm.means.nitrogen_dioxide, 2)} µg/m³), vượt ngưỡng WHO (${whoNo2Limit} µg/m³) tới ${formatViNumber(hcmNo2ExceedPct, 1)}% số ngày.`,
      heroValue: formatViNumber(hcm.means.nitrogen_dioxide, 2),
      heroUnit: 'µg/m³ NO2 trung bình',
      heroCaption: `Vượt chuẩn WHO 2021 (${whoNo2Limit} µg/m³) tới ${formatViNumber(hcmNo2ExceedPct, 1)}% số ngày`,
      heroAccentHex: '#f97316',
      stats: [
        {
          label: 'TP.HCM vượt WHO',
          value: `${formatViNumber(hcmNo2ExceedPct, 1)}% (${hcmNo2ExceedDays} ngày)`,
          tone: 'red',
        },
        {
          label: 'Hà Nội NO2 TB',
          value: `${formatViNumber(hanoi.means.nitrogen_dioxide, 2)} µg/m³`,
          tone: 'orange',
        },
        {
          label: 'Hải Phòng NO2 TB',
          value: `${formatViNumber(haiphong.means.nitrogen_dioxide, 2)} µg/m³`,
          tone: 'amber',
        },
      ],
      cameraPos: [6.8, 5.1, 12.6],
      cameraTarget: [0.65, 2.1, 6.45],
      spectrumMode: 'no2-amber-red',
      dispersionActive: false,
      defaultSonifierAqi: hcm.aqi_mean,
      defaultSonifierContext: 'TP.HCM — AQI TB 81,56 (ẩn sau đỉnh NO2)',
      snapshots: chapter4Snapshots,
    },
    {
      id: 'outlook2025',
      index: 4,
      chapterCode: '05 / 05',
      shortLabel: 'Hồi chuông 2025',
      badgeLabel: 'XU HƯỚNG 2025 & RANDOM FOREST',
      title: 'Hồi chuông 2025 & Mô hình dự báo Random Forest',
      summary: `Vòng chiếu 2024 cho thấy bước nhảy vọt đáng báo động năm 2025 ở cả hai đầu đất nước (HN ${formatViNumber(hn2024, 2)} → ${formatViNumber(hn2025, 2)}; TP.HCM ${formatViNumber(hcm2024, 2)} → ${formatViNumber(hcm2025, 2)}). Mô hình Random Forest đạt R² = ${formatViNumber(rfR2, 2)} giúp cảnh báo sớm ngày tiếp theo.`,
      heroValue: `R² = ${formatViNumber(rfR2, 2)}`,
      heroUnit: `MAE ${formatViNumber(rfMae, 2)} AQI`,
      heroCaption: `Hà Nội +${formatViNumber(hn2025 - hn2024, 2)} · TP.HCM +${formatViNumber(hcm2025 - hcm2024, 2)} AQI năm 2025`,
      heroAccentHex: '#38bdf8',
      stats: [
        {
          label: 'Hà Nội 2024→25',
          value: `${formatViNumber(hn2024, 2)} → ${formatViNumber(hn2025, 2)}`,
          tone: 'red',
        },
        {
          label: 'TP.HCM 2024→25',
          value: `${formatViNumber(hcm2024, 2)} → ${formatViNumber(hcm2025, 2)}`,
          tone: 'orange',
        },
        {
          label: 'Random Forest',
          value: `R² ${formatViNumber(rfR2, 2)} · MAE ${formatViNumber(rfMae, 1)}`,
          tone: 'sky',
        },
      ],
      cameraPos: [12.4, 9.4, 12.2],
      cameraTarget: [0.25, 2.0, -0.2],
      spectrumMode: 'forecast2025',
      dispersionActive: false,
      defaultSonifierAqi: hn2025,
      defaultSonifierContext: 'Cảnh báo 2025 — Hà Nội 129,13 AQI',
      snapshots: chapter5Snapshots,
    },
  ];
}

export interface TimelapseFrame {
  index: number;
  ym: string;
  year: number;
  month: number;
  monthLabelVi: string;
  isIncompleteYear: boolean;
  dispersionActive: boolean;
  dominantCity: CityId;
  dominantAqi: number;
  eventHighlight: string | null;
  snapshots: Record<CityId, CityTowerSnapshot>;
}

export const TIMELAPSE_BOOKMARKS: ReadonlyArray<{
  ym: string;
  shortLabel: string;
  detail: string;
}> = [
  {
    ym: '2023-05',
    shortLabel: '05/2023 HP',
    detail: 'Cú sốc đỉnh cực đoan Hải Phòng 19/05/2023 lan sang Hà Nội',
  },
  {
    ym: '2024-04',
    shortLabel: '04/2024 Bắc–Nam',
    detail: 'Đối lập mùa xuân: Miền Bắc cao điểm, TP.HCM chạm đáy sạch',
  },
  {
    ym: '2025-04',
    shortLabel: '04/2025 HN',
    detail: 'Đỉnh ô nhiễm giao mùa Hà Nội nổi bật trong năm 2025',
  },
  {
    ym: '2025-12',
    shortLabel: '12/2025 Đông',
    detail: 'Đợt nghịch nhiệt mùa đông cuối năm 2025 trên diện rộng',
  },
];

const EVENT_HIGHLIGHTS_BY_YM: Record<string, string> = {
  '2022-08': 'Khởi đầu chuỗi quan trắc thực tế 2022–2026 tại 3 đô thị lớn.',
  '2023-05':
    'Tháng bùng phát kỷ lục Hải Phòng (19/05/2023: US AQI 280,54) và lan truyền sang Hà Nội.',
  '2024-04':
    'Phân cực Bắc–Nam rõ nét: TP.HCM chạm mức sạch hiếm thấy trong khi miền Bắc tăng mạnh.',
  '2025-04':
    'Đỉnh ô nhiễm tháng cao nhất của Hà Nội trong chuỗi 43 tháng (mùa giao mùa 2025).',
  '2025-12':
    'Cao điểm nghịch nhiệt mùa đông cuối năm 2025 đẩy AQI tăng đồng loạt.',
  '2026-02': 'Mốc quan trắc mới nhất trong tập dữ liệu lịch sử 2022–2026.',
};

/**
 * Builds chronological 43-month 3D Time-Lapse frames (2022-08 -> 2026-02) directly
 * from bundle.aggregates.monthly_series so all 3 Vietnam hologram towers, particle
 * storms, and 3D city pins animate cleanly month-by-month.
 */
export function buildTimelapseFrames(
  bundle: AirQualityBundle,
): TimelapseFrame[] {
  const cityMap = new Map(bundle.cities.map((c) => [c.id, c]));
  const incompleteSet = new Set(bundle.meta.incomplete_years);

  // Group monthly_series records by YYYY-MM
  const byYm = new Map<
    string,
    Partial<Record<CityId, { aqi: number; pm25: number; no2: number; days: number }>>
  >();

  for (const pt of bundle.aggregates.monthly_series) {
    const entry = byYm.get(pt.ym) ?? {};
    entry[pt.city] = {
      aqi: pt.us_aqi,
      pm25: pt.pm2_5,
      no2: pt.no2,
      days: pt.days,
    };
    byYm.set(pt.ym, entry);
  }

  const sortedYms = Array.from(byYm.keys()).sort();

  return sortedYms.map((ym, index) => {
    const [yStr, mStr] = ym.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const row = byYm.get(ym) ?? {};

    let dominantCity: CityId = 'Hanoi';
    let dominantAqi = -Infinity;

    for (const id of CITY_IDS) {
      const aqi = row[id]?.aqi ?? cityMap.get(id)?.aqi_mean ?? 80;
      if (aqi > dominantAqi) {
        dominantAqi = aqi;
        dominantCity = id;
      }
    }

    const snapshots = {} as Record<CityId, CityTowerSnapshot>;

    for (const id of CITY_IDS) {
      const city = cityMap.get(id)!;
      const cell = row[id];
      const aqi = cell?.aqi ?? city.aqi_mean;
      const pm25 = cell?.pm25 ?? city.means.pm2_5;
      const no2 = cell?.no2 ?? city.means.nitrogen_dioxide;
      const aqiStyle = getAqiStyle(aqi);

      // Amplify dynamic range slightly across monthly means (45..165) so 3D towers breathe dramatically
      const heightNorm = clamp01((aqi - 35) / 145);
      const particleIntensity = clamp01((aqi - 40) / 135);

      snapshots[id] = {
        id,
        nameVi: city.name_vi,
        population: city.population,
        populationMillionsLabel: formatPopulationMillionsVi(city.population),
        aqi,
        pm25,
        no2,
        heightNorm,
        baselineHeightNorm: null,
        particleIntensity,
        accentHex: aqiStyle.hex,
        pinMetricLabel: `AQI ${formatViNumber(aqi, 1)}`,
        pinSubLabel: `PM2.5 ${formatViNumber(pm25, 1)} · NO₂ ${formatViNumber(no2, 1)}`,
        focused: id === dominantCity,
      };
    }

    return {
      index,
      ym,
      year,
      month,
      monthLabelVi: `Tháng ${String(month).padStart(2, '0')}/${year}`,
      isIncompleteYear: incompleteSet.has(year),
      dispersionActive: ym === '2023-05',
      dominantCity,
      dominantAqi,
      eventHighlight: EVENT_HIGHLIGHTS_BY_YM[ym] ?? null,
      snapshots,
    };
  });
}
