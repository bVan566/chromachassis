import { fileURLToPath, URL } from 'node:url';

import { defineConfig } from 'vite';

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));

// The distributable package (npm run build:lib): the skin only, no workbench. Video.js stays a peer dependency,
// so a page never loads two copies of the player's custom elements.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: path('./lib'),
    emptyOutDir: true,
    lib: {
      entry: path('./src/index.ts'),
      formats: ['es'],
      fileName: 'chromachassis',
      cssFileName: 'chromachassis',
    },
    rolldownOptions: { external: [/^@videojs\//] },
  },
});
