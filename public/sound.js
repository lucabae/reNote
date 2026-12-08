// Tiny synthesised sound engine: no audio files, no network, works inside WKWebView.
const MUTE_KEY = 'renote.sound.muted';

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMuted(value) {
  try {
    localStorage.setItem(MUTE_KEY, value ? '1' : '0');
  } catch {}
}

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.noiseBuffer = null;
    this._muted = readMuted();
  }

  get muted() {
    return this._muted;
  }

  setMuted(value) {
    this._muted = Boolean(value);
    writeMuted(this._muted);
  }

  toggle() {
    this.setMuted(!this._muted);
    return this._muted;
  }

  unlock() {
    const ctx = this.ensure();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  ensure() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.62;
      if (typeof this.ctx.createDynamicsCompressor === 'function') {
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -12;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 4;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.12;
        this.master.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
      } else {
        this.master.connect(this.ctx.destination);
      }
    } catch {
      this.ctx = null;
      this.master = null;
      this.compressor = null;
    }
    return this.ctx;
  }

  play(name) {
    if (this._muted) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (!this._muted) this._dispatch(name);
        })
        .catch(() => {});
      return;
    }
    this._dispatch(name);
  }

  _dispatch(name) {
    try {
      switch (name) {
        case 'tap':
          this.tone(780, 0.04, { type: 'triangle', gain: 0.03, slide: 640 });
          break;
        case 'toggle':
          this.tone(920, 0.032, { type: 'triangle', gain: 0.026, slide: 760 });
          break;
        case 'open':
          this.noise(0.15, { gain: 0.016, freq: 900, slide: 1900 });
          this.tone(540, 0.09, { gain: 0.026, slide: 690 });
          break;
        case 'close':
          this.tone(560, 0.08, { gain: 0.024, slide: 380 });
          break;
        case 'load':
          this.noise(0.18, { gain: 0.022, freq: 1100, slide: 1850, q: 0.8 });
          this.tone(620, 0.09, { type: 'triangle', gain: 0.024, slide: 780, delay: 0.02 });
          break;
        case 'success':
          this.tone(660, 0.09, { gain: 0.04 });
          this.tone(990, 0.13, { gain: 0.034, delay: 0.07 });
          this.tone(1320, 0.16, { gain: 0.016, delay: 0.13 });
          break;
        case 'save':
          this.tone(880, 0.08, { gain: 0.034, type: 'triangle' });
          this.tone(1174, 0.12, { gain: 0.026, type: 'triangle', delay: 0.06 });
          break;
        case 'error':
          this.tone(235, 0.11, { type: 'triangle', gain: 0.032, slide: 175 });
          this.tone(175, 0.14, { type: 'sine', gain: 0.03, slide: 128, delay: 0.075 });
          break;
        case 'delete':
          this.noise(0.13, { gain: 0.03, freq: 340, slide: 120, type: 'lowpass' });
          this.tone(112, 0.13, { gain: 0.045, slide: 68 });
          break;
        case 'clear':
          this.noise(0.28, { gain: 0.032, freq: 1700, slide: 240 });
          this.tone(300, 0.18, { gain: 0.018, slide: 170 });
          break;
        case 'undo':
          this.tone(420, 0.09, { gain: 0.03, slide: 720 });
          break;
        case 'command':
          this.tone(1046, 0.08, { gain: 0.03 });
          this.tone(1318, 0.11, { gain: 0.022, delay: 0.05 });
          break;
        case 'connect':
          this.tone(523.25, 0.12, { gain: 0.035, type: 'triangle' });
          this.tone(659.25, 0.12, { gain: 0.032, type: 'triangle', delay: 0.07 });
          this.tone(783.99, 0.18, { gain: 0.028, type: 'triangle', delay: 0.14 });
          break;
        case 'send':
          this.noise(0.22, { gain: 0.024, freq: 700, slide: 2600 });
          this.tone(880, 0.15, { gain: 0.026, slide: 1220, delay: 0.02 });
          break;
        case 'pin':
          this.tone(740, 0.08, { gain: 0.035 });
          this.tone(988, 0.12, { gain: 0.03, delay: 0.05 });
          break;
        case 'noteOpen':
          this.noise(0.11, { gain: 0.009, freq: 2100, slide: 760, q: 0.55 });
          this.tone(294, 0.12, { type: 'sine', gain: 0.018, slide: 392, delay: 0.018 });
          break;
        case 'noteClose':
          this.noise(0.09, { gain: 0.008, freq: 900, slide: 360, q: 0.65 });
          this.tone(392, 0.105, { type: 'sine', gain: 0.016, slide: 262, delay: 0.012 });
          break;
        case 'windowOpen':
          this.noise(0.2, { gain: 0.016, freq: 420, slide: 1500, q: 0.7 });
          this.tone(196, 0.16, { type: 'sine', gain: 0.022, slide: 262 });
          break;
        case 'windowClose':
          this.noise(0.18, { gain: 0.014, freq: 1300, slide: 380, q: 0.7 });
          this.tone(247, 0.15, { type: 'sine', gain: 0.02, slide: 165 });
          break;
        default:
          break;
      }
    } catch {}
  }

  tone(freq, duration, { type = 'sine', gain = 0.05, slide = null, delay = 0 } = {}) {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const start = ctx.currentTime + 0.002 + delay;
    const osc = ctx.createOscillator();
    const envelope = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (slide) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slide), start + duration);
    }
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + Math.min(0.012, duration * 0.35));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(envelope);
    envelope.connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  noise(duration, { gain = 0.03, freq = 1200, slide = null, q = 0.9, type = 'bandpass', delay = 0 } = {}) {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const start = ctx.currentTime + 0.002 + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, start);
    if (slide) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, slide), start + duration);
    }

    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.master);
    source.start(start, Math.random() * 0.4);
    source.stop(start + duration + 0.03);
  }

  getNoiseBuffer(ctx) {
    if (this.noiseBuffer) return this.noiseBuffer;
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }
}

export const sound = new SoundEngine();
