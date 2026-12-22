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
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/75 backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <a
          href="#lab"
          onClick={(event) => {
            event.preventDefault();
            onSelectMode('lab');
          }}
          className="group inline-flex cursor-pointer items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400 transition-colors duration-200 group-hover:border-emerald-400/50 group-hover:bg-emerald-500/20">
            <Wind className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="flex flex-col">
            <span className="text-lg font-bold tracking-tight text-slate-50 leading-none">
              Air-ơi
            </span>
            <span className="mt-0.5 text-[11px] font-medium text-slate-400">
              VN Air Quality · 2022–2026
            </span>
          </span>
        </a>

        <nav
          aria-label="Chuyển chế độ Air-ơi"
          className="inline-flex items-center rounded-xl border border-slate-800 bg-slate-900/90 p-1"
        >
          <button
            type="button"
            onClick={() => onSelectMode('lab')}
            aria-pressed={mode === 'lab'}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
              mode === 'lab'
                ? 'bg-emerald-500/20 text-emerald-300 shadow-xs ring-1 ring-emerald-500/40'
                : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
            }`}
          >
            <FlaskConical className="h-4 w-4" aria-hidden="true" />
            <span>Data Lab</span>
            <kbd className="hidden rounded border border-slate-700/80 bg-slate-950/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-400 sm:inline">
              1
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => onSelectMode('stage')}
            aria-pressed={mode === 'stage'}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
              mode === 'stage'
                ? 'bg-sky-500/20 text-sky-300 shadow-xs ring-1 ring-sky-500/40'
                : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
            }`}
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Stage Showcase</span>
            <kbd className="hidden rounded border border-slate-700/80 bg-slate-950/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-400 sm:inline">
              2
            </kbd>
          </button>
        </nav>

        <button
          type="button"
          onClick={onOpenPalette}
          aria-label="Mở bảng lệnh nhanh (Ctrl+K)"
          className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-2 text-sm text-slate-300 transition-colors duration-200 hover:border-slate-500 hover:bg-slate-800/90 hover:text-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
          <span className="hidden sm:inline">Nhảy nhanh...</span>
          <kbd className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-300">
            Ctrl+K
          </kbd>
        </button>
      </div>
    </header>
  );
}
