import { useCallback, useEffect, useRef, useState } from 'react';
import type { FaceLandmarker, HandLandmarker } from '@mediapipe/tasks-vision';
import {
  computeHeadTilt,
  computeNoseMouthZone,
  createEmptyTelemetry,
  detectHandCoveringNoseMouth,
  extractMirroredHandCenters,
  extractMirroredIndexFingerTips,
  FACE_LANDMARKER_MODEL_URL,
  HAND_LANDMARKER_MODEL_URL,
  INFERENCE_HEIGHT,
  INFERENCE_INTERVAL_MS,
  INFERENCE_WIDTH,
  MEDIAPIPE_WASM_URL,
  WEBCAM_CAPTURE_HEIGHT,
  WEBCAM_CAPTURE_WIDTH,
  type NoseMouthZone,
  type VisionFrameTelemetry,
} from '../lib/visionMath';

export type VisionPipelineStatus =
  | 'idle'
  | 'initializing'
  | 'ready'
  | 'fallback-keyboard';

export interface UseVisionPipelineOptions {
  /** Whether camera & CV inference should actively run */
  enabled: boolean;
  /** Whether to load and run MediaPipe FaceLandmarker + HandLandmarker (default true) */
  enableLandmarkers?: boolean;
}

export interface UseVisionPipelineResult {
  status: VisionPipelineStatus;
  cameraActive: boolean;
  modelsReady: boolean;
  keyboardFallback: boolean;
  /** Concise Vietnamese notice when camera is unavailable/denied or models fail */
  noticeVi: string | null;
  /** Hidden or attachable <video> ref managed by the pipeline */
  videoRef: React.RefObject<HTMLVideoElement | null>;
  /** Mutable high-frequency telemetry ref read by 60 FPS canvas draw loops (zero React re-renders) */
  telemetryRef: React.MutableRefObject<VisionFrameTelemetry>;
  /** Immediately stops all MediaStream tracks and turns off the webcam LED */
  stopCamera: () => void;
  /** Re-attempts camera acquisition */
  retryCamera: () => void;
  /** Captures the current 640x480 webcam frame as ImageData (for DCP Sky Analyzer) */
  captureFrameImageData: (
    targetWidth?: number,
    targetHeight?: number,
  ) => ImageData | null;
}

interface LoadedLandmarkers {
  faceLandmarker: FaceLandmarker;
  handLandmarker: HandLandmarker;
}

// Module-level cached MediaPipe tasks so switching between AR Overlay and Air Ninja is instant
let cachedLandmarkersPromise: Promise<LoadedLandmarkers> | null = null;
// Strictly monotonic timestamp across MediaPipe VIDEO mode calls
let globalLastVideoTimestampMs = 0;

function getNextMonotonicTimestampMs(now: number): number {
  const candidate = Math.floor(now);
  const next =
    candidate > globalLastVideoTimestampMs
      ? candidate
      : globalLastVideoTimestampMs + 1;
  globalLastVideoTimestampMs = next;
  return next;
}

async function createLandmarkerPair(): Promise<LoadedLandmarkers> {
  const { FilesetResolver, FaceLandmarker, HandLandmarker } = await import(
    '@mediapipe/tasks-vision'
  );
  const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

  const createFace = async (delegate: 'GPU' | 'CPU') =>
    FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL_URL,
        delegate,
      },
      runningMode: 'VIDEO',
      numFaces: 1,
      minFaceDetectionConfidence: 0.45,
      minFacePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    });

  const createHand = async (delegate: 'GPU' | 'CPU') =>
    HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: HAND_LANDMARKER_MODEL_URL,
        delegate,
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.45,
      minHandPresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    });

  // MediaPipe WASM emits TFLite INFO lines to stderr (console.error); route those to console.info
  // while leaving all real errors untouched.
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    const first = typeof args[0] === 'string' ? args[0] : '';
    if (/^INFO:\s+Created TensorFlow Lite/i.test(first)) {
      console.info(...args);
      return;
    }
    originalConsoleError.apply(console, args);
  };

  try {
    const [faceLandmarker, handLandmarker] = await Promise.all([
      createFace('GPU').catch(() => createFace('CPU')),
      createHand('GPU').catch(() => createHand('CPU')),
    ]);

    return { faceLandmarker, handLandmarker };
  } finally {
    console.error = originalConsoleError;
  }
}

function getOrLoadLandmarkers(): Promise<LoadedLandmarkers> {
  if (!cachedLandmarkersPromise) {
    cachedLandmarkersPromise = createLandmarkerPair().catch((err: unknown) => {
      cachedLandmarkersPromise = null;
      throw err;
    });
  }
  return cachedLandmarkersPromise;
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped track cleanup errors
    }
  }
}

