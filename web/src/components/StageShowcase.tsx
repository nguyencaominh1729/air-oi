import { lazy, Suspense } from 'react';
import {
  AlertCircle,
  Box,
  Loader2,
  RefreshCw,
  ScanFace,
  Swords,
} from 'lucide-react';
import type { AirQualityBundle } from '../types/airQuality';
import type { StoryChapterId } from '../lib/stageStory';
import type { LiveFeedResult } from '../lib/openMeteoLive';

const Stage3DScene = lazy(() =>
  import('./stage/Stage3DScene').then((m) => ({
    default: m.Stage3DScene,
  })),
);

const ArDcpOverlay = lazy(() =>
  import('./stage/ArDcpOverlay').then((m) => ({
    default: m.ArDcpOverlay,
  })),
);

const AirNinjaGame = lazy(() =>
  import('./stage/AirNinjaGame').then((m) => ({
    default: m.AirNinjaGame,
  })),
);

export type StageSceneId = 'storytelling' | 'ar-dcp' | 'air-ninja';

interface StageShowcaseProps {
  bundle: AirQualityBundle | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  scene: StageSceneId;
  onSelectScene: (scene: StageSceneId) => void;
  storyChapter: StoryChapterId;
  liveFeed: LiveFeedResult | null;
  liveLoading: boolean;
  onRefreshLive: () => void;
}

export function StageShowcase({
  bundle,
  loading,
  error,
  onRetry,
  scene,
  onSelectScene,
  storyChapter,
  liveFeed,
  liveLoading,
  onRefreshLive,
}: StageShowcaseProps) {
  const isOverlayOpen = scene !== 'storytelling';

  return (
    <div className="relative flex min-h-0 flex-1 w-full flex-col">
      {/* Dedicated slim Stage sub-bar (3D Storytelling · Webcam AR & DCP · Air Ninja) */}
      <div
        style={{
          paddingLeft: 'env(safe-area-inset-left, 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
        }}
        className="z-30 border-b border-white/[0.08] bg-[#0B0D0F]/92 backdrop-blur-xl"
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-2.5 py-1.5 sm:px-6 sm:py-2 lg:px-8 short-landscape:py-1">
          <div className="grid w-full grid-cols-3 items-center gap-1 rounded-full border border-white/[0.09] bg-white/[0.04] p-1 sm:inline-flex sm:w-auto">
            <button
              type="button"
              onClick={() => onSelectScene('storytelling')}
              aria-pressed={scene === 'storytelling'}
              className={`inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-0 sm:px-3.5 sm:text-xs short-landscape:min-h-[28px] short-landscape:py-0.5 ${
                scene === 'storytelling'
                  ? 'bg-[#38BDF8] text-[#0B0D0F]'
                  : 'text-neutral-300 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              <Box className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate sm:hidden">3D Map</span>
              <span className="hidden sm:inline">3D Storytelling</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectScene('ar-dcp')}
              aria-pressed={scene === 'ar-dcp'}
              className={`inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 sm:min-h-0 sm:px-3.5 sm:text-xs short-landscape:min-h-[28px] short-landscape:py-0.5 ${
                scene === 'ar-dcp'
                  ? 'bg-cyan-300 text-[#0B0D0F]'
                  : 'text-neutral-300 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              <ScanFace className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate sm:hidden">Webcam AR</span>
              <span className="hidden sm:inline">Webcam AR &amp; DCP Sky</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectScene('air-ninja')}
              aria-pressed={scene === 'air-ninja'}
              className={`inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] sm:min-h-0 sm:px-3.5 sm:text-xs short-landscape:min-h-[28px] short-landscape:py-0.5 ${
                scene === 'air-ninja'
                  ? 'bg-[#7EE0A3] text-[#0B0D0F]'
                  : 'text-neutral-300 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              <Swords className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate sm:hidden">Air Ninja</span>
              <span className="hidden sm:inline">Air Ninja (Chém bụi mịn)</span>
              <kbd
                className={`hidden rounded px-1 py-0.5 font-mono text-[10px] lg:inline ${
                  scene === 'air-ninja'
                    ? 'bg-[#0B0D0F]/15 text-[#0B0D0F]'
                    : 'border border-white/15 bg-[#0B0D0F]/60 text-neutral-400'
                }`}
              >
                G
              </kbd>
            </button>
          </div>

          <span className="hidden font-mono text-[11px] text-slate-400 lg:inline">
            {scene === 'storytelling'
              ? 'MODE 2A · 3D HOLOGRAM STORYTELLING & TIME-LAPSE 2022–2026'
              : scene === 'ar-dcp'
                ? 'MODE 2B · WEBCAM AR & DCP SKY ANALYZER (3D NỀN TẠM DỪNG)'
                : 'MODE 2C · AIR NINJA (CHÉM BỤI MỊN) 35S (3D NỀN TẠM DỪNG)'}
          </span>
        </div>
      </div>

      {/* Stage Viewport: Keeps Stage3DScene mounted & hard-suspended whenever AR or Air Ninja overlay opens */}
      <div className="relative min-h-0 flex-1 w-full overflow-hidden bg-canvas">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
            <span>Đang nạp dữ liệu 3.882 ngày cho sân khấu 3D...</span>
          </div>
        ) : error || !bundle ? (
          <div className="flex h-full items-center justify-center p-6">
            <div className="glass-panel flex max-w-md flex-col items-center gap-3 rounded-2xl p-6 text-center">
              <AlertCircle
                className="h-7 w-7 text-red-400"
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-slate-100">
                Không tải được dữ liệu cho sân khấu 3D
              </p>
              <p className="font-mono text-xs text-slate-400">{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-sky-500/20 px-4 py-2 text-xs font-semibold text-sky-200 ring-1 ring-sky-400/40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Thử lại
              </button>
            </div>
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
                <span>
                  Đang dựng sân khấu Hologram 3D &amp; Time-Lapse 2022–2026...
                </span>
              </div>
            }
          >
            <Stage3DScene
              bundle={bundle}
              initialChapter={storyChapter}
              suspended={isOverlayOpen}
            />
          </Suspense>
        )}

        {/* Webcam AR & DCP Sky Analyzer Overlay (unmounts on close / mode switch -> track.stop()) */}
        {scene === 'ar-dcp' && (
          <Suspense
            fallback={
              <div className="absolute inset-0 z-20 flex items-center justify-center gap-2 bg-slate-950/92 text-sm text-slate-300 backdrop-blur-md">
                <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
                <span>Đang nạp Webcam AR &amp; DCP Sky Analyzer...</span>
              </div>
            }
          >
            <ArDcpOverlay
              bundle={bundle}
              liveFeed={liveFeed}
              liveLoading={liveLoading}
              onRefreshLive={onRefreshLive}
              onClose={() => onSelectScene('storytelling')}
              onOpenAirNinja={() => onSelectScene('air-ninja')}
            />
          </Suspense>
        )}

        {/* 35s CV Mini-game "Air Ninja (Chém bụi mịn)" Overlay (unmounts on close / mode switch -> track.stop()) */}
        {scene === 'air-ninja' && (
          <Suspense
            fallback={
              <div className="absolute inset-0 z-20 flex items-center justify-center gap-2 bg-slate-950/92 text-sm text-slate-300 backdrop-blur-md">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Đang khởi tạo Air Ninja (Chém bụi mịn)...</span>
              </div>
            }
          >
            <AirNinjaGame
              bundle={bundle}
              onClose={() => onSelectScene('storytelling')}
              onOpenArDcp={() => onSelectScene('ar-dcp')}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}
