import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Camera,
  CameraOff,
  HeartPulse,
  Keyboard,
  Play,
  RefreshCw,
  RotateCcw,
  ScanFace,
  Shield,
  Sparkles,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import { useVisionPipeline } from '../../hooks/useVisionPipeline';
import {
  activateShield,
  BOSS_WAVE_SCHEDULE,
  buildGameSummary,
  canActivateShield,
  GAME_DURATION_SEC,
  GAME_STAGES,
  getStageForElapsed,
  N95GameSfx,
  SHIELD_COOLDOWN_SEC,
  SHIELD_DURATION_SEC,
  stepShieldTimers,
  type GameStageDescriptor,
  type N95GameSummary,
  type ShieldTimerState,
} from '../../lib/n95GameLogic';
import { shouldIgnoreModeShortcut } from '../../lib/navigation';
import { formatViNumber } from '../../lib/stageStory';
import type { AirQualityBundle } from '../../types/airQuality';

export interface N95ShieldGameProps {
  bundle?: AirQualityBundle | null;
  onClose?: () => void;
  onOpenArDcp?: () => void;
}

type GamePhase = 'ready' | 'playing' | 'finished';

interface FallingEntity {
  id: number;
  kind: 'no2-arrow' | 'pm25-dust' | 'hp-boss-dust' | 'raindrop' | 'leaf';
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  vx: number;
  vy: number;
  radius: number; // normalized fraction of width
  damage: number;
  heal: number;
  ugMass: number;
  phase: number;
}

interface FloatingCallout {
  text: string;
  x: number;
  y: number;
  color: string;
  age: number;
  maxAge: number;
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
}

interface LiveHudSnapshot {
  elapsedSec: number;
  timeLeftSec: number;
  lungHp: number;
  score: number;
  ugBlocked: number;
  perfectShields: number;
  bossWavesBlocked: number;
  stage: GameStageDescriptor;
  shieldActiveSec: number;
  shieldCooldownSec: number;
  headTiltDeg: number;
  hasFace: boolean;
  hasHand: boolean;
  handCovering: boolean;
  bossAlertBanner: string | null;
}

const PLAYER_Y_NORM = 0.84;
const PLAYER_HIT_RADIUS_NORM = 0.046;
const SHIELD_RADIUS_NORM = 0.088;

function drawLungsIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  hpRatio: number,
  pulse: number,
) {
  ctx.save();
  ctx.translate(cx, cy);
  const breathe = 1 + Math.sin(pulse * 4.5) * 0.035;
  ctx.scale(scale * breathe, scale * breathe);

  // Health-reactive lung gradient: healthy rose-emerald -> stressed amber -> critical crimson
  const lobeFill =
    hpRatio > 0.6
      ? '#fb7185'
      : hpRatio > 0.3
        ? '#f59e0b'
        : '#ef4444';
  const lobeStroke =
    hpRatio > 0.6
      ? '#fda4af'
      : hpRatio > 0.3
        ? '#fde68a'
        : '#fca5a5';

  // Soft outer glow
  ctx.shadowColor = lobeFill;
  ctx.shadowBlur = 18;

  // Trachea stem
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -30);
  ctx.lineTo(0, -10);
  ctx.moveTo(0, -13);
  ctx.lineTo(-10, -4);
  ctx.moveTo(0, -13);
  ctx.lineTo(10, -4);
  ctx.stroke();

  // Left lung lobe
  ctx.fillStyle = lobeFill;
  ctx.strokeStyle = lobeStroke;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-5, -12);
  ctx.bezierCurveTo(-24, -18, -32, 6, -24, 22);
  ctx.bezierCurveTo(-18, 30, -6, 26, -5, 16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right lung lobe
  ctx.beginPath();
  ctx.moveTo(5, -12);
  ctx.bezierCurveTo(24, -18, 32, 6, 24, 22);
  ctx.bezierCurveTo(18, 30, 6, 26, 5, 16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Subtle bronchial veins
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-10, -2);
  ctx.lineTo(-17, 7);
  ctx.moveTo(-13, 3);
  ctx.lineTo(-14, 15);
  ctx.moveTo(10, -2);
  ctx.lineTo(17, 7);
  ctx.moveTo(13, 3);
  ctx.lineTo(14, 15);
  ctx.stroke();

  ctx.restore();
}

function drawN95CyanShield(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radiusPx: number,
  remainingFraction: number,
  elapsed: number,
) {
  ctx.save();
  ctx.translate(cx, cy);

  // Outer cyan dome aura
  const grad = ctx.createRadialGradient(0, 0, radiusPx * 0.2, 0, 0, radiusPx);
  grad.addColorStop(0, 'rgba(34, 211, 238, 0.08)');
  grad.addColorStop(0.75, 'rgba(34, 211, 238, 0.24)');
  grad.addColorStop(1, 'rgba(56, 189, 248, 0.52)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, radiusPx, 0, Math.PI * 2);
  ctx.fill();

  // Rotating dashed tech ring
  ctx.save();
  ctx.rotate(elapsed * 2.2);
  ctx.strokeStyle = 'rgba(103, 232, 249, 0.85)';
  ctx.lineWidth = 2.4;
  ctx.setLineDash([10, 7]);
  ctx.beginPath();
  ctx.arc(0, 0, radiusPx * 0.96, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Remaining-duration arc (2.5s countdown ring)
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 4;
  ctx.shadowColor = '#22d3ee';
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.arc(
    0,
    0,
    radiusPx + 4,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, remainingFraction)),
  );
  ctx.stroke();

  // Crisp N95 label badge on shield rim
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(8, 51, 68, 0.92)';
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(-24, -radiusPx - 14, 48, 18, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#a5f3fc';
  ctx.font = '700 10px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N95', 0, -radiusPx - 5);

  ctx.restore();
}

