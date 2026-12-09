import {
  PlayerController,
  playerContext,
  selectPlayback,
  selectVolume,
  UIElement,
  type PropertyValues,
} from '@videojs/html';
import { type AudioTap, canTapSafely, createAudioTap, EQ_BANDS, EQ_RANGE_DB } from './audio-tap';
import { ChromaSampler } from './chroma';

export type ClusterState = 'compact' | 'expanded';
/** standby: no analysis yet (needs a user gesture) · live: measuring real audio · unavailable: not safely tappable. */
export type SignalState = 'standby' | 'live' | 'unavailable';

const BARS = 24;
// shortcut: English-only labels; route through Video.js i18n (registerI18n) before shipping translations.
const LABELS: Record<ClusterState, string> = { compact: 'Show audio meters', expanded: 'Hide audio meters' };
const EQ_STATUS: Record<SignalState, string> = {
  standby: 'EQ standby: press play',
  live: 'EQ active',
  unavailable: 'EQ unavailable for this source',
};
const SLIDER_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
const signed = (db: number) => (db > 0 ? `+${db}` : String(db));

/**
 * `<media-deck-instruments>`: the upper instrument cluster (spectrum scope + L/R VU meters).
 *
 * - Second-stage transformation: toggles `data-cluster`; deck.css stages it (left VU → right VU → scope).
 * - Instruments show only real measurements from the Web Audio tap; otherwise they rest at zero and
 *   `data-signal` says why. Muted / zero volume / paused all read as silence.
 * - Video-reactive accent via ChromaSampler while playing and visible.
 * - 5-band graphic EQ (real peaking filters in the tap). Enabled only while the tap is live; otherwise
 *   disabled with a stated reason, and playback is untouched.
 */
export class MediaDeckInstrumentsElement extends UIElement {
  static readonly tagName = 'media-deck-instruments';

  readonly #playback = new PlayerController(this, playerContext, selectPlayback);
  readonly #volume = new PlayerController(this, playerContext, selectVolume);

  #tap: AudioTap | null = null;
  #tapping = false;
  #bars: HTMLElement[] = [];
  #needles: HTMLElement[] = [];
  #spectrum = new Float32Array(BARS);
  #target = new Float32Array(BARS);
  #vu: [number, number] = [0, 0];
  #raf = 0;
  #last = 0;
  #chroma: ChromaSampler | undefined;
  #abort: AbortController | undefined;
  #sliders: HTMLInputElement[] = [];
  #coreSize: ResizeObserver | undefined;

