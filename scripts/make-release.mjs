#!/usr/bin/env node
/**
 * Builds a versioned ChromaChassis release candidate:
 *
 *   <out>/chromachassis-<version>.tgz                  npm package (lib/ + README, LICENSE, NOTICE)
 *   <out>/chromachassis-<version>-standalone.zip       no-install player for end users
 *   <out>/chromachassis-<version>-source/              clean source tree for a public repository (no git history)
 *   <out>/SHA256SUMS.txt
 *
 * Usage: npm run release [-- <output folder>]     (default: release/<version>)
 *
 * The working tree is copied as it is (tracked and untracked, non-ignored files), minus the files listed in
 * SOURCE_EXCLUDE (with references to them removed by stripWorkbenchDeploy). Nothing is committed, pushed or
 * published.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const out = resolve(process.argv[2] ?? join(root, 'release', version));

// Files that belong to the development workspace only, not to the public source tree.
const SOURCE_EXCLUDE = [
  /^AGENTS\.md$/, // AI coding-agent instructions
  /^CLAUDE\.md$/,
  /^\.claude\//,
  /^docs\/screenshots\//, // design-iteration history (pre-release name and layout); docs/media holds the release set
  /^vercel\.json$/, // hosted-workbench deploy configuration (see stripWorkbenchDeploy)
  /^netlify\.toml$/,
  /^apps\/preview\/deploy\.mjs$/,
];

/** Removes references to the excluded workbench deploy files from the public copies of these files. */
const stripWorkbenchDeploy = {
  'package.json': (text) => {
    const json = JSON.parse(text);
    for (const name of Object.keys(json.scripts)) if (name.startsWith('deploy')) delete json.scripts[name];
    return JSON.stringify(json, null, 2) + '\n';
  },
  'docs/DEVELOPMENT.md': (text) =>
    text
      .replace(/^## Deploy\r?\n[\s\S]*?(?=^## )/m, '')
      .replace(/^- `vercel\.json`, `netlify\.toml`:.*\r?\n/m, ''),
};

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
// npm is a .cmd on Windows, which needs a shell; quote arguments that contain spaces.
const quote = (a) => (/\s/.test(a) ? `"${a}"` : a);
const run = (cmd, args) => execFileSync(cmd, args.map(quote), { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
const git = (...args) => execFileSync('git', ['-c', `safe.directory=${root.replace(/\\/g, '/')}`, ...args], { cwd: root, encoding: 'utf8' });

if (existsSync(out)) throw new Error(`Output folder already exists, refusing to overwrite: ${out}`);
mkdirSync(out, { recursive: true });
console.log(`\nChromaChassis ${version} -> ${out}\n`);

// 1. Checks and builds.
run(npm, ['run', 'typecheck']);
run(npm, ['run', 'build:standalone']);
run(npm, ['pack', '--pack-destination', out]); // prepack runs build:lib

// 2. Standalone zip.
const standaloneName = `chromachassis-${version}-standalone`;
const standaloneDir = join(out, standaloneName);
mkdirSync(join(standaloneDir, 'media'), { recursive: true });
for (const f of ['chromachassis.standalone.js', 'chromachassis.css', 'THIRD-PARTY-NOTICES.txt']) cpSync(join(root, 'standalone/dist', f), join(standaloneDir, f));
for (const f of ['index.html', 'serve.ps1', 'Start ChromaChassis.cmd', 'README.txt']) cpSync(join(root, 'standalone', f), join(standaloneDir, f));
for (const f of ['LICENSE', 'NOTICE']) cpSync(join(root, f), join(standaloneDir, f));
writeFileSync(
  join(standaloneDir, 'media', 'PUT YOUR VIDEOS HERE.txt'),
  "Copy your video files into this folder, then set src in index.html to './media/<file name>'.\r\n" +
    'Start the player with "Start ChromaChassis.cmd" to play them. See README.txt.\r\n',
);
if (process.platform === 'win32') {
  // bsdtar ships with Windows 10 and 11 and writes zip archives with -a.
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  execFileSync(tar, ['-a', '-c', '-f', `${standaloneName}.zip`, standaloneName], { cwd: out, stdio: 'inherit' });
} else {
  execFileSync('zip', ['-qr', `${standaloneName}.zip`, standaloneName], { cwd: out, stdio: 'inherit' });
}
rmSync(standaloneDir, { recursive: true });

// 3. Clean source tree.
const sourceDir = join(out, `chromachassis-${version}-source`);
const files = git('ls-files', '--cached', '--others', '--exclude-standard', '-z')
  .split('\0')
  .filter(Boolean)
  .filter((f) => existsSync(join(root, f)) && !SOURCE_EXCLUDE.some((re) => re.test(f)));
for (const f of files) {
  mkdirSync(dirname(join(sourceDir, f)), { recursive: true });
  cpSync(join(root, f), join(sourceDir, f));
}
for (const [f, strip] of Object.entries(stripWorkbenchDeploy)) {
  const target = join(sourceDir, f);
  const before = readFileSync(target, 'utf8');
  const after = strip(before);
  if (after === before) throw new Error(`Expected deploy references in ${f}, found none: update stripWorkbenchDeploy`);
  writeFileSync(target, after);
}

// 4. Checksums for the two downloadable files.
const sums = readdirSync(out)
  .filter((f) => statSync(join(out, f)).isFile())
  .map((f) => `${createHash('sha256').update(readFileSync(join(out, f))).digest('hex')}  ${f}`);
writeFileSync(join(out, 'SHA256SUMS.txt'), sums.join('\n') + '\n');

console.log(`\nRelease candidate ready in ${relative(process.cwd(), out) || out}`);
for (const f of readdirSync(out)) {
  const p = join(out, f);
  const size = statSync(p).isFile() ? `${(statSync(p).size / 1024).toFixed(0)} KB` : `${files.length} files`;
  console.log(`  ${f}  (${size})`);
}
