# Developing ChromaChassis

How the skin is built and how to work on it in the workbench. Using the package: see the root README.

A Video.js video skin for HTML, styled with CSS. It started from the Scaffold skin.

## Transforming media deck (Milestone 1: functional framework)

Placeholder visuals only. The creative layer comes later.

- **One set of native controls** lives in `<media-deck>` (`src/video/skin.html`), split across three hardware modules: `.deck-left` (transport), `.deck-core` (instrument bay, Expand/Collapse key, seek, time) and `.deck-right` (volume and utilities). Nothing is duplicated or swapped out.
- **The transformation is pure CSS** (`src/video/deck.css`).
  - The grid is `1fr | auto | 1fr`, so the core never leaves the center and the side modules grow outward from it.
  - Controls marked `data-deck-only="expanded"` fold to zero width when compact.
  - Each module has a `data-deck-stage`. Each state sets stage delays `--deck-s1..s4`: expanding runs core power-on â†’ left â†’ right â†’ center grow and lift, and collapsing runs the reverse. An interrupted transition reverses from its current position.
  - Timing: `--deck-step` (gap between stages) and `--deck-move` (each stage's travel time). Both are `0ms` under reduced motion.
- **`src/video/deck.ts`**: behavior only. It holds the state, the `aria-expanded` toggle, the idle timer and the holds, and makes folded controls `inert`.
- **Creative hooks** are the tokens at the top of `deck.css`: surfaces, geometry, `--deck-resting-opacity`, and the color hooks `--deck-video-accent` â†’ `--deck-accent`, with `--deck-fallback-accent` as the fallback.
- **Instrument cluster** (`src/video/instruments.ts`, `audio-tap.ts`, `chroma.ts`): `<media-deck-instruments>` rises with the core.
  - Its own key ("Show/Hide audio meters") runs a second staged unfold: VU L â†’ VU R â†’ scope widens. Collapse runs the reverse, and folding the main deck folds the cluster too.
  - The meters show only real Web Audio measurements. `data-signal` is `standby` before the first user gesture, `live` while measuring, and `unavailable` when the source can't be tapped safely.
  - The tap is never attached to a cross-origin source without CORS, to native HLS, or to a suspended AudioContext, because any of those would silence playback.
  - `chroma.ts` samples a 24Ã—14 frame about once a second while playing. It sets `--deck-video-accent` (a registered `<color>`, so it fades) and falls back to `--deck-fallback-accent` (`data-chroma="fallback"`) when frames can't be read.
- **5-band graphic EQ** (60 Hz, 250 Hz, 1 kHz, 4 kHz, 12 kHz; Â±12 dB). It uses real `peaking` BiquadFilters on the playback path inside the same audio tap, so the meters and spectrum show what you hear.
  - Gain changes ramp over about 30 ms, so moving a slider never clicks.
  - The sliders are native range inputs. They keep their arrow and Home/End keys from the player's seek/volume hotkeys.
  - The EQ is only enabled when `data-signal="live"`. Otherwise it's disabled and the status line explains why (standby / unavailable for this source).
  - Release screenshots are in `docs/media/`.
- **Finish layer** (`src/video/deck-finish.css`, loaded after `deck.css`) holds the visual identity: graphite and gunmetal brushed chassis, bevelled tactile keys with pilot lamps, recessed instrument windows, warm backlit VU faces, miniature metal-capped faders, and the weighted "lock-in" motion easing.
  - It adds no behavior or layout structure, so the look can change without touching the transformations.
  - The video accent only lights lamps, the seek fill, the spectrum and the seam rail; it never colors the casing.
- **Unified chassis** (`src/video/monitor.css`; markup `.deck-monitor` and `.deck-bays` in `skin.html`): the player is one machine. Windowed, the container is a gunmetal monitor housing and the media element is its screen, kept at the host's ratio.
  - Tokens: `--ch-top`, `--ch-side`, and the lower housing `--ch-bottom` (screen sill bar `--ch-lip` plus the deck tray).
  - The player grows taller to fit the hardware, so the picture is never cropped or covered by it.
  - The compact deck docks in the lower housing and stays visible at rest. Fullscreen zeroes every chassis token: the picture runs edge to edge, and the deck floats and idles out as before.
  - **Recessed bays** are cut from the deployed modules' own footprint tokens in `deck.css`: `--bay-l` (3 keys), `--core-open`, `--bay-r` (5 keys), and `--scope-compact` for the instrument hatch. Each module therefore lands in its own recess (2px lip).
    - The open core rises exactly to the sill-bar line (`--deck-lift` is derived from the chassis), and the instrument module stands on the hatch cut into that line.
    - A deployed side module always fills its bay, even when the platform hides a key (PiP, captions).
    - Below 42rem, captions and PiP fold away (both bays are 3 keys wide). Below 34rem, the console stacks and no bays are drawn.
  - **Screen power-on** (no shutter): the dormant screen is a powered-down tube, dark glass with a faint centre glow and reflection.
    - `deck.ts` sets `data-powered` at the first real playback. The POWER lamp lights, then after 140ms the tube ignites over 860ms: a horizontal ignition line draws out to full width, the picture opens vertically from it, and a brief brightness ramp and faint flicker settle into the clean picture.
    - All of it is transform and opacity on layers above the video, never the video itself, and every layer is hidden afterwards.
    - Pause, resume and seek never replay it. Reduced motion cuts straight to the picture.
  - It's all decorative and `aria-hidden`, and never takes input. The workbench's aspect-ratio option applies to the screen; its `intrinsic` setting falls back to 16:9.
- **Narrow players (under 34rem)** stack the expanded console: side modules on top, the core underneath. Captions and PiP fold away there; captions remain under Settings â†’ Captions and the `c` hotkey.
- **Behavior:**
  - Compact (closed) on load. Pausing after playback opens the full console.
  - While playing, the deck collapses after `idle-ms` (default 5000) of no pointer, key, focus, wheel or touch activity.
  - It never collapses while: a control has keyboard focus, a menu or popover is open, a slider is being dragged or seeking, a pointer is pressed, or the mouse is over the deck.
  - In fullscreen only, the compact deck fades out with Video.js's own 2-second idle and comes back on any activity.
  - Hotkeys work in every state.

```sh
npm run dev                       # workbench at http://localhost:5173 (preview alone: /preview.html)
npm run typecheck && npm run build
npx playwright test               # real-playback tests: chromium, firefox, webkit, mobile (needs network)
```

## Develop

```sh
npm run dev
```

The workbench opens your skin in a slimmed-down version of the Video.js sandbox. It plays NASA's Cosmic Dawn trailer from Mux, with chapters; change the media in `apps/preview/src/frame/player`. The options panel sets the player's width and aspect ratio, the color scheme, text direction, and language, and playback options such as autoplay, muted, loop, and preload. The arrow button opens the preview on its own. The settings live in the URL, so a link such as `/?width=384&ratio=9:16&dir=rtl&locale=ar` opens the workbench in that state, and `/preview.html#width=384&ratio=9:16` opens the preview alone.

## Where things live

- `src/`: your skin, and only your skin. Keep, rewrite, or delete any of it.
  - `src/video/`: the skin component and its parts.
  - `src/styles/`: theme tokens and shared styles the skin imports, when it started from a packaged skin.
  - `src/skin.css`: global styles for the skin.
- `apps/preview/`: the workbench that previews the skin. You don't need to change it.
  - `src/shell/`: the Shadcn shell.
  - `src/frame/`: the page the shell frames. `player` mounts your skin in a player and sets the media it plays.
  - `public/`: files the preview serves, such as the chapters track.
- `skin.json`: what this skin is built from. Keep it; it records the Video.js version the skin was created with.

## Learn more

- [Build your own skin](https://videojs.org/docs/framework/html/guides/build-your-own-skin)
- [Customize skins](https://videojs.org/docs/framework/html/guides/customize-skins)
- [UI components](https://videojs.org/docs/framework/html/guides/ui-components)
