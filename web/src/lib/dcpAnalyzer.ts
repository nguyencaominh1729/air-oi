import { buildDataUrl } from './dataLoader';
import type { AirQualityBundle } from '../types/airQuality';
import type { LiveCitySnapshot } from './openMeteoLive';

export type ArPresetId =
  | 'live-now'
  | 'hcm-avg'
  | 'hanoi-avg'
  | 'haiphong-peak'
  | 'hcm-no2';

export interface ArPollutantPreset {
  id: ArPresetId;
  label: string;
  shortLabel: string;
  cityVi: string;
  metricBadge: string;
  pm25: number;
  no2: number;
  usAqi: number;
  aod: number;
  mode: 'pm25' | 'no2-spectrum';
  /** Auto-trigger N95 mask warning whenever PM2.5 > 35 µg/m³ */
  needsN95: boolean;
  fogRgb: readonly [number, number, number];
  fogOpacity: number;
  particleHex: string;
  secondaryHex: string;
  particleCount: number;
  turbulence: number;
  summaryVi: string;
}

export interface SkySampleAsset {
  id: 'clear-hcm' | 'haze-hanoi' | 'severe-haiphong';
  titleVi: string;
  subtitleVi: string;
  relativePath: string;
  url: string;
  referenceCityVi: string;
  referenceAod: number;
  referencePm25: number;
  badgeTone: 'emerald' | 'amber' | 'purple';
}

export interface DcpAnalysisResult {
  width: number;
  height: number;
  darkChannelMean: number;
  meanTransmission: number;
  atmosphericLight: {
    r: number;
    g: number;
    b: number;
    luminance: number;
  };
  /** Calibrated 0..100 atmospheric haze index derived from Dark Channel Prior */
  hazeScore: number;
  /** Estimated Aerosol Optical Depth aligned with dataset AOD scale (0.15..1.10) */
  estimatedAod: number;
  /** Real Pearson correlation r(AOD, us_aqi) from air_quality_bundle.json (0.484) */
  datasetAodAqiCorr: number;
  /** Real Pearson correlation r(AOD, pm2_5) from air_quality_bundle.json (0.453) */
  datasetAodPm25Corr: number;
  band: 'clear' | 'moderate' | 'severe';
  bandLabelVi: string;
  bandAccentHex: string;
  n95AdviceVi: string;
  /** RGBA pixel buffer for scientific Dark Channel / Haze heatmap visualization */
  heatmapRgba: Uint8ClampedArray;
}

export const N95_PM25_ALERT_THRESHOLD = 35;
export const DEFAULT_AOD_AQI_CORR = 0.484;
export const DEFAULT_AOD_PM25_CORR = 0.453;

/**
 * 4 real dataset presets for Webcam AR overlay:
 * - HCM PM2.5 26.33 µg/m³
 * - HN PM2.5 44.80 µg/m³ (> 35 -> N95 alert)
 * - HP Peak 19/05/2023 PM2.5 228.02 µg/m³ (> 35 -> emergency N95 alert)
 * - HCM NO2 31.88 µg/m³ (amber-orange traffic spectrum)
 */
