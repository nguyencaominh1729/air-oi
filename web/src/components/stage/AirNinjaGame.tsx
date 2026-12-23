import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Camera,
  CameraOff,
  Droplets,
  Flame,
  HeartPulse,
  Keyboard,
  Leaf,
  MousePointerClick,
  Play,
  RefreshCw,
  RotateCcw,
  ScanFace,
  ShieldAlert,
  Skull,
  Sparkles,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { useVisionPipeline } from '../../hooks/useVisionPipeline';
import {
  AIR_NINJA_DURATION_SEC,
  AirNinjaSfx,
  BLADE_TRAIL_TTL_MS,
  BOSS_CORE_MAX_HP,
  BOSS_DEFEAT_BONUS_SCORE,
  BOSS_DEFEAT_HEAL_HP,
  BOSS_ENRAGE_HP_THRESHOLD,
  BOSS_FRENZY_SPEED_THRESHOLD,
  BOSS_PM25_MASS_UG,
  buildAirNinjaSummary,
  buildNinjaStages,
  computeComboMultiplier,
  computeNormalizedSlashSpeed,
  extractNinjaDatasetStats,
  getNinjaStageForElapsed,
  MAX_BLADE_TRAIL_POINTS,
  projectWebcamNormToCanvasPx,
  pushBladeTrailSample,
  segmentIntersectsCircle,
  WHOOSH_SPEED_THRESHOLD,
  type AirNinjaSummary,
  type BladeTrailSample,
  type NinjaStageDescriptor,
  type Point2D,
} from '../../lib/airNinjaLogic';
import { shouldIgnoreModeShortcut } from '../../lib/navigation';
import { formatViNumber } from '../../lib/stageStory';
import type { AirQualityBundle } from '../../types/airQuality';

export interface AirNinjaGameProps {
  bundle?: AirQualityBundle | null;
  onClose?: () => void;
  onOpenArDcp?: () => void;
}

type GamePhase = 'ready' | 'playing' | 'finished';

type TargetKind = 'pm25' | 'no2-trap' | 'raindrop' | 'leaf' | 'boss-dust';

interface FlyingTarget {
  id: number;
  kind: TargetKind;
  x: number; // px
  y: number; // px
  vx: number; // px/s
  vy: number; // px/s
  gravity: number; // px/s^2
  homing: number; // 0..1 gentle steering toward breathing zone
  radius: number; // px
  ugMass: number;
  phase: number;
  rotation: number;
  rotSpeed: number;
  nearMissedZone: boolean;
}

interface BossCoreState {
  active: boolean;
  defeated: boolean;
  enraged: boolean;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  hitsLanded: number;
  hitFlash: number;
  shake: number;
  phase: number;
  waveTimer: number;
  waveCount: number;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  age: number;
  maxAge: number;
  gravity: number;
}

interface SlashSpark {
  x: number;
  y: number;
  angle: number;
  length: number;
  color: string;
  age: number;
  maxAge: number;
}

interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  age: number;
  maxAge: number;
  lineWidth: number;
}

interface FloatingCallout {
  text: string;
  x: number;
  y: number;
  color: string;
  age: number;
  maxAge: number;
  scale: number;
}

interface BladeSlotState {
  id: string;
  outerColor: string;
  midColor: string;
  trail: BladeTrailSample[];
  /** Current 60 FPS smoothed live position (px) */
  x: number;
  y: number;
  /** Previous 60 FPS frame position for continuous sweep collision */
  prevX: number;
  prevY: number;
  /** Latest CV target (index fingertip #8) in canvas px */
  targetX: number;
  targetY: number;
  /** Latest palm anchor (landmark #9) for directional energy blade projection */
  palmX: number;
  palmY: number;
  targetPalmX: number;
  targetPalmY: number;
  hasPalm: boolean;
  lastSeenMs: number;
  lastBossHitMs: number;
  active: boolean;
}

interface LiveHudSnapshot {
  elapsedSec: number;
  timeLeftSec: number;
  lungHp: number;
  score: number;
  combo: number;
  maxCombo: number;
  pm25DestroyedUg: number;
  no2Dodged: number;
  stage: NinjaStageDescriptor;
  bossActive: boolean;
  bossDefeated: boolean;
  bossEnraged: boolean;
  bossHp: number;
  bossMaxHp: number;
  bossBannerVi: string | null;
  hasFace: boolean;
  handsCount: number;
  inferFps: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function createBladeSlot(
  id: string,
  outerColor: string,
  midColor: string,
): BladeSlotState {
  return {
    id,
    outerColor,
    midColor,
    trail: [],
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    targetX: 0,
    targetY: 0,
    palmX: 0,
    palmY: 0,
    targetPalmX: 0,
    targetPalmY: 0,
    hasPalm: false,
    lastSeenMs: 0,
    lastBossHitMs: 0,
    active: false,
  };
}

const HAND_PERSISTENCE_MS = 340;
const BLADE_TIP_EXTEND_PX = 34;

/**
 * Computes the forward tip of the live energy blade extending gently from palm through fingertip #8.
 */
function computeBladeTipEnd(blade: BladeSlotState): Point2D {
  if (!blade.hasPalm) {
    return { x: blade.x, y: blade.y };
  }
  const dx = blade.x - blade.palmX;
  const dy = blade.y - blade.palmY;
  const len = Math.hypot(dx, dy);
  if (len < 6) {
    return { x: blade.x, y: blade.y };
  }
  return {
    x: blade.x + (dx / len) * BLADE_TIP_EXTEND_PX,
    y: blade.y + (dy / len) * BLADE_TIP_EXTEND_PX,
  };
}

/**
 * Draws the continuous live-tracked energy blade locked onto the hand/cursor
 * plus its silky 8-point motion ribbon trail.
 */
function drawGlowingBladeTrail(
  ctx: CanvasRenderingContext2D,
  blade: BladeSlotState,
  nowMs: number,
) {
  const pts = blade.trail;
  if (!blade.active && pts.length < 2) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1) Silky 8-point motion ribbon trail behind the moving blade
  if (pts.length >= 2) {
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const ageRatio = 1 - clamp((nowMs - p1.t) / BLADE_TRAIL_TTL_MS, 0, 1);
      if (ageRatio <= 0.02) continue;

      const frac = i / (pts.length - 1);
      const widthOuter = (4 + frac * 17) * ageRatio;
      const widthMid = (2.2 + frac * 9.5) * ageRatio;
      const widthCore = (1.1 + frac * 4.5) * ageRatio;

      ctx.strokeStyle = blade.outerColor;
      ctx.globalAlpha = 0.36 * ageRatio;
      ctx.shadowColor = blade.outerColor;
      ctx.shadowBlur = 18;
      ctx.lineWidth = widthOuter;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      ctx.shadowBlur = 8;
      ctx.strokeStyle = blade.midColor;
      ctx.globalAlpha = 0.74 * ageRatio;
      ctx.lineWidth = widthMid;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.96 * ageRatio;
      ctx.lineWidth = widthCore;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
  }

  // 2) Continuous live energy katana blade locked to the tracked hand (always visible while hand is in frame)
  if (blade.active) {
    const fade = blade.hasPalm
      ? 1 - clamp((nowMs - blade.lastSeenMs) / HAND_PERSISTENCE_MS, 0, 1) * 0.65
      : 1;
    const timeSec = nowMs / 1000;
    const tipEnd = computeBladeTipEnd(blade);

    if (blade.hasPalm) {
      const baseStartX = blade.palmX + (blade.x - blade.palmX) * 0.35;
      const baseStartY = blade.palmY + (blade.y - blade.palmY) * 0.35;

      // Outer energy katana aura along the finger
      ctx.globalAlpha = 0.45 * fade;
      ctx.strokeStyle = blade.outerColor;
      ctx.shadowColor = blade.outerColor;
      ctx.shadowBlur = 22;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(baseStartX, baseStartY);
      ctx.lineTo(tipEnd.x, tipEnd.y);
      ctx.stroke();

      // Inner luminous katana edge
      ctx.globalAlpha = 0.88 * fade;
      ctx.strokeStyle = blade.midColor;
      ctx.shadowBlur = 10;
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(baseStartX, baseStartY);
      ctx.lineTo(tipEnd.x, tipEnd.y);
      ctx.stroke();

      // Razor white core line
      ctx.globalAlpha = 0.98 * fade;
      ctx.strokeStyle = '#ffffff';
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(baseStartX, baseStartY);
      ctx.lineTo(tipEnd.x, tipEnd.y);
      ctx.stroke();
    }

    // Rotating luminous tracking ring at live blade position
    ctx.save();
    ctx.translate(blade.x, blade.y);
    ctx.rotate(timeSec * 3.4);
    ctx.globalAlpha = 0.72 * fade;
    ctx.strokeStyle = blade.midColor;
    ctx.shadowColor = blade.outerColor;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Glowing blade core & gleaming 4-point star at tipEnd
    ctx.globalAlpha = fade;
    ctx.shadowColor = blade.outerColor;
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(tipEnd.x, tipEnd.y, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.9;
    const starR = 14 + Math.sin(timeSec * 8) * 2;
    ctx.beginPath();
    ctx.moveTo(tipEnd.x - starR, tipEnd.y);
    ctx.lineTo(tipEnd.x + starR, tipEnd.y);
    ctx.moveTo(tipEnd.x, tipEnd.y - starR);
    ctx.lineTo(tipEnd.x, tipEnd.y + starR);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws the adaptive nose–mouth radar hitbox ("Vùng Hô Hấp").
 */
function drawBreathingZoneRadar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  hpRatio: number,
  timeSec: number,
  damageFlash: number,
  healFlash: number,
  isCvTracked: boolean,
) {
  ctx.save();
  ctx.translate(cx, cy);

  const primaryColor =
    damageFlash > 0.05
      ? '#f43f5e'
      : healFlash > 0.05
        ? '#34d399'
        : hpRatio > 0.55
          ? '#22d3ee'
          : hpRatio > 0.28
            ? '#f59e0b'
            : '#ef4444';

  // Soft protective radial radar glow
  const fillGrad = ctx.createRadialGradient(0, 0, radius * 0.15, 0, 0, radius);
  fillGrad.addColorStop(0, 'rgba(34, 211, 238, 0.03)');
  fillGrad.addColorStop(
    0.78,
    damageFlash > 0.05
      ? `rgba(244, 63, 94, ${0.26 * damageFlash})`
      : healFlash > 0.05
        ? `rgba(52, 211, 153, ${0.22 * healFlash})`
        : 'rgba(34, 211, 238, 0.09)',
  );
  fillGrad.addColorStop(
    1,
    damageFlash > 0.05
      ? 'rgba(244, 63, 94, 0.34)'
      : 'rgba(34, 211, 238, 0.22)',
  );
  ctx.fillStyle = fillGrad;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  // Rotating outer dashed radar ring
  ctx.save();
  ctx.rotate(timeSec * 0.85);
  ctx.strokeStyle = primaryColor;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Lung HP progress arc directly around radar perimeter
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = primaryColor;
  ctx.shadowColor = primaryColor;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(
    0,
    0,
    radius + 5,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * clamp(hpRatio, 0, 1),
  );
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Inner concentric breathing pulse ring
  const pulse = 0.42 + Math.sin(timeSec * 3.8) * 0.06;
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.32)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, radius * pulse, 0, Math.PI * 2);
  ctx.stroke();

  // Four tactical crosshair ticks
  ctx.strokeStyle = primaryColor;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 2;
  const tickIn = radius - 6;
  const tickOut = radius + 9;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * tickIn, Math.sin(a) * tickIn);
    ctx.lineTo(Math.cos(a) * tickOut, Math.sin(a) * tickOut);
    ctx.stroke();
  }

  // Radar pill badge underneath
  const label = isCvTracked ? 'VÙNG HÔ HẤP · CV' : 'VÙNG HÔ HẤP · ← →';
  ctx.font = '700 10px "JetBrains Mono", monospace';
  const textW = ctx.measureText(label).width;
  const pillW = textW + 14;
  const pillH = 18;
  const pillY = radius + 12;

  ctx.globalAlpha = 0.92;
  ctx.fillStyle = 'rgba(11, 13, 15, 0.86)';
  ctx.strokeStyle = `${primaryColor}99`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(-pillW / 2, pillY, pillW, pillH, 9);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, pillY + pillH / 2 + 0.5);

  ctx.restore();
}

/**
 * Draws PM2.5 dust, NO2 trap (with warning icon), raindrop, leaf, or Boss storm dust.
 */
