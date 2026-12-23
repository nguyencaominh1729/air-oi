import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BarChart2,
  Box,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  Cpu,
  Loader2,
  Radio,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type {
  AirQualityBundle,
  CityId,
  MlNumericFeatureName,
  RfModel,
} from '../../types/airQuality';
import { CITY_BRAND_COLORS, getAqiStyle } from '../../lib/aqiScale';
import {
  explainLinearContributions,
  predictRandomForest,
} from '../../lib/mlEngine';
import {
  buildFeatureVector,
  buildMlPresets,
  defaultNumericFeatures,
  extractLiveNumericFeatures,
  sanitizeFeatureInput,
  type LiveFeedResult,
  type NumericFeatureMap,
} from '../../lib/openMeteoLive';

const AtmosphericDiorama3D = lazy(() =>
  import('../three/AtmosphericDiorama3D').then((m) => ({
    default: m.AtmosphericDiorama3D,
  })),
);

type MlSubView = 'simulator' | 'benchmark';

interface SliderDef {
  key: MlNumericFeatureName;
  label: string;
  unit: string;
  step: number;
}

const PRIMARY_SLIDERS: readonly SliderDef[] = [
  { key: 'pm2_5', label: 'PM2.5 hôm nay', unit: 'µg/m³', step: 0.5 },
  { key: 'us_aqi', label: 'US AQI hôm nay', unit: 'AQI', step: 1 },
  { key: 'pm10', label: 'PM10 hôm nay', unit: 'µg/m³', step: 0.5 },
  { key: 'nitrogen_dioxide', label: 'NO2', unit: 'µg/m³', step: 0.5 },
  { key: 'ozone', label: 'Ozone (O3)', unit: 'µg/m³', step: 1 },
  {
    key: 'aerosol_optical_depth',
    label: 'AOD (Sol khí)',
    unit: 'idx',
    step: 0.02,
  },
  { key: 'month', label: 'Tháng trong năm', unit: '', step: 1 },
];

const EXTRA_SLIDERS: readonly SliderDef[] = [
  { key: 'aqi_lag1', label: 'US AQI hôm qua (lag-1)', unit: 'AQI', step: 1 },
  {
    key: 'pm25_lag1',
    label: 'PM2.5 hôm qua (lag-1)',
    unit: 'µg/m³',
    step: 0.5,
  },
  { key: 'carbon_monoxide', label: 'CO', unit: 'µg/m³', step: 10 },
  { key: 'sulphur_dioxide', label: 'SO2', unit: 'µg/m³', step: 0.5 },
  { key: 'uv_index', label: 'Chỉ số UV (TB 24h)', unit: 'idx', step: 0.05 },
];

const FEATURE_LABELS_VI: Record<string, string> = {
  us_aqi: 'US AQI hôm nay',
  pm2_5: 'PM2.5 hôm nay',
  pm10: 'PM10 hôm nay',
  carbon_monoxide: 'CO',
  nitrogen_dioxide: 'NO2',
  sulphur_dioxide: 'SO2',
  ozone: 'Ozone (O3)',
  aerosol_optical_depth: 'AOD (Sol khí)',
  uv_index: 'UV Index (TB 24h)',
  aqi_lag1: 'US AQI hôm qua',
  pm25_lag1: 'PM2.5 hôm qua',
  month: 'Tháng',
  city_name_Hanoi: 'Đô thị: Hà Nội',
  city_name_Haiphong: 'Đô thị: Hải Phòng',
  'city_name_Ho Chi Minh City': 'Đô thị: TP.HCM',
};

const CITIES: readonly CityId[] = ['Hanoi', 'Haiphong', 'Ho Chi Minh City'];

interface MlLabSectionProps {
  bundle: AirQualityBundle;
  rfModel: RfModel | null;
  rfLoading: boolean;
  rfError: string | null;
  onActivateRf: () => void;
  liveFeed?: LiveFeedResult | null;
  liveLoading?: boolean;
  onRefreshLive?: () => void;
}

