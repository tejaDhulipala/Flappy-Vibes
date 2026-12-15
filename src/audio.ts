/**
 * Sound effects, generated with the Web Audio API: there are no audio files.
 * The audio context is created on the first user gesture (browsers block it
 * before then), and every sound is skipped while muted.
 */

export interface Audio {
  /** A flap: a short rising chirp, lower for GPT (flapper 1). */
  flap(flapper: number): void;
  /** A point: a bright two-note chime. */
  score(): void;
  /** A crash: a burst of noise over a low thump. */
  crash(): void;
  /** Reaching 15: a rising-and-falling factory siren. */
  unlock(): void;
  /**
   * Sets up the sound chip ahead of time: generates the noise samples the
   * crash uses. Call while loading; `wake` does it too if it hasn't run.
   */
  prepare(): void;
  /** Creates or resumes the audio context; call from a user gesture. */
  wake(): void;
  muted: boolean;
}

const MASTER_VOLUME = 0.35;
/** Sample rate and length of the generated noise. */
const NOISE_RATE = 44100;
const NOISE_SECONDS = 0.5;

export function createAudio(muted: boolean): Audio {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let noiseSamples: Float32Array<ArrayBuffer> | null = null;

  function prepare(): void {
    if (noiseSamples) return;
    noiseSamples = new Float32Array(NOISE_RATE * NOISE_SECONDS);
    for (let i = 0; i < noiseSamples.length; i++) noiseSamples[i] = Math.random() * 2 - 1;
  }

  function wake(): void {
    try {
      if (!ctx) {
        ctx = new AudioContext();
        master = ctx.createGain();
        master.gain.value = MASTER_VOLUME;
        master.connect(ctx.destination);
        prepare();
        noise = ctx.createBuffer(1, noiseSamples!.length, NOISE_RATE);
        noise.copyToChannel(noiseSamples!, 0);
      }
      if (ctx.state === "suspended") void ctx.resume();
    } catch {
      // No audio available: the game plays silently.
      ctx = null;
    }
  }

  /** Runs `play` with the context and output if sound can play right now. */
  function withAudio(play: (ctx: AudioContext, out: GainNode, now: number) => void): void {
    if (audio.muted || !ctx || !master || ctx.state !== "running") return;
    play(ctx, master, ctx.currentTime);
  }

  /** A gain envelope: quick attack to `peak`, then an exponential fade over `length` seconds. */
  function envelope(c: AudioContext, out: AudioNode, start: number, peak: number, length: number): GainNode {
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    gain.connect(out);
    return gain;
  }

  function tone(
    c: AudioContext,
    out: AudioNode,
    type: OscillatorType,
    from: number,
    to: number,
    start: number,
    length: number,
    peak: number,
  ): void {
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + length);
    osc.connect(envelope(c, out, start, peak, length));
    osc.start(start);
    osc.stop(start + length + 0.02);
  }

  const audio: Audio = {
    muted,
    prepare,
    wake,

    flap(flapper) {
      withAudio((c, out, now) => {
        const base = flapper === 1 ? 330 : 440;
        tone(c, out, "square", base, base * 2, now, 0.09, 0.25);
      });
    },

    score() {
      withAudio((c, out, now) => {
        tone(c, out, "square", 988, 988, now, 0.07, 0.18);
        tone(c, out, "square", 1319, 1319, now + 0.07, 0.14, 0.18);
      });
    },

    crash() {
      withAudio((c, out, now) => {
        const src = c.createBufferSource();
        src.buffer = noise;
        const filter = c.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(3000, now);
        filter.frequency.exponentialRampToValueAtTime(200, now + 0.45);
        src.connect(filter);
        filter.connect(envelope(c, out, now, 0.7, 0.45));
        src.start(now);
        src.stop(now + 0.5);
        tone(c, out, "triangle", 160, 40, now, 0.35, 0.8);
      });
    },

    unlock() {
      withAudio((c, out, now) => {
        // Two wails of a siren: a sawtooth whose pitch swings up and down.
        const osc = c.createOscillator();
        osc.type = "sawtooth";
        const wail = 0.6;
        for (let i = 0; i < 2; i++) {
          const t = now + i * wail;
          osc.frequency.setValueAtTime(420, t);
          osc.frequency.linearRampToValueAtTime(880, t + wail / 2);
          osc.frequency.linearRampToValueAtTime(420, t + wail);
        }
        const filter = c.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 1800;
        const gain = c.createGain();
        const end = now + wail * 2;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.2, now + 0.05);
        gain.gain.setValueAtTime(0.2, end - 0.15);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(out);
        osc.start(now);
        osc.stop(end + 0.02);
      });
    },
  };
  return audio;
}
