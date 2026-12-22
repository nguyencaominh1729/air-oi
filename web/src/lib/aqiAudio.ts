export type AqiSonicBand = 'crystalline' | 'hazy' | 'oppressive';

export interface AqiAudioProfile {
  aqi: number;
  band: AqiSonicBand;
  labelVi: string;
  descriptionVi: string;
  /** Primary oscillator fundamental frequency in Hz */
  baseFreqHz: number;
  /** Harmonic intervals relative to baseFreqHz (pure fifth/ninth when clean; dissonant tritone/minor-2nd when extreme) */
  harmonicRatios: readonly [number, number, number];
  /** Oscillator waveform types */
  oscWaveforms: readonly [OscillatorType, OscillatorType, OscillatorType];
  /** Phase-beating detune in cents applied symmetrically across secondary voices */
  detuneCents: number;
  /** Low-pass cutoff frequency in Hz for tonal oscillators */
  toneFilterCutoffHz: number;
  /** Breathing LFO rate in Hz (slow ~0.2 Hz when clean; rapid gasping 0.7..1.35 Hz when extreme) */
  breathRateHz: number;
  /** Depth of breath-noise modulation (0..1) */
  breathModDepth: number;
  /** Base amplitude of filtered respiratory/particulate noise */
  noiseGain: number;
  /** Bandpass center frequency for breathing/particulate noise */
  noiseFilterHz: number;
  /** Master tone gain */
  toneGain: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

/**
 * Pure acoustic parameter mapper from US AQI (0..300) to Web Audio synthesis controls:
 * - AQI < 80: Pure crystalline major chord (C4/G4/D5), 0 detune, calm slow breathing.
 * - AQI 80..150: Hazy urban pressure, lower pitch, mild detune & particulate hiss.
 * - AQI > 150..280+: Deep oppressive sub-drone, heavy out-of-phase detuning (+/-24..54 cents),
 *   dissonant intervals, and rapid labored breathing noise modulation (0.70..1.35 Hz).
 */
export function computeAqiAudioProfile(rawAqi: number): AqiAudioProfile {
  const aqi = clamp(Number.isFinite(rawAqi) ? rawAqi : 80, 10, 320);

  if (aqi < 80) {
    const t = clamp((aqi - 20) / 60, 0, 1);
    return {
      aqi,
      band: 'crystalline',
      labelVi: 'Trong trẻo · Sóng hài ổn định',
      descriptionVi:
        'Hợp âm sine tinh khiết, không lệch pha, nhịp thở chậm và êm.',
      baseFreqHz: lerp(293.66, 261.63, t), // D4 -> C4
      harmonicRatios: [1, 1.5, 2.25], // Perfect 5th + Major 9th
      oscWaveforms: ['sine', 'sine', 'sine'],
      detuneCents: 0,
      toneFilterCutoffHz: lerp(2800, 2100, t),
      breathRateHz: lerp(0.18, 0.24, t),
      breathModDepth: 0.12,
      noiseGain: lerp(0.004, 0.012, t),
      noiseFilterHz: 1450,
      toneGain: 0.2,
    };
  }

  if (aqi <= 150) {
    const t = clamp((aqi - 80) / 70, 0, 1);
    return {
      aqi,
      band: 'hazy',
      labelVi: 'Bí bức · Lệch pha & nhiễu nền',
      descriptionVi:
        'Tần số trầm dần, sóng tam giác bắt đầu lệch pha nhẹ kèm tiếng bụi nền.',
      baseFreqHz: lerp(220.0, 146.83, t), // A3 -> D3
      harmonicRatios: [1, lerp(1.498, 1.335, t), lerp(2.0, 1.887, t)],
      oscWaveforms: ['sine', 'triangle', 'triangle'],
      detuneCents: lerp(4, 18, t),
      toneFilterCutoffHz: lerp(1850, 980, t),
      breathRateHz: lerp(0.28, 0.56, t),
      breathModDepth: lerp(0.25, 0.55, t),
      noiseGain: lerp(0.02, 0.085, t),
      noiseFilterHz: lerp(1100, 760, t),
      toneGain: 0.22,
    };
  }

  // AQI > 150..280+: Deep out-of-phase drone + rapid labored breath noise
  const t = clamp((aqi - 150) / 130, 0, 1);
  return {
    aqi,
    band: 'oppressive',
    labelVi: 'Cực đoan · Trầm lệch pha + Thở gấp',
    descriptionVi:
      'Sóng trầm sawtooth lệch pha mạnh gây phách đập cùng nhiễu nhịp thở gấp gáp.',
    baseFreqHz: lerp(116.54, 65.41, t), // Bb2 -> C2 deep oppressive drone
    harmonicRatios: [1, lerp(1.06, 1.045, t), lerp(1.414, 1.38, t)], // Minor 2nd clash + tritone
    oscWaveforms: ['sawtooth', 'sawtooth', 'triangle'],
    detuneCents: lerp(24, 54, t),
    toneFilterCutoffHz: lerp(780, 440, t),
    breathRateHz: lerp(0.7, 1.35, t), // Rapid 42..81 cycles/min breathless pulse
    breathModDepth: lerp(0.68, 0.95, t),
    noiseGain: lerp(0.11, 0.24, t),
    noiseFilterHz: lerp(680, 520, t),
    toneGain: 0.24,
  };
}

export interface AudioContextConstructorLike {
  new (): AudioContext;
}

function resolveAudioContextCtor(): AudioContextConstructorLike | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    AudioContext?: AudioContextConstructorLike;
    webkitAudioContext?: AudioContextConstructorLike;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

/**
 * Self-contained Web Audio API sonification engine with AnalyserNode telemetry
 * and guaranteed cleanup/suspend() lifecycle to avoid leaks on Mode switches.
 */
export class AqiSonifierEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private toneBusGain: GainNode | null = null;
  private toneFilter: BiquadFilterNode | null = null;
  private oscillators: OscillatorNode[] = [];
  private voiceGains: GainNode[] = [];
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseEnvGain: GainNode | null = null;
  private breathLfo: OscillatorNode | null = null;
  private breathLfoGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private active = false;
  private currentAqi = 80;

