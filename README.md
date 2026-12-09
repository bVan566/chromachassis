# ChromaChassis

**A retro-futuristic hi-fi monitor for the web.** ChromaChassis turns the [Video.js v10](https://videojs.org) player into
a gunmetal machine: the screen powers on like a CRT tube, a command deck unfolds into a full console, and a set of
working VU meters, a spectrum display and a 5-band equalizer rise out of the chassis. A bVan! project.

<p align="center">
  <img src="docs/media/hero.jpg" width="900" alt="ChromaChassis fully expanded while playing a nebula scene: gunmetal monitor housing, VU meters and 5-band EQ risen above the command deck, lamps and seek fill tinted by the picture">
</p>

<p align="center">
  <img src="docs/media/01-dormant.jpg" width="32%" alt="Dormant: the screen is a dark, powered-down tube and only the compact deck shows">
  <img src="docs/media/02-crt-ignition.jpg" width="32%" alt="First play: the POWER lamp is lit and the picture opens vertically out of the ignition line">
  <img src="docs/media/05-fully-expanded.jpg" width="32%" alt="Fully expanded: transport, seek, output controls and the instrument module with VU meters and EQ">
  <br><sub>Dormant → CRT power-on → fully expanded console</sub>
</p>

> **Original competition entry.** [Watch the demo video](https://github.com/bVan566/chromachassis/releases/download/v1.0.0-rc.1/chromachassis-original-competition-entry.mp4)
> (35 s, MP4). It was recorded for the Video.js skin competition before the project was finalized and renamed, so
> it shows the working name MEDIA DECK MD-1 and an early build in which the picture overran the right bezel.

> Video.js does all the playback. ChromaChassis is the interface: CSS, inline SVG and a few small custom elements. It
> has no server component, no account and no tracking.

## Contents

- [Features](#features)
- [Editions](#editions)
- [System requirements](#system-requirements)
- [Install: standalone edition (Windows, no install)](#install-standalone-edition)
- [Install: npm package (for web developers)](#install-npm-package)
- [First-run configuration](#first-run-configuration)
- [Customization](#customization)
- [How the transformations work](#how-the-transformations-work)
- [Accessibility](#accessibility)
- [Known limitations](#known-limitations)
- [Troubleshooting](#troubleshooting)
- [Building from source](#building-from-source)
- [License and attribution](#license-and-attribution)

## Features

- **CRT power-on.** The dormant screen is a dark, powered-down tube. On first play the POWER lamp lights, an
  ignition line draws across, and the picture opens vertically from it.
- **Transforming command deck.** A compact deck docks under the screen. It unfolds in stages into a full console
  with transport, seek, volume, captions, picture-in-picture and settings, then folds itself away while you watch.
- **Instrument module.** Live stereo VU meters, a spectrum display and a working 5-band graphic EQ (60 Hz–12 kHz,
  ±12 dB) that you actually hear, all measured from the real audio with the Web Audio API.
- **Video-reactive lighting.** Lamps, the seek fill and the spectrum take their color from the picture.
- **Responsive.** The console restacks for narrow players, and fullscreen drops the chassis for an edge-to-edge
  picture.
- **Accessible.** Native buttons and sliders, keyboard hotkeys, visible focus rings, and support for reduced
  motion, forced colors and increased contrast.
- **Plays** HLS streams (`.m3u8`) and progressive MP4/WebM files.

### Video-reactive lighting

The same console on three scenes of one video. Nothing is themed by hand: the lamps, the seek fill and the meter
faces follow the picture.

<p align="center">
  <img src="docs/media/06-reactive-blue.jpg" width="32%" alt="A blue-lit scene: lamps and seek fill glow blue">
  <img src="docs/media/07-reactive-gold.jpg" width="32%" alt="A bright warm scene: lamps and seek fill turn gold">
  <img src="docs/media/08-reactive-copper.jpg" width="32%" alt="A dark scene with orange highlights: lamps and seek fill turn copper">
</p>

## Editions

| | Standalone edition | npm package |
|---|---|---|
| For | Anyone who wants to watch with ChromaChassis on their PC | Web developers adding ChromaChassis to a site or app |
| Download | `chromachassis-<version>-standalone.zip` | `npm install chromachassis@next` |
| Contains | Ready-to-open player page, launcher, Video.js bundled in | ES module, stylesheet, TypeScript types; Video.js is a peer dependency |
| Needs | A browser | Node.js 20.19+ and a bundler (Vite, webpack, …) or an import map |

## System requirements

**Standalone edition**

- Windows 10 or 11 (the player itself runs in any current browser on any OS; the launcher is Windows-only).
- A current Microsoft Edge, Google Chrome or Firefox.
- An internet connection for online streams, including the built-in sample. Local files play offline.
- No installation and no administrator rights.

**npm package**

- `@videojs/html` `10.3.0` as a peer dependency.
- Current evergreen browsers with CSS container queries, `@layer`, `color-mix()` and `@property`.
- ES modules, loaded through a bundler or an import map.

## Install: standalone edition

1. Download `chromachassis-<version>-standalone.zip` from the [Releases](../../releases) page.
2. Right-click the zip, choose **Properties**, tick **Unblock** if it is shown, and click **OK**.
3. Right-click it again, choose **Extract All…**, and pick any folder.
4. Start it:
   - **Online streams:** double-click `index.html`. The sample video plays in your browser.
   - **Your own video files:** copy them into the `media` folder and double-click **`Start ChromaChassis.cmd`**. A
     small console window opens and the player opens in your browser at `http://localhost:8137`. Keep the window
     open while you watch; close it to stop.

`Start ChromaChassis.cmd` runs `serve.ps1`, a short, readable PowerShell script that serves that one folder to that one
computer. It is needed only for local files, because browsers do not let a page opened from disk read video
files with the access the meters need. If SmartScreen warns about it, choose **More info → Run anyway**.

**Uninstall:** close the browser tab and the launcher window, then delete the folder. ChromaChassis writes nothing
else to your PC: no registry entries, settings files or shortcuts.

## Install: npm package

The release candidate is published under the `next` tag:

```sh
npm install chromachassis@next @videojs/html@10.3.0
```

The tarball attached to each GitHub release installs the same way: `npm install ./chromachassis-1.0.0-rc.1.tgz @videojs/html@10.3.0`.

Then mount a player:

```html
<div id="player"></div>
<script type="module">
  import { createChromaChassis } from 'chromachassis';
  import 'chromachassis/style.css';

  createChromaChassis(document.getElementById('player'), {
    src: 'https://stream.mux.com/83EzHOvVzVN01AsrD01BCpiH02Pj3S8mfzBOu101w2nHC5s.m3u8',
    poster: 'https://image.mux.com/83EzHOvVzVN01AsrD01BCpiH02Pj3S8mfzBOu101w2nHC5s/thumbnail.webp?time=69',
  });
</script>
```

The player fills the width of its container. Its height follows from the 16:9 screen plus the chassis.
[`examples/basic`](examples/basic) is a complete Vite project that installs the tarball.

The standalone bundle can also be used on any web page without a build step:

```html
<link rel="stylesheet" href="chromachassis.css" />
<script src="chromachassis.standalone.js"></script>
<script>
  ChromaChassis.createChromaChassis(document.getElementById('player'), { src: 'video.mp4' });
</script>
```

## First-run configuration

**Standalone edition.** Open `index.html` in a text editor (Notepad is fine) and edit the **Your settings** block
near the bottom, then save and reload the page. Local files are written as `'./media/<file name>'` and need the
launcher. The included `README.txt` walks through every setting.

**npm package.** Pass options to `createChromaChassis(target, options)`:

| Option | Default | |
|---|---|---|
| `src` | required | HLS (`.m3u8`) or a progressive file (MP4/WebM). |
| `poster` | none | Image shown until playback starts. |
| `autoplay` | `false` | Starts playing on load. Browsers only allow muted autoplay, so this also mutes. |
| `muted`, `loop` | `false` | |
| `chapters` | none | WebVTT chapters file for the seek bar. |
| `initialState` | `'compact'` | `'expanded'` opens the full console on load. |
| `instruments` | `true` | `false` removes the instrument module (VU meters, spectrum, EQ) and, with it, the video-reactive color. |

`createChromaChassis` returns `{ player, media, destroy() }`. `media` is the media element (`<hls-video>` or `<video>`)
with the standard `HTMLMediaElement` API; `destroy()` removes the player.

ChromaChassis stores no settings or data of its own.

## Customization

- **Screen shape:** `.media-skin { --media-screen-ratio: 4 / 3; }` in your own CSS (default `16 / 9`).
- **Size:** the player takes the width of its container; set `max-width` on the container.
- **Accent color:** the lighting follows the picture and falls back to amber. Override the fallback with
  `.media-skin .deck { --deck-fallback-accent: <color>; }`.
- **Hide the instruments:** `instruments: false`.
- **Deeper changes:** the visual identity lives in `src/video/deck-finish.css` and `src/video/monitor.css`, the
  geometry and transformation timings in tokens at the top of `src/video/deck.css`. See
  [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## How the transformations work

- **Dormant:** on load the machine is closed. The screen is a dark, powered-down tube and only the compact deck shows.
- **First play:** the POWER lamp lights and the tube ignites. This happens once; pause, resume and seek never repeat it.
- **Main deck:** the expand key (or pausing during playback) unfolds the console in stages: the core powers on, the
  side modules slide into their recessed bays, then the core lifts. While playing, it folds back after 5 seconds
  without activity, but never while a control has focus, a menu or slider is in use, or the pointer is over it.
- **Instruments:** the instrument module rises with the main deck. Its own key unfolds the left VU meter, the right
  VU meter and then the EQ.
- **Narrow players:** the console stacks below 34rem. Captions and picture-in-picture fold into Settings (and the
  `c` and `i` keys) below 42rem.
- **Fullscreen:** the chassis drops away and the picture runs edge to edge.

<p align="center">
  <img src="docs/media/03-compact.jpg" width="32%" alt="Playing with the compact deck docked under the screen">
  <img src="docs/media/04-deck-expanded.jpg" width="32%" alt="The main deck unfolded into the full console">
  <img src="docs/media/09-config-no-instruments.jpg" width="32%" alt="Configured without the instrument module">
  <br><sub>Compact deck → main deck expanded → configured with <code>instruments: false</code></sub>
</p>

<p align="center">
  <img src="docs/media/10-config-narrow.jpg" width="260" alt="A narrow 420-pixel player: the console restacks below the screen">
  <br><sub>Narrow player: the console restacks</sub>
</p>

## Accessibility

- **Keyboard:** every control is a native button or slider with a label and a high-contrast focus ring, in visual
  order. Folded controls leave the tab order.
- **Hotkeys:** `Space`/`k` play and pause, `←`/`→` seek, `↑`/`↓` volume, `m` mute, `f` fullscreen, `c` captions,
  `i` picture-in-picture. The EQ sliders keep their own arrow keys.
- **Touch:** keys are 44px on touch screens.
- **Reduced motion:** `prefers-reduced-motion: reduce` makes every transformation instant and skips the CRT ignition.
- **Other preferences:** forced-colors and increased-contrast modes are respected.

## Known limitations

- **Meters need readable media.** The VU meters, spectrum, EQ and video-reactive color read the media through Web
  Audio and a canvas. For cross-origin media without CORS headers, and for native (non-MSE) HLS playback such as on
  iOS, they switch themselves off: playback is unaffected, the meters show "unavailable" and the lighting stays amber.
- **Local files need the launcher.** Opening `index.html` straight from disk plays online sources only.
- **Browser coverage.** Automated tests cover Chromium, WebKit and a mobile Chromium profile, and the standalone
  edition was checked in Microsoft Edge on Windows 11. Firefox, real Safari and iOS have not been verified.
- **Media elements.** Only HLS and progressive files are supported. Other Video.js media elements (YouTube, DASH and
  others) are not wired up in this package.
- **English labels.** The skin's own labels ("Expand controls", the EQ status line) are English only. Video.js's
  built-in controls follow its i18n.
- **Formats.** Playback is limited to what the browser decodes. MP4 (H.264/AAC) and WebM are safe choices.
- **Content-Security-Policy.** Sites that send a CSP must allow the media host in `media-src` and `connect-src`,
  `blob:` in `media-src` (HLS streams through Media Source Extensions), and the poster host in `img-src`.

## Troubleshooting

| Problem | What to do |
|---|---|
| The video does not play | Check `src`: quotes, commas and spelling. For HLS, make sure the URL ends in `.m3u8`; HLS URLs without the extension are treated as files. |
| A local file does not play | Start with `Start ChromaChassis.cmd`, not `index.html`, and check that the file name matches exactly. |
| Meters say "unavailable" | The source can't be read (see [Known limitations](#known-limitations)). Use a CORS-enabled host or a local file through the launcher. |
| The launcher closes straight away | Keep `serve.ps1` next to `Start ChromaChassis.cmd`. If your organization blocks PowerShell, use online sources with `index.html`. |
| "Could not find a free port" | Close other launcher windows; it tries ports 8137–8157. |
| SmartScreen blocks the launcher | Unblock the zip before extracting (Properties → Unblock), or choose More info → Run anyway. |
| npm: two copies of Video.js | Video.js is a peer dependency of the npm package; install exactly one `@videojs/html@10.3.0`. Don't combine the standalone bundle with an npm install on one page. |

## Building from source

Requires Node.js 20.19 or newer.

```sh
npm install
npm run dev                # workbench at http://localhost:5173
npm run typecheck
npm run build:lib          # npm package build: lib/
npm run build:standalone   # standalone build: standalone/dist/
npm run release            # versioned release candidate in release/<version>/
npx playwright test        # real-playback tests (needs network and Playwright browsers)
```

`npm run release` type-checks, builds both editions, and writes the npm tarball, the standalone zip, a clean source
tree and `SHA256SUMS.txt`. It publishes nothing; publishing is a separate, manual `npm publish`
(release candidates go to the `next` tag).

## License and attribution

ChromaChassis is created by **bVan!** and released under the Apache License 2.0. See [LICENSE](LICENSE) and
[NOTICE](NOTICE).

It is built on [Video.js](https://videojs.org) (Apache-2.0); the base styles and icons come from the Video.js
Scaffold skin. The standalone bundle includes Video.js and its dependencies, whose licenses are reproduced in
`THIRD-PARTY-NOTICES.txt` in the standalone download. The sample stream is Mux's public test stream of NASA's
*Cosmic Dawn* trailer and is not part of this project.

ChromaChassis is an independent project and is not affiliated with or endorsed by the Video.js project or Mux.
