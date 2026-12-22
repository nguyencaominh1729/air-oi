import type { AqiCategory, CityId } from '../types/airQuality';

export interface AqiVisualStyle {
  category: AqiCategory;
  labelVi: string;
  hex: string;
  glowRgba: string;
  badgeClass: string;
  textClass: string;
  barClass: string;
}

export function getAqiStyle(aqi: number): AqiVisualStyle {
  if (aqi <= 50) {
    return {
      category: 'Good',
      labelVi: 'Tốt',
      hex: '#22c55e',
      glowRgba: 'rgba(34, 197, 94, 0.35)',
      badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      textClass: 'text-emerald-300',
      barClass: 'bg-emerald-500',
    };
  }
  if (aqi <= 100) {
    return {
      category: 'Moderate',
      labelVi: 'Trung bình',
      hex: '#eab308',
      glowRgba: 'rgba(234, 179, 8, 0.35)',
      badgeClass: 'border-amber-400/40 bg-amber-400/15 text-amber-200',
      textClass: 'text-amber-300',
      barClass: 'bg-amber-400',
    };
  }
  if (aqi <= 150) {
    return {
      category: 'Unhealthy for Sensitive Groups',
      labelVi: 'Kém (Nhạy cảm)',
      hex: '#f97316',
      glowRgba: 'rgba(249, 115, 22, 0.38)',
      badgeClass: 'border-orange-500/40 bg-orange-500/15 text-orange-300',
      textClass: 'text-orange-300',
      barClass: 'bg-orange-500',
    };
  }
  if (aqi <= 200) {
    return {
      category: 'Unhealthy',
      labelVi: 'Xấu',
      hex: '#ef4444',
      glowRgba: 'rgba(239, 68, 68, 0.42)',
      badgeClass: 'border-red-500/40 bg-red-500/15 text-red-300',
      textClass: 'text-red-400',
      barClass: 'bg-red-500',
    };
  }
  return {
    category: 'Very Unhealthy',
    labelVi: 'Rất xấu',
    hex: '#a855f7',
    glowRgba: 'rgba(168, 85, 247, 0.45)',
    badgeClass: 'border-purple-500/45 bg-purple-500/20 text-purple-200',
    textClass: 'text-purple-300',
    barClass: 'bg-purple-500',
  };
}

export interface CityBrandStyle {
  stroke: string;
  fill: string;
  chipClass: string;
  textClass: string;
  borderClass: string;
  dotClass: string;
  nameVi: string;
  shortVi: string;
}

export const CITY_BRAND_COLORS: Record<CityId, CityBrandStyle> = {
  Hanoi: {
    stroke: '#38BDF8',
    fill: 'rgba(56, 189, 248, 0.16)',
    chipClass: 'border-sky-400/50 bg-sky-400/15 text-sky-100',
    textClass: 'text-[#38BDF8]',
    borderClass: 'border-[#38BDF8]/45',
    dotClass: 'bg-[#38BDF8]',
    nameVi: 'Hà Nội',
    shortVi: 'HN',
  },
  Haiphong: {
    stroke: '#FB923C',
    fill: 'rgba(251, 146, 60, 0.16)',
    chipClass: 'border-orange-400/50 bg-orange-400/15 text-orange-100',
    textClass: 'text-[#FB923C]',
    borderClass: 'border-[#FB923C]/45',
    dotClass: 'bg-[#FB923C]',
    nameVi: 'Hải Phòng',
    shortVi: 'HP',
  },
  'Ho Chi Minh City': {
    stroke: '#34D399',
    fill: 'rgba(52, 211, 153, 0.16)',
    chipClass: 'border-emerald-400/50 bg-emerald-400/15 text-emerald-100',
    textClass: 'text-[#34D399]',
    borderClass: 'border-[#34D399]/45',
    dotClass: 'bg-[#34D399]',
    nameVi: 'TP.HCM',
    shortVi: 'HCM',
  },
};

export const AQI_CATEGORY_META: ReadonlyArray<{
  key: AqiCategory;
  shortVi: string;
  color: string;
}> = [
  { key: 'Good', shortVi: 'Tốt', color: '#22c55e' },
  { key: 'Moderate', shortVi: 'TB', color: '#eab308' },
  { key: 'Unhealthy for Sensitive Groups', shortVi: 'Kém', color: '#f97316' },
  { key: 'Unhealthy', shortVi: 'Xấu', color: '#ef4444' },
  { key: 'Very Unhealthy', shortVi: 'Rất xấu', color: '#a855f7' },
];
