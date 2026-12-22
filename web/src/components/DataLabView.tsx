import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Database,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import type { AirQualityBundle, CityId, RfModel } from '../types/airQuality';
import type { QuickJumpCommand } from '../lib/navigation';
import {
  AQI_CATEGORY_META,
  CITY_BRAND_COLORS,
  getAqiStyle,
} from '../lib/aqiScale';
import { loadRfModel } from '../lib/dataLoader';
import { scrollToTargetAndHighlight } from '../lib/scrollHighlight';
import type { StoryChapterId } from '../lib/stageStory';
import { MlLabSection } from './lab/MlLabSection';
import { NumpyAnalyticsSection } from './lab/NumpyAnalyticsSection';
import { OpenMeteoLiveCard } from './lab/OpenMeteoLiveCard';
import { PeakAndWhoSection } from './lab/PeakAndWhoSection';
import { Pm25AqiScatter } from './lab/Pm25AqiScatter';
import { SeasonalityHeatmap } from './lab/SeasonalityHeatmap';
import {
  TimeSeriesExplorer,
  type SeriesMetricKey,
} from './lab/TimeSeriesExplorer';

const AtmosphericBackdrop = lazy(() =>
  import('./three/AtmosphericBackdrop').then((m) => ({
    default: m.AtmosphericBackdrop,
  })),
);

const numberFormatter = new Intl.NumberFormat('vi-VN');

function formatPopulationMillions(pop: number): string {
  return `${(pop / 1_000_000).toFixed(2).replace('.', ',')} triệu`;
}

