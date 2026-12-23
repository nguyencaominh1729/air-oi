export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface NoseMouthZone {
  /** Mirrored normalized coordinates (0..1, left-to-right on selfie screen) */
  centerX: number;
  centerY: number;
  noseTipX: number;
  noseTipY: number;
  width: number;
  height: number;
  radius: number;
  faceWidth: number;
}

export interface HeadTiltReading {
  /** Signed tilt angle in radians on mirrored screen (<0 left, >0 right) */
  angleRad: number;
  /** Tilt angle in degrees (<0 left, >0 right) */
  angleDeg: number;
  /** Normalized steering velocity in [-1, 1] after deadzone */
  steer: number;
}

export interface MirroredFingerBladePoint {
  /** 'Left' | 'Right' | 'Hand0' | 'Hand1' for per-hand blade tracking */
  slotId: string;
  /** Mirrored normalized x (0..1) of index fingertip landmark #8 */
  x: number;
  /** Normalized y (0..1) of index fingertip landmark #8 */
  y: number;
  /** Mirrored palm center for optional visual anchor */
  palmX: number;
  palmY: number;
}

export interface VisionFrameTelemetry {
  timestampMs: number;
  hasFace: boolean;
  hasHand: boolean;
  /** Active or recently cached nose-mouth zone (survives brief hand occlusion) */
  noseMouthZone: NoseMouthZone | null;
  headTilt: HeadTiltReading;
  /** True when any detected hand covers or sits right in front of the nose-mouth zone */
  handCoveringNoseMouth: boolean;
  /** Mirrored palm center points for visual HUD overlay */
  handPoints: ReadonlyArray<{ x: number; y: number }>;
  /** Mirrored index fingertip (landmark #8) coordinates for up to 2 hands (Air Ninja blades) */
  indexFingerTips: ReadonlyArray<MirroredFingerBladePoint>;
  inferenceFps: number;
}

/** Exact installed @mediapipe/tasks-vision version — kept in lockstep with web/package.json */
export const MEDIAPIPE_VISION_VERSION = '1.5.0';

