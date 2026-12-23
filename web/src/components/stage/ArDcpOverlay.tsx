import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  CloudSun,
  Eye,
  Flame,
  Image as ImageIcon,
  Loader2,
  Radio,
  RefreshCw,
  ScanFace,
  ShieldAlert,
  Sparkles,
  Swords,
  Upload,
  X,
} from 'lucide-react';
import { useVisionPipeline } from '../../hooks/useVisionPipeline';
import {
  analyzeDarkChannelPrior,
  buildArPresets,
  buildLiveArPreset,
  buildSkySampleAssets,
  N95_PM25_ALERT_THRESHOLD,
  type ArPresetId,
  type DcpAnalysisResult,
  type SkySampleAsset,
} from '../../lib/dcpAnalyzer';
import {
  extractOfflineFallbackSnapshots,
  type LiveFeedResult,
} from '../../lib/openMeteoLive';
import { formatViNumber } from '../../lib/stageStory';
import type { AirQualityBundle, CityId } from '../../types/airQuality';

export type ArDcpTab = 'ar' | 'dcp';

export interface ArDcpOverlayProps {
  bundle: AirQualityBundle | null;
  initialTab?: ArDcpTab;
  onClose: () => void;
  onOpenAirNinja?: () => void;
  liveFeed?: LiveFeedResult | null;
  liveLoading?: boolean;
  onRefreshLive?: () => void;
}

interface ArParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
}

const DCP_WORK_W = 240;
const DCP_WORK_H = 180;
const MAX_AR_PARTICLES = 360;

function createArParticles(): ArParticle[] {
  return Array.from({ length: MAX_AR_PARTICLES }, () => ({
    x: Math.random(),
    y: Math.random(),
    vx: (Math.random() - 0.5) * 0.08,
    vy: -0.02 - Math.random() * 0.06,
    size: 1.5 + Math.random() * 3.8,
    alpha: 0.35 + Math.random() * 0.65,
    phase: Math.random() * Math.PI * 2,
  }));
}

function drawReticleCorner(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dx: number,
  dy: number,
  len: number,
) {
  ctx.beginPath();
  ctx.moveTo(x, y + dy * len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + dx * len, y);
  ctx.stroke();
}

