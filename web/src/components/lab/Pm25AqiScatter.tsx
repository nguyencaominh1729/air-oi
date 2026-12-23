import { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Filter } from 'lucide-react';
import type {
  AirQualityBundle,
  CityId,
  CityIndex,
  DailyRecord,
} from '../../types/airQuality';
import { CITY_BRAND_COLORS, getAqiStyle } from '../../lib/aqiScale';

type CityFilter = 'ALL' | CityId;

const INDEX_TO_CITY: Record<CityIndex, CityId> = {
  0: 'Hanoi',
  1: 'Haiphong',
  2: 'Ho Chi Minh City',
};

const CITY_TO_INDEX: Record<CityId, CityIndex> = {
  Hanoi: 0,
  Haiphong: 1,
  'Ho Chi Minh City': 2,
};

const SVG_W = 860;
const SVG_H = 380;
const PAD_L = 56;
const PAD_R = 26;
const PAD_T = 26;
const PAD_B = 46;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;
const MAX_X = 240; // PM2.5 max in dataset is 228.0
const MAX_Y = 300; // US AQI max in dataset is 280.5

const numberFormatter = new Intl.NumberFormat('vi-VN');

function xOfPm25(pm25: number): number {
  return PAD_L + (Math.max(0, Math.min(MAX_X, pm25)) / MAX_X) * PLOT_W;
}

function yOfAqi(aqi: number): number {
  return PAD_T + PLOT_H - (Math.max(0, Math.min(MAX_Y, aqi)) / MAX_Y) * PLOT_H;
}

interface Pm25AqiScatterProps {
  bundle: AirQualityBundle;
}

