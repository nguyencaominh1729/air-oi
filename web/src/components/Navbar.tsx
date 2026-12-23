import { FlaskConical, Search, Sparkles, Wind } from 'lucide-react';
import type { AppMode } from '../lib/navigation';

interface NavbarProps {
  mode: AppMode;
  onSelectMode: (mode: AppMode) => void;
  onOpenPalette: () => void;
}

export function Navbar({
  mode,
  onSelectMode,
  onOpenPalette,
}: NavbarProps) {
  return (
    <header
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
      className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0B0D0F]/88 backdrop-blur-xl"
    >
      {/* Strictly single-row ultra-clean bar on Phone, Landscape Phone, Tablet, and Desktop */}
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6 lg:px-8 short-landscape:h-11">
        <a
          href="#lab"
          onClick={(event) => {
            event.preventDefault();
            onSelectMode('lab');
          }}
          className="group inline-flex min-w-0 shrink-0 cursor-pointer items-center gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7EE0A3] sm:gap-2.5"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#7EE0A3] via-[#A9E8C4] to-[#38BDF8] text-[#0B0D0F] shadow-lg shadow-[#7EE0A3]/20 transition-transform duration-300 group-hover:scale-105 sm:h-9 sm:w-9">
            <Wind className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="flex items-center gap-2">
              <span className="text-[15px] font-extrabold tracking-tight text-white sm:text-lg">
                Air-ơi
              </span>
              <span className="hidden items-center gap-1.5 rounded-full border border-[#7EE0A3]/25 bg-[#7EE0A3]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#7EE0A3] lg:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-[#7EE0A3] animate-pulse-slow" />
                3D Observatory · 2022–2026
              </span>
            </span>
            <span className="hidden text-[11px] text-neutral-400 lg:block">
              Giám sát Không khí Live, Phân tích Dữ liệu &amp; Phòng Lab AI 3D
            </span>
          </span>
        </a>

        {/* Clean centered mode pill (compact on phone, expanded on tablet & desktop) */}
        <nav
          aria-label="Chuyển chế độ Air-ơi"
          className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-white/[0.09] bg-white/[0.045] p-0.5 sm:gap-1 sm:p-1"
        >
          <button
            type="button"
            onClick={() => onSelectMode('lab')}
            aria-pressed={mode === 'lab'}
            className={`inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7EE0A3] sm:px-4 short-landscape:min-h-7 short-landscape:py-1 ${
              mode === 'lab'
                ? 'bg-[#7EE0A3] text-[#0B0D0F] shadow-sm shadow-[#7EE0A3]/25'
                : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Dữ liệu</span>
            <span className="hidden sm:inline">Data Lab 3D</span>
            <kbd
              className={`hidden rounded px-1.5 py-0.5 font-mono text-[10px] lg:inline ${
                mode === 'lab'
                  ? 'bg-[#0B0D0F]/15 text-[#0B0D0F]'
                  : 'border border-white/10 bg-white/[0.05] text-neutral-400'
              }`}
            >
              1
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => onSelectMode('stage')}
            aria-pressed={mode === 'stage'}
            className={`inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8] sm:px-4 short-landscape:min-h-7 short-landscape:py-1 ${
              mode === 'stage'
                ? 'bg-[#38BDF8] text-[#0B0D0F] shadow-sm shadow-[#38BDF8]/25'
                : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Sân khấu 3D</span>
            <span className="hidden sm:inline">Stage Showcase</span>
            <kbd
              className={`hidden rounded px-1.5 py-0.5 font-mono text-[10px] lg:inline ${
                mode === 'stage'
                  ? 'bg-[#0B0D0F]/15 text-[#0B0D0F]'
                  : 'border border-white/10 bg-white/[0.05] text-neutral-400'
              }`}
            >
              2
            </kbd>
          </button>
        </nav>

        {/* Icon-only Search on phone (no keyboard Ctrl+K clutter!), pill on tablet/desktop */}
        <button
          type="button"
          onClick={onOpenPalette}
          aria-label="Mở bảng lệnh nhảy nhanh"
          className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] text-xs font-semibold text-neutral-200 transition-colors duration-200 hover:border-white/25 hover:bg-white/[0.11] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7EE0A3] sm:h-auto sm:w-auto sm:px-3.5 sm:py-2 short-landscape:py-1"
        >
          <Search className="h-4 w-4 text-[#7EE0A3] sm:h-3.5 sm:w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Tìm nhanh</span>
          <kbd className="hidden rounded-md border border-white/15 bg-[#0B0D0F]/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-neutral-300 lg:inline">
            Ctrl+K
          </kbd>
        </button>
      </div>
    </header>
  );
}
