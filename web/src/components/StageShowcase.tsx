import { lazy, Suspense } from 'react';
import {
  AlertCircle,
  Box,
  Loader2,
  RefreshCw,
  ScanFace,
  Shield,
} from 'lucide-react';
import type { AirQualityBundle } from '../types/airQuality';
import type { StoryChapterId } from '../lib/stageStory';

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

const N95ShieldGame = lazy(() =>
  import('./stage/N95ShieldGame').then((m) => ({
    default: m.N95ShieldGame,
  })),
);

export type StageSceneId = 'storytelling' | 'ar-dcp' | 'n95';

interface StageShowcaseProps {
  bundle: AirQualityBundle | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  scene: StageSceneId;
  onSelectScene: (scene: StageSceneId) => void;
  storyChapter: StoryChapterId;
}

export function StageShowcase({
  bundle,
  loading,
  error,
  onRetry,
  scene,
  onSelectScene,
  storyChapter,
}: StageShowcaseProps) {
  const isOverlayOpen = scene !== 'storytelling';

  return (
    <div className="relative flex w-full flex-col">
      {/* Dedicated slim Stage sub-bar (3D Storytelling · Webcam AR & DCP · Khiên N95) */}
      <div className="z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1">
            <button
              type="button"
              onClick={() => onSelectScene('storytelling')}
              aria-pressed={scene === 'storytelling'}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                scene === 'storytelling'
                  ? 'bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/50'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
              <span>3D Storytelling</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectScene('ar-dcp')}
              aria-pressed={scene === 'ar-dcp'}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                scene === 'ar-dcp'
                  ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <ScanFace className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Webcam AR &amp; DCP Sky</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectScene('n95')}
              aria-pressed={scene === 'n95'}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                scene === 'n95'
                  ? 'bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-400/50'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chơi Khiên N95</span>
              <kbd className="hidden rounded border border-slate-700/80 bg-slate-950/80 px-1 py-0.5 font-mono text-[10px] text-slate-400 sm:inline">
                G
              </kbd>
            </button>
          </div>

          <span className="hidden font-mono text-[11px] text-slate-400 lg:inline">
            {scene === 'storytelling'
              ? 'MODE 2A · 3D HOLOGRAM STORYTELLING & AQI SONIFICATION'
              : scene === 'ar-dcp'
                ? 'MODE 2B · WEBCAM AR & DCP SKY ANALYZER (3D NỀN TẠM DỪNG)'
                : 'MODE 2C · MINI-GAME CV KHIÊN N95 30S (3D NỀN TẠM DỪNG)'}
          </span>
        </div>
      </div>

      {/* Stage Viewport: Keeps Stage3DScene mounted & hard-suspended whenever AR or N95 overlay opens */}
      <div className="relative h-[calc(100dvh-6.75rem)] min-h-[620px] w-full overflow-hidden bg-canvas">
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
                  Đang dựng sân khấu Hologram 3D &amp; AQI Sonification...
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
              onClose={() => onSelectScene('storytelling')}
              onOpenN95Game={() => onSelectScene('n95')}
            />
          </Suspense>
        )}

        {/* 30s CV Mini-game "Khiên N95" Overlay (unmounts on close / mode switch -> track.stop()) */}
        {scene === 'n95' && (
          <Suspense
            fallback={
              <div className="absolute inset-0 z-20 flex items-center justify-center gap-2 bg-slate-950/92 text-sm text-slate-300 backdrop-blur-md">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Đang khởi tạo Mini-game CV Khiên N95...</span>
              </div>
            }
          >
            <N95ShieldGame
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
