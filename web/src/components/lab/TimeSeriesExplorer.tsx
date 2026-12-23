import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Info,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { AirQualityBundle, CityId } from '../../types/airQuality';
import { CITY_BRAND_COLORS, getAqiStyle } from '../../lib/aqiScale';

export type SeriesMetricKey = 'us_aqi' | 'pm2_5' | 'pm10' | 'no2' | 'aod';

type PlaybackSpeed = 1 | 2 | 4;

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
const SPEEDS: readonly PlaybackSpeed[] = [1, 2, 4];
const SPEED_MS: Record<PlaybackSpeed, number> = {
  1: 680,
  2: 340,
  4: 170,
};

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
  const [scrubIdx, setScrubIdx] = useState<number>(() => {
    const uniqueMonths = new Set(bundle.aggregates.monthly_series.map((p) => p.ym));
    return Math.max(0, uniqueMonths.size - 1);
  });
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);

  const metricMeta =
    METRIC_OPTIONS.find((m) => m.key === metric) ?? METRIC_OPTIONS[0];

  const incompleteYearSet = useMemo(
    () => new Set(bundle.meta.incomplete_years),
    [bundle.meta.incomplete_years],
  );

  // Organize 43 sorted months x 3 cities + days per month + year spans
  const { months, seriesByCity, daysByMonth, maxVal, yearMonthCounts } = useMemo(() => {
    const monthSet = new Set<string>();
    const lookup = new Map<string, number>();
    const daysLookup = new Map<string, number>();
    const countsByYear = new Map<number, number[]>();

    for (const pt of bundle.aggregates.monthly_series) {
      monthSet.add(pt.ym);
      lookup.set(`${pt.city}|${pt.ym}`, pt[metric]);
      if (!daysLookup.has(pt.ym)) {
        daysLookup.set(pt.ym, pt.days);
      }
      const yrMonths = countsByYear.get(pt.year) ?? [];
      if (!yrMonths.includes(pt.month)) {
        yrMonths.push(pt.month);
        yrMonths.sort((a, b) => a - b);
        countsByYear.set(pt.year, yrMonths);
      }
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
      daysByMonth: daysLookup,
      maxVal: peak > 0 ? peak * 1.14 : 100,
      yearMonthCounts: countsByYear,
    };
  }, [bundle, metric, metricMeta.whoLimit, visibleCities]);

  const maxIdx = Math.max(0, months.length - 1);
  const safeScrubIdx = Math.min(scrubIdx, maxIdx);

  // Playback timer synced with speed (1x / 2x / 4x)
  useEffect(() => {
    if (!isPlaying || months.length <= 1) return;

    const timer = window.setInterval(() => {
      setScrubIdx((prev) => {
        if (prev >= maxIdx) {
          setIsPlaying(false);
          return maxIdx;
        }
        return prev + 1;
      });
    }, SPEED_MS[speed]);

    return () => window.clearInterval(timer);
  }, [isPlaying, speed, maxIdx, months.length]);

  const handleTogglePlay = () => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (safeScrubIdx >= maxIdx) {
      setScrubIdx(0);
    }
    setIsPlaying(true);
  };

  const width = 940;
  const height = 324;
  const padL = 52;
  const padR = 36;
  const padT = 30;
  const padB = 38;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xOf = (idx: number) =>
    padL + (months.length <= 1 ? 0 : (idx / (months.length - 1)) * plotW);
  const yOf = (val: number) => padT + plotH - (val / maxVal) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => maxVal * t);
  const activeIdx = hoveredIdx ?? safeScrubIdx;
  const activeMonth = months[activeIdx] ?? '';
  const activeYear = Number(activeMonth.slice(0, 4));
  const activeMonthIsIncomplete = incompleteYearSet.has(activeYear);
  const activeDays = daysByMonth.get(activeMonth) ?? 0;

  // Compute pixel bands for incomplete years (2022 and 2026)
  const incompleteBands = useMemo(() => {
    const bands: Array<{
      year: number;
      startIdx: number;
      endIdx: number;
      monthCount: number;
      rangeText: string;
    }> = [];

    for (const yr of bundle.meta.incomplete_years) {
      const startIdx = months.findIndex((ym) => ym.startsWith(`${yr}-`));
      if (startIdx < 0) continue;
      let endIdx = startIdx;
      for (let i = startIdx; i < months.length; i++) {
        if (months[i].startsWith(`${yr}-`)) endIdx = i;
      }
      const mList = yearMonthCounts.get(yr) ?? [];
      const rangeText =
        mList.length > 0
          ? `T${mList[0]}–T${mList[mList.length - 1]}`
          : '';
      bands.push({
        year: yr,
        startIdx,
        endIdx,
        monthCount: mList.length,
        rangeText,
      });
    }
    return bands;
  }, [bundle.meta.incomplete_years, months, yearMonthCounts]);

  const toggleCity = (city: CityId) => {
    setVisibleCities((prev) => {
      const next = { ...prev, [city]: !prev[city] };
      if (!next.Hanoi && !next.Haiphong && !next['Ho Chi Minh City']) {
        return prev;
      }
      return next;
    });
  };

  const hcmcNo2 = bundle.cities
    .find((c) => c.id === 'Ho Chi Minh City')
    ?.means.nitrogen_dioxide.toFixed(2);
  const hnNo2 = bundle.cities
    .find((c) => c.id === 'Hanoi')
    ?.means.nitrogen_dioxide.toFixed(2);
  const hpNo2 = bundle.cities
    .find((c) => c.id === 'Haiphong')
    ?.means.nitrogen_dioxide.toFixed(2);

  const sortedYears = Object.keys(bundle.aggregates.pivot_year.Hanoi).sort();

  return (
    <section
      id="section-timeseries"
      className="glass-panel scroll-mt-24 rounded-[28px] p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-sky-300">
            <Activity className="h-4 w-4" aria-hidden="true" />
            <span>
              TIME SCRUBBER · {months.length} THÁNG ({months[0]} →{' '}
              {months[months.length - 1]})
            </span>
          </div>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-50 sm:text-2xl">
            Diễn biến Đa chỉ tiêu &amp; Bộ tua Thời gian 2022–2026
          </h2>
        </div>

        <div
          role="group"
          aria-label="Chọn chỉ tiêu chuỗi thời gian"
          className="flex flex-wrap items-center gap-1.5 rounded-full border border-white/[0.09] bg-[#0B0D0F]/80 p-1"
        >
          {METRIC_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => onMetricChange(opt.key)}
              aria-pressed={metric === opt.key}
              className={`cursor-pointer rounded-lg px-2.5 py-1.5 font-mono text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                metric === opt.key
                  ? 'bg-sky-400/20 text-sky-100 ring-1 ring-sky-400/50'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Incomplete-year warning banner (2022 and 2026) */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <span>
            <strong>Lưu ý thiếu đủ 12 tháng:</strong>{' '}
            <span className="font-mono font-semibold text-amber-200">2022*</span> chỉ có 5 tháng (T8–T12) và{' '}
            <span className="font-mono font-semibold text-amber-200">2026*</span> chỉ có 2 tháng (T1–T2) — được tô vùng đứt nét trên biểu đồ để tránh so sánh lệch mùa với các năm đủ 2023–2025.
          </span>
        </div>
      </div>

      {/* Paradox 3 NO2 insight placed below the warning banner so the top metric nav stays locked */}
      {metric === 'no2' && (
        <p className="mt-2.5 flex items-center gap-2 rounded-2xl border border-[#34D399]/35 bg-[#34D399]/10 px-3.5 py-2.5 text-xs text-emerald-100">
          <Info className="h-4 w-4 shrink-0 text-[#34D399]" aria-hidden="true" />
          <span>
            <strong>Nghịch lý 3 (NO2 đô thị):</strong> TP.HCM có nồng độ NO2 trung bình cao nhất (
            <span className="font-mono font-bold text-[#34D399]">{hcmcNo2} µg/m³</span>), vượt cả Hà Nội (
            <span className="font-mono text-[#38BDF8]">{hnNo2}</span>) và gấp hơn 2 lần Hải Phòng (
            <span className="font-mono text-[#FB923C]">{hpNo2}</span>).
          </span>
        </p>
      )}

      {/* City toggle chips + Active month readout (fixed non-wrapping layout prevents hover jump) */}
      <div className="mt-4 flex flex-col gap-2.5 border-y border-slate-800/90 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {CITIES.map((city) => {
            const brand = CITY_BRAND_COLORS[city];
            const enabled = visibleCities[city];
            const isHighlighted = highlightedCity === city;
            const currentVal = seriesByCity[city][activeIdx] ?? 0;
            return (
              <button
                key={city}
                type="button"
                onClick={() => toggleCity(city)}
                aria-pressed={enabled}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all focus-visible:outline-2 focus-visible:outline-sky-400 ${
                  enabled
                    ? `${brand.chipClass} ${isHighlighted ? 'ring-2 ring-white/50' : ''}`
                    : 'border-slate-800 bg-slate-900/60 text-slate-500'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{
                    backgroundColor: enabled ? brand.stroke : '#475569',
                  }}
                />
                <span>{brand.nameVi}</span>
                <span className="font-mono text-xs font-bold tabular-nums">
                  {currentVal.toFixed(metric === 'aod' ? 2 : 1)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-300 lg:shrink-0 lg:flex-nowrap">
          <span className="whitespace-nowrap tabular-nums">
            Mốc:{' '}
            <strong className="text-slate-50">
              {activeMonth}
              {activeMonthIsIncomplete ? '*' : ''}
            </strong>
          </span>
          <span className="whitespace-nowrap text-slate-400 tabular-nums">
            ({activeDays} ngày · {metricMeta.unit})
          </span>
          <span
            className={`whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
              activeMonthIsIncomplete
                ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                : 'border-slate-700/80 bg-slate-900/70 text-slate-400'
            }`}
          >
            {activeMonthIsIncomplete
              ? `Năm ${activeYear} thiếu tháng`
              : `Năm ${activeYear} đủ 12T`}
          </span>
        </div>
      </div>

      {/* Responsive Interactive SVG Line Chart */}
      <div className="mt-3 flex items-center justify-between text-[10px] font-mono text-slate-400 sm:hidden">
        <span>Chạm điểm để xem chi tiết</span>
        <span>Vuốt ngang biểu đồ ↔</span>
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-label="Vùng cuộn biểu đồ chuỗi thời gian 43 tháng"
        className="mt-1.5 w-full overflow-x-auto sm:mt-4"
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto min-w-[620px] w-full select-none"
          role="img"
          aria-label={`Biểu đồ chuỗi thời gian ${metricMeta.label} của 3 thành phố giai đoạn 2022-08 đến 2026-02`}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Shaded zones for incomplete years (2022 and 2026) */}
          {incompleteBands.map((band) => {
            const x1 = Math.max(padL, xOf(band.startIdx) - 8);
            const x2 = Math.min(width - padR, xOf(band.endIdx) + 8);
            const bandW = Math.max(24, x2 - x1);
            const isLeftEdge = band.startIdx === 0;
            const isRightEdge = band.endIdx === months.length - 1;
            const labelX = isLeftEdge
              ? x1
              : isRightEdge
                ? x2
                : x1 + bandW / 2;
            const anchor = isLeftEdge
              ? 'start'
              : isRightEdge
                ? 'end'
                : 'middle';
            return (
              <g key={band.year}>
                <rect
                  x={x1}
                  y={padT}
                  width={bandW}
                  height={plotH}
                  fill="rgba(245, 158, 11, 0.08)"
                  stroke="rgba(251, 191, 36, 0.3)"
                  strokeDasharray="4 4"
                  rx="4"
                />
                <text
                  x={labelX}
                  y={padT - 9}
                  textAnchor={anchor}
                  fill="#fcd34d"
                  fontSize="10.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {band.year}* ({band.monthCount}T: {band.rangeText})
                </text>
              </g>
            );
          })}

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
                  stroke="rgba(148, 163, 184, 0.16)"
                  strokeDasharray={idx === 0 ? undefined : '4 4'}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#94a3b8"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {metric === 'aod' ? tick.toFixed(2) : Math.round(tick)}
                </text>
              </g>
            );
          })}

          {/* US AQI 150 warning line when metric === us_aqi */}
          {metric === 'us_aqi' && 150 < maxVal && (
            <g>
              <line
                x1={padL}
                y1={yOf(150)}
                x2={width - padR}
                y2={yOf(150)}
                stroke="rgba(239, 68, 68, 0.55)"
                strokeWidth="1.25"
                strokeDasharray="6 4"
              />
              <text
                x={width - padR - 6}
                y={yOf(150) - 6}
                textAnchor="end"
                fill="#fca5a5"
                fontSize="10.5"
                fontFamily="JetBrains Mono, monospace"
              >
                Ngưỡng US AQI 150 (Xấu)
              </text>
            </g>
          )}

          {/* WHO 2021 limit dashed line when applicable */}
          {metricMeta.whoLimit !== undefined &&
            metricMeta.whoLimit < maxVal && (
              <g>
                <line
                  x1={padL}
                  y1={yOf(metricMeta.whoLimit)}
                  x2={width - padR}
                  y2={yOf(metricMeta.whoLimit)}
                  stroke="#34D399"
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                />
                <text
                  x={width - padR - 6}
                  y={yOf(metricMeta.whoLimit) - 6}
                  textAnchor="end"
                  fill="#6ee7b7"
                  fontSize="10.5"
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
            // Highlight progress segment up to scrubbed index when playing or scrubbing
            const activeSlice = vals.slice(0, activeIdx + 1);
            const activePathD = activeSlice
              .map(
                (v, i) =>
                  `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`,
              )
              .join(' ');
            const dimmed =
              highlightedCity !== null && highlightedCity !== city;

            return (
              <g key={city} opacity={dimmed ? 0.3 : 1}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={brand.stroke}
                  strokeWidth={highlightedCity === city ? 3 : 2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  opacity={0.32}
                />
                <path
                  d={activePathD}
                  fill="none"
                  stroke={brand.stroke}
                  strokeWidth={highlightedCity === city ? 3.2 : 2.6}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <circle
                  cx={xOf(activeIdx)}
                  cy={yOf(vals[activeIdx] ?? 0)}
                  r="5.2"
                  fill={brand.stroke}
                  stroke="#050914"
                  strokeWidth="2"
                />
              </g>
            );
          })}

          {/* Active vertical playhead crosshair */}
          <line
            x1={xOf(activeIdx)}
            y1={padT}
            x2={xOf(activeIdx)}
            y2={height - padB}
            stroke="rgba(226, 232, 240, 0.5)"
            strokeWidth="1.25"
            strokeDasharray="3 3"
          />

          {/* X-axis sparse labels */}
          {months.map((ym, idx) => {
            if (idx % 6 !== 0 && idx !== months.length - 1) return null;
            const yr = Number(ym.slice(0, 4));
            const isInc = incompleteYearSet.has(yr);
            return (
              <text
                key={ym}
                x={xOf(idx)}
                y={height - 10}
                textAnchor="middle"
                fill={isInc ? '#fcd34d' : '#94a3b8'}
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
              >
                {ym}
                {isInc ? '*' : ''}
              </text>
            );
          })}

          {/* Invisible interactive scrub hit-columns (hover previews, click locks scrubber) */}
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
                onClick={() => {
                  setIsPlaying(false);
                  setScrubIdx(idx);
                }}
              />
            );
          })}
        </svg>
      </div>

      {/* Interactive Monthly Time Scrubber Controls */}
      <div className="mt-4 rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-sky-400 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-md shadow-sky-500/20 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tạm dừng</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Phát chuỗi tháng</span>
                </>
              )}
            </button>

            <div className="inline-flex items-center rounded-xl border border-white/[0.09] bg-[#121518]/90 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setScrubIdx((prev) => Math.max(0, prev - 1));
                }}
                disabled={safeScrubIdx <= 0}
                aria-label="Lùi 1 tháng"
                className="cursor-pointer rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setScrubIdx((prev) => Math.min(maxIdx, prev + 1));
                }}
                disabled={safeScrubIdx >= maxIdx}
                aria-label="Tiến 1 tháng"
                className="cursor-pointer rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setScrubIdx(0);
                }}
                aria-label="Về tháng đầu 2022-08"
                className="cursor-pointer rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div
              role="group"
              aria-label="Tốc độ tua thời gian"
              className="inline-flex items-center gap-1 rounded-xl border border-white/[0.09] bg-[#121518]/90 p-1"
            >
              {SPEEDS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setSpeed(spd)}
                  aria-pressed={speed === spd}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                    speed === spd
                      ? 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-400/50'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {/* Live 3-city snapshot at scrubbed month */}
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
            {CITIES.map((city) => {
              const brand = CITY_BRAND_COLORS[city];
              const val = seriesByCity[city][activeIdx] ?? 0;
              const aqiBadge =
                metric === 'us_aqi' ? ` (${getAqiStyle(val).labelVi})` : '';
              return (
                <span
                  key={city}
                  className="inline-flex items-center gap-1.5 text-slate-200"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: brand.stroke }}
                  />
                  <span className="text-slate-400">{brand.shortVi}:</span>
                  <strong className="tabular-nums" style={{ color: brand.stroke }}>
                    {val.toFixed(metric === 'aod' ? 2 : 1)}
                  </strong>
                  {aqiBadge && (
                    <span className="hidden text-[11px] text-slate-400 xl:inline">
                      {aqiBadge}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        </div>

        <div className="mt-3.5">
          <input
            type="range"
            min={0}
            max={maxIdx}
            step={1}
            value={safeScrubIdx}
            onChange={(event) => {
              setIsPlaying(false);
              setScrubIdx(Number(event.target.value));
            }}
            aria-label="Thanh tua thời gian theo tháng từ 2022-08 đến 2026-02"
            aria-valuetext={`${activeMonth}${activeMonthIsIncomplete ? ' (năm không đủ 12 tháng)' : ''}`}
            className="air-slider w-full cursor-pointer"
          />
          <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-slate-400">
            <span className="text-amber-300">{months[0]}* (T8/2022)</span>
            <span className="hidden sm:inline">2023 · 2024 · 2025 (Đủ 12 tháng)</span>
            <span className="text-amber-300">
              {months[months.length - 1]}* (T2/2026)
            </span>
          </div>
        </div>
      </div>

      {/* Compact Yearly Average Strip flagging 2022* and 2026* */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {sortedYears.map((yrStr) => {
          const yrNum = Number(yrStr);
          const isIncomplete = incompleteYearSet.has(yrNum);
          const mCount = yearMonthCounts.get(yrNum)?.length ?? 12;
          return (
            <div
              key={yrStr}
              className={`rounded-2xl border px-3.5 py-2.5 ${
                isIncomplete
                  ? 'border-amber-400/35 bg-amber-500/[0.06]'
                  : 'border-white/[0.08] bg-[#0B0D0F]/65'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono text-xs font-bold text-slate-100">
                  {yrStr}
                  {isIncomplete ? '*' : ''}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                    isIncomplete
                      ? 'bg-amber-400/20 text-amber-200'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {mCount}/12T
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between font-mono text-xs tabular-nums">
                <span className="text-[#38BDF8]">
                  {bundle.aggregates.pivot_year.Hanoi[yrStr]?.toFixed(0)}
                </span>
                <span className="text-[#FB923C]">
                  {bundle.aggregates.pivot_year.Haiphong[yrStr]?.toFixed(0)}
                </span>
                <span className="text-[#34D399]">
                  {bundle.aggregates.pivot_year['Ho Chi Minh City'][yrStr]?.toFixed(0)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
