import type { CityId } from '../../types/airQuality';

export interface StageCoord {
  x: number;
  z: number;
}

// Project geographic Vietnam coordinates (lat 8.4..23.4, lon 102.1..109.5)
// cleanly onto a centered 3D stage platform (North = -Z, South = +Z, East = +X)
const CENTER_LON = 106.2;
const CENTER_LAT = 16.0;
const SCALE_X = 1.38;
const SCALE_Z = 1.25;

export function latLonToStageXZ(lat: number, lon: number): StageCoord {
  return {
    x: (lon - CENTER_LON) * SCALE_X,
    z: -(lat - CENTER_LAT) * SCALE_Z,
  };
}

// Stylized Vietnam mainland silhouette [lat, lon] clockwise from North
const VIETNAM_MAINLAND_LATLON: ReadonlyArray<readonly [number, number]> = [
  [23.35, 105.32],
  [22.95, 106.75],
  [21.55, 108.05],
  [20.85, 106.85],
  [20.25, 106.55],
  [19.75, 105.92],
  [18.75, 105.75],
  [17.95, 106.48],
  [16.85, 107.18],
  [16.12, 108.28],
  [15.25, 108.95],
  [13.85, 109.28],
  [12.88, 109.46],
  [11.62, 109.18],
  [10.88, 108.15],
  [10.35, 107.08],
  [9.58, 106.58],
  [8.65, 104.88],
  [9.25, 104.78],
  [10.18, 105.05],
  [10.52, 104.45],
  [11.05, 105.28],
  [11.58, 105.98],
  [12.35, 107.55],
  [14.42, 107.58],
  [15.65, 107.32],
  [16.65, 106.58],
  [17.95, 105.68],
  [19.15, 104.45],
  [20.42, 104.08],
  [21.38, 102.98],
  [22.42, 102.18],
  [22.78, 103.85],
  [23.35, 105.32],
];

// Phu Quoc island & offshore archipelagos markers for geographic completeness
const PHU_QUOC_LATLON: ReadonlyArray<readonly [number, number]> = [
  [10.42, 103.88],
  [10.38, 104.05],
  [10.02, 104.02],
  [10.08, 103.85],
  [10.42, 103.88],
];

export const VIETNAM_OUTLINE_XZ: readonly StageCoord[] =
  VIETNAM_MAINLAND_LATLON.map(([lat, lon]) => latLonToStageXZ(lat, lon));

export const PHU_QUOC_OUTLINE_XZ: readonly StageCoord[] = PHU_QUOC_LATLON.map(
  ([lat, lon]) => latLonToStageXZ(lat, lon),
);

// Slight horizontal visual separation between Hanoi and Haiphong so both
// towers & particle storms read crisply side-by-side in 3D while preserving geography
export const CITY_STAGE_POSITIONS: Record<CityId, StageCoord> = {
  Hanoi: { x: -1.15, z: -6.35 },
  Haiphong: { x: 1.35, z: -5.85 },
  'Ho Chi Minh City': { x: 0.65, z: 6.45 },
};

export const ARCHIPELAGO_MARKERS: ReadonlyArray<{
  label: string;
  pos: StageCoord;
}> = [
  { label: 'Hoàng Sa', pos: latLonToStageXZ(16.5, 111.6) },
  { label: 'Trường Sa', pos: latLonToStageXZ(10.7, 113.5) },
];
