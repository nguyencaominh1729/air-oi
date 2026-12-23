import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CloudOff,
  Cpu,
  Radio,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { AirQualityBundle, RfModel } from '../../types/airQuality';
import { CITY_BRAND_COLORS, getAqiStyle } from '../../lib/aqiScale';
import {
  explainLinearContributions,
  predictRandomForest,
} from '../../lib/mlEngine';
import {
  extractOfflineFallbackSnapshots,
  fetchOpenMeteoLiveFeed,
  type LiveFeedResult,
} from '../../lib/openMeteoLive';

interface OpenMeteoLiveCardProps {
  bundle: AirQualityBundle;
  rfModel: RfModel | null;
  rfLoading: boolean;
  onEnsureRfModel: () => Promise<RfModel | null>;
  sharedFeed?: LiveFeedResult | null;
  sharedFetching?: boolean;
  onSharedRefresh?: () => void;
  onSharedOfflinePreview?: () => void;
}

export function OpenMeteoLiveCard({
  bundle,
  rfModel,
  rfLoading,
  onEnsureRfModel,
  sharedFeed,
  sharedFetching,
  onSharedRefresh,
  onSharedOfflinePreview,
}: OpenMeteoLiveCardProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const autoTriggeredRef = useRef(false);
  const isShared = sharedFeed !== undefined || onSharedRefresh !== undefined;

  const [localFeed, setLocalFeed] = useState<LiveFeedResult | null>(null);
  const [localFetching, setLocalFetching] = useState(false);

  const feed = isShared ? (sharedFeed ?? null) : localFeed;
  const fetching = isShared ? Boolean(sharedFetching) : localFetching;

  const runLiveForecast = useCallback(async () => {
    if (onSharedRefresh) {
      onSharedRefresh();
      return;
    }
    setLocalFetching(true);
    try {
      const liveResult = await fetchOpenMeteoLiveFeed(bundle, {
        timeoutMs: 8000,
      });
      setLocalFeed(liveResult);
    } finally {
      setLocalFetching(false);
    }
  }, [bundle, onSharedRefresh]);

  const runOfflineFallbackPreview = useCallback(() => {
    if (onSharedOfflinePreview) {
      onSharedOfflinePreview();
      return;
    }
    setLocalFeed({
      source: 'offline-fallback',
      fetchedAtIso: new Date().toISOString(),
      fallbackReason:
        'Đang xem chế độ Offline Fallback dùng ngày cuối 2026-02-18 trong bundle.',
      snapshots: extractOfflineFallbackSnapshots(bundle),
    });
  }, [bundle, onSharedOfflinePreview]);

  // React immediately when DevTools / OS toggles Offline <-> Online (standalone mode only)
  useEffect(() => {
    if (isShared) return;
    const handleOffline = () => {
      setLocalFeed({
        source: 'offline-fallback',
        fetchedAtIso: new Date().toISOString(),
        fallbackReason:
          'Mất kết nối mạng (Offline) — tự động chuyển sang dữ liệu ngày cuối trong bundle.',
        snapshots: extractOfflineFallbackSnapshots(bundle),
      });
    };

    const handleOnline = () => {
      if (autoTriggeredRef.current) {
        void runLiveForecast();
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [bundle, isShared, runLiveForecast]);

  // Lazy-activate LIVE API when standalone (when shared, App's useLiveAirQuality handles it)
  useEffect(() => {
    if (isShared) return;
    const el = sectionRef.current;
    if (!el || autoTriggeredRef.current) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          autoTriggeredRef.current = true;
          observer.disconnect();
          void runLiveForecast();
        }
      },
      { rootMargin: '120px 0px' },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [isShared, runLiveForecast]);

  const activeSnapshots =
    feed?.snapshots ?? extractOfflineFallbackSnapshots(bundle);
  const isLive = feed?.source === 'live-api';
  const isOffline = feed?.source === 'offline-fallback';

  return (
    <section
      ref={sectionRef}
      id="section-live-api"
      className="glass-panel scroll-mt-24 rounded-[28px] border-dashed border-[#7EE0A3]/30 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-bold ${
                isLive
                  ? 'border-[#34D399]/50 bg-[#34D399]/15 text-emerald-200'
                  : isOffline
                    ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                    : 'border-sky-400/45 bg-sky-400/15 text-sky-200'
              }`}
            >
              {isLive ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-[#34D399] animate-pulse-slow" />
                  <span>LIVE API · OPEN-METEO</span>
                </>
              ) : isOffline ? (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                  <span>OFFLINE FALLBACK · 2026-02-18</span>
                </>
              ) : (
                <>
                  <Radio className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                  <span>LIVE API · CHỜ KÍCH HOẠT</span>
                </>
              )}
            </span>

            <span className="hidden rounded-full border border-slate-700/80 bg-slate-950/80 px-2.5 py-1 font-mono text-[11px] text-slate-300 sm:inline-flex">
              Tách biệt hoàn toàn dataset lịch sử 2022–2026
            </span>
          </div>

          <h2 className="mt-2 text-lg font-bold text-slate-50 sm:text-2xl">
            Dự báo Ngày mai từ Open-Meteo LIVE qua Random Forest
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400 sm:hidden">
            Đồng bộ thời tiết &amp; không khí 24h mới nhất tại 3 thành phố để dự báo AQI ngày mai.
          </p>
          <p className="mt-1 hidden max-w-3xl text-xs leading-relaxed text-slate-300 sm:block">
            Gọi trực tiếp Open-Meteo Air Quality API cho tọa độ 3 thành phố
            (tổng hợp 24h hôm nay &amp; lag-1 hôm qua), nạp vào{' '}
            <code className="font-mono text-[#34D399]">predictRandomForest()</code>{' '}
            để dự báo US AQI ngày mai. Khi mất mạng hoặc API quá tải, hệ thống tự
            động chuyển sang dữ liệu ngày cuối{' '}
            <span className="font-mono font-semibold text-amber-200">
              {bundle.meta.date_end}
            </span>{' '}
            trong bundle.
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => void runLiveForecast()}
            disabled={fetching || rfLoading}
            className="touch-target inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#7EE0A3] px-4 py-2 text-xs font-extrabold text-[#0B0D0F] shadow-md shadow-[#7EE0A3]/20 transition-colors hover:bg-emerald-300 disabled:cursor-wait disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7EE0A3]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${fetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{fetching ? 'Đang gọi Open-Meteo...' : 'Gọi LIVE API'}</span>
          </button>

          <button
            type="button"
            onClick={runOfflineFallbackPreview}
            disabled={fetching}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700/90 bg-slate-900/80 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-400/50 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-300"
          >
            <CloudOff className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            <span>Fallback 2026-02-18</span>
          </button>

          {!rfModel && (
            <button
              type="button"
              onClick={() => void onEnsureRfModel()}
              disabled={rfLoading || (typeof navigator !== 'undefined' && navigator.onLine === false)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#34D399]/40 bg-[#34D399]/10 px-3 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-[#34D399]/20 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-emerald-300"
            >
              <Cpu className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
              <span>{rfLoading ? 'Đang nạp RF...' : 'Nạp RF 150 cây'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Offline Fallback Notice Banner */}
      {isOffline && feed?.fallbackReason && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span>
              <strong>Chế độ Offline Fallback:</strong> {feed.fallbackReason}
            </span>
          </div>
          <span className="font-mono text-[11px] text-amber-200">
            Nguồn: air_quality_bundle.json ({bundle.meta.date_end})
          </span>
        </div>
      )}

      {isLive && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#34D399]/35 bg-[#34D399]/10 px-4 py-2 text-xs text-emerald-100"
        >
          <div className="flex items-center gap-2">
            <Wifi className="h-4 w-4 shrink-0 text-[#34D399]" aria-hidden="true" />
            <span>
              Đã đồng bộ trực tiếp từ Open-Meteo Air Quality API cho cả 3 đô thị.
            </span>
          </div>
          <span className="font-mono text-[11px] text-emerald-200">
            Cập nhật:{' '}
            {new Date(feed.fetchedAtIso).toLocaleTimeString('vi-VN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </span>
        </div>
      )}

      {/* 3 City Forecast Cards */}
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {activeSnapshots.map((snap) => {
          const brand = CITY_BRAND_COLORS[snap.city];
          const rfPred = rfModel
            ? predictRandomForest(rfModel, snap.featureVector)
            : null;
          const lrPred = explainLinearContributions(
            bundle.ml.linear_regression,
            snap.featureVector,
          ).prediction;
          const displayForecast = rfPred ?? Number(lrPred.toFixed(2));
          const forecastStyle = getAqiStyle(displayForecast);
          const delta = displayForecast - snap.features.us_aqi;

          return (
            <div
              key={snap.city}
              className="rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/72 p-4"
              style={{
                borderTopWidth: '3px',
                borderTopColor: brand.stroke,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: brand.stroke }}
                  />
                  <h3 className="truncate text-base font-bold text-slate-50">
                    {snap.cityNameVi}
                  </h3>
                </div>

                <span
                  className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${forecastStyle.badgeClass}`}
                >
                  {forecastStyle.labelVi}
                </span>
              </div>
              <p className="mt-1 truncate font-mono text-[11px] text-slate-400">
                {snap.observedLabel}
              </p>

              <div className="mt-3.5 flex items-baseline justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-3">
                <div>
                  <div className="flex items-center gap-1 text-[11px] text-slate-400">
                    <Cpu className="h-3 w-3 text-[#34D399]" aria-hidden="true" />
                    <span>{rfPred !== null ? 'RF dự báo ngày mai' : 'Linear tạm tính'}</span>
                  </div>
                  <div
                    className="mt-0.5 font-mono text-3xl font-extrabold tabular-nums"
                    style={{ color: forecastStyle.hex }}
                  >
                    {displayForecast.toFixed(1)}
                  </div>
                </div>

                <div className="text-right font-mono text-xs tabular-nums">
                  <div className="text-slate-400">
                    Hôm nay:{' '}
                    <strong className="text-slate-200">
                      {snap.features.us_aqi.toFixed(1)}
                    </strong>
                  </div>
                  <div
                    className={`mt-1 font-bold ${
                      delta >= 0 ? 'text-[#FB923C]' : 'text-[#34D399]'
                    }`}
                  >
                    {delta >= 0 ? '+' : ''}
                    {delta.toFixed(1)} AQI
                  </div>
                </div>
              </div>

              <dl className="mt-3 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-2.5 py-1.5">
                  <dt className="text-neutral-400">PM2.5</dt>
                  <dd className="font-bold text-white">
                    {snap.features.pm2_5.toFixed(1)}
                  </dd>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-2.5 py-1.5">
                  <dt className="text-neutral-400">PM10</dt>
                  <dd className="font-bold text-white">
                    {snap.features.pm10.toFixed(1)}
                  </dd>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-2.5 py-1.5">
                  <dt className="text-neutral-400">NO2</dt>
                  <dd className="font-bold text-white">
                    {snap.features.nitrogen_dioxide.toFixed(1)}
                  </dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>
    </section>
  );
}