function formatDateVi(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

interface DataLabViewProps {
  bundle: AirQualityBundle | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  activeCommand: QuickJumpCommand | null;
  commandSeq: number;
  onClearCommand: () => void;
  onOpenStageScene: (
    scene: 'storytelling' | 'n95',
    chapter?: StoryChapterId,
  ) => void;
}

export function DataLabView({
  bundle,
  loading,
  error,
  onRetry,
  activeCommand,
  commandSeq,
  onClearCommand,
  onOpenStageScene,
}: DataLabViewProps) {
  const [focusedCity, setFocusedCity] = useState<CityId>('Hanoi');
  const [seriesMetric, setSeriesMetric] = useState<SeriesMetricKey>('us_aqi');
  const [highlightedSeriesCity, setHighlightedSeriesCity] =
    useState<CityId | null>(null);
  const [heroPaused, setHeroPaused] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // Shared lazy-loaded RF model state (never fetched on initial page load)
  const [rfModel, setRfModel] = useState<RfModel | null>(null);
  const [rfLoading, setRfLoading] = useState(false);
  const [rfError, setRfError] = useState<string | null>(null);

  const ensureRfModel = useCallback(async (): Promise<RfModel | null> => {
    if (rfModel) return rfModel;
    setRfLoading(true);
    setRfError(null);
    try {
      const loaded = await loadRfModel();
      setRfModel(loaded);
      return loaded;
    } catch (err: unknown) {
      setRfError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setRfLoading(false);
    }
  }, [rfModel]);

  const jumpToTarget = useCallback(
    (targetId: string, accentHex: string, announcement: string) => {
      window.requestAnimationFrame(() => {
        void scrollToTargetAndHighlight(targetId, accentHex, () => {
          setLiveAnnouncement(announcement);
        });
      });
    },
    [],
  );

  // Wire all 5 Mode 1 commands in CommandPalette.tsx (Ctrl+K) with smooth scroll & highlight
  useEffect(() => {
    if (!activeCommand || activeCommand.mode !== 'lab' || !bundle) return;

    if (activeCommand.id === 'hanoi-baseline') {
      setFocusedCity('Hanoi');
      setSeriesMetric('us_aqi');
      setHighlightedSeriesCity('Hanoi');
      jumpToTarget(
        'city-card-Hanoi',
        CITY_BRAND_COLORS.Hanoi.stroke,
        'Đã di chuyển đến thẻ KPI Hà Nội ô nhiễm nền.',
      );
    } else if (activeCommand.id === 'haiphong-peak') {
      setFocusedCity('Haiphong');
      setHighlightedSeriesCity(null);
      jumpToTarget(
        'section-haiphong-peak',
        CITY_BRAND_COLORS.Haiphong.stroke,
        'Đã di chuyển đến biểu đồ tuần lan truyền Hải Phòng 19/05/2023.',
      );
    } else if (activeCommand.id === 'hcmc-no2') {
      setFocusedCity('Ho Chi Minh City');
      setSeriesMetric('no2');
      setHighlightedSeriesCity('Ho Chi Minh City');
      jumpToTarget(
        'section-timeseries',
        CITY_BRAND_COLORS['Ho Chi Minh City'].stroke,
        'Đã chuyển chuỗi thời gian sang NO2 và nổi bật TP.HCM.',
      );
    } else if (activeCommand.id === 'who-2021') {
      setHighlightedSeriesCity(null);
      jumpToTarget(
        'section-who-2021',
        '#34D399',
        'Đã di chuyển đến khối đối chiếu chuẩn WHO 2021.',
      );
    } else if (activeCommand.id === 'rf-model') {
      setHighlightedSeriesCity(null);
      void ensureRfModel();
      jumpToTarget(
        'section-rf-model',
        '#34D399',
        'Đã kích hoạt và di chuyển đến phòng thí nghiệm Random Forest.',
      );
    }
  }, [activeCommand, commandSeq, bundle, ensureRfModel, jumpToTarget]);

  const focusedCitySummary =
    bundle?.cities.find((c) => c.id === focusedCity) ?? bundle?.cities[0];
  const focusedBrand = CITY_BRAND_COLORS[focusedCity];
  const heroAqi = focusedCitySummary?.aqi_mean ?? 118.06;
  const heroStyle = getAqiStyle(heroAqi);

  const hnCity = bundle?.cities.find((c) => c.id === 'Hanoi');
  const hpCity = bundle?.cities.find((c) => c.id === 'Haiphong');
  const hcmCity = bundle?.cities.find((c) => c.id === 'Ho Chi Minh City');

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-6 sm:px-6 sm:py-8">
      {/* Screen-reader live region for Command Palette navigation */}
      <div className="sr-only" role="status" aria-live="polite">
        {liveAnnouncement}
      </div>

      {/* Quick-Jump Confirmation Strip */}
      {activeCommand && activeCommand.mode === 'lab' && (
        <div className="flex items-start justify-between gap-4 rounded-2xl border border-sky-400/40 bg-sky-500/10 px-4 py-3 text-sm text-sky-100 backdrop-blur-md">
          <div className="flex items-start gap-3">
            <Terminal
              className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">
                Đích nhảy nhanh: {activeCommand.label}
              </p>
              <p className="mt-0.5 text-xs text-sky-100/80">
                {activeCommand.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClearCommand}
            aria-label="Đóng thông báo nhảy nhanh"
            className="cursor-pointer rounded-md p-1 text-sky-200/80 transition-colors hover:bg-sky-400/20 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Atmospheric Dark-Editorial Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-700/80 bg-slate-950/95 shadow-2xl">
        <Suspense fallback={null}>
          <AtmosphericBackdrop
            accentHex={focusedBrand.stroke}
            aqiIntensity={heroAqi}
            paused={heroPaused}
          />
        </Suspense>

        {/* High-contrast scrim tuned for lecture hall projectors */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-slate-950/92 via-slate-950/75 to-slate-950/55"
        />

        <div className="relative z-10 flex flex-col gap-6 p-6 sm:p-8 lg:p-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-slate-700/90 bg-slate-950/85 px-3.5 py-1 font-mono text-[11px] font-medium text-slate-200 backdrop-blur-md">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: focusedBrand.stroke }}
              />
              <span className="font-bold text-[#38BDF8]">
                MODE 1 · DATA SCIENCE &amp; ML LAB
              </span>
              {bundle && (
                <span className="text-slate-300">
                  · {numberFormatter.format(bundle.meta.total_records)} ngày ·{' '}
                  {bundle.meta.date_start} → {bundle.meta.date_end}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setHeroPaused((p) => !p)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-950/80 px-3 py-1 text-[11px] font-medium text-slate-200 backdrop-blur-md transition-colors hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              {heroPaused ? (
                <>
                  <Play className="h-3 w-3 text-[#34D399]" aria-hidden="true" />
                  <span>Chạy nền 3D</span>
                </>
              ) : (
                <>
                  <Pause className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
                  <span>Dừng nền 3D</span>
                </>
              )}
            </button>
          </div>

          <div className="grid items-end gap-6 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <h1 className="text-3xl font-extrabold tracking-tight text-slate-50 sm:text-4xl lg:text-5xl lg:leading-[1.12]">
                Nhịp Thở Khí Quyển Việt Nam{' '}
                <span className="bg-gradient-to-r from-[#38BDF8] via-[#FB923C] to-[#34D399] bg-clip-text text-transparent">
                  2022–2026
                </span>
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-200 sm:text-base">
                Khám phá{' '}
                <strong className="font-mono text-white">
                  {bundle
                    ? numberFormatter.format(bundle.meta.total_records)
                    : '3.882'}
                </strong>{' '}
                ngày quan trắc thật tại{' '}
                <strong className="text-[#38BDF8]">Hà Nội</strong>,{' '}
                <strong className="text-[#FB923C]">Hải Phòng</strong> &amp;{' '}
                <strong className="text-[#34D399]">TP.HCM</strong> — phân tích
                Pandas/NumPy, chuẩn WHO 2021 và suy luận Random Forest 150 cây
                trực tiếp trên trình duyệt.
              </p>

              {/* Editorial chapter jump bar + 3D stage triggers */}
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenStageScene('storytelling', 'overview')}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-[#38BDF8] px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg shadow-sky-500/25 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Mở Sân khấu 3D</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenStageScene('n95')}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-slate-700/90 bg-slate-900/85 px-4 py-2.5 text-sm font-semibold text-slate-100 backdrop-blur-md transition-colors hover:border-[#34D399]/60 hover:text-emerald-200 focus-visible:outline-2 focus-visible:outline-emerald-400"
                >
                  <Shield className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
                  <span>Chơi Khiên N95</span>
                </button>

                {bundle && (
                  <div className="flex flex-wrap items-center gap-1.5 pl-1 font-mono text-[11px]">
                    {(
                      [
                        { id: 'section-timeseries', label: 'Scrubber' },
                        { id: 'section-seasonality', label: 'Mùa vụ' },
                        { id: 'section-numpy-stats', label: 'NumPy' },
                        { id: 'section-scatter', label: 'Scatter' },
                        { id: 'section-rf-model', label: 'RF Lab' },
                        { id: 'section-live-api', label: 'LIVE API' },
                      ] as const
                    ).map((nav) => (
                      <button
                        key={nav.id}
                        type="button"
                        onClick={() =>
                          jumpToTarget(
                            nav.id,
                            '#38BDF8',
                            `Đã di chuyển đến mục ${nav.label}.`,
                          )
                        }
                        className="cursor-pointer rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-1.5 text-slate-300 transition-colors hover:border-sky-400/60 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                      >
                        {nav.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right mini telemetry focus card */}
            {focusedCitySummary && (
              <div
                className="glass-panel rounded-2xl p-4 lg:col-span-4"
                style={{
                  borderTopWidth: '3px',
                  borderTopColor: focusedBrand.stroke,
                }}
              >
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span className="font-mono uppercase tracking-wider">
                    Tâm điểm khí quyển
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-semibold ${heroStyle.badgeClass}`}
                  >
                    {heroStyle.labelVi}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span
                    className="text-lg font-bold"
                    style={{ color: focusedBrand.stroke }}
                  >
                    {focusedCitySummary.name_vi}
                  </span>
                  <span
                    className="font-mono text-3xl font-extrabold tabular-nums"
                    style={{ color: heroStyle.hex }}
                  >
                    {focusedCitySummary.aqi_mean.toFixed(2)}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 border-t border-slate-800/90 pt-2.5 font-mono text-xs text-slate-200 tabular-nums">
                  <div>
                    <span className="block text-[10px] text-slate-400">
                      Trung vị
                    </span>
                    {focusedCitySummary.aqi_median.toFixed(1)}
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">
                      PM2.5 TB
                    </span>
                    {focusedCitySummary.means.pm2_5.toFixed(1)}
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">
                      NO2 TB
                    </span>
                    {focusedCitySummary.means.nitrogen_dioxide.toFixed(1)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Loading & Error states */}
      {loading && (
        <div aria-live="polite" className="grid gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-64 animate-pulse rounded-3xl border border-slate-800 bg-slate-900/70"
            />
          ))}
        </div>
      )}

      {error && !loading && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-red-500/40 bg-red-950/35 p-5"
        >
          <div className="flex items-start gap-3">
            <AlertCircle
              className="mt-0.5 h-5 w-5 shrink-0 text-red-400"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-sm font-semibold text-red-200">
                Không tải được air_quality_bundle.json
              </h2>
              <p className="mt-1 font-mono text-xs text-red-300/80">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-red-400/40 bg-red-500/20 px-4 py-2 text-xs font-semibold text-red-100 hover:bg-red-500/30"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Thử tải lại
          </button>
        </div>
      )}

      {/* Full Interactive Mode 1 Data Science & ML Lab Content */}
      {bundle && !loading && (
        <>
          {/* CHAPTER 01: OVERVIEW & 3 NGHỊCH LÝ */}
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-2.5 py-1 font-mono text-xs font-bold text-[#38BDF8]">
                  01
                </span>
                <div>
                  <h2 className="text-lg font-extrabold tracking-tight text-slate-50 sm:text-xl">
                    Tổng quan 3 Đô thị &amp; 3 Nghịch lý Dữ liệu
                  </h2>
                  <p className="flex items-center gap-1.5 font-mono text-[11px] text-slate-400">
                    <Database className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                    <span>
                      {numberFormatter.format(bundle.meta.total_records)} dòng sạch (loại{' '}
                      {bundle.meta.dropped_missing_records} dòng thiếu từ{' '}
                      {numberFormatter.format(bundle.meta.raw_records)} dòng gốc)
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#38BDF8]" /> Hà Nội
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#FB923C]" /> Hải Phòng
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#34D399]" /> TP.HCM
                </span>
              </div>
            </div>
            <div className="editorial-rule" />

            {/* 3 City KPI Cards (Population, AQI Mean, Median, IQR, Days > 150, Max Peak) */}
            <section id="section-cities" className="scroll-mt-24">
              <div className="grid gap-4 md:grid-cols-3">
                {bundle.cities.map((city) => {
                  const brand = CITY_BRAND_COLORS[city.id];
                  const st = getAqiStyle(city.aqi_mean);
                  const isSelected = focusedCity === city.id;
                  const categories = bundle.aggregates.aqi_categories[city.id];

                  return (
                    <button
                      id={`city-card-${city.id}`}
                      key={city.id}
                      type="button"
                      onClick={() => setFocusedCity(city.id)}
                      aria-pressed={isSelected}
                      style={{
                        borderTopWidth: '3px',
                        borderTopColor: brand.stroke,
                      }}
                      className={`glass-panel scroll-mt-24 cursor-pointer rounded-3xl p-5 text-left transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                        isSelected
                          ? 'ring-2 ring-white/35'
                          : 'hover:border-slate-600/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
                            <MapPin
                              className="h-3.5 w-3.5"
                              style={{ color: brand.stroke }}
                              aria-hidden="true"
                            />
                            <span>Miền {city.region}</span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1 font-mono text-slate-200">
                              <Users className="h-3 w-3 text-slate-400" aria-hidden="true" />
                              {formatPopulationMillions(city.population)}
                            </span>
                          </div>
                          <h3 className="mt-1 text-xl font-extrabold text-slate-50">
                            {city.name_vi}
                          </h3>
                        </div>

                        <div className="text-right">
                          <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-400">
                            US AQI TB
                          </span>
                          <span
                            className="font-mono text-2xl font-extrabold tabular-nums"
                            style={{ color: brand.stroke }}
                          >
                            {city.aqi_mean.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {/* Core 6 KPI Metrics Grid */}
                      <dl className="mt-4 grid grid-cols-2 gap-2.5 rounded-2xl border border-slate-800/90 bg-slate-950/75 p-3 text-xs">
                        <div>
                          <dt className="text-[11px] text-slate-400">Dân số</dt>
                          <dd className="mt-0.5 font-mono font-bold text-slate-100 tabular-nums">
                            {numberFormatter.format(city.population)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-slate-400">
                            Trung vị (Median)
                          </dt>
                          <dd className="mt-0.5 font-mono font-bold text-slate-100 tabular-nums">
                            {city.aqi_median.toFixed(2)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-slate-400">
                            IQR (Q1–Q3)
                          </dt>
                          <dd className="mt-0.5 font-mono font-bold text-slate-100 tabular-nums">
                            {city.aqi_iqr.toFixed(2)}{' '}
                            <span className="text-[10px] font-normal text-slate-400">
                              ({city.aqi_q1.toFixed(0)}–{city.aqi_q3.toFixed(0)})
                            </span>
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-slate-400">
                            Ngày &gt; 150
                          </dt>
                          <dd className="mt-0.5 font-mono font-bold text-amber-300 tabular-nums">
                            {city.days_over_150} ngày{' '}
                            <span className="text-[10px] font-normal text-amber-200/80">
                              ({city.pct_over_150.toFixed(1)}%)
                            </span>
                          </dd>
                        </div>
                        <div className="col-span-2 flex items-center justify-between border-t border-slate-800/80 pt-2">
                          <div>
                            <dt className="text-[11px] text-slate-400">
                              Đỉnh cực đại (Max)
                            </dt>
                            <dd className="mt-0.5 font-mono font-bold text-slate-50 tabular-nums">
                              <span style={{ color: getAqiStyle(city.aqi_max).hex }}>
                                {city.aqi_max.toFixed(2)}
                              </span>{' '}
                              <span className="text-[11px] font-normal text-slate-400">
                                ({formatDateVi(city.aqi_max_date)})
                              </span>
                            </dd>
                          </div>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${st.badgeClass}`}
                          >
                            {st.labelVi}
                          </span>
                        </div>
                      </dl>

                      {/* 5-level EPA AQI Category Stacked Distribution Bar */}
                      <div className="mt-3.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-300">
                          <span>Phân bố 5 mức EPA ({city.days} ngày)</span>
                          <span className="font-mono text-slate-400">
                            NO2 TB:{' '}
                            <strong className="text-slate-200">
                              {city.means.nitrogen_dioxide.toFixed(1)}
                            </strong>
                          </span>
                        </div>
                        <div className="mt-1.5 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-900">
                          {AQI_CATEGORY_META.map((cat) => {
                            const pct = categories[cat.key]?.pct ?? 0;
                            if (pct <= 0) return null;
                            return (
                              <div
                                key={cat.key}
                                title={`${cat.shortVi}: ${pct.toFixed(1)}%`}
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: cat.color,
                                }}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 3 Paradoxes Interactive Editorial Cards */}
            <section
              id="section-paradoxes"
              aria-label="Ba nghịch lý nổi bật trong dữ liệu không khí"
              className="grid gap-4 md:grid-cols-3"
            >
              <button
                type="button"
                onClick={() => {
                  setFocusedCity('Hanoi');
                  jumpToTarget(
                    'city-card-Hanoi',
                    '#38BDF8',
                    'Xem chi tiết Nghịch lý 1: Hà Nội ô nhiễm nền.',
                  );
                }}
                className="group glass-panel cursor-pointer rounded-2xl border-l-4 border-l-[#38BDF8] p-4 text-left transition-colors hover:bg-slate-900/90 focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold text-[#38BDF8]">
                  <span>NGHỊCH LÝ 01 · DÂN SỐ ≠ Ô NHIỄM NỀN</span>
                  <ArrowDownRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:translate-y-0.5" />
                </div>
                <p className="mt-2 text-sm font-bold text-slate-50">
                  Hà Nội dẫn đầu nền ô nhiễm dù ít dân hơn TP.HCM 1,74×
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  TP.HCM đông <span className="font-mono text-[#34D399]">14,00 tr</span> dân
                  nhưng chỉ có <span className="font-mono">{hcmCity?.days_over_150}</span> ngày &gt;150; Hà Nội (
                  <span className="font-mono text-[#38BDF8]">8,05 tr</span>) đạt AQI TB{' '}
                  <strong className="font-mono text-[#38BDF8]">
                    {hnCity?.aqi_mean.toFixed(2)}
                  </strong>{' '}
                  và <strong className="font-mono">{hnCity?.days_over_150}</strong> ngày &gt;150 ({hnCity?.pct_over_150.toFixed(1)}%).
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFocusedCity('Haiphong');
                  jumpToTarget(
                    'section-haiphong-peak',
                    '#FB923C',
                    'Xem chi tiết Nghịch lý 2: Đỉnh cực đoan Hải Phòng 19/05/2023.',
                  );
                }}
                className="group glass-panel cursor-pointer rounded-2xl border-l-4 border-l-[#FB923C] p-4 text-left transition-colors hover:bg-slate-900/90 focus-visible:outline-2 focus-visible:outline-orange-300"
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold text-[#FB923C]">
                  <span>NGHỊCH LÝ 02 · ĐỈNH CỰC ĐOAN Ở HẢI PHÒNG</span>
                  <ArrowDownRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:translate-y-0.5" />
                </div>
                <p className="mt-2 text-sm font-bold text-slate-50">
                  Kỷ lục 280,54 xuất phát tại Hải Phòng, lan sang Hà Nội sau 1 ngày
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  AQI TB Hải Phòng (<span className="font-mono">{hpCity?.aqi_mean.toFixed(1)}</span>) thấp hơn Hà Nội, nhưng ngày{' '}
                  <strong className="font-mono text-[#FB923C]">19/05/2023</strong> vọt lên{' '}
                  <strong className="font-mono text-[#FB923C]">{hpCity?.aqi_max.toFixed(2)}</strong> rồi Hà Nội lên{' '}
                  <span className="font-mono text-[#38BDF8]">172,00</span> hôm sau.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFocusedCity('Ho Chi Minh City');
                  setSeriesMetric('no2');
                  setHighlightedSeriesCity('Ho Chi Minh City');
                  jumpToTarget(
                    'section-timeseries',
                    '#34D399',
                    'Xem chi tiết Nghịch lý 3: TP.HCM dẫn đầu NO2.',
                  );
                }}
                className="group glass-panel cursor-pointer rounded-2xl border-l-4 border-l-[#34D399] p-4 text-left transition-colors hover:bg-slate-900/90 focus-visible:outline-2 focus-visible:outline-emerald-300"
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold text-[#34D399]">
                  <span>NGHỊCH LÝ 03 · AQI THẤP NHƯNG NO2 ĐỈNH</span>
                  <ArrowDownRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:translate-y-0.5" />
                </div>
                <p className="mt-2 text-sm font-bold text-slate-50">
                  TP.HCM sạch AQI nhất nhưng dẫn đầu nồng độ khí NO2
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  Dù US AQI TB thấp nhất (<span className="font-mono">{hcmCity?.aqi_mean.toFixed(2)}</span>), TP.HCM đạt NO2 TB{' '}
                  <strong className="font-mono text-[#34D399]">
                    {hcmCity?.means.nitrogen_dioxide.toFixed(2)} µg/m³
                  </strong>
                  , vượt Hà Nội (<span className="font-mono">{hnCity?.means.nitrogen_dioxide.toFixed(2)}</span>) và gấp đôi Hải Phòng (
                  <span className="font-mono">{hpCity?.means.nitrogen_dioxide.toFixed(2)}</span>).
                </p>
              </button>
            </section>

            {/* Monthly Time Scrubber (2022-08 -> 2026-02) */}
            <TimeSeriesExplorer
              bundle={bundle}
              metric={seriesMetric}
              onMetricChange={(nextMetric) => {
                setSeriesMetric(nextMetric);
                if (nextMetric !== 'no2') {
                  setHighlightedSeriesCity(null);
                }
              }}
              highlightedCity={highlightedSeriesCity}
            />
          </div>

          {/* CHAPTER 02: XU HƯỚNG & TƯƠNG QUAN (PANDAS + NUMPY) */}
          <div className="flex flex-col gap-6">
            <div className="flex items-center gap-2.5">
              <span className="rounded-lg border border-[#FB923C]/40 bg-[#FB923C]/10 px-2.5 py-1 font-mono text-xs font-bold text-[#FB923C]">
                02
              </span>
              <div>
                <h2 className="text-lg font-extrabold tracking-tight text-slate-50 sm:text-xl">
                  Xu hướng Mùa vụ, Lan truyền &amp; Thống kê NumPy / WHO 2021
                </h2>
                <p className="font-mono text-[11px] text-slate-400">
                  Pandas Pivot · Tuần đỉnh 16–22/05/2023 · Chuẩn WHO · PM2.5/PM10 · Ngoại lai |Z|&gt;3 · Tương quan 11 biến · Scatter
                </p>
              </div>
            </div>
            <div className="editorial-rule" />

            <SeasonalityHeatmap bundle={bundle} />

            <PeakAndWhoSection
              bundle={bundle}
              onJumpTo3DPeak={() => onOpenStageScene('storytelling', 'haiphong')}
            />

            <NumpyAnalyticsSection bundle={bundle} />

            <Pm25AqiScatter bundle={bundle} />
          </div>

          {/* CHAPTER 03: RANDOM FOREST LAB */}
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-2.5">
              <span className="rounded-lg border border-[#34D399]/40 bg-[#34D399]/10 px-2.5 py-1 font-mono text-xs font-bold text-[#34D399]">
                03
              </span>
              <div>
                <h2 className="text-lg font-extrabold tracking-tight text-slate-50 sm:text-xl">
                  Phòng thí nghiệm Học máy (Random Forest 150 cây)
                </h2>
                <p className="font-mono text-[11px] text-slate-400">
                  So sánh 3 mô hình · Backtest 60 ngày · Feature Importance thật · What-If Simulator &amp; Linear Explainer
                </p>
              </div>
            </div>
            <div className="editorial-rule" />

            <MlLabSection
              bundle={bundle}
              rfModel={rfModel}
              rfLoading={rfLoading}
              rfError={rfError}
              onActivateRf={() => void ensureRfModel()}
            />
          </div>

          {/* CHAPTER 04: OPEN-METEO LIVE EXTENSION CARD */}
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-2.5">
              <span className="rounded-lg border border-sky-400/45 bg-sky-400/10 px-2.5 py-1 font-mono text-xs font-bold text-sky-300">
                04
              </span>
              <div>
                <h2 className="text-lg font-extrabold tracking-tight text-slate-50 sm:text-xl">
                  Mở rộng Thời gian thực (Open-Meteo LIVE API)
                </h2>
                <p className="font-mono text-[11px] text-slate-400">
                  Kết nối dữ liệu khí quyển hiện tại cho 3 đô thị · Dự báo ngày mai bằng Random Forest · Tự động fallback offline 2026-02-18
                </p>
              </div>
            </div>
            <div className="editorial-rule" />

            <OpenMeteoLiveCard
              bundle={bundle}
              rfModel={rfModel}
              rfLoading={rfLoading}
              onEnsureRfModel={ensureRfModel}
            />
          </div>
        </>
      )}
    </div>
  );
}
