export type CityId = 'Hanoi' | 'Haiphong' | 'Ho Chi Minh City';

export type CityIndex = 0 | 1 | 2;

export type AqiCategory =
  | 'Good'
  | 'Moderate'
  | 'Unhealthy for Sensitive Groups'
  | 'Unhealthy'
  | 'Very Unhealthy';

export type SeasonName = 'Spring' | 'Summer' | 'Fall' | 'Winter';

export type MonthKey =
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | '11'
  | '12';

export type WhoMetricKey =
  | 'pm2_5'
  | 'pm10'
  | 'carbon_monoxide'
  | 'nitrogen_dioxide'
  | 'sulphur_dioxide'
  | 'ozone';

export type PollutantMetricKey =
  | WhoMetricKey
  | 'aerosol_optical_depth'
  | 'dust'
  | 'uv_index'
  | 'us_aqi'
  | 'european_aqi';

export type MlNumericFeatureName =
  | 'us_aqi'
  | 'pm2_5'
  | 'pm10'
  | 'carbon_monoxide'
  | 'nitrogen_dioxide'
  | 'sulphur_dioxide'
  | 'ozone'
  | 'aerosol_optical_depth'
  | 'uv_index'
  | 'aqi_lag1'
  | 'pm25_lag1'
  | 'month';

export type MlFeatureName =
  | MlNumericFeatureName
  | 'city_name_Hanoi'
  | 'city_name_Haiphong'
  | 'city_name_Ho Chi Minh City';

export interface DailyKeyLegend {
  d: string;
  c: string;
  aqi: string;
  eaqi: string;
  pm25: string;
  pm10: string;
  co: string;
  no2: string;
  so2: string;
  o3: string;
  aod: string;
  dust: string;
  uv: string;
  z: string;
}

export interface BundleMeta {
  title: string;
  total_records: number;
  raw_records: number;
  dropped_missing_records: number;
  date_start: string;
  date_end: string;
  city_order: CityId[];
  incomplete_years: number[];
  who_2021_limits: Record<WhoMetricKey, number>;
  daily_key_legend: DailyKeyLegend;
}

export interface CityMeans {
  pm2_5: number;
  pm10: number;
  carbon_monoxide: number;
  nitrogen_dioxide: number;
  sulphur_dioxide: number;
  ozone: number;
  aerosol_optical_depth: number;
  dust: number;
  uv_index: number;
  european_aqi: number;
}

export interface CitySummary {
  id: CityId;
  name_vi: string;
  region: string;
  geoname_id: number;
  latitude: number;
  longitude: number;
  population: number;
  days: number;
  aqi_mean: number;
  aqi_std: number;
  aqi_min: number;
  aqi_max: number;
  aqi_max_date: string;
  aqi_q1: number;
  aqi_median: number;
  aqi_q3: number;
  aqi_iqr: number;
  aqi_p95: number;
  days_over_150: number;
  pct_over_150: number;
  days_over_200: number;
  means: CityMeans;
}

export interface AqiCategoryStat {
  days: number;
  pct: number;
}

export interface TopWorstDay {
  date: string;
  city: CityId;
  us_aqi: number;
  european_aqi: number;
  pm2_5: number;
  pm10: number;
  co: number;
  no2: number;
  aod: number;
}

export interface MonthlySeriesPoint {
  ym: string;
  year: number;
  month: number;
  city: CityId;
  us_aqi: number;
  pm2_5: number;
  pm10: number;
  no2: number;
  aod: number;
  days: number;
}

export interface ZScoreOutlierStat {
  metric: PollutantMetricKey;
  outlier_days: number;
  outlier_pct: number;
  max_z: number;
}

export interface PmRatioStat {
  city: CityId;
  mean: number;
  std: number;
  q25: number;
  median: number;
  q75: number;
  pct_over_07: number;
}

export interface WhoExceedanceItem {
  metric: WhoMetricKey;
  who_limit: number;
  exceed_days: number;
  total_days: number;
  exceed_pct: number;
  by_city: Record<CityId, AqiCategoryStat>;
}

export interface MeanP95Stat {
  mean: number;
  p95: number;
}

export interface CorrelationMatrix {
  metrics: PollutantMetricKey[];
  values: number[][];
}

export interface HpPeakWeekDay {
  date: string;
  Hanoi: number;
  Haiphong: number;
  'Ho Chi Minh City': number;
}

export interface BundleAggregates {
  aqi_categories: Record<CityId, Record<AqiCategory, AqiCategoryStat>>;
  top10_worst: TopWorstDay[];
  pivot_month: Record<CityId, Record<MonthKey, number>>;
  pivot_season: Record<CityId, Record<SeasonName, number>>;
  pivot_year: Record<CityId, Record<string, number>>;
  pivot_year_month: Record<string, Record<MonthKey, number | null>>;
  monthly_series: MonthlySeriesPoint[];
  zscore_outliers: ZScoreOutlierStat[];
  pm_ratio_numpy: PmRatioStat[];
  who_exceedance: WhoExceedanceItem[];
  mean_p95_by_city: Record<PollutantMetricKey, Record<CityId, MeanP95Stat>>;
  correlation_matrix: CorrelationMatrix;
  hp_peak_week: HpPeakWeekDay[];
}

export interface MlModelMetric {
  model: string;
  mae: number;
  rmse: number;
  r2: number;
}

export interface FeatureImportance {
  feature: MlFeatureName;
  importance: number;
}

export interface TestPredictionPoint {
  date: string;
  actual: number;
  rf: number;
  lr: number;
}

export interface FeatureStatSummary {
  min: number;
  p5: number;
  mean: number;
  p95: number;
  max: number;
}

export interface LinearRegressionModel {
  features: MlFeatureName[];
  intercept: number;
  coefficients: number[];
  train_means: number[];
}

export interface BundleMl {
  split_date: string;
  train_size: number;
  test_size: number;
  features: MlFeatureName[];
  metrics: MlModelMetric[];
  feature_importances: FeatureImportance[];
  test_60_days: Record<CityId, TestPredictionPoint[]>;
  feature_stats: Record<CityId, Record<MlNumericFeatureName, FeatureStatSummary>>;
  linear_regression: LinearRegressionModel;
}

export interface DailyRecord {
  d: string;
  c: CityIndex;
  aqi: number;
  eaqi: number;
  pm25: number;
  pm10: number;
  co: number;
  no2: number;
  so2: number;
  o3: number;
  aod: number;
  dust: number;
  uv: number;
  z: boolean;
}

export interface AirQualityBundle {
  meta: BundleMeta;
  cities: CitySummary[];
  aggregates: BundleAggregates;
  ml: BundleMl;
  daily: DailyRecord[];
}

export type RfLeafNode = [value: number];

export type RfSplitNode = [
  featureIdx: number,
  threshold: number,
  leftIdx: number,
  rightIdx: number,
];

export type RfTreeNode = RfLeafNode | RfSplitNode;

export type RfTree = RfTreeNode[];

export interface RfModel {
  model_type: 'RandomForestRegressor';
  features: MlFeatureName[];
  n_estimators: number;
  trees: RfTree[];
}

export interface LinearFeatureContribution {
  feature: MlFeatureName;
  value: number;
  mean: number;
  coefficient: number;
  contribution: number;
}

export interface LinearExplanation {
  baseline: number;
  prediction: number;
  contributions: LinearFeatureContribution[];
}
