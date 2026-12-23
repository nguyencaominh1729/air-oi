import { useMemo, useState } from 'react';
import { BarChart3, Grid3X3, Sigma } from 'lucide-react';
import type {
  AirQualityBundle,
  PollutantMetricKey,
} from '../../types/airQuality';
import { CITY_BRAND_COLORS } from '../../lib/aqiScale';

const METRIC_META: Record<
  PollutantMetricKey,
  { short: string; label: string }
> = {
  pm2_5: { short: 'PM2.5', label: 'PM2.5 (µg/m³)' },
  pm10: { short: 'PM10', label: 'PM10 (µg/m³)' },
  carbon_monoxide: { short: 'CO', label: 'CO (µg/m³)' },
  nitrogen_dioxide: { short: 'NO2', label: 'NO2 (µg/m³)' },
  sulphur_dioxide: { short: 'SO2', label: 'SO2 (µg/m³)' },
  ozone: { short: 'O3', label: 'Ozone (O3)' },
  aerosol_optical_depth: { short: 'AOD', label: 'AOD (Sol khí)' },
  dust: { short: 'Dust', label: 'Bụi thô (Dust)' },
  uv_index: { short: 'UV', label: 'UV Index (TB 24h)' },
  us_aqi: { short: 'US AQI', label: 'US AQI' },
  european_aqi: { short: 'EU AQI', label: 'European AQI' },
};

type OutlierSortMode = 'schema' | 'max_z' | 'outlier_days';

interface NumpyAnalyticsSectionProps {
  bundle: AirQualityBundle;
}

function correlationCellStyle(r: number): { bg: string; fg: string } {
  const clamped = Math.max(-1, Math.min(1, r));
  const abs = Math.abs(clamped);
  if (clamped >= 0) {
    // Positive correlation: deep navy -> vivid #38BDF8 sky cyan
    const alpha = 0.08 + abs * 0.78;
    return {
      bg: `rgba(56, 189, 248, ${alpha.toFixed(2)})`,
      fg: abs >= 0.68 ? '#04101f' : '#f1f5f9',
    };
  }
  // Negative correlation: warm orange-coral #FB923C
  const alpha = 0.1 + abs * 0.82;
  return {
    bg: `rgba(251, 146, 60, ${alpha.toFixed(2)})`,
    fg: abs >= 0.65 ? '#1c0a00' : '#ffedd5',
  };
}

function interpretCorrelation(r: number): string {
  const abs = Math.abs(r);
  if (abs >= 0.999) return 'Tự tương quan (r = 1,00)';
  if (abs >= 0.8) {
    return r > 0 ? 'Tương quan thuận rất mạnh' : 'Tương quan nghịch rất mạnh';
  }
  if (abs >= 0.5) {
    return r > 0 ? 'Tương quan thuận khá mạnh' : 'Tương quan nghịch khá mạnh';
  }
  if (abs >= 0.3) {
    return r > 0 ? 'Tương quan thuận trung bình' : 'Tương quan nghịch trung bình';
  }
  return 'Tương quan yếu / gần độc lập';
}

