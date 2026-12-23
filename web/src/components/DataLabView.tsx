import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Atom,
  BarChart3,
  BrainCircuit,
  Clock,
  Compass,
  HeartPulse,
  Home,
  LineChart,
  Loader2,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Swords,
  Terminal,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AirQualityBundle,
  CityId,
  RfModel,
  WhoMetricKey,
} from '../types/airQuality';
import type { QuickJumpCommand } from '../lib/navigation';
import {
  AQI_CATEGORY_META,
  CITY_BRAND_COLORS,
  getAqiStyle,
} from '../lib/aqiScale';
import { getCachedRfModel, loadRfModel } from '../lib/dataLoader';
import { buildHealthRecommendations } from '../lib/healthRecommendations';
import {
  extractOfflineFallbackSnapshots,
  type LiveCitySnapshot,
  type LiveFeedResult,
} from '../lib/openMeteoLive';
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

const PollutionCube3D = lazy(() =>
  import('./three/PollutionCube3D').then((m) => ({
    default: m.PollutionCube3D,
  })),
);

type LabTabId = 'overview' | 'series' | 'analytics' | 'ai';
type AnalyticsSubTabId = 'galaxy' | 'peak-who' | 'numpy';
type OverviewMetricMode = 'live' | 'historical';

const LAB_TABS: ReadonlyArray<{
  id: LabTabId;
  label: string;
  shortLabel: string;
  badge: string;
}> = [
  {
    id: 'overview',
    label: 'Tổng quan & Live',
    shortLabel: 'Tổng quan',
    badge: 'Ngay lúc này',
  },
  {
    id: 'series',
    label: 'Chuỗi & Mùa vụ',
    shortLabel: 'Chuỗi',
    badge: '43 Tháng',
  },
  {
    id: 'analytics',
    label: 'Thống kê & Nghịch lý',
    shortLabel: 'Thống kê',
    badge: 'WHO · NumPy',
  },
  {
    id: 'ai',
    label: 'Phòng Lab AI 3D',
    shortLabel: 'AI 3D',
    badge: 'RF 150 cây',
  },
];

const WHO_POLLUTANT_META: ReadonlyArray<{
  key: WhoMetricKey;
  code: string;
  name: string;
  unit: string;
}> = [
  { key: 'pm2_5', code: 'PM2.5', name: 'Bụi mịn ≤2.5µm', unit: 'µg/m³' },
  { key: 'pm10', code: 'PM10', name: 'Bụi hô hấp ≤10µm', unit: 'µg/m³' },
  { key: 'nitrogen_dioxide', code: 'NO2', name: 'Khí thải giao thông', unit: 'µg/m³' },
  { key: 'ozone', code: 'O3', name: 'Ozone tầng mặt đất', unit: 'µg/m³' },
  { key: 'sulphur_dioxide', code: 'SO2', name: 'Lưu huỳnh đioxit', unit: 'µg/m³' },
  { key: 'carbon_monoxide', code: 'CO', name: 'Cacbon monoxit', unit: 'µg/m³' },
];

function formatPopulationMillions(pop: number): string {
  return `${(pop / 1_000_000).toFixed(2).replace('.', ',')} triệu`;
}

