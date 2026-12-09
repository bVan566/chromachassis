/**
 * ChromaChassis: package entry. Registers the Video.js v10 player, its HLS media element and the skin's
 * elements, and exposes one function that mounts a ready player. Styles ship separately (chromachassis/style.css).
 */
import '@videojs/html/video/player';
import '@videojs/html/media/hls-video';
import './video/skin';
import template from './video/skin.html?raw';

export interface ChromaChassisOptions {
  /** Video URL. `.m3u8` URLs play as HLS through Video.js's own streaming engine; anything else (MP4, WebM) in a native `<video>`. */
  src: string;
  poster?: string;
  /** Start playing on load. Browsers only allow this muted, so it also mutes. Default false. */
  autoplay?: boolean;
  muted?: boolean;
  loop?: boolean;
  /** WebVTT chapters file for the seek bar. */
  chapters?: string;
  /** Deck state on load. Default 'compact' (the closed, dormant machine). */
  initialState?: 'compact' | 'expanded';
  /** Upper instrument module: VU meters, spectrum, 5-band EQ and video-reactive colour. Default true. */
  instruments?: boolean;
}

export interface ChromaChassis {
  /** The `<video-player>` element. */
  player: HTMLElement;
  /** The media element (`<hls-video>` or `<video>`), with the HTMLMediaElement API. */
  media: HTMLMediaElement;
  /** Remove the player from the page. */
  destroy(): void;
}

const MEDIA_PLACEHOLDER = '<!-- Add a compatible media component here. -->';

/** Mount a ChromaChassis player as the last child of `target`. */
export function createChromaChassis(target: Element, options: ChromaChassisOptions): ChromaChassis {
  if (!options?.src) throw new TypeError('createChromaChassis: options.src is required');

  // HLS goes through Video.js's <hls-video> (its SPF streaming engine, on Media Source Extensions); progressive files
  // play in a native <video>, which Video.js drives directly (<hls-video> only hands non-HLS URLs to native HLS playback, which Chromium lacks).
  const tag = /\.m3u8($|[?#])/i.test(options.src) ? 'hls-video' : 'video';
  const player = document.createElement('video-player');
  // Static markup only: every caller-supplied value is set as an attribute/property below, never as HTML.
  player.innerHTML = template.replace(MEDIA_PLACEHOLDER, `<${tag} playsinline crossorigin="anonymous"></${tag}>`);
  if (options.poster) player.setAttribute('poster', options.poster);

  const media = player.querySelector(tag) as unknown as HTMLMediaElement;
  // crossorigin stays on: the audio instruments and colour sampling need CORS-readable media.
  if (options.chapters) {
    const track = document.createElement('track');
    Object.assign(track, { kind: 'chapters', label: 'Chapters', srclang: 'en', src: options.chapters, default: true });
    media.append(track);
  }

  const deck = player.querySelector('media-deck')!;
  if (options.initialState === 'expanded') deck.setAttribute('data-deck', 'expanded');
  if (options.instruments === false) {
    player.querySelector('media-deck-instruments')?.remove();
    player.querySelector('.deck-bay-upper')?.remove(); // its hatch goes with it
  }

  target.append(player);

  media.muted = !!(options.muted || options.autoplay);
  media.loop = !!options.loop;
  media.autoplay = !!options.autoplay;
  media.src = options.src;
  if (options.autoplay) void media.play().catch(() => undefined); // blocked autoplay: the machine simply stays dormant

  return { player, media, destroy: () => player.remove() };
}