export function Pm25AqiScatter({ bundle }: Pm25AqiScatterProps) {
  const [cityFilter, setCityFilter] = useState<CityFilter>('ALL');
  const [highlightOutliers, setHighlightOutliers] = useState(true);
  const [hoveredRecord, setHoveredRecord] = useState<DailyRecord | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const filteredRecords = useMemo(() => {
    if (cityFilter === 'ALL') return bundle.daily;
    const idx = CITY_TO_INDEX[cityFilter];
    return bundle.daily.filter((r) => r.c === idx);
  }, [bundle.daily, cityFilter]);

  const quadrantStats = useMemo(() => {
    let dangerBoth = 0; // PM2.5 > 15 && AQI > 150
    let whoExceeded = 0; // PM2.5 > 15 && AQI <= 150
    let whoClean = 0; // PM2.5 <= 15 && AQI <= 150
    let outlierCount = 0;

    for (const r of filteredRecords) {
      if (r.z) outlierCount += 1;
      if (r.pm25 > 15 && r.aqi > 150) {
        dangerBoth += 1;
      } else if (r.pm25 > 15) {
        whoExceeded += 1;
      } else {
        whoClean += 1;
      }
    }

    return {
      total: filteredRecords.length,
      dangerBoth,
      whoExceeded,
      whoClean,
      outlierCount,
    };
  }, [filteredRecords]);

  // Draw crisp HiDPI points on canvas for silky performance across 3,882 records
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = SVG_W * dpr;
    canvas.height = SVG_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, SVG_W, SVG_H);

    // Subtle danger quadrant tint (PM2.5 > 15 AND AQI > 150)
    const x15 = xOfPm25(15);
    const y150 = yOfAqi(150);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.065)';
    ctx.fillRect(x15, PAD_T, SVG_W - PAD_R - x15, y150 - PAD_T);

    // Subtle clean WHO quadrant tint (PM2.5 <= 15 AND AQI <= 150)
    ctx.fillStyle = 'rgba(52, 211, 153, 0.06)';
    ctx.fillRect(PAD_L, y150, x15 - PAD_L, PAD_T + PLOT_H - y150);

    // Draw standard points
    const alpha = cityFilter === 'ALL' ? 0.42 : 0.62;
    for (const r of filteredRecords) {
      const city = INDEX_TO_CITY[r.c];
      const hex = CITY_BRAND_COLORS[city].stroke;
      const cx = xOfPm25(r.pm25);
      const cy = yOfAqi(r.aqi);

      ctx.beginPath();
      ctx.arc(cx, cy, r.z && highlightOutliers ? 3.8 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = hex;
      ctx.globalAlpha = r.z && highlightOutliers ? 0.95 : alpha;
      ctx.fill();

      if (r.z && highlightOutliers) {
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = '#fef08a';
        ctx.globalAlpha = 0.95;
        ctx.stroke();
      }
    }

    ctx.globalAlpha = 1;
  }, [filteredRecords, cityFilter, highlightOutliers]);

  // Nearest-point hover lookup in SVG coordinate space
  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const svg = event.currentTarget;
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * SVG_W;
    const py = ((event.clientY - rect.top) / rect.height) * SVG_H;

    if (
      px < PAD_L - 8 ||
      px > SVG_W - PAD_R + 8 ||
      py < PAD_T - 8 ||
      py > SVG_H - PAD_B + 8
    ) {
      setHoveredRecord(null);
      return;
    }

    let best: DailyRecord | null = null;
    let bestDistSq = 20 * 20; // 20px snap radius
    for (const r of filteredRecords) {
      const dx = xOfPm25(r.pm25) - px;
      const dy = yOfAqi(r.aqi) - py;
      const distSq = dx * dx + dy * dy;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = r;
      }
    }
    setHoveredRecord(best);
  };

  const x15 = xOfPm25(15);
  const y150 = yOfAqi(150);
  const hpExtreme = useMemo(
    () =>
      filteredRecords.find((r) => r.d === '2023-05-19' && r.c === 1) ?? null,
    [filteredRecords],
  );

  return (
    <section
      id="section-scatter"
      className="glass-panel scroll-mt-24 rounded-[28px] p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs text-sky-300">
            <Crosshair className="h-4 w-4" aria-hidden="true" />
            <span>BIỂU ĐỒ PHÂN TÁN · {numberFormatter.format(bundle.daily.length)} NGÀY THỰC TẾ</span>
          </div>
          <h3 className="mt-1.5 text-xl font-bold text-slate-50">
            Tương quan PM2.5 vs US AQI &amp; Ngưỡng WHO / EPA
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            Mỗi chấm là 1 ngày quan trắc thực tế. Hệ số Pearson{' '}
            <span className="font-mono font-bold text-[#38BDF8]">r = 0,89</span>: không có bất kỳ ngày nào đạt{' '}
            <span className="font-mono">US AQI &gt; 150</span> mà{' '}
            <span className="font-mono">PM2.5 ≤ 15 µg/m³</span>.
          </p>
        </div>

        {/* City Filter & Outlier Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Lọc thành phố trên biểu đồ phân tán"
            className="inline-flex flex-wrap items-center gap-1 rounded-full border border-white/[0.09] bg-[#0B0D0F]/80 p-1 text-xs"
          >
            <Filter className="ml-1.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            {(
              [
                { id: 'ALL', label: 'Tất cả', dot: null },
                { id: 'Hanoi', label: 'Hà Nội', dot: '#38BDF8' },
                { id: 'Haiphong', label: 'Hải Phòng', dot: '#FB923C' },
                { id: 'Ho Chi Minh City', label: 'TP.HCM', dot: '#34D399' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setCityFilter(opt.id);
                  setHoveredRecord(null);
                }}
                aria-pressed={cityFilter === opt.id}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                  cityFilter === opt.id
                    ? 'bg-slate-800 text-white ring-1 ring-slate-600'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100'
                }`}
              >
                {opt.dot && (
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: opt.dot }}
                  />
                )}
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setHighlightOutliers((v) => !v)}
            aria-pressed={highlightOutliers}
            className={`cursor-pointer rounded-xl border px-3 py-1.5 font-mono text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-amber-300 ${
              highlightOutliers
                ? 'border-amber-400/50 bg-amber-400/15 text-amber-100'
                : 'border-slate-700/80 bg-slate-950/70 text-slate-400 hover:text-slate-100'
            }`}
          >
            |Z| &gt; 3 ({quadrantStats.outlierCount})
          </button>
        </div>
      </div>

      {/* Quadrant Summary Strip */}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.08] px-3.5 py-2.5">
          <div className="text-[11px] text-emerald-200">
            Đạt chuẩn WHO (PM2.5 ≤ 15 &amp; AQI ≤ 150)
          </div>
          <div className="mt-1 font-mono text-lg font-bold text-[#34D399] tabular-nums">
            {numberFormatter.format(quadrantStats.whoClean)} ngày{' '}
            <span className="text-xs font-medium text-emerald-200/80">
              ({((quadrantStats.whoClean / Math.max(quadrantStats.total, 1)) * 100).toFixed(1)}%)
            </span>
          </div>
        </div>
        <div className="rounded-2xl border border-amber-400/30 bg-amber-400/[0.07] px-3.5 py-2.5">
          <div className="text-[11px] text-amber-200">
            Vượt WHO nhưng AQI ≤ 150 (PM2.5 &gt; 15)
          </div>
          <div className="mt-1 font-mono text-lg font-bold text-amber-300 tabular-nums">
            {numberFormatter.format(quadrantStats.whoExceeded)} ngày{' '}
            <span className="text-xs font-medium text-amber-200/80">
              ({((quadrantStats.whoExceeded / Math.max(quadrantStats.total, 1)) * 100).toFixed(1)}%)
            </span>
          </div>
        </div>
        <div className="rounded-2xl border border-red-500/35 bg-red-500/[0.09] px-3.5 py-2.5">
          <div className="text-[11px] text-red-200">
            Vùng Xấu (PM2.5 &gt; 15 &amp; US AQI &gt; 150)
          </div>
          <div className="mt-1 font-mono text-lg font-bold text-red-400 tabular-nums">
            {numberFormatter.format(quadrantStats.dangerBoth)} ngày{' '}
            <span className="text-xs font-medium text-red-200/80">
              ({((quadrantStats.dangerBoth / Math.max(quadrantStats.total, 1)) * 100).toFixed(1)}%)
            </span>
          </div>
        </div>
      </div>

      {/* Layered Canvas + Interactive SVG Axes/Thresholds */}
      <div className="mt-3 flex items-center justify-between font-mono text-[10px] text-slate-400 sm:hidden">
        <span>Chạm vùng bất kỳ để soi điểm</span>
        <span>Vuốt ngang biểu đồ ↔</span>
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-label="Biểu đồ phân tán PM2.5 và US AQI của 3.882 ngày"
        className="mt-1.5 overflow-x-auto sm:mt-4"
      >
        <div className="relative mx-auto min-w-[640px] max-w-[920px] rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/85 p-2">
          <div className="relative aspect-[860/380] w-full">
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
            <svg
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="relative z-10 h-full w-full select-none"
              role="img"
              aria-label="Biểu đồ phân tán PM2.5 và US AQI với hai đường ngưỡng PM2.5 bằng 15 và US AQI bằng 150"
              onPointerMove={handlePointerMove}
              onPointerLeave={() => setHoveredRecord(null)}
            >
              {/* Gridlines & Y ticks */}
              {[0, 50, 100, 150, 200, 250, 300].map((aqiTick) => {
                const y = yOfAqi(aqiTick);
                return (
                  <g key={`y-${aqiTick}`}>
                    <line
                      x1={PAD_L}
                      y1={y}
                      x2={SVG_W - PAD_R}
                      y2={y}
                      stroke="rgba(148, 163, 184, 0.14)"
                      strokeDasharray={aqiTick === 0 ? undefined : '4 4'}
                    />
                    <text
                      x={PAD_L - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="#94a3b8"
                      fontSize="11"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {aqiTick}
                    </text>
                  </g>
                );
              })}

              {/* X ticks */}
              {[0, 15, 50, 100, 150, 200, 240].map((pmTick) => {
                const x = xOfPm25(pmTick);
                return (
                  <g key={`x-${pmTick}`}>
                    <line
                      x1={x}
                      y1={PAD_T}
                      x2={x}
                      y2={SVG_H - PAD_B}
                      stroke="rgba(148, 163, 184, 0.1)"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={x}
                      y={SVG_H - PAD_B + 16}
                      textAnchor="middle"
                      fill={pmTick === 15 ? '#6ee7b7' : '#94a3b8'}
                      fontSize="11"
                      fontWeight={pmTick === 15 ? '700' : '400'}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {pmTick}
                    </text>
                  </g>
                );
              })}

              {/* Axis titles */}
              <text
                x={PAD_L + PLOT_W / 2}
                y={SVG_H - 8}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize="11.5"
                fontWeight="600"
              >
                PM2.5 trung bình ngày (µg/m³)
              </text>
              <text
                x={16}
                y={PAD_T + PLOT_H / 2}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize="11.5"
                fontWeight="600"
                transform={`rotate(-90 16 ${PAD_T + PLOT_H / 2})`}
              >
                US AQI
              </text>

              {/* Mandatory Threshold Line 1: Vertical PM2.5 = 15 (WHO 2021) */}
              <line
                x1={x15}
                y1={PAD_T}
                x2={x15}
                y2={SVG_H - PAD_B}
                stroke="#34D399"
                strokeWidth="1.8"
                strokeDasharray="6 4"
              />
              <rect
                x={x15 + 6}
                y={PAD_T + 4}
                width="142"
                height="20"
                rx="5"
                fill="#06141f"
                stroke="#34D399"
                strokeWidth="1"
              />
              <text
                x={x15 + 77}
                y={PAD_T + 17.5}
                textAnchor="middle"
                fill="#6ee7b7"
                fontSize="10.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                WHO PM2.5 = 15 µg/m³
              </text>

              {/* Mandatory Threshold Line 2: Horizontal US AQI = 150 */}
              <line
                x1={PAD_L}
                y1={y150}
                x2={SVG_W - PAD_R}
                y2={y150}
                stroke="#ef4444"
                strokeWidth="1.8"
                strokeDasharray="6 4"
              />
              <rect
                x={SVG_W - PAD_R - 156}
                y={y150 - 24}
                width="150"
                height="20"
                rx="5"
                fill="#1a090d"
                stroke="#ef4444"
                strokeWidth="1"
              />
              <text
                x={SVG_W - PAD_R - 81}
                y={y150 - 10.5}
                textAnchor="middle"
                fill="#fca5a5"
                fontSize="10.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                Ngưỡng US AQI = 150
              </text>

              {/* Highlight Haiphong 2023-05-19 extreme point when visible */}
              {hpExtreme && (
                <g>
                  <circle
                    cx={xOfPm25(hpExtreme.pm25)}
                    cy={yOfAqi(hpExtreme.aqi)}
                    r="8"
                    fill="none"
                    stroke="#FB923C"
                    strokeWidth="1.8"
                    strokeDasharray="3 2"
                  />
                  <text
                    x={xOfPm25(hpExtreme.pm25) - 12}
                    y={yOfAqi(hpExtreme.aqi) + 4}
                    textAnchor="end"
                    fill="#fed7aa"
                    fontSize="10.5"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    HP 19/05/2023 (228,0 · 280,5)
                  </text>
                </g>
              )}

              {/* Hovered point reticle */}
              {hoveredRecord && (
                <g>
                  <line
                    x1={xOfPm25(hoveredRecord.pm25)}
                    y1={PAD_T}
                    x2={xOfPm25(hoveredRecord.pm25)}
                    y2={SVG_H - PAD_B}
                    stroke="rgba(248, 250, 252, 0.35)"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={PAD_L}
                    y1={yOfAqi(hoveredRecord.aqi)}
                    x2={SVG_W - PAD_R}
                    y2={yOfAqi(hoveredRecord.aqi)}
                    stroke="rgba(248, 250, 252, 0.35)"
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx={xOfPm25(hoveredRecord.pm25)}
                    cy={yOfAqi(hoveredRecord.aqi)}
                    r="6"
                    fill={CITY_BRAND_COLORS[INDEX_TO_CITY[hoveredRecord.c]].stroke}
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                </g>
              )}
            </svg>
          </div>
        </div>
      </div>

      {/* Live Hovered Record Inspector Bar (stable height prevents bottom-of-page jitter) */}
      <div className="mt-3 flex min-h-[46px] flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800/90 bg-slate-950/70 px-4 py-2 text-xs lg:flex-nowrap">
        {hoveredRecord ? (
          <>
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{
                  backgroundColor:
                    CITY_BRAND_COLORS[INDEX_TO_CITY[hoveredRecord.c]].stroke,
                }}
              />
              <strong className="text-slate-100">
                {CITY_BRAND_COLORS[INDEX_TO_CITY[hoveredRecord.c]].nameVi}
              </strong>
              <span className="font-mono text-slate-300">{hoveredRecord.d}</span>
              <span
                className={`rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold ${getAqiStyle(hoveredRecord.aqi).badgeClass}`}
              >
                {getAqiStyle(hoveredRecord.aqi).labelVi}
              </span>
              {hoveredRecord.z && (
                <span className="rounded-md border border-amber-400/50 bg-amber-400/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-200">
                  Ngoại lai |Z| &gt; 3
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono text-slate-200 tabular-nums">
              <span>
                PM2.5: <strong>{hoveredRecord.pm25.toFixed(1)}</strong> µg/m³
              </span>
              <span>
                US AQI: <strong>{hoveredRecord.aqi.toFixed(1)}</strong>
              </span>
              <span>
                PM10: <strong>{hoveredRecord.pm10.toFixed(1)}</strong>
              </span>
              <span>
                NO2: <strong>{hoveredRecord.no2.toFixed(1)}</strong>
              </span>
            </div>
          </>
        ) : (
          <span className="text-slate-400">
            Di chuột lên biểu đồ phân tán để soi từng ngày quan trắc (hiện đang lọc{' '}
            <strong className="font-mono text-slate-200">
              {numberFormatter.format(filteredRecords.length)}
            </strong>{' '}
            ngày).
          </span>
        )}
      </div>
    </section>
  );
}
