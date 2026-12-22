import { lazy, Suspense, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Database,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import type { AirQualityBundle, CityId } from '../types/airQuality';
import type { QuickJumpCommand } from '../lib/navigation';
import { AQI_CATEGORY_META, getAqiStyle } from '../lib/aqiScale';
import { MlLabSection } from './lab/MlLabSection';
import { PeakAndWhoSection } from './lab/PeakAndWhoSection';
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

interface DataLabViewProps {
  bundle: AirQualityBundle | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  activeCommand: QuickJumpCommand | null;
  onClearCommand: () => void;
  onOpenStageScene: (
    scene: 'storytelling' | 'n95',
    chapter?: 'overview' | 'hanoi' | 'haiphong' | 'hcmc' | 'timeline',
  ) => void;
}

export function DataLabView({
  bundle,
  loading,
  error,
  onRetry,
  activeCommand,
  onClearCommand,
  onOpenStageScene,
}: DataLabViewProps) {
  const [focusedCity, setFocusedCity] = useState<CityId>('Hanoi');
  const [seriesMetric, setSeriesMetric] = useState<SeriesMetricKey>('us_aqi');
  const [heroPaused, setHeroPaused] = useState(false);
  const [autoActivateRf, setAutoActivateRf] = useState(false);

  // React to Command Palette quick-jumps in #lab
  useEffect(() => {
    if (!activeCommand || activeCommand.mode !== 'lab' || !bundle) return;

    let targetSectionId: string | null = null;
    if (activeCommand.id === 'hanoi-baseline') {
      setFocusedCity('Hanoi');
      setSeriesMetric('us_aqi');
      targetSectionId = 'section-cities';
    } else if (activeCommand.id === 'haiphong-peak') {
      setFocusedCity('Haiphong');
      targetSectionId = 'section-haiphong-peak';
    } else if (activeCommand.id === 'hcmc-no2') {
      setFocusedCity('Ho Chi Minh City');
      setSeriesMetric('no2');
      targetSectionId = 'section-timeseries';
    } else if (activeCommand.id === 'who-2021') {
      targetSectionId = 'section-who-2021';
    } else if (activeCommand.id === 'rf-model') {
      setAutoActivateRf(true);
      targetSectionId = 'section-rf-model';
    }

    if (targetSectionId) {
      const idToScroll = targetSectionId;
      window.requestAnimationFrame(() => {
        document.getElementById(idToScroll)?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
    }
  }, [activeCommand, bundle]);

  const focusedCitySummary =
    bundle?.cities.find((c) => c.id === focusedCity) ?? bundle?.cities[0];
  const heroAqi = focusedCitySummary?.aqi_mean ?? 118.06;
  const heroStyle = getAqiStyle(heroAqi);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 py-6 sm:px-6 sm:py-8">
      {/* Quick-Jump Confirmation Strip */}
      {activeCommand && activeCommand.mode === 'lab' && (
        <div className="flex items-start justify-between gap-4 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100 backdrop-blur-md">
          <div className="flex items-start gap-3">
            <Terminal
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">
                Đích nhảy nhanh: {activeCommand.label}
              </p>
              <p className="mt-0.5 text-xs text-emerald-200/80">
                {activeCommand.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClearCommand}
            aria-label="Đóng thông báo nhảy nhanh"
            className="cursor-pointer rounded-md p-1 text-emerald-300/80 transition-colors hover:bg-emerald-500/20 hover:text-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Atmospheric Three.js Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800/90 bg-slate-950/90 shadow-2xl">
        <Suspense fallback={null}>
          <AtmosphericBackdrop
            accentHex={heroStyle.hex}
            aqiIntensity={heroAqi}
            paused={heroPaused}
          />
        </Suspense>

        {/* Subtle gradient scrim for guaranteed >= 4.5:1 text contrast */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/65 to-slate-950/45"
        />

        <div className="relative z-10 flex flex-col gap-6 p-6 sm:p-8 lg:p-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/35 bg-slate-950/75 px-3 py-1 font-mono text-[11px] font-medium text-emerald-300 backdrop-blur-md">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: heroStyle.hex }}
              />
              <span>AIR-ƠI OBSERVATORY · #lab</span>
              {bundle && (
                <span className="text-slate-400">
                  · {numberFormatter.format(bundle.meta.total_records)} dòng ·{' '}
                  {bundle.cities.length} đô thị
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setHeroPaused((p) => !p)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-950/75 px-3 py-1 text-[11px] font-medium text-slate-300 backdrop-blur-md transition-colors hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              {heroPaused ? (
                <>
                  <Play className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                  <span>Chạy nền 3D</span>
                </>
              ) : (
                <>
                  <Pause className="h-3 w-3 text-sky-400" aria-hidden="true" />
                  <span>Dừng nền 3D</span>
                </>
              )}
            </button>
          </div>

          <div className="grid items-end gap-6 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <h1 className="text-3xl font-extrabold tracking-tight text-slate-50 sm:text-4xl lg:text-5xl lg:leading-[1.12]">
                Nhịp Thở Khí Quyển Việt Nam{' '}
                <span className="bg-gradient-to-r from-emerald-300 via-sky-300 to-purple-300 bg-clip-text text-transparent">
                  2022–2026
                </span>
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
                Khám phá{' '}
                <strong className="font-mono text-slate-100">
                  {bundle
                    ? numberFormatter.format(bundle.meta.total_records)
                    : '3.882'}
                </strong>{' '}
                ngày quan trắc tại <strong>Hà Nội</strong>,{' '}
                <strong>Hải Phòng</strong> &amp; <strong>TP.HCM</strong> — kết
                hợp trực quan hóa 3D Three.js, chuẩn WHO 2021 và mô hình Random
                Forest 150 cây chạy trực tiếp trên trình duyệt.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenStageScene('storytelling', 'overview')}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-sky-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-sky-500/25 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Mở Sân khấu 3D Việt Nam</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenStageScene('n95')}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-slate-700/90 bg-slate-900/80 px-5 py-3 text-sm font-semibold text-slate-100 backdrop-blur-md transition-colors hover:border-emerald-400/60 hover:text-emerald-200 focus-visible:outline-2 focus-visible:outline-emerald-400"
                >
                  <Shield className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span>Chơi Khiên N95 (3D)</span>
                </button>
              </div>
            </div>

            {/* Right mini live-telemetry card inside Hero */}
            {focusedCitySummary && (
              <div className="glass-panel rounded-2xl p-4 lg:col-span-4">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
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
                  <span className="text-lg font-bold text-slate-50">
                    {focusedCitySummary.name_vi}
                  </span>
                  <span
                    className="font-mono text-3xl font-extrabold tabular-nums"
                    style={{ color: heroStyle.hex }}
                  >
                    {focusedCitySummary.aqi_mean.toFixed(1)}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 border-t border-slate-800/80 pt-2.5 font-mono text-xs text-slate-300">
                  <div>
                    <span className="block text-[10px] text-slate-500">
                      PM2.5 TB
                    </span>
                    {focusedCitySummary.means.pm2_5.toFixed(1)} µg/m³
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-500">
                      NO2 TB
                    </span>
                    {focusedCitySummary.means.nitrogen_dioxide.toFixed(1)} µg/m³
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Loading & Error states */}
      {loading && (
        <div
          aria-live="polite"
          className="grid gap-4 md:grid-cols-3"
        >
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-52 animate-pulse rounded-3xl border border-slate-800 bg-slate-900/70"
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

      {/* Full Interactive Data Lab Content */}
      {bundle && !loading && (
        <>
          {/* 3 City Telemetry Cards + AQI Category Distribution Bars */}
          <section id="section-cities" className="scroll-mt-24">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                <Database className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>
                  ĐÃ XÁC THỰC {numberFormatter.format(bundle.meta.total_records)}{' '}
                  DÒNG ({bundle.meta.date_start} → {bundle.meta.date_end})
                </span>
              </div>
              <span className="text-xs text-slate-500">
                Nhấn vào thẻ thành phố để đổi sắc khí quyển 3D phía trên
              </span>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {bundle.cities.map((city) => {
                const st = getAqiStyle(city.aqi_mean);
                const isSelected = focusedCity === city.id;
                const categories = bundle.aggregates.aqi_categories[city.id];

                return (
                  <button
                    key={city.id}
                    type="button"
                    onClick={() => setFocusedCity(city.id)}
                    aria-pressed={isSelected}
                    className={`glass-panel cursor-pointer rounded-3xl p-5 text-left transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                      isSelected
                        ? 'ring-2 ring-sky-400/60'
                        : 'hover:border-slate-600/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                          <MapPin className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                          <span>Miền {city.region}</span>
                          <span>·</span>
                          <span className="font-mono">
                            {numberFormatter.format(city.days)} ngày
                          </span>
                        </div>
                        <h2 className="mt-1 text-xl font-bold text-slate-50">
                          {city.name_vi}
                        </h2>
                      </div>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold ${st.badgeClass}`}
                      >
                        {city.aqi_mean.toFixed(1)}
                      </span>
                    </div>

                    <dl className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-slate-800/80 bg-slate-950/60 p-3 text-xs">
                      <div>
                        <dt className="text-[10px] text-slate-500">PM2.5 TB</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-slate-100 tabular-nums">
                          {city.means.pm2_5.toFixed(1)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] text-slate-500">NO2 TB</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-sky-300 tabular-nums">
                          {city.means.nitrogen_dioxide.toFixed(1)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] text-slate-500">Đỉnh AQI</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-amber-300 tabular-nums">
                          {city.aqi_max.toFixed(0)}
                        </dd>
                      </div>
                    </dl>

                    {/* 5-level EPA AQI Category Stacked Distribution Bar */}
                    <div className="mt-4">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Phân bố mức AQI</span>
                        <span className="font-mono text-orange-300">
                          {city.pct_over_150.toFixed(1)}% &gt;150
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

          <TimeSeriesExplorer
            bundle={bundle}
            metric={seriesMetric}
            onMetricChange={setSeriesMetric}
            highlightedCity={
              activeCommand?.id === 'hcmc-no2' ? 'Ho Chi Minh City' : null
            }
          />

          <PeakAndWhoSection
            bundle={bundle}
            onJumpTo3DPeak={() => onOpenStageScene('storytelling', 'haiphong')}
          />

          <SeasonalityHeatmap bundle={bundle} />

          <MlLabSection bundle={bundle} autoActivateRf={autoActivateRf} />
        </>
      )}
    </div>
  );
}