export function buildArPresets(
  bundle?: AirQualityBundle | null,
): ArPollutantPreset[] {
  const hcm = bundle?.cities.find((c) => c.id === 'Ho Chi Minh City');
  const hanoi = bundle?.cities.find((c) => c.id === 'Hanoi');
  const hpPeak = bundle?.aggregates.top10_worst[0];

  const hcmPm25 = hcm?.means.pm2_5 ?? 26.33;
  const hcmNo2 = hcm?.means.nitrogen_dioxide ?? 31.88;
  const hcmAqi = hcm?.aqi_mean ?? 81.56;
  const hcmAod = hcm?.means.aerosol_optical_depth ?? 0.347;

  const hnPm25 = hanoi?.means.pm2_5 ?? 44.8;
  const hnNo2 = hanoi?.means.nitrogen_dioxide ?? 27.14;
  const hnAqi = hanoi?.aqi_mean ?? 118.06;
  const hnAod = hanoi?.means.aerosol_optical_depth ?? 0.642;

  const hpPm25 = hpPeak?.pm2_5 ?? 228.02;
  const hpNo2 = hpPeak?.no2 ?? 35.73;
  const hpAqi = hpPeak?.us_aqi ?? 280.54;
  const hpAod = hpPeak?.aod ?? 0.706;

  return [
    {
      id: 'hcm-avg',
      label: 'TP.HCM · Trung bình',
      shortLabel: 'HCM 26,33',
      cityVi: 'TP.HCM',
      metricBadge: `PM2.5 ${hcmPm25.toFixed(2).replace('.', ',')} µg/m³`,
      pm25: hcmPm25,
      no2: hcmNo2,
      usAqi: hcmAqi,
      aod: hcmAod,
      mode: 'pm25',
      needsN95: hcmPm25 > N95_PM25_ALERT_THRESHOLD,
      fogRgb: [52, 211, 153],
      fogOpacity: 0.14,
      particleHex: '#34d399',
      secondaryHex: '#38bdf8',
      particleCount: 56,
      turbulence: 0.55,
      summaryVi:
        'Bầu trời thông thoáng nhất trong 3 đô thị (PM2.5 26,33 µg/m³, US AQI 81,56).',
    },
    {
      id: 'hanoi-avg',
      label: 'Hà Nội · Nền 2022–2026',
      shortLabel: 'HN 44,80',
      cityVi: 'Hà Nội',
      metricBadge: `PM2.5 ${hnPm25.toFixed(2).replace('.', ',')} µg/m³`,
      pm25: hnPm25,
      no2: hnNo2,
      usAqi: hnAqi,
      aod: hnAod,
      mode: 'pm25',
      needsN95: hnPm25 > N95_PM25_ALERT_THRESHOLD,
      fogRgb: [234, 150, 72],
      fogOpacity: 0.34,
      particleHex: '#fb923c',
      secondaryHex: '#facc15',
      particleCount: 155,
      turbulence: 1.05,
      summaryVi:
        'Ô nhiễm nền cao nhất (PM2.5 44,80 µg/m³, gấp gần 3 lần chuẩn WHO 15 µg/m³).',
    },
    {
      id: 'haiphong-peak',
      label: 'Hải Phòng · Đỉnh 19/05/2023',
      shortLabel: 'HP Đỉnh 228,02',
      cityVi: 'Hải Phòng',
      metricBadge: `PM2.5 ${hpPm25.toFixed(2).replace('.', ',')} µg/m³`,
      pm25: hpPm25,
      no2: hpNo2,
      usAqi: hpAqi,
      aod: hpAod,
      mode: 'pm25',
      needsN95: hpPm25 > N95_PM25_ALERT_THRESHOLD,
      fogRgb: [168, 85, 247],
      fogOpacity: 0.56,
      particleHex: '#c084fc',
      secondaryHex: '#f43f5e',
      particleCount: 340,
      turbulence: 1.85,
      summaryVi:
        'Ngày cực đoan lịch sử US AQI 280,54 · PM2.5 228,02 µg/m³ — cảnh báo khẩn cấp đeo N95.',
    },
    {
      id: 'hcm-no2',
      label: 'TP.HCM · Quang phổ NO₂',
      shortLabel: 'HCM NO₂ 31,88',
      cityVi: 'TP.HCM (NO₂)',
      metricBadge: `NO₂ ${hcmNo2.toFixed(2).replace('.', ',')} µg/m³`,
      pm25: hcmPm25,
      no2: hcmNo2,
      usAqi: hcmAqi,
      aod: hcmAod,
      mode: 'no2-spectrum',
      needsN95: false,
      fogRgb: [249, 115, 22],
      fogOpacity: 0.32,
      particleHex: '#f97316',
      secondaryHex: '#ef4444',
      particleCount: 130,
      turbulence: 1.3,
      summaryVi:
        'Dấu vân tay giao thông đô thị: NO₂ trung bình 31,88 µg/m³ — cao nhất cả 3 thành phố.',
    },
  ];
}

/**
 * Builds a dynamic real-time Webcam AR preset from the current Open-Meteo LIVE (or fallback)
 * observation for the chosen city.
 */
