import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, FlaskConical, Search, Sparkles, X } from 'lucide-react';
import {
  filterQuickJumpCommands,
  type QuickJumpCommand,
} from '../lib/navigation';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectCommand: (command: QuickJumpCommand) => void;
}

function isPointerOutsideRect(
  event: PointerEvent,
  dialog: HTMLDialogElement,
): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

function getCommandAccent(command: QuickJumpCommand): {
  iconClass: string;
  badgeClass: string;
  targetHint: string;
} {
  if (command.id === 'air-ninja') {
    return {
      iconClass: 'border-cyan-400/45 bg-cyan-400/15 text-cyan-300',
      badgeClass: 'bg-cyan-400/15 text-cyan-300',
      targetHint: 'Phím G',
    };
  }
  if (command.mode === 'stage') {
    return {
      iconClass: 'border-sky-400/35 bg-sky-400/15 text-sky-300',
      badgeClass: 'bg-sky-400/15 text-sky-300',
      targetHint: '#stage',
    };
  }
  if (command.id === 'hanoi-baseline') {
    return {
      iconClass: 'border-[#38BDF8]/45 bg-[#38BDF8]/15 text-[#38BDF8]',
      badgeClass: 'bg-[#38BDF8]/15 text-[#38BDF8]',
      targetHint: 'KPI Hà Nội',
    };
  }
  if (command.id === 'haiphong-peak') {
    return {
      iconClass: 'border-[#FB923C]/45 bg-[#FB923C]/15 text-[#FB923C]',
      badgeClass: 'bg-[#FB923C]/15 text-[#FB923C]',
      targetHint: 'Tuần 16–22/05',
    };
  }
  if (command.id === 'hcmc-no2') {
    return {
      iconClass: 'border-[#34D399]/45 bg-[#34D399]/15 text-[#34D399]',
      badgeClass: 'bg-[#34D399]/15 text-[#34D399]',
      targetHint: 'Chuỗi NO2',
    };
  }
  if (command.id === 'who-2021') {
    return {
      iconClass: 'border-[#34D399]/45 bg-[#34D399]/15 text-[#34D399]',
      badgeClass: 'bg-[#34D399]/15 text-[#34D399]',
      targetHint: 'WHO & NumPy',
    };
  }
  return {
    iconClass: 'border-emerald-400/45 bg-emerald-400/15 text-emerald-300',
    badgeClass: 'bg-emerald-400/15 text-emerald-300',
    targetHint: 'ML Lab',
  };
}

export function CommandPalette({
  isOpen,
  onClose,
  onSelectCommand,
}: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const filteredCommands = useMemo(
    () => filterQuickJumpCommands(query),
    [query],
  );

  const safeActiveIndex =
    filteredCommands.length === 0
      ? 0
      : Math.min(activeIndex, filteredCommands.length - 1);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      setQuery('');
      setActiveIndex(0);
      queueMicrotask(() => {
        inputRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Fallback for browsers without native <dialog closedby="any"> support (Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }

    let pressedOutside = false;

    const handlePointerDown = (event: PointerEvent) => {
      pressedOutside = isPointerOutsideRect(event, dialog);
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (pressedOutside && isPointerOutsideRect(event, dialog)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);

    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  const handleChoose = (command: QuickJumpCommand) => {
    onSelectCommand(command);
    onClose();
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }

    if (filteredCommands.length === 0) {
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filteredCommands.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(
        (prev) =>
          (prev - 1 + filteredCommands.length) % filteredCommands.length,
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = filteredCommands[safeActiveIndex];
      if (target) {
        handleChoose(target);
      }
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="m-auto w-[calc(100vw-1.25rem)] max-w-[38rem] overflow-hidden rounded-2xl border border-white/[0.12] bg-[#121518]/98 p-0 text-slate-100 shadow-2xl backdrop-blur-xl sm:rounded-3xl"
    >
      <div className="flex flex-col">
        <h1 id={titleId} className="sr-only">
          Bảng lệnh nhảy nhanh Air-ơi
        </h1>

        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3.5">
          <Search
            className="h-4 w-4 shrink-0 text-[#7EE0A3]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder="Tìm nhanh: Hà Nội, Hải Phòng 19/05, WHO, RF, Air Ninja..."
            aria-label="Tìm lệnh nhảy nhanh"
            className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng lệnh"
            className="touch-target inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-700/80 text-slate-400 transition-colors hover:border-slate-500 hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-400 sm:h-7 sm:w-7"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ul
          role="listbox"
          aria-label="Danh sách lệnh nhảy nhanh"
          className="max-h-[28rem] overflow-y-auto p-2"
        >
          {filteredCommands.length === 0 ? (
            <li className="px-4 py-8 text-center text-sm text-slate-400">
              Không tìm thấy lệnh khớp với &ldquo;{query}&rdquo;.
            </li>
          ) : (
            filteredCommands.map((command, index) => {
              const isSelected = index === safeActiveIndex;
              const isStage = command.mode === 'stage';
              const accent = getCommandAccent(command);

              return (
                <li
                  key={command.id}
                  role="option"
                  aria-selected={isSelected}
                >
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => handleChoose(command)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                      isSelected
                        ? 'bg-slate-800/95 text-slate-50 ring-1 ring-slate-600'
                        : 'text-slate-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${accent.iconClass}`}
                      >
                        {isStage ? (
                          <Sparkles className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <FlaskConical
                            className="h-4 w-4"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-100">
                            {command.label}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${accent.badgeClass}`}
                          >
                            {accent.targetHint}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-400">
                          {command.subtitle}
                        </p>
                      </div>
                    </div>
                    <ArrowRight
                      className={`h-4 w-4 shrink-0 transition-transform duration-150 ${
                        isSelected
                          ? 'translate-x-0.5 text-sky-300'
                          : 'text-slate-600'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </li>
              );
            })
          )}
        </ul>

        <div className="hidden flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0B0D0F]/80 px-4 py-2.5 text-[11px] text-neutral-400 sm:flex">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-slate-300">
                ↑↓
              </kbd>{' '}
              Di chuyển
            </span>
            <span>
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-slate-300">
                Enter
              </kbd>{' '}
              Nhảy nhanh
            </span>
            <span>
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-slate-300">
                Esc
              </kbd>{' '}
              Đóng
            </span>
          </div>
          <span className="font-mono text-slate-500">
            {filteredCommands.length} lệnh
          </span>
        </div>
      </div>
    </dialog>
  );
}
