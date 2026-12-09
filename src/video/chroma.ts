/**
 * Video-reactive accent: samples a tiny thumbnail of the current frame and publishes a representative,
 * contrast-safe colour as `--deck-video-accent` on the target (CSS fades it; see deck.css @property).
 *
 * - Cheap: 24×14 px draw + readback, at most once per interval, only while started.
 * - Calm: saturation-weighted average, then an exponential moving average across samples (no cut flashes).
 * - Safe: a tainted (cross-origin, no CORS) frame throws on readback → permanent fallback for this source.
 */

const W = 24;
const H = 14;
// Worst case behind the accent is the deck surface over white video (~#474747, luminance ~0.06).
// Accent luminance >= 0.3 keeps graphics >= 3:1 against it (WCAG 1.4.11).
const MIN_LUMINANCE = 0.3;

export type ChromaStatus = 'idle' | 'live' | 'fallback';

export class ChromaSampler {
  status: ChromaStatus = 'idle';
  #canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  #ctx = this.#canvas.getContext('2d', { willReadFrequently: true });
  #timer: ReturnType<typeof setInterval> | undefined;
  #rgb: [number, number, number] | null = null;
  #src = '';

  constructor(
    private readonly target: HTMLElement,
    private readonly video: () => HTMLVideoElement | null
  ) {}

  start(intervalMs: number): void {
    const video = this.video();
    if (video && video.currentSrc !== this.#src) this.#reset(video.currentSrc);
    if (this.#timer || this.status === 'fallback') return;
    this.#sample();
    this.#timer = setInterval(() => this.#sample(), intervalMs);
  }

  stop(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  #reset(src: string): void {
    this.stop();
    this.#src = src;
    this.#rgb = null;
    this.#publish('idle');
  }

  #sample(): void {
    const video = this.video();
    if (!video || !this.#ctx || video.readyState < 2) return;
    let data: Uint8ClampedArray;
    try {
      this.#ctx.drawImage(video, 0, 0, W, H);
      data = this.#ctx.getImageData(0, 0, W, H).data;
    } catch {
      this.stop();
      this.#rgb = null;
      this.#publish('fallback'); // tainted canvas / unavailable frame
      return;
    }

    let r = 0, g = 0, b = 0, weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      const max = Math.max(data[i], data[i + 1], data[i + 2]);
      const min = Math.min(data[i], data[i + 1], data[i + 2]);
      const w = ((max - min) / 255) ** 2 + 0.002; // favour saturated pixels; greys barely count
      r += data[i] * w; g += data[i + 1] * w; b += data[i + 2] * w; weight += w;
    }
    const sample: [number, number, number] = [r / weight, g / weight, b / weight];
    const k = this.#rgb ? 0.35 : 1;
    this.#rgb = (this.#rgb ?? sample).map((v, i) => v + (sample[i] - v) * k) as [number, number, number];
    this.#publish('live');
  }

  #publish(status: ChromaStatus): void {
    this.status = status;
    this.target.dataset.chroma = status;
    if (!this.#rgb) {
      this.target.style.removeProperty('--deck-video-accent');
      return;
    }
    this.target.style.setProperty('--deck-video-accent', readable(this.#rgb));
  }
}

/** Keep the hue, give it presence, and lift lightness until it clears MIN_LUMINANCE. */
export function readable([r, g, b]: [number, number, number]): string {
  let [h, s, l] = rgbToHsl(r, g, b);
  s = Math.min(0.85, Math.max(s, s < 0.08 ? s : 0.45)); // near-grey footage stays neutral
  l = Math.max(l, 0.55);
  let rgb = hslToRgb(h, s, l);
  while (luminance(rgb) < MIN_LUMINANCE && l < 0.95) rgb = hslToRgb(h, s, (l += 0.03));
  return `rgb(${rgb.map(Math.round).join(' ')})`;
}

export function luminance([r, g, b]: number[]): number {
  const c = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): number[] {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}