export function NumpyAnalyticsSection({ bundle }: NumpyAnalyticsSectionProps) {
  const [outlierSort, setOutlierSort] = useState<OutlierSortMode>('max_z');
  const matrix = bundle.aggregates.correlation_matrix;

  // Default focused cell: PM2.5 <-> US AQI (r = 0.89)
  const defaultRow = Math.max(0, matrix.metrics.indexOf('pm2_5'));
  const defaultCol = Math.max(0, matrix.metrics.indexOf('us_aqi'));
  const [selectedPair, setSelectedPair] = useState<{ row: number; col: number }>({
    row: defaultRow,
    col: defaultCol,
  });

  const sortedOutliers = useMemo(() => {
    const copy = [...bundle.aggregates.zscore_outliers];
    if (outlierSort === 'max_z') {
      return copy.sort((a, b) => b.max_z - a.max_z);
    }
    if (outlierSort === 'outlier_days') {
      return copy.sort((a, b) => b.outlier_days - a.outlier_days);
    }
    return copy;
  }, [bundle.aggregates.zscore_outliers, outlierSort]);

  const maxZGlobal = Math.max(
    1,
    ...bundle.aggregates.zscore_outliers.map((o) => o.max_z),
  );

  const selectedRowKey = matrix.metrics[selectedPair.row];
  const selectedColKey = matrix.metrics[selectedPair.col];
  const selectedR = matrix.values[selectedPair.row]?.[selectedPair.col] ?? 0;

  return (
    <div id="section-numpy-stats" className="flex scroll-mt-24 flex-col gap-6">
      {/* Top 2-column grid: PM2.5/PM10 Ratio + Z-Score Outliers */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: PM2.5 / PM10 Ratio Table */}
        <section className="glass-panel flex flex-col justify-between rounded-[28px] p-5 sm:p-6 lg:col-span-5">
          <div>
            <div className="flex items-center gap-2 font-mono text-xs text-sky-300">
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
              <span>NUMPY · TỶ LỆ PM2.5 / PM10</span>
            </div>
            <h3 className="mt-1.5 text-lg font-bold text-slate-50 sm:text-xl">
              Cấu trúc Hạt Bụi mịn (PM2.5 / PM10)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Cả 3 thành phố đều có tỷ lệ trung bình{' '}
              <span className="font-mono font-bold text-sky-200">0,76 – 0,79</span>{' '}
              (trên 36% số ngày vượt ngưỡng <span className="font-mono">0,70</span>),
              cho thấy thành phần bụi mịn kích thước nhỏ áp đảo bụi thô.
            </p>

            <div
              tabIndex={0}
              role="region"
              aria-label="Bảng thống kê tỷ lệ PM2.5 trên PM10 theo thành phố"
              className="table-scroll-region mt-4 rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/70"
            >
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-white/[0.08] bg-[#0B0D0F]/95 text-[11px] uppercase tracking-wider text-slate-300">
                  <tr>
                    <th scope="col" className="px-3 py-2.5">Thành phố</th>
                    <th scope="col" className="px-2.5 py-2.5 text-right">TB ± SD</th>
                    <th scope="col" className="px-2.5 py-2.5 text-right">Q25 / Med / Q75</th>
                    <th scope="col" className="px-3 py-2.5 text-right">&gt; 0,7</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                  {bundle.aggregates.pm_ratio_numpy.map((row) => {
                    const brand = CITY_BRAND_COLORS[row.city];
                    return (
                      <tr key={row.city} className="hover:bg-slate-900/65">
                        <th
                          scope="row"
                          className="px-3 py-3 font-sans font-semibold text-slate-100"
                        >
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: brand.stroke }}
                            />
                            {brand.nameVi}
                          </span>
                        </th>
                        <td className="px-2.5 py-3 text-right text-slate-100">
                          <strong>{row.mean.toFixed(2)}</strong>{' '}
                          <span className="text-slate-400">± {row.std.toFixed(2)}</span>
                        </td>
                        <td className="px-2.5 py-3 text-right text-slate-300">
                          {row.q25.toFixed(2)} /{' '}
                          <strong className="text-slate-100">
                            {row.median.toFixed(2)}
                          </strong>{' '}
                          / {row.q75.toFixed(2)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <span
                            className="font-bold"
                            style={{ color: brand.stroke }}
                          >
                            {row.pct_over_07.toFixed(1)}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Visual mini distribution bars for PM2.5/PM10 > 0.7 */}
          <div className="mt-4 flex flex-col gap-2.5 rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/65 p-3.5">
            <div className="flex items-center justify-between font-mono text-[11px] text-slate-300">
              <span>Tỷ lệ ngày PM2.5/PM10 &gt; 0,70</span>
              <span className="text-slate-400">Ngưỡng bụi mịn chiếm ưu thế</span>
            </div>
            {bundle.aggregates.pm_ratio_numpy.map((row) => {
              const brand = CITY_BRAND_COLORS[row.city];
              return (
                <div
                  key={`bar-${row.city}`}
                  className="grid grid-cols-[78px_1fr_48px] items-center gap-2.5 text-xs"
                >
                  <span className="font-medium text-slate-200">
                    {brand.nameVi}
                  </span>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, row.pct_over_07 * 2)}%`,
                        backgroundColor: brand.stroke,
                      }}
                    />
                  </div>
                  <span
                    className="text-right font-mono font-semibold tabular-nums"
                    style={{ color: brand.stroke }}
                  >
                    {row.pct_over_07.toFixed(1)}%
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Z-Score Outliers Table (|Z| > 3) */}
        <section className="glass-panel rounded-[28px] p-5 sm:p-6 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 font-mono text-xs text-[#FB923C]">
                <Sigma className="h-4 w-4" aria-hidden="true" />
                <span>NUMPY Z-SCORE · NGOẠI LAI |Z| &gt; 3</span>
              </div>
              <h3 className="mt-1.5 text-lg font-bold text-slate-50 sm:text-xl">
                Phát hiện Ngày Ngoại lai Cực đoan (11 Chỉ tiêu)
              </h3>
            </div>

            <div
              role="group"
              aria-label="Sắp xếp bảng ngoại lai Z-score"
              className="inline-flex items-center gap-1 rounded-full border border-white/[0.09] bg-[#0B0D0F]/80 p-1 text-[11px]"
            >
              {(
                [
                  { id: 'max_z', label: 'Đỉnh |Z|' },
                  { id: 'outlier_days', label: 'Số ngày' },
                  { id: 'schema', label: 'Mặc định' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setOutlierSort(opt.id)}
                  aria-pressed={outlierSort === opt.id}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                    outlierSort === opt.id
                      ? 'bg-orange-400/20 text-orange-100 ring-1 ring-orange-400/45'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-label="Bảng thống kê ngoại lai Z-score lớn hơn 3 trên 11 chỉ tiêu"
            className="table-scroll-region mt-4 max-h-[340px] rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/70"
          >
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-white/[0.08] bg-[#0B0D0F]/95 text-[11px] uppercase tracking-wider text-slate-300">
                <tr>
                  <th scope="col" className="px-3 py-2.5">Chỉ tiêu</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Ngày |Z| &gt; 3</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Tỷ lệ</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Max |Z|</th>
                  <th scope="col" className="hidden px-3 py-2.5 sm:table-cell">Mức đột biến</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                {sortedOutliers.map((item) => {
                  const meta = METRIC_META[item.metric];
                  const barPct = Math.min(100, (item.max_z / maxZGlobal) * 100);
                  const extreme = item.max_z >= 8;
                  return (
                    <tr key={item.metric} className="hover:bg-slate-900/70">
                      <th
                        scope="row"
                        className="px-3 py-2 font-sans font-semibold text-slate-100"
                      >
                        {meta.label}
                      </th>
                      <td className="px-3 py-2 text-right font-semibold text-slate-100">
                        {item.outlier_days}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {item.outlier_pct.toFixed(2)}%
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-bold ${
                          extreme
                            ? 'text-[#FB923C]'
                            : item.outlier_days === 0
                              ? 'text-[#34D399]'
                              : 'text-sky-300'
                        }`}
                      >
                        {item.max_z.toFixed(2)}σ
                      </td>
                      <td className="hidden w-32 px-3 py-2 sm:table-cell">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className={`h-full rounded-full ${
                              extreme
                                ? 'bg-[#FB923C]'
                                : item.outlier_days === 0
                                  ? 'bg-[#34D399]'
                                  : 'bg-[#38BDF8]'
                            }`}
                            style={{ width: `${Math.max(barPct, 4)}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Bottom full-width: 11x11 Correlation Heatmap */}
      <section
        id="section-correlation"
        className="glass-panel scroll-mt-24 rounded-[28px] p-5 sm:p-6"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 font-mono text-xs text-sky-300">
              <Grid3X3 className="h-4 w-4" aria-hidden="true" />
              <span>MA TRẬN TƯƠNG QUAN PEARSON · 11 × 11 BIẾN</span>
            </div>
            <h3 className="mt-1.5 text-xl font-bold text-slate-50">
              Heatmap Tương quan 11 Chỉ tiêu Khí quyển
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Cụm hạt mịn gắn kết rất chặt:{' '}
              <strong className="font-mono text-[#38BDF8]">PM2.5 ↔ PM10 (r = 0,94)</strong> và{' '}
              <strong className="font-mono text-[#38BDF8]">PM2.5 ↔ US AQI (r = 0,89)</strong>.
              Ngược lại, <strong className="font-mono text-[#FB923C]">AOD ↔ UV (-0,36)</strong> và{' '}
              <strong className="font-mono text-[#FB923C]">NO2 ↔ O3 (-0,34)</strong> thể hiện quan hệ nghịch biến đặc trưng.
            </p>
          </div>

          {/* Fixed-width selected pair live readout prevents flex-wrap vertical jump on cell hover */}
          <div className="w-full shrink-0 rounded-2xl border border-white/[0.09] bg-[#0B0D0F]/85 px-4 py-2.5 text-xs lg:w-[320px]">
            <div className="truncate font-mono font-bold text-slate-100 tabular-nums">
              {METRIC_META[selectedRowKey]?.short} ↔{' '}
              {METRIC_META[selectedColKey]?.short}:{' '}
              <span
                className={
                  selectedR >= 0 ? 'text-[#38BDF8]' : 'text-[#FB923C]'
                }
              >
                r = {selectedR >= 0 ? '+' : ''}
                {selectedR.toFixed(2)}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[11px] text-slate-300">
              {interpretCorrelation(selectedR)}
            </div>
          </div>
        </div>

        {/* Diverging color legend */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-300">
          <div className="flex items-center gap-2 font-mono">
            <span className="text-[#FB923C]">-1,0 (Nghịch)</span>
            <span
              className="h-2.5 w-44 rounded-full border border-slate-700"
              style={{
                background:
                  'linear-gradient(90deg, #FB923C 0%, rgba(15,23,42,0.9) 50%, #38BDF8 100%)',
              }}
            />
            <span className="text-[#38BDF8]">+1,0 (Thuận)</span>
          </div>
          <span className="hidden text-slate-400 sm:inline">
            Di chuột hoặc chạm vào ô để chiếu hàng/cột và đọc hệ số Pearson r
          </span>
          <span className="font-mono text-[10px] text-slate-400 sm:hidden">
            Chạm ô &amp; vuốt ngang 11×11 ↔
          </span>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Ma trận tương quan Pearson 11 biến chất lượng không khí"
          className="table-scroll-region mt-3 overflow-y-hidden"
        >
          <div className="min-w-[780px] p-1.5">
            <div
              className="grid gap-1"
              style={{
                gridTemplateColumns: `84px repeat(${matrix.metrics.length}, minmax(56px, 1fr))`,
              }}
            >
              <div />
              {matrix.metrics.map((m, colIdx) => {
                const isActiveCol = selectedPair.col === colIdx;
                return (
                  <div
                    key={`col-${m}`}
                    className={`truncate pb-1.5 text-center font-mono text-[11px] font-semibold ${
                      isActiveCol ? 'text-sky-200' : 'text-slate-400'
                    }`}
                  >
                    {METRIC_META[m].short}
                  </div>
                );
              })}

              {matrix.metrics.map((rowKey, rowIdx) => {
                const isActiveRow = selectedPair.row === rowIdx;
                return (
                  <div key={`row-group-${rowKey}`} className="contents">
                    <div
                      className={`flex items-center pr-2 font-mono text-[11px] font-semibold ${
                        isActiveRow ? 'text-sky-200' : 'text-slate-300'
                      }`}
                    >
                      {METRIC_META[rowKey].short}
                    </div>
                    {matrix.metrics.map((colKey, colIdx) => {
                      const val = matrix.values[rowIdx]?.[colIdx] ?? 0;
                      const style = correlationCellStyle(val);
                      const isSelected =
                        selectedPair.row === rowIdx &&
                        selectedPair.col === colIdx;
                      const isCrosshair =
                        selectedPair.row === rowIdx ||
                        selectedPair.col === colIdx;
                      return (
                        <button
                          key={`${rowKey}-${colKey}`}
                          type="button"
                          onMouseEnter={() =>
                            setSelectedPair({ row: rowIdx, col: colIdx })
                          }
                          onFocus={() =>
                            setSelectedPair({ row: rowIdx, col: colIdx })
                          }
                          onClick={() =>
                            setSelectedPair({ row: rowIdx, col: colIdx })
                          }
                          aria-label={`${METRIC_META[rowKey].short} và ${METRIC_META[colKey].short}: r bằng ${val.toFixed(2)}`}
                          style={{
                            backgroundColor: style.bg,
                            color: style.fg,
                          }}
                          className={`cursor-pointer rounded-md py-2 font-mono text-[11px] font-bold tabular-nums transition-transform duration-100 focus-visible:outline-2 focus-visible:outline-white ${
                            isSelected
                              ? 'z-10 scale-105 ring-2 ring-white'
                              : isCrosshair
                                ? 'ring-1 ring-white/25'
                                : 'opacity-90 hover:opacity-100'
                          }`}
                        >
                          {val.toFixed(2)}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