  constructor(private readonly createContext?: () => AudioContext) {}

  public isRunning(): boolean {
    return this.active;
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public async start(aqi: number): Promise<boolean> {
    this.currentAqi = aqi;

    if (!this.ctx) {
      if (this.createContext) {
        this.ctx = this.createContext();
      } else {
        const Ctor = resolveAudioContextCtor();
        if (!Ctor) {
          return false;
        }
        this.ctx = new Ctor();
      }
      this.buildGraph(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.active = true;
    this.applyProfile(computeAqiAudioProfile(this.currentAqi), true);
    return true;
  }

  public updateAqi(aqi: number): void {
    this.currentAqi = aqi;
    if (!this.ctx || !this.active) {
      return;
    }
    this.applyProfile(computeAqiAudioProfile(aqi), false);
  }

  public async muteAndSuspend(): Promise<void> {
    this.active = false;
    if (!this.ctx) {
      return;
    }
    const now = this.ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0, now + 0.04);
    }
    if (this.ctx.state === 'running') {
      try {
        await this.ctx.suspend();
      } catch {
        // Ignore suspend errors on closed or restricted contexts
      }
    }
  }

  /**
   * Absolute teardown for unmount / mode switching (#stage -> #lab):
   * silences master bus, stops & disconnects all sources/nodes, and suspends AudioContext.
   */
  public dispose(): void {
    this.active = false;
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    try {
      const now = ctx.currentTime;
      if (this.masterGain) {
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(0, now);
      }
    } catch {
      // Ignore if AudioContext is already closed
    }

    for (const osc of this.oscillators) {
      try {
        osc.stop();
      } catch {
        // Already stopped
      }
      try {
        osc.disconnect();
      } catch {
        // Ignore
      }
    }
    this.oscillators = [];

    for (const gain of this.voiceGains) {
      try {
        gain.disconnect();
      } catch {
        // Ignore
      }
    }
    this.voiceGains = [];

    if (this.noiseSource) {
      try {
        this.noiseSource.stop();
      } catch {
        // Already stopped
      }
      try {
        this.noiseSource.disconnect();
      } catch {
        // Ignore
      }
      this.noiseSource = null;
    }

    if (this.breathLfo) {
      try {
        this.breathLfo.stop();
      } catch {
        // Already stopped
      }
      try {
        this.breathLfo.disconnect();
      } catch {
        // Ignore
      }
      this.breathLfo = null;
    }

    const nodes: Array<AudioNode | null> = [
      this.breathLfoGain,
      this.noiseFilter,
      this.noiseEnvGain,
      this.toneFilter,
      this.toneBusGain,
      this.masterGain,
      this.compressor,
      this.analyser,
    ];
    for (const node of nodes) {
      if (node) {
        try {
          node.disconnect();
        } catch {
          // Ignore
        }
      }
    }

    this.breathLfoGain = null;
    this.noiseFilter = null;
    this.noiseEnvGain = null;
    this.toneFilter = null;
    this.toneBusGain = null;
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;

    if (typeof ctx.suspend === 'function' && ctx.state !== 'closed') {
      void Promise.resolve(ctx.suspend()).catch(() => {});
    }
    this.ctx = null;
  }

  private buildGraph(ctx: AudioContext): void {
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 24;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.18;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.82;

    masterGain.connect(compressor);
    compressor.connect(analyser);
    analyser.connect(ctx.destination);

    // Tonal 3-voice synthesis bus
    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.frequency.value = 1800;
    toneFilter.Q.value = 1.1;

    const toneBusGain = ctx.createGain();
    toneBusGain.gain.value = 0.2;

    toneFilter.connect(toneBusGain);
    toneBusGain.connect(masterGain);

    const voiceWeights = [0.55, 0.3, 0.18];
    const oscillators: OscillatorNode[] = [];
    const voiceGains: GainNode[] = [];
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      const voiceGain = ctx.createGain();
      voiceGain.gain.value = voiceWeights[i];
      osc.type = 'sine';
      osc.frequency.value = 220;
      osc.connect(voiceGain);
      voiceGain.connect(toneFilter);
      osc.start();
      oscillators.push(osc);
      voiceGains.push(voiceGain);
    }

    // Procedural pink-tilted breath/particulate noise loop (zero external files)
    const bufferLen = Math.max(ctx.sampleRate * 2, 16384);
    const noiseBuffer = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = clamp((b0 + b1 + b2 + white * 0.18) * 1.4, -1, 1);
    }

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 900;
    noiseFilter.Q.value = 2.0;