  /** Current meter readings (0..1), for diagnostics and tests. */
  get levels(): { left: number; right: number } {
    return { left: this.#vu[0], right: this.#vu[1] };
  }

  /** Applied EQ gains in dB (from the audio graph when live), for diagnostics and tests. */
  get eqGains(): number[] {
    return EQ_BANDS.map((_, i) => this.#tap?.getGain(i) ?? 0);
  }

  get state(): ClusterState {
    return this.dataset.cluster === 'expanded' ? 'expanded' : 'compact';
  }

  get #toggle(): HTMLButtonElement | null {
    return this.querySelector('.deck-cluster-toggle');
  }

  get #deck(): HTMLElement | null {
    return this.closest('media-deck');
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#abort = new AbortController();
    const { signal } = this.#abort;
    const root = this.closest('media-container') ?? this;

    const scope = this.querySelector('.deck-scope-bars');
    if (scope && !this.#bars.length) {
      this.#bars = Array.from({ length: BARS }, () => scope.appendChild(document.createElement('span')));
    }
    this.#needles = [...this.querySelectorAll<HTMLElement>('.deck-vu-needle')];
    this.#buildEq(signal);
    // The open cluster spans exactly the core below it (deck.css sizes the centre panel from --core-width).
    const core = this.#deck?.querySelector('.deck-core');
    if (core) {
      this.#coreSize = new ResizeObserver(([entry]) =>
        this.style.setProperty('--core-width', `${entry.borderBoxSize[0].inlineSize}px`)
      );
      this.#coreSize.observe(core);
    }
    this.dataset.signal ??= 'standby';
    if (this.#deck) this.#chroma = new ChromaSampler(this.#deck, () => this.#video());

    // The AudioContext may only start inside a user gesture: arm the tap on the first one in the player.
    for (const type of ['pointerdown', 'keydown'] as const)
      root.addEventListener(type, this.#onGesture, { signal, capture: true });
    this.#toggle?.addEventListener('click', () => this.setState(this.state === 'compact' ? 'expanded' : 'compact'), {
      signal,
    });
    // Folding the main deck folds the cluster back to its compact form.
    this.#deck?.addEventListener(
      'deckchange',
      (event) => {
        if ((event as CustomEvent<{ state: string }>).detail.state === 'compact') this.setState('compact');
        this.#sync();
      },
      { signal }
    );
    document.addEventListener('visibilitychange', () => this.#sync(), { signal });
    this.#render();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#abort?.abort();
    this.#coreSize?.disconnect();
    cancelAnimationFrame(this.#raf);
    this.#raf = 0;
    this.#chroma?.stop();
  }

  protected override update(changed: PropertyValues): void {
    super.update(changed);
    this.#sync();
  }

  setState(next: ClusterState): void {
    if (next === this.state) return;
    this.dataset.cluster = next;
    this.#render();
    this.dispatchEvent(new CustomEvent('clusterchange', { detail: { state: next }, bubbles: true }));
  }

  #buildEq(signal: AbortSignal): void {
    const host = this.querySelector('.deck-eq-bands');
    if (!host) return;
    if (!this.#sliders.length) {
      this.#sliders = EQ_BANDS.map(({ label, name, hz }) => {
        const band = host.appendChild(document.createElement('div'));
        band.className = 'deck-eq-band';
        const value = band.appendChild(document.createElement('span'));
        value.className = 'deck-eq-value';
        value.ariaHidden = 'true';
        const slider = band.appendChild(document.createElement('input'));
        Object.assign(slider, { type: 'range', min: `${-EQ_RANGE_DB}`, max: `${EQ_RANGE_DB}`, step: '1', value: '0' });
        slider.className = 'deck-eq-slider';
        slider.setAttribute('aria-label', `${name} ${hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`}`);
        const caption = band.appendChild(document.createElement('span'));
        caption.className = 'deck-eq-label';
        caption.ariaHidden = 'true';
        caption.textContent = label;
        return slider;
      });
    }
    this.#sliders.forEach((slider, i) => {
      slider.addEventListener('input', () => this.setEqGain(i, Number(slider.value)), { signal });
      // The player's hotkeys (arrows = seek/volume, Home/End = seek) would otherwise hijack slider keys.
      slider.addEventListener('keydown', (e) => SLIDER_KEYS.has(e.key) && e.stopPropagation(), { signal });
    });
    this.querySelector('.deck-eq-flat')?.addEventListener('click', () => this.resetEq(), { signal });
    this.#renderEq();
  }

  /** Sets one band (dB, clamped to ±12). No effect unless processing is live. */
  setEqGain(band: number, db: number): void {
    if (!this.#tap) return;
    this.#tap.setGain(band, Math.round(db));
    this.#renderEq();
  }

  /** FLAT: every band back to 0 dB. */
  resetEq(): void {
    EQ_BANDS.forEach((_, i) => this.#tap?.setGain(i, 0));
    this.#renderEq();
  }

  #renderEq(): void {
    const signal = (this.dataset.signal ?? 'standby') as SignalState;
    const live = signal === 'live' && !!this.#tap;
    const gains = this.eqGains;
    this.#sliders.forEach((slider, i) => {
      slider.disabled = !live;
      slider.value = String(gains[i]);
      slider.setAttribute('aria-valuetext', `${signed(gains[i])} dB`);
      slider.previousElementSibling!.textContent = signed(gains[i]);
    });
    const flat = this.querySelector<HTMLButtonElement>('.deck-eq-flat');
    if (flat) flat.disabled = !live;
    const status = this.querySelector('.deck-eq-status');
    if (status && status.textContent !== EQ_STATUS[signal]) status.textContent = EQ_STATUS[signal];
    this.toggleAttribute('data-eq-active', live && gains.some((g) => g !== 0));
  }

  #render(): void {
    const eq = this.querySelector<HTMLElement>('.deck-eq');
    if (eq) eq.inert = this.state === 'compact'; // folded EQ leaves the tab order at once
    const toggle = this.#toggle;
    toggle?.setAttribute('aria-expanded', String(this.state === 'expanded'));
    toggle?.setAttribute('aria-label', LABELS[this.state]);
  }

  #video(): HTMLVideoElement | null {
    const container = this.closest('media-container');
    for (const el of container?.children ?? []) {
      if (el instanceof HTMLVideoElement) return el;
      const inner = el.shadowRoot?.querySelector('video');
      if (inner) return inner;
    }
    return null;
  }

  readonly #onGesture = (): void => {
    if (this.#tap) {
      if (this.#tap.context.state !== 'running') void this.#tap.context.resume();
      return;
    }
    if (this.#tapping || this.dataset.signal === 'unavailable') return;
    const video = this.#video();
    if (!video?.currentSrc) return; // not loaded yet; the next gesture tries again
    if (!canTapSafely(video)) return this.#setSignal('unavailable');

    this.#tapping = true;
    void createAudioTap(video).then((tap) => {
      this.#tapping = false;
      this.#tap = tap;
      this.#setSignal(tap ? 'live' : 'unavailable');
      this.#sync();
    });
  };

  #setSignal(state: SignalState): void {
    this.dataset.signal = state;
    this.#renderEq();
  }

  get #playing(): boolean {
    return this.#playback.value?.paused === false;
  }

  #sync(): void {
    const visible = document.visibilityState === 'visible';
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.#playing && visible) this.#chroma?.start(reduced ? 3000 : 1000);
    else this.#chroma?.stop();
    if (!this.#raf && (this.#tap || this.#vu.some(Boolean))) this.#raf = requestAnimationFrame(this.#frame);
  }

  readonly #frame = (now: number): void => {
    this.#raf = 0;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dt = Math.min(0.1, (now - (this.#last || now)) / 1000);
    if (reduced && now - this.#last < 250) {
      this.#raf = requestAnimationFrame(this.#frame); // reduced motion: ~4 updates/s, no easing
      return;
    }
    this.#last = now;

    const volume = this.#volume.value;
    const audible = this.#playing && !volume?.muted && (volume?.volume ?? 1) > 0;
    let levels: [number, number] = [0, 0];
    if (this.#tap && audible) {
      this.#tap.spectrum(this.#target);
      levels = this.#tap.levels();
    } else {
      this.#target.fill(0);
    }

    // Meter ballistics: fast attack, slower release; reduced motion jumps straight to the reading.
    const ease = (from: number, to: number, up: number, down: number) =>
      reduced ? to : from + (to - from) * (1 - Math.exp(-dt / (to > from ? up : down)));
    let active = false;
    for (let i = 0; i < BARS; i++) {
      const v = ease(this.#spectrum[i], this.#target[i], 0.04, 0.18);
      this.#spectrum[i] = v < 0.002 ? 0 : v;
      this.#bars[i].style.transform = `scaleY(${0.06 + this.#spectrum[i] * 0.94})`;
      active ||= this.#spectrum[i] > 0;
    }
    this.#vu = this.#vu.map((v, i) => {
      const next = ease(v, levels[i], 0.12, 0.3);
      return next < 0.002 ? 0 : next;
    }) as [number, number];
    this.#needles.forEach((needle, i) => (needle.style.transform = `rotate(${-48 + this.#vu[i] * 96}deg)`));
    active ||= this.#vu.some(Boolean);

    // Keep running while measuring something audible, or until the meters have settled to rest.
    const shown = document.visibilityState === 'visible' && this.#deck?.dataset.deck !== 'compact';
    if (audible && shown ? this.#tap : active)
      this.#raf = requestAnimationFrame(this.#frame);
  };
}

customElements.define(MediaDeckInstrumentsElement.tagName, MediaDeckInstrumentsElement);

declare global {
  interface HTMLElementTagNameMap {
    'media-deck-instruments': MediaDeckInstrumentsElement;
  }
}
