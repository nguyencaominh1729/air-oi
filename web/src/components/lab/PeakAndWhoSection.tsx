import { useState } from 'react';
import { Flame, ShieldAlert, Sparkles } from 'lucide-react';
import type {
  AirQualityBundle,
  CityId,
  WhoMetricKey,
} from '../../types/airQuality';
import { CITY_BRAND_COLORS, getAqiStyle } from '../../lib/aqiScale';

const WHO_LABELS: Record<WhoMetricKey, { name: string; unit: string }> = {
  pm2_5: { name: 'PM2.5', unit: 'µg/m³' },
  pm10: { name: 'PM10', unit: 'µg/m³' },
  nitrogen_dioxide: { name: 'NO2', unit: 'µg/m³' },
  sulphur_dioxide: { name: 'SO2', unit: 'µg/m³' },
  ozone: { name: 'Ozone (O3)', unit: 'µg/m³' },
  carbon_monoxide: { name: 'CO', unit: 'µg/m³' },
};

const CITIES: readonly CityId[] = ['Hanoi', 'Haiphong', 'Ho Chi Minh City'];
const numberFormatter = new Intl.NumberFormat('vi-VN');

interface PeakAndWhoSectionProps {
  bundle: AirQualityBundle;
  onJumpTo3DPeak: () => void;
}

