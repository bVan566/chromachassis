/**
 * Web Audio tap: 5-band graphic EQ on the playback path, plus real signal measurement after it.
 *
 *   media ─► MediaElementSource ─► EQ 60 ─► 250 ─► 1k ─► 4k ─► 12k ─┬──────────────────────► destination
 *                                    (peaking filters, 0 dB = flat) ├─► analyser (spectrum)
 *                                                                   └─► upmix(2ch) ─► splitter ─┬─► analyser L
 *                                                                                               └─► analyser R
 * Meters measure what is heard (post-EQ). One MediaElementSource per element, ever (WeakMap below).
 *
 * IRREVERSIBLE: once a MediaElementSource exists, the element's sound only reaches the speakers through this
 * AudioContext. A suspended context or a CORS-less cross-origin source would therefore SILENCE playback.
 * So: only tap when `canTapSafely()` and only after the context is confirmed running (call from a user gesture).
 */

export interface AudioTap {
  readonly context: AudioContext;
  /** Writes `out.length` log-spaced band levels (0..1) between 40 Hz and 16 kHz. */
  spectrum(out: Float32Array): void;
  /** RMS level per channel, normalised 0..1 over -48..0 dBFS. Mono sources report the same on both. */
  levels(): [number, number];
  /** Graphic EQ band gains in dB (index into EQ_BANDS). Changes ramp over ~30 ms, so sliders never click. */
  setGain(band: number, db: number): void;
  getGain(band: number): number;
}

export const EQ_BANDS = [
  { hz: 60, label: '60', name: 'Bass' },
  { hz: 250, label: '250', name: 'Low mid' },
  { hz: 1000, label: '1k', name: 'Mid' },
  { hz: 4000, label: '4k', name: 'High mid' },
  { hz: 12000, label: '12k', name: 'Treble' },
] as const;
export const EQ_RANGE_DB = 12;

const tapped = new WeakMap<HTMLMediaElement, AudioTap>();

export function canTapSafely(media: HTMLMediaElement): boolean {
  const src = media.currentSrc;
  if (!src) return false;
  if (src.startsWith('blob:')) return true; // MSE: the player fetched every segment itself, CORS-checked.
  const url = new URL(src, location.href);
  if (url.origin === location.origin) return true;
  // Native HLS: WebKit's Web Audio support for it is unverified here, and a failure would be silent playback.
  if (/\.m3u8$/i.test(url.pathname)) return false;
  // A loaded cross-origin source with crossorigin set passed CORS; without it the tap would output silence.
  return media.crossOrigin !== null;
}

/** Must be invoked synchronously inside a user gesture (the AudioContext is created there). */
export async function createAudioTap(media: HTMLMediaElement): Promise<AudioTap | null> {
  const existing = tapped.get(media);
  if (existing) return existing;
  if (typeof AudioContext === 'undefined' || !canTapSafely(media)) return null;

  const context = new AudioContext();
  try {
    await Promise.race([context.resume(), new Promise((resolve) => setTimeout(resolve, 1000))]);
  } catch {
    /* fall through to the state check */
  }
  if (context.state !== 'running') {
    void context.close();
    return null; // Not rerouting: playback keeps its normal, audible path.
  }

  let source: MediaElementAudioSourceNode;
  try {
    source = context.createMediaElementSource(media);
  } catch {
    void context.close();
    return null;
  }
  const filters = EQ_BANDS.map(({ hz }) => {
    const filter = context.createBiquadFilter();
    filter.type = 'peaking';
    filter.frequency.value = hz;
    filter.Q.value = 1.1; // ~1.3 octaves: neighbouring bands overlap smoothly
    filter.gain.value = 0;
    return filter;
  });
  const eqOut = filters.reduce<AudioNode>((node, filter) => node.connect(filter), source);
  eqOut.connect(context.destination);

  const spectrumNode = context.createAnalyser();
  spectrumNode.fftSize = 2048;
  spectrumNode.smoothingTimeConstant = 0.7;
  eqOut.connect(spectrumNode);

  const upmix = context.createGain();
  upmix.channelCount = 2;
  upmix.channelCountMode = 'explicit';
  upmix.channelInterpretation = 'speakers'; // mono → both channels
  const splitter = context.createChannelSplitter(2);
  eqOut.connect(upmix).connect(splitter);
  const channel = [context.createAnalyser(), context.createAnalyser()];
  channel.forEach((node, i) => {
    node.fftSize = 1024;
    splitter.connect(node, i);
  });

  const bins = new Uint8Array(spectrumNode.frequencyBinCount);
  const wave = new Float32Array(1024);
  const binHz = context.sampleRate / spectrumNode.fftSize;
  const gains = filters.map(() => 0);

  const tap: AudioTap = {
    context,
    spectrum(out) {
      spectrumNode.getByteFrequencyData(bins);
      const lo = Math.log(40);
      const hi = Math.log(16000);
      for (let i = 0; i < out.length; i++) {
        const from = Math.max(1, Math.floor(Math.exp(lo + ((hi - lo) * i) / out.length) / binHz));
        const to = Math.max(from + 1, Math.floor(Math.exp(lo + ((hi - lo) * (i + 1)) / out.length) / binHz));
        let peak = 0;
        for (let b = from; b < to && b < bins.length; b++) peak = Math.max(peak, bins[b]);
        out[i] = peak / 255;
      }
    },
    levels() {
      return channel.map((node) => {
        node.getFloatTimeDomainData(wave);
        let sum = 0;
        for (const s of wave) sum += s * s;
        const db = 20 * Math.log10(Math.sqrt(sum / wave.length) || 1e-9);
        return Math.min(1, Math.max(0, (db + 48) / 48));
      }) as [number, number];
    },
    setGain(band, db) {
      const filter = filters[band];
      if (!filter) return;
      const clamped = Math.max(-EQ_RANGE_DB, Math.min(EQ_RANGE_DB, db));
      filter.gain.cancelScheduledValues(context.currentTime);
      filter.gain.setTargetAtTime(clamped, context.currentTime, 0.03);
      gains[band] = clamped;
    },
    getGain(band) {
      return gains[band] ?? 0;
    },
  };
  tapped.set(media, tap);
  return tap;
}
