// Minimal integration: install chromachassis + its Video.js peers, import the module and its stylesheet, mount.
import { createChromaChassis } from 'chromachassis';
import 'chromachassis/style.css';

createChromaChassis(document.getElementById('player'), {
  // Public Mux test stream (CORS-enabled HLS), so the audio instruments and colour sampling can read it.
  src: 'https://stream.mux.com/83EzHOvVzVN01AsrD01BCpiH02Pj3S8mfzBOu101w2nHC5s.m3u8',
  poster: 'https://image.mux.com/83EzHOvVzVN01AsrD01BCpiH02Pj3S8mfzBOu101w2nHC5s/thumbnail.webp?time=69',
});
