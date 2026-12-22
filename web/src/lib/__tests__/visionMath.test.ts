import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeHeadTilt,
  computeNoseMouthZone,
  detectHandCoveringNoseMouth,
  MEDIAPIPE_VISION_VERSION,
  MEDIAPIPE_WASM_URL,
  type LandmarkPoint,
} from '../visionMath';

function createSyntheticFace(rollDeg = 0): LandmarkPoint[] {
  const pts: LandmarkPoint[] = Array.from({ length: 478 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
  }));
  const rad = (rollDeg * Math.PI) / 180;
  // Center of face at (0.5, 0.5) in mirrored coordinates -> raw x = 1 - mx
  const placeMirrored = (idx: number, dx: number, dy: number) => {
    const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
    pts[idx] = { x: 1 - (0.5 + rx), y: 0.5 + ry, z: 0 };
  };

  placeMirrored(263, -0.1, -0.08); // screen-left eye
  placeMirrored(33, 0.1, -0.08); // screen-right eye
  placeMirrored(6, 0, -0.06); // nose bridge
  placeMirrored(1, 0, 0.01); // nose tip
  placeMirrored(13, 0, 0.07); // upper lip
  placeMirrored(14, 0, 0.09); // lower lip
  placeMirrored(152, 0, 0.16); // chin
  placeMirrored(234, 0.14, 0.0); // cheek
  placeMirrored(454, -0.14, 0.0); // cheek
  return pts;
}

function createSyntheticHand(mirroredCenterX: number, centerY: number): LandmarkPoint[] {
  return Array.from({ length: 21 }, (_, idx) => ({
    x: 1 - (mirroredCenterX + ((idx % 5) - 2) * 0.01),
    y: centerY + (Math.floor(idx / 5) - 2) * 0.01,
    z: 0,
  }));
}

describe('visionMath', () => {
  it('pins jsDelivr WASM URL to the exact installed @mediapipe/tasks-vision version', () => {
    const pkgPath = resolve(
      process.cwd(),
      'node_modules/@mediapipe/tasks-vision/package.json',
    );
    const installed = JSON.parse(readFileSync(pkgPath, 'utf-8')) as {
      version: string;
    };
    expect(MEDIAPIPE_VISION_VERSION).toBe(installed.version);
    expect(MEDIAPIPE_WASM_URL).toBe(
      `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${installed.version}/wasm`,
    );
  });

  it('maps mirrored head tilt cleanly to neutral, left (<0), and right (>0) steering', () => {
    const neutral = computeHeadTilt(createSyntheticFace(0));
    expect(neutral.steer).toBe(0);

    const tiltedLeft = computeHeadTilt(createSyntheticFace(-15));
    expect(tiltedLeft.angleDeg).toBeLessThan(-10);
    expect(tiltedLeft.steer).toBeLessThan(-0.4);

    const tiltedRight = computeHeadTilt(createSyntheticFace(15));
    expect(tiltedRight.angleDeg).toBeGreaterThan(10);
    expect(tiltedRight.steer).toBeGreaterThan(0.4);
  });

  it('detects nose-mouth zone and hand covering gesture accurately', () => {
    const face = createSyntheticFace(0);
    const zone = computeNoseMouthZone(face);
    expect(zone).not.toBeNull();
    expect(zone!.noseTipX).toBeCloseTo(0.5, 2);

    const farHand = createSyntheticHand(0.85, 0.85);
    expect(detectHandCoveringNoseMouth(zone, [farHand])).toBe(false);

    const coveringHand = createSyntheticHand(zone!.noseTipX, zone!.noseTipY + 0.02);
    expect(detectHandCoveringNoseMouth(zone, [coveringHand])).toBe(true);
  });
});
