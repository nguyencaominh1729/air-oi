import { lazy, Suspense } from 'react';
import { AlertCircle, Box, Loader2, RefreshCw, Shield } from 'lucide-react';
import type { AirQualityBundle } from '../types/airQuality';
import type { StoryChapterId } from '../lib/stageStory';

const Stage3DScene = lazy(() =>
  import('./stage/Stage3DScene').then((m) => ({
    default: m.Stage3DScene,
  })),
);

const N95ShieldGame = lazy(() =>
  import('./three/N95ShieldGame').then((m) => ({
    default: m.N95ShieldGame,
  })),
);

export type StageSceneId = 'storytelling' | 'n95';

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
  return (
    <div className="relative flex w-full flex-col">
      {/* Dedicated slim Stage sub-bar (prevents HUD overlap on all screen widths) */}
      <div className="z-20 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1">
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
            </button>
          </div>

          <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
            {scene === 'storytelling'
              ? 'MODE 2A · 3D HOLOGRAM STORYTELLING & AQI SONIFICATION'
              : 'MODE 2B · THREE.JS WEBGL · MÔ PHỎNG PHÒNG HỘ BỤI MỊN PM2.5'}
          </span>
        </div>
      </div>

      {scene === 'n95' ? (
        <Suspense
          fallback={
            <div className="flex h-[calc(100dvh-6.75rem)] items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span>Đang khởi tạo đấu trường 3D Khiên N95...</span>
            </div>
          }
        >
          <N95ShieldGame />
        </Suspense>
      ) : loading ? (
        <div className="flex h-[calc(100dvh-6.75rem)] items-center justify-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
          <span>Đang nạp dữ liệu 3.882 ngày cho sân khấu 3D...</span>
        </div>
      ) : error || !bundle ? (
        <div className="flex h-[calc(100dvh-6.75rem)] items-center justify-center p-6">
          <div className="glass-panel flex max-w-md flex-col items-center gap-3 rounded-2xl p-6 text-center">
            <AlertCircle className="h-7 w-7 text-red-400" aria-hidden="true" />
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
            <div className="flex h-[calc(100dvh-6.75rem)] items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
              <span>Đang dựng sân khấu Hologram 3D &amp; AQI Sonification...</span>
            </div>
          }
        >
          <Stage3DScene bundle={bundle} initialChapter={storyChapter} />
        </Suspense>
      )}
    </div>
  );
}