export function buildLiveArPreset(
  snapshot: LiveCitySnapshot,
): ArPollutantPreset {
  const reading = snapshot.currentNow ?? {
    hourLabel: snapshot.referenceDate,
    us_aqi: snapshot.features.us_aqi,
    pm2_5: snapshot.features.pm2_5,
    nitrogen_dioxide: snapshot.features.nitrogen_dioxide,
    aerosol_optical_depth: snapshot.features.aerosol_optical_depth,
  };

  const pm25 = reading.pm2_5;
  const usAqi = reading.us_aqi;
  const no2 = reading.nitrogen_dioxide;
  const aod = reading.aerosol_optical_depth;
  const isLive = snapshot.source === 'live-api';

  let fogRgb: readonly [number, number, number] = [52, 211, 153];
  let fogOpacity = 0.14;
  let particleHex = '#34d399';
  let secondaryHex = '#38bdf8';
  let particleCount = 68;
  let turbulence = 0.6;

  if (usAqi > 200) {
    fogRgb = [168, 85, 247];
    fogOpacity = 0.54;
    particleHex = '#c084fc';
    secondaryHex = '#f43f5e';
    particleCount = 320;
    turbulence = 1.8;
  } else if (usAqi > 150) {
    fogRgb = [239, 68, 68];
    fogOpacity = 0.44;
    particleHex = '#f87171';
    secondaryHex = '#fb923c';
    particleCount = 240;
    turbulence = 1.45;
  } else if (usAqi > 100) {
    fogRgb = [245, 158, 91];
    fogOpacity = 0.34;
    particleHex = '#fb923c';
    secondaryHex = '#facc15';
    particleCount = 165;
    turbulence = 1.1;
  } else if (usAqi > 50) {
    fogRgb = [246, 211, 101];
    fogOpacity = 0.22;
    particleHex = '#facc15';
    secondaryHex = '#7ee0a3';
    particleCount = 105;
    turbulence = 0.8;
  }

  const timeTag = isLive
    ? `LIVE ${reading.hourLabel} (${snapshot.referenceDate})`
    : `Offline ${snapshot.referenceDate}`;

  return {
    id: 'live-now',
    label: `Ngay lúc này · ${snapshot.cityNameVi}`,
    shortLabel: `LIVE ${snapshot.cityNameVi}`,
    cityVi: snapshot.cityNameVi,
    metricBadge: `PM2.5 ${pm25.toFixed(1).replace('.', ',')} µg/m³ · ${isLive ? reading.hourLabel : 'Fallback'}`,
    pm25,
    no2,
    usAqi,
    aod,
    mode: 'pm25',
    needsN95: pm25 > N95_PM25_ALERT_THRESHOLD,
    fogRgb,
    fogOpacity,
    particleHex,
    secondaryHex,
    particleCount,
    turbulence,
    summaryVi: `${timeTag} tại ${snapshot.cityNameVi}: US AQI ${usAqi.toFixed(1).replace('.', ',')}, PM2.5 ${pm25.toFixed(1).replace('.', ',')} µg/m³, NO₂ ${no2.toFixed(1).replace('.', ',')} µg/m³.`,
  };
}

/**
 * 3 preloaded sky reference photographs resolved strictly through import.meta.env.BASE_URL
 * so GitHub Pages `/air-oi/` loads them reliably in offline/classroom environments.
 */
export function buildSkySampleAssets(
  baseUrl: string = import.meta.env.BASE_URL,
): SkySampleAsset[] {
  const samples: Array<Omit<SkySampleAsset, 'url'>> = [
    {
      id: 'clear-hcm',
      titleVi: 'Trời trong · TP.HCM',
      subtitleVi: 'Tầm nhìn xa tốt, quang học khí quyển thoáng',
      relativePath: 'images/sky/sky-clear-hcm.jpg',
      referenceCityVi: 'TP.HCM',
      referenceAod: 0.347,
      referencePm25: 26.33,
      badgeTone: 'emerald',
    },
    {
      id: 'haze-hanoi',
      titleVi: 'Sương mù nền · Hà Nội',
      subtitleVi: 'Mù quang hóa mùa đông, chân trời bạc màu',
      relativePath: 'images/sky/sky-haze-hanoi.jpg',
      referenceCityVi: 'Hà Nội',
      referenceAod: 0.642,
      referencePm25: 44.8,
      badgeTone: 'amber',
    },
    {
      id: 'severe-haiphong',
      titleVi: 'Mù bụi dày · Hải Phòng 19/05',
      subtitleVi: 'Màn tán xạ sol khí dày che khuất đường chân trời',
      relativePath: 'images/sky/sky-severe-haiphong.jpg',
      referenceCityVi: 'Hải Phòng (Đỉnh)',
      referenceAod: 0.706,
      referencePm25: 228.02,
      badgeTone: 'purple',
    },
  ];

  return samples.map((sample) => ({
    ...sample,
    url: buildDataUrl(sample.relativePath, baseUrl),
  }));
}

