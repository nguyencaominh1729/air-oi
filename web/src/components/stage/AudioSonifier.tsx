import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Volume2, VolumeX, Waves } from 'lucide-react';
import type { AirQualityBundle } from '../../types/airQuality';
import {
  AqiSonifierEngine,
  computeAqiAudioProfile,
} from '../../lib/aqiAudio';
import { getAqiStyle } from '../../lib/aqiScale';
import { shouldIgnoreModeShortcut } from '../../lib/navigation';
import {
  buildAudioComparePresets,
  formatViNumber,
  type AudioComparePreset,
} from '../../lib/stageStory';

export interface AudioSonifierProps {
  bundle: AirQualityBundle;
  /** AQI synced from the currently active 3D story chapter */
  syncedAqi: number;
  /** Human-readable context of the synced chapter */
  syncedContext: string;
  /** Optional chapter identifier; changing it clears manual preset override */
  syncKey: string;
  /** Optional callback when user activates one of the 3 quick-compare presets */
  onPresetActivated?: (preset: AudioComparePreset) => void;
  /** Suspends background sonification & M shortcut while CV/Game overlay is open */
  suspended?: boolean;
}

export function AudioSonifier({
  bundle,
  syncedAqi,
  syncedContext,
  syncKey,
  onPresetActivated,
  suspended = false,
}: AudioSonifierProps) {
  const presets = useMemo(() => buildAudioComparePresets(bundle), [bundle]);
  const engineRef = useRef<AqiSonifierEngine | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [isAudioOn, setIsAudioOn] = useState(false);
  const [audioUnsupported, setAudioUnsupported] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState<
    AudioComparePreset['id'] | null
  >(null);
  const [statusMessage, setStatusMessage] = useState('');

  // Reset preset lock when user navigates to a different story chapter
  useEffect(() => {
    setSelectedPresetId(null);
  }, [syncKey]);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) ?? null,
    [presets, selectedPresetId],
  );

  const activeAqi = activePreset ? activePreset.aqi : syncedAqi;
  const activeContext = activePreset ? activePreset.label : syncedContext;
  const profile = useMemo(() => computeAqiAudioProfile(activeAqi), [activeAqi]);
  const aqiStyle = useMemo(() => getAqiStyle(activeAqi), [activeAqi]);

  const activeAqiRef = useRef(activeAqi);
  activeAqiRef.current = activeAqi;
  const isAudioOnRef = useRef(isAudioOn);
  isAudioOnRef.current = isAudioOn;
  const accentHexRef = useRef(aqiStyle.hex);
  accentHexRef.current = aqiStyle.hex;

  const getOrCreateEngine = useCallback((): AqiSonifierEngine => {
    if (!engineRef.current) {
      engineRef.current = new AqiSonifierEngine();
    }
    return engineRef.current;
  }, []);

  const toggleAudio = useCallback(async () => {
    const engine = getOrCreateEngine();
    if (isAudioOnRef.current) {
      await engine.muteAndSuspend();
      setIsAudioOn(false);
      setStatusMessage('Đã tắt âm thanh hóa AQI.');
      return;
    }

    const started = await engine.start(activeAqiRef.current);
    if (!started) {
      setAudioUnsupported(true);
      setStatusMessage('Trình duyệt không hỗ trợ Web Audio API.');
      return;
    }
    setAudioUnsupported(false);
    setIsAudioOn(true);
    setStatusMessage(
      `Đang phát âm thanh AQI ${formatViNumber(activeAqiRef.current, 1)}.`,
    );
  }, [getOrCreateEngine]);

  const handleSelectPreset = useCallback(
    async (preset: AudioComparePreset) => {
      setSelectedPresetId(preset.id);
      onPresetActivated?.(preset);
      const engine = getOrCreateEngine();
      if (isAudioOnRef.current) {
        engine.updateAqi(preset.aqi);
      } else {
        const started = await engine.start(preset.aqi);
        if (started) {
          setAudioUnsupported(false);
          setIsAudioOn(true);
        } else {
          setAudioUnsupported(true);
        }
      }
      setStatusMessage(`So sánh nhanh âm thanh: ${preset.label}.`);
    },
    [getOrCreateEngine, onPresetActivated],
  );

  // Morph live Web Audio synthesis smoothly whenever activeAqi changes
  useEffect(() => {
    if (isAudioOn && engineRef.current) {
      engineRef.current.updateAqi(activeAqi);
    }
  }, [activeAqi, isAudioOn]);

  // Auto-suspend background AQI drone whenever Webcam AR or N95 mini-game opens
  useEffect(() => {
    if (suspended && isAudioOnRef.current && engineRef.current) {
      void engineRef.current.muteAndSuspend();
      setIsAudioOn(false);
    }
  }, [suspended]);

  // Global keyboard shortcut: M to toggle mute/unmute (ignored when suspended or in dialogs)
  useEffect(() => {
    if (suspended) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        shouldIgnoreModeShortcut(event.target) ||
        document.querySelector('dialog[open]')
      ) {
        return;
      }

      if (event.key.toLowerCase() === 'm') {
        event.preventDefault();
        void toggleAudio();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [suspended, toggleAudio]);

  // Absolute AudioContext cleanup on unmount (#stage -> #lab or sub-scene change)
  useEffect(() => {
    return () => {
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
    };
  }, []);

  // Real-time AnalyserNode Waveform Canvas (auto-cancels RAF when muted or unmounted)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) {
      return;
    }

    const drawFrame = (dataArray: Uint8Array | null) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth || 280;
      const cssH = canvas.clientHeight || 54;
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx2d.save();
      ctx2d.scale(dpr, dpr);
      ctx2d.clearRect(0, 0, cssW, cssH);

      // Subtle telemetry grid
      const midY = cssH / 2;
      ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(0, midY);
      ctx2d.lineTo(cssW, midY);
      ctx2d.stroke();

      for (let gx = 32; gx < cssW; gx += 32) {
        ctx2d.strokeStyle = 'rgba(56, 189, 248, 0.07)';
        ctx2d.beginPath();
        ctx2d.moveTo(gx, 0);
        ctx2d.lineTo(gx, cssH);
        ctx2d.stroke();
      }

      const strokeHex = accentHexRef.current;

      if (!dataArray) {
        // Crisp muted standby waveform preview
        ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.38)';
        ctx2d.lineWidth = 1.5;
        ctx2d.setLineDash([4, 4]);
        ctx2d.beginPath();
        ctx2d.moveTo(6, midY);
        ctx2d.lineTo(cssW - 6, midY);
        ctx2d.stroke();
        ctx2d.restore();
        return;
      }

      // Glow pass
      ctx2d.strokeStyle = strokeHex;
      ctx2d.shadowColor = strokeHex;
      ctx2d.shadowBlur = 10;
      ctx2d.lineWidth = 2.1;
      ctx2d.beginPath();

      const sliceWidth = cssW / dataArray.length;
      for (let i = 0; i < dataArray.length; i++) {
        const normalized = (dataArray[i] - 128) / 128;
        const x = i * sliceWidth;
        const y = midY + normalized * (cssH * 0.44);
        if (i === 0) {
          ctx2d.moveTo(x, y);
        } else {
          ctx2d.lineTo(x, y);
        }
      }
      ctx2d.stroke();

      // Inner bright core line
      ctx2d.shadowBlur = 0;
      ctx2d.strokeStyle = 'rgba(248, 250, 252, 0.72)';
      ctx2d.lineWidth = 0.9;
      ctx2d.stroke();

      ctx2d.restore();
    };

    if (!isAudioOn) {
      drawFrame(null);
      return;
    }

    let rafId = 0;
    let timeDomainData: Uint8Array<ArrayBuffer> | null = null;

    const tick = () => {
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden) {
        return;
      }
      const analyser = engineRef.current?.getAnalyser() ?? null;
      if (!analyser) {
        drawFrame(null);
        return;
      }
      if (!timeDomainData || timeDomainData.length !== analyser.fftSize) {
        timeDomainData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      }
      analyser.getByteTimeDomainData(timeDomainData);
      drawFrame(timeDomainData);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isAudioOn, aqiStyle.hex]);

  return (
    <section
      aria-label="Âm thanh hóa chất lượng không khí AQI"
      className="glass-panel pointer-events-auto w-full max-w-[312px] overflow-hidden rounded-2xl p-3 2xl:max-w-[360px] 2xl:p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/90"
            style={{
              boxShadow: isAudioOn
                ? `0 0 18px -4px ${aqiStyle.glowRgba}`
                : undefined,
            }}
          >
            <Waves
              className="h-3.5 w-3.5"
              style={{ color: isAudioOn ? aqiStyle.hex : '#94a3b8' }}
              aria-hidden="true"
            />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-xs font-bold tracking-tight text-slate-100">
                AQI Sonification
              </h3>
              <span
                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${aqiStyle.badgeClass}`}
              >
                {formatViNumber(activeAqi, 1)}
              </span>
            </div>
            <p className="truncate font-mono text-[10px] text-slate-400">
              {activeContext}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void toggleAudio()}
          aria-pressed={isAudioOn}
          title="Bật/tắt âm thanh hóa AQI (Phím M)"
          className={`inline-flex min-h-8 min-w-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
            isAudioOn
              ? 'border-sky-400/60 bg-sky-500/25 text-sky-100'
              : 'border-slate-700/80 bg-slate-900/90 text-slate-200 hover:border-slate-500 hover:text-white'
          }`}
        >
          {isAudioOn ? (
            <Volume2 className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
          ) : (
            <VolumeX className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          )}
          <span>{isAudioOn ? 'Đang phát' : 'Bật âm'}</span>
          <kbd className="rounded border border-slate-600/80 bg-slate-950/80 px-1 py-0.5 font-mono text-[9px] text-slate-300">
            M
          </kbd>
        </button>
      </div>

      {/* Live Web Audio AnalyserNode Waveform */}
      <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-800/90 bg-slate-950/85 p-2">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Biểu đồ sóng âm AQI ${formatViNumber(activeAqi, 1)}: ${profile.labelVi}`}
          className="block h-[42px] w-full 2xl:h-[52px]"
        />
        <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-1.5 text-[10px]">
          <span
            className="inline-flex items-center gap-1 font-medium"
            style={{ color: isAudioOn ? aqiStyle.hex : '#94a3b8' }}
          >
            <Activity className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{profile.labelVi}</span>
          </span>
          <span className="shrink-0 font-mono text-slate-400 tabular-nums">
            {Math.round(profile.baseFreqHz)} Hz
            {profile.detuneCents > 0
              ? ` · ±${Math.round(profile.detuneCents)}¢`
              : ' · 0¢'}
          </span>
        </div>
      </div>

      {audioUnsupported && (
        <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
          Trình duyệt hiện tại không hỗ trợ Web Audio API.
        </p>
      )}

      {/* 3 Quick-Compare Acoustic Buttons */}
      <div className="mt-2.5">
        <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium text-slate-400">
          <span>So sánh nhanh 3 ngưỡng âm thanh</span>
          {selectedPresetId && (
            <button
              type="button"
              onClick={() => setSelectedPresetId(null)}
              className="cursor-pointer font-mono text-sky-300 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              Theo chương
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Nút so sánh nhanh 3 mức AQI"
          className="grid grid-cols-3 gap-1.5"
        >
          {presets.map((preset) => {
            const pStyle = getAqiStyle(preset.aqi);
            const active = selectedPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => void handleSelectPreset(preset)}
                aria-pressed={active}
                title={preset.detail}
                className={`flex min-h-11 cursor-pointer flex-col items-start justify-between rounded-xl border px-2 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                  active
                    ? 'border-sky-400/70 bg-sky-500/20 text-white'
                    : 'border-slate-800/90 bg-slate-950/70 text-slate-300 hover:border-slate-600 hover:bg-slate-900/90'
                }`}
              >
                <span className="flex w-full items-center gap-1 text-[10px] font-semibold leading-tight text-slate-200">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: pStyle.hex }}
                    aria-hidden="true"
                  />
                  <span>{preset.shortLabel}</span>
                </span>
                <span
                  className="font-mono text-xs font-bold tabular-nums"
                  style={{ color: pStyle.hex }}
                >
                  {preset.displayAqi}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </p>
    </section>
  );
}
