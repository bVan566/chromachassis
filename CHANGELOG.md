# Changelog

## 1.0.0-rc.1 (release candidate)

First public release candidate of ChromaChassis.

- Standalone edition: a no-install download with Video.js bundled into one classic script, a ready-to-edit
  `index.html`, and an optional Windows launcher (`Start ChromaChassis.cmd`) that serves the folder on localhost so
  local video files play with the meters working.
- npm package: `createChromaChassis()` ES module, stylesheet and TypeScript types, with `@videojs/html` 10.3.0 as the
  only peer dependency (the unused `@videojs/hlsjs-video` peer was dropped).
- `THIRD-PARTY-NOTICES.txt` is generated from the modules actually bundled into the standalone build.
- `npm run release` builds both editions, a clean source tree and checksums.
- Fixed: the picture no longer runs past the right bezel; the media now sits exactly in the screen window at every
  width and screen ratio.
- README screenshots in `docs/media/`, captured from the running player.
- The original competition demo video (recorded under the working name MEDIA DECK MD-1) is attached to the
  GitHub release and linked from the README.
