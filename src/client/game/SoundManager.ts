// src/client/game/SoundManager.ts

class SoundManager {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private bgmInterval: number | null = null;
  private bgmStep: number = 0;
  private isBgmPlaying: boolean = false;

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

  /** Heavy bite thud + descending fail tone on shark hit */
  public playSharkHit(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Low bite impact
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(150, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.25);

    subGain.gain.setValueAtTime(0.28, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.27);

    // Descending fail slide
    const lead = ctx.createOscillator();
    const leadGain = ctx.createGain();
    lead.type = 'square';
    lead.frequency.setValueAtTime(310, now + 0.12);
    lead.frequency.linearRampToValueAtTime(110, now + 0.55);

    leadGain.gain.setValueAtTime(0.12, now + 0.12);
    leadGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);

    lead.connect(leadGain);
    leadGain.connect(ctx.destination);
    lead.start(now + 0.12);
    lead.stop(now + 0.57);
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