import {
  PlayerController,
  playerContext,
  selectPlayback,
  UIElement,
  type PropertyValues,
} from '@videojs/html';

export type DeckState = 'compact' | 'expanded';

const DEFAULT_IDLE_MS = 5000;
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'focusin', 'wheel'] as const;
const RELEASE_EVENTS = ['pointerup', 'pointercancel'] as const;
// Anything inside the deck that means "the user is mid-interaction": slider drags, seeks, open menus/popovers.
const BUSY_SELECTOR = '[data-dragging], [data-seeking], [data-open]';

// shortcut: English-only labels; route through Video.js i18n (registerI18n) before shipping translations.
const LABELS: Record<DeckState, string> = { compact: 'Expand controls', expanded: 'Collapse controls' };

/**
 * `<media-deck>` owns the compact/expanded state of the control deck.
 *
 * - Behaviour only: it sets `data-deck` and `aria-expanded`; all layout lives in CSS.
 * - Transformation: pure CSS (deck.css). Flipping `data-deck` re-targets staged transitions whose delays
 *   reverse with direction, so expand runs core → left → right → centre and collapse runs it backwards.
 * - Idle: `idle-ms` (default 5000) of genuine inactivity while playing collapses the deck,
 *   never while a hold is active (see `#isHeld`).
 */
export class MediaDeckElement extends UIElement {
  static readonly tagName = 'media-deck';

  readonly #playback = new PlayerController(this, playerContext, selectPlayback);

  #timer: ReturnType<typeof setTimeout> | undefined;
  #pressed = false;
  #keyboard = false;
  #wasPaused: boolean | undefined;
  #abort: AbortController | undefined;

  get state(): DeckState {
    return this.dataset.deck === 'compact' ? 'compact' : 'expanded';
  }

  get idleMs(): number {
    const value = Number(this.getAttribute('idle-ms'));
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_IDLE_MS;
  }

  get #toggle(): HTMLButtonElement | null {
    return this.querySelector('.deck-toggle');
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#abort = new AbortController();
    const { signal } = this.#abort;
    // Activity is tracked on the whole player so keyboard, touch and pointer use anywhere counts.
    const root = this.closest('media-container') ?? this;

    // Capture phase: controls that keep their own keys from the player hotkeys (EQ sliders) still count as activity.
    for (const type of ACTIVITY_EVENTS)
      root.addEventListener(type, this.#onActivity, { signal, passive: true, capture: true });
    this.addEventListener('pointerdown', () => (this.#pressed = true), { signal });
    // Own keyboard-modality tracking: :focus-visible heuristics differ between browsers (WebKit vs Chromium).
    // Exposed as [data-keyboard-focus] so CSS can keep a keyboard-focused compact deck visible.
    const syncFocus = (keyboard?: boolean) => {
      if (keyboard !== undefined) this.#keyboard = keyboard;
      this.toggleAttribute('data-keyboard-focus', this.#keyboard && this.contains(document.activeElement));
    };
    window.addEventListener('keydown', () => syncFocus(true), { signal, capture: true });
    window.addEventListener('pointerdown', () => syncFocus(false), { signal, capture: true });
    this.addEventListener('focusin', () => syncFocus(), { signal });
    this.addEventListener('focusout', () => queueMicrotask(() => syncFocus()), { signal });
    for (const type of RELEASE_EVENTS) window.addEventListener(type, this.#onRelease, { signal });
    this.addEventListener('focusout', this.#onActivity, { signal });
    this.#toggle?.addEventListener('click', () => this.setState(this.state === 'compact' ? 'expanded' : 'compact'), {
      signal,
    });

    this.#render();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#abort?.abort();
    clearTimeout(this.#timer);
  }

  protected override update(changed: PropertyValues): void {
    super.update(changed);
    const paused = this.#playback.value?.paused;
    // First real playback powers the monitor on (monitor.css). A plain attribute, not :has(): WebKit re-runs
    // container-level :has() on every attribute change inside the player.
    // shortcut: stays powered for the page's life; reset on source change if the player ever swaps media.
    if (paused === false) this.closest('media-container')?.setAttribute('data-powered', '');
    if (paused === undefined || paused === this.#wasPaused) return;
    const wasPlaying = this.#wasPaused === false;
    this.#wasPaused = paused;
    // The machine loads closed (compact). Pausing after playback (including ended) opens the full console;
    // playing starts the idle countdown.
    if (paused && wasPlaying) this.setState('expanded');
    this.#arm();
  }

  setState(next: DeckState): void {
    if (next === this.state) return;

    const focused = document.activeElement;

    this.dataset.deck = next;
    this.#render();

    // Focus must never stay on a control that is folding away (it is still visible mid-transition).
    if (next === 'compact' && focused instanceof Element && focused.closest('[data-deck-only="expanded"]')) {
      this.#toggle?.focus();
    }

    this.dispatchEvent(new CustomEvent('deckchange', { detail: { state: next }, bubbles: true }));
    this.#arm();
  }

  #render(): void {
    // Folding controls leave the tab order / a11y tree at once, while they are still animating out.
    for (const el of this.querySelectorAll<HTMLElement>('[data-deck-only="expanded"]')) el.inert = this.state === 'compact';
    const toggle = this.#toggle;
    if (!toggle) return;
    toggle.setAttribute('aria-expanded', String(this.state === 'expanded'));
    toggle.setAttribute('aria-label', LABELS[this.state]);
  }

  // --- Idle / auto-collapse -------------------------------------------------

  readonly #onActivity = (): void => this.#arm();

  readonly #onRelease = (): void => {
    if (!this.#pressed) return;
    this.#pressed = false;
    this.#arm();
  };

  #arm(): void {
    clearTimeout(this.#timer);
    if (this.state !== 'expanded' || this.#playback.value?.paused !== false) return;
    this.#timer = setTimeout(this.#onIdle, this.idleMs);
  }

  readonly #onIdle = (): void => {
    // A hold restarts the full countdown, so the deck never closes mid-interaction.
    if (this.#isHeld()) return this.#arm();
    this.setState('compact');
  };

  #isHeld(): boolean {
    return (
      this.#pressed ||
      this.#playback.value?.paused !== false ||
      this.matches(':hover') ||
      this.querySelector(':focus-visible') !== null ||
      this.hasAttribute('data-keyboard-focus') ||
      this.querySelector(BUSY_SELECTOR) !== null
    );
  }
}

customElements.define(MediaDeckElement.tagName, MediaDeckElement);

declare global {
  interface HTMLElementTagNameMap {
    'media-deck': MediaDeckElement;
  }
}
