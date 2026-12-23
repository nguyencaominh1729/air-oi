import type { AirQualityBundle } from '../types/airQuality';

export const AIR_NINJA_DURATION_SEC = 35;
export const MAX_BLADE_TRAIL_POINTS = 8;
export const BLADE_TRAIL_TTL_MS = 220;
/** Minimum normalized speed (arena-heights / sec) to trigger katana whoosh SFX & rapid Boss frenzy hits */
export const WHOOSH_SPEED_THRESHOLD = 0.72;
export const BOSS_FRENZY_SPEED_THRESHOLD = 0.22;
/** Boss Hải Phòng 19/05/2023 Dust Storm Core: 42 HP with Phase 2 Enrage at <= 50% HP */
export const BOSS_CORE_MAX_HP = 42;
export const BOSS_ENRAGE_HP_THRESHOLD = Math.ceil(BOSS_CORE_MAX_HP * 0.5);
export const BOSS_DEFEAT_BONUS_SCORE = 1200;
export const BOSS_DEFEAT_HEAL_HP = 20;
export const BOSS_PM25_MASS_UG = 228.02;

export type NinjaStageId = 'hcm' | 'hanoi' | 'boss-haiphong';
export type NinjaRank = 'S' | 'A' | 'B' | 'C';

export interface NinjaStageDescriptor {
  id: NinjaStageId;
  startSec: number;
  endSec: number;
  titleVi: string;
  subtitleVi: string;
  hudNoteVi: string;
  statTagVi: string;
  accentHex: string;
  skyTopHex: string;
  skyBottomHex: string;
  veilRgba: string;
}

export interface NinjaDatasetStats {
  hcmPm25: number;
  hcmNo2: number;
  hanoiPm25: number;
  hanoiBadDays: number;
  hanoiBadPct: number;
  bossDateVi: string;
  bossUsAqi: number;
  bossPm25: number;
  whoLimitUg: number;
  whoExceedPct: number;
  whoExceedDays: number;
  whoTotalDays: number;
}

export interface AirNinjaSummary {
  score: number;
  rank: NinjaRank;
  rankTitleVi: string;
  rankAccentHex: string;
  maxCombo: number;
  pm25SlashedCount: number;
  pm25DestroyedUg: number;
  no2Dodged: number;
  no2Mistakes: number;
  healsSliced: number;
  bossDefeated: boolean;
  bossHitsLanded: number;
  bossMaxHp: number;
  bossReached: boolean;
  lungHp: number;
  survivedSec: number;
  whoLimitUg: number;
  whoExceedPct: number;
  whoExceedDays: number;
  whoTotalDays: number;
  whoMessageVi: string;
}

export function extractNinjaDatasetStats(
  bundle?: AirQualityBundle | null,
): NinjaDatasetStats {
  const hcm = bundle?.cities.find((c) => c.id === 'Ho Chi Minh City');
  const hanoi = bundle?.cities.find((c) => c.id === 'Hanoi');
  const hpPeak =
    bundle?.aggregates.top10_worst.find(
      (d) => d.city === 'Haiphong' && d.date === '2023-05-19',
    ) ?? bundle?.aggregates.top10_worst[0];
  const whoPm25 = bundle?.aggregates.who_exceedance.find(
    (item) => item.metric === 'pm2_5',
  );

  return {
    hcmPm25: hcm?.means.pm2_5 ?? 26.33,
    hcmNo2: hcm?.means.nitrogen_dioxide ?? 31.88,
    hanoiPm25: hanoi?.means.pm2_5 ?? 44.8,
    hanoiBadDays: hanoi?.days_over_150 ?? 311,
    hanoiBadPct: hanoi?.pct_over_150 ?? 24.03,
    bossDateVi: '19/05/2023',
    bossUsAqi: hpPeak?.us_aqi ?? 280.54,
    bossPm25: hpPeak?.pm2_5 ?? 228.02,
    whoLimitUg: whoPm25?.who_limit ?? 15,
    whoExceedPct: whoPm25?.exceed_pct ?? 91.81,
    whoExceedDays: whoPm25?.exceed_days ?? 3564,
    whoTotalDays: whoPm25?.total_days ?? 3882,
  };
}

