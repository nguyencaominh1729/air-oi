import { useMemo, useState } from 'react';
import { Activity, Info } from 'lucide-react';
import type { AirQualityBundle, CityId } from '../../types/airQuality';
import { CITY_BRAND_COLORS } from '../../lib/aqiScale';

export type SeriesMetricKey = 'us_aqi' | 'pm2_5' | 'pm10' | 'no2' | 'aod';

interface MetricOption {
  key: SeriesMetricKey;
  label: string;
  unit: string;
  whoLimit?: number;
}

const METRIC_OPTIONS: readonly MetricOption[] = [
  { key: 'us_aqi', label: 'US AQI', unit: 'AQI' },
  { key: 'pm2_5', label: 'PM2.5', unit: 'µg/m³', whoLimit: 15 },
  { key: 'pm10', label: 'PM10', unit: 'µg/m³', whoLimit: 45 },
  { key: 'no2', label: 'NO2', unit: 'µg/m³', whoLimit: 25 },
  { key: 'aod', label: 'AOD', unit: 'index' },
];

const CITIES: readonly CityId[] = ['Hanoi', 'Haiphong', 'Ho Chi Minh City'];

interface TimeSeriesExplorerProps {
  bundle: AirQualityBundle;
  metric: SeriesMetricKey;
  onMetricChange: (metric: SeriesMetricKey) => void;
  highlightedCity?: CityId | null;
}