    const noiseEnvGain = ctx.createGain();
    noiseEnvGain.gain.value = 0.01;

    // Breathing rhythm LFO modulates the noise amplitude
    const breathLfo = ctx.createOscillator();
    breathLfo.type = 'sine';
    breathLfo.frequency.value = 0.25;

    const breathLfoGain = ctx.createGain();
    breathLfoGain.gain.value = 0.005;

    breathLfo.connect(breathLfoGain);
    breathLfoGain.connect(noiseEnvGain.gain);

    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseEnvGain);
    noiseEnvGain.connect(masterGain);

    noiseSource.start();
    breathLfo.start();

    this.masterGain = masterGain;
    this.compressor = compressor;
    this.analyser = analyser;
    this.toneFilter = toneFilter;
    this.toneBusGain = toneBusGain;
    this.oscillators = oscillators;
    this.voiceGains = voiceGains;
    this.noiseSource = noiseSource;
    this.noiseFilter = noiseFilter;
    this.noiseEnvGain = noiseEnvGain;
    this.breathLfo = breathLfo;
    this.breathLfoGain = breathLfoGain;
  }

  private applyProfile(profile: AqiAudioProfile, immediateFadeIn: boolean): void {
    if (!this.ctx) {
      return;
    }
    const now = this.ctx.currentTime;
    const tc = 0.14;

    if (this.masterGain) {
      this.masterGain.gain.cancelScheduledValues(now);
      if (immediateFadeIn) {
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(0.85, now + 0.16);
      } else {
        this.masterGain.gain.setTargetAtTime(0.85, now, tc);
      }
    }

    const detuneMultipliers = [0, 1, -1.15];
    this.oscillators.forEach((osc, idx) => {
      osc.type = profile.oscWaveforms[idx];
      const freq = profile.baseFreqHz * profile.harmonicRatios[idx];
      osc.frequency.setTargetAtTime(freq, now, tc);
      osc.detune.setTargetAtTime(
        profile.detuneCents * detuneMultipliers[idx],
        now,
        tc,
      );
    });

    if (this.toneFilter) {
      this.toneFilter.frequency.setTargetAtTime(
        profile.toneFilterCutoffHz,
        now,
        tc,
      );
      this.toneFilter.Q.setTargetAtTime(
        profile.band === 'oppressive' ? 3.2 : 1.1,
        now,
        tc,
      );
    }

    if (this.toneBusGain) {
      this.toneBusGain.gain.setTargetAtTime(profile.toneGain, now, tc);
    }

    if (this.noiseFilter) {
      this.noiseFilter.frequency.setTargetAtTime(
        profile.noiseFilterHz,
        now,
        tc,
      );
      this.noiseFilter.Q.setTargetAtTime(
        profile.band === 'oppressive' ? 2.6 : 1.6,
        now,
        tc,
      );
    }

    if (this.noiseEnvGain) {
      this.noiseEnvGain.gain.setTargetAtTime(profile.noiseGain, now, tc);
    }

    if (this.breathLfo) {
      this.breathLfo.frequency.setTargetAtTime(profile.breathRateHz, now, tc);
    }

    if (this.breathLfoGain) {
      this.breathLfoGain.gain.setTargetAtTime(
        profile.noiseGain * profile.breathModDepth,
        now,
        tc,
      );
    }
  }
}
