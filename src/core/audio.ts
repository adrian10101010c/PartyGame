const MUTE_KEY = 'fiesta_isla_muted_v1';

// Notas musicales claras para Memoria de Casillas (Do4, Mi4, Sol4, Do5)
const SIMON_FREQS = [261.63, 329.63, 392.0, 523.25];

/**
 * Motor de audio sintetizado ligero basado en Web Audio API.
 * Seguro en entornos sin soporte (jsdom, navegadores restringidos).
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  unlock(): void {
    const ctx = this.getContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    return this.ctx;
  }

  playTone(
    freq: number,
    duration = 0.12,
    type: OscillatorType = 'sine',
    volume = 0.16,
    slideToFreq?: number
  ): void {
    if (this.muted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideToFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideToFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Silenciar errores de autoplay/audio
    }
  }

  playSimonNote(index: number, duration = 0.28): void {
    const freq = SIMON_FREQS[index % SIMON_FREQS.length];
    this.playTone(freq, duration, 'triangle', 0.22);
  }

  playCountdown(final = false): void {
    if (final) {
      this.playTone(783.99, 0.24, 'triangle', 0.22, 1046.5);
    } else {
      this.playTone(440, 0.12, 'triangle', 0.16);
    }
  }

  playTap(pitchOffset = 0): void {
    this.playTone(520 + pitchOffset * 35, 0.055, 'triangle', 0.11);
  }

  playSuccess(): void {
    this.playTone(523.25, 0.09, 'triangle', 0.18);
    setTimeout(() => this.playTone(659.25, 0.12, 'triangle', 0.18), 70);
    setTimeout(() => this.playTone(783.99, 0.18, 'triangle', 0.18), 140);
  }

  playCoin(bonus = false): void {
    if (bonus) {
      this.playTone(880, 0.08, 'sine', 0.16);
      setTimeout(() => this.playTone(1174.66, 0.12, 'sine', 0.16), 60);
      setTimeout(() => this.playTone(1567.98, 0.18, 'triangle', 0.15), 120);
    } else {
      this.playTone(987.77, 0.07, 'sine', 0.14);
      setTimeout(() => this.playTone(1318.51, 0.12, 'sine', 0.13), 55);
    }
  }

  playError(): void {
    this.playTone(210, 0.18, 'sawtooth', 0.14, 120);
  }

  playExplosion(): void {
    this.playTone(150, 0.28, 'sawtooth', 0.2, 42);
    this.playTone(95, 0.24, 'square', 0.14, 32);
  }

  playWin(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, idx === 3 ? 0.38 : 0.14, 'triangle', 0.19), idx * 95);
    });
  }
}

export const soundEngine = new SoundEngine();