export function MlLabSection({
  bundle,
  rfModel,
  rfLoading,
  rfError,
  onActivateRf,
  liveFeed = null,
  liveLoading = false,
  onRefreshLive,
}: MlLabSectionProps) {
  const [mlSubView, setMlSubView] = useState<MlSubView>('simulator');
  const [selectedCity, setSelectedCity] = useState<CityId>('Hanoi');
  const [backtestCity, setBacktestCity] = useState<CityId>('Hanoi');
  const [inputs, setInputs] = useState<NumericFeatureMap>(() =>
    defaultNumericFeatures(bundle, 'Hanoi'),
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(
    'typical-hanoi',
  );
  const [showExtraSliders, setShowExtraSliders] = useState(false);
  const [showAllImportances, setShowAllImportances] = useState(false);
  const [hoveredBtIdx, setHoveredBtIdx] = useState<number | null>(null);

  const presets = useMemo(() => buildMlPresets(bundle), [bundle]);
  const liveCityData = useMemo(
    () => extractLiveNumericFeatures(bundle, selectedCity, liveFeed),
    [bundle, selectedCity, liveFeed],
  );
  const isLiveInputActive = activePresetId === 'live-now';

  // Keep inputs synced automatically when liveFeed refreshes while Live input mode is active
  useEffect(() => {
    if (activePresetId !== 'live-now') return;
    setInputs({ ...liveCityData.features });
  }, [activePresetId, liveCityData]);

  const handleCityChange = (city: CityId) => {
    setSelectedCity(city);
    setBacktestCity(city);
    if (activePresetId === 'live-now') {
      const nextLive = extractLiveNumericFeatures(bundle, city, liveFeed);
      setInputs({ ...nextLive.features });
      return;
    }
    setInputs(defaultNumericFeatures(bundle, city));
    setActivePresetId(null);
  };

  const handleLoadRealAirData = () => {
    const nextLive = extractLiveNumericFeatures(bundle, selectedCity, liveFeed);
    setInputs({ ...nextLive.features });
    setActivePresetId('live-now');
    if (!rfModel && !rfLoading) {
      onActivateRf();
    }
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedCity(preset.city);
    setBacktestCity(preset.city);
    setInputs({ ...preset.values });
    setActivePresetId(preset.id);
    // Ensure RF model is lazy-loaded so real RF prediction appears right away
    if (!rfModel && !rfLoading) {
      onActivateRf();
    }
  };

  // Assemble exact 15-feature input vector matching bundle.ml.features order
  const featureVector = useMemo<number[]>(
    () => buildFeatureVector(bundle.ml.features, selectedCity, inputs),
    [bundle.ml.features, inputs, selectedCity],
  );

  const lrExplanation = useMemo(
    () => explainLinearContributions(bundle.ml.linear_regression, featureVector),
    [bundle.ml.linear_regression, featureVector],
  );

  const rfPrediction = useMemo(() => {
    if (!rfModel) return null;
    return predictRandomForest(rfModel, featureVector);
  }, [rfModel, featureVector]);

  const topContributions = useMemo(() => {
    return [...lrExplanation.contributions]
      .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
      .slice(0, 7);
  }, [lrExplanation.contributions]);

  const maxAbsContrib = Math.max(
    1,
    ...topContributions.map((c) => Math.abs(c.contribution)),
  );

  const sortedImportances = useMemo(() => {
    const sorted = [...bundle.ml.feature_importances].sort(
      (a, b) => b.importance - a.importance,
    );
    return showAllImportances ? sorted : sorted.slice(0, 8);
  }, [bundle.ml.feature_importances, showAllImportances]);

  const pm25Importance =
    bundle.ml.feature_importances.find((f) => f.feature === 'pm2_5')
      ?.importance ?? 0.8723;

  // Backtest 60-day chart points for backtestCity
  const backtest = bundle.ml.test_60_days[backtestCity];
  const btSummary = useMemo(() => {
    if (backtest.length === 0) return { maeRf: 0, maeLr: 0, maxVal: 180 };
    let rfErrSum = 0;
    let lrErrSum = 0;
    let maxVal = 160;
    for (const pt of backtest) {
      rfErrSum += Math.abs(pt.rf - pt.actual);
      lrErrSum += Math.abs(pt.lr - pt.actual);
      maxVal = Math.max(maxVal, pt.actual, pt.rf, pt.lr);
    }
    return {
      maeRf: rfErrSum / backtest.length,
      maeLr: lrErrSum / backtest.length,
      maxVal: maxVal * 1.12,
    };
  }, [backtest]);

  const activeBtIdx =
    hoveredBtIdx !== null
      ? Math.min(hoveredBtIdx, Math.max(0, backtest.length - 1))
      : Math.max(0, backtest.length - 1);
  const activeBtPoint = backtest[activeBtIdx];

  // Backtest SVG geometry
  const btW = 880;
  const btH = 230;
  const btPadL = 44;
  const btPadR = 18;
  const btPadT = 20;
  const btPadB = 32;
  const btPlotW = btW - btPadL - btPadR;
  const btPlotH = btH - btPadT - btPadB;
  const btX = (idx: number) =>
    btPadL +
    (backtest.length <= 1 ? 0 : (idx / (backtest.length - 1)) * btPlotW);
  const btY = (val: number) =>
    btPadT + btPlotH - (val / btSummary.maxVal) * btPlotH;

  const primaryPred =
    rfPrediction ?? Number(lrExplanation.prediction.toFixed(2));
  const predStyle = getAqiStyle(primaryPred);
  const activePresetObj = presets.find((p) => p.id === activePresetId);

  const updateFeatureValue = (key: MlNumericFeatureName, rawNext: number) => {
    const safeVal = sanitizeFeatureInput(key, rawNext);
    setActivePresetId(null);
    setInputs((prev) => ({
      ...prev,
      [key]: safeVal,
      ...(key === 'pm2_5' && !showExtraSliders ? { pm25_lag1: safeVal } : {}),
      ...(key === 'us_aqi' && !showExtraSliders ? { aqi_lag1: safeVal } : {}),
    }));
  };

  const renderSliderRow = (s: SliderDef) => {
    const stat = bundle.ml.feature_stats[selectedCity][s.key];
    const rawVal = inputs[s.key];
    const baseMin = s.key === 'month' ? 1 : Number(stat.min.toFixed(2));
    const baseMax = s.key === 'month' ? 12 : Number(stat.max.toFixed(2));
    const min = s.key === 'month' ? 1 : Math.min(baseMin, rawVal);
    const max = s.key === 'month' ? 12 : Math.max(baseMax, rawVal);
    const sliderVal = Math.min(max, Math.max(min, rawVal));
    const inputId = `ml-input-${s.key}`;
    const displayNum =
      s.key === 'aerosol_optical_depth' || s.key === 'uv_index'
        ? Number(rawVal.toFixed(2))
        : s.key === 'month'
          ? Math.round(rawVal)
          : Number(rawVal.toFixed(1));

    return (
      <div key={s.key} className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <label htmlFor={inputId} className="font-medium text-slate-200">
            {s.label}
          </label>
          <div className="flex items-center gap-1.5 font-mono">
            <span className="hidden text-[10px] text-slate-500 sm:inline">
              [{baseMin}–{baseMax}]
            </span>
            <input
              id={inputId}
              type="number"
              inputMode="decimal"
              min={s.key === 'month' ? 1 : 0}
              max={s.key === 'month' ? 12 : undefined}
              step={s.step}
              value={displayNum}
              aria-label={`Nhập giá trị thực tế cho ${s.label}`}
              onChange={(event) => {
                if (event.target.value === '') return;
                const parsed = Number(event.target.value);
                if (Number.isFinite(parsed)) {
                  updateFeatureValue(s.key, parsed);
                }
              }}
              className="w-[74px] rounded-lg border border-white/[0.14] bg-[#121518] px-2 py-0.5 text-right font-mono text-xs font-bold text-[#7EE0A3] tabular-nums transition-colors focus:border-[#7EE0A3] focus:outline-none"
            />
            {s.unit && (
              <span className="w-10 text-left text-[10px] text-slate-400">
                {s.unit}
              </span>
            )}
          </div>
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={s.step}
          value={sliderVal}
          aria-label={`Thanh trượt ${s.label}`}
          onChange={(event) =>
            updateFeatureValue(s.key, Number(event.target.value))
          }
          className="air-slider my-0.5 w-full cursor-pointer"
        />
      </div>
    );
  };

  return (
    <section
      id="section-rf-model"
      className="glass-panel min-w-0 scroll-mt-24 overflow-hidden rounded-[28px] p-4 sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-widest text-[#7EE0A3]">
            <BrainCircuit className="h-4 w-4" aria-hidden="true" />
            <span>
              RANDOM FOREST 150 CÂY · 3D ATMOSPHERIC DIORAMA &amp; EXPLAINABLE AI
            </span>
          </div>
          <h2 className="mt-1 text-xl font-extrabold text-white sm:text-2xl">
            Phòng thí nghiệm Học máy &amp; Giả lập Kịch bản What-If 3D
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-neutral-400 sm:hidden">
            Giả lập 3D kịch bản không khí và so sánh độ chính xác Random Forest (R² = 0,84).
          </p>
          <p className="mt-1 hidden max-w-3xl text-xs leading-relaxed text-neutral-400 sm:block">
            Chia tập theo thời gian (split{' '}
            <span className="font-mono font-semibold text-neutral-200">
              {bundle.ml.split_date}
            </span>
            : <span className="font-mono">{bundle.ml.train_size}</span> train /{' '}
            <span className="font-mono">{bundle.ml.test_size}</span> test — không
            rò rỉ tương lai). Tệp{' '}
            <code className="font-mono text-[#38BDF8]">rf_model.json</code> (1,96
            MB) chỉ được lazy-load khi bạn kích hoạt.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rfModel ? (
            <span className="inline-flex items-center gap-2 rounded-full border border-[#7EE0A3]/45 bg-[#7EE0A3]/15 px-3.5 py-1.5 font-mono text-xs font-semibold text-[#7EE0A3]">
              <Cpu className="h-4 w-4 text-[#7EE0A3]" aria-hidden="true" />
              RF {rfModel.n_estimators} cây đã nạp (live)
            </span>
          ) : (
            <button
              type="button"
              onClick={onActivateRf}
              disabled={rfLoading}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#7EE0A3] px-4 py-2 text-xs font-extrabold text-[#0B0D0F] shadow-lg shadow-[#7EE0A3]/20 transition-colors hover:bg-emerald-300 disabled:cursor-wait disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7EE0A3]"
            >
              {rfLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Đang nạp rf_model.json...
                </>
              ) : (
                <>
                  <Cpu className="h-4 w-4" aria-hidden="true" />
                  Kích hoạt Random Forest (150 cây)
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Sub-view Switcher: Keep ML Lab ultra-clean by focusing on 3D What-If OR Benchmark/Backtest */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-y border-white/[0.08] py-3 sm:mt-5">
        <div className="grid w-full grid-cols-2 items-center gap-1 rounded-2xl border border-white/[0.09] bg-[#0B0D0F]/70 p-1 sm:inline-flex sm:w-auto sm:rounded-full">
          <button
            type="button"
            onClick={() => setMlSubView('simulator')}
            aria-pressed={mlSubView === 'simulator'}
            className={`inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] sm:min-h-0 sm:rounded-full sm:px-3.5 sm:text-xs ${
              mlSubView === 'simulator'
                ? 'bg-[#7EE0A3] text-[#0B0D0F]'
                : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Box className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate sm:hidden">Giả lập 3D</span>
            <span className="hidden sm:inline">Giả lập What-If 3D &amp; Explainer</span>
          </button>
          <button
            type="button"
            onClick={() => setMlSubView('benchmark')}
            aria-pressed={mlSubView === 'benchmark'}
            className={`inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#38BDF8] sm:min-h-0 sm:rounded-full sm:px-3.5 sm:text-xs ${
              mlSubView === 'benchmark'
                ? 'bg-[#38BDF8] text-[#0B0D0F]'
                : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate sm:hidden">Benchmark 60n</span>
            <span className="hidden sm:inline">Benchmark &amp; Backtest 60 ngày</span>
          </button>
        </div>

        <span className="hidden font-mono text-[11px] text-neutral-400 md:inline">
          Best Model: Random Forest (R² = 0,84 · MAE = 10,83)
        </span>
      </div>

      {rfError && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-xl border border-red-500/45 bg-red-950/45 px-4 py-2.5 text-xs text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <span>Lỗi tải rf_model.json: {rfError}</span>
        </div>
      )}

      {/* SUB-VIEW B: Benchmark Table, Feature Importance & 60-Day Backtest */}
      {mlSubView === 'benchmark' && (
      <div className="tab-panel-enter">
      {/* Row 1: 3-Model Comparison Table + Real Feature Importance */}
      <div className="mt-5 grid gap-5 lg:grid-cols-12">
        {/* 3-Model Benchmark Table */}
        <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/70 p-4 lg:col-span-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
                <Award className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
                <span>Bảng so sánh 3 Mô hình (Tập Test {bundle.ml.test_size} dòng)</span>
              </div>
              <span className="rounded-md bg-[#34D399]/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#34D399]">
                Best: R² = 0,84
              </span>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label="Bảng so sánh MAE, RMSE và R2 của 3 mô hình dự báo US AQI"
              className="table-scroll-region mt-3 rounded-xl border border-slate-800/80"
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-300">
                  <tr>
                    <th scope="col" className="px-3 py-2.5">Mô hình</th>
                    <th scope="col" className="px-3 py-2.5 text-right">MAE ↓</th>
                    <th scope="col" className="px-3 py-2.5 text-right">RMSE ↓</th>
                    <th scope="col" className="px-3 py-2.5 text-right">R² ↑</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                  {bundle.ml.metrics.map((m, idx) => {
                    const isBest = idx === 0;
                    return (
                      <tr
                        key={m.model}
                        className={
                          isBest
                            ? 'bg-emerald-500/[0.1]'
                            : 'hover:bg-slate-900/60'
                        }
                      >
                        <th
                          scope="row"
                          className="px-3 py-3 font-sans font-semibold text-slate-100"
                        >
                          <div className="flex items-center gap-2">
                            <span>{m.model}</span>
                            {isBest && (
                              <span className="rounded bg-[#34D399]/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#34D399]">
                                Tốt nhất
                              </span>
                            )}
                          </div>
                        </th>
                        <td
                          className={`px-3 py-3 text-right font-bold ${
                            isBest ? 'text-[#34D399]' : 'text-slate-200'
                          }`}
                        >
                          {m.mae.toFixed(3)}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-bold ${
                            isBest ? 'text-[#34D399]' : 'text-slate-200'
                          }`}
                        >
                          {m.rmse.toFixed(3)}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-bold ${
                            isBest ? 'text-[#34D399]' : 'text-slate-200'
                          }`}
                        >
                          {m.r2.toFixed(4)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <p className="mt-3 rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2 text-[11px] leading-relaxed text-slate-300">
            So với Baseline (dùng AQI hôm nay đoán ngày mai, MAE{' '}
            <span className="font-mono">17,81</span>), Random Forest giảm sai số
            tuyệt đối trung bình tới{' '}
            <strong className="font-mono text-[#34D399]">41,9%</strong> và nâng
            hệ số giải thích R² từ <span className="font-mono">0,50</span> lên{' '}
            <strong className="font-mono text-[#34D399]">0,84</strong>.
          </p>
        </div>

        {/* Real Feature Importance Chart */}
        <div className="rounded-2xl border border-slate-800/90 bg-slate-950/70 p-4 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
              <BarChart2 className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
              <span>Feature Importance thật (Random Forest)</span>
            </div>
            <button
              type="button"
              onClick={() => setShowAllImportances((v) => !v)}
              className="cursor-pointer rounded-lg border border-slate-700/80 px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              {showAllImportances ? 'Thu gọn Top 8' : 'Xem đủ 15 biến'}
            </button>
          </div>

          <div className="mt-2.5 rounded-xl border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-3 py-2 text-xs text-sky-100">
            <strong className="font-mono text-[#38BDF8]">pm2_5</strong> chiếm{' '}
            <strong className="font-mono text-white">
              {(pm25Importance * 100).toFixed(2)}%
            </strong>{' '}
            tầm quan trọng mô hình — áp đảo hoàn toàn các biến còn lại vì US AQI
            tại 3 đô thị Việt Nam bị chi phối chủ yếu bởi bụi mịn PM2.5.
          </div>

          <div className="mt-3 flex flex-col gap-2">
            {sortedImportances.map((fi) => {
              const pct = fi.importance * 100;
              const isDominant = fi.feature === 'pm2_5';
              return (
                <div
                  key={fi.feature}
                  className="grid grid-cols-[106px_1fr_48px] items-center gap-2 text-xs sm:grid-cols-[136px_1fr_54px] sm:gap-2.5"
                >
                  <span
                    className={`truncate ${
                      isDominant
                        ? 'font-mono font-bold text-[#38BDF8]'
                        : 'text-slate-300'
                    }`}
                    title={fi.feature}
                  >
                    {FEATURE_LABELS_VI[fi.feature] ?? fi.feature}
                  </span>
                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-800/90">
                    <div
                      className={`h-full rounded-full ${
                        isDominant
                          ? 'bg-gradient-to-r from-[#38BDF8] to-[#34D399]'
                          : 'bg-slate-400/80'
                      }`}
                      style={{ width: `${Math.max(pct, 1.4)}%` }}
                    />
                  </div>
                  <span
                    className={`text-right font-mono font-semibold tabular-nums ${
                      isDominant ? 'text-[#38BDF8]' : 'text-slate-300'
                    }`}
                  >
                    {pct.toFixed(2)}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 2: 60-Day Actual vs Predicted Chart (City-Selectable) */}
      <div className="mt-5 rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-100">
              Kiểm chứng 60 Ngày Cuối Tập Test — Actual vs Random Forest vs Linear
            </h3>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400">
              {CITY_BRAND_COLORS[backtestCity].nameVi}: MAE 60 ngày RF ={' '}
              <strong className="text-[#34D399]">
                {btSummary.maeRf.toFixed(2)}
              </strong>{' '}
              vs Linear ={' '}
              <strong className="text-[#38BDF8]">
                {btSummary.maeLr.toFixed(2)}
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Chọn thành phố biểu đồ kiểm chứng 60 ngày"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-700/80 bg-slate-900/90 p-1"
            >
              {CITIES.map((city) => {
                const brand = CITY_BRAND_COLORS[city];
                const active = backtestCity === city;
                return (
                  <button
                    key={city}
                    type="button"
                    onClick={() => {
                      setBacktestCity(city);
                      setHoveredBtIdx(null);
                    }}
                    aria-pressed={active}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                      active
                        ? brand.chipClass
                        : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: brand.stroke }}
                    />
                    {brand.nameVi}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 text-[11px] text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-slate-100" /> Thực tế
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#34D399]" /> RF
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#38BDF8]" /> Linear
              </span>
            </div>
          </div>
        </div>

        <div className="mt-2.5 flex items-center justify-between font-mono text-[10px] text-slate-400 sm:hidden">
          <span>So sánh Thực tế vs RF</span>
          <span>Vuốt ngang ↔</span>
        </div>
        <div
          tabIndex={0}
          role="region"
          aria-label="Biểu đồ kiểm chứng 60 ngày cuối tập Test"
          className="mt-1.5 w-full overflow-x-auto sm:mt-3"
        >
          <svg
            viewBox={`0 0 ${btW} ${btH}`}
            className="h-auto min-w-[600px] w-full select-none"
            role="img"
            aria-label={`So sánh dự báo 60 ngày cuối tại ${CITY_BRAND_COLORS[backtestCity].nameVi}: Thực tế, Random Forest và Linear Regression`}
            onMouseLeave={() => setHoveredBtIdx(null)}
          >
            {/* Horizontal gridlines */}
            {[0, 50, 100, 150, 200]
              .filter((t) => t <= btSummary.maxVal)
              .map((tick) => {
                const y = btY(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={btPadL}
                      y1={y}
                      x2={btW - btPadR}
                      y2={y}
                      stroke={
                        tick === 150
                          ? 'rgba(239, 68, 68, 0.45)'
                          : 'rgba(148, 163, 184, 0.14)'
                      }
                      strokeDasharray={tick === 0 ? undefined : '4 4'}
                    />
                    <text
                      x={btPadL - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill={tick === 150 ? '#fca5a5' : '#94a3b8'}
                      fontSize="10.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

            {/* Lines: Actual, LR, RF */}
            {(['actual', 'lr', 'rf'] as const).map((seriesKey) => {
              const stroke =
                seriesKey === 'actual'
                  ? '#f1f5f9'
                  : seriesKey === 'rf'
                    ? '#34D399'
                    : '#38BDF8';
              const d = backtest
                .map(
                  (pt, i) =>
                    `${i === 0 ? 'M' : 'L'} ${btX(i).toFixed(1)} ${btY(pt[seriesKey]).toFixed(1)}`,
                )
                .join(' ');
              return (
                <g key={seriesKey}>
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={
                      seriesKey === 'rf'
                        ? 2.5
                        : seriesKey === 'actual'
                          ? 2
                          : 1.5
                    }
                    strokeDasharray={seriesKey === 'lr' ? '5 3' : undefined}
                    opacity={seriesKey === 'lr' ? 0.85 : 1}
                  />
                  {activeBtPoint && (
                    <circle
                      cx={btX(activeBtIdx)}
                      cy={btY(activeBtPoint[seriesKey])}
                      r={seriesKey === 'rf' ? 4.5 : 3.5}
                      fill={stroke}
                      stroke="#050914"
                      strokeWidth="1.5"
                    />
                  )}
                </g>
              );
            })}

            {/* Crosshair */}
            <line
              x1={btX(activeBtIdx)}
              y1={btPadT}
              x2={btX(activeBtIdx)}
              y2={btH - btPadB}
              stroke="rgba(226, 232, 240, 0.4)"
              strokeDasharray="3 3"
            />

            {/* X labels (sparse) */}
            {backtest.map((pt, idx) => {
              if (idx % 12 !== 0 && idx !== backtest.length - 1) return null;
              return (
                <text
                  key={pt.date}
                  x={btX(idx)}
                  y={btH - 10}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {pt.date.slice(5)}
                </text>
              );
            })}

            {/* Hover hit strips */}
            {backtest.map((pt, idx) => {
              const colW = btPlotW / Math.max(backtest.length - 1, 1);
              return (
                <rect
                  key={`bt-hit-${pt.date}`}
                  x={btX(idx) - colW / 2}
                  y={btPadT}
                  width={colW}
                  height={btPlotH}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoveredBtIdx(idx)}
                />
              );
            })}
          </svg>
        </div>

        {/* Active Backtest Day Readout */}
        {activeBtPoint && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 font-mono text-xs text-slate-200 tabular-nums">
            <span>
              Ngày kiểm chứng: <strong className="text-white">{activeBtPoint.date}</strong>
            </span>
            <div className="flex flex-wrap items-center gap-4">
              <span>
                Thực tế: <strong className="text-slate-100">{activeBtPoint.actual.toFixed(1)}</strong>
              </span>
              <span className="text-[#34D399]">
                RF: <strong>{activeBtPoint.rf.toFixed(1)}</strong>
              </span>
              <span className="text-[#38BDF8]">
                Linear: <strong>{activeBtPoint.lr.toFixed(1)}</strong>
              </span>
              <span className="text-slate-400">
                |RF − Thực|:{' '}
                <strong className="text-amber-200">
                  {Math.abs(activeBtPoint.rf - activeBtPoint.actual).toFixed(1)}
                </strong>
              </span>
            </div>
          </div>
        )}
      </div>
      </div>
      )}

      {/* SUB-VIEW A: Interactive 3D Diorama + What-If Simulator + Linear Diverging Explainer */}
      {mlSubView === 'simulator' && (
      <div className="tab-panel-enter mt-5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 font-mono text-xs text-[#7EE0A3]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>WHAT-IF SIMULATOR 3D · SUY LUẬN THỜI GIAN THỰC</span>
            </div>
            <h3 className="mt-1 text-lg font-bold text-white">
              Truyền số đo thực tế, kéo thanh trượt hoặc chọn kịch bản để dự báo ngày mai
            </h3>
          </div>

          {/* City Selector + Load Live Real Air Data + Reset */}
          <div className="flex flex-wrap items-center gap-2">
            {CITIES.map((city) => {
              const brand = CITY_BRAND_COLORS[city];
              const active = selectedCity === city;
              return (
                <button
                  key={city}
                  type="button"
                  onClick={() => handleCityChange(city)}
                  aria-pressed={active}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                    active
                      ? brand.chipClass
                      : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: brand.stroke }}
                  />
                  {brand.nameVi}
                </button>
              );
            })}

            <button
              type="button"
              onClick={handleLoadRealAirData}
              aria-pressed={isLiveInputActive}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] ${
                isLiveInputActive
                  ? 'border-[#7EE0A3]/70 bg-[#7EE0A3] text-[#0B0D0F] shadow-md shadow-[#7EE0A3]/20'
                  : 'border-[#7EE0A3]/45 bg-[#7EE0A3]/14 text-[#7EE0A3] hover:bg-[#7EE0A3]/24'
              }`}
            >
              <Radio
                className={`h-3.5 w-3.5 ${
                  liveCityData.isLiveApi && !isLiveInputActive
                    ? 'animate-pulse'
                    : ''
                }`}
                aria-hidden="true"
              />
              <span>Nạp thực tế hôm nay</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setInputs(defaultNumericFeatures(bundle, selectedCity));
                setActivePresetId(null);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-300 hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              TB thành phố
            </button>
          </div>
        </div>

        {/* 3 Grounded Scenario Preset Buttons (Horizontal Snap Strip on Phone, 3-col Grid on Tablet+) */}
        <div className="mt-3.5 flex items-center justify-between font-mono text-[10px] text-neutral-400 md:hidden">
          <span>3 Kịch bản mẫu</span>
          <span>Vuốt ngang →</span>
        </div>
        <div className="snap-strip mt-1.5 flex gap-2.5 pb-1 md:mt-4 md:grid md:grid-cols-3 md:gap-3 md:overflow-visible md:pb-0">
          {presets.map((preset) => {
            const brand = CITY_BRAND_COLORS[preset.city];
            const isActive = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset.id)}
                aria-pressed={isActive}
                className={`w-[80vw] max-w-[290px] shrink-0 snap-start cursor-pointer rounded-2xl border p-3.5 text-left transition-all focus-visible:outline-2 focus-visible:outline-sky-400 md:w-auto md:max-w-none ${
                  isActive
                    ? 'border-sky-400/70 bg-slate-900/95 ring-1 ring-sky-400/40'
                    : 'border-slate-800/90 bg-slate-950/65 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-100">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: brand.stroke }}
                    />
                    {preset.label}
                  </span>
                  <span
                    className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                    style={{
                      backgroundColor: brand.fill,
                      color: brand.stroke,
                    }}
                  >
                    {preset.badge}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                  {preset.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* Sliders + LIVE 3D Diorama + Forecast Card + Diverging Linear Contributions */}
        <div className="mt-4 grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          <div className="order-last min-w-0 flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/70 p-4 lg:order-first lg:col-span-5">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-200">
                <Sliders className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
                <span>
                  Nhập số đo hoặc kéo thanh trượt ({CITY_BRAND_COLORS[selectedCity].nameVi})
                </span>
              </div>
              {isLiveInputActive ? (
                <span className="font-mono text-[11px] font-semibold text-[#7EE0A3]">
                  {liveCityData.isLiveApi ? 'LIVE hôm nay' : `Thực tế ${liveCityData.referenceDate}`}
                </span>
              ) : activePresetObj ? (
                <span className="font-mono text-[11px] text-sky-300">
                  Preset: {activePresetObj.sourceDateLabel}
                </span>
              ) : (
                <span className="font-mono text-[11px] text-slate-400">
                  Tùy chỉnh
                </span>
              )}
            </div>

            {/* Live real-world sync strip when Live input is active */}
            {isLiveInputActive && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#7EE0A3]/35 bg-[#7EE0A3]/10 px-3 py-2 text-[11px] text-emerald-100">
                <span className="min-w-0 truncate">
                  <strong>Nguồn thực tế:</strong> {liveCityData.observedLabel}
                </span>
                {onRefreshLive && (
                  <button
                    type="button"
                    onClick={onRefreshLive}
                    disabled={liveLoading}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#7EE0A3]/40 bg-[#0B0D0F]/65 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#7EE0A3] hover:bg-[#7EE0A3]/20 disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-2.5 w-2.5 ${liveLoading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Đồng bộ</span>
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col gap-3">
              {PRIMARY_SLIDERS.map(renderSliderRow)}
            </div>

            <button
              type="button"
              onClick={() => setShowExtraSliders((v) => !v)}
              aria-expanded={showExtraSliders}
              className="mt-4 inline-flex w-full cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-semibold text-slate-300 hover:border-slate-600 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <span>Đặc trưng bổ sung (Lag-1, CO, SO2, UV)</span>
              {showExtraSliders ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {showExtraSliders && (
              <div className="mt-1 flex flex-col gap-3.5 border-t border-white/[0.08] pt-3">
                {EXTRA_SLIDERS.map(renderSliderRow)}
              </div>
            )}

            {/* Compact 3D Physics Guide matching Diorama state */}
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3 text-[11px] leading-relaxed text-neutral-400">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#7EE0A3]">
                Cơ chế đồng bộ 3D Diorama
              </p>
              <ul className="mt-1.5 space-y-1">
                <li>
                  • <strong className="text-neutral-200">PM2.5 &amp; Tháng mùa lạnh</strong>: hạ thấp mặt phẳng nghịch nhiệt đỏ/tím, giữ hạt bụi sát mái nhà.
                </li>
                <li>
                  • <strong className="text-neutral-200">NO2</strong>: làm rực lớp sương giao thông sát mặt đất; <strong className="text-neutral-200">AOD / UV</strong> đổi độ tán xạ ánh sáng.
                </li>
              </ul>
            </div>
          </div>

          {/* Right (First on Mobile/Tablet): LIVE Three.js Atmospheric Diorama + Forecast Card + Diverging Linear Contributions */}
          <div className="order-first min-w-0 flex flex-col gap-4 lg:order-last lg:col-span-7">
            <Suspense
              fallback={
                <div className="flex h-[300px] items-center justify-center gap-2 rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/85 text-xs text-neutral-400">
                  <Loader2 className="h-4 w-4 animate-spin text-[#7EE0A3]" />
                  <span>Đang khởi tạo mô hình thành phố 3D...</span>
                </div>
              }
            >
              <AtmosphericDiorama3D
                city={selectedCity}
                predictedAqi={primaryPred}
                pm25={inputs.pm2_5}
                no2={inputs.nitrogen_dioxide}
                aod={inputs.aerosol_optical_depth}
                uvIndex={inputs.uv_index}
                month={Math.round(inputs.month)}
                modelLabel={
                  rfPrediction !== null
                    ? 'Suy luận thật từ Random Forest (150 cây)'
                    : 'Suy luận Linear · Bấm Kích hoạt RF để dùng 150 cây'
                }
              />
            </Suspense>

            <div
              className="rounded-2xl border border-white/[0.09] bg-[#0B0D0F]/78 p-5"
              style={{ boxShadow: `0 0 40px -16px ${predStyle.glowRgba}` }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs uppercase tracking-wider text-slate-300">
                  Dự báo US AQI ngày mai ·{' '}
                  <strong
                    style={{ color: CITY_BRAND_COLORS[selectedCity].stroke }}
                  >
                    {CITY_BRAND_COLORS[selectedCity].nameVi}
                  </strong>
                </span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${predStyle.badgeClass}`}
                >
                  {predStyle.labelVi}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-4">
                <div>
                  <div className="text-xs text-slate-400">
                    Random Forest (150 cây)
                  </div>
                  <div
                    className="mt-1 font-mono text-4xl font-extrabold tabular-nums"
                    style={{ color: predStyle.hex }}
                  >
                    {rfPrediction !== null ? rfPrediction.toFixed(2) : '—'}
                  </div>
                  {rfPrediction === null ? (
                    <button
                      type="button"
                      onClick={onActivateRf}
                      disabled={rfLoading}
                      className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#34D399]/50 bg-[#34D399]/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-[#34D399]/25"
                    >
                      <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                      {rfLoading ? 'Đang nạp...' : 'Nạp RF ngay'}
                    </button>
                  ) : (
                    <div className="mt-1 font-mono text-[11px] text-slate-400">
                      Hôm nay: {inputs.us_aqi.toFixed(1)} → Δ{' '}
                      <span
                        className={
                          rfPrediction - inputs.us_aqi >= 0
                            ? 'text-[#FB923C]'
                            : 'text-[#34D399]'
                        }
                      >
                        {rfPrediction - inputs.us_aqi >= 0 ? '+' : ''}
                        {(rfPrediction - inputs.us_aqi).toFixed(1)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="border-l border-slate-800 pl-4">
                  <div className="text-xs text-slate-400">
                    Linear Regression
                  </div>
                  <div className="mt-1 font-mono text-3xl font-bold text-[#38BDF8] tabular-nums">
                    {lrExplanation.prediction.toFixed(2)}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    Baseline TB: {lrExplanation.baseline.toFixed(1)}
                  </div>
                </div>
              </div>
            </div>

            {/* Diverging Linear Contributions Bar Chart */}
            <div className="flex-1 rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-100">
                  Biểu đồ Đóng góp Tuyến tính (explainLinearContributions)
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  − giảm AQI | + tăng AQI
                </span>
              </div>
              <div className="mt-3.5 flex flex-col gap-2.5">
                {topContributions.map((c) => {
                  const positive = c.contribution >= 0;
                  const halfPct = Math.min(
                    100,
                    (Math.abs(c.contribution) / maxAbsContrib) * 100,
                  );
                  return (
                    <div
                      key={c.feature}
                      className="grid grid-cols-[100px_1fr_50px] items-center gap-2 text-xs sm:grid-cols-[124px_1fr_58px] sm:gap-2.5"
                    >
                      <span className="truncate text-slate-200">
                        {FEATURE_LABELS_VI[c.feature] ?? c.feature}
                      </span>

                      {/* Centered diverging track */}
                      <div className="relative grid h-3 grid-cols-2 items-center rounded-full bg-slate-900">
                        <div className="flex justify-end pr-0.5">
                          {!positive && (
                            <div
                              className="h-2.5 rounded-l-full bg-[#34D399]"
                              style={{ width: `${Math.max(halfPct, 3)}%` }}
                            />
                          )}
                        </div>
                        <div className="flex justify-start pl-0.5">
                          {positive && (
                            <div
                              className="h-2.5 rounded-r-full bg-[#FB923C]"
                              style={{ width: `${Math.max(halfPct, 3)}%` }}
                            />
                          )}
                        </div>
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px bg-slate-600"
                        />
                      </div>

                      <span
                        className={`text-right font-mono font-bold tabular-nums ${
                          positive ? 'text-[#FB923C]' : 'text-[#34D399]'
                        }`}
                      >
                        {positive ? '+' : ''}
                        {c.contribution.toFixed(1)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
      )}
    </section>
  );
}