export function buildNinjaStages(
  bundle?: AirQualityBundle | null,
): readonly NinjaStageDescriptor[] {
  const s = extractNinjaDatasetStats(bundle);
  const hcmPm = s.hcmPm25.toFixed(2);
  const hcmNo2 = s.hcmNo2.toFixed(2);
  const hnPm = s.hanoiPm25.toFixed(2);
  const hnPct = s.hanoiBadPct.toFixed(2);
  const bossAqi = s.bossUsAqi.toFixed(2);
  const bossPm = s.bossPm25.toFixed(2);

  return [
    {
      id: 'hcm',
      startSec: 0,
      endSec: 10,
      titleVi: 'Màn 1 · TP.HCM',
      subtitleVi: `PM2.5 vừa (${hcmPm} µg/m³) · CẤM chém bẫy NO₂ cam (${hcmNo2} µg/m³), nghiêng đầu né!`,
      hudNoteVi: `PM2.5 ${hcmPm} µg/m³ · Bẫy NO₂ ${hcmNo2} µg/m³`,
      statTagVi: `PM2.5 ${hcmPm} · NO₂ ${hcmNo2} µg/m³`,
      accentHex: '#34d399',
      skyTopHex: '#05232b',
      skyBottomHex: '#0c3b4a',
      veilRgba: 'rgba(16, 185, 129, 0.10)',
    },
    {
      id: 'hanoi',
      startSec: 10,
      endSec: 22,
      titleVi: 'Màn 2 · Hà Nội',
      subtitleVi: `Mưa bụi PM2.5 dày đặc (${hnPm} µg/m³) hội tụ về mũi–miệng · Chém 2 tay & ăn mưa/lá xanh hồi HP`,
      hudNoteVi: `${s.hanoiBadDays} ngày xấu — ${hnPct}% · PM2.5 ${hnPm} µg/m³`,
      statTagVi: `${s.hanoiBadDays} ngày xấu — ${hnPct}%`,
      accentHex: '#fb923c',
      skyTopHex: '#25150e',
      skyBottomHex: '#462213',
      veilRgba: 'rgba(249, 115, 22, 0.18)',
    },
    {
      id: 'boss-haiphong',
      startSec: 22,
      endSec: AIR_NINJA_DURATION_SEC,
      titleVi: 'Màn 3 · Boss Hải Phòng 19/05/2023',
      subtitleVi: `Lõi Bão Bụi (${BOSS_CORE_MAX_HP} HP · 2 pha, Cuồng Nộ dưới 50% HP) bắn sóng bụi dày kèm bẫy NO₂!`,
      hudNoteVi: `BOSS ${s.bossDateVi} • US AQI ${bossAqi} • PM2.5 ${bossPm} µg/m³`,
      statTagVi: `US AQI ${bossAqi} · ${BOSS_CORE_MAX_HP} HP`,
      accentHex: '#c084fc',
      skyTopHex: '#1b0729',
      skyBottomHex: '#3b0b42',
      veilRgba: 'rgba(168, 85, 247, 0.24)',
    },
  ] as const;
}

export const DEFAULT_NINJA_STAGES: readonly NinjaStageDescriptor[] =
  buildNinjaStages(null);

export function getNinjaStageForElapsed(
  elapsedSec: number,
  stages: readonly NinjaStageDescriptor[] = DEFAULT_NINJA_STAGES,
): NinjaStageDescriptor {
  if (elapsedSec < stages[0].endSec) return stages[0];
  if (elapsedSec < stages[1].endSec) return stages[1];
  return stages[2];
}

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Exact line-segment vs circle intersection test in pixel (or isotropic) space.
 * Returns true if the segment AB intersects or lies inside the circle centered at C with radius r.
 */
