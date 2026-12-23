import { useCallback, useEffect, useState } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { DataLabView } from './components/DataLabView';
import { Navbar } from './components/Navbar';
import { StageShowcase, type StageSceneId } from './components/StageShowcase';
import type { StoryChapterId } from './lib/stageStory';
import { loadAirQualityBundle } from './lib/dataLoader';
import { useLiveAirQuality } from './hooks/useLiveAirQuality';
import {
  modeToHash,
  parseModeFromHash,
  shouldIgnoreModeShortcut,
  type AppMode,
  type QuickJumpCommand,
} from './lib/navigation';
import type { AirQualityBundle } from './types/airQuality';

export function App() {
  const [mode, setMode] = useState<AppMode>(() =>
    parseModeFromHash(window.location.hash),
  );
  const [stageScene, setStageScene] = useState<StageSceneId>('storytelling');
  const [storyChapter, setStoryChapter] = useState<StoryChapterId>('overview');
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [activeCommand, setActiveCommand] = useState<QuickJumpCommand | null>(
    null,
  );
  const [commandSeq, setCommandSeq] = useState(0);
  const [bundle, setBundle] = useState<AirQualityBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Shared real-time Open-Meteo feed synced across Overview, LIVE Card, and Webcam AR
  const { liveFeed, liveLoading, refreshLive, setOfflinePreview } =
    useLiveAirQuality(bundle);

  const selectMode = useCallback((nextMode: AppMode) => {
    setMode(nextMode);
    if (nextMode === 'lab') {
      setStageScene('storytelling');
    } else if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    const targetHash = modeToHash(nextMode);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  const handleOpenStageScene = useCallback(
    (nextScene: StageSceneId, nextChapter: StoryChapterId = 'overview') => {
      setStageScene(nextScene);
      if (nextScene === 'storytelling') {
        setStoryChapter(nextChapter);
      }
      selectMode('stage');
    },
    [selectMode],
  );

  // Synchronize URL hash on mount & browser Back/Forward navigation
  useEffect(() => {
    const initialMode = parseModeFromHash(window.location.hash);
    const canonicalHash = modeToHash(initialMode);
    if (window.location.hash !== canonicalHash) {
      window.history.replaceState(null, '', canonicalHash);
    }

    const handleHashChange = () => {
      const nextMode = parseModeFromHash(window.location.hash);
      setMode(nextMode);
      if (nextMode === 'lab') {
        setStageScene('storytelling');
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Load main air quality bundle once (cached); rf_model.json remains lazy-loaded
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    loadAirQualityBundle()
      .then((data) => {
        if (!cancelled) {
          setBundle(data);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reloadNonce]);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K, 1 (#lab), 2 (#stage), G (Air Ninja — Chém bụi mịn)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsPaletteOpen((prev) => !prev);
        return;
      }

      if (
        isPaletteOpen ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        shouldIgnoreModeShortcut(event.target)
      ) {
        return;
      }

      if (event.key === '1') {
        event.preventDefault();
        selectMode('lab');
      } else if (event.key === '2') {
        event.preventDefault();
        selectMode('stage');
      } else if (event.key.toLowerCase() === 'g') {
        event.preventDefault();
        handleOpenStageScene('air-ninja');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleOpenStageScene, isPaletteOpen, selectMode]);

  const handleSelectCommand = useCallback(
    (command: QuickJumpCommand) => {
      setActiveCommand(command);
      setCommandSeq((seq) => seq + 1);
      if (command.mode === 'stage') {
        if (command.id === 'air-ninja') {
          handleOpenStageScene('air-ninja');
        } else {
          handleOpenStageScene('storytelling', 'overview');
        }
      } else {
        selectMode('lab');
      }
    },
    [handleOpenStageScene, selectMode],
  );

  return (
    <div
      className={
        mode === 'stage'
          ? 'flex h-dvh flex-col overflow-hidden'
          : 'flex min-h-dvh flex-col'
      }
    >
      <Navbar
        mode={mode}
        onSelectMode={selectMode}
        onOpenPalette={() => setIsPaletteOpen(true)}
      />

      <main
        className={
          mode === 'stage' ? 'flex min-h-0 flex-1 flex-col' : 'flex-1'
        }
      >
        {mode === 'lab' ? (
          <DataLabView
            bundle={bundle}
            loading={loading}
            error={error}
            onRetry={() => setReloadNonce((n) => n + 1)}
            activeCommand={activeCommand}
            commandSeq={commandSeq}
            onClearCommand={() => setActiveCommand(null)}
            onOpenStageScene={handleOpenStageScene}
            liveFeed={liveFeed}
            liveLoading={liveLoading}
            onRefreshLive={() => void refreshLive()}
            onOfflinePreview={setOfflinePreview}
          />
        ) : (
          <StageShowcase
            bundle={bundle}
            loading={loading}
            error={error}
            onRetry={() => setReloadNonce((n) => n + 1)}
            scene={stageScene}
            onSelectScene={setStageScene}
            storyChapter={storyChapter}
            liveFeed={liveFeed}
            liveLoading={liveLoading}
            onRefreshLive={() => void refreshLive()}
          />
        )}
      </main>

      {mode === 'lab' && (
        <footer className="relative z-10 hidden border-t border-white/[0.08] bg-[#0B0D0F]/85 backdrop-blur-md md:block">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-neutral-400 sm:px-6 lg:px-8">
            <span>
              Air-ơi · Nền tảng 3D Giám sát, Phân tích &amp; Học máy Chất lượng
              Không khí Việt Nam (Three.js + Random Forest)
            </span>
            <span className="hidden font-mono text-[11px] text-neutral-500 lg:inline">
              Phím tắt: 1 (#lab) · 2 (#stage) · G (Air Ninja) · Ctrl+K (Bảng
              lệnh)
            </span>
          </div>
        </footer>
      )}

      <CommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
        onSelectCommand={handleSelectCommand}
      />
    </div>
  );
}

export default App;
