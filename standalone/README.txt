CHROMACHASSIS  -  standalone edition
A retro-futuristic hi-fi monitor video player, by bVan!. Built on Video.js.
=====================================================================================

WHAT'S IN THIS FOLDER

  index.html                 The player. Your settings live at the bottom of this file.
  Start ChromaChassis.cmd       Starts the player through a small local web server (needed for local videos).
  serve.ps1                  The local web server that "Start ChromaChassis.cmd" runs.
  media\                     Put your own video files here.
  chromachassis.standalone.js   The player code (Video.js and the ChromaChassis skin in one file).
  chromachassis.css             The player's look.
  LICENSE, NOTICE            ChromaChassis's license (Apache-2.0) and attributions.
  THIRD-PARTY-NOTICES.txt    Licenses of the open-source software included in chromachassis.standalone.js.


REQUIREMENTS

  - Windows 10 or 11.
  - A current Microsoft Edge, Google Chrome or Firefox.
  - An internet connection for online streams, including the sample video. Local videos play offline.
  - Nothing to install, and no administrator rights.


INSTALL

  1. Right-click the downloaded .zip file, choose Properties, tick "Unblock" if it is shown, then click OK.
     (This stops Windows asking about the launcher each time you open it.)
  2. Right-click the .zip again, choose "Extract All...", and pick any folder you like.


START

  Option A - online streams only:
    Double-click index.html. The sample video plays in your browser.

  Option B - your own video files (and online streams):
    Double-click "Start ChromaChassis.cmd". A small black window opens and the player opens in your browser
    at http://localhost:8137 (or the next free port). Keep the black window open while you watch, and close
    it when you are done.

  If Windows SmartScreen says "Windows protected your PC" for the launcher, click "More info", then "Run
  anyway". The launcher is a plain-text script; you can open serve.ps1 in Notepad to read exactly what it does.
  It serves only this folder, only to this computer.


CHOOSE WHAT TO PLAY (FIRST-RUN SETUP)

  Open index.html in Notepad (right-click > Open with > Notepad) and find the "Your settings" block near the
  bottom. Change the values, save, and reload the browser page.

    src           What to play. Either:
                    - an online HLS stream ending in .m3u8, or an online MP4/WebM file address, or
                    - a local file in the media folder, written like this:  './media/my-video.mp4'
                      (local files need "Start ChromaChassis.cmd"; see START above)
    poster        Picture shown before playback starts, or '' for none.
    chapters      A WebVTT chapters file for the seek bar, or '' for none.
    initialState  'compact' starts closed; 'expanded' opens the full control console.
    instruments   true shows the VU meters, spectrum and 5-band EQ; false hides that module.
    autoplay      true starts playing straight away (browsers then start it muted).
    muted, loop   true or false.

  Keep the quote marks around text values and the comma at the end of each line.

  Formats: MP4 (H.264 video with AAC audio) and WebM play in every supported browser. Other formats depend on
  what your browser can decode.


USING THE PLAYER

  Click the screen or press Space to play. On first play the screen powers on like an old CRT tube.
  The arrow key on the deck unfolds the full console; the instrument key above it opens the VU meters and EQ.

  Keyboard: Space or K play/pause, Left/Right seek, Up/Down volume, M mute, F fullscreen, C captions,
  I picture-in-picture.


CUSTOMIZE

  Screen shape: add this inside the <style> block of index.html for a 4:3 screen:
      .media-skin { --media-screen-ratio: 4 / 3; }

  Page width: change "max-width: 64rem" for main in the <style> block.


UNINSTALL

  Close the browser tab and the launcher window, then delete this folder. ChromaChassis writes nothing anywhere
  else on your PC: no registry entries, no settings files, no shortcuts.


TROUBLESHOOTING

  The video does not play / "an error occurred"
    - Check the src address in index.html, including the quote marks and the comma.
    - For a local file, make sure you opened the player with "Start ChromaChassis.cmd", not index.html, and that
      the file name in src matches the file in the media folder exactly.
    - For an online stream, check your internet connection and that the address opens in your browser.

  The VU meters say "unavailable" and the lighting stays amber
    The browser does not allow the page to read that video's sound and picture. This happens with online
    videos whose server does not send CORS headers. Playback is unaffected. Local files played through the
    launcher always work.

  The launcher window opens and closes immediately
    Right-click "Start ChromaChassis.cmd" > Edit to check it was not changed, and make sure serve.ps1 is in the
    same folder. If your organization blocks PowerShell scripts, use Option A or ask your administrator.

  "Could not find a free port"
    Close other copies of the launcher and try again.

  Nothing happens when I click play on the sample
    The sample streams from the internet (Mux). Check that your connection or firewall allows it.


LICENSE

  ChromaChassis, copyright 2026 bVan!. Licensed under the Apache License 2.0. See LICENSE and NOTICE.
  Includes Video.js (https://videojs.org), Apache License 2.0, and the components listed in
  THIRD-PARTY-NOTICES.txt.