export function extractAodCorrelations(bundle?: AirQualityBundle | null): {
  aodAqi: number;
  aodPm25: number;
} {
  const cm = bundle?.aggregates.correlation_matrix;
  if (!cm) {
    return {
      aodAqi: DEFAULT_AOD_AQI_CORR,
      aodPm25: DEFAULT_AOD_PM25_CORR,
    };
  }
  const aodIdx = cm.metrics.indexOf('aerosol_optical_depth');
  const aqiIdx = cm.metrics.indexOf('us_aqi');
  const pmIdx = cm.metrics.indexOf('pm2_5');
  const aodAqi =
    aodIdx >= 0 && aqiIdx >= 0
      ? cm.values[aodIdx]?.[aqiIdx] ?? DEFAULT_AOD_AQI_CORR
      : DEFAULT_AOD_AQI_CORR;
  const aodPm25 =
    aodIdx >= 0 && pmIdx >= 0
      ? cm.values[aodIdx]?.[pmIdx] ?? DEFAULT_AOD_PM25_CORR
      : DEFAULT_AOD_PM25_CORR;
  return { aodAqi, aodPm25 };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Separable O(W*H) sliding-window 2D minimum filter using monotonic queues.
 */
function minFilter2D(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const temp = new Float32Array(width * height);
  const dst = new Float32Array(width * height);
  const qIdx = new Int32Array(Math.max(width, height));

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    let head = 0;
    let tail = 0;

    for (let x = 0; x < Math.min(radius, width); x++) {
      const val = src[rowOff + x];
      while (tail > head && src[rowOff + qIdx[tail - 1]] >= val) {
        tail--;
      }
      qIdx[tail++] = x;
    }

    for (let x = 0; x < width; x++) {
      const right = x + radius;
      if (right < width) {
        const val = src[rowOff + right];
        while (tail > head && src[rowOff + qIdx[tail - 1]] >= val) {
          tail--;
        }
        qIdx[tail++] = right;
      }
      const left = x - radius;
      while (head < tail && qIdx[head] < left) {
        head++;
      }
      temp[rowOff + x] = src[rowOff + qIdx[head]];
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x++) {
    let head = 0;
    let tail = 0;

    for (let y = 0; y < Math.min(radius, height); y++) {
      const val = temp[y * width + x];
      while (tail > head && temp[qIdx[tail - 1] * width + x] >= val) {
        tail--;
      }
      qIdx[tail++] = y;
    }

    for (let y = 0; y < height; y++) {
      const bottom = y + radius;
      if (bottom < height) {
        const val = temp[bottom * width + x];
        while (tail > head && temp[qIdx[tail - 1] * width + x] >= val) {
          tail--;
        }
        qIdx[tail++] = bottom;
      }
      const top = y - radius;
      while (head < tail && qIdx[head] < top) {
        head++;
      }
      dst[y * width + x] = temp[qIdx[head] * width + x];
    }
  }

  return dst;
}

function mapHazeToHeatmapRgb(value01: number): [number, number, number] {
  const t = clamp(value01, 0, 1);
  // Scientific inferno/plasma-inspired palette: deep indigo -> cyan -> amber -> violet-red
  if (t < 0.33) {
    const k = t / 0.33;
    return [
      Math.round(12 + k * 24),
      Math.round(32 + k * 145),
      Math.round(78 + k * 130),
    ];
  }
  if (t < 0.66) {
    const k = (t - 0.33) / 0.33;
    return [
      Math.round(36 + k * 209),
      Math.round(177 - k * 35),
      Math.round(208 - k * 172),
    ];
  }
  const k = (t - 0.66) / 0.34;
  return [
    Math.round(245 - k * 57),
    Math.round(142 - k * 84),
    Math.round(36 + k * 204),
  ];
}

/**
 * Pure Dark Channel Prior (He et al., CVPR 2009) optical haze estimator:
 * 1) Dark channel J_dark(x) = min_{y in patch} min_{c in RGB} I^c(y)
 * 2) Atmospheric light A from top 0.1% brightest dark-channel pixels
 * 3) Transmission map t(x) = 1 - omega * min_{y in patch} min_c (I^c(y) / A^c)
 * 4) Calibrated Haze Score (0..100) + Estimated AOD linked to dataset AOD-AQI correlation (r=0.484)
 */
export function analyzeDarkChannelPrior(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options?: {
    patchRadius?: number;
    omega?: number;
    bundle?: AirQualityBundle | null;
  },
): DcpAnalysisResult {
  const totalPixels = width * height;
  const patchRadius = options?.patchRadius ?? 5;
  const omega = options?.omega ?? 0.95;
  const { aodAqi, aodPm25 } = extractAodCorrelations(options?.bundle);

  if (totalPixels === 0 || rgba.length < totalPixels * 4) {
    return {
      width,
      height,
      darkChannelMean: 0,
      meanTransmission: 1,
      atmosphericLight: { r: 1, g: 1, b: 1, luminance: 1 },
      hazeScore: 0,
      estimatedAod: 0.15,
      datasetAodAqiCorr: aodAqi,
      datasetAodPm25Corr: aodPm25,
      band: 'clear',
      bandLabelVi: 'Trời trong',
      bandAccentHex: '#22c55e',
      n95AdviceVi: 'Khí quyển quang đãng, độ tán xạ bụi mịn thấp.',
      heatmapRgba: new Uint8ClampedArray(0),
    };
  }

  // Step 1: Per-pixel minimum RGB channel
  const minChannel = new Float32Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const o = i * 4;
    const r = rgba[o] / 255;
    const g = rgba[o + 1] / 255;
    const b = rgba[o + 2] / 255;
    minChannel[i] = r < g ? (r < b ? r : b) : g < b ? g : b;
  }

  // Step 2: Patch-wise dark channel
  const darkChannel = minFilter2D(minChannel, width, height, patchRadius);

  // Step 3: Estimate Atmospheric Light A using top 0.1% brightest dark-channel pixels
  let darkSum = 0;
  let maxDark = 0;
  for (let i = 0; i < totalPixels; i++) {
    const v = darkChannel[i];
    darkSum += v;
    if (v > maxDark) maxDark = v;
  }
  const darkChannelMean = darkSum / totalPixels;

  // Use histogram bucket threshold for O(N) top-0.1% selection without full sort
  const bins = new Int32Array(256);
  for (let i = 0; i < totalPixels; i++) {
    bins[Math.min(255, Math.floor(darkChannel[i] * 255))]++;
  }
  const topCount = Math.max(1, Math.floor(totalPixels * 0.001));
  let acc = 0;
  let thresholdBin = 255;
  for (let b = 255; b >= 0; b--) {
    acc += bins[b];
    if (acc >= topCount) {
      thresholdBin = b;
      break;
    }
  }
  const dcThreshold = thresholdBin / 255;

  let bestLum = -1;
  let aR = 0.85;
  let aG = 0.85;
  let aB = 0.85;
  for (let i = 0; i < totalPixels; i++) {
    if (darkChannel[i] >= dcThreshold) {
      const o = i * 4;
      const r = rgba[o] / 255;
      const g = rgba[o + 1] / 255;
      const b = rgba[o + 2] / 255;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum > bestLum) {
        bestLum = lum;
        aR = r;
        aG = g;
        aB = b;
      }
    }
  }
  // Physical atmospheric airlight is near-achromatic sunlight/skylight; floor per-channel A
  // so pure cloudless deep-blue skies don't divide R by near-zero and inflate haze.
  const peakA = Math.max(aR, aG, aB, 0.55);
  const channelFloor = Math.max(0.45, peakA * 0.72);
  const safeAR = Math.max(aR, channelFloor);
  const safeAG = Math.max(aG, channelFloor);
  const safeAB = Math.max(aB, channelFloor);

  // Step 4: Normalized minimum channel & Transmission map t(x)
  const normMinChannel = new Float32Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const o = i * 4;
    const rn = Math.min(1, rgba[o] / 255 / safeAR);
    const gn = Math.min(1, rgba[o + 1] / 255 / safeAG);
    const bn = Math.min(1, rgba[o + 2] / 255 / safeAB);
    normMinChannel[i] = rn < gn ? (rn < bn ? rn : bn) : gn < bn ? gn : bn;
  }

  const normDark = minFilter2D(normMinChannel, width, height, patchRadius);
  const heatmapRgba = new Uint8ClampedArray(totalPixels * 4);
  let transSum = 0;

  for (let i = 0; i < totalPixels; i++) {
    const tVal = clamp(1 - omega * normDark[i], 0.05, 1);
    transSum += tVal;
    const hazeIntensity = clamp(
      darkChannel[i] * 0.45 + (1 - tVal) * 0.55,
      0,
      1,
    );
    const [hr, hg, hb] = mapHazeToHeatmapRgb(hazeIntensity);
    const o = i * 4;
    heatmapRgba[o] = hr;
    heatmapRgba[o + 1] = hg;
    heatmapRgba[o + 2] = hb;
    heatmapRgba[o + 3] = 255;
  }

  const meanTransmission = transSum / totalPixels;
  const rawComposite = darkChannelMean * 0.45 + (1 - meanTransmission) * 0.55;
  const hazeScore = Math.round(clamp(rawComposite * 108, 0, 100));

  // Beer-Lambert optical link: AOD scales monotonically with haze density (aligned to HCM 0.35 / HN 0.64 / HP 0.71+)
  const estimatedAod = Number(
    clamp(0.16 + (hazeScore / 100) * 0.84, 0.16, 1.08).toFixed(3),
  );

  let band: DcpAnalysisResult['band'];
  let bandLabelVi: string;
  let bandAccentHex: string;
  let n95AdviceVi: string;

  if (hazeScore < 38) {
    band = 'clear';
    bandLabelVi = 'Trời trong · Độ mù thấp';
    bandAccentHex = '#22c55e';
    n95AdviceVi =
      'Độ truyền sáng khí quyển cao (tương đương nhóm ngày thoáng tại TP.HCM, AOD ~0,35).';
  } else if (hazeScore < 70) {
    band = 'moderate';
    bandLabelVi = 'Mù đô thị · Tán xạ sol khí trung bình–cao';
    bandAccentHex = '#f59e0b';
    n95AdviceVi =
      'Tán xạ bụi mịn rõ rệt (tiệm cận nền Hà Nội AOD ~0,64). Nên mang sẵn khẩu trang lọc bụi.';
  } else {
    band = 'severe';
    bandLabelVi = 'Mù bụi dày · Cảnh báo sol khí cực đoan';
    bandAccentHex = '#c084fc';
    n95AdviceVi =
      'Màn mù suy giảm truyền sáng mạnh (tiệm cận đỉnh Hải Phòng AOD >0,70). Khuyến nghị đeo N95.';
  }

  return {
    width,
    height,
    darkChannelMean: Number(darkChannelMean.toFixed(4)),
    meanTransmission: Number(meanTransmission.toFixed(4)),
    atmosphericLight: {
      r: Number(safeAR.toFixed(3)),
      g: Number(safeAG.toFixed(3)),
      b: Number(safeAB.toFixed(3)),
      luminance: Number(
        (0.299 * safeAR + 0.587 * safeAG + 0.114 * safeAB).toFixed(3),
      ),
    },
    hazeScore,
    estimatedAod,
    datasetAodAqiCorr: aodAqi,
    datasetAodPm25Corr: aodPm25,
    band,
    bandLabelVi,
    bandAccentHex,
    n95AdviceVi,
    heatmapRgba,
  };
}