function drawFlyingTarget(
  ctx: CanvasRenderingContext2D,
  target: FlyingTarget,
  timeSec: number,
) {
  ctx.save();
  ctx.translate(target.x, target.y);

  const r = target.radius;

  if (target.kind === 'pm25' || target.kind === 'boss-dust') {
    const isBoss = target.kind === 'boss-dust';
    const pulse = 1 + Math.sin(timeSec * 6 + target.phase) * 0.06;
    ctx.scale(pulse, pulse);

    // Outer hazy aura
    const grad = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r * 1.2);
    if (isBoss) {
      grad.addColorStop(0, '#f5d0fe');
      grad.addColorStop(0.42, '#a855f7');
      grad.addColorStop(0.8, '#581c87');
      grad.addColorStop(1, 'rgba(88, 28, 135, 0)');
    } else {
      grad.addColorStop(0, '#f1f5f9');
      grad.addColorStop(0.4, '#94a3b8');
      grad.addColorStop(0.78, '#475569');
      grad.addColorStop(1, 'rgba(71, 85, 105, 0)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.2, 0, Math.PI * 2);
    ctx.fill();

    // Crisp particulate core + rim
    ctx.strokeStyle = isBoss ? '#e879f9' : '#e2e8f0';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    ctx.stroke();

    // Satellite micro-grains scaled with larger dust radius
    ctx.fillStyle = isBoss ? '#f0abfc' : '#e2e8f0';
    const grainR = Math.max(2.5, r * 0.08);
    for (let i = 0; i < 5; i++) {
      const a = target.rotation + (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58, grainR, 0, Math.PI * 2);
      ctx.fill();
    }

    const labelPx = Math.max(11, Math.round(r * 0.34));
    ctx.fillStyle = '#0f172a';
    ctx.font = `900 ${labelPx}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isBoss ? '228' : 'PM2.5', 0, 0.5);
  } else if (target.kind === 'no2-trap') {
    // Vivid orange NO2 hazard orb with pulsing danger ring + warning triangle icon
    const dangerPulse = 1 + Math.sin(timeSec * 11 + target.phase) * 0.08;
    ctx.scale(dangerPulse, dangerPulse);

    // Outer hazard ring
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.85)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Fiery orange-red orb
    const grad = ctx.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.1, 0, 0, r);
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.38, '#fb923c');
    grad.addColorStop(0.85, '#ea580c');
    grad.addColorStop(1, '#9a3412');
    ctx.shadowColor = '#f97316';
    ctx.shadowBlur = 16;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Crisp warning triangle icon above NO2 text
    ctx.fillStyle = '#1c0a00';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.62);
    ctx.lineTo(r * 0.42, r * 0.05);
    ctx.lineTo(-r * 0.42, r * 0.05);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.font = '900 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 0, -r * 0.22);

    ctx.fillStyle = '#fff7ed';
    ctx.font = '800 10px "JetBrains Mono", monospace';
    ctx.fillText('NO₂', 0, r * 0.44);
  } else if (target.kind === 'raindrop') {
    // Glowing sky-cyan healing raindrop (+HP)
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 16;
    const grad = ctx.createLinearGradient(0, -r, 0, r);
    grad.addColorStop(0, '#e0f2fe');
    grad.addColorStop(0.5, '#38bdf8');
    grad.addColorStop(1, '#0284c7');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.12);
    ctx.bezierCurveTo(r * 0.92, -r * 0.1, r * 0.92, r * 0.95, 0, r * 1.0);
    ctx.bezierCurveTo(-r * 0.92, r * 0.95, -r * 0.92, -r * 0.1, 0, -r * 1.12);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#082f49';
    ctx.font = '800 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('+HP', 0, r * 0.25);
  } else {
    // Glowing emerald healing leaf (+HP)
    ctx.rotate(Math.sin(timeSec * 3.5 + target.phase) * 0.25);
    ctx.shadowColor = '#34d399';
    ctx.shadowBlur = 16;
    const grad = ctx.createLinearGradient(-r, -r, r, r);
    grad.addColorStop(0, '#bbf7d0');
    grad.addColorStop(0.5, '#34d399');
    grad.addColorStop(1, '#059669');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.05);
    ctx.bezierCurveTo(r * 1.05, -r * 0.45, r * 0.95, r * 0.72, 0, r * 1.05);
    ctx.bezierCurveTo(-r * 0.95, r * 0.72, -r * 1.05, -r * 0.45, 0, -r * 1.05);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#d1fae5';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Central leaf vein
    ctx.strokeStyle = 'rgba(6, 78, 59, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.75);
    ctx.lineTo(0, r * 0.85);
    ctx.stroke();

    ctx.fillStyle = '#064e3b';
    ctx.font = '800 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('+HP', 0, 2);
  }

  ctx.restore();
}

/**
 * Draws the giant Hải Phòng 19/05/2023 Boss Dust Storm Core with swirling rings & dedicated HP bar.
 */
function drawBossStormCore(
  ctx: CanvasRenderingContext2D,
  boss: BossCoreState,
  timeSec: number,
) {
  if (!boss.active || boss.defeated) return;

  ctx.save();
  const shakeX = boss.shake > 0 ? (Math.random() - 0.5) * 14 * boss.shake : 0;
  const shakeY = boss.shake > 0 ? (Math.random() - 0.5) * 14 * boss.shake : 0;
  ctx.translate(boss.x + shakeX, boss.y + shakeY);

  const r = boss.radius;
  const hpRatio = clamp(boss.hp / boss.maxHp, 0, 1);
  const isEnraged = boss.enraged;

  // Outer purple / crimson storm halo (expands & intensifies in Phase 2 Enrage)
  const haloRadius = r * (isEnraged ? 1.9 : 1.65);
  const halo = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, haloRadius);
  halo.addColorStop(
    0,
    isEnraged ? 'rgba(251, 113, 133, 0.65)' : 'rgba(216, 180, 254, 0.55)',
  );
  halo.addColorStop(
    0.5,
    isEnraged ? 'rgba(192, 38, 211, 0.45)' : 'rgba(147, 51, 234, 0.38)',
  );
  halo.addColorStop(1, 'rgba(88, 28, 135, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloRadius, 0, Math.PI * 2);
  ctx.fill();

  // Swirling storm vortex bands (spin much faster when Enraged)
  const spinMult = isEnraged ? 2.4 : 1.15;
  for (let ring = 0; ring < 2; ring++) {
    ctx.save();
    ctx.rotate(timeSec * spinMult * (ring === 0 ? 1.8 : -2.6));
    ctx.strokeStyle = isEnraged
      ? ring === 0
        ? '#fb7185'
        : '#f0abfc'
      : ring === 0
        ? '#e879f9'
        : '#c084fc';
    ctx.lineWidth = ring === 0 ? 3.8 : 2.4;
    ctx.setLineDash(ring === 0 ? [18, 10] : [10, 12]);
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.06 + ring * 0.16), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.setLineDash([]);

  // Crackling electric storm arcs around Core in Phase 2 Enrage
  if (isEnraged) {
    ctx.strokeStyle = '#fda4af';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = timeSec * 4.5 + (i * Math.PI) / 3;
      const aMid = a + 0.16;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98);
      ctx.lineTo(Math.cos(aMid) * r * 1.28, Math.sin(aMid) * r * 1.28);
      ctx.lineTo(Math.cos(a + 0.3) * r * 1.12, Math.sin(a + 0.3) * r * 1.12);
      ctx.stroke();
    }
  }

  // Core body
  const coreGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
  if (boss.hitFlash > 0.1) {
    coreGrad.addColorStop(0, '#ffffff');
    coreGrad.addColorStop(0.5, '#67e8f9');
    coreGrad.addColorStop(1, '#a855f7');
  } else if (isEnraged) {
    coreGrad.addColorStop(0, '#ffe4e6');
    coreGrad.addColorStop(0.32, '#e11d48');
    coreGrad.addColorStop(0.75, '#7e22ce');
    coreGrad.addColorStop(1, '#3b0764');
  } else {
    coreGrad.addColorStop(0, '#fae8ff');
    coreGrad.addColorStop(0.35, '#a855f7');
    coreGrad.addColorStop(0.78, '#581c87');
    coreGrad.addColorStop(1, '#2e1065');
  }

  ctx.shadowColor =
    boss.hitFlash > 0.1 ? '#22d3ee' : isEnraged ? '#f43f5e' : '#a855f7';
  ctx.shadowBlur = isEnraged ? 32 : 26;
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Crack lines deepen as Boss HP drops
  const crackCount = Math.floor((1 - hpRatio) * 10);
  if (crackCount > 0) {
    ctx.strokeStyle = isEnraged ? '#fde047' : '#67e8f9';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < crackCount; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.18, Math.sin(a) * r * 0.18);
      ctx.lineTo(Math.cos(a + 0.12) * r * 0.56, Math.sin(a + 0.12) * r * 0.56);
      ctx.lineTo(Math.cos(a - 0.06) * r * 0.92, Math.sin(a - 0.06) * r * 0.92);
      ctx.stroke();
    }
  }

  // Inner core text
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isEnraged ? '⚡ BÃO CUỒNG NỘ!' : 'LÕI BÃO BỤI', 0, -10);
  ctx.fillStyle = isEnraged ? '#fde047' : '#f5d0fe';
  ctx.font = '800 11px "JetBrains Mono", monospace';
  ctx.fillText(
    `${isEnraged ? 'PHA 2' : 'PHA 1'} · ${boss.hp}/${boss.maxHp} HP`,
    0,
    10,
  );

  // Dedicated Boss HP Bar right below the core
  const barW = Math.max(150, r * 2.4);
  const barH = 11;
  const barY = r + 16;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.strokeStyle = 'rgba(216, 180, 254, 0.75)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-barW / 2, barY, barW, barH, 6);
  ctx.fill();
  ctx.stroke();

  const fillGrad = ctx.createLinearGradient(-barW / 2, 0, barW / 2, 0);
  fillGrad.addColorStop(0, '#c084fc');
  fillGrad.addColorStop(0.55, '#e879f9');
  fillGrad.addColorStop(1, '#f43f5e');
  ctx.fillStyle = fillGrad;
  ctx.beginPath();
  ctx.roundRect(-barW / 2 + 2, barY + 2, (barW - 4) * hpRatio, barH - 4, 4);
  ctx.fill();

  ctx.restore();
}

export function AirNinjaGame({
  bundle,
  onClose,
  onOpenArDcp,
}: AirNinjaGameProps) {
  const stages = useMemo(() => buildNinjaStages(bundle), [bundle]);
  const datasetStats = useMemo(() => extractNinjaDatasetStats(bundle), [bundle]);

  const [phase, setPhase] = useState<GamePhase>('ready');
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [cameraWanted, setCameraWanted] = useState(true);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [summary, setSummary] = useState<AirNinjaSummary | null>(null);
  const [hud, setHud] = useState<LiveHudSnapshot>(() => ({
    elapsedSec: 0,
    timeLeftSec: AIR_NINJA_DURATION_SEC,
    lungHp: 100,
    score: 0,
    combo: 0,
    maxCombo: 0,
    pm25DestroyedUg: 0,
    no2Dodged: 0,
    stage: stages[0],
    bossActive: false,
    bossDefeated: false,
    bossEnraged: false,
    bossHp: BOSS_CORE_MAX_HP,
    bossMaxHp: BOSS_CORE_MAX_HP,
    bossBannerVi: null,
    hasFace: false,
    handsCount: 0,
    inferFps: 0,
  }));

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sfxRef = useRef<AirNinjaSfx | null>(null);
  const phaseRef = useRef<GamePhase>(phase);
  const rulesPausedRef = useRef(false);
  const keysRef = useRef({ left: false, right: false });
  const cameraActiveRef = useRef(false);

  // Parallel mouse/touch drag slash input ref (works with or without webcam)
  const mouseInputRef = useRef<{
    isDown: boolean;
    pendingSegments: Array<{
      x: number;
      y: number;
      t: number;
      resetTrail?: boolean;
    }>;
  }>({
    isDown: false,
    pendingSegments: [],
  });

  const vision = useVisionPipeline({
    enabled: cameraWanted,
    enableLandmarkers: true,
  });

  useEffect(() => {
    cameraActiveRef.current = vision.cameraActive;
  }, [vision.cameraActive]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    rulesPausedRef.current = showRulesModal;
  }, [showRulesModal]);

  // Procedural Web Audio SFX instance (strictly disposed on unmount)
  useEffect(() => {
    const sfx = new AirNinjaSfx();
    sfxRef.current = sfx;
    return () => {
      sfx.dispose();
      sfxRef.current = null;
    };
  }, []);

  useEffect(() => {
    sfxRef.current?.setMuted(sfxMuted);
  }, [sfxMuted]);

  const startGame = useCallback(() => {
    setShowRulesModal(false);
    setSummary(null);
    setHud({
      elapsedSec: 0,
      timeLeftSec: AIR_NINJA_DURATION_SEC,
      lungHp: 100,
      score: 0,
      combo: 0,
      maxCombo: 0,
      pm25DestroyedUg: 0,
      no2Dodged: 0,
      stage: stages[0],
      bossActive: false,
      bossDefeated: false,
      bossEnraged: false,
      bossHp: BOSS_CORE_MAX_HP,
      bossMaxHp: BOSS_CORE_MAX_HP,
      bossBannerVi: null,
      hasFace: vision.telemetryRef.current.hasFace,
      handsCount: vision.telemetryRef.current.indexFingerTips.length,
      inferFps: vision.telemetryRef.current.inferenceFps,
    });
    setPhase('playing');
  }, [stages, vision.telemetryRef]);

  // Keyboard fallback controls: ←/→ (or A/D) move Breathing Zone, Space/Enter start, Esc closes
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (rulesPausedRef.current) {
          setShowRulesModal(false);
          return;
        }
        vision.stopCamera();
        onClose?.();
        return;
      }

      if (shouldIgnoreModeShortcut(event.target)) return;

      const key = event.key.toLowerCase();
      if (event.key === 'ArrowLeft' || key === 'a') {
        event.preventDefault();
        keysRef.current.left = true;
      } else if (event.key === 'ArrowRight' || key === 'd') {
        event.preventDefault();
        keysRef.current.right = true;
      } else if (
        (event.key === ' ' || event.key === 'Enter') &&
        phaseRef.current !== 'playing' &&
        !rulesPausedRef.current
      ) {
        event.preventDefault();
        startGame();
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (event.key === 'ArrowLeft' || key === 'a') {
        keysRef.current.left = false;
      } else if (event.key === 'ArrowRight' || key === 'd') {
        keysRef.current.right = false;
      }
    };

    const handleBlur = () => {
      keysRef.current.left = false;
      keysRef.current.right = false;
      mouseInputRef.current.isDown = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [onClose, startGame, vision]);

  // Pointer/Mouse drag handlers for parallel slashing fallback on Canvas
  const toCanvasLocalCoords = useCallback(
    (clientX: number, clientY: number): Point2D | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        x: clientX - rect.left,
        y: clientY - rect.top,
      };
    },
    [],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      const pos = toCanvasLocalCoords(event.clientX, event.clientY);
      if (!pos) return;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
      mouseInputRef.current.isDown = true;
      mouseInputRef.current.pendingSegments.push({
        x: pos.x,
        y: pos.y,
        t: performance.now(),
        resetTrail: true,
      });
    },
    [toCanvasLocalCoords],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (!mouseInputRef.current.isDown) return;
      const pos = toCanvasLocalCoords(event.clientX, event.clientY);
      if (!pos) return;
      mouseInputRef.current.pendingSegments.push({
        x: pos.x,
        y: pos.y,
        t: performance.now(),
      });
    },
    [toCanvasLocalCoords],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      mouseInputRef.current.isDown = false;
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore release error
      }
    },
    [],
  );

  // Dedicated 60 FPS Canvas 2D simulation & rendering loop (decoupled from 25 FPS CV inference)
  useEffect(() => {
    let rafId = 0;
    let lastNow = performance.now();
    let hudSyncAt = 0;
    let lastCvTimestamp = -1;
    let nextEntityId = 1;

    // Mutable high-frequency gameplay state (zero React state thrash during 60 FPS loop)
    let elapsedSec = 0;
    let lungHp = 100;
    let score = 0;
    let combo = 0;
    let maxCombo = 0;
    let comboDecaySec = 0;
    let pm25SlashedCount = 0;
    let pm25DestroyedUg = 0;
    let no2Dodged = 0;
    let no2Mistakes = 0;
    let healsSliced = 0;
    let bossAlertTriggered = false;
    let bossPurpleFlash = 0;
    let skyClearedBlend = 0;
    let damageFlash = 0;
    let healFlash = 0;
    let screenShake = 0;
    let spawnAccumulator = 0;
    let healSpawnTimer = 2.6;
    let wasPlaying = false;

    // Breathing Zone (normalized fallback position + smoothed pixel center/radius)
    let fallbackZoneNormX = 0.5;
    let zonePxX = 0;
    let zonePxY = 0;
    let zoneRadiusPx = 64;
    let zoneInitialized = false;

    // 2 CV Hand Blades + 1 Parallel Mouse Blade
    const handBlades: [BladeSlotState, BladeSlotState] = [
      createBladeSlot('hand-0', '#22d3ee', '#67e8f9'),
      createBladeSlot('hand-1', '#2dd4bf', '#99f6e4'),
    ];
    const mouseBlade = createBladeSlot('mouse', '#38bdf8', '#bae6fd');

    const targets: FlyingTarget[] = [];
    const particles: BurstParticle[] = [];
    const slashSparks: SlashSpark[] = [];
    const shockwaves: ShockwaveRing[] = [];
    const callouts: FloatingCallout[] = [];

    const boss: BossCoreState = {
      active: false,
      defeated: false,
      enraged: false,
      x: 0,
      y: 0,
      radius: 68,
      hp: BOSS_CORE_MAX_HP,
      maxHp: BOSS_CORE_MAX_HP,
      hitsLanded: 0,
      hitFlash: 0,
      shake: 0,
      phase: 0,
      waveTimer: 0.7,
      waveCount: 0,
    };

    const resetRound = (w: number, h: number) => {
      elapsedSec = 0;
      lungHp = 100;
      score = 0;
      combo = 0;
      maxCombo = 0;
      comboDecaySec = 0;
      pm25SlashedCount = 0;
      pm25DestroyedUg = 0;
      no2Dodged = 0;
      no2Mistakes = 0;
      healsSliced = 0;
      bossAlertTriggered = false;
      bossPurpleFlash = 0;
      skyClearedBlend = 0;
      damageFlash = 0;
      healFlash = 0;
      screenShake = 0;
      spawnAccumulator = 0;
      healSpawnTimer = 2.6;
      fallbackZoneNormX = 0.5;
      zonePxX = w * 0.5;
      zonePxY = h * 0.66;
      zoneRadiusPx = clamp(Math.min(w, h) * 0.088, 44, 78);
      zoneInitialized = true;
      targets.length = 0;
      particles.length = 0;
      slashSparks.length = 0;
      shockwaves.length = 0;
      callouts.length = 0;
      boss.active = false;
      boss.defeated = false;
      boss.enraged = false;
      boss.hp = BOSS_CORE_MAX_HP;
      boss.hitsLanded = 0;
      boss.hitFlash = 0;
      boss.shake = 0;
      boss.phase = 0;
      boss.waveTimer = 0.65;
      boss.waveCount = 0;
      boss.x = w * 0.5;
      boss.y = h * 0.27;
      boss.radius = clamp(Math.min(w, h) * 0.125, 58, 90);
      handBlades[0].lastBossHitMs = 0;
      handBlades[1].lastBossHitMs = 0;
      mouseBlade.lastBossHitMs = 0;
    };

    const spawnBurst = (
      x: number,
      y: number,
      color: string,
      count: number,
      speedScale = 1,
    ) => {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (95 + Math.random() * 230) * speedScale;
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 40,
          color,
          size: 2.2 + Math.random() * 4.2,
          age: 0,
          maxAge: 0.38 + Math.random() * 0.34,
          gravity: 340,
        });
      }
    };

    const spawnSlashSpark = (a: Point2D, b: Point2D, color: string) => {
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      slashSparks.push({
        x: mx,
        y: my,
        angle,
        length: 54 + Math.random() * 26,
        color,
        age: 0,
        maxAge: 0.22,
      });
    };

    const addCallout = (
      text: string,
      x: number,
      y: number,
      color: string,
      scale = 1,
    ) => {
      callouts.push({
        text,
        x,
        y,
        color,
        age: 0,
        maxAge: 0.95,
        scale,
      });
    };

    const incrementCombo = () => {
      combo += 1;
      comboDecaySec = 2.6;
      if (combo > maxCombo) maxCombo = combo;
    };

    const spawnStageTarget = (
      stageId: NinjaStageDescriptor['id'],
      w: number,
      h: number,
    ) => {
      const refDim = Math.min(w, h);
      const id = nextEntityId++;

      if (stageId === 'hcm') {
        // Stage 1 — TP.HCM (0-10s): Moderate PM2.5 (26.33) + frequent fast orange NO2 traps (31.88)
        const isNo2 = Math.random() < 0.48;
        if (isNo2) {
          const fromSide = Math.random() < 0.65;
          const aimAtZone = Math.random() < 0.52;
          const startX = fromSide
            ? Math.random() < 0.5
              ? -24
              : w + 24
            : w * (0.14 + Math.random() * 0.72);
          const startY = fromSide ? h * (0.18 + Math.random() * 0.52) : -24;

          const targetX = aimAtZone
            ? zonePxX + (Math.random() - 0.5) * 44
            : w * (0.2 + Math.random() * 0.6);
          const targetY = aimAtZone
            ? zonePxY + (Math.random() - 0.5) * 32
            : h * (0.35 + Math.random() * 0.45);

          const dx = targetX - startX;
          const dy = targetY - startY;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const speed = refDim * (0.52 + Math.random() * 0.24);

          targets.push({
            id,
            kind: 'no2-trap',
            x: startX,
            y: startY,
            vx: (dx / dist) * speed,
            vy: (dy / dist) * speed,
            gravity: fromSide ? 55 : 100,
            homing: 0,
            radius: clamp(refDim * 0.046, 22, 33),
            ugMass: 31.88,
            phase: Math.random() * Math.PI * 2,
            rotation: 0,
            rotSpeed: (Math.random() - 0.5) * 3,
            nearMissedZone: false,
          });
        } else {
          // PM2.5 arc tossed upward like Fruit Ninja or drifting across
          const tossFromBottom = Math.random() < 0.55;
          const startX = w * (0.14 + Math.random() * 0.72);
          const startY = tossFromBottom ? h + 24 : -24;
          const vx =
            (w * 0.5 - startX) * (0.25 + Math.random() * 0.45) +
            (Math.random() - 0.5) * 140;
          const vy = tossFromBottom
            ? -(h * (0.98 + Math.random() * 0.22))
            : h * (0.22 + Math.random() * 0.16);

          targets.push({
            id,
            kind: 'pm25',
            x: startX,
            y: startY,
            vx,
            vy,
            gravity: tossFromBottom ? h * 0.78 : 80,
            homing: tossFromBottom ? 0 : 0.12,
            radius: clamp(refDim * 0.072, 34, 52),
            ugMass: 13.2,
            phase: Math.random() * Math.PI * 2,
            rotation: 0,
            rotSpeed: (Math.random() - 0.5) * 2.4,
            nearMissedZone: false,
          });
        }
        return;
      }

      if (stageId === 'hanoi') {
        // Stage 2 — Hà Nội (10-22s): Heavy PM2.5 rain (44.80) gently converging on nose-mouth zone
        const isNo2 = Math.random() < 0.14;
        if (isNo2) {
          const fromLeft = Math.random() < 0.5;
          const startX = fromLeft ? -24 : w + 24;
          const startY = h * (0.22 + Math.random() * 0.44);
          const dx = zonePxX - startX;
          const dy = zonePxY - startY;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const speed = refDim * (0.48 + Math.random() * 0.18);
          targets.push({
            id,
            kind: 'no2-trap',
            x: startX,
            y: startY,
            vx: (dx / dist) * speed,
            vy: (dy / dist) * speed,
            gravity: 35,
            homing: 0,
            radius: clamp(refDim * 0.046, 22, 32),
            ugMass: 27.14,
            phase: Math.random() * Math.PI * 2,
            rotation: 0,
            rotSpeed: (Math.random() - 0.5) * 3,
            nearMissedZone: false,
          });
        } else {
          // Dense PM2.5 spawning from top & side arcs, converging on Breathing Zone
          const edgeRoll = Math.random();
          let startX: number;
          let startY: number;
          if (edgeRoll < 0.65) {
            startX = w * (0.06 + Math.random() * 0.88);
            startY = -24;
          } else if (edgeRoll < 0.825) {
            startX = -24;
            startY = h * (0.08 + Math.random() * 0.45);
          } else {
            startX = w + 24;
            startY = h * (0.08 + Math.random() * 0.45);
          }

          const dx = zonePxX - startX + (Math.random() - 0.5) * 140;
          const dy = zonePxY - startY + (Math.random() - 0.5) * 80;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const speed = refDim * (0.32 + Math.random() * 0.22);

          targets.push({
            id,
            kind: 'pm25',
            x: startX,
            y: startY,
            vx: (dx / dist) * speed,
            vy: (dy / dist) * speed,
            gravity: 36,
            homing: 0.42, // Gentle convergence toward nose-mouth radar
            radius: clamp(refDim * 0.068, 32, 48),
            ugMass: 16.8,
            phase: Math.random() * Math.PI * 2,
            rotation: 0,
            rotSpeed: (Math.random() - 0.5) * 3,
            nearMissedZone: false,
          });
        }
        return;
      }

      // Stage 3 — Boss Hải Phòng: light celebratory PM2.5 if Boss already defeated
      if (boss.defeated) {
        const startX = w * (0.15 + Math.random() * 0.7);
        targets.push({
          id,
          kind: 'pm25',
          x: startX,
          y: h + 22,
          vx: (w * 0.5 - startX) * 0.35,
          vy: -(h * (0.95 + Math.random() * 0.15)),
          gravity: h * 0.78,
          homing: 0,
          radius: clamp(refDim * 0.07, 34, 50),
          ugMass: 12.0,
          phase: Math.random() * Math.PI * 2,
          rotation: 0,
          rotSpeed: 1.5,
          nearMissedZone: false,
        });
      }
    };

    const spawnHealPickup = (w: number, h: number) => {
      const refDim = Math.min(w, h);
      const isLeaf = Math.random() < 0.5;
      const startX = w * (0.16 + Math.random() * 0.68);
      targets.push({
        id: nextEntityId++,
        kind: isLeaf ? 'leaf' : 'raindrop',
        x: startX,
        y: -24,
        vx: (Math.random() - 0.5) * 70,
        vy: refDim * (0.24 + Math.random() * 0.1),
        gravity: 35,
        homing: 0,
        radius: clamp(refDim * 0.058, 28, 42),
        ugMass: 0,
        phase: Math.random() * Math.PI * 2,
        rotation: 0,
        rotSpeed: 0,
        nearMissedZone: false,
      });
    };

    const spawnBossDustWave = (w: number, h: number) => {
      const refDim = Math.min(w, h);
      boss.waveCount += 1;
      const isEnraged = boss.enraged;
      const count = isEnraged ? 4 : 3;
      const speedMult = isEnraged ? 1.22 : 1.0;

      for (let i = 0; i < count; i++) {
        const spreadAngle = (i - (count - 1) / 2) * (isEnraged ? 0.26 : 0.29);
        const baseDx = zonePxX - boss.x;
        const baseDy = zonePxY - boss.y;
        const baseAngle = Math.atan2(baseDy, baseDx) + spreadAngle;
        const speed = refDim * (0.45 + Math.random() * 0.13) * speedMult;

        targets.push({
          id: nextEntityId++,
          kind: 'boss-dust',
          x: boss.x + Math.cos(baseAngle) * (boss.radius * 0.65),
          y: boss.y + Math.sin(baseAngle) * (boss.radius * 0.65),
          vx: Math.cos(baseAngle) * speed,
          vy: Math.sin(baseAngle) * speed,
          gravity: 16,
          homing: isEnraged ? 0.48 : 0.38,
          radius: clamp(refDim * 0.058, 28, 42),
          ugMass: 14.5,
          phase: Math.random() * Math.PI * 2,
          rotation: 0,
          rotSpeed: (Math.random() - 0.5) * 4.5,
          nearMissedZone: false,
        });
      }

      // Boss fires a flanking orange NO2 guard trap every 2nd wave so players cannot blindly spam
      if (boss.waveCount % 2 === 0) {
        const flankDir = boss.waveCount % 4 === 0 ? 1 : -1;
        const aimX = clamp(zonePxX + flankDir * zoneRadiusPx * 1.15, 60, w - 60);
        const dx = aimX - boss.x;
        const dy = zonePxY - boss.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const no2Speed = refDim * (isEnraged ? 0.54 : 0.46);
        targets.push({
          id: nextEntityId++,
          kind: 'no2-trap',
          x: boss.x + flankDir * boss.radius * 0.72,
          y: boss.y + boss.radius * 0.35,
          vx: (dx / dist) * no2Speed,
          vy: (dy / dist) * no2Speed,
          gravity: 28,
          homing: 0,
          radius: clamp(refDim * 0.045, 22, 32),
          ugMass: 35.73,
          phase: Math.random() * Math.PI * 2,
          rotation: 0,
          rotSpeed: flankDir * 3.5,
          nearMissedZone: false,
        });
      }

      // Keep canvas clean if viewport is tiny
      if (targets.length > 30 && w > 0 && h > 0) {
        targets.splice(0, targets.length - 30);
      }
    };

    /**
     * Evaluates continuous live blade contact & swept motion (A -> B + live energy blade edge)
     * against all flying targets and the Boss Core — no harsh swipe-speed gate required.
     */
    const evaluateLiveBlade = (
      blade: BladeSlotState,
      a: Point2D,
      b: Point2D,
      dtSec: number,
      arenaRefPx: number,
      nowMs: number,
      w: number,
      h: number,
    ) => {
      const speedNorm = computeNormalizedSlashSpeed(a, b, dtSec, arenaRefPx);
      if (speedNorm >= WHOOSH_SPEED_THRESHOLD) {
        sfxRef.current?.playWhoosh(Math.min(1.6, speedNorm / 1.4));
      }

      if (phaseRef.current !== 'playing' || rulesPausedRef.current) return;

      const tipEnd = computeBladeTipEnd(blade);
      const hasBladeEdge =
        blade.hasPalm && Math.hypot(tipEnd.x - b.x, tipEnd.y - b.y) > 4;

      // 1) Check continuous collision against all flying targets
      for (let i = targets.length - 1; i >= 0; i--) {
        const t = targets[i];
        const center = { x: t.x, y: t.y };

        let hit: boolean;
        if (t.kind === 'no2-trap') {
          // Fair, crisp core hitbox on fingertip sweep so dodging orange NO2 traps feels accurate
          hit = segmentIntersectsCircle(a, b, center, t.radius * 0.85);
        } else {
          // Generous hitbox for PM2.5, Boss dust, and healing items across both sweep & live blade
          const hitRadius = t.radius + 14;
          hit =
            segmentIntersectsCircle(a, b, center, hitRadius) ||
            (hasBladeEdge &&
              segmentIntersectsCircle(b, tipEnd, center, hitRadius));
        }

        if (!hit) {
          continue;
        }

        targets.splice(i, 1);

        if (t.kind === 'pm25' || t.kind === 'boss-dust') {
          incrementCombo();
          const mult = computeComboMultiplier(combo);
          const pts = Math.round((t.kind === 'boss-dust' ? 65 : 50) * mult);
          score += pts;
          pm25SlashedCount += 1;
          pm25DestroyedUg += t.ugMass;
          sfxRef.current?.playSliceDust(combo);
          spawnSlashSpark(a, hasBladeEdge ? tipEnd : b, '#67e8f9');
          spawnBurst(
            t.x,
            t.y,
            t.kind === 'boss-dust' ? '#e879f9' : '#34d399',
            13,
            1.1,
          );
          spawnBurst(t.x, t.y, '#67e8f9', 6, 0.9);
          addCallout(
            combo >= 3 ? `+${pts} · ${combo}x!` : `+${pts}`,
            t.x,
            t.y - 12,
            combo >= 6 ? '#67e8f9' : '#7ee0a3',
            combo >= 6 ? 1.15 : 1,
          );
        } else if (t.kind === 'no2-trap') {
          // FORBIDDEN: slicing/touching NO2 causes orange explosion, breaks combo, damages Lung HP
          combo = 0;
          comboDecaySec = 0;
          no2Mistakes += 1;
          lungHp = Math.max(0, lungHp - 14);
          damageFlash = 1;
          screenShake = 1;
          sfxRef.current?.playNo2Explosion();
          spawnBurst(t.x, t.y, '#fb923c', 22, 1.35);
          spawnBurst(t.x, t.y, '#f97316', 12, 0.9);
          shockwaves.push({
            x: t.x,
            y: t.y,
            radius: t.radius,
            maxRadius: t.radius * 4.2,
            color: '#fb923c',
            age: 0,
            maxAge: 0.42,
            lineWidth: 5,
          });
          addCallout('CẤM CHÉM NO₂! -14 HP', t.x, t.y - 14, '#fb923c', 1.2);
        } else {
          // Raindrop / Leaf -> Heal Lung HP
          healsSliced += 1;
          incrementCombo();
          lungHp = Math.min(100, lungHp + 10);
          score += 75;
          healFlash = 0.85;
          sfxRef.current?.playHealPickup();
          spawnSlashSpark(a, hasBladeEdge ? tipEnd : b, '#7ee0a3');
          spawnBurst(
            t.x,
            t.y,
            t.kind === 'raindrop' ? '#38bdf8' : '#34d399',
            14,
            1.0,
          );
          addCallout(
            t.kind === 'raindrop' ? 'MƯA SẠCH +10 HP' : 'LÁ XANH +10 HP',
            t.x,
            t.y - 12,
            '#34d399',
            1.1,
          );
        }
      }

      // 2) Check collision against Boss Hải Phòng Core (active 2-hand slashing hits 2.3x faster than holding)
      const bossCooldownMs =
        speedNorm >= BOSS_FRENZY_SPEED_THRESHOLD ? 145 : 340;
      const bossCenter = { x: boss.x, y: boss.y };
      const bossHitRadius = boss.radius + 14;
      const hitsBoss =
        boss.active &&
        !boss.defeated &&
        nowMs - blade.lastBossHitMs >= bossCooldownMs &&
        (segmentIntersectsCircle(a, b, bossCenter, bossHitRadius) ||
          (hasBladeEdge &&
            segmentIntersectsCircle(b, tipEnd, bossCenter, bossHitRadius)));

      if (hitsBoss) {
        blade.lastBossHitMs = nowMs;
        boss.hp = Math.max(0, boss.hp - 1);
        boss.hitsLanded += 1;
        boss.hitFlash = 1;
        boss.shake = 1;

        incrementCombo();
        const mult = computeComboMultiplier(combo);
        const hitScore = Math.round(55 * mult);
        score += hitScore;
        pm25DestroyedUg += BOSS_PM25_MASS_UG / BOSS_CORE_MAX_HP;

        spawnSlashSpark(a, hasBladeEdge ? tipEnd : b, '#ffffff');
        spawnBurst(
          boss.x,
          boss.y,
          boss.enraged ? '#fb7185' : '#e879f9',
          10,
          1.15,
        );
        spawnBurst(boss.x, boss.y, '#22d3ee', 8, 1.1);

        // Trigger Phase 2 Enrage when Boss drops to <= 50% HP!
        if (!boss.enraged && boss.hp > 0 && boss.hp <= BOSS_ENRAGE_HP_THRESHOLD) {
          boss.enraged = true;
          bossPurpleFlash = 1;
          screenShake = 1;
          sfxRef.current?.playBossAlert();
          shockwaves.push({
            x: boss.x,
            y: boss.y,
            radius: boss.radius,
            maxRadius: Math.hypot(w, h) * 0.72,
            color: '#f43f5e',
            age: 0,
            maxAge: 0.65,
            lineWidth: 8,
          });
          addCallout(
            '⚡ BOSS CUỒNG NỘ! SÓNG BỤI TĂNG TỐC!',
            w * 0.5,
            h * 0.42,
            '#fb7185',
            1.35,
          );
        }

        if (boss.hp <= 0) {
          // BOSS SHATTERED -> SKY-CLEARING EFFECT + MASSIVE BONUS!
          boss.defeated = true;
          boss.active = false;
          boss.enraged = false;
          score += BOSS_DEFEAT_BONUS_SCORE;
          lungHp = Math.min(100, lungHp + BOSS_DEFEAT_HEAL_HP);
          healFlash = 1;
          screenShake = 0.9;
          sfxRef.current?.playBossDefeat();

          // Expanding sky-clearing shockwaves
          shockwaves.push(
            {
              x: boss.x,
              y: boss.y,
              radius: boss.radius,
              maxRadius: Math.hypot(w, h) * 1.1,
              color: '#34d399',
              age: 0,
              maxAge: 0.95,
              lineWidth: 10,
            },
            {
              x: boss.x,
              y: boss.y,
              radius: boss.radius * 0.6,
              maxRadius: Math.hypot(w, h) * 0.9,
              color: '#38bdf8',
              age: 0,
              maxAge: 0.8,
              lineWidth: 6,
            },
          );

          spawnBurst(boss.x, boss.y, '#7ee0a3', 38, 1.7);
          spawnBurst(boss.x, boss.y, '#38bdf8', 32, 1.5);
          spawnBurst(boss.x, boss.y, '#f5d0fe', 20, 1.3);

          // Vaporize all remaining hostile targets on screen cleanly
          for (let i = targets.length - 1; i >= 0; i--) {
            const rem = targets[i];
            if (rem.kind === 'pm25' || rem.kind === 'boss-dust') {
              pm25DestroyedUg += rem.ugMass;
              pm25SlashedCount += 1;
            }
            spawnBurst(rem.x, rem.y, '#67e8f9', 8, 0.9);
            targets.splice(i, 1);
          }

          addCallout(
            `ĐÃ HẠ BOSS HẢI PHÒNG! +${BOSS_DEFEAT_BONUS_SCORE}`,
            w * 0.5,
            h * 0.34,
            '#7ee0a3',
            1.45,
          );
        } else {
          sfxRef.current?.playBossHit(boss.hp / boss.maxHp);
          addCallout(
            `CHÉM LÕI BÃO! (${boss.hp}/${boss.maxHp})`,
            boss.x + (Math.random() - 0.5) * 60,
            boss.y - boss.radius * 0.7,
            '#67e8f9',
            1.08,
          );
        }
      }
    };

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);

      const dtSec = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth || 960;
      const cssH = canvas.clientHeight || 540;
      const targetW = Math.max(1, Math.round(cssW * dpr));
      const targetH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const arenaRefPx = Math.min(cssW, cssH);
      const videoEl = vision.videoRef.current;
      const vidW = videoEl?.videoWidth || 640;
      const vidH = videoEl?.videoHeight || 480;

      const isPlaying = phaseRef.current === 'playing';
      if (isPlaying && !wasPlaying) {
        resetRound(cssW, cssH);
      }
      wasPlaying = isPlaying;

      if (!zoneInitialized) {
        zonePxX = cssW * 0.5;
        zonePxY = cssH * 0.66;
        zoneRadiusPx = clamp(arenaRefPx * 0.088, 44, 78);
        zoneInitialized = true;
      }

      const telemetry = vision.telemetryRef.current;
      const camActive = cameraActiveRef.current;

      // 1) Update Breathing Zone (FaceLandmarker nose-mouth radar OR ←/→ keyboard fallback)
      const faceZone = camActive ? telemetry.noseMouthZone : null;
      if (faceZone) {
        const projected = projectWebcamNormToCanvasPx(
          faceZone.centerX,
          faceZone.centerY,
          vidW,
          vidH,
          cssW,
          cssH,
        );
        const videoScale = Math.max(cssW / vidW, cssH / vidH) * Math.min(vidW, vidH);
        const adaptiveRadius = clamp(
          faceZone.radius * videoScale * 0.72,
          arenaRefPx * 0.068,
          arenaRefPx * 0.118,
        );
        const smooth = 1 - Math.exp(-15 * dtSec);
        zonePxX += (clamp(projected.x, 42, cssW - 42) - zonePxX) * smooth;
        zonePxY += (clamp(projected.y, 64, cssH - 54) - zonePxY) * smooth;
        zoneRadiusPx += (adaptiveRadius - zoneRadiusPx) * smooth;
      } else {
        const keyDir =
          (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
        if (keyDir !== 0) {
          fallbackZoneNormX = clamp(
            fallbackZoneNormX + keyDir * 0.76 * dtSec,
            0.12,
            0.88,
          );
        }
        const smooth = 1 - Math.exp(-16 * dtSec);
        zonePxX += (fallbackZoneNormX * cssW - zonePxX) * smooth;
        zonePxY += (cssH * 0.67 - zonePxY) * smooth;
        zoneRadiusPx +=
          (clamp(arenaRefPx * 0.085, 44, 74) - zoneRadiusPx) * smooth;
      }

      // 2) Ingest new CV HandLandmarker fingertip + palm landmarks (up to 2 hands)
      if (camActive && telemetry.timestampMs !== lastCvTimestamp) {
        lastCvTimestamp = telemetry.timestampMs;

        const incoming = telemetry.indexFingerTips.map((tip) => ({
          tip: projectWebcamNormToCanvasPx(tip.x, tip.y, vidW, vidH, cssW, cssH),
          palm: projectWebcamNormToCanvasPx(
            tip.palmX,
            tip.palmY,
            vidW,
            vidH,
            cssW,
            cssH,
          ),
        }));

        // Assign 1 or 2 incoming hands to handBlades[0..1] minimizing cross-slot swaps
        const assignments: Array<{
          slotIdx: 0 | 1;
          tip: Point2D;
          palm: Point2D;
        }> = [];
        if (incoming.length === 1) {
          const item = incoming[0];
          const b0Active =
            handBlades[0].active && now - handBlades[0].lastSeenMs < HAND_PERSISTENCE_MS;
          const b1Active =
            handBlades[1].active && now - handBlades[1].lastSeenMs < HAND_PERSISTENCE_MS;
          if (b0Active && b1Active) {
            const d0 = Math.hypot(
              item.tip.x - handBlades[0].targetX,
              item.tip.y - handBlades[0].targetY,
            );
            const d1 = Math.hypot(
              item.tip.x - handBlades[1].targetX,
              item.tip.y - handBlades[1].targetY,
            );
            assignments.push({
              slotIdx: d0 <= d1 ? 0 : 1,
              tip: item.tip,
              palm: item.palm,
            });
          } else if (b1Active && !b0Active) {
            assignments.push({ slotIdx: 1, tip: item.tip, palm: item.palm });
          } else {
            assignments.push({ slotIdx: 0, tip: item.tip, palm: item.palm });
          }
        } else if (incoming.length >= 2) {
          const i0 = incoming[0];
          const i1 = incoming[1];
          const b0Active =
            handBlades[0].active && now - handBlades[0].lastSeenMs < HAND_PERSISTENCE_MS;
          const b1Active =
            handBlades[1].active && now - handBlades[1].lastSeenMs < HAND_PERSISTENCE_MS;
          if (b0Active || b1Active) {
            const directCost =
              (b0Active
                ? Math.hypot(
                    i0.tip.x - handBlades[0].targetX,
                    i0.tip.y - handBlades[0].targetY,
                  )
                : 0) +
              (b1Active
                ? Math.hypot(
                    i1.tip.x - handBlades[1].targetX,
                    i1.tip.y - handBlades[1].targetY,
                  )
                : 0);
            const swappedCost =
              (b0Active
                ? Math.hypot(
                    i1.tip.x - handBlades[0].targetX,
                    i1.tip.y - handBlades[0].targetY,
                  )
                : 0) +
              (b1Active
                ? Math.hypot(
                    i0.tip.x - handBlades[1].targetX,
                    i0.tip.y - handBlades[1].targetY,
                  )
                : 0);
            if (swappedCost < directCost) {
              assignments.push(
                { slotIdx: 0, tip: i1.tip, palm: i1.palm },
                { slotIdx: 1, tip: i0.tip, palm: i0.palm },
              );
            } else {
              assignments.push(
                { slotIdx: 0, tip: i0.tip, palm: i0.palm },
                { slotIdx: 1, tip: i1.tip, palm: i1.palm },
              );
            }
          } else {
            assignments.push(
              { slotIdx: 0, tip: i0.tip, palm: i0.palm },
              { slotIdx: 1, tip: i1.tip, palm: i1.palm },
            );
          }
        }

        const maxJumpPx = Math.max(cssW, cssH) * 0.4;
        for (const { slotIdx, tip, palm } of assignments) {
          const blade = handBlades[slotIdx];
          const wasActive =
            blade.active && now - blade.lastSeenMs < HAND_PERSISTENCE_MS;
          const jumpDist = wasActive
            ? Math.hypot(tip.x - blade.x, tip.y - blade.y)
            : 0;

          blade.targetX = tip.x;
          blade.targetY = tip.y;
          blade.targetPalmX = palm.x;
          blade.targetPalmY = palm.y;
          blade.hasPalm = true;
          blade.lastSeenMs = now;
          blade.active = true;

          if (!wasActive || jumpDist > maxJumpPx) {
            // Snap cleanly on fresh hand entry so blade never stretches across the whole screen
            blade.x = tip.x;
            blade.y = tip.y;
            blade.prevX = tip.x;
            blade.prevY = tip.y;
            blade.palmX = palm.x;
            blade.palmY = palm.y;
            blade.trail = [{ x: tip.x, y: tip.y, t: now }];
          }
        }
      }

      // 2b) Continuously track & evaluate both live hand blades at full 60 FPS
      const trackSmooth = 1 - Math.exp(-32 * dtSec);
      for (const blade of handBlades) {
        if (!camActive || !blade.active || now - blade.lastSeenMs > HAND_PERSISTENCE_MS) {
          blade.active = false;
          continue;
        }
        blade.prevX = blade.x;
        blade.prevY = blade.y;
        blade.x += (blade.targetX - blade.x) * trackSmooth;
        blade.y += (blade.targetY - blade.y) * trackSmooth;
        blade.palmX += (blade.targetPalmX - blade.palmX) * trackSmooth;
        blade.palmY += (blade.targetPalmY - blade.palmY) * trackSmooth;

        const moveDist = Math.hypot(blade.x - blade.prevX, blade.y - blade.prevY);
        if (moveDist >= 1.5 || blade.trail.length === 0) {
          blade.trail = pushBladeTrailSample(
            blade.trail,
            { x: blade.x, y: blade.y, t: now },
            MAX_BLADE_TRAIL_POINTS,
            BLADE_TRAIL_TTL_MS,
          );
        }

        evaluateLiveBlade(
          blade,
          { x: blade.prevX, y: blade.prevY },
          { x: blade.x, y: blade.y },
          dtSec,
          arenaRefPx,
          now,
          cssW,
          cssH,
        );
      }

      // 3) Process parallel Mouse / Touch drag blade continuously at 60 FPS
      const pendingMouse = mouseInputRef.current.pendingSegments;
      if (pendingMouse.length > 0) {
        for (const seg of pendingMouse) {
          if (seg.resetTrail || !mouseBlade.active) {
            mouseBlade.x = seg.x;
            mouseBlade.y = seg.y;
            mouseBlade.prevX = seg.x;
            mouseBlade.prevY = seg.y;
            mouseBlade.targetX = seg.x;
            mouseBlade.targetY = seg.y;
            mouseBlade.trail = [{ x: seg.x, y: seg.y, t: seg.t }];
            mouseBlade.lastSeenMs = seg.t;
            mouseBlade.active = true;
          } else {
            const segDt = clamp(
              (seg.t - mouseBlade.lastSeenMs) / 1000,
              0.004,
              0.08,
            );
            mouseBlade.prevX = mouseBlade.x;
            mouseBlade.prevY = mouseBlade.y;
            mouseBlade.x = seg.x;
            mouseBlade.y = seg.y;
            mouseBlade.targetX = seg.x;
            mouseBlade.targetY = seg.y;
            mouseBlade.lastSeenMs = seg.t;
            mouseBlade.active = true;

            mouseBlade.trail = pushBladeTrailSample(
              mouseBlade.trail,
              { x: seg.x, y: seg.y, t: seg.t },
              MAX_BLADE_TRAIL_POINTS,
              BLADE_TRAIL_TTL_MS,
            );

            evaluateLiveBlade(
              mouseBlade,
              { x: mouseBlade.prevX, y: mouseBlade.prevY },
              { x: mouseBlade.x, y: mouseBlade.y },
              segDt,
              arenaRefPx,
              now,
              cssW,
              cssH,
            );
          }
        }
        pendingMouse.length = 0;
      } else if (mouseInputRef.current.isDown && mouseBlade.active) {
        // Keep held cursor continuously slicing incoming PM2.5 even when steady
        evaluateLiveBlade(
          mouseBlade,
          { x: mouseBlade.x, y: mouseBlade.y },
          { x: mouseBlade.x, y: mouseBlade.y },
          dtSec,
          arenaRefPx,
          now,
          cssW,
          cssH,
        );
      }

      if (!mouseInputRef.current.isDown) {
        mouseBlade.active = false;
      }

      // Expire old points from ribbon trails smoothly without hiding live tracked blades
      for (const blade of [handBlades[0], handBlades[1], mouseBlade]) {
        if (blade.trail.length > 0) {
          const cutoff = now - BLADE_TRAIL_TTL_MS;
          blade.trail = blade.trail.filter((pt) => pt.t >= cutoff);
        }
      }

      // 4) Step gameplay simulation when actively playing (paused while Rules modal is open)
      const currentStage = getNinjaStageForElapsed(elapsedSec, stages);
      let bossBannerVi: string | null = null;

      if (isPlaying && !rulesPausedRef.current) {
        elapsedSec += dtSec;
        const stageNow = getNinjaStageForElapsed(elapsedSec, stages);

        // Decay combo timer gently if player stops slashing for > 2.6s
        if (combo > 0) {
          comboDecaySec -= dtSec;
          if (comboDecaySec <= 0) {
            combo = 0;
          }
        }

        // Trigger Stage 3 Boss Hải Phòng at t = 22s
        if (stageNow.id === 'boss-haiphong' && !bossAlertTriggered) {
          bossAlertTriggered = true;
          bossPurpleFlash = 1;
          screenShake = 0.85;
          boss.active = true;
          boss.defeated = false;
          boss.x = cssW * 0.5;
          boss.y = cssH * 0.27;
          boss.radius = clamp(arenaRefPx * 0.125, 58, 90);
          boss.waveTimer = 0.8;
          sfxRef.current?.playBossAlert();
          addCallout(
            'CẢNH BÁO BOSS HẢI PHÒNG 19/05/2023!',
            cssW * 0.5,
            cssH * 0.44,
            '#e879f9',
            1.35,
          );
        }

        if (stageNow.id === 'boss-haiphong' && !boss.defeated) {
          bossBannerVi = `BOSS ${datasetStats.bossDateVi} • US AQI ${datasetStats.bossUsAqi.toFixed(2)} • PM2.5 ${datasetStats.bossPm25.toFixed(2)} µg/m³`;
        }

        // Spawn targets according to stage cadence
        const spawnInterval =
          stageNow.id === 'hcm'
            ? 0.56
            : stageNow.id === 'hanoi'
              ? 0.34
              : boss.defeated
                ? 0.72
                : 99; // Boss manages its own dust waves while alive

        spawnAccumulator += dtSec;
        if (spawnAccumulator >= spawnInterval) {
          spawnAccumulator = 0;
          spawnStageTarget(stageNow.id, cssW, cssH);
        }

        // Stage 2 (Hà Nội) + Stage 3 (when HP low): drop healing raindrops / green leaves
        if (
          stageNow.id === 'hanoi' ||
          (stageNow.id === 'boss-haiphong' && !boss.defeated && lungHp < 72)
        ) {
          healSpawnTimer -= dtSec;
          if (healSpawnTimer <= 0) {
            spawnHealPickup(cssW, cssH);
            healSpawnTimer = stageNow.id === 'hanoi' ? 2.75 : 4.2;
          }
        }

        // Boss Hải Phòng Core movement & dust wave attacks (Phase 2 Enrage speeds up + figure-8 dodge)
        if (boss.active && !boss.defeated) {
          const moveSpeed = boss.enraged ? 1.75 : 1.18;
          boss.phase += dtSec * moveSpeed;
          boss.radius = clamp(arenaRefPx * 0.125, 58, 90);
          boss.x =
            cssW * 0.5 +
            Math.sin(boss.phase * 1.15) * (cssW * (boss.enraged ? 0.32 : 0.27));
          boss.y =
            cssH * 0.28 +
            Math.sin(boss.phase * 2.3) * (cssH * (boss.enraged ? 0.08 : 0.052));
          boss.hitFlash = Math.max(0, boss.hitFlash - dtSec * 6.5);
          boss.shake = Math.max(0, boss.shake - dtSec * 5.2);

          boss.waveTimer -= dtSec;
          if (boss.waveTimer <= 0) {
            spawnBossDustWave(cssW, cssH);
            boss.waveTimer = boss.enraged ? 0.82 : 1.05;
          }
        }

        if (boss.defeated) {
          skyClearedBlend = Math.min(1, skyClearedBlend + dtSec * 1.4);
        }

        // Update all flying targets & check Breathing Zone collision / NO2 dodge
        for (let i = targets.length - 1; i >= 0; i--) {
          const t = targets[i];

          // Gentle homing toward nose-mouth radar in Hà Nội / Boss waves
          if (t.homing > 0) {
            const dx = zonePxX - t.x;
            const dy = zonePxY - t.y;
            const dist = Math.max(1, Math.hypot(dx, dy));
            const pull = arenaRefPx * 0.34 * t.homing * dtSec;
            t.vx += (dx / dist) * pull;
            t.vy += (dy / dist) * pull;
          }

          t.vy += t.gravity * dtSec;
          t.x += t.vx * dtSec;
          t.y += t.vy * dtSec;
          t.rotation += t.rotSpeed * dtSec;

          // Distance to Breathing Zone radar (kept fair as dust orbs are visually larger)
          const distZone = Math.hypot(t.x - zonePxX, t.y - zonePxY);
          const hitDist = zoneRadiusPx * 0.8 + t.radius * 0.55;

          if (
            t.kind === 'no2-trap' &&
            !t.nearMissedZone &&
            distZone < zoneRadiusPx * 1.75 &&
            distZone > hitDist
          ) {
            t.nearMissedZone = true;
          }

          if (distZone <= hitDist) {
            targets.splice(i, 1);
            if (t.kind === 'no2-trap') {
              lungHp = Math.max(0, lungHp - 12);
              combo = 0;
              comboDecaySec = 0;
              damageFlash = 0.95;
              screenShake = 0.75;
              sfxRef.current?.playLungHit();
              spawnBurst(zonePxX, zonePxY, '#fb923c', 16, 1.0);
              addCallout('HÍT KHÍ NO₂! -12 HP', zonePxX, zonePxY - zoneRadiusPx, '#fb923c', 1.12);
            } else if (t.kind === 'pm25' || t.kind === 'boss-dust') {
              const dmg = t.kind === 'boss-dust' ? (boss.enraged ? 14 : 12) : 7;
              lungHp = Math.max(0, lungHp - dmg);
              combo = 0;
              comboDecaySec = 0;
              damageFlash = 0.75;
              screenShake = 0.5;
              sfxRef.current?.playLungHit();
              spawnBurst(
                zonePxX,
                zonePxY,
                t.kind === 'boss-dust' ? '#c084fc' : '#f43f5e',
                10,
                0.85,
              );
              addCallout(
                `HÍT BỤI MỊN! -${dmg} HP`,
                zonePxX,
                zonePxY - zoneRadiusPx,
                '#fb7185',
                1.0,
              );
            } else {
              // Touching a healing raindrop/leaf gently heals too!
              healsSliced += 1;
              lungHp = Math.min(100, lungHp + 8);
              healFlash = 0.75;
              sfxRef.current?.playHealPickup();
              spawnBurst(zonePxX, zonePxY, '#34d399', 10, 0.8);
              addCallout('+8 HP HÔ HẤP', zonePxX, zonePxY - zoneRadiusPx, '#34d399', 1.0);
            }
            continue;
          }

          // Off-screen pruning (+ credit NO2 traps dodged safely!)
          const margin = 95;
          if (
            t.x < -margin ||
            t.x > cssW + margin ||
            t.y < -margin - 40 ||
            t.y > cssH + margin
          ) {
            if (t.kind === 'no2-trap') {
              no2Dodged += 1;
              if (t.nearMissedZone) {
                score += 40;
                addCallout(
                  'NÉ NO₂ CHUẨN! +40',
                  clamp(t.x, 90, cssW - 90),
                  clamp(t.y, 80, cssH - 80),
                  '#7ee0a3',
                  0.95,
                );
              }
            }
            targets.splice(i, 1);
          }
        }

        // Check round finish (35s elapsed OR Lung HP depleted)
        if (elapsedSec >= AIR_NINJA_DURATION_SEC || lungHp <= 0) {
          const finalSummary = buildAirNinjaSummary(
            {
              score,
              maxCombo,
              pm25SlashedCount,
              pm25DestroyedUg,
              no2Dodged,
              no2Mistakes,
              healsSliced,
              bossDefeated: boss.defeated,
              bossHitsLanded: boss.hitsLanded,
              bossReached: bossAlertTriggered,
              lungHp,
              survivedSec: elapsedSec,
            },
            bundle,
          );
          phaseRef.current = 'finished';
          setSummary(finalSummary);
          setPhase('finished');
        }
      }

      // Decay visual flashes & FX
      bossPurpleFlash = Math.max(0, bossPurpleFlash - dtSec * 1.45);
      damageFlash = Math.max(0, damageFlash - dtSec * 2.8);
      healFlash = Math.max(0, healFlash - dtSec * 2.5);
      screenShake = Math.max(0, screenShake - dtSec * 3.8);

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dtSec;
        if (p.age >= p.maxAge) {
          particles.splice(i, 1);
          continue;
        }
        p.vy += p.gravity * dtSec;
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
      }

      for (let i = slashSparks.length - 1; i >= 0; i--) {
        const sp = slashSparks[i];
        sp.age += dtSec;
        if (sp.age >= sp.maxAge) {
          slashSparks.splice(i, 1);
        }
      }

      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.age += dtSec;
        if (sw.age >= sw.maxAge) {
          shockwaves.splice(i, 1);
          continue;
        }
        const prog = sw.age / sw.maxAge;
        sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, dtSec * 8 + prog * 0.1);
      }

      for (let i = callouts.length - 1; i >= 0; i--) {
        const c = callouts[i];
        c.age += dtSec;
        c.y -= 36 * dtSec;
        if (c.age >= c.maxAge) {
          callouts.splice(i, 1);
        }
      }

      // 5) RENDER 60 FPS CANVAS 2D SCENE
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      if (screenShake > 0.02) {
        const mag = 9 * screenShake;
        ctx.translate(
          (Math.random() - 0.5) * mag,
          (Math.random() - 0.5) * mag,
        );
      }

      const activeStage = isPlaying
        ? getNinjaStageForElapsed(elapsedSec, stages)
        : currentStage;

      // Backdrop: translucent stage atmospheric veil over webcam OR full gradient when camera off
      if (!camActive) {
        const bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
        if (skyClearedBlend > 0.1) {
          bgGrad.addColorStop(0, '#082f49');
          bgGrad.addColorStop(1, '#064e3b');
        } else {
          bgGrad.addColorStop(0, activeStage.skyTopHex);
          bgGrad.addColorStop(1, activeStage.skyBottomHex);
        }
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, cssW, cssH);

        // Subtle tactical arena grid in fallback mode
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
        ctx.lineWidth = 1;
        const step = 48;
        for (let gx = 0; gx < cssW; gx += step) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, cssH);
          ctx.stroke();
        }
        for (let gy = 0; gy < cssH; gy += step) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(cssW, gy);
          ctx.stroke();
        }
      } else {
        // Stage-reactive subtle tint over live mirrored webcam for crisp contrast
        ctx.fillStyle =
          skyClearedBlend > 0.25
            ? `rgba(14, 165, 233, ${0.14 * skyClearedBlend})`
            : activeStage.veilRgba;
        ctx.fillRect(0, 0, cssW, cssH);

        // Edge vignette so HUD & blades read sharply against bright rooms
        const vig = ctx.createRadialGradient(
          cssW * 0.5,
          cssH * 0.5,
          arenaRefPx * 0.28,
          cssW * 0.5,
          cssH * 0.5,
          Math.max(cssW, cssH) * 0.72,
        );
        vig.addColorStop(0, 'rgba(11, 13, 15, 0.04)');
        vig.addColorStop(1, 'rgba(11, 13, 15, 0.52)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      // Sky-clearing celebratory glow shimmer after Boss defeated
      if (skyClearedBlend > 0.02) {
        const cleanGrad = ctx.createRadialGradient(
          cssW * 0.5,
          cssH * 0.28,
          20,
          cssW * 0.5,
          cssH * 0.28,
          Math.max(cssW, cssH) * 0.8,
        );
        cleanGrad.addColorStop(0, `rgba(126, 224, 163, ${0.22 * skyClearedBlend})`);
        cleanGrad.addColorStop(0.55, `rgba(56, 189, 248, ${0.12 * skyClearedBlend})`);
        cleanGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = cleanGrad;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      // Purple Boss warning flash border
      if (bossPurpleFlash > 0.02) {
        ctx.fillStyle = `rgba(168, 85, 247, ${0.32 * bossPurpleFlash})`;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      // Damage crimson vignette pulse
      if (damageFlash > 0.02) {
        ctx.strokeStyle = `rgba(244, 63, 94, ${0.75 * damageFlash})`;
        ctx.lineWidth = 18;
        ctx.strokeRect(0, 0, cssW, cssH);
      }

      const timeSec = now / 1000;

      // Draw Nose–Mouth Breathing Zone Radar
      drawBreathingZoneRadar(
        ctx,
        zonePxX,
        zonePxY,
        zoneRadiusPx,
        lungHp / 100,
        timeSec,
        damageFlash,
        healFlash,
        Boolean(faceZone),
      );

      // Draw Boss Hải Phòng Storm Core
      drawBossStormCore(ctx, boss, timeSec);

      // Draw all flying dust / NO2 / heals
      for (const target of targets) {
        drawFlyingTarget(ctx, target, timeSec);
      }

      // Draw Shockwave Rings
      for (const sw of shockwaves) {
        const alpha = 1 - sw.age / sw.maxAge;
        ctx.save();
        ctx.strokeStyle = sw.color;
        ctx.globalAlpha = Math.max(0, alpha * 0.85);
        ctx.lineWidth = sw.lineWidth * alpha;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Draw Burst Particles
      for (const p of particles) {
        const alpha = 1 - p.age / p.maxAge;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Draw Katana Slash Sparks
      for (const sp of slashSparks) {
        const alpha = 1 - sp.age / sp.maxAge;
        ctx.save();
        ctx.translate(sp.x, sp.y);
        ctx.rotate(sp.angle);
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.strokeStyle = sp.color;
        ctx.shadowColor = sp.color;
        ctx.shadowBlur = 14;
        ctx.lineWidth = 3.5 * alpha;
        ctx.beginPath();
        ctx.moveTo(-sp.length * 0.5, 0);
        ctx.lineTo(sp.length * 0.5, 0);
        ctx.stroke();
        ctx.restore();
      }

      // Draw 2 CV Hand Glowing Katana Trails + Parallel Mouse Drag Trail
      drawGlowingBladeTrail(ctx, handBlades[0], now);
      drawGlowingBladeTrail(ctx, handBlades[1], now);
      drawGlowingBladeTrail(ctx, mouseBlade, now);

      // Draw Floating Callouts
      for (const c of callouts) {
        const alpha = 1 - c.age / c.maxAge;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.font = `900 ${Math.round(14 * c.scale)}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = 'rgba(11, 13, 15, 0.9)';
        ctx.lineWidth = 4;
        ctx.strokeText(c.text, c.x, c.y);
        ctx.fillStyle = c.color;
        ctx.fillText(c.text, c.x, c.y);
        ctx.restore();
      }

      ctx.restore();

      // Throttle React HUD updates (~14 Hz) so Canvas stays locked at 60 FPS
      if (now - hudSyncAt >= 72) {
        hudSyncAt = now;
        const stageSnapshot = getNinjaStageForElapsed(elapsedSec, stages);
        setHud({
          elapsedSec,
          timeLeftSec: Math.max(0, AIR_NINJA_DURATION_SEC - elapsedSec),
          lungHp,
          score,
          combo,
          maxCombo,
          pm25DestroyedUg,
          no2Dodged,
          stage: stageSnapshot,
          bossActive: boss.active,
          bossDefeated: boss.defeated,
          bossEnraged: boss.enraged,
          bossHp: boss.hp,
          bossMaxHp: boss.maxHp,
          bossBannerVi,
          hasFace: Boolean(faceZone),
          handsCount: camActive ? telemetry.indexFingerTips.length : 0,
          inferFps: telemetry.inferenceFps,
        });
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [bundle, datasetStats, stages, vision.telemetryRef, vision.videoRef]);

  return (
    <section
      aria-label="Mini-game CV Air Ninja (Chém bụi mịn)"
      className="absolute inset-0 z-20 flex flex-col overflow-hidden bg-slate-950/96 backdrop-blur-xl"
    >
      {/* Top Game HUD Bar (strictly single-row on phone, landscape phone & desktop for maximum arena height) */}
      <div className="z-20 shrink-0 border-b border-slate-800/90 bg-slate-950/92 px-2.5 py-1.5 sm:px-5 sm:py-2 short-landscape:py-1">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-cyan-400/45 bg-cyan-500/15 text-cyan-300 sm:h-8 sm:w-8">
              <Swords className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-xs font-bold tracking-tight text-slate-50 sm:text-sm">
                  Air Ninja
                  <span className="hidden sm:inline"> (Chém bụi mịn)</span>
                </h2>
                <span
                  className="hidden rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold sm:inline-block"
                  style={{
                    color: hud.stage.accentHex,
                    borderColor: `${hud.stage.accentHex}55`,
                    backgroundColor: `${hud.stage.accentHex}1a`,
                  }}
                >
                  {hud.stage.titleVi}
                </span>
              </div>
              <p className="hidden truncate font-mono text-[10px] text-slate-400 xl:block">
                Lưỡi kiếm bám liên tục theo ngón trỏ (1–2 tay) hoặc kéo chuột · Nghiêng đầu / ← → né NO₂
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setShowRulesModal((prev) => !prev)}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/12 px-2 py-1 text-[11px] font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/22 sm:h-auto sm:gap-1.5 sm:px-2.5 sm:py-1.5"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span className="sm:hidden">Luật</span>
              <span className="hidden sm:inline">Luật chơi</span>
            </button>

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
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-white sm:h-auto sm:gap-1.5 sm:px-2.5 sm:py-1.5"
            >
              {cameraWanted && vision.cameraActive ? (
                <>
                  <Camera className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="hidden sm:inline">CV Bật</span>
                </>
              ) : (
                <>
                  <CameraOff className="h-3.5 w-3.5 text-amber-400" />
                  <span>Cam</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSfxMuted((m) => !m)}
              aria-label={sfxMuted ? 'Bật âm thanh game' : 'Tắt âm thanh game'}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 text-[11px] font-semibold text-slate-200 hover:border-slate-500 sm:h-auto sm:w-auto sm:px-2.5 sm:py-1.5"
            >
              {sfxMuted ? (
                <VolumeX className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-cyan-300" />
              )}
              <span className="hidden sm:inline">
                {sfxMuted ? 'Tắt SFX' : 'Âm thanh'}
              </span>
            </button>

            {onOpenArDcp && (
              <button
                type="button"
                onClick={() => {
                  vision.stopCamera();
                  onOpenArDcp();
                }}
                className="hidden cursor-pointer items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 md:inline-flex"
              >
                <ScanFace className="h-3.5 w-3.5" />
                <span>Webcam AR &amp; DCP</span>
              </button>
            )}

            {onClose && (
              <button
                type="button"
                onClick={() => {
                  vision.stopCamera();
                  onClose();
                }}
                aria-label="Đóng Air Ninja"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 text-[11px] font-semibold text-slate-200 hover:border-slate-500 hover:text-white sm:h-auto sm:w-auto sm:px-2.5 sm:py-1.5"
              >
                <X className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Đóng</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Arena: Live Mirrored Webcam underneath + 60 FPS Canvas 2D Overlay */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-[#0B0D0F]">
        <video
          ref={vision.videoRef}
          playsInline
          muted
          style={{ transform: 'scaleX(-1)' }}
          className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
            vision.cameraActive ? 'opacity-100' : 'opacity-0'
          }`}
        />

        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="relative z-[1] h-full w-full touch-none cursor-crosshair select-none"
          aria-label="Đấu trường Mini-game CV Air Ninja (Chém bụi mịn)"
        />

        {/* Top-Center Live Gameplay HUD */}
        {phase === 'playing' && (
          <div className="pointer-events-none absolute top-3 right-3 left-3 z-10 flex flex-col items-center gap-2 short-landscape:top-1.5 short-landscape:gap-1">
            <div className="glass-panel flex flex-wrap items-center justify-center gap-3 rounded-2xl px-4 py-2 sm:gap-5 short-landscape:gap-2.5 short-landscape:px-3 short-landscape:py-1">
              {/* Lung HP */}
              <div className="flex items-center gap-2">
                <HeartPulse
                  className={`h-4 w-4 ${
                    hud.lungHp > 55
                      ? 'text-emerald-400'
                      : hud.lungHp > 28
                        ? 'text-amber-400'
                        : 'animate-pulse text-rose-500'
                  }`}
                />
                <div className="w-24 sm:w-28">
                  <div className="flex justify-between font-mono text-[10px]">
                    <span className="text-slate-400">HP PHỔI</span>
                    <span className="font-bold text-slate-100 tabular-nums">
                      {Math.round(hud.lungHp)}%
                    </span>
                  </div>
                  <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${
                        hud.lungHp > 55
                          ? 'bg-emerald-400'
                          : hud.lungHp > 28
                            ? 'bg-amber-400'
                            : 'bg-rose-500'
                      }`}
                      style={{ width: `${Math.max(0, hud.lungHp)}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Countdown Timer (35s) */}
              <div className="flex flex-col items-center border-x border-slate-800 px-3 sm:px-4">
                <span className="font-mono text-[9px] text-slate-400 uppercase">
                  THỜI GIAN
                </span>
                <span className="font-mono text-lg font-extrabold text-white tabular-nums">
                  {hud.timeLeftSec.toFixed(1).replace('.', ',')}s
                </span>
              </div>

              {/* Combo Gauge */}
              <div className="flex items-center gap-2">
                <Flame
                  className={`h-4 w-4 ${
                    hud.combo >= 6
                      ? 'text-cyan-300'
                      : hud.combo >= 3
                        ? 'text-emerald-300'
                        : 'text-slate-500'
                  }`}
                />
                <div className="font-mono">
                  <div className="text-[9px] text-slate-400">COMBO</div>
                  <div className="text-sm font-black text-cyan-300 tabular-nums">
                    {hud.combo}x
                    {hud.combo >= 3 && (
                      <span className="ml-1 text-[10px] text-emerald-300">
                        (×{computeComboMultiplier(hud.combo).toFixed(1)})
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Score & PM2.5 Destroyed */}
              <div className="hidden items-center gap-4 border-l border-slate-800 pl-4 font-mono sm:flex">
                <div>
                  <div className="text-[9px] text-slate-400">ĐIỂM</div>
                  <div className="text-sm font-extrabold text-sky-300 tabular-nums">
                    {hud.score.toLocaleString('vi-VN')}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-400">PM2.5 ĐÃ CHÉM</div>
                  <div className="text-sm font-extrabold text-emerald-300 tabular-nums">
                    {formatViNumber(hud.pm25DestroyedUg, 1)} µg/m³
                  </div>
                </div>
              </div>
            </div>

            {/* 3-Stage 35s Progress Bar + Real-Data Stage Note */}
            <div className="flex w-full max-w-2xl flex-col items-center gap-1">
              <div className="flex w-full items-center gap-1 rounded-full border border-slate-800/80 bg-slate-950/75 p-1 backdrop-blur-sm">
                {stages.map((st) => {
                  const span = st.endSec - st.startSec;
                  const fill = clamp((hud.elapsedSec - st.startSec) / span, 0, 1);
                  return (
                    <div
                      key={st.id}
                      className="relative h-2 overflow-hidden rounded-full bg-slate-800/90"
                      style={{ flex: span }}
                      title={st.titleVi}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-100"
                        style={{
                          width: `${fill * 100}%`,
                          backgroundColor: st.accentHex,
                        }}
                      />
                    </div>
                  );
                })}
              </div>

              <div className="rounded-full border border-white/10 bg-slate-950/80 px-3 py-0.5 font-mono text-[10px] font-semibold text-slate-200 backdrop-blur-sm">
                <span style={{ color: hud.stage.accentHex }} className="font-bold">
                  {hud.stage.titleVi}
                </span>{' '}
                · {hud.stage.hudNoteVi}
              </div>
            </div>

            {/* Boss Hải Phòng 19/05/2023 Purple/Crimson Alert Banner & Boss HP */}
            {hud.bossBannerVi && (
              <div
                className={`flex flex-wrap items-center justify-center gap-2.5 rounded-xl border px-4 py-1.5 font-mono text-xs font-extrabold tracking-wide shadow-lg ${
                  hud.bossEnraged
                    ? 'border-rose-400/90 bg-rose-950/92 text-rose-100 shadow-rose-500/40'
                    : 'border-purple-400/80 bg-purple-950/90 text-purple-100 shadow-purple-500/35'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 animate-pulse">
                  <Zap
                    className={`h-3.5 w-3.5 ${
                      hud.bossEnraged ? 'text-yellow-300' : 'text-fuchsia-300'
                    }`}
                  />
                  {hud.bossBannerVi}
                </span>
                {hud.bossEnraged && (
                  <span className="rounded bg-rose-500/30 px-2 py-0.5 text-[10px] font-black text-yellow-200 ring-1 ring-rose-400/70">
                    ⚡ CUỒNG NỘ
                  </span>
                )}
                <span className="rounded bg-purple-900/90 px-2 py-0.5 text-[11px] text-cyan-200 ring-1 ring-fuchsia-400/50">
                  LÕI BÃO: {hud.bossHp}/{hud.bossMaxHp} HP
                </span>
              </div>
            )}
          </div>
        )}

        {/* Bottom-right Compact CV Status Pill (hidden on small phones & landscape phones to keep touch arena clean) */}
        <div className="pointer-events-none absolute right-3 bottom-3 z-10 hidden items-center gap-2 rounded-xl border border-white/12 bg-slate-950/82 px-3 py-1.5 font-mono text-[10px] text-slate-300 backdrop-blur-md sm:right-5 sm:bottom-5 sm:flex short-landscape:hidden">
          <span className={hud.hasFace ? 'text-emerald-300' : 'text-amber-300'}>
            {hud.hasFace ? '● FACE RADAR' : '○ FACE (←/→)'}
          </span>
          <span className="text-slate-600">|</span>
          <span className={hud.handsCount > 0 ? 'text-cyan-300' : 'text-slate-400'}>
            {hud.handsCount > 0
              ? `⚔ ${hud.handsCount} TAY`
              : '🖱 KÉO CHUỘT CHÉM'}
          </span>
          {vision.cameraActive && hud.inferFps > 0 && (
            <>
              <span className="text-slate-600">|</span>
              <span className="text-slate-400">CV {hud.inferFps} FPS</span>
            </>
          )}
        </div>

        {/* Concise Fallback Notice when Camera Missing / Denied */}
        {vision.noticeVi && (
          <div className="absolute bottom-3 left-3 z-10 flex max-w-md items-center gap-2 rounded-xl border border-amber-500/45 bg-slate-950/90 px-3 py-2 text-[11px] text-amber-100 backdrop-blur-md sm:bottom-5 sm:left-5">
            <Keyboard className="h-4 w-4 shrink-0 text-amber-400" />
            <span>{vision.noticeVi}</span>
            <button
              type="button"
              onClick={() => {
                setCameraWanted(true);
                vision.retryCamera();
              }}
              className="ml-1 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-100 hover:bg-amber-500/30"
            >
              <RefreshCw className="h-2.5 w-2.5" />
              Cam
            </button>
          </div>
        )}

        {/* START BRIEFING OVERLAY (compact so full rules + CTA fit above the fold at 1280x800 and 844x390) */}
        {phase === 'ready' && (
          <div className="absolute inset-0 z-10 flex items-center justify-center overflow-y-auto bg-slate-950/76 p-2.5 backdrop-blur-sm sm:p-3 short-landscape:p-2">
            <div className="glass-panel my-auto max-h-[calc(100%-0.5rem)] w-full max-w-4xl overflow-y-auto rounded-3xl p-3.5 sm:p-5 short-landscape:rounded-2xl short-landscape:p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 short-landscape:hidden">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/45 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-cyan-200">
                  <Swords className="h-3.5 w-3.5" />
                  MINI-GAME CV 35 GIÂY · AIR NINJA (CHÉM BỤI MỊN)
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {vision.cameraActive
                    ? 'Webcam 2 Tay + Kéo chuột song song'
                    : 'Dự phòng: Kéo chuột chém + ←/→ né'}
                </span>
              </div>

              <h3 className="mt-2 text-lg font-extrabold tracking-tight text-white sm:text-xl short-landscape:mt-0 short-landscape:text-base">
                Air Ninja — Vung Kiếm Chém Bụi Mịn Qua 3 Chặng Dữ Liệu Thật
              </h3>

              {/* 3 Real-Data Stage Cards (hidden in short-landscape so Start button sits immediately above the fold) */}
              <div className="mt-2.5 grid gap-2 sm:grid-cols-3 short-landscape:hidden">
                {stages.map((st) => (
                  <div
                    key={st.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900/82 p-2.5"
                  >
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span style={{ color: st.accentHex }} className="font-bold">
                        {st.startSec}–{st.endSec}s
                      </span>
                      <span
                        className="font-semibold"
                        style={{ color: st.accentHex }}
                      >
                        {st.statTagVi}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs font-bold text-slate-100">
                      {st.titleVi}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
                      {st.subtitleVi}
                    </p>
                  </div>
                ))}
              </div>

              {/* Mobile & Landscape-Phone Compact Quick Guide + Full Detailed Object Rules Grid */}
              <div className="mt-2.5 rounded-2xl border border-slate-800 bg-slate-950/85 p-3 sm:hidden short-landscape:mt-1.5 short-landscape:block short-landscape:p-2">
                <p className="text-xs leading-relaxed text-slate-300 short-landscape:text-[11px] short-landscape:leading-snug">
                  • <strong className="text-emerald-300">Vuốt tay</strong> để chém vỡ bụi mịn PM2.5 &amp; đón giọt mưa hồi HP.<br />
                  • <strong className="text-orange-300">Tránh chém</strong> bẫy khí NO₂ màu cam (gây nổ mất HP).<br />
                  • Hạ <strong className="text-fuchsia-300">Boss Hải Phòng 19/05</strong> trong 35 giây để đạt Hạng S!
                </p>
                <button
                  type="button"
                  onClick={() => setShowRulesModal(true)}
                  className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-cyan-300 underline decoration-cyan-400/50 underline-offset-4 short-landscape:mt-1"
                >
                  <BookOpen className="h-3 w-3" />
                  <span>Xem bảng ký hiệu &amp; luật chi tiết</span>
                </button>
              </div>

              <div className="mt-2.5 hidden rounded-2xl border border-slate-800 bg-slate-950/85 p-2.5 sm:block sm:p-3 short-landscape:hidden">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold text-cyan-300 uppercase">
                  <BookOpen className="h-3.5 w-3.5" />
                  Luật Chơi &amp; Bảng Ký Hiệu Vật Thể
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div className="flex items-start gap-2 rounded-xl border border-slate-800/90 bg-slate-900/70 p-2">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-300/70 bg-slate-600/60 font-mono text-[9px] font-black text-white">
                      PM
                    </span>
                    <div className="text-[11px] leading-snug text-slate-300">
                      <div className="font-bold text-emerald-300">
                        Bụi mịn PM2.5 / Sóng Boss (CHÉM NGAY)
                      </div>
                      <p className="mt-0.5 text-slate-400">
                        Chạm/quét để chém vỡ →{' '}
                        <strong className="text-slate-200">+50/+65 × Combo</strong>{' '}
                        (tối đa 3.0×). Lọt Vùng Hô Hấp trừ{' '}
                        <strong className="text-rose-300">-7 đến -14 HP</strong> &amp; mất Combo.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2 rounded-xl border border-orange-500/35 bg-orange-950/25 p-2">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-orange-400 bg-orange-500/85 font-mono text-[10px] font-black text-slate-950">
                      !
                    </span>
                    <div className="text-[11px] leading-snug text-slate-300">
                      <div className="font-bold text-orange-300">
                        Bẫy khí NO₂ màu cam (CẤM CHÉM &amp; NÉ)
                      </div>
                      <p className="mt-0.5 text-slate-400">
                        Chém trúng nổ khói cam (
                        <strong className="text-orange-200">-14 HP</strong>, mất Combo); trúng mặt{' '}
                        <strong className="text-orange-200">-12 HP</strong>. Né sát mặt thưởng{' '}
                        <strong className="text-emerald-300">+40 điểm</strong>!
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-2">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center gap-0.5 rounded-full border border-emerald-400/70 bg-emerald-500/20 text-emerald-300">
                      <Droplets className="h-3 w-3 text-sky-300" />
                      <Leaf className="h-3 w-3 text-emerald-300" />
                    </span>
                    <div className="text-[11px] leading-snug text-slate-300">
                      <div className="font-bold text-sky-300">
                        Giọt mưa &amp; Lá xanh (+HP Phổi)
                      </div>
                      <p className="mt-0.5 text-slate-400">
                        Rơi ở Màn 2 &amp; khi HP thấp ở Màn Boss. Chém hoặc đón hồi{' '}
                        <strong className="text-emerald-300">+10 HP Phổi</strong>, +75 điểm &amp; giữ Combo.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2 rounded-xl border border-purple-500/40 bg-purple-950/25 p-2">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-fuchsia-400/80 bg-purple-600/40 text-fuchsia-200">
                      <Skull className="h-3.5 w-3.5" />
                    </span>
                    <div className="text-[11px] leading-snug text-slate-300">
                      <div className="font-bold text-fuchsia-300">
                        Boss Hải Phòng 19/05 ({BOSS_CORE_MAX_HP} HP · 2 Pha)
                      </div>
                      <p className="mt-0.5 text-slate-400">
                        Quét 2 tay nhanh gấp đôi giữ yên! Dưới{' '}
                        <strong className="text-rose-300">50% HP Cuồng Nộ</strong>{' '}
                        (4 tia bụi + NO₂). Hạ Boss sạch trời,{' '}
                        <strong className="text-emerald-300">+{BOSS_DEFEAT_BONUS_SCORE} điểm &amp; +{BOSS_DEFEAT_HEAL_HP} HP</strong>!
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Dual Controls & Win/Rank Condition (Tablet & Desktop; Mobile & landscape phone use quick guide above) */}
              <div className="mt-2.5 hidden gap-2 rounded-2xl border border-slate-800 bg-slate-950/82 p-2.5 sm:grid sm:grid-cols-2 short-landscape:hidden">
                <div className="flex items-start gap-2">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" />
                  <p className="text-[11px] leading-snug text-slate-400">
                    <strong className="text-slate-100">Điều khiển:</strong> Lưỡi kiếm bám liên tục theo{' '}
                    <strong className="text-cyan-200">ngón trỏ 1–2 tay</strong> (hoặc{' '}
                    <strong className="text-sky-200">giữ &amp; di chuột</strong>). Nghiêng đầu hoặc{' '}
                    <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px]">
                      ←
                    </kbd>{' '}
                    /{' '}
                    <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px]">
                      →
                    </kbd>{' '}
                    né NO₂ khỏi mũi–miệng.
                  </p>
                </div>

                <div className="flex items-start gap-2">
                  <Trophy className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <p className="text-[11px] leading-snug text-slate-400">
                    <strong className="text-slate-100">Thắng &amp; Hạng S:</strong> Sống trọn{' '}
                    <strong className="text-white">35 giây</strong> (HP = 0% dừng sớm). Đạt{' '}
                    <strong className="text-cyan-300">Hạng S</strong> khi hạ{' '}
                    <strong className="text-fuchsia-300">Boss Hải Phòng</strong>, giữ HP ≥ 65% &amp; Combo cao!
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 short-landscape:mt-2">
                <button
                  type="button"
                  onClick={startGame}
                  className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-400 to-emerald-400 px-6 py-3 text-sm font-extrabold text-slate-950 shadow-lg shadow-cyan-500/25 transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-cyan-300 sm:w-auto sm:py-2.5 short-landscape:py-2"
                >
                  <Play className="h-4 w-4 fill-slate-950" />
                  <span>Bắt đầu Air Ninja (35 giây)</span>
                </button>

                <span className="hidden items-center gap-1.5 font-mono text-[10px] text-slate-400 md:inline-flex">
                  <MousePointerClick className="h-3.5 w-3.5 text-cyan-300" />
                  Space / Enter bắt đầu nhanh · Bấm &ldquo;Luật chơi&rdquo; trên HUD để xem lại bất cứ lúc nào
                </span>
              </div>
            </div>
          </div>
        )}

        {/* IN-GAME / ON-DEMAND DETAILED RULES MODAL (auto-pauses timer during gameplay) */}
        {showRulesModal && (
          <div className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-slate-950/82 p-4 backdrop-blur-md">
            <div className="glass-panel my-auto max-h-[calc(100%-1rem)] w-full max-w-xl overflow-y-auto rounded-3xl p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-cyan-300" />
                  <h3 className="text-base font-extrabold text-white">
                    Luật Chơi Chi Tiết · Air Ninja (35 Giây)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRulesModal(false)}
                  aria-label="Đóng hướng dẫn luật chơi"
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3.5 space-y-2.5 text-xs leading-relaxed text-slate-300">
                <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3">
                  <div className="font-bold text-cyan-300">
                    1. Lưỡi kiếm bám tay liên tục &amp; Vùng Hô Hấp
                  </div>
                  <p className="mt-1 text-slate-400">
                    Đưa 1 hoặc 2 ngón trỏ trước camera: lưỡi kiếm năng lượng luôn bám theo tay ở 60 FPS — chỉ cần chạm hoặc quét qua hạt bụi là chém. Không có webcam vẫn chơi đầy đủ bằng{' '}
                    <strong className="text-slate-200">giữ &amp; di chuột</strong> kết hợp phím{' '}
                    <strong className="text-slate-200">← / →</strong> để dịch vòng radar Vùng Hô Hấp.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3">
                  <div className="font-bold text-emerald-300">
                    2. Chém PM2.5 · Né bẫy NO₂ · Ăn mưa/lá hồi HP
                  </div>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-400">
                    <li>
                      <strong className="text-slate-200">Bụi PM2.5 / Sóng Boss</strong>: Chém vỡ để cộng điểm × hệ số Combo (3x: ×1.5, 6x: ×2.0, 12x: ×2.5, 20x: ×3.0). Để bay trúng Vùng Hô Hấp trừ <strong className="text-rose-300">7–14 HP</strong> &amp; reset Combo.
                    </li>
                    <li>
                      <strong className="text-orange-300">Bẫy khí NO₂ cam (!)</strong>: <strong>TUYỆT ĐỐI KHÔNG CHÉM</strong> (nổ trừ 14 HP, mất Combo) và nghiêng đầu / bấm ← → né khỏi Vùng Hô Hấp (-12 HP). Né sát mặt thưởng +40 điểm.
                    </li>
                    <li>
                      <strong className="text-emerald-300">Giọt mưa &amp; Lá xanh (+HP)</strong>: Chém hoặc hứng bằng Vùng Hô Hấp để hồi tới <strong className="text-emerald-200">+10 HP Phổi</strong>.
                    </li>
                  </ul>
                </div>

                <div className="rounded-xl border border-purple-500/35 bg-purple-950/25 p-3">
                  <div className="flex items-center gap-1.5 font-bold text-fuchsia-300">
                    <Skull className="h-3.5 w-3.5 text-fuchsia-300" />
                    <span>
                      3. Boss Hải Phòng 19/05/2023 ({BOSS_CORE_MAX_HP} HP · 2 Pha)
                    </span>
                  </div>
                  <p className="mt-1 text-slate-300">
                    Xuất hiện ở giây 22–35s (AQI 280.54, PM2.5 228.02 µg/m³). Hãy{' '}
                    <strong>quét nhanh 2 tay luân phiên</strong> vào Lõi Bão để đạt tốc độ sát thương tối đa. Khi HP Boss giảm xuống{' '}
                    <strong className="text-rose-300">≤ {BOSS_ENRAGE_HP_THRESHOLD}/{BOSS_CORE_MAX_HP}</strong>, Boss kích hoạt{' '}
                    <strong className="text-yellow-200">CUỒNG NỘ</strong>: bay số 8 nhanh hơn, bắn 4 tia bụi tốc độ cao kèm bẫy NO₂ hộ vệ! Phá vỡ Lõi Bão để quét sạch màn hình, cộng{' '}
                    <strong className="text-emerald-300">+{BOSS_DEFEAT_BONUS_SCORE} điểm</strong> &amp; hồi <strong className="text-emerald-300">+{BOSS_DEFEAT_HEAL_HP} HP</strong>.
                  </p>
                </div>
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowRulesModal(false)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-cyan-400 px-5 py-2 text-xs font-extrabold text-slate-950 hover:bg-cyan-300"
                >
                  <span>{phase === 'playing' ? 'Tiếp tục chơi' : 'Đã hiểu'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SUMMARY / RESULT SCREEN WITH WHO 2021 MESSAGE CARD */}
        {phase === 'finished' && summary && (
          <div className="absolute inset-0 z-10 flex items-center justify-center overflow-y-auto bg-slate-950/84 p-4 backdrop-blur-md">
            <div className="glass-panel my-auto w-full max-w-2xl rounded-3xl p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-[11px] font-bold tracking-wider text-cyan-300 uppercase">
                    TỔNG KẾT AIR NINJA ({summary.survivedSec}s /{' '}
                    {AIR_NINJA_DURATION_SEC}s)
                  </span>
                  <h3 className="mt-1 text-xl font-extrabold text-white sm:text-2xl">
                    {summary.rankTitleVi}
                  </h3>
                </div>

                {/* Glowing S / A / B / C Rank Badge */}
                <div
                  className="flex h-16 w-16 flex-col items-center justify-center rounded-2xl border-2 shadow-xl"
                  style={{
                    borderColor: summary.rankAccentHex,
                    backgroundColor: `${summary.rankAccentHex}1f`,
                    boxShadow: `0 0 32px -6px ${summary.rankAccentHex}`,
                  }}
                >
                  <span className="font-mono text-[9px] font-bold text-slate-300">
                    XẾP HẠNG
                  </span>
                  <span
                    className="font-mono text-3xl leading-none font-black"
                    style={{ color: summary.rankAccentHex }}
                  >
                    {summary.rank}
                  </span>
                </div>
              </div>

              {/* 6 Key Performance KPIs */}
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-800 bg-slate-950/82 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Award className="h-3.5 w-3.5 text-sky-400" />
                    <span>Điểm số</span>
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-sky-300 tabular-nums">
                    {summary.score.toLocaleString('vi-VN')}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-950/82 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Flame className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Combo cao nhất</span>
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-cyan-300 tabular-nums">
                    {summary.maxCombo}x
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-950/82 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Wind className="h-3.5 w-3.5 text-emerald-400" />
                    <span>PM2.5 tiêu diệt</span>
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-emerald-300 tabular-nums">
                    {formatViNumber(summary.pm25DestroyedUg, 1)}
                  </div>
                  <div className="font-mono text-[9px] text-slate-400">
                    µg/m³ ({summary.pm25SlashedCount} hạt)
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-950/82 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <ShieldAlert className="h-3.5 w-3.5 text-orange-400" />
                    <span>Bẫy NO₂ né được</span>
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-orange-300 tabular-nums">
                    {summary.no2Dodged} bẫy
                  </div>
                  <div className="font-mono text-[9px] text-slate-400">
                    Chém nhầm: {summary.no2Mistakes} lần
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-950/82 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    {summary.bossDefeated ? (
                      <Trophy className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Skull className="h-3.5 w-3.5 text-purple-400" />
                    )}
                    <span>Boss Hải Phòng 19/05</span>
                  </div>
                  <div
                    className={`mt-1 font-mono text-sm font-extrabold ${
                      summary.bossDefeated
                        ? 'text-emerald-300'
                        : summary.bossReached
                          ? 'text-purple-300'
                          : 'text-slate-400'
                    }`}
                  >
                    {summary.bossDefeated
                      ? 'ĐÃ HẠ GỤC!'
                      : summary.bossReached
                        ? `Chưa hạ (${summary.bossHitsLanded}/${summary.bossMaxHp})`
                        : 'Chưa tới Màn 3'}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-950/82 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <HeartPulse className="h-3.5 w-3.5 text-rose-400" />
                    <span>HP Phổi còn lại</span>
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-rose-300 tabular-nums">
                    {summary.lungHp}%
                  </div>
                  <div className="font-mono text-[9px] text-slate-400">
                    Hồi phục: {summary.healsSliced} lần
                  </div>
                </div>
              </div>

              {/* WHO 2021 Evidence & Public Health Message Card */}
              <div className="mt-4 rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-emerald-300 uppercase">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                    THÔNG ĐIỆP DỮ LIỆU · CHUẨN WHO 2021
                  </span>
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="rounded bg-slate-900/90 px-2 py-0.5 font-bold text-emerald-200 ring-1 ring-emerald-500/40">
                      Ngưỡng WHO: {summary.whoLimitUg} µg/m³
                    </span>
                    <span className="rounded bg-rose-500/20 px-2 py-0.5 font-bold text-rose-200 ring-1 ring-rose-500/40">
                      {formatViNumber(summary.whoExceedPct, 2)}% ngày vượt chuẩn
                    </span>
                  </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-200">
                  {summary.whoMessageVi}
                </p>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={startGame}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-cyan-400 px-5 py-2.5 text-xs font-extrabold text-slate-950 transition-colors hover:bg-cyan-300"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Chơi lại</span>
                  </button>

                  {onOpenArDcp && (
                    <button
                      type="button"
                      onClick={() => {
                        vision.stopCamera();
                        onOpenArDcp();
                      }}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-500/45 bg-sky-500/15 px-4 py-2.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/25"
                    >
                      <ScanFace className="h-3.5 w-3.5" />
                      <span>Thử Webcam AR &amp; DCP</span>
                    </button>
                  )}
                </div>

                {onClose && (
                  <button
                    type="button"
                    onClick={() => {
                      vision.stopCamera();
                      onClose();
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-slate-500 hover:text-white"
                  >
                    <span>Quay lại 3D Storytelling</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