export function PeakAndWhoSection({
  bundle,
  onJumpTo3DPeak,
}: PeakAndWhoSectionProps) {
  const peakWeek = bundle.aggregates.hp_peak_week;
  const [activeDayIdx, setActiveDayIdx] = useState<number>(() => {
    const idx = peakWeek.findIndex((d) => d.date === '2023-05-19');
    return idx >= 0 ? idx : 3;
  });

  // SVG propagation chart geometry
  const width = 540;
  const height = 276;
  const padL = 44;
  const padR = 24;
  const padT = 30;
  const padB = 38;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const yMax = 305;

  const xOf = (idx: number) =>
    padL + (peakWeek.length <= 1 ? 0 : (idx / (peakWeek.length - 1)) * plotW);
  const yOf = (val: number) => padT + plotH - (val / yMax) * plotH;

  const hpPeakIdx = peakWeek.findIndex((d) => d.date === '2023-05-19');
  const hnLagIdx = peakWeek.findIndex((d) => d.date === '2023-05-20');
  const hpPeakDay = peakWeek[hpPeakIdx];
  const hnLagDay = peakWeek[hnLagIdx];
  const activeDay = peakWeek[activeDayIdx] ?? peakWeek[0];

  const pm25Who = bundle.aggregates.who_exceedance.find(
    (item) => item.metric === 'pm2_5',
  );

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Left: Haiphong 19/05/2023 Propagation Week Spotlight */}
      <section
        id="section-haiphong-peak"
        className="glass-panel scroll-mt-24 flex flex-col justify-between rounded-[28px] p-5 sm:p-6"
      >
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-xs text-[#FB923C]">
              <Flame className="h-4 w-4" aria-hidden="true" />
              <span>TUẦN LAN TRUYỀN · 16–22/05/2023</span>
            </div>
            <button
              type="button"
              onClick={onJumpTo3DPeak}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#FB923C]/50 bg-[#FB923C]/15 px-3 py-1 text-xs font-semibold text-orange-100 transition-colors hover:bg-[#FB923C]/25 focus-visible:outline-2 focus-visible:outline-orange-300"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Xem cơn bão 3D
            </button>
          </div>

          <h2 className="mt-2 text-xl font-bold text-slate-50">
            Sóng Lan Truyền Hải Phòng → Hà Nội (16–22/05/2023)
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            Ngày <strong className="text-orange-200">19/05/2023</strong>, Hải Phòng đạt kỷ lục{' '}
            <span className="font-mono font-bold text-[#FB923C]">
              {hpPeakDay ? hpPeakDay.Haiphong.toFixed(2).replace('.', ',') : '280,54'}
            </span>{' '}
            US AQI (PM2.5 <span className="font-mono">228,02 µg/m³</span>), rồi đúng{' '}
            <strong className="text-sky-200">1 ngày sau (20/05)</strong>, Hà Nội vọt đỉnh tuần lên{' '}
            <span className="font-mono font-bold text-[#38BDF8]">
              {hnLagDay ? hnLagDay.Hanoi.toFixed(2).replace('.', ',') : '172,00'}
            </span>{' '}
            — trong khi TP.HCM duy trì ổn định dưới 81 AQI.
          </p>

          {/* Interactive SVG Propagation Line Chart */}
          <div className="mt-4 rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/75 p-3">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-auto w-full select-none"
              role="img"
              aria-label="Biểu đồ đường tuần lan truyền 16 đến 22 tháng 5 năm 2023: Hải Phòng 280,54 sang Hà Nội 172,00 sau 1 ngày"
            >
              <defs>
                <marker
                  id="propagation-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#f8fafc" />
                </marker>
              </defs>

              {/* Y gridlines */}
              {[0, 100, 150, 200, 280].map((tick) => {
                const y = yOf(tick);
                const isThreshold = tick === 150 || tick === 200;
                return (
                  <g key={tick}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={width - padR}
                      y2={y}
                      stroke={
                        tick === 200
                          ? 'rgba(168, 85, 247, 0.35)'
                          : tick === 150
                            ? 'rgba(239, 68, 68, 0.38)'
                            : 'rgba(148, 163, 184, 0.14)'
                      }
                      strokeDasharray={isThreshold ? '5 4' : '3 3'}
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill={isThreshold ? '#cbd5e1' : '#94a3b8'}
                      fontSize="10.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* City lines (Hanoi #38BDF8, Haiphong #FB923C, HCMC #34D399) */}
              {CITIES.map((city) => {
                const brand = CITY_BRAND_COLORS[city];
                const pathD = peakWeek
                  .map(
                    (d, i) =>
                      `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(d[city]).toFixed(1)}`,
                  )
                  .join(' ');
                return (
                  <g key={city}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={brand.stroke}
                      strokeWidth={city === 'Haiphong' ? 3 : 2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {peakWeek.map((d, i) => {
                      const isKeyNode =
                        (city === 'Haiphong' && i === hpPeakIdx) ||
                        (city === 'Hanoi' && i === hnLagIdx);
                      return (
                        <circle
                          key={`${city}-${d.date}`}
                          cx={xOf(i)}
                          cy={yOf(d[city])}
                          r={isKeyNode ? 5.5 : i === activeDayIdx ? 4.5 : 3.2}
                          fill={brand.stroke}
                          stroke={isKeyNode ? '#f8fafc' : '#050914'}
                          strokeWidth={isKeyNode ? 2 : 1.5}
                        />
                      );
                    })}
                  </g>
                );
              })}

              {/* Propagation arrow annotation: HP 19/05 (280,54) -> HN 20/05 (172,00) */}
              {hpPeakDay && hnLagDay && (
                <g>
                  <path
                    d={`M ${(xOf(hpPeakIdx) + 8).toFixed(1)} ${(yOf(hpPeakDay.Haiphong) + 8).toFixed(1)} Q ${((xOf(hpPeakIdx) + xOf(hnLagIdx)) / 2 + 22).toFixed(1)} ${(yOf(235)).toFixed(1)} ${(xOf(hnLagIdx) - 4).toFixed(1)} ${(yOf(hnLagDay.Hanoi) - 10).toFixed(1)}`}
                    fill="none"
                    stroke="#f8fafc"
                    strokeWidth="1.6"
                    strokeDasharray="4 3"
                    markerEnd="url(#propagation-arrow)"
                  />
                  {/* HP Peak callout pill */}
                  <rect
                    x={xOf(hpPeakIdx) - 66}
                    y={yOf(hpPeakDay.Haiphong) - 27}
                    width="132"
                    height="20"
                    rx="6"
                    fill="#0f172a"
                    stroke="#FB923C"
                    strokeWidth="1.2"
                  />
                  <text
                    x={xOf(hpPeakIdx)}
                    y={yOf(hpPeakDay.Haiphong) - 13.5}
                    textAnchor="middle"
                    fill="#fed7aa"
                    fontSize="10.5"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    HP 19/05: 280,54
                  </text>

                  {/* +1 day tag */}
                  <rect
                    x={xOf(hnLagIdx) + 8}
                    y={yOf(hnLagDay.Hanoi) - 14}
                    width="116"
                    height="32"
                    rx="6"
                    fill="#0f172a"
                    stroke="#38BDF8"
                    strokeWidth="1.2"
                  />
                  <text
                    x={xOf(hnLagIdx) + 66}
                    y={yOf(hnLagDay.Hanoi) - 1}
                    textAnchor="middle"
                    fill="#bae6fd"
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    HN 20/05: 172,00
                  </text>
                  <text
                    x={xOf(hnLagIdx) + 66}
                    y={yOf(hnLagDay.Hanoi) + 12}
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    (+1 ngày sau đỉnh HP)
                  </text>
                </g>
              )}

              {/* X-axis dates & interactive columns */}
              {peakWeek.map((day, idx) => {
                const label = `${day.date.slice(8, 10)}/${day.date.slice(5, 7)}`;
                const isKeyDay = idx === hpPeakIdx || idx === hnLagIdx;
                const colW = plotW / Math.max(peakWeek.length - 1, 1);
                return (
                  <g key={day.date}>
                    <text
                      x={xOf(idx)}
                      y={height - 12}
                      textAnchor="middle"
                      fill={
                        idx === hpPeakIdx
                          ? '#FB923C'
                          : idx === hnLagIdx
                            ? '#38BDF8'
                            : '#94a3b8'
                      }
                      fontSize="11"
                      fontWeight={isKeyDay ? '700' : '500'}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {label}
                    </text>
                    <rect
                      x={xOf(idx) - colW / 2}
                      y={padT}
                      width={colW}
                      height={plotH}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setActiveDayIdx(idx)}
                      onClick={() => setActiveDayIdx(idx)}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Selected day readout bar */}
            {activeDay && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 font-mono text-xs">
                <span className="font-semibold text-slate-200">
                  Ngày {activeDay.date}:
                </span>
                <div className="flex flex-wrap items-center gap-3 tabular-nums">
                  <span className="text-[#38BDF8]">
                    HN <strong>{activeDay.Hanoi.toFixed(2)}</strong>
                  </span>
                  <span className="text-[#FB923C]">
                    HP <strong>{activeDay.Haiphong.toFixed(2)}</strong>
                  </span>
                  <span className="text-[#34D399]">
                    HCM <strong>{activeDay['Ho Chi Minh City'].toFixed(2)}</strong>
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Compact Top 5 Worst Days Table */}
        <div
          tabIndex={0}
          role="region"
          aria-label="Top 5 ngày ô nhiễm nghiêm trọng nhất giai đoạn 2022 đến 2026"
          className="table-scroll-region mt-5 rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/68"
        >
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-white/[0.08] bg-[#0B0D0F]/95 text-[11px] uppercase tracking-wider text-slate-300">
              <tr>
                <th scope="col" className="px-3 py-2.5">Top ngày tồi tệ</th>
                <th scope="col" className="px-3 py-2.5">Thành phố</th>
                <th scope="col" className="px-3 py-2.5 text-right">US AQI</th>
                <th scope="col" className="px-3 py-2.5 text-right">PM2.5</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono">
              {bundle.aggregates.top10_worst.slice(0, 5).map((row) => {
                const st = getAqiStyle(row.us_aqi);
                const brand = CITY_BRAND_COLORS[row.city];
                return (
                  <tr
                    key={`${row.city}-${row.date}`}
                    className="hover:bg-slate-900/70"
                  >
                    <td className="px-3 py-2 text-slate-100">{row.date}</td>
                    <td className="px-3 py-2 font-sans">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: brand.stroke }}
                        />
                        {brand.nameVi}
                      </span>
                    </td>
                    <td
                      className="px-3 py-2 text-right font-bold tabular-nums"
                      style={{ color: st.hex }}
                    >
                      {row.us_aqi.toFixed(1)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-200 tabular-nums">
                      {row.pm2_5.toFixed(1)} µg/m³
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Right: WHO 2021 Exceedance Scorecard */}
      <section
        id="section-who-2021"
        className="glass-panel scroll-mt-24 rounded-[28px] p-5 sm:p-6"
      >
        <div className="flex items-center gap-2 font-mono text-xs text-[#34D399]">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <span>NUMPY &amp; CHUẨN WHO 2021</span>
        </div>
        <h2 className="mt-2 text-xl font-bold text-slate-50">
          Tỷ lệ Ngày Vượt Ngưỡng Khuyến nghị WHO 2021
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-300">
          Tính trên toàn bộ{' '}
          <span className="font-mono font-semibold text-slate-100">
            {numberFormatter.format(bundle.meta.total_records)}
          </span>{' '}
          ngày quan trắc: <strong className="text-red-300">PM2.5</strong> vượt chuẩn WHO 2021 tới{' '}
          <span className="font-mono font-bold text-red-300">
            {pm25Who ? pm25Who.exceed_pct.toFixed(2).replace('.', ',') : '91,81'}%
          </span>{' '}
          số ngày (riêng Hà Nội lên tới{' '}
          <span className="font-mono font-bold text-[#38BDF8]">
            {pm25Who
              ? pm25Who.by_city.Hanoi.pct.toFixed(2).replace('.', ',')
              : '97,84'}
            %
          </span>
          ).
        </p>

        <div className="mt-5 flex flex-col gap-3.5">
          {bundle.aggregates.who_exceedance.map((item) => {
            const meta = WHO_LABELS[item.metric];
            const severe = item.exceed_pct >= 60;
            const moderate = item.exceed_pct >= 20 && item.exceed_pct < 60;
            return (
              <div
                key={item.metric}
                className="rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/68 p-3.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-50">
                      {meta.name}
                    </span>
                    <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                      WHO ≤ {item.who_limit} {meta.unit}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      ({numberFormatter.format(item.exceed_days)}/
                      {numberFormatter.format(item.total_days)} ngày)
                    </span>
                  </div>
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      severe
                        ? 'text-red-400'
                        : moderate
                          ? 'text-amber-300'
                          : 'text-[#34D399]'
                    }`}
                  >
                    {item.exceed_pct.toFixed(2)}%
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-label={`Tỷ lệ ngày vượt chuẩn WHO 2021 của ${meta.name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Number(item.exceed_pct.toFixed(1))}
                  className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-800/90"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      severe
                        ? 'bg-gradient-to-r from-orange-500 to-red-500'
                        : moderate
                          ? 'bg-gradient-to-r from-amber-400 to-orange-400'
                          : 'bg-[#34D399]'
                    }`}
                    style={{ width: `${Math.max(item.exceed_pct, 1.5)}%` }}
                  />
                </div>

                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-slate-300">
                  <span>
                    HN:{' '}
                    <strong className="text-[#38BDF8]">
                      {item.by_city.Hanoi.pct.toFixed(1)}%
                    </strong>
                  </span>
                  <span>
                    HP:{' '}
                    <strong className="text-[#FB923C]">
                      {item.by_city.Haiphong.pct.toFixed(1)}%
                    </strong>
                  </span>
                  <span>
                    HCM:{' '}
                    <strong className="text-[#34D399]">
                      {item.by_city['Ho Chi Minh City'].pct.toFixed(1)}%
                    </strong>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
