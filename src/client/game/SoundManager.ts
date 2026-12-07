// src/client/game/SoundManager.ts

class SoundManager {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private bgmInterval: number | null = null;
  private bgmStep: number = 0;
  private isBgmPlaying: boolean = false;
  private lastChompAt: number = 0;

  constructor() {
    try {
      const saved = localStorage.getItem('octodrop_muted');
      if (saved === 'true') {
        this.isMuted = true;
      }
    } catch {
      // Ignore storage blocks inside strict Reddit webviews
    }
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended' && !this.isMuted) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** Call this on the very first user tap/click so mobile browsers unlock audio */
  public unlock(): void {
    const ctx = this.getContext();
    if (ctx && ctx.state === 'suspended' && !this.isMuted) {
      ctx.resume().catch(() => {});
    }
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    try {
      localStorage.setItem('octodrop_muted', String(muted));
    } catch {
      // Ignore storage blocks
    }

    if (muted) {
      this.stopBgmLoop();
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    } else {
      this.unlock();
      if (this.isBgmPlaying) {
        this.startBgmLoop();
      }
      this.playClick();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.isMuted);
    return this.isMuted;
  }

  /** Crisp water-droplet pop for UI buttons */
  public playClick(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.065);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.075);
  }

  /** Filtered white-noise water whoosh for octopus dash */
  public playDash(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const duration = 0.22;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1100, now + duration * 0.6);
    filter.frequency.exponentialRampToValueAtTime(260, now + duration);
    filter.Q.value = 1.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    noise.start(now);
    noise.stop(now + duration);
  }

  /** Arcade pickup chime scaled by trash value (10, 20, 30, 40) */
  public playCollect(points: number = 10): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const tier = Math.min(4, Math.max(1, Math.round(points / 10)));
    const baseFreq = 440 + (tier - 1) * 95;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.setValueAtTime(baseFreq * 1.5, now + 0.055);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.2);
  }
  /** Meaty jaw-snap + tooth clack while sharks swim across the screen */
  public playSharkChomp(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (now - this.lastChompAt < 0.38) return;
    this.lastChompAt = now;

    // 1. Low-mid water/jaw crunch (bandpass so it sounds heavy, not like static)
    const dur = 0.13;
    const snapLen = Math.floor(ctx.sampleRate * dur);
    const snapBuf = ctx.createBuffer(1, snapLen, ctx.sampleRate);
    const snapData = snapBuf.getChannelData(0);
    for (let i = 0; i < snapLen; i++) {
      // Double-bumped envelope: jaw clamping down then locking shut
      const t = i / snapLen;
      const env = t < 0.45 ? Math.sin((t / 0.45) * Math.PI) : Math.exp(-(t - 0.45) * 7);
      snapData[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = snapBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + dur);
    filter.Q.value = 1.6;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.65, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);

    // 2. Hollow mouth-cavity thump (triangle wave = organic thud, not laser)
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(260, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(82, now + 0.11);

    bodyGain.gain.setValueAtTime(0.38, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(ctx.destination);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.13);

    // 3. Hard tooth-clack at 60ms when the jaws actually slam together
    const clackStart = now + 0.06;
    const clackOsc = ctx.createOscillator();
    const clackGain = ctx.createGain();
    clackOsc.type = 'sine';
    clackOsc.frequency.setValueAtTime(920, clackStart);
    clackOsc.frequency.exponentialRampToValueAtTime(310, clackStart + 0.035);

    clackGain.gain.setValueAtTime(0.34, clackStart);
    clackGain.gain.exponentialRampToValueAtTime(0.001, clackStart + 0.04);

    clackOsc.connect(clackGain);
    clackGain.connect(ctx.destination);
    clackOsc.start(clackStart);
    clackOsc.stop(clackStart + 0.045);
  }

  /** Loud double-chomp + descending arcade game-over sting */
  public playSharkHit(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Two loud raw jaw crunches ("CRUNCH - CHOMP")
    [0, 0.18].forEach((offset) => {
      const start = now + offset;
      const dur = 0.15;
      const snapLen = Math.floor(ctx.sampleRate * dur);
      const snapBuf = ctx.createBuffer(1, snapLen, ctx.sampleRate);
      const snapData = snapBuf.getChannelData(0);
      for (let i = 0; i < snapLen; i++) {
        snapData[i] = Math.random() * 2 - 1;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = snapBuf;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.65, start);
      nGain.gain.setValueAtTime(0.65, start + 0.05);
      nGain.gain.exponentialRampToValueAtTime(0.001, start + dur);

      noise.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(start);
      noise.stop(start + dur);

      // Heavy square-wave bite slam
      const bite = ctx.createOscillator();
      const bGain = ctx.createGain();
      bite.type = 'square';
      bite.frequency.setValueAtTime(320, start);
      bite.frequency.exponentialRampToValueAtTime(95, start + dur);

      bGain.gain.setValueAtTime(0.4, start);
      bGain.gain.exponentialRampToValueAtTime(0.001, start + dur);

      bite.connect(bGain);
      bGain.connect(ctx.destination);
      bite.start(start);
      bite.stop(start + dur + 0.01);
    });

    // Loud 4-note descending death sting
    const notes = [
      { freq: 440.0, offset: 0.36, dur: 0.14 },
      { freq: 415.3, offset: 0.51, dur: 0.14 },
      { freq: 392.0, offset: 0.66, dur: 0.14 },
      { freq: 349.23, offset: 0.81, dur: 0.42 },
    ];

    notes.forEach(({ freq, offset, dur }) => {
      const start = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.32, start);
      gain.gain.setValueAtTime(0.32, start + dur * 0.5);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.01);
    });
  }

  /** Bright fanfare when surviving the full 60-second run */
  public playWin(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6

    notes.forEach((freq, index) => {
      const start = now + index * 0.09;
      const duration = index === notes.length - 1 ? 0.38 : 0.12;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + duration + 0.01);
    });
  }

  /** Subtle countdown tick for final 5 seconds */
  public playTick(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.04);
  }

  /** Starts the upbeat underwater marimba/bubble background loop */
  public playBgm(): void {
    this.isBgmPlaying = true;
    if (this.isMuted) return;
    this.startBgmLoop();
  }

  public stopBgm(): void {
    this.isBgmPlaying = false;
    this.stopBgmLoop();
  }

  private startBgmLoop(): void {
    if (this.bgmInterval !== null) return;

    // C major pentatonic underwater groove (Hz)
    const melody = [
      261.63, 329.63, 392.0, 523.25,
      440.0, 392.0, 329.63, 293.66,
      261.63, 392.0, 329.63, 440.0,
      392.0, 329.63, 293.66, 329.63,
    ];

    const playStep = () => {
      if (this.isMuted || !this.isBgmPlaying) return;
      const ctx = this.getContext();
      if (!ctx || ctx.state !== 'running') return;

      const now = ctx.currentTime;
      const freq = melody[this.bgmStep % melody.length] ?? 261.63;

      // Soft marimba pluck
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.06, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.23);

      // Subtle bubble accent every 4th beat
      if (this.bgmStep % 4 === 3) {
        const bubble = ctx.createOscillator();
        const bGain = ctx.createGain();
        bubble.type = 'sine';
        bubble.frequency.setValueAtTime(600, now + 0.08);
        bubble.frequency.exponentialRampToValueAtTime(1150, now + 0.15);

        bGain.gain.setValueAtTime(0.025, now + 0.08);
        bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

        bubble.connect(bGain);
        bGain.connect(ctx.destination);
        bubble.start(now + 0.08);
        bubble.stop(now + 0.17);
      }

      this.bgmStep++;
    };

    playStep();
    this.bgmInterval = window.setInterval(playStep, 260);
  }

  private stopBgmLoop(): void {
    if (this.bgmInterval !== null) {
      window.clearInterval(this.bgmInterval);
      this.bgmInterval = null;
    }
  }
}

export const sound = new SoundManager();