function formatDateVi(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

function getAmbientRgb(aqi: number): string {
  if (aqi <= 50) return '126, 224, 163';
  if (aqi <= 100) return '246, 211, 101';
  if (aqi <= 150) return '245, 158, 91';
  if (aqi <= 200) return '240, 106, 91';
  return '168, 85, 247';
}

function getAlabasterPillStyle(aqi: number): { bg: string; fg: string } {
  if (aqi <= 50) return { bg: '#D1FAE5', fg: '#065F46' };
  if (aqi <= 100) return { bg: '#FEF3C7', fg: '#92400E' };
  if (aqi <= 150) return { bg: '#FFEDD5', fg: '#9A3412' };
  if (aqi <= 200) return { bg: '#FEE2E2', fg: '#991B1B' };
  return { bg: '#F3E8FF', fg: '#6B21A8' };
}

function getHealthLevelStyle(level: 'safe' | 'caution' | 'warning' | 'danger'): {
  cardClass: string;
  iconClass: string;
} {
  if (level === 'safe') {
    return {
      cardClass: 'border-[#7EE0A3]/25 bg-[#7EE0A3]/[0.06]',
      iconClass: 'bg-[#7EE0A3]/15 text-[#7EE0A3]',
    };
  }
  if (level === 'caution') {
    return {
      cardClass: 'border-amber-400/25 bg-amber-400/[0.06]',
      iconClass: 'bg-amber-400/15 text-amber-300',
    };
  }
  if (level === 'warning') {
    return {
      cardClass: 'border-orange-400/30 bg-orange-500/[0.08]',
      iconClass: 'bg-orange-500/15 text-orange-300',
    };
  }
  return {
    cardClass: 'border-rose-400/35 bg-rose-500/[0.09]',
    iconClass: 'bg-rose-500/15 text-rose-300',
  };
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
    scene: 'storytelling' | 'air-ninja',
    chapter?: StoryChapterId,
  ) => void;
  liveFeed: LiveFeedResult | null;
  liveLoading: boolean;
  onRefreshLive: () => void;
  onOfflinePreview: () => void;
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
  liveFeed,
  liveLoading,
  onRefreshLive,
  onOfflinePreview,
}: DataLabViewProps) {
  const [activeTab, setActiveTab] = useState<LabTabId>('overview');
  const [analyticsSubTab, setAnalyticsSubTab] =
    useState<AnalyticsSubTabId>('galaxy');
  const [overviewMode, setOverviewMode] =
    useState<OverviewMetricMode>('live');
  const [focusedCity, setFocusedCity] = useState<CityId>('Hanoi');
  const [seriesMetric, setSeriesMetric] = useState<SeriesMetricKey>('us_aqi');
  const [highlightedSeriesCity, setHighlightedSeriesCity] =
    useState<CityId | null>(null);
  const [backdropPaused, setBackdropPaused] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // Shared lazy-loaded RF model state (persists across #lab <-> #stage switches via dataLoader cache)
  const [rfModel, setRfModel] = useState<RfModel | null>(() => getCachedRfModel());
  const [rfLoading, setRfLoading] = useState(false);
  const [rfError, setRfError] = useState<string | null>(null);

  const tabRefs = useRef<Partial<Record<LabTabId, HTMLButtonElement | null>>>({});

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
      let attempts = 0;
      const tryLocate = () => {
        if (document.getElementById(targetId)) {
          void scrollToTargetAndHighlight(targetId, accentHex, () => {
            setLiveAnnouncement(announcement);
          });
          return;
        }
        attempts += 1;
        if (attempts < 18) {
          window.requestAnimationFrame(tryLocate);
        }
      };
      window.requestAnimationFrame(tryLocate);
    },
    [],
  );

  // Wire all 5 Mode 1 commands in CommandPalette.tsx (Ctrl+K) cleanly across tabs
  useEffect(() => {
    if (!activeCommand || activeCommand.mode !== 'lab' || !bundle) return;

    if (activeCommand.id === 'hanoi-baseline') {
      setActiveTab('overview');
      setFocusedCity('Hanoi');
      setSeriesMetric('us_aqi');
      setHighlightedSeriesCity('Hanoi');
      jumpToTarget(
        'city-card-Hanoi',
        CITY_BRAND_COLORS.Hanoi.stroke,
        'Đã mở tab Tổng quan và di chuyển đến thẻ Hà Nội.',
      );
    } else if (activeCommand.id === 'haiphong-peak') {
      setActiveTab('analytics');
      setAnalyticsSubTab('peak-who');
      setFocusedCity('Haiphong');
      setHighlightedSeriesCity(null);
      jumpToTarget(
        'section-haiphong-peak',
        CITY_BRAND_COLORS.Haiphong.stroke,
        'Đã mở tab Thống kê & di chuyển đến tuần đỉnh Hải Phòng 19/05/2023.',
      );
    } else if (activeCommand.id === 'hcmc-no2') {
      setActiveTab('series');
      setFocusedCity('Ho Chi Minh City');
      setSeriesMetric('no2');
      setHighlightedSeriesCity('Ho Chi Minh City');
      jumpToTarget(
        'section-timeseries',
        CITY_BRAND_COLORS['Ho Chi Minh City'].stroke,
        'Đã mở tab Chuỗi & Mùa vụ, chuyển sang NO2 và nổi bật TP.HCM.',
      );
    } else if (activeCommand.id === 'who-2021') {
      setActiveTab('analytics');
      setAnalyticsSubTab('peak-who');
      setHighlightedSeriesCity(null);
      jumpToTarget(
        'section-who-2021',
        '#7EE0A3',
        'Đã mở tab Thống kê & di chuyển đến khối đối chiếu chuẩn WHO 2021.',
      );
    } else if (activeCommand.id === 'rf-model') {
      setActiveTab('ai');
      setHighlightedSeriesCity(null);
      void ensureRfModel();
      jumpToTarget(
        'section-rf-model',
        '#7EE0A3',
        'Đã mở Phòng Lab AI 3D và kích hoạt mô hình Random Forest 150 cây.',
      );
    }
  }, [activeCommand, commandSeq, bundle, ensureRfModel, jumpToTarget]);

  const fallbackSnapshots = useMemo(
    () => (bundle ? extractOfflineFallbackSnapshots(bundle) : []),
    [bundle],
  );

  const liveSnapshotMap = useMemo(() => {
    const map = new Map<CityId, LiveCitySnapshot>();
    const list = liveFeed?.snapshots ?? fallbackSnapshots;
    for (const snap of list) {
      map.set(snap.city, snap);
    }
    return map;
  }, [liveFeed, fallbackSnapshots]);

  const focusedCitySummary =
    bundle?.cities.find((c) => c.id === focusedCity) ?? bundle?.cities[0];
  const focusedLiveSnap = focusedCitySummary
    ? liveSnapshotMap.get(focusedCitySummary.id)
    : undefined;
  const focusedLiveNow = focusedLiveSnap?.currentNow;

  const isLiveApi = liveFeed?.source === 'live-api';
  const showLiveNow = overviewMode === 'live' && Boolean(focusedLiveSnap);

  const activeAqi = showLiveNow
    ? (focusedLiveNow?.us_aqi ?? focusedLiveSnap?.features.us_aqi ?? focusedCitySummary?.aqi_mean ?? 118.06)
    : (focusedCitySummary?.aqi_mean ?? 118.06);
  const activePm25 = showLiveNow
    ? (focusedLiveNow?.pm2_5 ?? focusedLiveSnap?.features.pm2_5 ?? focusedCitySummary?.means.pm2_5 ?? 44.8)
    : (focusedCitySummary?.means.pm2_5 ?? 44.8);
  const activeNo2 = showLiveNow
    ? (focusedLiveNow?.nitrogen_dioxide ?? focusedLiveSnap?.features.nitrogen_dioxide ?? focusedCitySummary?.means.nitrogen_dioxide ?? 27.1)
    : (focusedCitySummary?.means.nitrogen_dioxide ?? 27.1);
  const activeAod = showLiveNow
    ? (focusedLiveNow?.aerosol_optical_depth ?? focusedLiveSnap?.features.aerosol_optical_depth ?? focusedCitySummary?.means.aerosol_optical_depth ?? 0.5)
    : (focusedCitySummary?.means.aerosol_optical_depth ?? 0.5);
  const activeUv = showLiveNow
    ? (focusedLiveNow?.uv_index ?? focusedLiveSnap?.features.uv_index ?? focusedCitySummary?.means.uv_index ?? 0.8)
    : (focusedCitySummary?.means.uv_index ?? 0.8);

  const activeStyle = getAqiStyle(activeAqi);

  // Sync dynamic ambient CSS glow with active city's real-time (or historical) AQI
  useEffect(() => {
    document.documentElement.style.setProperty(
      '--ambient-rgb',
      getAmbientRgb(activeAqi),
    );
  }, [activeAqi]);

  const healthAdvice = useMemo(
    () => buildHealthRecommendations(activeAqi, activePm25, activeNo2),
    [activeAqi, activePm25, activeNo2],
  );

  const hnCity = bundle?.cities.find((c) => c.id === 'Hanoi');
  const hpCity = bundle?.cities.find((c) => c.id === 'Haiphong');
  const hcmCity = bundle?.cities.find((c) => c.id === 'Ho Chi Minh City');

  const whoByMetric = useMemo(() => {
    const map = new Map<WhoMetricKey, { limit: number; pct: number; days: number }>();
    if (!bundle || !focusedCitySummary) return map;
    for (const item of bundle.aggregates.who_exceedance) {
      const cityStat = item.by_city[focusedCitySummary.id];
      map.set(item.metric, {
        limit: item.who_limit,
        pct: cityStat?.pct ?? 0,
        days: cityStat?.days ?? 0,
      });
    }
    return map;
  }, [bundle, focusedCitySummary]);

  const selectTabWithScroll = (tabId: LabTabId) => {
    setActiveTab(tabId);
    const btn = tabRefs.current[tabId];
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = LAB_TABS.findIndex((t) => t.id === activeTab);
    if (idx === -1) return;
    let nextIdx = idx;
    if (event.key === 'ArrowRight') {
      nextIdx = (idx + 1) % LAB_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + LAB_TABS.length) % LAB_TABS.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = LAB_TABS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextTab = LAB_TABS[nextIdx];
    selectTabWithScroll(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const pm25WhoRatio = activePm25 / (bundle?.meta.who_2021_limits.pm2_5 ?? 15);
  const liveTimeTag = focusedLiveSnap
    ? isLiveApi
      ? `${focusedLiveNow?.hourLabel ?? 'Hiện tại'} · ${formatDateVi(focusedLiveSnap.referenceDate)}`
      : `Fallback ${formatDateVi(focusedLiveSnap.referenceDate)}`
    : 'Đang tải...';

  return (
    <div className="relative min-h-full">
      {/* Dynamic Ambient Atmosphere Glow + Continuous Three.js Living Particle Cosmos */}
      <div className="ambient-atmosphere-glow" aria-hidden="true" />
      <Suspense fallback={null}>
        <AtmosphericBackdrop
          accentHex={activeStyle.hex}
          aqiIntensity={activeAqi}
          paused={backdropPaused}
          fullViewport
        />
      </Suspense>

      <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col gap-4 px-3.5 pb-24 pt-4 sm:gap-6 sm:px-6 sm:pt-6 md:pb-8 md:pt-8 lg:px-8 short-landscape:gap-3.5 short-landscape:py-3">
        {/* Screen-reader live region */}
        <div className="sr-only" role="status" aria-live="polite">
          {liveAnnouncement}
        </div>

        {/* Quick-Jump Confirmation Strip */}
        {activeCommand && activeCommand.mode === 'lab' && (
          <div className="flex items-start justify-between gap-4 rounded-2xl border border-[#7EE0A3]/35 bg-[#7EE0A3]/10 px-4 py-3 text-sm text-emerald-50 backdrop-blur-md">
            <div className="flex items-start gap-3">
              <Terminal
                className="mt-0.5 h-4 w-4 shrink-0 text-[#7EE0A3]"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">
                  Đích nhảy nhanh: {activeCommand.label}
                </p>
                <p className="mt-0.5 text-xs text-emerald-100/80">
                  {activeCommand.subtitle}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearCommand}
              aria-label="Đóng thông báo nhảy nhanh"
              className="cursor-pointer rounded-md p-1 text-emerald-200/80 transition-colors hover:bg-[#7EE0A3]/20 hover:text-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Editorial Observatory Header (full Hero on Overview, compact Studio Bar on Tabs 2-4) */}
        <header className="flex flex-col gap-3 sm:gap-4 md:pt-1">
          {activeTab === 'overview' && (
            <div className="flex flex-col justify-between gap-3 sm:gap-4 lg:flex-row lg:items-end">
              <div className="max-w-3xl">
                <div className="inline-flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#7EE0A3] sm:text-[11px] sm:tracking-[0.16em]">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isLiveApi
                        ? 'animate-pulse bg-[#7EE0A3]'
                        : 'bg-amber-400'
                    }`}
                  />
                  <span className="sm:hidden">
                    {liveLoading
                      ? 'ĐANG ĐỒNG BỘ LIVE...'
                      : isLiveApi
                        ? `LIVE · ${liveTimeTag}`
                        : `OFFLINE · ${liveTimeTag}`}
                  </span>
                  <span className="hidden sm:inline">
                    {liveLoading
                      ? 'ĐANG ĐỒNG BỘ OPEN-METEO LIVE...'
                      : isLiveApi
                        ? `TRẠNG THÁI KHÔNG KHÍ NGAY LÚC NÀY · ${liveTimeTag}`
                        : `CHẾ ĐỘ NGOẠI TUYẾN (${liveTimeTag}) · 3.882 NGÀY DỮ LIỆU`}
                  </span>
                </div>
                <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-white sm:mt-2 sm:text-4xl lg:text-5xl lg:leading-[1.08] short-landscape:text-2xl">
                  Chất lượng không khí{' '}
                  <span className="bg-gradient-to-r from-[#7EE0A3] via-[#38BDF8] to-[#F59E5B] bg-clip-text text-transparent">
                    ngay lúc này
                  </span>
                </h1>
                <p className="mt-2 hidden text-sm leading-relaxed text-neutral-400 sm:block sm:text-base short-landscape:hidden">
                  Cập nhật trực tiếp US AQI, bụi mịn PM2.5 và khuyến nghị sức khỏe tại Hà Nội, Hải Phòng &amp; TP.HCM — tích hợp phân tích 2022–2026 và phòng Lab AI 3D.
                </p>
              </div>

              {/* Right Quick Actions: Clean single row on mobile, full suite on Tablet & Desktop */}
              <div className="flex items-center justify-between gap-2 md:justify-start lg:shrink-0 lg:flex-nowrap">
                {/* Mobile Live vs Historical compact segmented toggle */}
                <div className="inline-flex items-center gap-0.5 rounded-full border border-white/[0.09] bg-[#121518]/90 p-0.5 md:hidden">
                  <button
                    type="button"
                    onClick={() => setOverviewMode('live')}
                    aria-pressed={overviewMode === 'live'}
                    className={`min-h-[34px] cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
                      overviewMode === 'live'
                        ? 'bg-[#7EE0A3] text-[#0B0D0F]'
                        : 'text-neutral-300'
                    }`}
                  >
                    Ngay lúc này
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverviewMode('historical')}
                    aria-pressed={overviewMode === 'historical'}
                    className={`min-h-[34px] cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
                      overviewMode === 'historical'
                        ? 'bg-[#38BDF8] text-[#0B0D0F]'
                        : 'text-neutral-300'
                    }`}
                  >
                    TB 4 năm
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onRefreshLive}
                  disabled={liveLoading}
                  aria-label="Cập nhật dữ liệu Live"
                  className="touch-target inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#7EE0A3]/35 bg-[#7EE0A3]/12 px-3 py-2 text-xs font-bold text-[#7EE0A3] backdrop-blur-md transition-colors hover:bg-[#7EE0A3]/20 disabled:cursor-wait disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#7EE0A3] sm:px-3.5"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${liveLoading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">
                    {liveLoading ? 'Đang cập nhật...' : 'Cập nhật Live'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenStageScene('storytelling', 'overview')}
                  className="hidden cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-[#F4F2EC] px-3.5 py-2 text-xs font-extrabold text-[#141618] shadow-lg shadow-black/40 transition-transform hover:-translate-y-0.5 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7EE0A3] md:inline-flex"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  <span>Sân khấu 3D</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenStageScene('air-ninja')}
                  title="Air Ninja (Chém bụi mịn) — Phím G"
                  className="hidden cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-white/[0.12] bg-white/[0.06] px-3 py-2 text-xs font-semibold text-neutral-200 backdrop-blur-md transition-colors hover:border-[#7EE0A3]/50 hover:text-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3] md:inline-flex"
                >
                  <Swords className="h-3.5 w-3.5 text-[#7EE0A3]" aria-hidden="true" />
                  <span>Air Ninja</span>
                </button>

                <button
                  type="button"
                  onClick={() => setBackdropPaused((p) => !p)}
                  aria-label={backdropPaused ? 'Chạy nền 3D' : 'Dừng nền 3D'}
                  title={backdropPaused ? 'Chạy nền 3D' : 'Dừng nền 3D'}
                  className="hidden cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-medium text-neutral-300 backdrop-blur-md transition-colors hover:border-white/25 hover:text-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3] lg:inline-flex"
                >
                  {backdropPaused ? (
                    <>
                      <Play className="h-3 w-3 text-[#7EE0A3]" aria-hidden="true" />
                      <span className="hidden xl:inline">Chạy nền</span>
                    </>
                  ) : (
                    <>
                      <Pause className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
                      <span className="hidden xl:inline">Dừng nền</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Single-Row Accessible 4-Tab Studio Bar (Tablet & Desktop; Mobile uses dedicated fixed Bottom Dock) */}
          <div className="hidden items-center justify-between gap-2 rounded-[22px] border border-white/[0.09] bg-[#121518]/88 p-1.5 backdrop-blur-xl md:flex">
            <div
              role="tablist"
              aria-label="Phân khu Data Lab 3D"
              onKeyDown={handleTabKeyDown}
              className="studio-tablist-scroller flex w-full items-center justify-between gap-1 sm:justify-start lg:w-auto"
            >
              {LAB_TABS.map((tab) => {
                const selected = activeTab === tab.id;
                const Icon =
                  tab.id === 'overview'
                    ? Compass
                    : tab.id === 'series'
                      ? LineChart
                      : tab.id === 'analytics'
                        ? BarChart3
                        : BrainCircuit;
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[tab.id] = el;
                    }}
                    id={`lab-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => selectTabWithScroll(tab.id)}
                    className={`studio-tab-btn inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-2xl px-2 py-2 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] sm:justify-start sm:gap-2 sm:px-4 sm:py-2.5 sm:text-[13px] ${
                      selected
                        ? 'bg-[#7EE0A3] text-[#0B0D0F] shadow-sm shadow-[#7EE0A3]/25'
                        : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                    <span className="hidden md:inline">{tab.label}</span>
                    <span className="md:hidden">{tab.shortLabel}</span>
                    <span
                      className={`hidden rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold 2xl:inline ${
                        selected
                          ? 'bg-[#0B0D0F]/15 text-[#0B0D0F]'
                          : 'bg-white/[0.06] text-neutral-400'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeTab !== 'overview' ? (
              <div className="hidden shrink-0 items-center gap-1.5 pr-1.5 lg:flex">
                <button
                  type="button"
                  onClick={() => setBackdropPaused((p) => !p)}
                  aria-label={backdropPaused ? 'Chạy nền 3D' : 'Dừng nền 3D'}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-[11px] font-medium text-neutral-300 transition-colors hover:border-white/25 hover:text-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3]"
                >
                  {backdropPaused ? (
                    <Play className="h-3 w-3 text-[#7EE0A3]" aria-hidden="true" />
                  ) : (
                    <Pause className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
                  )}
                  <span>{backdropPaused ? 'Chạy nền' : 'Dừng nền'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenStageScene('storytelling', 'overview')}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#F4F2EC] px-3 py-1.5 text-[11px] font-extrabold text-[#141618] transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3]"
                >
                  <Sparkles className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                  <span>Sân khấu 3D</span>
                </button>
              </div>
            ) : (
              <div className="hidden shrink-0 items-center gap-1 rounded-full border border-white/[0.08] bg-[#0B0D0F]/70 p-0.5 xl:flex">
                <button
                  type="button"
                  onClick={() => setOverviewMode('live')}
                  aria-pressed={overviewMode === 'live'}
                  className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
                    overviewMode === 'live'
                      ? 'bg-[#7EE0A3]/20 text-[#7EE0A3]'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Ngay lúc này
                </button>
                <button
                  type="button"
                  onClick={() => setOverviewMode('historical')}
                  aria-pressed={overviewMode === 'historical'}
                  className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
                    overviewMode === 'historical'
                      ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  TB 2022–2026
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Loading & Error states */}
        {loading && (
          <div aria-live="polite" className="grid gap-5 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="h-64 animate-pulse rounded-[28px] border border-white/[0.08] bg-[#121518]/80"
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

        {/* ==================== TAB 1: TỔNG QUAN & LIVE ==================== */}
        {bundle && !loading && activeTab === 'overview' && (
          <div
            role="tabpanel"
            aria-labelledby="lab-tab-overview"
            className="tab-panel-enter flex flex-col gap-7"
          >
            {/* Tablet Live vs Historical quick toggle (hidden on mobile because it's in the header, hidden on xl because it's in the Studio Bar) */}
            <div className="hidden flex-wrap items-center justify-between gap-2 md:flex xl:hidden">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-neutral-400">
                <Clock className="h-3.5 w-3.5 text-[#7EE0A3]" aria-hidden="true" />
                <span>{liveTimeTag}</span>
              </span>
              <div className="inline-flex items-center gap-1 rounded-full border border-white/[0.09] bg-[#121518]/85 p-1">
                <button
                  type="button"
                  onClick={() => setOverviewMode('live')}
                  aria-pressed={overviewMode === 'live'}
                  className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
                    overviewMode === 'live'
                      ? 'bg-[#7EE0A3] text-[#0B0D0F]'
                      : 'text-neutral-300'
                  }`}
                >
                  Ngay lúc này
                </button>
                <button
                  type="button"
                  onClick={() => setOverviewMode('historical')}
                  aria-pressed={overviewMode === 'historical'}
                  className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
                    overviewMode === 'historical'
                      ? 'bg-[#38BDF8] text-[#0B0D0F]'
                      : 'text-neutral-300'
                  }`}
                >
                  TB 2022–2026
                </button>
              </div>
            </div>

            {/* 3 Warm Alabaster Signature City Hero Cards (Phone: 3-city quick pills + active card; Tablet & Desktop: 3-column bento) */}
            <section id="section-cities" aria-label="Tình trạng không khí tại 3 đô thị">
              {/* Mobile-only 3-City Quick Selector Bar */}
              <div className="mb-3 grid grid-cols-3 gap-2 md:hidden" role="group" aria-label="Chọn nhanh đô thị">
                {bundle.cities.map((city) => {
                  const snap = liveSnapshotMap.get(city.id);
                  const liveReading = snap?.currentNow;
                  const useLivePill = overviewMode === 'live' && Boolean(snap);
                  const pillAqi = useLivePill
                    ? (liveReading?.us_aqi ?? snap?.features.us_aqi ?? city.aqi_mean)
                    : city.aqi_mean;
                  const st = getAqiStyle(pillAqi);
                  const isSelected = focusedCity === city.id;
                  const shortCity =
                    city.id === 'Ho Chi Minh City' ? 'TP.HCM' : city.name_vi;

                  return (
                    <button
                      key={`pill-${city.id}`}
                      type="button"
                      onClick={() => setFocusedCity(city.id)}
                      aria-pressed={isSelected}
                      className={`touch-target flex cursor-pointer flex-col items-start justify-between rounded-2xl border px-3 py-2.5 text-left transition-all ${
                        isSelected
                          ? 'border-[#7EE0A3]/60 bg-[#7EE0A3]/14 shadow-md shadow-black/30'
                          : 'border-white/[0.08] bg-[#121518]/80 hover:border-white/20'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span
                          className={`truncate text-[11px] font-bold ${
                            isSelected ? 'text-white' : 'text-neutral-300'
                          }`}
                        >
                          {shortCity}
                        </span>
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: st.hex }}
                        />
                      </div>
                      <div className="mt-1 flex items-baseline gap-1">
                        <span className="font-display text-2xl font-extrabold leading-none text-white tabular-nums">
                          {pillAqi.toFixed(0)}
                        </span>
                        <span className="font-mono text-[9px] text-neutral-400">
                          AQI
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-3.5 lg:gap-6">
                {bundle.cities.map((city) => {
                  const brand = CITY_BRAND_COLORS[city.id];
                  const snap = liveSnapshotMap.get(city.id);
                  const liveReading = snap?.currentNow;
                  const useLiveCard = overviewMode === 'live' && Boolean(snap);

                  const cardAqi = useLiveCard
                    ? (liveReading?.us_aqi ?? snap?.features.us_aqi ?? city.aqi_mean)
                    : city.aqi_mean;
                  const cardPm25 = useLiveCard
                    ? (liveReading?.pm2_5 ?? snap?.features.pm2_5 ?? city.means.pm2_5)
                    : city.means.pm2_5;
                  const cardNo2 = useLiveCard
                    ? (liveReading?.nitrogen_dioxide ?? snap?.features.nitrogen_dioxide ?? city.means.nitrogen_dioxide)
                    : city.means.nitrogen_dioxide;

                  const st = getAqiStyle(cardAqi);
                  const pill = getAlabasterPillStyle(cardAqi);
                  const isSelected = focusedCity === city.id;
                  const gaugePct = Math.max(
                    5,
                    Math.min(95, (cardAqi / 220) * 100),
                  );

                  return (
                    <button
                      id={`city-card-${city.id}`}
                      key={city.id}
                      type="button"
                      onClick={() => setFocusedCity(city.id)}
                      aria-pressed={isSelected}
                      className={`hero-city-card scroll-mt-24 cursor-pointer flex-col justify-between gap-4 p-5 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7EE0A3] md:gap-4 md:p-4 lg:p-5 xl:gap-5 xl:p-7 ${
                        isSelected ? 'active-card flex' : 'hidden md:flex'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold text-neutral-500">
                            <MapPin
                              className="h-3.5 w-3.5 shrink-0"
                              style={{ color: brand.stroke }}
                              aria-hidden="true"
                            />
                            <span>Miền {city.region}</span>
                            <span className="md:hidden lg:inline">·</span>
                            <span className="font-mono md:hidden lg:inline">
                              {useLiveCard
                                ? isLiveApi
                                  ? `LIVE ${liveReading?.hourLabel ?? ''}`
                                  : 'Fallback'
                                : formatPopulationMillions(city.population)}
                            </span>
                          </div>
                          <h2 className="mt-1 truncate text-2xl font-extrabold tracking-tight text-[#141618] md:text-lg lg:text-2xl">
                            {city.name_vi}
                          </h2>
                        </div>

                        <span
                          className="shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-extrabold lg:px-3 lg:text-xs"
                          style={{ backgroundColor: pill.bg, color: pill.fg }}
                        >
                          {st.category === 'Unhealthy for Sensitive Groups'
                            ? 'Kém'
                            : st.labelVi}
                        </span>
                      </div>

                      {/* Giant Condensed Display AQI Number (Vertical stack on Tablet md & lg 1024px for crisp zero-wrap alignment; horizontal on Phone & Desktop xl+) */}
                      <div className="flex items-end gap-3 md:flex-col md:items-start md:gap-2 xl:flex-row xl:items-end xl:gap-4">
                        <span className="font-display text-[68px] font-extrabold leading-[0.84] tracking-tight text-[#141618] tabular-nums md:text-[58px] lg:text-[66px] xl:text-[84px]">
                          {cardAqi.toFixed(1)}
                        </span>
                        <div className="min-w-0 pb-1 leading-snug md:pb-0 xl:pb-1">
                          <p className="text-[11px] font-medium text-neutral-500 md:hidden xl:block xl:text-xs">
                            {useLiveCard
                              ? isLiveApi
                                ? 'US AQI lúc này'
                                : 'US AQI gần nhất'
                              : 'US AQI TB'}
                            <br />
                            {useLiveCard
                              ? formatDateVi(snap?.referenceDate ?? bundle.meta.date_end)
                              : `${city.days} ngày`}
                          </p>
                          <p className="mt-1 whitespace-nowrap font-mono text-[11px] font-bold text-[#141618] tabular-nums md:mt-0 xl:mt-1 xl:text-xs">
                            PM2.5: {cardPm25.toFixed(1)} µg/m³
                          </p>
                          <p className="hidden whitespace-nowrap font-mono text-[10px] font-medium text-neutral-500 md:block xl:hidden">
                            {useLiveCard
                              ? `US AQI · ${formatDateVi(snap?.referenceDate ?? bundle.meta.date_end)}`
                              : `US AQI TB · ${city.days} ngày`}
                          </p>
                        </div>
                      </div>

                      {/* Smooth Gradient AQI Track */}
                      <div>
                        <div className="aqi-gradient-track relative h-2.5 rounded-full">
                          <span
                            className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[#0B0D0F] bg-white shadow-md transition-all duration-500"
                            style={{ left: `${gaugePct}%` }}
                          />
                        </div>
                        <div className="mt-2 flex justify-between font-mono text-[11px] text-neutral-500">
                          <span>0</span>
                          <span>100</span>
                          <span>200+</span>
                        </div>
                      </div>

                      {/* Compact Footer Strip */}
                      <div className="flex items-center justify-between gap-2 border-t border-black/[0.08] pt-3 text-xs font-medium text-neutral-600">
                        {useLiveCard ? (
                          <div className="flex items-center gap-2 whitespace-nowrap font-mono text-[11px] tabular-nums lg:gap-3">
                            <span>
                              <span className="md:hidden xl:inline">TB 4 năm: </span>
                              <span className="hidden md:inline xl:hidden">TB </span>
                              <strong className="text-[#141618]">
                                {city.aqi_mean.toFixed(0)}
                              </strong>
                            </span>
                            <span>
                              NO₂{' '}
                              <strong className="text-[#141618]">
                                {cardNo2.toFixed(0)}
                              </strong>
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 whitespace-nowrap font-mono text-[11px] tabular-nums lg:gap-3">
                            <span className="md:hidden xl:inline">Med {city.aqi_median.toFixed(0)}</span>
                            <span>
                              &gt;150:{' '}
                              <strong className="text-[#141618]">
                                {city.days_over_150}n
                              </strong>
                            </span>
                            <span>
                              Max{' '}
                              <strong className="text-[#141618]">
                                {city.aqi_max.toFixed(0)}
                              </strong>
                            </span>
                          </div>
                        )}
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-bold lg:text-xs ${
                            isSelected ? 'text-emerald-700' : 'text-neutral-500'
                          }`}
                        >
                          {isSelected ? 'Đang xem' : 'Chi tiết'}
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Selected City Deep-Dive Bento: Health Recommendations Card + 6 Pollutants vs WHO */}
            {focusedCitySummary && (
              <section className="flex flex-col gap-5">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
                  <div>
                    <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#7EE0A3]">
                      {showLiveNow
                        ? `Phân tích trực tiếp (${liveTimeTag}) · Chuẩn WHO 2021`
                        : 'Hồ sơ trung bình 2022–2026 · Chuẩn WHO 2021'}
                    </span>
                    <h2 className="mt-0.5 text-2xl font-extrabold text-white sm:text-3xl">
                      Chi tiết không khí {focusedCitySummary.name_vi}
                    </h2>
                  </div>
                  <div className="inline-flex items-center gap-2 self-start rounded-full border border-white/10 bg-white/[0.06] px-4 py-1.5 font-mono text-xs font-semibold text-neutral-200 sm:self-auto">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: activeStyle.hex }}
                    />
                    <span>
                      PM2.5 {showLiveNow ? 'hiện tại' : 'trung bình'} gấp{' '}
                      <strong className="text-white">
                        {pm25WhoRatio.toFixed(1).replace('.', ',')}×
                      </strong>{' '}
                      ngưỡng WHO 24h (15 µg/m³)
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  {/* LEFT CARD (5 cols): Dedicated Khuyến nghị Sức khỏe (Health Recommendations) */}
                  <div
                    id="section-health-advice"
                    className="glass-panel flex flex-col justify-between gap-4 rounded-[28px] p-5 sm:p-6 lg:col-span-5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-white">
                          Khuyến nghị sức khỏe
                        </h3>
                        <p className="mt-0.5 text-xs text-neutral-400">
                          Tự động cập nhật theo mức US AQI {activeAqi.toFixed(1)}{' '}
                          tại {focusedCitySummary.name_vi}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-3 py-1 text-xs font-extrabold ${activeStyle.badgeClass}`}
                      >
                        {activeStyle.labelVi}
                      </span>
                    </div>

                    <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-2.5">
                      <p className="text-xs font-bold text-white">
                        {healthAdvice.headline}
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">
                        {healthAdvice.summary}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {healthAdvice.items.map((item) => {
                        const lv = getHealthLevelStyle(item.level);
                        const ItemIcon =
                          item.id === 'mask'
                            ? item.level === 'danger' || item.level === 'warning'
                              ? ShieldAlert
                              : Shield
                            : item.id === 'outdoor'
                              ? Activity
                              : item.id === 'indoor'
                                ? Home
                                : HeartPulse;
                        return (
                          <div
                            key={item.id}
                            className={`flex flex-col gap-2 rounded-2xl border p-3.5 ${lv.cardClass}`}
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${lv.iconClass}`}
                              >
                                <ItemIcon className="h-3.5 w-3.5" aria-hidden="true" />
                              </span>
                              <span className="text-xs font-bold text-white">
                                {item.title}
                              </span>
                            </div>
                            <p className="text-[11px] leading-relaxed text-neutral-300">
                              {item.action}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* RIGHT CARD (7 cols): 6 Pollutants vs WHO 2021 */}
                  <div className="glass-panel flex flex-col justify-between gap-4 rounded-[28px] p-5 sm:p-6 lg:col-span-7">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-white">
                          Thành phần 6 chất ô nhiễm chính tại{' '}
                          {focusedCitySummary.name_vi}
                        </h3>
                        <p className="mt-0.5 text-xs text-neutral-400">
                          {showLiveNow
                            ? 'Chỉ số quan trắc ngay lúc này · Đối chiếu chuẩn an toàn WHO 2021'
                            : 'Trung bình giai đoạn 2022–2026 · Đối chiếu chuẩn an toàn WHO 2021'}
                        </p>
                      </div>
                      <span className="rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 font-mono text-xs text-neutral-300 tabular-nums">
                        AOD {activeAod.toFixed(2)} · UV {activeUv.toFixed(2)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {WHO_POLLUTANT_META.map((pol) => {
                        const liveVal =
                          focusedLiveNow?.[pol.key] ??
                          focusedLiveSnap?.features[pol.key];
                        const displayVal =
                          showLiveNow && liveVal !== undefined
                            ? liveVal
                            : focusedCitySummary.means[pol.key];
                        const whoInfo = whoByMetric.get(pol.key);
                        const limit =
                          whoInfo?.limit ?? bundle.meta.who_2021_limits[pol.key];
                        const ratio = displayVal / limit;
                        const isOver = ratio >= 1;
                        const barPct = Math.min(
                          100,
                          Math.max(8, (ratio / 3.2) * 100),
                        );

                        return (
                          <div
                            key={pol.key}
                            className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5 transition-colors hover:border-white/[0.15]"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono text-xs font-extrabold text-white">
                                {pol.code}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                                  isOver
                                    ? 'bg-[#F06A5B]/15 text-[#F06A5B]'
                                    : 'bg-[#7EE0A3]/15 text-[#7EE0A3]'
                                }`}
                              >
                                {isOver
                                  ? `${ratio.toFixed(1)}× WHO`
                                  : 'Đạt chuẩn'}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-neutral-400">
                              {pol.name}
                            </p>
                            <div className="mt-2.5 flex items-baseline gap-1 font-mono tabular-nums">
                              <span className="text-xl font-extrabold text-white">
                                {displayVal >= 100
                                  ? displayVal.toFixed(0)
                                  : displayVal.toFixed(1)}
                              </span>
                              <span className="text-[10px] text-neutral-500">
                                {pol.unit}
                              </span>
                            </div>
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                              <div
                                className="h-full rounded-full transition-all duration-500"
                                style={{
                                  width: `${barPct}%`,
                                  backgroundColor: isOver ? '#F59E5B' : '#7EE0A3',
                                }}
                              />
                            </div>
                            <p className="mt-1.5 font-mono text-[10px] text-neutral-500">
                              WHO 24h: {limit} {pol.unit}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    {/* Compact Historical EPA 5-level strip for the focused city */}
                    <div className="rounded-2xl border border-white/[0.07] bg-[#0B0D0F]/60 px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-200">
                          <Users className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
                          <span>
                            Hồ sơ lịch sử 2022–2026 ({focusedCitySummary.days} ngày ·{' '}
                            {formatPopulationMillions(focusedCitySummary.population)} dân)
                          </span>
                        </span>
                        <span className="font-mono text-neutral-400 tabular-nums">
                          TB <strong className="text-white">{focusedCitySummary.aqi_mean.toFixed(1)}</strong> ·
                          Med <strong className="text-white">{focusedCitySummary.aqi_median.toFixed(0)}</strong> ·
                          &gt;150: <strong className="text-amber-300">{focusedCitySummary.days_over_150}n</strong> ·
                          Max <strong className="text-rose-300">{focusedCitySummary.aqi_max.toFixed(0)}</strong>
                        </span>
                      </div>
                      <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        {AQI_CATEGORY_META.map((cat) => {
                          const pct =
                            bundle.aggregates.aqi_categories[
                              focusedCitySummary.id
                            ][cat.key]?.pct ?? 0;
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
                  </div>
                </div>
              </section>
            )}

            {/* 3 Interactive Data Paradox Insight Cards (Swipeable Snap Strip on Phone, 3-col Grid on Tablet+) */}
            <section
              id="section-paradoxes"
              aria-label="Ba nghịch lý nổi bật trong dữ liệu không khí"
              className="flex flex-col gap-2"
            >
              <div className="flex items-center justify-between md:hidden">
                <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-neutral-400">
                  3 Nghịch lý dữ liệu
                </span>
                <span className="font-mono text-[10px] text-neutral-500">
                  Vuốt ngang →
                </span>
              </div>
              <div className="snap-strip flex gap-3 pb-1 md:grid md:grid-cols-3 md:gap-4 md:overflow-visible md:pb-0">
              <button
                type="button"
                onClick={() => {
                  setFocusedCity('Hanoi');
                  setOverviewMode('historical');
                  jumpToTarget(
                    'city-card-Hanoi',
                    '#38BDF8',
                    'Xem Nghịch lý 1: Hà Nội ô nhiễm nền cao nhất giai đoạn 2022–2026.',
                  );
                }}
                className="group glass-panel w-[82vw] max-w-[300px] shrink-0 snap-start cursor-pointer rounded-2xl border-l-4 border-l-[#38BDF8] p-4 text-left transition-colors hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-[#38BDF8] md:w-auto md:max-w-none"
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold text-[#38BDF8]">
                  <span>NGHỊCH LÝ 01 · DÂN SỐ ≠ Ô NHIỄM NỀN</span>
                  <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </div>
                <p className="mt-1.5 text-sm font-bold text-white">
                  Hà Nội dẫn đầu nền ô nhiễm dù ít dân hơn TP.HCM 1,74×
                </p>
                <p className="mt-1 text-xs leading-relaxed text-neutral-400">
                  Hà Nội đạt AQI TB{' '}
                  <strong className="font-mono text-[#38BDF8]">
                    {hnCity?.aqi_mean.toFixed(2)}
                  </strong>{' '}
                  với <strong className="font-mono text-white">{hnCity?.days_over_150}</strong>{' '}
                  ngày &gt;150, trong khi TP.HCM (14 tr dân) chỉ có{' '}
                  <span className="font-mono text-[#7EE0A3]">{hcmCity?.days_over_150}</span> ngày.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('analytics');
                  setAnalyticsSubTab('peak-who');
                  setFocusedCity('Haiphong');
                  jumpToTarget(
                    'section-haiphong-peak',
                    '#FB923C',
                    'Đã mở tab Thống kê xem đỉnh cực đoan Hải Phòng 19/05/2023.',
                  );
                }}
                className="group glass-panel w-[82vw] max-w-[300px] shrink-0 snap-start cursor-pointer rounded-2xl border-l-4 border-l-[#FB923C] p-4 text-left transition-colors hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-[#FB923C] md:w-auto md:max-w-none"
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold text-[#FB923C]">
                  <span>NGHỊCH LÝ 02 · ĐỈNH CỰC ĐOAN HẢI PHÒNG</span>
                  <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </div>
                <p className="mt-1.5 text-sm font-bold text-white">
                  Kỷ lục 280,54 bùng phát tại Hải Phòng, lan về Hà Nội sau 1 ngày
                </p>
                <p className="mt-1 text-xs leading-relaxed text-neutral-400">
                  Ngày <strong className="font-mono text-[#FB923C]">19/05/2023</strong> vọt lên{' '}
                  <strong className="font-mono text-[#FB923C]">
                    {hpCity?.aqi_max.toFixed(2)}
                  </strong>
                  , mở tab Thống kê để xem biểu đồ lan truyền tuần 16–22/05.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('series');
                  setFocusedCity('Ho Chi Minh City');
                  setSeriesMetric('no2');
                  setHighlightedSeriesCity('Ho Chi Minh City');
                  jumpToTarget(
                    'section-timeseries',
                    '#7EE0A3',
                    'Đã mở chuỗi thời gian NO2 cho TP.HCM.',
                  );
                }}
                className="group glass-panel w-[82vw] max-w-[300px] shrink-0 snap-start cursor-pointer rounded-2xl border-l-4 border-l-[#7EE0A3] p-4 text-left transition-colors hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-[#7EE0A3] md:w-auto md:max-w-none"
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold text-[#7EE0A3]">
                  <span>NGHỊCH LÝ 03 · AQI THẤP NHƯNG NO2 ĐỈNH</span>
                  <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </div>
                <p className="mt-1.5 text-sm font-bold text-white">
                  TP.HCM sạch AQI nhất nhưng dẫn đầu khí thải NO2 đô thị
                </p>
                <p className="mt-1 text-xs leading-relaxed text-neutral-400">
                  NO2 TB đạt{' '}
                  <strong className="font-mono text-[#7EE0A3]">
                    {hcmCity?.means.nitrogen_dioxide.toFixed(2)} µg/m³
                  </strong>{' '}
                  (vượt Hà Nội &amp; gấp 2,2× Hải Phòng) — xem ngay trên Chuỗi thời gian.
                </p>
              </button>
              </div>
            </section>

            {/* Open-Meteo LIVE API & Tomorrow RF Forecast (synced with shared feed) */}
            <OpenMeteoLiveCard
              bundle={bundle}
              rfModel={rfModel}
              rfLoading={rfLoading}
              onEnsureRfModel={ensureRfModel}
              sharedFeed={liveFeed}
              sharedFetching={liveLoading}
              onSharedRefresh={onRefreshLive}
              onSharedOfflinePreview={onOfflinePreview}
            />

            {!isLiveApi && liveFeed?.fallbackReason && (
              <div className="flex items-center gap-2 text-[11px] text-neutral-500">
                <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                <span>Ghi chú đồng bộ Live: {liveFeed.fallbackReason}</span>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 2: CHUỖI THỜI GIAN & MÙA VỤ (KHÔNG ĐỊA HÌNH 3D) ==================== */}
        {bundle && !loading && activeTab === 'series' && (
          <div
            role="tabpanel"
            aria-labelledby="lab-tab-series"
            className="tab-panel-enter flex flex-col gap-6"
          >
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

            <SeasonalityHeatmap bundle={bundle} />
          </div>
        )}

        {/* ==================== TAB 3: THỐNG KÊ, WHO 2021 & KHÔNG GIAN 3D ==================== */}
        {bundle && !loading && activeTab === 'analytics' && (
          <div
            role="tabpanel"
            aria-labelledby="lab-tab-analytics"
            className="tab-panel-enter flex flex-col gap-6"
          >
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#38BDF8] sm:text-[11px]">
                  Phân tích Khoa học Dữ liệu
                </span>
                <p className="mt-0.5 hidden text-xs text-neutral-400 sm:block">
                  Tách riêng 3 cụm phân tích giúp quan sát rõ ràng từng biểu đồ mà không rối mắt.
                </p>
              </div>
              <div className="grid w-full grid-cols-3 items-center gap-1 rounded-2xl border border-white/[0.09] bg-[#121518]/90 p-1 md:inline-flex md:w-auto md:rounded-full">
                {(
                  [
                    {
                      id: 'galaxy',
                      label: 'Không gian 3D & Scatter',
                      shortLabel: '3D & Scatter',
                      icon: Atom,
                    },
                    {
                      id: 'peak-who',
                      label: 'Đỉnh 19/05 & WHO 2021',
                      shortLabel: '19/05 & WHO',
                      icon: Activity,
                    },
                    {
                      id: 'numpy',
                      label: 'NumPy & Tương quan 11×11',
                      shortLabel: 'NumPy 11×11',
                      icon: BarChart3,
                    },
                  ] as const
                ).map((sub) => {
                  const active = analyticsSubTab === sub.id;
                  const SubIcon = sub.icon;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setAnalyticsSubTab(sub.id)}
                      aria-pressed={active}
                      className={`inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#38BDF8] md:min-h-0 md:rounded-full md:px-3.5 md:text-xs ${
                        active
                          ? 'bg-[#38BDF8] text-[#0B0D0F]'
                          : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <SubIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate md:hidden">{sub.shortLabel}</span>
                      <span className="hidden md:inline">{sub.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {analyticsSubTab === 'galaxy' && (
              <div className="tab-panel-enter flex flex-col gap-6">
                <Suspense
                  fallback={
                    <div className="glass-panel flex h-[420px] items-center justify-center gap-2 rounded-[28px] text-sm text-neutral-400">
                      <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
                      <span>Đang khởi tạo đám mây điểm 3D (3.882 ngày)...</span>
                    </div>
                  }
                >
                  <PollutionCube3D bundle={bundle} />
                </Suspense>
                <Pm25AqiScatter bundle={bundle} />
              </div>
            )}

            {analyticsSubTab === 'peak-who' && (
              <div className="tab-panel-enter">
                <PeakAndWhoSection
                  bundle={bundle}
                  onJumpTo3DPeak={() =>
                    onOpenStageScene('storytelling', 'haiphong')
                  }
                />
              </div>
            )}

            {analyticsSubTab === 'numpy' && (
              <div className="tab-panel-enter">
                <NumpyAnalyticsSection bundle={bundle} />
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 4: PHÒNG LAB AI 3D ==================== */}
        {bundle && !loading && activeTab === 'ai' && (
          <div
            role="tabpanel"
            aria-labelledby="lab-tab-ai"
            className="tab-panel-enter min-w-0 flex flex-col gap-6"
          >
            <MlLabSection
              bundle={bundle}
              rfModel={rfModel}
              rfLoading={rfLoading}
              rfError={rfError}
              onActivateRf={() => void ensureRfModel()}
              liveFeed={liveFeed}
              liveLoading={liveLoading}
              onRefreshLive={onRefreshLive}
            />
          </div>
        )}
      </div>

      {/* Dedicated Mobile Bottom Tab Dock (< md, thumb-zone navigation) */}
      <nav
        aria-label="Điều hướng phân khu Data Lab trên điện thoại"
        className="mobile-bottom-dock fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.1] bg-[#0B0D0F]/95 px-2 pt-1.5 backdrop-blur-xl md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
          {LAB_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            const Icon =
              tab.id === 'overview'
                ? Compass
                : tab.id === 'series'
                  ? LineChart
                  : tab.id === 'analytics'
                    ? BarChart3
                    : BrainCircuit;
            return (
              <button
                key={`mobile-${tab.id}`}
                type="button"
                aria-current={selected ? 'page' : undefined}
                onClick={() => {
                  setActiveTab(tab.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`flex min-h-[50px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1.5 text-[10px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] ${
                  selected
                    ? 'bg-[#7EE0A3]/16 text-[#7EE0A3]'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${selected ? 'text-[#7EE0A3]' : 'text-neutral-400'}`}
                  aria-hidden="true"
                />
                <span className="truncate">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
