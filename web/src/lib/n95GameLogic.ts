import type { AirQualityBundle } from '../types/airQuality';

export const GAME_DURATION_SEC = 30;
export const SHIELD_DURATION_SEC = 2.5;
export const SHIELD_COOLDOWN_SEC = 3.5;

export type GameStageId = 'hcm' | 'hanoi-2025' | 'boss-haiphong';
export type GameRank = 'S' | 'A' | 'B' | 'C';

export interface GameStageDescriptor {
  id: GameStageId;
  startSec: number;
  endSec: number;
  titleVi: string;
  subtitleVi: string;
  statTagVi: string;
  accentHex: string;
  skyTopHex: string;
  skyBottomHex: string;
  fogRgba: string;
}

export interface BossWaveScheduleItem {
  id: 1 | 2;
  telegraphStartSec: number;
  impactSec: number;
  durationSec: number;
  pm25Mass: number;
  labelVi: string;
}

export interface N95GameSummary {
  score: number;
  rank: GameRank;
  rankTitleVi: string;
  rankAccentHex: string;
  perfectShields: number;
  bossWavesBlocked: number;
  ugBlocked: number;
  healsCollected: number;
  lungHp: number;
  survivedSec: number;
  whoLimitUg: number;
  whoExceedPct: number;
  whoExceedDays: number;
  whoTotalDays: number;
  whoMessageVi: string;
}

export const GAME_STAGES: readonly GameStageDescriptor[] = [
  {
    id: 'hcm',
    startSec: 0,
    endSec: 9,
    titleVi: 'Chặng 1 · TP.HCM',
    subtitleVi: 'Bầu trời thoáng (PM2.5 26,33 µg/m³) · Mũi tên NO₂ bay nhanh',
    statTagVi: 'NO₂ 31,88 µg/m³ · PM2.5 26,33',
    accentHex: '#34d399',
    skyTopHex: '#061a2e',
    skyBottomHex: '#0d3b4c',
    fogRgba: 'rgba(56, 189, 248, 0.08)',
  },
  {
    id: 'hanoi-2025',
    startSec: 9,
    endSec: 20,
    titleVi: 'Chặng 2 · Hà Nội 2025',
    subtitleVi: 'Bụi mịn PM2.5 dày đặc · Đón giọt mưa & lá xanh hồi HP phổi',
    statTagVi: 'AQI 111,4 → 129,1 · 24,03% ngày xấu',
    accentHex: '#fb923c',
    skyTopHex: '#1f1210',
    skyBottomHex: '#432015',
    fogRgba: 'rgba(249, 115, 22, 0.22)',
  },
  {
    id: 'boss-haiphong',
    startSec: 20,
    endSec: 30,
    titleVi: 'Chặng 3 · Boss Hải Phòng 19/05/2023',
    subtitleVi: 'Cảnh báo AQI 280,54 · 2 sóng bụi tràn màn hình — bật Khiên N95 đúng nhịp!',
    statTagVi: 'AQI 280,54 · PM2.5 228,02 µg/m³',
    accentHex: '#c084fc',
    skyTopHex: '#1d092b',
    skyBottomHex: '#3b0b36',
    fogRgba: 'rgba(168, 85, 247, 0.34)',
  },
] as const;

/**
 * Two full-screen sweeping dust waves during Boss Hải Phòng (20s..30s).
 * Spaced by 6.4s so a 2.5s shield + 3.5s cooldown (6.0s cycle) always allows
 * blocking BOTH waves cleanly with human reaction margin.
 */
export const BOSS_WAVE_SCHEDULE: readonly BossWaveScheduleItem[] = [
  {
    id: 1,
    telegraphStartSec: 20.9,
    impactSec: 22.3,
    durationSec: 0.72,
    pm25Mass: 228.02,
    labelVi: 'SÓNG BỤI ĐỢT 1 · HẢI PHÒNG 19/05',
  },
  {
    id: 2,
    telegraphStartSec: 27.3,
    impactSec: 28.7,
    durationSec: 0.72,
    pm25Mass: 228.02,
    labelVi: 'SÓNG BỤI ĐỢT 2 · ĐỈNH PM2.5 228,02',
  },
] as const;

export function getStageForElapsed(elapsedSec: number): GameStageDescriptor {
  if (elapsedSec < 9) return GAME_STAGES[0];
  if (elapsedSec < 20) return GAME_STAGES[1];
  return GAME_STAGES[2];
}

export interface ShieldTimerState {
  activeRemaining: number;
  cooldownRemaining: number;
}

export function canActivateShield(state: ShieldTimerState): boolean {
  return state.activeRemaining <= 0 && state.cooldownRemaining <= 0;
}

export function activateShield(state: ShieldTimerState): {
  next: ShieldTimerState;
  activated: boolean;
} {
  if (!canActivateShield(state)) {
    return { next: state, activated: false };
  }
  return {
    next: {
      activeRemaining: SHIELD_DURATION_SEC,
      cooldownRemaining: 0,
    },
    activated: true,
  };
}

