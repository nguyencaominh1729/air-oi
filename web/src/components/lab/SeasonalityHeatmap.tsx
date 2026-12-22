import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type {
  AirQualityBundle,
  CityId,
  MonthKey,
  SeasonName,
} from '../../types/airQuality';
import { getAqiStyle } from '../../lib/aqiScale';

const MONTHS: readonly MonthKey[] = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
  '12',
];

const SEASONS: ReadonlyArray<{ key: SeasonName; labelVi: string }> = [
  { key: 'Spring', labelVi: 'Xuân' },
  { key: 'Summer', labelVi: 'Hạ' },
  { key: 'Fall', labelVi: 'Thu' },
  { key: 'Winter', labelVi: 'Đông' },
];

const CITIES: ReadonlyArray<{ id: CityId; label: string }> = [
  { id: 'Hanoi', label: 'Hà Nội' },
  { id: 'Haiphong', label: 'Hải Phòng' },
  { id: 'Ho Chi Minh City', label: 'TP.HCM' },
];

interface SeasonalityHeatmapProps {
  bundle: AirQualityBundle;
}

export function SeasonalityHeatmap({ bundle }: SeasonalityHeatmapProps) {
  const [selectedCell, setSelectedCell] = useState<{
    cityLabel: string;
    month: MonthKey;
    value: number;
  } | null>(null);

  return (
    <section
      id="section-seasonality"
      className="glass-panel scroll-mt-24 rounded-3xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs text-amber-300">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            <span>NHỊP ĐIỆU MÙA VỤ · 12 THÁNG</span>
          </div>
          <h2 className="mt-1 text-xl font-bold text-slate-50">
            Bản đồ Nhiệt US AQI Trung bình theo Tháng &amp; Mùa
          </h2>
        </div>

        {selectedCell && (
          <div className="rounded-xl border border-slate-700/80 bg-slate-950/80 px-3.5 py-2 font-mono text-xs text-slate-200">
            {selectedCell.cityLabel} · Tháng {selectedCell.month}:{' '}
            <strong style={{ color: getAqiStyle(selectedCell.value).hex }}>
              {selectedCell.value.toFixed(2)} US AQI
            </strong>{' '}
            ({getAqiStyle(selectedCell.value).labelVi})
          </div>
        )}
      </div>

      <div className="mt-5 overflow-x-auto">
        <div className="min-w-[680px]">
          <div className="grid grid-cols-[110px_repeat(12,minmax(0,1fr))] gap-1.5 text-center font-mono text-[11px] text-slate-400">
            <div className="text-left font-sans text-xs font-medium text-slate-500">
              Thành phố
            </div>
            {MONTHS.map((m) => (
              <div key={m}>T{m}</div>
            ))}
          </div>

          <div className="mt-2 flex flex-col gap-1.5">
            {CITIES.map((city) => (
              <div
                key={city.id}
                className="grid grid-cols-[110px_repeat(12,minmax(0,1fr))] items-center gap-1.5"
              >
                <div className="text-xs font-semibold text-slate-200">
                  {city.label}
                </div>
                {MONTHS.map((m) => {
                  const val = bundle.aggregates.pivot_month[city.id][m];
                  const st = getAqiStyle(val);
                  return (
                    <button
                      key={m}
                      type="button"
                      onMouseEnter={() =>
                        setSelectedCell({
                          cityLabel: city.label,
                          month: m,
                          value: val,
                        })
                      }
                      onFocus={() =>
                        setSelectedCell({
                          cityLabel: city.label,
                          month: m,
                          value: val,
                        })
                      }
                      style={{
                        backgroundColor: `${st.hex}2b`,
                        borderColor: `${st.hex}66`,
                      }}
                      className="cursor-pointer rounded-lg border py-2.5 font-mono text-xs font-semibold text-slate-100 tabular-nums transition-transform duration-150 hover:scale-105 focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      {Math.round(val)}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Seasonal Summary Strip */}
      <div className="mt-5 grid gap-3 sm:grid-cols-4">
        {SEASONS.map((s) => (
          <div
            key={s.key}
            className="rounded-2xl border border-slate-800/80 bg-slate-950/55 px-4 py-3"
          >
            <div className="text-xs font-semibold text-slate-300">
              Mùa {s.labelVi}
            </div>
            <div className="mt-2 flex items-center justify-between font-mono text-xs">
              <span className="text-orange-300">
                HN {bundle.aggregates.pivot_season.Hanoi[s.key].toFixed(0)}
              </span>
              <span className="text-purple-300">
                HP {bundle.aggregates.pivot_season.Haiphong[s.key].toFixed(0)}
              </span>
              <span className="text-sky-300">
                HCM{' '}
                {bundle.aggregates.pivot_season['Ho Chi Minh City'][
                  s.key
                ].toFixed(0)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