export function TimeSeriesExplorer({
  bundle,
  metric,
  onMetricChange,
  highlightedCity = null,
}: TimeSeriesExplorerProps) {
  const [visibleCities, setVisibleCities] = useState<Record<CityId, boolean>>({
    Hanoi: true,
    Haiphong: true,
    'Ho Chi Minh City': true,
  });
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const metricMeta =
    METRIC_OPTIONS.find((m) => m.key === metric) ?? METRIC_OPTIONS[0];

  // Organize 43 sorted months x 3 cities
  const { months, seriesByCity, maxVal } = useMemo(() => {
    const monthSet = new Set<string>();
    const lookup = new Map<string, number>();

    for (const pt of bundle.aggregates.monthly_series) {
      monthSet.add(pt.ym);
      lookup.set(`${pt.city}|${pt.ym}`, pt[metric]);
    }

    const sortedMonths = Array.from(monthSet).sort();
    const byCity: Record<CityId, number[]> = {
      Hanoi: [],
      Haiphong: [],
      'Ho Chi Minh City': [],
    };
    let peak = metricMeta.whoLimit ?? 0;

    for (const city of CITIES) {
      for (const ym of sortedMonths) {
        const val = lookup.get(`${city}|${ym}`) ?? 0;
        byCity[city].push(val);
        if (visibleCities[city] && val > peak) peak = val;
      }
    }

    return {
      months: sortedMonths,
      seriesByCity: byCity,
      maxVal: peak > 0 ? peak * 1.12 : 100,
    };
  }, [bundle, metric, metricMeta.whoLimit, visibleCities]);

  const width = 920;
  const height = 300;
  const padL = 48;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xOf = (idx: number) =>
    padL + (months.length <= 1 ? 0 : (idx / (months.length - 1)) * plotW);
  const yOf = (val: number) => padT + plotH - (val / maxVal) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => maxVal * t);
  const activeIdx = hoveredIdx ?? months.length - 1;
  const activeMonth = months[activeIdx] ?? '';

  const toggleCity = (city: CityId) => {
    setVisibleCities((prev) => {
      const next = { ...prev, [city]: !prev[city] };
      if (!next.Hanoi && !next.Haiphong && !next['Ho Chi Minh City']) {
        return prev;
      }
      return next;
    });
  };

  return (
    <section
      id="section-timeseries"
      className="glass-panel scroll-mt-24 rounded-3xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs text-sky-300">
            <Activity className="h-4 w-4" aria-hidden="true" />
            <span>DIỄN BIẾN 43 THÁNG (2022–2026)</span>
          </div>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-50">
            Chuỗi Thời gian Đa chỉ tiêu theo 3 Đô thị
          </h2>
          {metric === 'no2' && (
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-sky-200">
              <Info className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              Đáng chú ý: TP.HCM có nồng độ NO2 trung bình cao nhất (
              {bundle.cities
                .find((c) => c.id === 'Ho Chi Minh City')
                ?.means.nitrogen_dioxide.toFixed(2)}{' '}
              µg/m³), vượt cả Hà Nội (
              {bundle.cities
                .find((c) => c.id === 'Hanoi')
                ?.means.nitrogen_dioxide.toFixed(2)}
              ) và Hải Phòng (
              {bundle.cities
                .find((c) => c.id === 'Haiphong')
                ?.means.nitrogen_dioxide.toFixed(2)}
              ).
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/70 p-1">
          {METRIC_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => onMetricChange(opt.key)}
              aria-pressed={metric === opt.key}
              className={`cursor-pointer rounded-lg px-2.5 py-1.5 font-mono text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                metric === opt.key
                  ? 'bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/45'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* City toggle chips + Live hovered readout */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-y border-slate-800/80 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {CITIES.map((city) => {
            const brand = CITY_BRAND_COLORS[city];
            const enabled = visibleCities[city];
            const isHighlighted = highlightedCity === city;
            return (
              <button
                key={city}
                type="button"
                onClick={() => toggleCity(city)}
                aria-pressed={enabled}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition-all focus-visible:outline-2 focus-visible:outline-sky-400 ${
                  enabled
                    ? `${brand.chipClass} ${isHighlighted ? 'ring-2 ring-white/40' : ''}`
                    : 'border-slate-800 bg-slate-900/60 text-slate-500'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: enabled ? brand.stroke : '#475569',
                  }}
                />
                <span>{brand.nameVi}</span>
                <span className="font-mono tabular-nums">
                  {(seriesByCity[city][activeIdx] ?? 0).toFixed(
                    metric === 'aod' ? 2 : 1,
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <div className="font-mono text-xs text-slate-400">
          Tháng đang xem:{' '}
          <span className="font-semibold text-slate-100">{activeMonth}</span>{' '}
          <span className="text-slate-500">({metricMeta.unit})</span>
        </div>
      </div>

      {/* Responsive Interactive SVG Line Chart */}
      <div className="mt-4 w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto min-w-[600px] w-full select-none"
          role="img"
          aria-label={`Biểu đồ chuỗi thời gian ${metricMeta.label} của 3 thành phố giai đoạn 2022 đến 2026`}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Horizontal gridlines & Y labels */}
          {yTicks.map((tick, idx) => {
            const y = yOf(tick);
            return (
              <g key={idx}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="rgba(148, 163, 184, 0.12)"
                  strokeDasharray={idx === 0 ? undefined : '4 4'}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {metric === 'aod' ? tick.toFixed(2) : Math.round(tick)}
                </text>
              </g>
            );
          })}

          {/* WHO 2021 limit dashed line when applicable */}
          {metricMeta.whoLimit !== undefined &&
            metricMeta.whoLimit < maxVal && (
              <g>
                <line
                  x1={padL}
                  y1={yOf(metricMeta.whoLimit)}
                  x2={width - padR}
                  y2={yOf(metricMeta.whoLimit)}
                  stroke="#22c55e"
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                />
                <text
                  x={width - padR - 4}
                  y={yOf(metricMeta.whoLimit) - 6}
                  textAnchor="end"
                  fill="#4ade80"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  Ngưỡng WHO 2021 ({metricMeta.whoLimit} {metricMeta.unit})
                </text>
              </g>
            )}

          {/* City lines */}
          {CITIES.map((city) => {
            if (!visibleCities[city]) return null;
            const vals = seriesByCity[city];
            if (vals.length === 0) return null;
            const brand = CITY_BRAND_COLORS[city];
            const pathD = vals
              .map(
                (v, i) =>
                  `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`,
              )
              .join(' ');
            const dimmed =
              highlightedCity !== null && highlightedCity !== city;

            return (
              <g key={city} opacity={dimmed ? 0.35 : 1}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={brand.stroke}
                  strokeWidth={highlightedCity === city ? 3 : 2.2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <circle
                  cx={xOf(activeIdx)}
                  cy={yOf(vals[activeIdx] ?? 0)}
                  r="4.5"
                  fill={brand.stroke}
                  stroke="#050914"
                  strokeWidth="2"
                />
              </g>
            );
          })}

          {/* Active vertical hover crosshair */}
          <line
            x1={xOf(activeIdx)}
            y1={padT}
            x2={xOf(activeIdx)}
            y2={height - padB}
            stroke="rgba(125, 211, 252, 0.38)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          {/* X-axis sparse labels */}
          {months.map((ym, idx) => {
            if (idx % 6 !== 0 && idx !== months.length - 1) return null;
            return (
              <text
                key={ym}
                x={xOf(idx)}
                y={height - 10}
                textAnchor="middle"
                fill="#64748b"
                fontSize="10.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {ym}
              </text>
            );
          })}

          {/* Invisible interactive scrub hit-columns */}
          {months.map((ym, idx) => {
            const colW = plotW / Math.max(months.length - 1, 1);
            return (
              <rect
                key={`hit-${ym}`}
                x={xOf(idx) - colW / 2}
                y={padT}
                width={colW}
                height={plotH}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoveredIdx(idx)}
              />
            );
          })}
        </svg>
      </div>
    </section>
  );
}
