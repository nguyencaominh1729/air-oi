import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BrainCircuit,
  Cpu,
  Loader2,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import type {
  AirQualityBundle,
  CityId,
  MlNumericFeatureName,
  RfModel,
} from '../../types/airQuality';
import { getAqiStyle } from '../../lib/aqiScale';
import { loadRfModel } from '../../lib/dataLoader';
import {
  explainLinearContributions,
  predictRandomForest,
} from '../../lib/mlEngine';

interface SliderDef {
  key: MlNumericFeatureName;
  label: string;
  unit: string;
  step: number;
}

const INTERACTIVE_SLIDERS: readonly SliderDef[] = [
  { key: 'pm2_5', label: 'PM2.5 hôm nay', unit: 'µg/m³', step: 0.5 },
  { key: 'us_aqi', label: 'US AQI hôm nay', unit: 'AQI', step: 1 },
  { key: 'pm10', label: 'PM10 hôm nay', unit: 'µg/m³', step: 0.5 },
  { key: 'nitrogen_dioxide', label: 'NO2', unit: 'µg/m³', step: 0.5 },
  { key: 'ozone', label: 'Ozone (O3)', unit: 'µg/m³', step: 1 },
  { key: 'aerosol_optical_depth', label: 'AOD (Sol khí)', unit: 'idx', step: 0.02 },
  { key: 'month', label: 'Tháng trong năm', unit: '', step: 1 },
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
  uv_index: 'Chỉ số UV',
  aqi_lag1: 'US AQI hôm qua',
  pm25_lag1: 'PM2.5 hôm qua',
  month: 'Tháng',
  city_name_Hanoi: 'Hiệu ứng Hà Nội',
  city_name_Haiphong: 'Hiệu ứng Hải Phòng',
  'city_name_Ho Chi Minh City': 'Hiệu ứng TP.HCM',
};

interface MlLabSectionProps {
  bundle: AirQualityBundle;
  autoActivateRf?: boolean;
}

function defaultFeatureValues(
  bundle: AirQualityBundle,
  city: CityId,
): Record<MlNumericFeatureName, number> {
  const stats = bundle.ml.feature_stats[city];
  return {
    us_aqi: Number(stats.us_aqi.mean.toFixed(1)),
    pm2_5: Number(stats.pm2_5.mean.toFixed(1)),
    pm10: Number(stats.pm10.mean.toFixed(1)),
    carbon_monoxide: Number(stats.carbon_monoxide.mean.toFixed(1)),
    nitrogen_dioxide: Number(stats.nitrogen_dioxide.mean.toFixed(1)),
    sulphur_dioxide: Number(stats.sulphur_dioxide.mean.toFixed(1)),
    ozone: Number(stats.ozone.mean.toFixed(1)),
    aerosol_optical_depth: Number(stats.aerosol_optical_depth.mean.toFixed(2)),
    uv_index: Number(stats.uv_index.mean.toFixed(2)),
    aqi_lag1: Number(stats.aqi_lag1.mean.toFixed(1)),
    pm25_lag1: Number(stats.pm25_lag1.mean.toFixed(1)),
    month: Math.round(stats.month.mean),
  };
}