export function segmentIntersectsCircle(
  a: Point2D,
  b: Point2D,
  center: Point2D,
  radius: number,
): boolean {
  if (radius <= 0) return false;
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abLenSq = abx * abx + aby * aby;

  if (abLenSq < 1e-8) {
    const dx = center.x - a.x;
    const dy = center.y - a.y;
    return dx * dx + dy * dy <= radius * radius;
  }

  let t = ((center.x - a.x) * abx + (center.y - a.y) * aby) / abLenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;

  const closestX = a.x + t * abx;
  const closestY = a.y + t * aby;
  const dx = center.x - closestX;
  const dy = center.y - closestY;
  return dx * dx + dy * dy <= radius * radius;
}

/**
 * Computes normalized slash speed in arena-heights per second between two points in pixel space.
 */
export function computeNormalizedSlashSpeed(
  aPx: Point2D,
  bPx: Point2D,
  dtSec: number,
  arenaRefPx: number,
): number {
  if (dtSec <= 1e-5 || arenaRefPx <= 1) return 0;
  const distPx = Math.hypot(bPx.x - aPx.x, bPx.y - aPx.y);
  return distPx / arenaRefPx / dtSec;
}

export interface BladeTrailSample {
  x: number; // pixel x
  y: number; // pixel y
  t: number; // performance.now() ms
}

/**
 * Appends a point to a blade trail while capping length at MAX_BLADE_TRAIL_POINTS (8)
 * and pruning expired points older than maxAgeMs.
 */
export function pushBladeTrailSample(
  trail: BladeTrailSample[],
  sample: BladeTrailSample,
  maxPoints = MAX_BLADE_TRAIL_POINTS,
  maxAgeMs = BLADE_TRAIL_TTL_MS,
): BladeTrailSample[] {
  const cutoff = sample.t - maxAgeMs;
  const fresh = trail.filter((pt) => pt.t >= cutoff);
  fresh.push(sample);
  if (fresh.length > maxPoints) {
    return fresh.slice(fresh.length - maxPoints);
  }
  return fresh;
}

/**
 * Projects a mirrored normalized webcam coordinate (0..1) into canvas pixel coordinates
 * matching CSS `object-cover` framing so landmarks stay locked over the real video feed.
 */
export function projectWebcamNormToCanvasPx(
  mirroredX: number,
  normY: number,
  videoW: number,
  videoH: number,
  canvasW: number,
  canvasH: number,
): Point2D {
  if (videoW <= 0 || videoH <= 0 || canvasW <= 0 || canvasH <= 0) {
    return { x: mirroredX * canvasW, y: normY * canvasH };
  }
  const videoAspect = videoW / videoH;
  const canvasAspect = canvasW / canvasH;

  let drawW: number;
  let drawH: number;
  let offsetX: number;
  let offsetY: number;

  if (canvasAspect > videoAspect) {
    drawW = canvasW;
    drawH = canvasW / videoAspect;
    offsetX = 0;
    offsetY = (canvasH - drawH) * 0.5;
  } else {
    drawH = canvasH;
    drawW = canvasH * videoAspect;
    offsetX = (canvasW - drawW) * 0.5;
    offsetY = 0;
  }

  return {
    x: offsetX + mirroredX * drawW,
    y: offsetY + normY * drawH,
  };
}

export function computeComboMultiplier(combo: number): number {
  if (combo >= 20) return 3.0;
  if (combo >= 12) return 2.5;
  if (combo >= 6) return 2.0;
  if (combo >= 3) return 1.5;
  return 1.0;
}

