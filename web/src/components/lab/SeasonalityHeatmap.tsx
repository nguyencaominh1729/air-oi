import { useState } from 'react';
import { CalendarDays, Compass } from 'lucide-react';
import type {
  AirQualityBundle,
  CityId,
  MonthKey,
  SeasonName,
} from '../../types/airQuality';
import { CITY_BRAND_COLORS, getAqiStyle } from '../../lib/aqiScale';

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

const CITIES: readonly CityId[] = ['Hanoi', 'Haiphong', 'Ho Chi Minh City'];

interface SeasonalityHeatmapProps {
  bundle: AirQualityBundle;
}

export function SeasonalityHeatmap({ bundle }: SeasonalityHeatmapProps) {
  const [selectedCell, setSelectedCell] = useState<{
    city: CityId;
    month: MonthKey;
    value: number;
  }>({
    city: 'Hanoi',
    month: '4',
    value: bundle.aggregates.pivot_month.Hanoi['4'],
  });

  const hnMar = bundle.aggregates.pivot_month.Hanoi['3'];
  const hnApr = bundle.aggregates.pivot_month.Hanoi['4'];
  const hpApr = bundle.aggregates.pivot_month.Haiphong['4'];
  const hcmMar = bundle.aggregates.pivot_month['Ho Chi Minh City']['3'];
  const hcmApr = bundle.aggregates.pivot_month['Ho Chi Minh City']['4'];
  const aprGap = hnApr - hcmApr;

  const selectedBrand = CITY_BRAND_COLORS[selectedCell.city];
  const selectedStyle = getAqiStyle(selectedCell.value);

  return (
    <section
      id="section-seasonality"
      className="glass-panel scroll-mt-24 rounded-[28px] p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 font-mono text-xs text-amber-300">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            <span>PANDAS PIVOT · THÁNG × THÀNH PHỐ</span>
          </div>
          <h2 className="mt-1 text-xl font-bold text-slate-50 sm:text-2xl">
            Heatmap Nhịp điệu Mùa vụ &amp; Đối lập Bắc–Nam Tháng 3–4
          </h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-300">
            Vùng khung nổi bật <strong className="text-amber-200">Tháng 3 – Tháng 4</strong> cho thấy sự phân cực mạnh nhất năm:
            Hà Nội vọt đỉnh <span className="font-mono font-bold text-[#38BDF8]">{hnMar.toFixed(1)} → {hnApr.toFixed(1)}</span> (Hải Phòng{' '}
            <span className="font-mono font-bold text-[#FB923C]">{hpApr.toFixed(1)}</span>), trong khi TP.HCM chạm đáy năm{' '}
            <span className="font-mono font-bold text-[#34D399]">{hcmMar.toFixed(1)} → {hcmApr.toFixed(1)}</span> — độ chênh Bắc–Nam lên tới{' '}
            <span className="font-mono font-bold text-amber-200">+{aprGap.toFixed(1)} US AQI</span>.
          </p>
        </div>

        {/* Fixed-dimension 2-line inspector prevents flex-wrap vertical layout shift on cell hover */}
        <div className="w-full shrink-0 rounded-2xl border border-white/[0.09] bg-[#0B0D0F]/85 px-4 py-2.5 font-mono text-xs text-slate-200 lg:w-[300px]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-2 truncate">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: selectedBrand.stroke }}
              />
              <span className="truncate font-sans font-semibold text-slate-100">
                {selectedBrand.nameVi}
              </span>
            </span>
            <span className="shrink-0 text-slate-400 tabular-nums">
              Tháng {selectedCell.month}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 tabular-nums">
            <strong className="shrink-0" style={{ color: selectedStyle.hex }}>
              {selectedCell.value.toFixed(2)} AQI
            </strong>
            <span className="truncate text-[11px] text-slate-300">
              {selectedStyle.labelVi}
            </span>
          </div>
        </div>
      </div>

      {/* North-South Contrast Callout Pill */}
      <div className="mt-4 inline-flex flex-wrap items-center gap-2 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-100">
        <Compass className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
        <span>
          <strong>Đỉnh đối lập Bắc–Nam (T3–T4):</strong> Miền Bắc (HN/HP) đạt cực đại mùa xuân, còn TP.HCM đạt mức sạch nhất năm trước khi tăng lại vào tháng 6 ({bundle.aggregates.pivot_month['Ho Chi Minh City']['6'].toFixed(1)}).
        </span>
      </div>

      <div className="mt-4 flex items-center justify-between font-mono text-[10px] text-slate-400 md:hidden">
        <span>Chạm từng ô tháng để xem AQI</span>
        <span>Vuốt ngang 12 tháng ↔</span>
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-label="Bảng nhiệt AQI trung bình 12 tháng của 3 thành phố"
        className="mt-1.5 overflow-x-auto py-1 md:mt-5"
      >
        <div className="min-w-[720px]">
          <div className="grid grid-cols-[124px_repeat(12,minmax(0,1fr))] gap-1.5 text-center font-mono text-xs text-slate-300">
            <div className="text-left font-sans text-xs font-semibold text-slate-400">
              Thành phố
            </div>
            {MONTHS.map((m) => {
              const isContrastMonth = m === '3' || m === '4';
              return (
                <div
                  key={m}
                  className={`rounded-t-lg py-1 ${
                    isContrastMonth
                      ? 'border-x border-t border-amber-400/55 bg-amber-400/15 font-bold text-amber-200'
                      : 'text-slate-400'
                  }`}
                >
                  T{m}
                  {isContrastMonth ? '★' : ''}
                </div>
              );
            })}
          </div>

          <div className="mt-1 flex flex-col gap-1.5">
            {CITIES.map((city, rowIdx) => {
              const brand = CITY_BRAND_COLORS[city];
              const isLastRow = rowIdx === CITIES.length - 1;
              return (
                <div
                  key={city}
                  className="grid grid-cols-[124px_repeat(12,minmax(0,1fr))] items-center gap-1.5"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: brand.stroke }}
                    />
                    <span>{brand.nameVi}</span>
                  </div>
                  {MONTHS.map((m) => {
                    const val = bundle.aggregates.pivot_month[city][m];
                    const st = getAqiStyle(val);
                    const isContrastMonth = m === '3' || m === '4';
                    const isSelected =
                      selectedCell.city === city && selectedCell.month === m;

                    return (
                      <div
                        key={m}
                        className={
                          isContrastMonth
                            ? `border-x border-amber-400/55 bg-amber-400/[0.07] px-1 py-0.5 ${
                                isLastRow ? 'rounded-b-lg border-b pb-1' : ''
                              }`
                            : 'px-0.5 py-0.5'
                        }
                      >
                        <button
                          type="button"
                          onMouseEnter={() =>
                            setSelectedCell({ city, month: m, value: val })
                          }
                          onFocus={() =>
                            setSelectedCell({ city, month: m, value: val })
                          }
                          onClick={() =>
                            setSelectedCell({ city, month: m, value: val })
                          }
                          style={{
                            backgroundColor: `${st.hex}33`,
                            borderColor: isSelected ? '#f8fafc' : `${st.hex}80`,
                          }}
                          className={`w-full cursor-pointer rounded-lg border py-2.5 font-mono text-xs font-bold text-slate-50 tabular-nums transition-transform duration-150 hover:scale-105 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                            isSelected ? 'ring-1 ring-white/80' : ''
                          }`}
                        >
                          {val.toFixed(0)}
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Seasonal Summary Strip with consistent city brand colors */}
      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {SEASONS.map((s) => (
          <div
            key={s.key}
            className="rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/68 px-4 py-3"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
              <span>Mùa {s.labelVi}</span>
              {s.key === 'Spring' && (
                <span className="rounded bg-amber-400/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                  Phân cực mạnh
                </span>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between font-mono text-xs font-semibold tabular-nums">
              <span className="text-[#38BDF8]">
                HN {bundle.aggregates.pivot_season.Hanoi[s.key].toFixed(1)}
              </span>
              <span className="text-[#FB923C]">
                HP {bundle.aggregates.pivot_season.Haiphong[s.key].toFixed(1)}
              </span>
              <span className="text-[#34D399]">
                HCM{' '}
                {bundle.aggregates.pivot_season['Ho Chi Minh City'][
                  s.key
                ].toFixed(1)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