export function MlLabSection({
  bundle,
  autoActivateRf = false,
}: MlLabSectionProps) {
  const [selectedCity, setSelectedCity] = useState<CityId>('Hanoi');
  const [inputs, setInputs] = useState<Record<MlNumericFeatureName, number>>(
    () => defaultFeatureValues(bundle, 'Hanoi'),
  );
  const [rfModel, setRfModel] = useState<RfModel | null>(null);
  const [rfLoading, setRfLoading] = useState(false);
  const [rfError, setRfError] = useState<string | null>(null);

  const activateRf = () => {
    if (rfModel || rfLoading) return;
    setRfLoading(true);
    setRfError(null);
    loadRfModel()
      .then((model) => {
        setRfModel(model);
        setRfLoading(false);
      })
      .catch((err: unknown) => {
        setRfError(err instanceof Error ? err.message : String(err));
        setRfLoading(false);
      });
  };

  useEffect(() => {
    if (autoActivateRf && !rfModel && !rfLoading) {
      activateRf();
    }
  }, [autoActivateRf, rfModel, rfLoading]);

  const handleCityChange = (city: CityId) => {
    setSelectedCity(city);
    setInputs(defaultFeatureValues(bundle, city));
  };

  // Assemble exact 15-feature input vector matching bundle.ml.features order
  const featureVector = useMemo<number[]>(() => {
    return bundle.ml.features.map((feat) => {
      if (feat === 'city_name_Hanoi') return selectedCity === 'Hanoi' ? 1 : 0;
      if (feat === 'city_name_Haiphong')
        return selectedCity === 'Haiphong' ? 1 : 0;
      if (feat === 'city_name_Ho Chi Minh City')
        return selectedCity === 'Ho Chi Minh City' ? 1 : 0;
      return inputs[feat];
    });
  }, [bundle.ml.features, inputs, selectedCity]);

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
      .slice(0, 6);
  }, [lrExplanation.contributions]);

  const maxAbsContrib = Math.max(
    1,
    ...topContributions.map((c) => Math.abs(c.contribution)),
  );

  // Backtest 60-day chart points for selected city
  const backtest = bundle.ml.test_60_days[selectedCity];
  const btMax = Math.max(
    160,
    ...backtest.flatMap((p) => [p.actual, p.rf, p.lr]),
  );

  const primaryPred = rfPrediction ?? Number(lrExplanation.prediction.toFixed(2));
  const predStyle = getAqiStyle(primaryPred);

  return (
    <section
      id="section-rf-model"
      className="glass-panel scroll-mt-24 rounded-3xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs text-emerald-300">
            <BrainCircuit className="h-4 w-4" aria-hidden="true" />
            <span>ML LAB · RANDOM FOREST (150 CÂY) &amp; LINEAR EXPLAINER</span>
          </div>
          <h2 className="mt-1 text-xl font-bold text-slate-50 sm:text-2xl">
            Dự báo US AQI Ngày mai trực tiếp trên Trình duyệt
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
            Huấn luyện theo thời gian (split{' '}
            <span className="font-mono text-slate-200">{bundle.ml.split_date}</span>
            : {bundle.ml.train_size} train / {bundle.ml.test_size} test).{' '}
            <code className="font-mono text-slate-300">rf_model.json</code> chỉ
            được lazy-load khi bạn kích hoạt phòng thí nghiệm này.
          </p>
        </div>

        {/* 3 Model Benchmark Badges */}
        <div className="grid grid-cols-3 gap-2">
          {bundle.ml.metrics.map((m, idx) => (
            <div
              key={m.model}
              className={`rounded-xl border px-3 py-2 text-right ${
                idx === 0
                  ? 'border-emerald-500/40 bg-emerald-500/12'
                  : 'border-slate-800 bg-slate-950/60'
              }`}
            >
              <div className="truncate text-[10px] text-slate-400">
                {idx === 0 ? 'Random Forest' : idx === 1 ? 'Linear Reg.' : 'Baseline'}
              </div>
              <div
                className={`font-mono text-sm font-bold tabular-nums ${
                  idx === 0 ? 'text-emerald-300' : 'text-slate-200'
                }`}
              >
                R²={m.r2.toFixed(2)}
              </div>
              <div className="font-mono text-[10px] text-slate-500">
                MAE {m.mae.toFixed(1)}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* City selector + Lazy-load RF activation banner */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-950/60 p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {(['Hanoi', 'Haiphong', 'Ho Chi Minh City'] as const).map((city) => (
            <button
              key={city}
              type="button"
              onClick={() => handleCityChange(city)}
              aria-pressed={selectedCity === city}
              className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                selectedCity === city
                  ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/50'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
              }`}
            >
              {city === 'Hanoi'
                ? 'Hà Nội'
                : city === 'Haiphong'
                  ? 'Hải Phòng'
                  : 'TP.HCM'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setInputs(defaultFeatureValues(bundle, selectedCity))}
            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-300 hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Trung bình
          </button>
        </div>

        <div>
          {rfModel ? (
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 font-mono text-xs font-semibold text-emerald-300">
              <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
              RF 150 cây đang chạy live
            </span>
          ) : (
            <button
              type="button"
              onClick={activateRf}
              disabled={rfLoading}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition-colors hover:bg-emerald-400 disabled:cursor-wait disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
            >
              {rfLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Đang tải rf_model.json (1,96 MB)...
                </>
              ) : (
                <>
                  <Cpu className="h-4 w-4" aria-hidden="true" />
                  Tải &amp; Kích hoạt Random Forest (150 cây)
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {rfError && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <span>Lỗi tải rf_model.json: {rfError}</span>
        </div>
      )}

      {/* Interactive Sliders + Live Predictions & Linear Waterfall */}
      <div className="mt-5 grid gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4 lg:col-span-6">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-300">
            <Sliders className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>Kéo thanh trượt mô phỏng điều kiện hôm nay</span>
          </div>
          <div className="flex flex-col gap-3.5">
            {INTERACTIVE_SLIDERS.map((s) => {
              const stat = bundle.ml.feature_stats[selectedCity][s.key];
              const min = s.key === 'month' ? 1 : Math.floor(stat.min);
              const max = s.key === 'month' ? 12 : Math.ceil(stat.max);
              const val = inputs[s.key];
              return (
                <label key={s.key} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">{s.label}</span>
                    <span className="font-mono font-semibold text-sky-300 tabular-nums">
                      {val} {s.unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={s.step}
                    value={val}
                    onChange={(event) => {
                      const nextNum = Number(event.target.value);
                      setInputs((prev) => ({
                        ...prev,
                        [s.key]: nextNum,
                        ...(s.key === 'pm2_5' ? { pm25_lag1: nextNum } : {}),
                        ...(s.key === 'us_aqi' ? { aqi_lag1: nextNum } : {}),
                      }));
                    }}
                    className="air-slider w-full cursor-pointer"
                  />
                </label>
              );
            })}
          </div>
        </div>

        {/* Right: Forecast Card + Linear Contributions Waterfall */}
        <div className="flex flex-col gap-4 lg:col-span-6">
          <div
            className="rounded-2xl border border-slate-800/90 bg-slate-950/70 p-5"
            style={{ boxShadow: `0 0 36px -14px ${predStyle.glowRgba}` }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs uppercase tracking-wider text-slate-400">
                Dự báo US AQI ngày mai
              </span>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${predStyle.badgeClass}`}
              >
                {predStyle.labelVi}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-4">
              <div>
                <div className="text-[11px] text-slate-400">
                  Random Forest (150 cây)
                </div>
                <div
                  className="mt-1 font-mono text-4xl font-bold tabular-nums"
                  style={{ color: predStyle.hex }}
                >
                  {rfPrediction !== null ? rfPrediction.toFixed(2) : '—'}
                </div>
                {rfPrediction === null && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Nhấn &ldquo;Kích hoạt Random Forest&rdquo; ở trên để tính
                  </p>
                )}
              </div>

              <div className="border-l border-slate-800 pl-4">
                <div className="text-[11px] text-slate-400">
                  Linear Regression
                </div>
                <div className="mt-1 font-mono text-3xl font-bold text-sky-300 tabular-nums">
                  {lrExplanation.prediction.toFixed(2)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  Baseline TB: {lrExplanation.baseline.toFixed(1)}
                </div>
              </div>
            </div>
          </div>

          {/* Linear Contributions Explainability */}
          <div className="flex-1 rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">
                Giải thích đóng góp biến (Linear Contributions)
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                coef × (x − mean)
              </span>
            </div>
            <div className="mt-3 flex flex-col gap-2">
              {topContributions.map((c) => {
                const positive = c.contribution >= 0;
                const widthPct = Math.min(
                  100,
                  (Math.abs(c.contribution) / maxAbsContrib) * 100,
                );
                return (
                  <div
                    key={c.feature}
                    className="grid grid-cols-[120px_1fr_56px] items-center gap-2 text-xs"
                  >
                    <span className="truncate text-slate-300">
                      {FEATURE_LABELS_VI[c.feature] ?? c.feature}
                    </span>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          positive ? 'bg-orange-400' : 'bg-emerald-400'
                        }`}
                        style={{ width: `${Math.max(widthPct, 2)}%` }}
                      />
                    </div>
                    <span
                      className={`text-right font-mono font-semibold tabular-nums ${
                        positive ? 'text-orange-300' : 'text-emerald-300'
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

      {/* 60-Day Backtest Mini-Chart (Actual vs RF vs LR) */}
      <div className="mt-5 rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-200">
            Kiểm chứng 60 ngày cuối tập Test — Thực tế vs Random Forest vs Linear
          </span>
          <div className="flex items-center gap-4 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-slate-200" /> Thực tế
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> Random Forest
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-sky-400" /> Linear Reg.
            </span>
          </div>
        </div>

        <svg
          viewBox="0 0 860 150"
          className="mt-2 h-auto w-full"
          role="img"
          aria-label="So sánh dự báo 60 ngày cuối của Random Forest và Linear Regression so với thực tế"
        >
          {(['actual', 'lr', 'rf'] as const).map((seriesKey) => {
            const stroke =
              seriesKey === 'actual'
                ? '#e2e8f0'
                : seriesKey === 'rf'
                  ? '#34d399'
                  : '#38bdf8';
            const d = backtest
              .map((pt, i) => {
                const x = 12 + (i / Math.max(backtest.length - 1, 1)) * 836;
                const y = 136 - (pt[seriesKey] / btMax) * 120;
                return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
              })
              .join(' ');
            return (
              <path
                key={seriesKey}
                d={d}
                fill="none"
                stroke={stroke}
                strokeWidth={seriesKey === 'rf' ? 2.2 : 1.5}
                strokeDasharray={seriesKey === 'lr' ? '4 3' : undefined}
                opacity={seriesKey === 'actual' ? 0.75 : 1}
              />
            );
          })}
        </svg>
      </div>
    </section>
  );
}
