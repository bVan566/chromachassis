import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

import { defineConfig, type Plugin } from 'vite';

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));

/**
 * Lists every third-party package that ends up inside the standalone bundle, with its version and license, and
 * copies each package's license text into THIRD-PARTY-NOTICES.txt next to the bundle.
 */
function thirdPartyNotices(): Plugin {
  return {
    name: 'media-deck-third-party-notices',
    generateBundle(_options, bundle) {
      const roots = new Map<string, { name: string; version: string; license: string; text: string }>();
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        for (const raw of chunk.moduleIds) {
          // Module ids can use either separator on Windows and may carry a query or a virtual-module prefix.
          const id = raw.replace(/\\/g, '/').replace(/^\0/, '').split('?')[0];
          const match = /^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)\//.exec(id);
          if (!match) continue;
          const pkgDir = match[1] + match[2];
          if (roots.has(pkgDir)) continue;
          const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
          const firstFile = (names: string[]) => names.map((f) => join(pkgDir, f)).find((f) => existsSync(f));
          const licenseFile = firstFile(['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'LICENCE']);
          // Apache-2.0 section 4(d): a package's NOTICE file travels with redistributions.
          const noticeFile = firstFile(['NOTICE', 'NOTICE.md', 'NOTICE.txt']);
          let text = licenseFile
            ? readFileSync(licenseFile, 'utf8').trim()
            : `(No license file shipped; package.json declares ${pkg.license}.)`;
          if (noticeFile) text += `\n\n--- NOTICE ---\n\n${readFileSync(noticeFile, 'utf8').trim()}`;
          roots.set(pkgDir, {
            name: pkg.name,
            version: pkg.version,
            license: typeof pkg.license === 'string' ? pkg.license : JSON.stringify(pkg.license),
            text,
          });
        }
      }
      const entries = [...roots.values()].sort((a, b) => a.name.localeCompare(b.name));
      const header = [
        'ChromaChassis standalone bundle: third-party software notices',
        '',
        'chromachassis.standalone.js includes the following third-party packages:',
        '',
        ...entries.map((e) => `  - ${e.name} ${e.version} (${e.license})`),
        '',
      ].join('\n');
      const bodies = entries.map((e) => `${'='.repeat(78)}\n${e.name} ${e.version} (${e.license})\n${'='.repeat(78)}\n\n${e.text}\n`);
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-NOTICES.txt', source: `${header}\n${bodies.join('\n')}` });
    },
  };
}

// The standalone, no-install build (npm run build:standalone): one classic <script> with Video.js, hls.js and the skin
// bundled, plus its stylesheet. A classic script (not an ES module) so the files work when opened straight from disk.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: path('./standalone/dist'),
    emptyOutDir: true,
    lib: {
      entry: path('./src/index.ts'),
      formats: ['iife'],
      name: 'ChromaChassis',
      fileName: () => 'chromachassis.standalone.js',
      cssFileName: 'chromachassis',
    },
  },
  plugins: [thirdPartyNotices()],
});