export function computeNinjaRank(input: {
  score: number;
  lungHp: number;
  bossDefeated: boolean;
  maxCombo: number;
  survivedSec: number;
}): { rank: NinjaRank; titleVi: string; accentHex: string } {
  const survivedFull = input.survivedSec >= AIR_NINJA_DURATION_SEC - 0.15;
  if (
    survivedFull &&
    input.bossDefeated &&
    (input.score >= 3000 || (input.lungHp >= 65 && input.maxCombo >= 10))
  ) {
    return {
      rank: 'S',
      titleVi: 'Đại Sư Air Ninja · Trả Lại Bầu Trời Xanh',
      accentHex: '#22d3ee',
    };
  }
  if (
    survivedFull &&
    (input.bossDefeated || input.score >= 1900 || input.lungHp >= 55)
  ) {
    return {
      rank: 'A',
      titleVi: 'Kiếm Sĩ Khí Quyển Vững Tay',
      accentHex: '#34d399',
    };
  }
  if (input.score >= 1000 || input.survivedSec >= 22) {
    return {
      rank: 'B',
      titleVi: 'Chiến Binh Lọc Bụi — Chú Ý Bẫy NO₂ & Boss',
      accentHex: '#f59e0b',
    };
  }
  return {
    rank: 'C',
    titleVi: 'Vùng Hô Hấp Chịu Áp Lực Bụi Mịn Cao',
    accentHex: '#f43f5e',
  };
}

export function buildAirNinjaSummary(
  stats: {
    score: number;
    maxCombo: number;
    pm25SlashedCount: number;
    pm25DestroyedUg: number;
    no2Dodged: number;
    no2Mistakes: number;
    healsSliced: number;
    bossDefeated: boolean;
    bossHitsLanded: number;
    bossReached: boolean;
    lungHp: number;
    survivedSec: number;
  },
  bundle?: AirQualityBundle | null,
): AirNinjaSummary {
  const data = extractNinjaDatasetStats(bundle);
  const rankInfo = computeNinjaRank({
    score: stats.score,
    lungHp: stats.lungHp,
    bossDefeated: stats.bossDefeated,
    maxCombo: stats.maxCombo,
    survivedSec: stats.survivedSec,
  });

  const exceedPctStr = data.whoExceedPct.toFixed(2).replace('.', ',');

  return {
    score: Math.round(stats.score),
    rank: rankInfo.rank,
    rankTitleVi: rankInfo.titleVi,
    rankAccentHex: rankInfo.accentHex,
    maxCombo: stats.maxCombo,
    pm25SlashedCount: stats.pm25SlashedCount,
    pm25DestroyedUg: Number(stats.pm25DestroyedUg.toFixed(1)),
    no2Dodged: stats.no2Dodged,
    no2Mistakes: stats.no2Mistakes,
    healsSliced: stats.healsSliced,
    bossDefeated: stats.bossDefeated,
    bossHitsLanded: Math.min(BOSS_CORE_MAX_HP, stats.bossHitsLanded),
    bossMaxHp: BOSS_CORE_MAX_HP,
    bossReached: stats.bossReached,
    lungHp: Math.round(Math.max(0, Math.min(100, stats.lungHp))),
    survivedSec: Number(
      Math.min(AIR_NINJA_DURATION_SEC, stats.survivedSec).toFixed(1),
    ),
    whoLimitUg: data.whoLimitUg,
    whoExceedPct: data.whoExceedPct,
    whoExceedDays: data.whoExceedDays,
    whoTotalDays: data.whoTotalDays,
    whoMessageVi: `Theo chuẩn WHO 2021 (${data.whoLimitUg} µg/m³ PM2.5/24h), có tới ${exceedPctStr}% số ngày (${data.whoExceedDays.toLocaleString('vi-VN')}/${data.whoTotalDays.toLocaleString('vi-VN')} ngày giai đoạn 2022–2026) tại Hà Nội, Hải Phòng và TP.HCM vượt ngưỡng an toàn. Ngoài đời không thể vung kiếm chém bụi — theo dõi AQI, tránh giờ cao điểm NO₂ và đeo khẩu trang N95 đúng lúc mới bảo vệ được vùng hô hấp.`,
  };
}

/**
 * Self-contained procedural Web Audio synthesizer for Air Ninja (Chém bụi mịn).
 * Generates sword whoosh, combo-pitched dust pops/chimes, NO2 trap blasts,
 * heal chimes, Boss siren, and sky-clearing fanfare with zero external files.
 */