export function N95ShieldGame({
  bundle = null,
  onClose,
  onOpenArDcp,
}: N95ShieldGameProps) {
  const [phase, setPhase] = useState<GamePhase>('ready');
  const [cameraWanted, setCameraWanted] = useState(true);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [summary, setSummary] = useState<N95GameSummary | null>(null);
  const [hud, setHud] = useState<LiveHudSnapshot>({
    elapsedSec: 0,
    timeLeftSec: GAME_DURATION_SEC,
    lungHp: 100,
    score: 0,
    ugBlocked: 0,
    perfectShields: 0,
    bossWavesBlocked: 0,
    stage: GAME_STAGES[0],
    shieldActiveSec: 0,
    shieldCooldownSec: 0,
    headTiltDeg: 0,
    hasFace: false,
    hasHand: false,
    handCovering: false,
    bossAlertBanner: null,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pipCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sfxRef = useRef<N95GameSfx | null>(null);
  const phaseRef = useRef<GamePhase>(phase);
  phaseRef.current = phase;

  // Mutable gameplay state kept in refs for silky 60 FPS loop with zero GC/React thrash
  const keysRef = useRef({ left: false, right: false });
  const shieldRequestRef = useRef(false);
  const resetNonceRef = useRef(0);

  const vision = useVisionPipeline({
    enabled: cameraWanted,
    enableLandmarkers: true,
  });

  // Lazily instantiate SFX engine & guarantee AudioContext cleanup on unmount
  useEffect(() => {
    const sfx = new N95GameSfx();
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
    resetNonceRef.current += 1;
    shieldRequestRef.current = false;
    setSummary(null);
    setHud({
      elapsedSec: 0,
      timeLeftSec: GAME_DURATION_SEC,
      lungHp: 100,
      score: 0,
      ugBlocked: 0,
      perfectShields: 0,
      bossWavesBlocked: 0,
      stage: GAME_STAGES[0],
      shieldActiveSec: 0,
      shieldCooldownSec: 0,
      headTiltDeg: 0,
      hasFace: vision.telemetryRef.current.hasFace,
      hasHand: vision.telemetryRef.current.hasHand,
      handCovering: vision.telemetryRef.current.handCoveringNoseMouth,
      bossAlertBanner: null,
    });
    setPhase('playing');
  }, [vision.telemetryRef]);

  // Parallel keyboard controls: ArrowLeft/ArrowRight (+ A/D), Shift/Space for N95 Shield, Esc to close
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) {
        return;
      }

      if (event.key === 'Escape') {
        if (onClose) {
          event.preventDefault();
          vision.stopCamera();
          onClose();
        }
        return;
      }

      if (shouldIgnoreModeShortcut(event.target)) {
        return;
      }

      const key = event.key;
      const lower = key.toLowerCase();

      if (key === 'ArrowLeft' || lower === 'a') {
        event.preventDefault();
        keysRef.current.left = true;
      } else if (key === 'ArrowRight' || lower === 'd') {
        event.preventDefault();
        keysRef.current.right = true;
      } else if (key === 'Shift' || key === ' ' || event.code === 'Space') {
        event.preventDefault();
        if (phaseRef.current === 'playing') {
          shieldRequestRef.current = true;
        } else if (key === ' ' || event.code === 'Space') {
          startGame();
        }
      } else if (key === 'Enter' && phaseRef.current !== 'playing') {
        event.preventDefault();
        startGame();
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      const key = event.key;
      const lower = key.toLowerCase();
      if (key === 'ArrowLeft' || lower === 'a') {
        keysRef.current.left = false;
      } else if (key === 'ArrowRight' || lower === 'd') {
        keysRef.current.right = false;
      }
    };

    const handleBlur = () => {
      keysRef.current.left = false;
      keysRef.current.right = false;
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

  // Dedicated 60 FPS game simulation & Canvas 2D renderer (decoupled from 25 FPS MediaPipe CV)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastNow = performance.now();
    let lastResetNonce = resetNonceRef.current;
    let lastHudSync = 0;

    // Live simulation variables
    let elapsedSec = 0;
    let playerX = 0.5;
    let lungHp = 100;
    let score = 0;
    let ugBlocked = 0;
    let perfectShields = 0;
    let bossWavesBlocked = 0;
    let healsCollected = 0;
    let shieldTimer: ShieldTimerState = {
      activeRemaining: 0,
      cooldownRemaining: 0,
    };
    let shieldBlockedDuringActivation = false;
    let prevHandCovering = false;
    let bossEntered = false;
    let purpleFlashAlpha = 0;
    let hitVignetteAlpha = 0;
    let screenShake = 0;
    let entityIdCounter = 1;
    let spawnAccumulator = 0;
    let healSpawnAccumulator = 0;

    const entities: FallingEntity[] = [];
    const callouts: FloatingCallout[] = [];
    const bursts: BurstParticle[] = [];
    const waveState: Record<
      1 | 2,
      { telegraphed: boolean; resolved: boolean }
    > = {
      1: { telegraphed: false, resolved: false },
      2: { telegraphed: false, resolved: false },
    };

    const ambientStars = Array.from({ length: 48 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.8 + Math.random() * 1.8,
      speed: 0.015 + Math.random() * 0.04,
    }));

    const resetSim = () => {
      elapsedSec = 0;
      playerX = 0.5;
      lungHp = 100;
      score = 0;
      ugBlocked = 0;
      perfectShields = 0;
      bossWavesBlocked = 0;
      healsCollected = 0;
      shieldTimer = { activeRemaining: 0, cooldownRemaining: 0 };
      shieldBlockedDuringActivation = false;
      prevHandCovering = false;
      bossEntered = false;
      purpleFlashAlpha = 0;
      hitVignetteAlpha = 0;
      screenShake = 0;
      spawnAccumulator = 0;
      healSpawnAccumulator = 0;
      entities.length = 0;
      callouts.length = 0;
      bursts.length = 0;
      waveState[1] = { telegraphed: false, resolved: false };
      waveState[2] = { telegraphed: false, resolved: false };
    };

    const addBurst = (
      nx: number,
      ny: number,
      color: string,
      count = 12,
    ) => {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const spd = 0.08 + Math.random() * 0.22;
        bursts.push({
          x: nx,
          y: ny,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          color,
          size: 2 + Math.random() * 3.5,
          age: 0,
          maxAge: 0.35 + Math.random() * 0.25,
        });
      }
    };

    const addCallout = (text: string, nx: number, ny: number, color: string) => {
      callouts.push({ text, x: nx, y: ny, color, age: 0, maxAge: 1.15 });
    };

    const spawnStageHazard = (stageId: GameStageDescriptor['id']) => {
      if (stageId === 'hcm') {
        // Fast orange NO2 traffic arrows (31.88 ug/m3)
        entities.push({
          id: entityIdCounter++,
          kind: 'no2-arrow',
          x: 0.08 + Math.random() * 0.84,
          y: -0.05,
          vx: (Math.random() - 0.5) * 0.09,
          vy: 0.42 + Math.random() * 0.22,
          radius: 0.022,
          damage: 11,
          heal: 0,
          ugMass: 31.88,
          phase: Math.random() * Math.PI * 2,
        });
      } else if (stageId === 'hanoi-2025') {
        // Dense Hanoi 2025 PM2.5 particulate storm (AQI 111.4 -> 129.1)
        entities.push({
          id: entityIdCounter++,
          kind: 'pm25-dust',
          x: 0.06 + Math.random() * 0.88,
          y: -0.05,
          vx: (Math.random() - 0.5) * 0.12,
          vy: 0.27 + Math.random() * 0.17,
          radius: 0.024 + Math.random() * 0.008,
          damage: 13,
          heal: 0,
          ugMass: 44.8,
          phase: Math.random() * Math.PI * 2,
        });
      } else {
        // Boss Haiphong 19/05/2023 heavy violet/crimson PM2.5 storm
        entities.push({
          id: entityIdCounter++,
          kind: 'hp-boss-dust',
          x: 0.06 + Math.random() * 0.88,
          y: -0.05,
          vx: (Math.random() - 0.5) * 0.16,
          vy: 0.34 + Math.random() * 0.2,
          radius: 0.026 + Math.random() * 0.009,
          damage: 15,
          heal: 0,
          ugMass: 68.5,
          phase: Math.random() * Math.PI * 2,
        });
      }
    };

    const spawnHealPickup = () => {
      const isRain = Math.random() > 0.45;
      entities.push({
        id: entityIdCounter++,
        kind: isRain ? 'raindrop' : 'leaf',
        x: 0.12 + Math.random() * 0.76,
        y: -0.05,
        vx: (Math.random() - 0.5) * 0.04,
        vy: 0.22 + Math.random() * 0.08,
        radius: 0.026,
        damage: 0,
        heal: isRain ? 12 : 14,
        ugMass: 0,
        phase: Math.random() * Math.PI * 2,
      });
    };

    const triggerShieldNow = () => {
      const res = activateShield(shieldTimer);
      if (res.activated) {
        shieldTimer = res.next;
        shieldBlockedDuringActivation = false;
        sfxRef.current?.playShieldActivate();
        addBurst(playerX, PLAYER_Y_NORM, '#22d3ee', 16);
        addCallout('KHIÊN N95 BẬT (2,5s)!', playerX, PLAYER_Y_NORM - 0.11, '#22d3ee');
      }
    };

    const drawPipCamera = () => {
      const pip = pipCanvasRef.current;
      const vid = vision.videoRef.current;
      if (!pip) return;
      const pCtx = pip.getContext('2d');
      if (!pCtx) return;

      const pw = pip.width;
      const ph = pip.height;
      const telemetry = vision.telemetryRef.current;

      if (vid && vid.readyState >= 2 && vid.videoWidth > 0 && vid.srcObject) {
        pCtx.save();
        pCtx.translate(pw, 0);
        pCtx.scale(-1, 1);
        pCtx.drawImage(vid, 0, 0, pw, ph);
        pCtx.restore();
      } else {
        pCtx.fillStyle = '#071122';
        pCtx.fillRect(0, 0, pw, ph);
      }

      // Overlay mini nose-mouth zone + hand cover badge
      const z = telemetry.noseMouthZone;
      if (z) {
        pCtx.strokeStyle = telemetry.handCoveringNoseMouth
          ? '#22d3ee'
          : '#34d399';
        pCtx.lineWidth = 2;
        pCtx.strokeRect(
          (z.centerX - z.width * 0.5) * pw,
          (z.centerY - z.height * 0.5) * ph,
          z.width * pw,
          z.height * ph,
        );
      }

      // Mini tilt indicator bar along bottom of PiP
      pCtx.fillStyle = 'rgba(2, 6, 23, 0.72)';
      pCtx.fillRect(0, ph - 18, pw, 18);
      const steerPx = pw * 0.5 + telemetry.headTilt.steer * (pw * 0.36);
      pCtx.fillStyle = '#38bdf8';
      pCtx.beginPath();
      pCtx.arc(steerPx, ph - 9, 4, 0, Math.PI * 2);
      pCtx.fill();
      pCtx.fillStyle = '#cbd5e1';
      pCtx.font = '600 9px "JetBrains Mono", monospace';
      pCtx.textAlign = 'left';
      pCtx.fillText(
        telemetry.handCoveringNoseMouth ? 'HAND→N95' : `${Math.round(telemetry.headTilt.angleDeg)}°`,
        6,
        ph - 6,
      );
    };

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      const dt = Math.min((now - lastNow) / 1000, 0.05);
      lastNow = now;

      if (resetNonceRef.current !== lastResetNonce) {
        lastResetNonce = resetNonceRef.current;
        resetSim();
      }

      // Sync canvas backing size
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const targetW = Math.max(360, Math.round(rect.width * dpr));
      const targetH = Math.max(280, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      const telemetry = vision.telemetryRef.current;
      const currentPhase = phaseRef.current;

      // Always draw PiP webcam if visible
      drawPipCamera();

      // Update ambient sky motion
      for (const s of ambientStars) {
        s.y += s.speed * dt;
        if (s.y > 1.02) {
          s.y = -0.02;
          s.x = Math.random();
        }
      }

      let activeBossBanner: string | null = null;

      if (currentPhase === 'playing') {
        elapsedSec += dt;
        const stage = getStageForElapsed(elapsedSec);

        // 1. Parallel movement controls: Keyboard ←/→ OR FaceLandmarker Head Tilt (no mode toggle!)
        const kbDir =
          (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
        const cvSteer = telemetry.hasFace ? telemetry.headTilt.steer : 0;
        const moveInput = kbDir !== 0 ? kbDir : cvSteer;
        const moveSpeed = kbDir !== 0 ? 0.72 : 0.85;
        playerX = Math.max(
          0.07,
          Math.min(0.93, playerX + moveInput * moveSpeed * dt),
        );

        // 2. Parallel N95 Shield activation: Shift/Space OR Hand covering nose-mouth
        const handRisingEdge =
          telemetry.handCoveringNoseMouth && !prevHandCovering;
        prevHandCovering = telemetry.handCoveringNoseMouth;

        if (shieldRequestRef.current || handRisingEdge) {
          shieldRequestRef.current = false;
          triggerShieldNow();
        }

        const steppedShield = stepShieldTimers(shieldTimer, dt);
        shieldTimer = steppedShield.next;
        const isShieldActive = shieldTimer.activeRemaining > 0;

        // 3. Stage 3 Boss Hải Phòng 19/05/2023 entry flash + warning sound
        if (stage.id === 'boss-haiphong' && !bossEntered) {
          bossEntered = true;
          purpleFlashAlpha = 0.78;
          screenShake = 10;
          sfxRef.current?.playBossAlert();
          addCallout(
            '⚠ BOSS HẢI PHÒNG 19/05 · AQI 280,54!',
            0.5,
            0.36,
            '#e879f9',
          );
        }

        // 4. Spawn hazards & Stage 2 healing pickups (raindrops / green leaves)
        const hazardInterval =
          stage.id === 'hcm'
            ? 0.44
            : stage.id === 'hanoi-2025'
              ? 0.25
              : 0.28;
        spawnAccumulator += dt;
        while (spawnAccumulator >= hazardInterval) {
          spawnAccumulator -= hazardInterval;
          spawnStageHazard(stage.id);
        }

        if (stage.id === 'hanoi-2025') {
          healSpawnAccumulator += dt;
          if (healSpawnAccumulator >= 2.2) {
            healSpawnAccumulator = 0;
            spawnHealPickup();
          }
        }

        // 5. Boss Hải Phòng 2 full-screen sweeping dust waves (mandatory timely N95 Shield!)
        for (const wave of BOSS_WAVE_SCHEDULE) {
          const st = waveState[wave.id];
          if (
            elapsedSec >= wave.telegraphStartSec &&
            elapsedSec < wave.impactSec
          ) {
            if (!st.telegraphed) {
              st.telegraphed = true;
              purpleFlashAlpha = Math.max(purpleFlashAlpha, 0.45);
              sfxRef.current?.playBossAlert();
            }
            const countdown = Math.max(0, wave.impactSec - elapsedSec);
            activeBossBanner = `${wave.labelVi} · TRÀN SAU ${countdown.toFixed(1).replace('.', ',')}s — BẬT KHIÊN N95!`;
          } else if (
            elapsedSec >= wave.impactSec &&
            elapsedSec <= wave.impactSec + wave.durationSec
          ) {
            activeBossBanner = `${wave.labelVi} ĐANG QUÉT TOÀN MÀN HÌNH!`;
            if (!st.resolved && elapsedSec >= wave.impactSec + 0.14) {
              st.resolved = true;
              if (isShieldActive) {
                bossWavesBlocked += 1;
                ugBlocked += wave.pm25Mass;
                score += 460;
                if (!shieldBlockedDuringActivation) {
                  perfectShields += 1;
                  shieldBlockedDuringActivation = true;
                }
                sfxRef.current?.playBlockSuccess(true);
                addBurst(playerX, PLAYER_Y_NORM, '#22d3ee', 28);
                addCallout(
                  `✓ CHẶN SÓNG BỤI +${formatViNumber(wave.pm25Mass, 2)} µg/m³!`,
                  0.5,
                  0.58,
                  '#22d3ee',
                );
              } else {
                lungHp = Math.max(0, lungHp - 28);
                hitVignetteAlpha = 0.72;
                screenShake = 14;
                sfxRef.current?.playHit();
                addBurst(playerX, PLAYER_Y_NORM, '#c084fc', 24);
                addCallout(
                  '✗ SÓNG BỤI 228,02 XUYÊN PHỔI -28 HP!',
                  0.5,
                  0.58,
                  '#f43f5e',
                );
              }
            }
          }
        }

        // 6. Update falling entities & collisions
        const aspect = h / Math.max(1, w);
        for (let i = entities.length - 1; i >= 0; i--) {
          const e = entities[i];
          e.x +=
            (e.vx +
              (e.kind === 'leaf'
                ? Math.sin(elapsedSec * 4 + e.phase) * 0.08
                : 0)) *
            dt;
          e.y += e.vy * dt;

          // Keep leaves/dust softly inside horizontal bounds
          if (e.x < 0.04) {
            e.x = 0.04;
            e.vx = Math.abs(e.vx);
          } else if (e.x > 0.96) {
            e.x = 0.96;
            e.vx = -Math.abs(e.vx);
          }

          const dx = e.x - playerX;
          const dy = (e.y - PLAYER_Y_NORM) * aspect;
          const dist = Math.hypot(dx, dy);

          const isHeal = e.kind === 'raindrop' || e.kind === 'leaf';

          if (isHeal) {
            if (dist <= PLAYER_HIT_RADIUS_NORM + e.radius + 0.015) {
              lungHp = Math.min(100, lungHp + e.heal);
              healsCollected += 1;
              score += 110;
              sfxRef.current?.playHealPickup();
              addBurst(e.x, e.y, e.kind === 'raindrop' ? '#38bdf8' : '#34d399', 12);
              addCallout(
                e.kind === 'raindrop'
                  ? `MƯA RỬA BỤI +${e.heal} HP`
                  : `LÁ XANH +${e.heal} HP`,
                e.x,
                e.y - 0.03,
                e.kind === 'raindrop' ? '#38bdf8' : '#34d399',
              );
              entities.splice(i, 1);
              continue;
            }
          } else {
            // Check N95 Shield intercept first
            if (
              isShieldActive &&
              dist <= SHIELD_RADIUS_NORM + e.radius
            ) {
              ugBlocked += e.ugMass;
              score += 75;
              if (!shieldBlockedDuringActivation) {
                perfectShields += 1;
                shieldBlockedDuringActivation = true;
              }
              sfxRef.current?.playBlockSuccess(false);
              addBurst(e.x, e.y, '#22d3ee', 10);
              entities.splice(i, 1);
              continue;
            }

            // Direct hit on Lung icon
            if (dist <= PLAYER_HIT_RADIUS_NORM + e.radius * 0.85) {
              lungHp = Math.max(0, lungHp - e.damage);
              hitVignetteAlpha = Math.max(hitVignetteAlpha, 0.45);
              screenShake = Math.max(screenShake, 7);
              sfxRef.current?.playHit();
              addBurst(e.x, e.y, '#f43f5e', 10);
              addCallout(`-${e.damage} HP`, playerX, PLAYER_Y_NORM - 0.06, '#fb7185');
              entities.splice(i, 1);
              continue;
            }
          }

          if (e.y > 1.06) {
            if (!isHeal) {
              score += 14; // Dodged hazard reward
            }
            entities.splice(i, 1);
          }
        }

        // Passive survival score tick
        score += 22 * dt;

        // Decay screen feedback
        purpleFlashAlpha = Math.max(0, purpleFlashAlpha - dt * 1.15);
        hitVignetteAlpha = Math.max(0, hitVignetteAlpha - dt * 1.4);
        screenShake = Math.max(0, screenShake - dt * 26);

        // Check game finish (30s survived OR lung HP depleted)
        if (elapsedSec >= GAME_DURATION_SEC || lungHp <= 0) {
          const finalSummary = buildGameSummary(
            {
              score: score + lungHp * 5,
              perfectShields,
              bossWavesBlocked,
              ugBlocked,
              healsCollected,
              lungHp,
              survivedSec: Math.min(GAME_DURATION_SEC, elapsedSec),
            },
            bundle,
          );
          phaseRef.current = 'finished';
          setSummary(finalSummary);
          setPhase('finished');
        }
      }

      // Update bursts & floating callouts
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.age += dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.age >= b.maxAge) bursts.splice(i, 1);
      }
      for (let i = callouts.length - 1; i >= 0; i--) {
        const c = callouts[i];
        c.age += dt;
        c.y -= 0.06 * dt;
        if (c.age >= c.maxAge) callouts.splice(i, 1);
      }

      // ===================== 60 FPS RENDER =====================
      const stage = getStageForElapsed(elapsedSec);
      ctx.save();
      if (screenShake > 0.2) {
        ctx.translate(
          (Math.random() - 0.5) * screenShake * dpr,
          (Math.random() - 0.5) * screenShake * dpr,
        );
      }

      // Sky gradient per active data stage
      const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
      skyGrad.addColorStop(0, stage.skyTopHex);
      skyGrad.addColorStop(1, stage.skyBottomHex);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle atmospheric dust/star drift
      ctx.fillStyle =
        stage.id === 'hcm'
          ? 'rgba(186, 230, 253, 0.24)'
          : stage.id === 'hanoi-2025'
            ? 'rgba(251, 146, 60, 0.22)'
            : 'rgba(192, 132, 252, 0.28)';
      for (const s of ambientStars) {
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r * dpr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Atmospheric haze wash
      ctx.fillStyle = stage.fogRgba;
      ctx.fillRect(0, 0, w, h);

      // Subtle stage lane guide along lung plane
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1 * dpr;
      ctx.setLineDash([6 * dpr, 8 * dpr]);
      ctx.beginPath();
      ctx.moveTo(w * 0.05, h * PLAYER_Y_NORM);
      ctx.lineTo(w * 0.95, h * PLAYER_Y_NORM);
      ctx.stroke();
      ctx.setLineDash([]);

      // Render Boss Hải Phòng full-screen dust waves (telegraph + active sweeping wall)
      if (currentPhase === 'playing') {
        for (const wave of BOSS_WAVE_SCHEDULE) {
          if (
            elapsedSec >= wave.telegraphStartSec &&
            elapsedSec < wave.impactSec
          ) {
            const prog =
              (elapsedSec - wave.telegraphStartSec) /
              (wave.impactSec - wave.telegraphStartSec);
            // Pulsing purple warning curtain descending from top edge
            const warnH = h * (0.08 + prog * 0.14);
            const warnGrad = ctx.createLinearGradient(0, 0, 0, warnH);
            warnGrad.addColorStop(0, 'rgba(168, 85, 247, 0.72)');
            warnGrad.addColorStop(1, 'rgba(168, 85, 247, 0)');
            ctx.fillStyle = warnGrad;
            ctx.fillRect(0, 0, w, warnH);

            ctx.strokeStyle = 'rgba(232, 121, 249, 0.85)';
            ctx.lineWidth = 2.5 * dpr;
            ctx.beginPath();
            ctx.moveTo(0, warnH);
            ctx.lineTo(w, warnH);
            ctx.stroke();
          } else if (
            elapsedSec >= wave.impactSec &&
            elapsedSec <= wave.impactSec + wave.durationSec
          ) {
            const sweepProg =
              (elapsedSec - wave.impactSec) / wave.durationSec;
            const waveY = sweepProg * h * 1.12;
            const bandH = h * 0.24;
            const waveGrad = ctx.createLinearGradient(
              0,
              waveY - bandH,
              0,
              waveY + bandH * 0.35,
            );
            waveGrad.addColorStop(0, 'rgba(168, 85, 247, 0)');
            waveGrad.addColorStop(0.55, 'rgba(192, 132, 252, 0.88)');
            waveGrad.addColorStop(0.85, 'rgba(244, 63, 94, 0.92)');
            waveGrad.addColorStop(1, 'rgba(244, 63, 94, 0)');
            ctx.fillStyle = waveGrad;
            ctx.fillRect(0, waveY - bandH, w, bandH * 1.35);

            // Sweeping horizontal laser crest
            ctx.strokeStyle = '#f5d0fe';
            ctx.lineWidth = 3.5 * dpr;
            ctx.beginPath();
            ctx.moveTo(0, waveY);
            ctx.lineTo(w, waveY);
            ctx.stroke();
          }
        }
      }

      // Render falling hazards & heal pickups
      for (const e of entities) {
        const px = e.x * w;
        const py = e.y * h;
        const rPx = e.radius * w;

        ctx.save();
        if (e.kind === 'no2-arrow') {
          // Fast orange NO2 arrow with glowing wake
          ctx.translate(px, py);
          ctx.shadowColor = '#fb923c';
          ctx.shadowBlur = 12 * dpr;

          const trailGrad = ctx.createLinearGradient(0, -rPx * 2.4, 0, rPx);
          trailGrad.addColorStop(0, 'rgba(251, 146, 60, 0)');
          trailGrad.addColorStop(1, 'rgba(249, 115, 22, 0.88)');
          ctx.fillStyle = trailGrad;
          ctx.beginPath();
          ctx.moveTo(-rPx * 0.32, -rPx * 2.3);
          ctx.lineTo(rPx * 0.32, -rPx * 2.3);
          ctx.lineTo(rPx * 0.16, 0);
          ctx.lineTo(-rPx * 0.16, 0);
          ctx.closePath();
          ctx.fill();

          // Sharp orange arrow head
          ctx.fillStyle = '#fb923c';
          ctx.strokeStyle = '#fed7aa';
          ctx.lineWidth = 1.6 * dpr;
          ctx.beginPath();
          ctx.moveTo(0, rPx * 1.15);
          ctx.lineTo(-rPx * 0.72, -rPx * 0.45);
          ctx.lineTo(0, -rPx * 0.15);
          ctx.lineTo(rPx * 0.72, -rPx * 0.45);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.shadowBlur = 0;
          ctx.fillStyle = '#fff7ed';
          ctx.font = `700 ${Math.max(9, Math.round(9 * dpr))}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.fillText('NO₂', 0, -rPx * 0.8);
        } else if (e.kind === 'pm25-dust' || e.kind === 'hp-boss-dust') {
          const isBossDust = e.kind === 'hp-boss-dust';
          const mainCol = isBossDust ? '#c084fc' : '#f97316';
          const coreCol = isBossDust ? '#f43f5e' : '#ef4444';
          ctx.shadowColor = mainCol;
          ctx.shadowBlur = 14 * dpr;

          const g = ctx.createRadialGradient(px, py, 0, px, py, rPx * 1.25);
          g.addColorStop(0, '#fef2f2');
          g.addColorStop(0.45, coreCol);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, rPx * 1.25, 0, Math.PI * 2);
          ctx.fill();

          // Spiky particulate speckles
          ctx.fillStyle = mainCol;
          for (let k = 0; k < 4; k++) {
            const ang = e.phase + elapsedSec * 2 + (k * Math.PI) / 2;
            ctx.beginPath();
            ctx.arc(
              px + Math.cos(ang) * rPx * 0.65,
              py + Math.sin(ang) * rPx * 0.65,
              rPx * 0.24,
              0,
              Math.PI * 2,
            );
            ctx.fill();
          }
        } else if (e.kind === 'raindrop') {
          // Cyan healing raindrop
          ctx.translate(px, py);
          ctx.shadowColor = '#38bdf8';
          ctx.shadowBlur = 14 * dpr;
          ctx.fillStyle = '#38bdf8';
          ctx.strokeStyle = '#e0f2fe';
          ctx.lineWidth = 1.6 * dpr;
          ctx.beginPath();
          ctx.moveTo(0, -rPx * 1.1);
          ctx.bezierCurveTo(
            rPx * 0.85,
            0,
            rPx * 0.8,
            rPx * 0.95,
            0,
            rPx * 0.95,
          );
          ctx.bezierCurveTo(
            -rPx * 0.8,
            rPx * 0.95,
            -rPx * 0.85,
            0,
            0,
            -rPx * 1.1,
          );
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          // Emerald healing green leaf
          ctx.translate(px, py);
          ctx.rotate(Math.sin(elapsedSec * 3.5 + e.phase) * 0.35);
          ctx.shadowColor = '#34d399';
          ctx.shadowBlur = 14 * dpr;
          ctx.fillStyle = '#22c55e';
          ctx.strokeStyle = '#bbf7d0';
          ctx.lineWidth = 1.6 * dpr;
          ctx.beginPath();
          ctx.moveTo(0, -rPx * 1.05);
          ctx.quadraticCurveTo(rPx * 0.95, -rPx * 0.1, 0, rPx * 1.05);
          ctx.quadraticCurveTo(-rPx * 0.95, -rPx * 0.1, 0, -rPx * 1.05);
          ctx.fill();
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(0, -rPx * 0.7);
          ctx.lineTo(0, rPx * 0.75);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Render player Lung icon + optional cyan N95 Shield
      const lungPxX = playerX * w;
      const lungPxY = PLAYER_Y_NORM * h;
      const lungScale = Math.max(0.85, Math.min(1.4, w / 860)) * dpr;

      // Cooldown halo indicator under Lung when shield is recharging
      if (shieldTimer.cooldownRemaining > 0) {
        const readyFrac =
          1 - shieldTimer.cooldownRemaining / SHIELD_COOLDOWN_SEC;
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
        ctx.lineWidth = 2.5 * dpr;
        ctx.beginPath();
        ctx.arc(
          lungPxX,
          lungPxY,
          SHIELD_RADIUS_NORM * w * 0.72,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * readyFrac,
        );
        ctx.stroke();
        ctx.restore();
      }

      drawLungsIcon(
        ctx,
        lungPxX,
        lungPxY,
        lungScale,
        lungHp / 100,
        now / 1000,
      );

      if (shieldTimer.activeRemaining > 0) {
        drawN95CyanShield(
          ctx,
          lungPxX,
          lungPxY,
          SHIELD_RADIUS_NORM * w,
          shieldTimer.activeRemaining / SHIELD_DURATION_SEC,
          now / 1000,
        );
      }

      // Render burst particles
      for (const b of bursts) {
        const alpha = Math.max(0, 1 - b.age / b.maxAge);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(b.x * w, b.y * h, b.size * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Render floating callouts
      for (const c of callouts) {
        const alpha = Math.max(0, 1 - c.age / c.maxAge);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `800 ${Math.round(13 * dpr)}px "Be Vietnam Pro", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
        ctx.fillText(c.text, c.x * w + 1, c.y * h + 1);
        ctx.fillStyle = c.color;
        ctx.fillText(c.text, c.x * w, c.y * h);
        ctx.restore();
      }

      // Boss purple flash & damage red vignette overlays
      if (purpleFlashAlpha > 0.01) {
        ctx.fillStyle = `rgba(168, 85, 247, ${purpleFlashAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      }
      if (hitVignetteAlpha > 0.01) {
        const vig = ctx.createRadialGradient(
          w * 0.5,
          h * 0.5,
          w * 0.25,
          w * 0.5,
          h * 0.5,
          w * 0.7,
        );
        vig.addColorStop(0, 'rgba(239, 68, 68, 0)');
        vig.addColorStop(
          1,
          `rgba(239, 68, 68, ${hitVignetteAlpha.toFixed(3)})`,
        );
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();

      // Throttled HUD React sync (~10 Hz)
      if (now - lastHudSync >= 100) {
        lastHudSync = now;
        setHud({
          elapsedSec,
          timeLeftSec: Math.max(0, GAME_DURATION_SEC - elapsedSec),
          lungHp,
          score: Math.round(score),
          ugBlocked: Number(ugBlocked.toFixed(1)),
          perfectShields,
          bossWavesBlocked,
          stage,
          shieldActiveSec: shieldTimer.activeRemaining,
          shieldCooldownSec: shieldTimer.cooldownRemaining,
          headTiltDeg: telemetry.headTilt.angleDeg,
          hasFace: telemetry.hasFace,
          hasHand: telemetry.hasHand,
          handCovering: telemetry.handCoveringNoseMouth,
          bossAlertBanner: activeBossBanner,
        });
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [bundle, vision.telemetryRef, vision.videoRef]);

  const shieldReady = canActivateShield({
    activeRemaining: hud.shieldActiveSec,
    cooldownRemaining: hud.shieldCooldownSec,
  });

  return (
    <section
      aria-label="Mini-game CV Khiên N95"
      className="absolute inset-0 z-20 flex flex-col overflow-hidden bg-slate-950/96 backdrop-blur-xl"
    >
      {/* Hidden shared webcam video element (640x480) */}
      <video
        ref={vision.videoRef}
        playsInline
        muted
        className="pointer-events-none fixed -top-[9999px] -left-[9999px] h-px w-px opacity-0"
      />

      {/* Top Game HUD Bar */}
      <div className="z-10 border-b border-slate-800/90 bg-slate-950/90 px-4 py-2.5 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-cyan-400/40 bg-cyan-500/15 text-cyan-300">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold tracking-tight text-slate-50">
                  Mini-game CV &ldquo;Khiên N95&rdquo;
                </h2>
                <span
                  className="rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold"
                  style={{
                    color: hud.stage.accentHex,
                    borderColor: `${hud.stage.accentHex}55`,
                    backgroundColor: `${hud.stage.accentHex}1a`,
                  }}
                >
                  {hud.stage.titleVi}
                </span>
              </div>
              <p className="font-mono text-[10px] text-slate-400">
                Nghiêng đầu / ← → lái Lá phổi · Che mũi–miệng / Shift / Space
                bật Khiên N95
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-white"
            >
              {cameraWanted && vision.cameraActive ? (
                <>
                  <Camera className="h-3.5 w-3.5 text-emerald-400" />
                  <span>CV Bật</span>
                </>
              ) : (
                <>
                  <CameraOff className="h-3.5 w-3.5 text-amber-400" />
                  <span>Phím (Bật Cam)</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSfxMuted((m) => !m)}
              aria-label={sfxMuted ? 'Bật âm thanh game' : 'Tắt âm thanh game'}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-slate-500"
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
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-slate-500 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                <span>Đóng</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Arena Wrapper */}
      <div className="relative flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          className="h-full w-full"
          aria-label="Đấu trường Mini-game CV Khiên N95 bảo vệ Lá phổi"
        />

        {/* Top-Center Live Telemetry Strip during Gameplay */}
        {phase === 'playing' && (
          <div className="pointer-events-none absolute top-3 right-3 left-3 flex flex-col items-center gap-2">
            <div className="glass-panel flex flex-wrap items-center justify-center gap-3 rounded-2xl px-4 py-2 sm:gap-5">
              {/* Lung HP */}
              <div className="flex items-center gap-2">
                <HeartPulse
                  className={`h-4 w-4 ${
                    hud.lungHp > 50
                      ? 'text-rose-400'
                      : hud.lungHp > 25
                        ? 'text-amber-400'
                        : 'animate-pulse text-red-500'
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
                        hud.lungHp > 50
                          ? 'bg-emerald-400'
                          : hud.lungHp > 25
                            ? 'bg-amber-400'
                            : 'bg-rose-500'
                      }`}
                      style={{ width: `${Math.max(0, hud.lungHp)}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Countdown Timer */}
              <div className="flex flex-col items-center border-x border-slate-800 px-3 sm:px-4">
                <span className="font-mono text-[9px] text-slate-400 uppercase">
                  THỜI GIAN
                </span>
                <span className="font-mono text-lg font-extrabold text-white tabular-nums">
                  {hud.timeLeftSec.toFixed(1).replace('.', ',')}s
                </span>
              </div>

              {/* N95 Shield Gauge */}
              <div className="flex items-center gap-2">
                <Shield
                  className={`h-4 w-4 ${
                    hud.shieldActiveSec > 0
                      ? 'text-cyan-300'
                      : shieldReady
                        ? 'text-emerald-400'
                        : 'text-slate-500'
                  }`}
                />
                <div className="w-28">
                  <div className="flex justify-between font-mono text-[10px]">
                    <span className="text-slate-300">KHIÊN N95</span>
                    <span
                      className={`font-bold tabular-nums ${
                        hud.shieldActiveSec > 0
                          ? 'text-cyan-300'
                          : shieldReady
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                      }`}
                    >
                      {hud.shieldActiveSec > 0
                        ? `${hud.shieldActiveSec.toFixed(1)}s`
                        : shieldReady
                          ? 'SẴN SÀNG'
                          : `${hud.shieldCooldownSec.toFixed(1)}s`}
                    </span>
                  </div>
                  <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full ${
                        hud.shieldActiveSec > 0
                          ? 'bg-cyan-400'
                          : shieldReady
                            ? 'bg-emerald-400'
                            : 'bg-amber-500/80'
                      }`}
                      style={{
                        width: `${
                          hud.shieldActiveSec > 0
                            ? (hud.shieldActiveSec / SHIELD_DURATION_SEC) * 100
                            : shieldReady
                              ? 100
                              : (1 - hud.shieldCooldownSec / SHIELD_COOLDOWN_SEC) *
                                100
                        }%`,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Score & µg/m³ blocked */}
              <div className="hidden items-center gap-4 border-l border-slate-800 pl-4 font-mono sm:flex">
                <div>
                  <div className="text-[9px] text-slate-400">ĐIỂM</div>
                  <div className="text-sm font-extrabold text-sky-300 tabular-nums">
                    {hud.score}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-400">ĐÃ CHẶN</div>
                  <div className="text-sm font-extrabold text-cyan-300 tabular-nums">
                    {formatViNumber(hud.ugBlocked, 0)} µg/m³
                  </div>
                </div>
              </div>
            </div>

            {/* 3-Stage 30s Progress Bar */}
            <div className="flex w-full max-w-xl items-center gap-1 rounded-full border border-slate-800/80 bg-slate-950/75 p-1 backdrop-blur-sm">
              {GAME_STAGES.map((st) => {
                const span = st.endSec - st.startSec;
                const fill = Math.max(
                  0,
                  Math.min(1, (hud.elapsedSec - st.startSec) / span),
                );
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

            {/* Boss Wave Urgent Telegraph Banner */}
            {hud.bossAlertBanner && (
              <div className="animate-pulse rounded-xl border border-purple-400/80 bg-purple-950/90 px-4 py-1.5 font-mono text-xs font-extrabold tracking-wide text-purple-100 shadow-lg shadow-purple-500/30">
                ⚡ {hud.bossAlertBanner}
              </div>
            )}
          </div>
        )}

        {/* Picture-in-Picture Live Webcam Monitor (bottom-right) */}
        {vision.cameraActive && (
          <div className="pointer-events-none absolute right-3 bottom-3 overflow-hidden rounded-xl border border-cyan-500/45 bg-slate-950/90 shadow-xl sm:right-5 sm:bottom-5">
            <canvas
              ref={pipCanvasRef}
              width={148}
              height={110}
              className="block h-[96px] w-[128px] sm:h-[110px] sm:w-[148px]"
            />
            <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/95 px-2 py-1 font-mono text-[9px] text-slate-300">
              <span className={hud.hasFace ? 'text-emerald-300' : 'text-amber-300'}>
                {hud.hasFace ? '● FACE' : '○ FACE'}
              </span>
              <span className={hud.handCovering ? 'text-cyan-300' : 'text-slate-400'}>
                {hud.handCovering ? 'N95 GESTURE!' : 'HAND READY'}
              </span>
            </div>
          </div>
        )}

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

        {/* START BRIEFING OVERLAY */}
        {phase === 'ready' && (
          <div className="absolute inset-0 z-10 flex items-center justify-center overflow-y-auto bg-slate-950/72 p-3 backdrop-blur-sm sm:p-4">
            <div className="glass-panel my-auto w-full max-w-2xl rounded-3xl p-4 sm:p-5 2xl:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 font-mono text-[11px] font-bold text-cyan-200">
                  <Sparkles className="h-3.5 w-3.5" />
                  MINI-GAME CV 30 GIÂY · DỮ LIỆU 2022–2026
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {vision.cameraActive
                    ? 'Webcam CV + Bàn phím song song'
                    : 'Bàn phím sẵn sàng (←/→, Shift/Space)'}
                </span>
              </div>

              <h3 className="mt-3 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                Khiên N95 — Hộ Vệ Lá Phổi Qua 3 Đô Thị Việt Nam
              </h3>

              {/* 3 Real-Data Stage Preview Cards */}
              <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
                {GAME_STAGES.map((st) => (
                  <div
                    key={st.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3"
                  >
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span style={{ color: st.accentHex }} className="font-bold">
                        {st.startSec}–{st.endSec}s
                      </span>
                      <Wind className="h-3 w-3 text-slate-500" />
                    </div>
                    <div className="mt-1 text-xs font-bold text-slate-100">
                      {st.titleVi}
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-slate-400">
                      {st.subtitleVi}
                    </p>
                    <div
                      className="mt-2 font-mono text-[10px] font-semibold"
                      style={{ color: st.accentHex }}
                    >
                      {st.statTagVi}
                    </div>
                  </div>
                ))}
              </div>

              {/* Dual Parallel Controls Box */}
              <div className="mt-4 grid gap-2.5 rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5 sm:grid-cols-2">
                <div className="flex items-start gap-2.5">
                  <ScanFace className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                  <div className="text-xs text-slate-300">
                    <div className="font-bold text-slate-100">
                      Lái Lá phổi (Song song)
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      <strong className="text-sky-200">Nghiêng đầu</strong> trái/phải
                      trước camera <strong>HOẶC</strong> bấm phím{' '}
                      <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px]">
                        ←
                      </kbd>{' '}
                      /{' '}
                      <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px]">
                        →
                      </kbd>
                      .
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <Shield className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                  <div className="text-xs text-slate-300">
                    <div className="font-bold text-slate-100">
                      Bật Khiên N95 (2,5s · Hồi 3,5s)
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      <strong className="text-cyan-200">
                        Đưa tay che mũi–miệng
                      </strong>{' '}
                      <strong>HOẶC</strong> bấm{' '}
                      <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px]">
                        Shift
                      </kbd>{' '}
                      /{' '}
                      <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px]">
                        Space
                      </kbd>
                      .
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={startGame}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-400 to-emerald-400 px-6 py-3 text-sm font-extrabold text-slate-950 shadow-lg shadow-cyan-500/25 transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-cyan-300"
                >
                  <Play className="h-4 w-4 fill-slate-950" />
                  <span>Bắt đầu thử thách 30 giây</span>
                </button>

                <span className="font-mono text-[11px] text-slate-400">
                  Mẹo: Bấm Space / Enter để bắt đầu nhanh
                </span>
              </div>
            </div>
          </div>
        )}

        {/* SUMMARY / RESULT SCREEN WITH WHO 2021 MESSAGE CARD */}
        {phase === 'finished' && summary && (
          <div className="absolute inset-0 z-10 flex items-center justify-center overflow-y-auto bg-slate-950/82 p-4 backdrop-blur-md">
            <div className="glass-panel my-auto w-full max-w-2xl rounded-3xl p-5 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-[11px] font-bold tracking-wider text-cyan-300 uppercase">
                    TỔNG KẾT CHIẾN DỊCH KHIÊN N95 ({summary.survivedSec}s / 30s)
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
                    HẠNG
                  </span>
                  <span
                    className="font-mono text-3xl leading-none font-black"
                    style={{ color: summary.rankAccentHex }}
                  >
                    {summary.rank}
                  </span>
                </div>
              </div>

              {/* 4 Key Performance KPIs */}
              <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Award className="h-3.5 w-3.5 text-sky-400" />
                    <span>Điểm tổng</span>
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-sky-300 tabular-nums">
                    {summary.score.toLocaleString('vi-VN')}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Shield className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Khiên chuẩn</span>
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-cyan-300 tabular-nums">
                    {summary.perfectShields} lần
                  </div>
                  <div className="font-mono text-[9px] text-slate-400">
                    Boss chặn {summary.bossWavesBlocked}/2 sóng
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Wind className="h-3.5 w-3.5 text-purple-400" />
                    <span>Đã chặn bụi</span>
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-purple-300 tabular-nums">
                    {formatViNumber(summary.ugBlocked, 1)}
                  </div>
                  <div className="font-mono text-[9px] text-slate-400">
                    µg/m³ PM2.5/NO₂
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <HeartPulse className="h-3.5 w-3.5 text-emerald-400" />
                    <span>HP Lá phổi</span>
                  </div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-emerald-300 tabular-nums">
                    {summary.lungHp}%
                  </div>
                  <div className="font-mono text-[9px] text-slate-400">
                    Hồi phục: {summary.healsCollected} lần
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
                    <span>Chơi lại 30 giây</span>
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