function mapCameraErrorToVietnamese(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Quyền truy cập camera bị từ chối — đã tự kích hoạt chế độ dự phòng (kéo chuột để chém & phím ←/→ né).';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Không phát hiện webcam trên thiết bị — đã tự kích hoạt chế độ dự phòng (kéo chuột để chém & phím ←/→ né).';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Webcam đang được ứng dụng khác sử dụng — đã chuyển sang chế độ dự phòng (kéo chuột & phím ←/→).';
  }
  return 'Không thể khởi động webcam — đã tự kích hoạt chế độ dự phòng (kéo chuột để chém & phím ←/→ né).';
}

const NOSE_ZONE_OCCLUSION_TTL_MS = 1400;

/**
 * Shared Computer Vision pipeline hook for Mode 2 (Webcam AR & Air Ninja):
 * - Acquires getUserMedia at 640x480
 * - Downsamples frames to 320x240 before running MediaPipe FaceLandmarker + HandLandmarker
 * - Loads WASM from jsDelivr CDN pinned to exact installed @mediapipe/tasks-vision version
 * - Throttles CV inference to 25 FPS decoupled from 60 FPS canvas render loops
 * - Guarantees track.stop() on overlay close, disable, or Mode switch
 * - Gracefully degrades to mouse/keyboard controls when camera is absent or denied
 */