export function stepShieldTimers(
  state: ShieldTimerState,
  dtSec: number,
): { next: ShieldTimerState; endedNow: boolean } {
  if (state.activeRemaining > 0) {
    const remaining = state.activeRemaining - dtSec;
    if (remaining <= 0) {
      return {
        next: {
          activeRemaining: 0,
          cooldownRemaining: SHIELD_COOLDOWN_SEC,
        },
        endedNow: true,
      };
    }
    return {
      next: { activeRemaining: remaining, cooldownRemaining: 0 },
      endedNow: false,
    };
  }

  if (state.cooldownRemaining > 0) {
    return {
      next: {
        activeRemaining: 0,
        cooldownRemaining: Math.max(0, state.cooldownRemaining - dtSec),
      },
      endedNow: false,
    };
  }

  return { next: state, endedNow: false };
}

export function computeGameRank(input: {
  score: number;
  lungHp: number;
  bossWavesBlocked: number;
  survivedSec: number;
}): { rank: GameRank; titleVi: string; accentHex: string } {
  const survivedFull = input.survivedSec >= GAME_DURATION_SEC - 0.15;
  if (
    survivedFull &&
    (input.score >= 2200 || (input.bossWavesBlocked >= 2 && input.lungHp >= 65))
  ) {
    return {
      rank: 'S',
      titleVi: 'Hộ Vệ Phổi Xanh Xuất Sắc',
      accentHex: '#22d3ee',
    };
  }
  if (survivedFull && (input.score >= 1450 || input.lungHp >= 45)) {
    return {
      rank: 'A',
      titleVi: 'Chiến Binh Khiên N95 Vững Vàng',
      accentHex: '#34d399',
    };
  }
  if (input.score >= 850 || input.survivedSec >= 20) {
    return {
      rank: 'B',
      titleVi: 'Phòng Hộ Khá — Cần Canh Nhịp Sóng Bụi',
      accentHex: '#f59e0b',
    };
  }
  return {
    rank: 'C',
    titleVi: 'Phổi Chịu Áp Lực Bụi Mịn Cao',
    accentHex: '#f43f5e',
  };
}

export function buildGameSummary(
  stats: {
    score: number;
    perfectShields: number;
    bossWavesBlocked: number;
    ugBlocked: number;
    healsCollected: number;
    lungHp: number;
    survivedSec: number;
  },
  bundle?: AirQualityBundle | null,
): N95GameSummary {
  const whoPm25 = bundle?.aggregates.who_exceedance.find(
    (item) => item.metric === 'pm2_5',
  );
  const whoLimitUg = whoPm25?.who_limit ?? 15;
  const whoExceedPct = whoPm25?.exceed_pct ?? 91.81;
  const whoExceedDays = whoPm25?.exceed_days ?? 3564;
  const whoTotalDays = whoPm25?.total_days ?? 3882;

  const rankInfo = computeGameRank({
    score: stats.score,
    lungHp: stats.lungHp,
    bossWavesBlocked: stats.bossWavesBlocked,
    survivedSec: stats.survivedSec,
  });

  return {
    score: Math.round(stats.score),
    rank: rankInfo.rank,
    rankTitleVi: rankInfo.titleVi,
    rankAccentHex: rankInfo.accentHex,
    perfectShields: stats.perfectShields,
    bossWavesBlocked: stats.bossWavesBlocked,
    ugBlocked: Number(stats.ugBlocked.toFixed(1)),
    healsCollected: stats.healsCollected,
    lungHp: Math.round(Math.max(0, Math.min(100, stats.lungHp))),
    survivedSec: Number(Math.min(GAME_DURATION_SEC, stats.survivedSec).toFixed(1)),
    whoLimitUg,
    whoExceedPct,
    whoExceedDays,
    whoTotalDays,
    whoMessageVi: `Theo chuẩn WHO 2021 (${whoLimitUg} µg/m³ PM2.5/24h), có tới ${whoExceedPct.toFixed(2).replace('.', ',')}% số ngày (${whoExceedDays.toLocaleString('vi-VN')}/${whoTotalDays.toLocaleString('vi-VN')} ngày giai đoạn 2022–2026) tại Hà Nội, Hải Phòng và TP.HCM vượt ngưỡng an toàn. Đeo khẩu trang N95 đúng thời điểm cao điểm bụi mịn là tuyến phòng hộ thiết thực nhất cho lá phổi.`,
  };
}

/**
 * Self-contained procedural Web Audio SFX generator for N95 Shield mini-game
 * (zero external audio files needed; safely no-ops if muted or unsupported).
 */
export class N95GameSfx {
  private ctx: AudioContext | null = null;
  private muted = false;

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

  public playShieldActivate(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.16);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playBlockSuccess(isBoss = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = isBoss ? [523.25, 659.25, 1046.5] : [620, 840];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + i * 0.05;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(isBoss ? 0.14 : 0.08, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + (isBoss ? 0.28 : 0.12));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + (isBoss ? 0.3 : 0.14));
    });
  }

  public playHealPickup(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playHit(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.18);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  /** Dramatic Boss Hải Phòng 19/05/2023 AQI 280.54 warning siren */
  public playBossAlert(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let pulse = 0; pulse < 3; pulse++) {
      const t0 = now + pulse * 0.24;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(440, t0);
      osc.frequency.linearRampToValueAtTime(290, t0 + 0.19);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.14, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.21);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.22);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
