import { describe, expect, it, vi } from 'vitest';
import { AqiSonifierEngine, computeAqiAudioProfile } from '../aqiAudio';

function createMockAudioParam(initial = 0) {
  return {
    value: initial,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  };
}

function createMockAudioContext() {
  const stopSpies: ReturnType<typeof vi.fn>[] = [];
  const disconnectSpies: ReturnType<typeof vi.fn>[] = [];

  const makeConnectable = () => {
    const disconnect = vi.fn();
    disconnectSpies.push(disconnect);
    return {
      connect: vi.fn(),
      disconnect,
    };
  };

  const ctx = {
    state: 'suspended' as AudioContextState,
    currentTime: 0.5,
    sampleRate: 44100,
    destination: makeConnectable(),
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    suspend: vi.fn(async () => {
      ctx.state = 'suspended';
    }),
    createGain: vi.fn(() => ({
      ...makeConnectable(),
      gain: createMockAudioParam(1),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      ...makeConnectable(),
      threshold: createMockAudioParam(-16),
      knee: createMockAudioParam(24),
      ratio: createMockAudioParam(6),
      attack: createMockAudioParam(0.01),
      release: createMockAudioParam(0.2),
    })),
    createAnalyser: vi.fn(() => ({
      ...makeConnectable(),
      fftSize: 1024,
      smoothingTimeConstant: 0.8,
      getByteTimeDomainData: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      ...makeConnectable(),
      type: 'lowpass' as BiquadFilterType,
      frequency: createMockAudioParam(1000),
      Q: createMockAudioParam(1),
    })),
    createOscillator: vi.fn(() => {
      const stop = vi.fn();
      stopSpies.push(stop);
      return {
        ...makeConnectable(),
        type: 'sine' as OscillatorType,
        frequency: createMockAudioParam(220),
        detune: createMockAudioParam(0),
        start: vi.fn(),
        stop,
      };
    }),
    createBuffer: vi.fn((_ch: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
    })),
    createBufferSource: vi.fn(() => {
      const stop = vi.fn();
      stopSpies.push(stop);
      return {
        ...makeConnectable(),
        buffer: null as AudioBuffer | null,
        loop: false,
        start: vi.fn(),
        stop,
      };
    }),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    raw: ctx,
    stopSpies,
    disconnectSpies,
  };
}

describe('computeAqiAudioProfile', () => {
  it('synthesizes a crystalline, zero-detune calm profile when AQI < 80 (TP.HCM T4 = 67.3)', () => {
    const clean = computeAqiAudioProfile(67.25);
    expect(clean.band).toBe('crystalline');
    expect(clean.detuneCents).toBe(0);
    expect(clean.oscWaveforms).toEqual(['sine', 'sine', 'sine']);
    expect(clean.baseFreqHz).toBeGreaterThan(250);
    expect(clean.breathRateHz).toBeLessThan(0.26);
    expect(clean.noiseGain).toBeLessThan(0.015);
  });

  it('transitions through hazy tension for moderate-to-sensitive AQI (Hà Nội T4 = 137.8)', () => {
    const hazy = computeAqiAudioProfile(137.78);
    expect(hazy.band).toBe('hazy');
    expect(hazy.detuneCents).toBeGreaterThan(10);
    expect(hazy.detuneCents).toBeLessThan(20);
    expect(hazy.noiseGain).toBeGreaterThan(0.05);
  });

  it('synthesizes deep out-of-phase drone + rapid breathing noise when AQI > 150..280 (Hải Phòng Đỉnh = 280.5)', () => {
    const clean = computeAqiAudioProfile(67.25);
    const extreme = computeAqiAudioProfile(280.54);

    expect(extreme.band).toBe('oppressive');
    expect(extreme.baseFreqHz).toBeLessThan(90);
    expect(extreme.detuneCents).toBeGreaterThanOrEqual(45);
    expect(extreme.oscWaveforms[0]).toBe('sawtooth');
    expect(extreme.breathRateHz).toBeGreaterThan(1.2);
    expect(extreme.noiseGain).toBeGreaterThan(clean.noiseGain * 10);
  });
});

describe('AqiSonifierEngine lifecycle & AudioContext suspend cleanup', () => {
  it('resumes AudioContext on start, morphs on updateAqi, and suspends + stops all nodes on dispose', async () => {
    const mock = createMockAudioContext();
    const engine = new AqiSonifierEngine(() => mock.ctx);

    const started = await engine.start(67.25);
    expect(started).toBe(true);
    expect(engine.isRunning()).toBe(true);
    expect(mock.raw.resume).toHaveBeenCalledTimes(1);
    expect(engine.getAnalyser()).not.toBeNull();

    engine.updateAqi(280.54);
    await engine.muteAndSuspend();
    expect(engine.isRunning()).toBe(false);
    expect(mock.raw.suspend).toHaveBeenCalledTimes(1);

    // Re-start then dispose (simulating #stage -> #lab mode switch)
    await engine.start(137.78);
    expect(engine.isRunning()).toBe(true);

    engine.dispose();
    expect(engine.isRunning()).toBe(false);
    expect(engine.getAnalyser()).toBeNull();
    expect(mock.raw.suspend).toHaveBeenCalledTimes(2);
    // 3 tonal oscillators + 1 noise source + 1 breath LFO = 5 started sources stopped cleanly
    expect(mock.stopSpies).toHaveLength(5);
    for (const stopSpy of mock.stopSpies) {
      expect(stopSpy).toHaveBeenCalledTimes(1);
    }
  });
});