/** Official jsDelivr WASM bundle matching the exact installed @mediapipe/tasks-vision package */
export const MEDIAPIPE_WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VISION_VERSION}/wasm`;

export const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export const HAND_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const WEBCAM_CAPTURE_WIDTH = 640;
export const WEBCAM_CAPTURE_HEIGHT = 480;
export const INFERENCE_WIDTH = 320;
export const INFERENCE_HEIGHT = 240;
export const INFERENCE_TARGET_FPS = 25;
export const INFERENCE_INTERVAL_MS = 1000 / INFERENCE_TARGET_FPS; // 40ms

// Key MediaPipe FaceLandmarker indices (478-point mesh)
const IDX_NOSE_TIP = 1;
const IDX_NOSE_BRIDGE = 6;
const IDX_RIGHT_EYE_OUTER = 33; // Subject's right eye -> screen right when mirrored
const IDX_LEFT_EYE_OUTER = 263; // Subject's left eye -> screen left when mirrored
const IDX_UPPER_LIP = 13;
const IDX_LOWER_LIP = 14;
const IDX_CHIN = 152;
const IDX_RIGHT_CHEEK = 234;
const IDX_LEFT_CHEEK = 454;

// Key MediaPipe HandLandmarker indices (21-point skeleton)
const IDX_INDEX_FINGER_TIP = 8;
const HAND_COVER_PROBE_INDICES = [0, 5, 8, 9, 12, 13, 16, 17, 20] as const;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function mirrorX(rawX: number): number {
  return clamp(1 - rawX, 0, 1);
}

/**
 * Computes head roll tilt in mirrored selfie space:
 * - Tilting head toward user's LEFT  -> negative angle & negative steer (-1..0)
 * - Tilting head toward user's RIGHT -> positive angle & positive steer (0..+1)
 */
export function computeHeadTilt(
  faceLandmarks: ReadonlyArray<LandmarkPoint> | null | undefined,
  deadzoneDeg = 4.5,
  maxTiltDeg = 22,
): HeadTiltReading {
  if (!faceLandmarks || faceLandmarks.length <= IDX_LEFT_EYE_OUTER) {
    return { angleRad: 0, angleDeg: 0, steer: 0 };
  }

  const screenLeftEye = {
    x: mirrorX(faceLandmarks[IDX_LEFT_EYE_OUTER].x),
    y: faceLandmarks[IDX_LEFT_EYE_OUTER].y,
  };
  const screenRightEye = {
    x: mirrorX(faceLandmarks[IDX_RIGHT_EYE_OUTER].x),
    y: faceLandmarks[IDX_RIGHT_EYE_OUTER].y,
  };

  const dx = screenRightEye.x - screenLeftEye.x;
  const dy = screenRightEye.y - screenLeftEye.y;
  if (Math.abs(dx) < 1e-4) {
    return { angleRad: 0, angleDeg: 0, steer: 0 };
  }

  const angleRad = Math.atan2(dy, dx);
  const angleDeg = (angleRad * 180) / Math.PI;
  const absDeg = Math.abs(angleDeg);

  if (absDeg <= deadzoneDeg) {
    return { angleRad, angleDeg, steer: 0 };
  }

  const normalized = clamp(
    (absDeg - deadzoneDeg) / Math.max(1, maxTiltDeg - deadzoneDeg),
    0,
    1,
  );
  const steer = Math.sign(angleDeg) * normalized;

  return { angleRad, angleDeg, steer };
}

/**
 * Computes normalized mirrored nose-mouth bounding zone from FaceLandmarker points
 * for AR reticle framing and Hand-over-Nose-Mouth N95 gesture detection.
 */
export function computeNoseMouthZone(
  faceLandmarks: ReadonlyArray<LandmarkPoint> | null | undefined,
): NoseMouthZone | null {
  if (!faceLandmarks || faceLandmarks.length <= IDX_LEFT_CHEEK) {
    return null;
  }

  const noseTip = faceLandmarks[IDX_NOSE_TIP];
  const noseBridge = faceLandmarks[IDX_NOSE_BRIDGE];
  const upperLip = faceLandmarks[IDX_UPPER_LIP];
  const lowerLip = faceLandmarks[IDX_LOWER_LIP];
  const chin = faceLandmarks[IDX_CHIN];
  const cheekA = faceLandmarks[IDX_RIGHT_CHEEK];
  const cheekB = faceLandmarks[IDX_LEFT_CHEEK];

  const noseTipX = mirrorX(noseTip.x);
  const noseTipY = clamp(noseTip.y, 0, 1);

  const mouthCenterX = mirrorX((upperLip.x + lowerLip.x) * 0.5);
  const mouthCenterY = clamp((upperLip.y + lowerLip.y) * 0.5, 0, 1);

  const centerX = clamp(noseTipX * 0.55 + mouthCenterX * 0.45, 0, 1);
  const centerY = clamp(noseTipY * 0.45 + mouthCenterY * 0.55, 0, 1);

  const faceWidth = Math.max(
    0.08,
    Math.hypot(
      mirrorX(cheekA.x) - mirrorX(cheekB.x),
      cheekA.y - cheekB.y,
    ),
  );

  const verticalSpan = Math.max(
    0.08,
    Math.abs(chin.y - noseBridge.y) * 0.78,
  );

  const width = clamp(faceWidth * 0.68, 0.1, 0.52);
  const height = clamp(verticalSpan, 0.1, 0.45);
  const radius = Math.max(width, height) * 0.62;

  return {
    centerX,
    centerY,
    noseTipX,
    noseTipY,
    width,
    height,
    radius,
    faceWidth,
  };
}

/**
 * Detects whether a raised hand is covering or approaching the nose-mouth zone
 * (distance scaled to face width so detection remains reliable at varying webcam distances).
 */
export function detectHandCoveringNoseMouth(
  zone: NoseMouthZone | null,
  handLandmarksList: ReadonlyArray<ReadonlyArray<LandmarkPoint>> | null | undefined,
): boolean {
  if (!zone || !handLandmarksList || handLandmarksList.length === 0) {
    return false;
  }

  // Distance threshold scales naturally with face size (covers hand right over nose/mouth)
  const triggerRadius = Math.max(0.115, zone.radius * 1.38);

  for (const hand of handLandmarksList) {
    if (!hand || hand.length < 21) continue;

    let closeProbes = 0;
    for (const idx of HAND_COVER_PROBE_INDICES) {
      const pt = hand[idx];
      if (!pt) continue;
      const mx = mirrorX(pt.x);
      const my = pt.y;
      const distNose = Math.hypot(mx - zone.noseTipX, my - zone.noseTipY);
      const distZone = Math.hypot(mx - zone.centerX, my - zone.centerY);
      if (Math.min(distNose, distZone) <= triggerRadius) {
        closeProbes++;
      }
    }

    // Require >= 2 hand landmarks inside the nose-mouth radius to prevent spurious 1-finger edges
    if (closeProbes >= 2) {
      return true;
    }
  }

  return false;
}

export function extractMirroredHandCenters(
  handLandmarksList: ReadonlyArray<ReadonlyArray<LandmarkPoint>> | null | undefined,
): Array<{ x: number; y: number }> {
  if (!handLandmarksList || handLandmarksList.length === 0) {
    return [];
  }
  const centers: Array<{ x: number; y: number }> = [];
  for (const hand of handLandmarksList) {
    const palm = hand[9] ?? hand[0];
    if (palm) {
      centers.push({ x: mirrorX(palm.x), y: clamp(palm.y, 0, 1) });
    }
  }
  return centers;
}

/**
 * Extracts mirrored index fingertip coordinates (MediaPipe HandLandmarker landmark #8)
 * for up to 2 hands so Air Ninja can render dual glowing Fruit-Ninja-style blades.
 */
export function extractMirroredIndexFingerTips(
  handLandmarksList: ReadonlyArray<ReadonlyArray<LandmarkPoint>> | null | undefined,
  handednessList?: ReadonlyArray<ReadonlyArray<{ categoryName?: string }>> | null,
): MirroredFingerBladePoint[] {
  if (!handLandmarksList || handLandmarksList.length === 0) {
    return [];
  }
  const tips: MirroredFingerBladePoint[] = [];
  const usedSlots = new Set<string>();
  const maxHands = Math.min(2, handLandmarksList.length);

  for (let i = 0; i < maxHands; i++) {
    const hand = handLandmarksList[i];
    if (!hand || hand.length <= IDX_INDEX_FINGER_TIP) continue;
    const tip = hand[IDX_INDEX_FINGER_TIP];
    const palm = hand[9] ?? hand[0] ?? tip;
    if (!tip) continue;

    const rawLabel = handednessList?.[i]?.[0]?.categoryName;
    let slotId =
      rawLabel === 'Left' || rawLabel === 'Right' ? rawLabel : `Hand${i}`;
    if (usedSlots.has(slotId)) {
      slotId = `${slotId}-${i}`;
    }
    usedSlots.add(slotId);

    tips.push({
      slotId,
      x: mirrorX(tip.x),
      y: clamp(tip.y, 0, 1),
      palmX: mirrorX(palm.x),
      palmY: clamp(palm.y, 0, 1),
    });
  }

  return tips;
}

export function createEmptyTelemetry(): VisionFrameTelemetry {
  return {
    timestampMs: 0,
    hasFace: false,
    hasHand: false,
    noseMouthZone: null,
    headTilt: { angleRad: 0, angleDeg: 0, steer: 0 },
    handCoveringNoseMouth: false,
    handPoints: [],
    indexFingerTips: [],
    inferenceFps: 0,
  };
}