export function ArDcpOverlay({
  bundle,
  initialTab = 'ar',
  onClose,
  onOpenAirNinja,
  liveFeed,
  liveLoading = false,
  onRefreshLive,
}: ArDcpOverlayProps) {
  const datasetPresets = useMemo(() => buildArPresets(bundle), [bundle]);
  const skySamples = useMemo(() => buildSkySampleAssets(), []);

  const [activeTab, setActiveTab] = useState<ArDcpTab>(initialTab);
  const [presetId, setPresetId] = useState<ArPresetId>('live-now');
  const [liveCity, setLiveCity] = useState<CityId>('Hanoi');
  const [cameraWanted, setCameraWanted] = useState(true);
  const [dcpWebcamWanted, setDcpWebcamWanted] = useState(false);

  const liveSnapshot = useMemo(() => {
    const snapshots =
      liveFeed?.snapshots ??
      (bundle ? extractOfflineFallbackSnapshots(bundle) : []);
    return snapshots.find((s) => s.city === liveCity) ?? snapshots[0] ?? null;
  }, [liveFeed, bundle, liveCity]);

  const livePreset = useMemo(
    () => (liveSnapshot ? buildLiveArPreset(liveSnapshot) : null),
    [liveSnapshot],
  );

  const presets = useMemo(
    () => (livePreset ? [livePreset, ...datasetPresets] : datasetPresets),
    [livePreset, datasetPresets],
  );

  // DCP state
  const [dcpSourceType, setDcpSourceType] = useState<
    'sample' | 'upload' | 'webcam'
  >('sample');
  const [selectedSampleId, setSelectedSampleId] =
    useState<SkySampleAsset['id']>('clear-hcm');
  const [dcpSourceLabel, setDcpSourceLabel] = useState(
    'Trời trong · TP.HCM (Ảnh mẫu nạp sẵn)',
  );
  const [dcpPreviewUrl, setDcpPreviewUrl] = useState<string>(
    () => skySamples[0]?.url ?? '',
  );
  const [dcpResult, setDcpResult] = useState<DcpAnalysisResult | null>(null);
  const [dcpAnalyzing, setDcpAnalyzing] = useState(false);
  const [dcpError, setDcpError] = useState<string | null>(null);

  // Live telemetry HUD readout (updated at ~4Hz so React stays ultra-light)
  const [hudTelemetry, setHudTelemetry] = useState({
    hasFace: false,
    hasHand: false,
    handCovering: false,
    inferFps: 0,
    renderFps: 60,
  });

  const arCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dcpHeatmapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dcpPreviewVideoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadedUrlRef = useRef<string | null>(null);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === presetId) ?? presets[0],
    [presets, presetId],
  );
  const activePresetRef = useRef(activePreset);
  activePresetRef.current = activePreset;

  const pipelineEnabled =
    (activeTab === 'ar' && cameraWanted) ||
    (activeTab === 'dcp' && dcpSourceType === 'webcam' && dcpWebcamWanted);

  const vision = useVisionPipeline({
    enabled: pipelineEnabled,
    enableLandmarkers: activeTab === 'ar',
  });

  // Escape closes overlay cleanly (unless CommandPalette <dialog open> is open)
  const stopCamera = vision.stopCamera;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, stopCamera]);

  // Clean up any blob URL created for local uploads
  useEffect(() => {
    return () => {
      if (uploadedUrlRef.current) {
        URL.revokeObjectURL(uploadedUrlRef.current);
        uploadedUrlRef.current = null;
      }
    };
  }, []);

  // Paint DCP heatmap whenever dcpResult updates
  useEffect(() => {
    const canvas = dcpHeatmapCanvasRef.current;
    if (!canvas || !dcpResult || dcpResult.heatmapRgba.length === 0) return;
    canvas.width = dcpResult.width;
    canvas.height = dcpResult.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const imgData = new ImageData(
      new Uint8ClampedArray(dcpResult.heatmapRgba),
      dcpResult.width,
      dcpResult.height,
    );
    ctx.putImageData(imgData, 0, 0);
  }, [dcpResult]);

  // Run DCP algorithm on an HTMLImageElement or ImageData
  const runDcpOnImageData = useCallback(
    (imgData: ImageData, label: string, previewDataUrl?: string) => {
      setDcpAnalyzing(true);
      setDcpError(null);
      try {
        const result = analyzeDarkChannelPrior(
          imgData.data,
          imgData.width,
          imgData.height,
          { bundle },
        );
        setDcpResult(result);
        setDcpSourceLabel(label);
        if (previewDataUrl) {
          setDcpPreviewUrl(previewDataUrl);
        }
      } catch (err: unknown) {
        setDcpError(
          err instanceof Error
            ? err.message
            : 'Không thể chạy thuật toán Dark Channel Prior trên ảnh này.',
        );
      } finally {
        setDcpAnalyzing(false);
      }
    },
    [bundle],
  );

  const runDcpOnImageUrl = useCallback(
    (url: string, label: string) => {
      setDcpAnalyzing(true);
      setDcpError(null);
      setDcpPreviewUrl(url);
      setDcpSourceLabel(label);

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = DCP_WORK_W;
        canvas.height = DCP_WORK_H;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          setDcpError('Trình duyệt không hỗ trợ Canvas 2D cho DCP.');
          setDcpAnalyzing(false);
          return;
        }
        ctx.drawImage(img, 0, 0, DCP_WORK_W, DCP_WORK_H);
        const imgData = ctx.getImageData(0, 0, DCP_WORK_W, DCP_WORK_H);
        runDcpOnImageData(imgData, label);
      };
      img.onerror = () => {
        setDcpError(
          'Không nạp được ảnh bầu trời để phân tích DCP. Vui lòng thử lại hoặc tải ảnh từ máy.',
        );
        setDcpAnalyzing(false);
      };
      img.src = url;
    },
    [runDcpOnImageData],
  );

  // Auto-analyze the first preloaded sample as soon as the DCP tab opens (works offline in lecture hall)
  useEffect(() => {
    if (activeTab === 'dcp' && !dcpResult && skySamples[0]) {
      runDcpOnImageUrl(
        skySamples[0].url,
        `${skySamples[0].titleVi} (Ảnh mẫu nạp sẵn)`,
      );
    }
  }, [activeTab, dcpResult, runDcpOnImageUrl, skySamples]);

  const handleSelectSample = (sample: SkySampleAsset) => {
    setDcpSourceType('sample');
    setDcpWebcamWanted(false);
    setSelectedSampleId(sample.id);
    runDcpOnImageUrl(sample.url, `${sample.titleVi} (Ảnh mẫu nạp sẵn)`);
  };

  const handleFileUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (uploadedUrlRef.current) {
      URL.revokeObjectURL(uploadedUrlRef.current);
    }
    const blobUrl = URL.createObjectURL(file);
    uploadedUrlRef.current = blobUrl;
    setDcpSourceType('upload');
    setDcpWebcamWanted(false);
    runDcpOnImageUrl(blobUrl, `Ảnh tải lên: ${file.name}`);
    event.target.value = '';
  };

  const handleCaptureWebcamForDcp = () => {
    const imgData = vision.captureFrameImageData(DCP_WORK_W, DCP_WORK_H);
    if (!imgData) {
      setDcpError(
        'Webcam chưa sẵn sàng để chụp. Vui lòng bật camera hoặc chọn ảnh mẫu bầu trời.',
      );
      return;
    }
    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = 640;
    previewCanvas.height = 480;
    const pCtx = previewCanvas.getContext('2d');
    const vid = vision.videoRef.current;
    let previewUrl: string | undefined;
    if (pCtx && vid && vid.readyState >= 2) {
      pCtx.drawImage(vid, 0, 0, 640, 480);
      previewUrl = previewCanvas.toDataURL('image/jpeg', 0.85);
    }
    runDcpOnImageData(imgData, 'Ảnh chụp trực tiếp từ Webcam', previewUrl);
  };

  // Live preview mirror inside DCP Webcam sub-source
  useEffect(() => {
    if (activeTab !== 'dcp' || dcpSourceType !== 'webcam' || !dcpWebcamWanted) {
      return;
    }
    let raf = 0;
    const drawMiniPreview = () => {
      raf = window.requestAnimationFrame(drawMiniPreview);
      const canvas = dcpPreviewVideoCanvasRef.current;
      const vid = vision.videoRef.current;
      if (!canvas || !vid || vid.readyState < 2 || vid.videoWidth === 0) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    };
    raf = window.requestAnimationFrame(drawMiniPreview);
    return () => window.cancelAnimationFrame(raf);
  }, [activeTab, dcpSourceType, dcpWebcamWanted, vision.videoRef]);

  // Dedicated 60 FPS Webcam AR draw loop (decoupled from 25 FPS MediaPipe inference)
  useEffect(() => {
    if (activeTab !== 'ar') return;
    const canvas = arCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const particles = createArParticles();
    let rafId = 0;
    let lastTime = performance.now();
    let fpsCounter = 0;
    let fpsWindowStart = lastTime;
    let currentRenderFps = 60;
    let lastHudSync = 0;

    // Smoothly interpolated fog parameters across presets
    let curFogR = activePresetRef.current.fogRgb[0];
    let curFogG = activePresetRef.current.fogRgb[1];
    let curFogB = activePresetRef.current.fogRgb[2];
    let curFogAlpha = activePresetRef.current.fogOpacity;

    const renderFrame = (now: number) => {
      rafId = window.requestAnimationFrame(renderFrame);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const elapsed = now / 1000;

      // Sync canvas backing size with layout rect (capped at DPR 1.5 for rock-solid 60 FPS)
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const targetW = Math.max(320, Math.round(rect.width * dpr));
      const targetH = Math.max(240, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      const preset = activePresetRef.current;
      const telemetry = vision.telemetryRef.current;

      // Smoothly lerp atmospheric veil color/opacity
      curFogR += (preset.fogRgb[0] - curFogR) * 0.08;
      curFogG += (preset.fogRgb[1] - curFogG) * 0.08;
      curFogB += (preset.fogRgb[2] - curFogB) * 0.08;
      curFogAlpha += (preset.fogOpacity - curFogAlpha) * 0.08;

      // 1. Background: live mirrored webcam OR simulated atmospheric stage when no camera
      const vid = vision.videoRef.current;
      const hasLiveVideo =
        Boolean(vid) &&
        vid!.readyState >= 2 &&
        vid!.videoWidth > 0 &&
        vid!.srcObject !== null;

      if (hasLiveVideo && vid) {
        // Object-fit: cover mirrored video drawing
        const vidAspect = vid.videoWidth / vid.videoHeight;
        const canAspect = w / h;
        let sx = 0;
        let sy = 0;
        let sw = vid.videoWidth;
        let sh = vid.videoHeight;
        if (vidAspect > canAspect) {
          sw = vid.videoHeight * canAspect;
          sx = (vid.videoWidth - sw) * 0.5;
        } else {
          sh = vid.videoWidth / canAspect;
          sy = (vid.videoHeight - sh) * 0.5;
        }
        ctx.save();
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, w, h);
        ctx.restore();
      } else {
        const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
        bgGrad.addColorStop(0, '#071022');
        bgGrad.addColorStop(1, '#0d1a33');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        // Subtle tactical HUD grid + silhouette outline when camera is off/unavailable
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.lineWidth = 1;
        const step = Math.round(44 * dpr);
        for (let gx = 0; gx < w; gx += step) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, h);
          ctx.stroke();
        }
        for (let gy = 0; gy < h; gy += step) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(w, gy);
          ctx.stroke();
        }
      }

      // 2. Atmospheric Fog / Smog Veil Layer
      const fogGrad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.42,
        w * 0.12,
        w * 0.5,
        h * 0.5,
        w * 0.72,
      );
      fogGrad.addColorStop(
        0,
        `rgba(${Math.round(curFogR)}, ${Math.round(curFogG)}, ${Math.round(curFogB)}, ${(curFogAlpha * 0.65).toFixed(3)})`,
      );
      fogGrad.addColorStop(
        1,
        `rgba(${Math.round(curFogR)}, ${Math.round(curFogG)}, ${Math.round(curFogB)}, ${Math.min(0.82, curFogAlpha * 1.25).toFixed(3)})`,
      );
      ctx.fillStyle = fogGrad;
      ctx.fillRect(0, 0, w, h);

      // Drifting volumetric haze bands
      ctx.save();
      for (let b = 0; b < 3; b++) {
        const bx = ((elapsed * (0.04 + b * 0.018) + b * 0.37) % 1.4 - 0.2) * w;
        const by = (0.28 + b * 0.24) * h;
        const br = w * (0.28 + b * 0.08);
        const cloud = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        cloud.addColorStop(
          0,
          `rgba(${Math.round(curFogR)}, ${Math.round(curFogG)}, ${Math.round(curFogB)}, ${(curFogAlpha * 0.48).toFixed(3)})`,
        );
        cloud.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = cloud;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();

      // 3. NO2 Spectrum Ribbons (active on HCM NO2 31.88 preset)
      if (preset.mode === 'no2-spectrum') {
        ctx.save();
        for (let i = 0; i < 6; i++) {
          const yBase = h * (0.18 + i * 0.14);
          ctx.beginPath();
          for (let x = 0; x <= w; x += 24) {
            const wave =
              Math.sin(x * 0.009 + elapsed * (2.2 + i * 0.3) + i) * 18 * dpr;
            if (x === 0) ctx.moveTo(x, yBase + wave);
            else ctx.lineTo(x, yBase + wave);
          }
          ctx.strokeStyle =
            i % 2 === 0
              ? 'rgba(251, 146, 60, 0.34)'
              : 'rgba(239, 68, 68, 0.26)';
          ctx.lineWidth = (3 + (i % 3) * 2) * dpr;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4. PM2.5 Particulate Swarm / NO2 Aerosol Motes
      const activeCount = Math.min(preset.particleCount, particles.length);
      ctx.save();
      for (let i = 0; i < activeCount; i++) {
        const p = particles[i];
        p.x +=
          (p.vx * preset.turbulence +
            Math.sin(elapsed * 1.4 + p.phase) * 0.015 * preset.turbulence) *
          dt;
        p.y += p.vy * (0.6 + preset.turbulence * 0.85) * dt;

        if (p.y < -0.04) {
          p.y = 1.04;
          p.x = Math.random();
        }
        if (p.x < -0.04) p.x = 1.04;
        if (p.x > 1.04) p.x = -0.04;

        const px = p.x * w;
        const py = p.y * h;
        const rad = p.size * dpr * (preset.id === 'haiphong-peak' ? 1.25 : 1);

        ctx.globalAlpha = p.alpha * (preset.id === 'hcm-avg' ? 0.55 : 0.82);
        ctx.fillStyle = i % 3 === 0 ? preset.secondaryHex : preset.particleHex;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 5. Nose-Mouth Targeting Reticle + Auto N95 Warning when PM2.5 > 35
      const zone = telemetry.noseMouthZone;
      const reticleCx = zone ? zone.centerX * w : w * 0.5;
      const reticleCy = zone ? zone.centerY * h : h * 0.52;
      const boxW = zone ? zone.width * w : w * 0.24;
      const boxH = zone ? zone.height * h : h * 0.22;
      const left = reticleCx - boxW * 0.5;
      const top = reticleCy - boxH * 0.5;
      const cornerLen = Math.max(12 * dpr, Math.min(boxW, boxH) * 0.28);

      const pulse = 0.55 + 0.45 * Math.sin(elapsed * 6.5);
      const isAlert = preset.needsN95;
      const isCovered = telemetry.handCoveringNoseMouth;

      const reticleColor = isCovered
        ? '#22d3ee'
        : isAlert
          ? preset.id === 'haiphong-peak'
            ? '#e879f9'
            : '#f97316'
          : preset.mode === 'no2-spectrum'
            ? '#fb923c'
            : '#34d399';

      ctx.save();
      // Soft biometric fill inside nose-mouth zone
      ctx.fillStyle = isCovered
        ? 'rgba(34, 211, 238, 0.16)'
        : isAlert
          ? `rgba(239, 68, 68, ${(0.1 + pulse * 0.12).toFixed(3)})`
          : 'rgba(52, 211, 153, 0.08)';
      ctx.fillRect(left, top, boxW, boxH);

      // Corner targeting brackets
      ctx.strokeStyle = reticleColor;
      ctx.lineWidth = (isAlert ? 3 : 2.2) * dpr;
      drawReticleCorner(ctx, left, top, 1, 1, cornerLen);
      drawReticleCorner(ctx, left + boxW, top, -1, 1, cornerLen);
      drawReticleCorner(ctx, left, top + boxH, 1, -1, cornerLen);
      drawReticleCorner(ctx, left + boxW, top + boxH, -1, -1, cornerLen);

      // Center nose-mouth dashed crosshair
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      ctx.moveTo(reticleCx - boxW * 0.32, reticleCy);
      ctx.lineTo(reticleCx + boxW * 0.32, reticleCy);
      ctx.moveTo(reticleCx, reticleCy - boxH * 0.32);
      ctx.lineTo(reticleCx, reticleCy + boxH * 0.32);
      ctx.stroke();
      ctx.setLineDash([]);

      // Reticle top telemetry tag
      const tagText = zone
        ? 'KHUNG NGẮM MŨI–MIỆNG · FACE LOCK'
        : hasLiveVideo
          ? 'ĐANG QUÉT KHUÔN MẶT...'
          : 'KHUNG MÔ PHỎNG VÙNG HÔ HẤP';
      ctx.font = `600 ${Math.round(10.5 * dpr)}px "JetBrains Mono", monospace`;
      const tagWidth = ctx.measureText(tagText).width + 18 * dpr;
      const tagX = Math.max(
        10 * dpr,
        Math.min(w - tagWidth - 10 * dpr, reticleCx - tagWidth * 0.5),
      );
      const tagY = Math.max(14 * dpr, top - 28 * dpr);

      ctx.fillStyle = 'rgba(2, 6, 23, 0.84)';
      ctx.strokeStyle = reticleColor;
      ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      ctx.roundRect(tagX, tagY, tagWidth, 22 * dpr, 6 * dpr);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = reticleColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tagText, tagX + tagWidth * 0.5, tagY + 11 * dpr);

      // Reticle bottom auto-warning banner (triggers whenever PM2.5 > 35 µg/m³)
      const alertText = isCovered
        ? '✓ ĐÃ CHE MŨI–MIỆNG · BẢO VỆ HÔ HẤP N95'
        : isAlert
          ? `⚠ PM2.5 ${formatViNumber(preset.pm25, 2)} > ${N95_PM25_ALERT_THRESHOLD} · ĐEO KHẨU TRANG N95!`
          : preset.mode === 'no2-spectrum'
            ? `NO₂ ${formatViNumber(preset.no2, 2)} µg/m³ · QUANG PHỔ KHÍ GIAO THÔNG`
            : `PM2.5 ${formatViNumber(preset.pm25, 2)} ≤ 35 µg/m³ · NGƯỠNG CHẤP NHẬN`;

      ctx.font = `700 ${Math.round(11.5 * dpr)}px "Be Vietnam Pro", sans-serif`;
      const alertW = ctx.measureText(alertText).width + 24 * dpr;
      const alertX = Math.max(
        10 * dpr,
        Math.min(w - alertW - 10 * dpr, reticleCx - alertW * 0.5),
      );
      const alertY = Math.min(h - 36 * dpr, top + boxH + 10 * dpr);

      ctx.fillStyle = isCovered
        ? 'rgba(8, 51, 68, 0.92)'
        : isAlert
          ? preset.id === 'haiphong-peak'
            ? 'rgba(88, 28, 135, 0.92)'
            : 'rgba(154, 52, 18, 0.92)'
          : 'rgba(6, 78, 59, 0.88)';
      ctx.strokeStyle = reticleColor;
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.roundRect(alertX, alertY, alertW, 28 * dpr, 8 * dpr);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.fillText(alertText, alertX + alertW * 0.5, alertY + 14 * dpr);

      // Draw hand center beacon if HandLandmarker tracks hands
      for (const hp of telemetry.handPoints) {
        ctx.beginPath();
        ctx.arc(hp.x * w, hp.y * h, 9 * dpr, 0, Math.PI * 2);
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2 * dpr;
        ctx.stroke();
      }
      ctx.restore();

      // Render FPS measurement + throttled 4Hz HUD state sync
      fpsCounter++;
      if (now - fpsWindowStart >= 1000) {
        currentRenderFps = Math.round(
          (fpsCounter * 1000) / (now - fpsWindowStart),
        );
        fpsCounter = 0;
        fpsWindowStart = now;
      }

      if (now - lastHudSync >= 250) {
        lastHudSync = now;
        setHudTelemetry({
          hasFace: telemetry.hasFace,
          hasHand: telemetry.hasHand,
          handCovering: telemetry.handCoveringNoseMouth,
          inferFps: telemetry.inferenceFps,
          renderFps: currentRenderFps,
        });
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeTab, vision.telemetryRef, vision.videoRef]);

  return (
    <section
      aria-label="Webcam AR và DCP Sky Analyzer"
      className="absolute inset-0 z-20 flex flex-col overflow-y-auto bg-slate-950/94 backdrop-blur-xl"
    >
      {/* Hidden shared <video> element fed by useVisionPipeline (640x480) */}
      <video
        ref={vision.videoRef}
        playsInline
        muted
        className="pointer-events-none fixed -top-[9999px] -left-[9999px] h-px w-px opacity-0"
      />

      {/* Top Overlay Header */}
      <div className="sticky top-0 z-10 border-b border-slate-800/90 bg-slate-950/92 px-3 py-2 backdrop-blur-md sm:px-6 sm:py-3 short-landscape:py-1.5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-initial sm:gap-3">
            <div className="hidden items-center gap-2 sm:flex">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-cyan-400/40 bg-cyan-500/15 text-cyan-300">
                <ScanFace className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-bold tracking-tight text-slate-50 sm:text-base">
                  Webcam AR &amp; DCP Sky Analyzer
                </h2>
                <p className="hidden font-mono text-[10px] text-slate-400 md:block short-landscape:hidden">
                  Three.js nền đã tạm dừng · MediaPipe 25 FPS · Canvas 60 FPS
                </p>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Chọn công cụ thị giác máy tính"
              className="grid flex-1 grid-cols-2 rounded-xl border border-slate-800 bg-slate-900/90 p-1 sm:inline-flex sm:flex-initial"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'ar'}
                onClick={() => setActiveTab('ar')}
                className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 sm:min-h-0 sm:px-3 sm:py-1.5 sm:text-xs ${
                  activeTab === 'ar'
                    ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                }`}
              >
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate sm:hidden">Webcam AR</span>
                <span className="hidden sm:inline">Webcam AR (Live + 4 Preset)</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'dcp'}
                onClick={() => setActiveTab('dcp')}
                className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-0 sm:px-3 sm:py-1.5 sm:text-xs ${
                  activeTab === 'dcp'
                    ? 'bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/50'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                }`}
              >
                <CloudSun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate sm:hidden">DCP Sky</span>
                <span className="hidden sm:inline">DCP Sky Analyzer</span>
              </button>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {onOpenAirNinja && (
              <button
                type="button"
                onClick={() => {
                  vision.stopCamera();
                  onOpenAirNinja();
                }}
                className="hidden cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 focus-visible:outline-2 focus-visible:outline-emerald-400 md:inline-flex"
              >
                <Swords className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Air Ninja</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                vision.stopCamera();
                onClose();
              }}
              aria-label="Đóng overlay và quay lại 3D Storytelling"
              className="touch-target inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 sm:px-3"
            >
              <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Đóng</span>
              <kbd className="hidden rounded border border-slate-700 bg-slate-950 px-1 py-0.5 font-mono text-[10px] text-slate-400 lg:inline">
                Esc
              </kbd>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="mx-auto w-full max-w-6xl flex-1 px-3 pb-6 pt-3 sm:px-6 2xl:py-5 short-landscape:py-2">
        {activeTab === 'ar' ? (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] short-landscape:grid-cols-[minmax(0,1fr)_290px]">
            {/* Left: Live 60 FPS AR Canvas Stage */}
            <div className="flex flex-col gap-3">
              <div className="relative aspect-[4/3] max-h-[calc(100dvh-13rem)] w-full overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950 shadow-2xl 2xl:max-h-none short-landscape:max-h-[calc(100dvh-8.5rem)]">
                <canvas
                  ref={arCanvasRef}
                  className="h-full w-full"
                  aria-label="Khung hình Webcam AR mô phỏng bụi mịn PM2.5 và quang phổ NO2"
                />

                {/* Top-left live status badges */}
                <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold backdrop-blur-md ${
                      vision.cameraActive
                        ? 'border-emerald-400/50 bg-emerald-950/75 text-emerald-200'
                        : 'border-amber-400/50 bg-amber-950/80 text-amber-200'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        vision.cameraActive
                          ? 'animate-pulse bg-emerald-400'
                          : 'bg-amber-400'
                      }`}
                    />
                    {vision.cameraActive
                      ? 'WEBCAM LIVE 640×480'
                      : vision.status === 'initializing'
                        ? 'ĐANG MỞ WEBCAM...'
                        : 'MÔ PHỎNG KHÔNG CAMERA'}
                  </span>

                  <span className="hidden rounded-lg border border-slate-700/80 bg-slate-950/75 px-2 py-1 font-mono text-[10px] text-slate-300 backdrop-blur-md sm:inline-block">
                    DRAW {hudTelemetry.renderFps} FPS · CV{' '}
                    {hudTelemetry.inferFps || (vision.modelsReady ? 25 : 0)} FPS
                  </span>

                  {hudTelemetry.hasFace && (
                    <span className="rounded-lg border border-cyan-400/40 bg-cyan-950/75 px-2 py-1 font-mono text-[10px] text-cyan-200 backdrop-blur-md">
                      FACE LOCK
                    </span>
                  )}
                </div>

                {/* Top-right camera power button */}
                <div className="absolute top-3 right-3 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (cameraWanted) {
                        vision.stopCamera();
                        setCameraWanted(false);
                      } else {
                        setCameraWanted(true);
                        vision.retryCamera();
                      }
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700/90 bg-slate-950/85 px-2.5 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur-md transition-colors hover:border-cyan-400/60 hover:text-white"
                  >
                    {cameraWanted && vision.cameraActive ? (
                      <>
                        <CameraOff className="h-3.5 w-3.5 text-rose-400" />
                        <span>Tắt đèn Camera</span>
                      </>
                    ) : (
                      <>
                        <Camera className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Bật Camera</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Bottom preset bar inside canvas */}
                <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700/70 bg-slate-950/80 px-3 py-2 backdrop-blur-md">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: activePreset.particleHex }}
                    />
                    <span className="text-xs font-bold text-slate-100">
                      {activePreset.label}
                    </span>
                    <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-200">
                      {activePreset.metricBadge}
                    </span>
                  </div>
                  <span className="hidden font-mono text-[10px] text-slate-400 sm:inline">
                    US AQI {formatViNumber(activePreset.usAqi, 2)} · AOD{' '}
                    {formatViNumber(activePreset.aod, 3)}
                  </span>
                </div>
              </div>

              {/* Concise fallback banner if camera denied / unavailable */}
              {vision.noticeVi && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-100">
                  <div className="flex items-center gap-2">
                    <AlertTriangle
                      className="h-4 w-4 shrink-0 text-amber-400"
                      aria-hidden="true"
                    />
                    <span>{vision.noticeVi}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCameraWanted(true);
                      vision.retryCamera();
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/30"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Thử lại
                  </button>
                </div>
              )}
            </div>

            {/* Right: Live Now Option + 4 Real Presets + N95 Biometric Alert Panel */}
            <aside className="flex flex-col gap-3">
              <div className="glass-panel rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold tracking-wider text-slate-300 uppercase">
                    Môi trường AR · Live &amp; Dataset
                  </h3>
                  <Sparkles
                    className="h-3.5 w-3.5 text-[#7EE0A3]"
                    aria-hidden="true"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Chọn không khí ngay thời điểm này hoặc 4 mốc dữ liệu thật để
                  xem mật độ hạt bụi &amp; cảnh báo khẩu trang N95 trực tiếp trên
                  khuôn mặt.
                </p>

                {/* Highlighted LIVE NOW Option ("Không khí ngay thời điểm này") */}
                {livePreset && (
                  <div
                    className={`mt-3 rounded-xl border p-3 transition-all ${
                      activePreset.id === 'live-now'
                        ? 'border-[#7EE0A3]/70 bg-[#7EE0A3]/12 shadow-md shadow-[#7EE0A3]/10'
                        : 'border-white/[0.1] bg-[#0B0D0F]/70 hover:border-[#7EE0A3]/45'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setPresetId('live-now')}
                        aria-pressed={activePreset.id === 'live-now'}
                        className="flex flex-1 cursor-pointer items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-[#7EE0A3]"
                      >
                        <Radio
                          className={`h-3.5 w-3.5 shrink-0 ${
                            liveFeed?.source === 'live-api'
                              ? 'animate-pulse text-[#7EE0A3]'
                              : 'text-amber-300'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="text-xs font-extrabold text-white">
                          Không khí ngay thời điểm này
                        </span>
                      </button>
                      {onRefreshLive && (
                        <button
                          type="button"
                          onClick={onRefreshLive}
                          disabled={liveLoading}
                          title="Cập nhật dữ liệu Open-Meteo Live mới nhất"
                          aria-label="Cập nhật không khí Live ngay lúc này"
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#7EE0A3] hover:bg-white/[0.12] disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`h-2.5 w-2.5 ${liveLoading ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{liveFeed?.source === 'live-api' ? 'LIVE' : 'Đồng bộ'}</span>
                        </button>
                      )}
                    </div>

                    {/* City selector inside Live Now AR mode */}
                    <div className="mt-2 flex items-center gap-1">
                      {(
                        [
                          { id: 'Hanoi', label: 'Hà Nội' },
                          { id: 'Haiphong', label: 'Hải Phòng' },
                          { id: 'Ho Chi Minh City', label: 'TP.HCM' },
                        ] as const
                      ).map((c) => {
                        const selectedCity =
                          activePreset.id === 'live-now' && liveCity === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setLiveCity(c.id);
                              setPresetId('live-now');
                            }}
                            aria-pressed={selectedCity}
                            className={`flex-1 cursor-pointer rounded-lg px-2 py-1 text-[11px] font-bold transition-colors ${
                              selectedCity
                                ? 'bg-[#7EE0A3] text-[#0B0D0F]'
                                : 'bg-white/[0.05] text-neutral-300 hover:bg-white/[0.1] hover:text-white'
                            }`}
                          >
                            {c.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-neutral-200">
                      <span>{livePreset.metricBadge}</span>
                      <span className="font-bold text-[#7EE0A3]">
                        AQI {formatViNumber(livePreset.usAqi, 1)}
                      </span>
                    </div>
                  </div>
                )}

                <div className="mt-2.5 grid gap-2">
                  {datasetPresets.map((preset) => {
                    const selected = preset.id === activePreset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setPresetId(preset.id)}
                        aria-pressed={selected}
                        className={`flex w-full cursor-pointer flex-col gap-1 rounded-xl border px-3 py-2.5 text-left transition-all focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                          selected
                            ? 'border-cyan-400/70 bg-cyan-500/15 shadow-md'
                            : 'border-white/[0.08] bg-[#0B0D0F]/65 hover:border-white/25 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-xs font-bold text-slate-100">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: preset.particleHex }}
                            />
                            {preset.label}
                          </span>
                          {preset.needsN95 ? (
                            <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-300 ring-1 ring-rose-500/40">
                              N95 !
                            </span>
                          ) : preset.mode === 'no2-spectrum' ? (
                            <span className="rounded bg-orange-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-orange-300 ring-1 ring-orange-500/40">
                              NO₂
                            </span>
                          ) : (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                              ≤ 35
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between font-mono text-[11px] text-slate-300">
                          <span>{preset.metricBadge}</span>
                          <span className="text-slate-400">
                            AQI {formatViNumber(preset.usAqi, 1)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dynamic N95 Alert Card */}
              <div
                className={`rounded-2xl border p-4 ${
                  activePreset.needsN95
                    ? 'border-rose-500/50 bg-rose-950/35'
                    : activePreset.mode === 'no2-spectrum'
                      ? 'border-orange-500/45 bg-orange-950/30'
                      : 'border-emerald-500/40 bg-emerald-950/25'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {activePreset.needsN95 ? (
                    <ShieldAlert
                      className="mt-0.5 h-5 w-5 shrink-0 text-rose-400"
                      aria-hidden="true"
                    />
                  ) : activePreset.mode === 'no2-spectrum' ? (
                    <Flame
                      className="mt-0.5 h-5 w-5 shrink-0 text-orange-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-100">
                      {activePreset.needsN95
                        ? `Cảnh báo đeo N95 (PM2.5 > ${N95_PM25_ALERT_THRESHOLD} µg/m³)`
                        : activePreset.mode === 'no2-spectrum'
                          ? 'Phổ khí giao thông NO₂ nổi bật'
                          : 'Vùng hô hấp dưới ngưỡng cảnh báo 35 µg/m³'}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                      {activePreset.summaryVi}
                    </p>
                    <p className="mt-2 font-mono text-[10px] text-slate-400">
                      Mẹo CV: Đưa bàn tay che vùng mũi–miệng trước webcam để thử
                      tương tác cảm biến bảo vệ hô hấp.
                    </p>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          /* TAB 2: DCP SKY ANALYZER */
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            {/* Left: Input Sources + Original vs Dark Channel Heatmap */}
            <div className="flex flex-col gap-4">
              {/* 3 Sources Toolbar */}
              <div className="glass-panel rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold tracking-wider text-sky-300 uppercase">
                      Nguồn Ảnh Bầu Trời (3 Chế Độ)
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Thuật toán Dark Channel Prior (He et al.) ước lượng độ mù
                      quang học (Haze Score) và liên hệ trực tiếp cột AOD.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        dcpSourceType === 'upload'
                          ? 'border-sky-400/70 bg-sky-500/20 text-sky-100'
                          : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tải ảnh từ máy</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDcpSourceType('webcam');
                        setDcpWebcamWanted(true);
                      }}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        dcpSourceType === 'webcam'
                          ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-100'
                          : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Chụp từ Webcam</span>
                    </button>
                  </div>
                </div>

                {/* 3 Preloaded Sample Sky Images (reliable in classroom) */}
                <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                  {skySamples.map((sample) => {
                    const isSelected =
                      dcpSourceType === 'sample' &&
                      selectedSampleId === sample.id;
                    return (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => handleSelectSample(sample)}
                        className={`group flex cursor-pointer flex-col overflow-hidden rounded-xl border text-left transition-all focus-visible:outline-2 focus-visible:outline-sky-400 ${
                          isSelected
                            ? 'border-sky-400 bg-sky-500/15 ring-1 ring-sky-400/40'
                            : 'border-slate-800 bg-slate-900/80 hover:border-slate-600'
                        }`}
                      >
                        <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-950">
                          <img
                            src={sample.url}
                            alt={sample.titleVi}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                          <span className="absolute right-1.5 bottom-1.5 rounded bg-slate-950/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-200 backdrop-blur-xs">
                            AOD ~{formatViNumber(sample.referenceAod, 2)}
                          </span>
                        </div>
                        <div className="p-2.5">
                          <div className="text-xs font-bold text-slate-100">
                            {sample.titleVi}
                          </div>
                          <div className="mt-0.5 line-clamp-1 text-[10px] text-slate-400">
                            {sample.subtitleVi}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Optional Live Webcam Capture Strip when source === 'webcam' */}
                {dcpSourceType === 'webcam' && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-500/40 bg-cyan-950/25 p-3">
                    <div className="flex items-center gap-3">
                      <canvas
                        ref={dcpPreviewVideoCanvasRef}
                        width={160}
                        height={120}
                        className="h-20 w-28 rounded-lg border border-slate-700 bg-slate-950 object-cover"
                      />
                      <div>
                        <div className="text-xs font-bold text-cyan-100">
                          Chụp bầu trời trực tiếp từ Webcam
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-300">
                          {vision.cameraActive
                            ? 'Hướng camera ra cửa sổ/bầu trời rồi bấm chụp để tính Dark Channel Prior.'
                            : vision.noticeVi ??
                              'Đang khởi tạo luồng webcam 640×480...'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!vision.cameraActive}
                        onClick={handleCaptureWebcamForDcp}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>Chụp &amp; Phân tích DCP</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          vision.stopCamera();
                          setDcpWebcamWanted(false);
                          setDcpSourceType('sample');
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-300 hover:text-white"
                      >
                        <CameraOff className="h-3.5 w-3.5" />
                        <span>Tắt Cam</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Side-by-side Original Photo vs Dark Channel Prior Heatmap */}
              <div className="glass-panel rounded-2xl p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                    <ImageIcon
                      className="h-4 w-4 text-sky-400"
                      aria-hidden="true"
                    />
                    <span className="truncate">{dcpSourceLabel}</span>
                  </div>
                  {dcpAnalyzing && (
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-sky-300">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Đang tính Dark Channel...
                    </span>
                  )}
                </div>

                {dcpError && (
                  <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-950/35 px-3 py-2 text-xs text-rose-200">
                    {dcpError}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <span className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                      1. Ảnh Bầu Trời Gốc
                    </span>
                    <div className="aspect-[4/3] overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                      {dcpPreviewUrl ? (
                        <img
                          src={dcpPreviewUrl}
                          alt={dcpSourceLabel}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-slate-500">
                          Chưa có ảnh
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <span className="flex items-center justify-between font-mono text-[10px] font-semibold text-slate-400 uppercase">
                      <span>2. Bản Đồ Mật Độ Mù (DCP Heatmap)</span>
                      <span className="text-sky-300">11×11 patch min</span>
                    </span>
                    <div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                      <canvas
                        ref={dcpHeatmapCanvasRef}
                        className="h-full w-full object-cover"
                        aria-label="Bản đồ nhiệt Dark Channel Prior đo độ mù khí quyển"
                      />
                    </div>
                  </div>
                </div>

                {/* Heatmap Colorbar Legend */}
                <div className="mt-3 flex items-center gap-2 font-mono text-[10px] text-slate-400">
                  <span>Trong (0)</span>
                  <div
                    className="h-2 flex-1 rounded-full"
                    style={{
                      background:
                        'linear-gradient(90deg, #0c204e 0%, #24b1d0 35%, #f58e24 68%, #bc3af0 100%)',
                    }}
                  />
                  <span>Mù dày (100)</span>
                </div>
              </div>
            </div>

            {/* Right: Quantitative DCP Metrics & AOD Dataset Correlation Card */}
            <aside className="flex flex-col gap-3">
              <div className="glass-panel rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                    CHỈ SỐ ĐỘ MÙ KHÍ QUYỂN (DCP)
                  </span>
                  <Eye className="h-4 w-4 text-sky-400" aria-hidden="true" />
                </div>

                {dcpResult ? (
                  <>
                    <div className="mt-3 flex items-baseline gap-2.5">
                      <span
                        className="font-mono text-4xl font-extrabold tabular-nums"
                        style={{ color: dcpResult.bandAccentHex }}
                      >
                        {dcpResult.hazeScore}
                      </span>
                      <span className="font-mono text-sm text-slate-400">
                        / 100 Haze Score
                      </span>
                    </div>

                    <div
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold"
                      style={{
                        color: dcpResult.bandAccentHex,
                        borderColor: `${dcpResult.bandAccentHex}55`,
                        backgroundColor: `${dcpResult.bandAccentHex}1a`,
                      }}
                    >
                      {dcpResult.bandLabelVi}
                    </div>

                    <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
                      {dcpResult.n95AdviceVi}
                    </p>

                    {/* 3 Core Optical Metrics */}
                    <div className="mt-4 grid grid-cols-3 gap-2">
                      <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-2.5">
                        <div className="text-[10px] text-slate-400">
                          Dark Channel
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-bold text-slate-100 tabular-nums">
                          {formatViNumber(dcpResult.darkChannelMean, 3)}
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-2.5">
                        <div className="text-[10px] text-slate-400">
                          Truyền sáng t(x)
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-bold text-sky-300 tabular-nums">
                          {formatViNumber(dcpResult.meanTransmission * 100, 1)}%
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-2.5">
                        <div className="text-[10px] text-slate-400">
                          AOD ước lượng
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-bold text-amber-300 tabular-nums">
                          {formatViNumber(dcpResult.estimatedAod, 3)}
                        </div>
                      </div>
                    </div>

                    {/* AOD Comparison Scale vs Real Dataset Anchors */}
                    <div className="mt-4 rounded-xl border border-slate-800/90 bg-slate-950/75 p-3">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-200">
                          Đối chiếu cột AOD trong bộ dữ liệu
                        </span>
                        <span className="font-mono font-bold text-cyan-300">
                          r = {formatViNumber(dcpResult.datasetAodAqiCorr, 3)}
                        </span>
                      </div>

                      <div className="mt-2.5 space-y-2 font-mono text-[10px]">
                        {[
                          {
                            label: 'Ảnh đang đo (DCP)',
                            val: dcpResult.estimatedAod,
                            color: dcpResult.bandAccentHex,
                            highlight: true,
                          },
                          {
                            label: 'TP.HCM TB (Dataset)',
                            val: 0.347,
                            color: '#34d399',
                            highlight: false,
                          },
                          {
                            label: 'Hà Nội TB (Dataset)',
                            val: 0.642,
                            color: '#38bdf8',
                            highlight: false,
                          },
                          {
                            label: 'Hải Phòng 19/05 (Đỉnh)',
                            val: 0.706,
                            color: '#c084fc',
                            highlight: false,
                          },
                        ].map((row) => (
                          <div key={row.label} className="space-y-1">
                            <div className="flex justify-between text-slate-300">
                              <span
                                className={
                                  row.highlight ? 'font-bold text-white' : ''
                                }
                              >
                                {row.label}
                              </span>
                              <span className="tabular-nums">
                                {formatViNumber(row.val, 3)}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{
                                  width: `${Math.min(100, (row.val / 1.05) * 100)}%`,
                                  backgroundColor: row.color,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-10 text-center text-xs text-slate-400">
                    Chọn một trong 3 ảnh mẫu, tải ảnh hoặc chụp webcam để phân
                    tích độ mù bầu trời.
                  </div>
                )}
              </div>

              {/* Scientific Link Card: DCP <-> AOD <-> US AQI */}
              <div className="rounded-2xl border border-sky-500/30 bg-sky-950/25 p-4 text-xs leading-relaxed text-slate-300">
                <div className="font-mono text-[10px] font-bold tracking-wider text-sky-300 uppercase">
                  Liên hệ Khoa học Dữ liệu (3.882 ngày)
                </div>
                <p className="mt-1.5 text-[11px]">
                  Trong tập dữ liệu Open-Meteo 2022–2026, độ dày quang học sol
                  khí (<code className="text-sky-200">aerosol_optical_depth</code>
                  ) có tương quan dương rõ rệt{' '}
                  <strong className="text-cyan-200">
                    r = {formatViNumber(dcpResult?.datasetAodAqiCorr ?? 0.484, 3)}
                  </strong>{' '}
                  với <code className="text-sky-200">us_aqi</code> và{' '}
                  <strong className="text-cyan-200">
                    r = {formatViNumber(dcpResult?.datasetAodPm25Corr ?? 0.453, 3)}
                  </strong>{' '}
                  với <code className="text-sky-200">pm2_5</code>. Dark Channel
                  Prior trích xuất trực tiếp tín hiệu tán xạ này từ ảnh RGB bầu
                  trời mà không cần cảm biến phần cứng đắt tiền.
                </p>
              </div>
            </aside>
          </div>
        )}
      </div>
    </section>
  );
}
