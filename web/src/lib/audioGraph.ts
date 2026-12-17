import { clamp } from './format';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export type DeckId = 'A' | 'B';

/**
 * Web Audio graph:
 * MediaElementSource (A/B) -> deckGain (A/B) -> preGain -> biquad[10] EQ -> compressor -> outGain -> destination
 */
export class AudioGraph {
  private ctx: AudioContext | null = null;
  private sources = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();
  private deckGains: Partial<Record<DeckId, GainNode>> = {};
  private preGain: GainNode | null = null;
  private eqBands: BiquadFilterNode[] = [];
  private compressor: DynamicsCompressorNode | null = null;
  private outGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private masterVolume = 0.8;
  private muted = false;
  private preGainDb = 0;
  private eqGainsDb: number[] = new Array(EQ_FREQUENCIES.length).fill(0);

  public attachDecks(deckA: HTMLAudioElement, deckB: HTMLAudioElement): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.preGain = this.ctx.createGain();
      this.preGain.gain.value = this.dbToLinear(this.preGainDb);

      this.eqBands = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.frequency.value = freq;
        if (idx === 0) {
          filter.type = 'lowshelf';
        } else if (idx === EQ_FREQUENCIES.length - 1) {
          filter.type = 'highshelf';
        } else {
          filter.type = 'peaking';
          filter.Q.value = 1.4;
        }
        filter.gain.value = this.eqGainsDb[idx] ?? 0;
        return filter;
      });

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 3;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.15;

      this.outGain = this.ctx.createGain();
      this.outGain.gain.value = this.muted ? 0 : this.masterVolume;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;

      // Wire shared chain: preGain -> eq[0..9] -> compressor -> outGain -> analyser -> destination
      let prev: AudioNode = this.preGain;
      for (const band of this.eqBands) {
        prev.connect(band);
        prev = band;
      }
      prev.connect(this.compressor);
      this.compressor.connect(this.outGain);
      this.outGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }

    this.ensureDeckAttached('A', deckA, 1);
    this.ensureDeckAttached('B', deckB, 0);
  }

  private ensureDeckAttached(id: DeckId, el: HTMLAudioElement, initialGain: number): void {
    if (!this.ctx || !this.preGain) return;
    if (this.sources.has(el)) return;

    // Create MediaElementSource at most once per HTMLAudioElement
    const source = this.ctx.createMediaElementSource(el);
    const gain = this.ctx.createGain();
    gain.gain.value = initialGain;

    source.connect(gain);
    gain.connect(this.preGain);

    this.sources.set(el, source);
    this.deckGains[id] = gain;
  }

  public async resume(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Ignore if called outside user gesture; next gesture will resume
      }
    }
  }

  public setMasterVolume(volume: number, muted: boolean): void {
    this.masterVolume = clamp(volume, 0, 1);
    this.muted = muted;
    if (this.ctx && this.outGain) {
      const target = this.muted ? 0 : this.masterVolume;
      this.outGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
  }

  public setEQGains(gains: number[]): void {
    this.eqGainsDb = EQ_FREQUENCIES.map((_, i) => clamp(gains[i] ?? 0, -12, 12));
    if (this.ctx) {
      for (let i = 0; i < this.eqBands.length; i++) {
        this.eqBands[i].gain.setTargetAtTime(this.eqGainsDb[i], this.ctx.currentTime, 0.02);
      }
    }
  }

  public setPreGainDb(db: number): void {
    this.preGainDb = clamp(db, -12, 12);
    if (this.ctx && this.preGain) {
      this.preGain.gain.setTargetAtTime(this.dbToLinear(this.preGainDb), this.ctx.currentTime, 0.02);
    }
  }

  public setDeckGain(deck: DeckId, value: number, rampSeconds = 0): void {
    const node = this.deckGains[deck];
    if (!this.ctx || !node) return;
    const now = this.ctx.currentTime;
    const clamped = clamp(value, 0, 1);
    node.gain.cancelScheduledValues(now);
    if (rampSeconds <= 0) {
      node.gain.setValueAtTime(clamped, now);
    } else {
      node.gain.setValueAtTime(node.gain.value, now);
      node.gain.linearRampToValueAtTime(clamped, now + rampSeconds);
    }
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public async setSinkId(deviceId: string): Promise<boolean> {
    const ctxWithSink = this.ctx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!ctxWithSink || typeof ctxWithSink.setSinkId !== 'function') {
      return false;
    }
    await ctxWithSink.setSinkId(deviceId);
    return true;
  }

  private dbToLinear(db: number): number {
    return Math.pow(10, db / 20);
  }
}
