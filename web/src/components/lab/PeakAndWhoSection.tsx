import { Flame, ShieldAlert, Sparkles } from 'lucide-react';
import type { AirQualityBundle, WhoMetricKey } from '../../types/airQuality';
import { getAqiStyle } from '../../lib/aqiScale';

const WHO_LABELS: Record<WhoMetricKey, { name: string; unit: string }> = {
  pm2_5: { name: 'PM2.5', unit: 'µg/m³' },
  pm10: { name: 'PM10', unit: 'µg/m³' },
  nitrogen_dioxide: { name: 'NO2', unit: 'µg/m³' },
  sulphur_dioxide: { name: 'SO2', unit: 'µg/m³' },
  ozone: { name: 'Ozone (O3)', unit: 'µg/m³' },
  carbon_monoxide: { name: 'CO', unit: 'µg/m³' },
};

interface PeakAndWhoSectionProps {
  bundle: AirQualityBundle;
  onJumpTo3DPeak: () => void;
}

export function PeakAndWhoSection({
  bundle,
  onJumpTo3DPeak,
}: PeakAndWhoSectionProps) {
  const peakWeek = bundle.aggregates.hp_peak_week;
  const maxWeekVal = 300;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Left: Haiphong 19/05/2023 Extreme Event Spotlight */}
      <section
        id="section-haiphong-peak"
        className="glass-panel scroll-mt-24 flex flex-col justify-between rounded-3xl p-5 sm:p-6"
      >
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-xs text-purple-300">
              <Flame className="h-4 w-4" aria-hidden="true" />
              <span>BIẾN CỐ CỰC ĐOAN · 19/05/2023</span>
            </div>
            <button
              type="button"
              onClick={onJumpTo3DPeak}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-purple-400/40 bg-purple-500/15 px-3 py-1 text-xs font-semibold text-purple-200 transition-colors hover:bg-purple-500/25 focus-visible:outline-2 focus-visible:outline-purple-400"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Xem cơn bão 3D
            </button>
          </div>

          <h2 className="mt-2 text-xl font-bold text-slate-50">
            Tuần đỉnh điểm Hải Phòng (16/05 – 22/05/2023)
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Ngày <strong className="text-purple-200">19/05/2023</strong>, US AQI
            Hải Phòng tăng dựng đứng lên{' '}
            <span className="font-mono font-bold text-purple-300">280,54</span>{' '}
            (PM2.5 <span className="font-mono">228,02 µg/m³</span>, PM10{' '}
            <span className="font-mono">330,03 µg/m³</span>) — gấp hơn 3 lần nền
            TP.HCM cùng ngày.
          </p>

          {/* 7-day grouped visual bars */}
          <div className="mt-5 grid grid-cols-7 gap-2 rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
            {peakWeek.map((day) => {
              const isPeak = day.date === '2023-05-19';
              const shortDate = day.date.slice(5);
              return (
                <div
                  key={day.date}
                  className={`flex flex-col items-center rounded-xl px-1 py-2 ${
                    isPeak ? 'bg-purple-500/15 ring-1 ring-purple-400/40' : ''
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] font-bold tabular-nums ${
                      isPeak ? 'text-purple-200' : 'text-slate-400'
                    }`}
                  >
                    {Math.round(day.Haiphong)}
                  </span>
                  <div className="mt-2 flex h-32 w-full items-end justify-center gap-1">
                    <div
                      title={`Hà Nội (${day.date}): ${day.Hanoi.toFixed(1)}`}
                      className="w-2 rounded-t bg-orange-400/85 transition-all"
                      style={{
                        height: `${Math.max(8, (day.Hanoi / maxWeekVal) * 100)}%`,
                      }}
                    />
                    <div
                      title={`Hải Phòng (${day.date}): ${day.Haiphong.toFixed(1)}`}
                      className={`w-2.5 rounded-t transition-all ${
                        isPeak ? 'bg-purple-400 shadow-[0_0_12px_#a855f7]' : 'bg-purple-400/75'
                      }`}
                      style={{
                        height: `${Math.max(8, (day.Haiphong / maxWeekVal) * 100)}%`,
                      }}
                    />
                    <div
                      title={`TP.HCM (${day.date}): ${day['Ho Chi Minh City'].toFixed(1)}`}
                      className="w-2 rounded-t bg-sky-400/80 transition-all"
                      style={{
                        height: `${Math.max(8, (day['Ho Chi Minh City'] / maxWeekVal) * 100)}%`,
                      }}
                    />
                  </div>
                  <span
                    className={`mt-2 font-mono text-[10px] ${
                      isPeak ? 'font-bold text-purple-200' : 'text-slate-500'
                    }`}
                  >
                    {shortDate}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-orange-400" /> Hà Nội
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-purple-400" /> Hải Phòng
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-sky-400" /> TP.HCM
            </span>
          </div>
        </div>

        {/* Compact Top 5 Worst Days Table */}
        <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-800/80 bg-slate-950/60">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-3 py-2">Top ngày tồi tệ</th>
                <th className="px-3 py-2">Thành phố</th>
                <th className="px-3 py-2 text-right">US AQI</th>
                <th className="px-3 py-2 text-right">PM2.5</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {bundle.aggregates.top10_worst.slice(0, 5).map((row) => {
                const st = getAqiStyle(row.us_aqi);
                return (
                  <tr key={`${row.city}-${row.date}`} className="hover:bg-slate-900/60">
                    <td className="px-3 py-2 text-slate-200">{row.date}</td>
                    <td className="px-3 py-2 font-sans text-slate-300">
                      {row.city === 'Haiphong'
                        ? 'Hải Phòng'
                        : row.city === 'Hanoi'
                          ? 'Hà Nội'
                          : 'TP.HCM'}
                    </td>
                    <td
                      className="px-3 py-2 text-right font-bold tabular-nums"
                      style={{ color: st.hex }}
                    >
                      {row.us_aqi.toFixed(1)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-300 tabular-nums">
                      {row.pm2_5.toFixed(1)}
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
        className="glass-panel scroll-mt-24 rounded-3xl p-5 sm:p-6"
      >
        <div className="flex items-center gap-2 font-mono text-xs text-emerald-300">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <span>ĐỐI CHIẾU CHUẨN WHO 2021</span>
        </div>
        <h2 className="mt-2 text-xl font-bold text-slate-50">
          Tỷ lệ Ngày Vượt Ngưỡng Khuyến nghị (6 Chỉ tiêu)
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          Tính trên toàn bộ <span className="font-mono text-slate-200">3.882</span>{' '}
          ngày quan trắc: <strong className="text-red-300">PM2.5</strong> vượt
          chuẩn WHO 2021 tới{' '}
          <span className="font-mono font-bold text-red-300">91,81%</span> số
          ngày (riêng Hà Nội lên tới{' '}
          <span className="font-mono font-bold text-orange-300">97,84%</span>).
        </p>

        <div className="mt-5 flex flex-col gap-3.5">
          {bundle.aggregates.who_exceedance.map((item) => {
            const meta = WHO_LABELS[item.metric];
            const severe = item.exceed_pct >= 60;
            const moderate = item.exceed_pct >= 20 && item.exceed_pct < 60;
            return (
              <div
                key={item.metric}
                className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-3.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-100">
                      {meta.name}
                    </span>
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                      WHO ≤ {item.who_limit} {meta.unit}
                    </span>
                  </div>
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      severe
                        ? 'text-red-400'
                        : moderate
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                    }`}
                  >
                    {item.exceed_pct.toFixed(2)}%
                  </span>
                </div>

                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      severe
                        ? 'bg-gradient-to-r from-orange-500 to-red-500'
                        : moderate
                          ? 'bg-gradient-to-r from-amber-400 to-orange-400'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.max(item.exceed_pct, 1.5)}%` }}
                  />
                </div>

                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-slate-400">
                  <span>
                    HN:{' '}
                    <strong className="text-orange-200">
                      {item.by_city.Hanoi.pct.toFixed(1)}%
                    </strong>
                  </span>
                  <span>
                    HP:{' '}
                    <strong className="text-purple-200">
                      {item.by_city.Haiphong.pct.toFixed(1)}%
                    </strong>
                  </span>
                  <span>
                    HCM:{' '}
                    <strong className="text-sky-200">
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