export class AirNinjaSfx {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastWhooshMs = 0;

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const win = window as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const Ctor = win.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.35);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  /** Crisp katana air whoosh (throttled to avoid noise clutter during rapid swings) */
  public playWhoosh(intensity = 1): void {
    const nowMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastWhooshMs < 135) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.lastWhooshMs = nowMs;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.ensureNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.6, now);
    const clamped = Math.max(0.5, Math.min(1.8, intensity));
    filter.frequency.setValueAtTime(360 * clamped, now);
    filter.frequency.exponentialRampToValueAtTime(1450 * clamped, now + 0.065);
    filter.frequency.exponentialRampToValueAtTime(280, now + 0.16);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.095 * clamped, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.18);
  }

  /** Pop + rising pentatonic chime pitched dynamically by active Combo */
  public playSliceDust(combo: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Pentatonic steps (C5 .. C7) ascending smoothly with combo
    const semitones = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const step = semitones[Math.min(Math.max(0, combo - 1), semitones.length - 1)];
    const baseFreq = 523.25 * Math.pow(2, step / 12);

    // Crisp pop transient
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(baseFreq * 1.4, now);
    popOsc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, now + 0.055);
    popGain.gain.setValueAtTime(0.11, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    popOsc.connect(popGain);
    popGain.connect(ctx.destination);
    popOsc.start(now);
    popOsc.stop(now + 0.07);

    // Shimmering clean-air chime
    const chimeOsc = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chimeOsc.type = 'triangle';
    chimeOsc.frequency.setValueAtTime(baseFreq, now + 0.01);
    chimeGain.gain.setValueAtTime(0.001, now + 0.01);
    chimeGain.gain.linearRampToValueAtTime(0.09, now + 0.025);
    chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    chimeOsc.connect(chimeGain);
    chimeGain.connect(ctx.destination);
    chimeOsc.start(now + 0.01);
    chimeOsc.stop(now + 0.17);
  }

  /** Orange NO2 trap explosion when accidentally sliced */
  public playNo2Explosion(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Low dissonant crunch
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(44, now + 0.28);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);

    // Filtered blast noise
    const noise = ctx.createBufferSource();
    noise.buffer = this.ensureNoiseBuffer(ctx);
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(920, now);
    lowpass.frequency.exponentialRampToValueAtTime(160, now + 0.28);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.15, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    noise.connect(lowpass);
    lowpass.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.32);
  }

  /** Breathing zone hit feedback */
  public playLungHit(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.17);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  /** Refreshing raindrop / leaf HP recovery chime */
  public playHealPickup(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [587.33, 880, 1174.66];
    notes.forEach((freq, i) => {
      const t0 = now + i * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.09, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.16);
    });
  }

  /** Purple storm Boss Hải Phòng 19/05/2023 alert alarm */
  public playBossAlert(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let pulse = 0; pulse < 3; pulse++) {
      const t0 = now + pulse * 0.22;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(510, t0);
      osc.frequency.linearRampToValueAtTime(300, t0 + 0.18);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.13, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.21);
    }
  }

  /** Impactful slash on Boss Dust Storm Core */
  public playBossHit(hpRatio: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitchBoost = 1 + (1 - Math.max(0, Math.min(1, hpRatio))) * 0.85;

    const thud = ctx.createOscillator();
    const tGain = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(220 * pitchBoost, now);
    thud.frequency.exponentialRampToValueAtTime(75, now + 0.11);
    tGain.gain.setValueAtTime(0.14, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    thud.connect(tGain);
    tGain.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.13);

    const crack = ctx.createOscillator();
    const cGain = ctx.createGain();
    crack.type = 'sine';
    crack.frequency.setValueAtTime(640 * pitchBoost, now);
    cGain.gain.setValueAtTime(0.08, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    crack.connect(cGain);
    cGain.connect(ctx.destination);
    crack.start(now);
    crack.stop(now + 0.11);
  }

  /** Sky-clearing celebration fanfare upon shattering Boss Hải Phòng */
  public playBossDefeat(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((freq, i) => {
      const t0 = now + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.12, t0 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.48);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.noiseBuffer = null;
  }
}