export function useVisionPipeline({
  enabled,
  enableLandmarkers = true,
}: UseVisionPipelineOptions): UseVisionPipelineResult {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const downsampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const telemetryRef = useRef<VisionFrameTelemetry>(createEmptyTelemetry());

  const [status, setStatus] = useState<VisionPipelineStatus>(
    enabled ? 'initializing' : 'idle',
  );
  const [cameraActive, setCameraActive] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [noticeVi, setNoticeVi] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const stopCamera = useCallback(() => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // Ignore pause error on unattached element
      }
      video.srcObject = null;
    }
    telemetryRef.current = createEmptyTelemetry();
    setCameraActive(false);
  }, []);

  const retryCamera = useCallback(() => {
    setRetryNonce((n) => n + 1);
  }, []);

  const captureFrameImageData = useCallback(
    (
      targetWidth = WEBCAM_CAPTURE_WIDTH,
      targetHeight = WEBCAM_CAPTURE_HEIGHT,
    ): ImageData | null => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) {
        return null;
      }
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
      return ctx.getImageData(0, 0, targetWidth, targetHeight);
    },
    [],
  );

  useEffect(() => {
    if (!enabled) {
      stopCamera();
      setStatus('idle');
      setNoticeVi(null);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let loadedModels: LoadedLandmarkers | null = null;
    let lastInferAt = 0;
    let lastFpsSampleAt = performance.now();
    let inferFramesInWindow = 0;
    let measuredFps = 0;
    let cachedZone: NoseMouthZone | null = null;
    let cachedZoneAt = 0;

    setStatus('initializing');
    setNoticeVi(null);

    // Ensure 320x240 downsampling offscreen canvas exists
    if (!downsampleCanvasRef.current && typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = INFERENCE_WIDTH;
      canvas.height = INFERENCE_HEIGHT;
      downsampleCanvasRef.current = canvas;
    }

    const startPipeline = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!cancelled) {
          setCameraActive(false);
          setStatus('fallback-keyboard');
          setNoticeVi(
            'Trình duyệt không hỗ trợ webcam — đã tự bật chế độ dự phòng (kéo chuột để chém & phím ←/→ né).',
          );
        }
        return;
      }

      // Kick off camera + MediaPipe WASM/models concurrently for faster startup
      const isOfflineWithoutCache =
        typeof navigator !== 'undefined' &&
        navigator.onLine === false &&
        !cachedLandmarkersPromise;

      const modelPromise =
        enableLandmarkers && !isOfflineWithoutCache
          ? getOrLoadLandmarkers().catch((err: unknown) => {
              console.warn('[Air-ơi CV] Không tải được mô hình MediaPipe:', err);
              return null;
            })
          : Promise.resolve(null);

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: WEBCAM_CAPTURE_WIDTH },
            height: { ideal: WEBCAM_CAPTURE_HEIGHT },
            facingMode: 'user',
          },
          audio: false,
        });
      } catch (err: unknown) {
        if (!cancelled) {
          setCameraActive(false);
          setStatus('fallback-keyboard');
          setNoticeVi(mapCameraErrorToVietnamese(err));
        }
        return;
      }

      // Guard race condition: overlay closed or Mode switched before getUserMedia resolved
      if (cancelled) {
        stopMediaStream(stream);
        return;
      }

      streamRef.current = stream;

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        video.playsInline = true;
        video.muted = true;
        try {
          await video.play();
        } catch {
          // Ignore autoplay edge error; stream remains live
        }
      }

      if (cancelled) {
        stopCamera();
        return;
      }

      setCameraActive(true);
      setStatus('ready');

      const models = await modelPromise;
      if (cancelled) {
        stopCamera();
        return;
      }

      if (models) {
        loadedModels = models;
        setModelsReady(true);
      } else if (enableLandmarkers) {
        setModelsReady(false);
        setNoticeVi(
          'Webcam đã sẵn sàng, nhưng chưa tải được mô hình AI từ CDN — vẫn chơi bình thường bằng kéo chuột & phím ←/→.',
        );
      }

      // Decoupled 25 FPS inference scheduler (reads video -> 320x240 canvas -> MediaPipe)
      const inferLoop = (now: number) => {
        if (cancelled) return;
        rafId = window.requestAnimationFrame(inferLoop);

        if (now - lastInferAt < INFERENCE_INTERVAL_MS) {
          return;
        }

        const vid = videoRef.current;
        const dsCanvas = downsampleCanvasRef.current;
        if (
          !loadedModels ||
          !vid ||
          !dsCanvas ||
          vid.readyState < 2 ||
          vid.videoWidth === 0 ||
          vid.videoHeight === 0
        ) {
          return;
        }

        const dsCtx = dsCanvas.getContext('2d');
        if (!dsCtx) return;

        lastInferAt = now;
        dsCtx.drawImage(vid, 0, 0, INFERENCE_WIDTH, INFERENCE_HEIGHT);

        const ts = getNextMonotonicTimestampMs(now);
        let faceLandmarks: ReturnType<
          FaceLandmarker['detectForVideo']
        >['faceLandmarks'][number] | null = null;
        let handLandmarksList: ReturnType<
          HandLandmarker['detectForVideo']
        >['landmarks'] = [];
        let handHandednessList: ReturnType<
          HandLandmarker['detectForVideo']
        >['handedness'] = [];

        try {
          const faceRes = loadedModels.faceLandmarker.detectForVideo(
            dsCanvas,
            ts,
          );
          faceLandmarks = faceRes.faceLandmarks?.[0] ?? null;
        } catch {
          faceLandmarks = null;
        }

        try {
          const handRes = loadedModels.handLandmarker.detectForVideo(
            dsCanvas,
            ts,
          );
          handLandmarksList = handRes.landmarks ?? [];
          handHandednessList = handRes.handedness ?? [];
        } catch {
          handLandmarksList = [];
          handHandednessList = [];
        }

        inferFramesInWindow++;
        if (now - lastFpsSampleAt >= 1000) {
          measuredFps = Math.round(
            (inferFramesInWindow * 1000) / (now - lastFpsSampleAt),
          );
          inferFramesInWindow = 0;
          lastFpsSampleAt = now;
        }

        const freshZone = computeNoseMouthZone(faceLandmarks);
        if (freshZone) {
          cachedZone = freshZone;
          cachedZoneAt = now;
        }

        // Retain nose-mouth zone briefly if hand temporarily occludes the face
        const effectiveZone =
          freshZone ??
          (cachedZone && now - cachedZoneAt <= NOSE_ZONE_OCCLUSION_TTL_MS
            ? cachedZone
            : null);

        const headTilt = computeHeadTilt(faceLandmarks);
        const handCoveringNoseMouth = detectHandCoveringNoseMouth(
          effectiveZone,
          handLandmarksList,
        );

        telemetryRef.current = {
          timestampMs: now,
          hasFace: Boolean(faceLandmarks),
          hasHand: handLandmarksList.length > 0,
          noseMouthZone: effectiveZone,
          headTilt,
          handCoveringNoseMouth,
          handPoints: extractMirroredHandCenters(handLandmarksList),
          indexFingerTips: extractMirroredIndexFingerTips(
            handLandmarksList,
            handHandednessList,
          ),
          inferenceFps: measuredFps,
        };
      };

      if (enableLandmarkers && loadedModels) {
        rafId = window.requestAnimationFrame(inferLoop);
      }
    };

    void startPipeline();

    const handlePageHide = () => {
      stopCamera();
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      cancelled = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('pagehide', handlePageHide);
      stopCamera();
    };
  }, [enabled, enableLandmarkers, retryNonce, stopCamera]);

  return {
    status,
    cameraActive,
    modelsReady,
    keyboardFallback: status === 'fallback-keyboard',
    noticeVi,
    videoRef,
    telemetryRef,
    stopCamera,
    retryCamera,
    captureFrameImageData,
  };
}
