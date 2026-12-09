import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Upper instrument cluster: second-stage unfold, real audio metering, video-reactive colour.
// Audio/colour need real decoding, so those run in Chromium only (Playwright's Windows WebKit has no media backend).
const fixture = (name: string) => `/@fs/${resolve('tests/fixtures', name).replaceAll(sep, '/')}`;
const deck = (page: Page) => page.locator('media-deck');
const cluster = (page: Page) => page.locator('media-deck-instruments');
const toggle = (page: Page) => page.locator('.deck-cluster-toggle');
const media = (page: Page) => page.locator('mux-video');
const levels = (page: Page) =>
  cluster(page).evaluate((el) => (el as HTMLElement & { levels: { left: number; right: number } }).levels);

async function open(page: Page, clip?: string, width = 1000) {
  await page.goto(`/preview.html#width=${width}`);
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact'); // the machine loads closed
  clip ??= test.info().project.name === 'webkit' ? 'clip.mp4' : undefined; // no HLS in Playwright's Windows WebKit
  if (clip) await media(page).evaluate((el, src) => ((el as HTMLMediaElement).src = src), clip.includes('://') ? clip : fixture(clip));
  await page.waitForFunction(() => (document.querySelector('mux-video') as HTMLMediaElement | null)?.readyState! >= 1);
  // Swap the source before waiting on anything: WebKit's HLS error would otherwise open the error dialog.
  await deck(page).evaluate((el) => (el as HTMLElement & { setState(s: string): void }).setState('expanded'));
  await page.waitForFunction(() => document.body.offsetWidth >= 0 && document.querySelector('media-deck')!.getAnimations({ subtree: true }).length === 0); // flush style first (WebKit), then wait until unfolded
  await deck(page).evaluate((el) => el.setAttribute('idle-ms', '60000')); // these tests are not about idling
}

async function play(page: Page) {
  await deck(page).getByRole('button', { name: 'Play', exact: true }).click(); // a real user gesture
  await expect.poll(() => media(page).evaluate((el) => (el as HTMLMediaElement).paused)).toBe(false);
}

const chromiumOnly = () =>
  test.skip(test.info().project.name !== 'chromium', 'needs real media decoding + Web Audio (Chromium run)');

test('cluster rises with the main deck and folds with it', async ({ page }) => {
  test.skip(test.info().project.name === 'mobile', 'cluster is hidden on small players');
  await open(page);
  await expect(toggle(page)).toBeVisible();
  await expect(toggle(page)).toHaveAccessibleName('Show audio meters');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');

  await toggle(page).click();
  await deck(page).getByRole('button', { name: 'Collapse controls' }).click();
  await expect(toggle(page)).toBeHidden();
  await expect(cluster(page)).toHaveAttribute('data-cluster', 'compact'); // folding the deck folds the cluster
});

test('second-stage unfold: VU L â†’ VU R â†’ scope, reverse on collapse; main deck stays expanded', async ({ page }) => {
  test.skip(test.info().project.name === 'mobile', 'cluster is hidden on small players');
  await open(page);
  const delays = () =>
    page.evaluate(() => {
      const delay = (selector: string, property: string, pseudo?: string) => {
        const style = getComputedStyle(document.querySelector(selector)!, pseudo);
        const i = style.transitionProperty.split(',').map((p) => p.trim()).indexOf(property);
        const v = style.transitionDelay.split(',')[i].trim();
        return parseFloat(v) * (v.endsWith('ms') ? 1 : 1000);
      };
      return {
        key: delay('.deck-cluster-toggle-icon', 'rotate', '::before'),
        left: delay('.deck-vu-left', 'width'),
        right: delay('.deck-vu-right', 'width'),
        scope: delay('.deck-scope', 'width'),
      };
    });

  await toggle(page).click();
  await expect(cluster(page)).toHaveAttribute('data-cluster', 'expanded');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle(page)).toHaveAccessibleName('Hide audio meters');
  const open_ = await delays();
  expect(open_.key).toBeLessThan(open_.left);
  expect(open_.left).toBeLessThan(open_.right);
  expect(open_.right).toBeLessThan(open_.scope);
  await expect(page.locator('.deck-vu-left')).toBeVisible();
  await expect(page.locator('.deck-vu-right')).toBeVisible();
  await expect(page.locator('.deck-scope-bars')).toBeHidden(); // compact readout hands off to the EQ
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');

  await toggle(page).click();
  const close = await delays();
  expect(close.scope).toBeLessThan(close.right);
  expect(close.right).toBeLessThan(close.left);
  await expect(page.locator('.deck-vu-left')).toBeHidden();
  await expect(toggle(page)).toBeVisible(); // compact scope stays
  await expect(page.locator('.deck-scope-bars')).toBeVisible();
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');
});

test('cluster is shallow, balanced, inside the player, and grows mainly in width', async ({ page }) => {
  test.skip(test.info().project.name === 'mobile', 'cluster is hidden on small players');
  await open(page);
  const geometry = () =>
    page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const player = r('media-container'), c = r('media-deck-instruments'), scope = r('.deck-scope');
      const left = r('.deck-vu-left'), right = r('.deck-vu-right'), core = r('.deck-core');
      return {
        heightShare: c.height / player.height,
        inside: c.left >= player.left && c.right <= player.right && c.top >= player.top,
        height: c.height,
        width: c.width,
        scopeCentreOffset: Math.abs(scope.left + scope.width / 2 - (player.left + player.width / 2)),
        vuBalance: Math.abs(left.width - right.width),
        aboveCore: c.bottom <= core.top + 1,
      };
    });
  const compact = await geometry();
  await toggle(page).click();
  await page.waitForTimeout(1200);
  const expanded = await geometry();

  for (const g of [compact, expanded]) {
    expect(g.inside).toBe(true);
    expect(g.aboveCore).toBe(true);
  }
  expect(compact.heightShare).toBeLessThan(0.1); // video stays the focus
  expect(expanded.heightShare).toBeLessThan(0.17); // EQ adds a modest, capped height
  expect(expanded.height).toBeLessThan(compact.height * 2.6);
  expect(expanded.width).toBeGreaterThan(compact.width * 1.6);
  expect(expanded.scopeCentreOffset).toBeLessThan(2);
  expect(expanded.vuBalance).toBeLessThan(1);
});

test('cluster key is keyboard operable and holds the deck open while focused', async ({ page }) => {
  test.skip(test.info().project.name === 'mobile', 'cluster is hidden on small players');
  await open(page);
  await deck(page).evaluate((el) => el.setAttribute('idle-ms', '1500'));
  await toggle(page).focus();
  await page.keyboard.press('Enter');
  await expect(cluster(page)).toHaveAttribute('data-cluster', 'expanded');
  await page.keyboard.press('Space');
  await expect(cluster(page)).toHaveAttribute('data-cluster', 'compact');
  await expect(toggle(page)).toBeFocused();

  if (test.info().project.name === 'webkit') return; // playback needed for the idle part
  await media(page).evaluate((el) => {
    (el as HTMLMediaElement).muted = true;
    return (el as HTMLMediaElement).play();
  });
  await page.keyboard.press('Shift');
  await page.mouse.move(2, 2);
  await page.waitForTimeout(4500);
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded'); // instrument use is a hold
});

test('reduced motion: cluster unfolds immediately', async ({ page }) => {
  test.skip(test.info().project.name === 'mobile', 'cluster is hidden on small players');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await toggle(page).click();
  const running = await cluster(page).evaluate((el) =>
    el.getAnimations({ subtree: true }).map((a) => `${(a as CSSTransition).transitionProperty ?? a.constructor.name} on ${((a.effect as KeyframeEffect).target as Element).className}`)
  );
  expect(running).toEqual([]);
  await expect(page.locator('.deck-vu-right')).toBeVisible();
});

test('@layout cluster is folded away on small players; essential controls unaffected', async ({ page }) => {
  await open(page, undefined, 360);
  await expect(toggle(page)).toBeHidden();
  for (const name of ['Play', 'Mute', 'Enter fullscreen'])
    await expect(deck(page).getByRole('button', { name, exact: true })).toBeVisible();
});

test('audio: VU meters measure the real left/right channels', async ({ page }) => {
  chromiumOnly();
  await open(page, 'red-left.mp4'); // 440 Hz tone on the LEFT channel only
  await expect(cluster(page)).toHaveAttribute('data-signal', 'standby'); // nothing measured before a gesture
  await play(page);
  await expect(cluster(page)).toHaveAttribute('data-signal', 'live');
  await toggle(page).click();
  await expect.poll(async () => (await levels(page)).left, { timeout: 5000 }).toBeGreaterThan(0.5);
  expect((await levels(page)).right).toBeLessThan(0.05);
  // Playback continues and keeps advancing through the analysis graph.
  const t = await media(page).evaluate((el) => (el as HTMLMediaElement).currentTime);
  await expect.poll(() => media(page).evaluate((el) => (el as HTMLMediaElement).currentTime)).toBeGreaterThan(t + 0.5);

  // Muted must read as silence.
  await deck(page).getByRole('button', { name: 'Mute', exact: true }).click();
  await expect.poll(async () => (await levels(page)).left, { timeout: 3000 }).toBe(0);
  await deck(page).getByRole('button', { name: 'Unmute', exact: true }).click();
  await expect.poll(async () => (await levels(page)).left, { timeout: 3000 }).toBeGreaterThan(0.5);

  // Paused: meters settle to rest.
  await deck(page).getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(async () => (await levels(page)).left, { timeout: 3000 }).toBe(0);
});

test('audio: measures the Mux HLS stream (cross-origin with CORS, via MSE)', async ({ page }) => {
  chromiumOnly();
  await open(page);
  await play(page);
  await expect(cluster(page)).toHaveAttribute('data-signal', 'live');
  await toggle(page).click();
  await expect.poll(async () => Math.max(...Object.values(await levels(page))), { timeout: 10000 }).toBeGreaterThan(0.1);
});

test('colour: video-derived accent follows the footage and stays contrast-safe', async ({ page }) => {
  chromiumOnly();
  await open(page, 'red-left.mp4');
  const fallback = await deck(page).evaluate((el) => getComputedStyle(el).getPropertyValue('--deck-video-accent'));
  await play(page);
  await expect(deck(page)).toHaveAttribute('data-chroma', 'live');
  await page.waitForTimeout(2500); // let the fade settle
  const accent = await deck(page).evaluate((el) => getComputedStyle(el).getPropertyValue('--deck-video-accent'));
  const [r, g, b] = accent.match(/[\d.]+/g)!.map(Number);
  expect(accent).not.toBe(fallback);
  expect(r).toBeGreaterThan(g + 60); // red footage â†’ red accent
  expect(r).toBeGreaterThan(b + 60);
  const lum = [r, g, b]
    .map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  expect(lum).toBeGreaterThanOrEqual(0.29); // >= 3:1 against the deck surface over white video
});

test('cross-origin media without CORS: no audio tap (no silencing), colour falls back, playback continues', async ({ page }) => {
  chromiumOnly();
  const body = readFileSync(resolve('tests/fixtures/red-left.mp4'));
  await page.route('http://media.invalid/**', (route) =>
    route.fulfill({ status: 200, body, headers: { 'content-type': 'video/mp4' } })
  );
  await page.goto('/preview.html#width=1000');
  await media(page).evaluate((el) => {
    el.removeAttribute('crossorigin');
    (el as HTMLMediaElement).src = 'http://media.invalid/red-left.mp4';
  });
  await page.waitForFunction(() => (document.querySelector('mux-video') as HTMLMediaElement).readyState >= 1);
  await play(page);
  await expect(cluster(page)).toHaveAttribute('data-signal', 'unavailable');
  await expect(deck(page)).toHaveAttribute('data-chroma', 'fallback');
  await deck(page).getByRole('button', { name: 'Expand controls' }).click(); // the machine loads closed
  await toggle(page).click();
  await page.waitForTimeout(1000);
  expect(await levels(page)).toEqual({ left: 0, right: 0 }); // honest rest state, nothing simulated
  await expect(page.locator('.deck-eq-status')).toHaveText('EQ unavailable for this source'); // reason shown when open
  const t = await media(page).evaluate((el) => (el as HTMLMediaElement).currentTime);
  await expect.poll(() => media(page).evaluate((el) => (el as HTMLMediaElement).currentTime)).toBeGreaterThan(t);
});

for (const width of [560, 600, 800, 896]) {
  test(`open cluster at ${width}px: flush on the core, symmetric, evenly spaced`, async ({ page }) => {
    test.skip(test.info().project.name === 'mobile', 'cluster is hidden on small players');
    await page.setViewportSize({ width: width + 60, height: 700 });
    await open(page, undefined, width);
    await cluster(page).evaluate((el) => (el as HTMLElement & { setState(s: string): void }).setState('expanded'));
  await page.waitForFunction(() => document.body.offsetWidth >= 0 && document.querySelector('media-deck')!.getAnimations({ subtree: true }).length === 0); // flush style first (WebKit), then wait until unfolded
    await page.waitForTimeout(1300);
    const m = await page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const c = r('media-deck-instruments'), core = r('.deck-core'), scope = r('.deck-scope');
      const left = r('.deck-vu-left'), right = r('.deck-vu-right'), side = r('.deck-eq-side'), key = r('.deck-cluster-toggle');
      const bands = [...document.querySelectorAll('.deck-eq-band')].map((e) => e.getBoundingClientRect());
      const centres = bands.map((b) => b.left + b.width / 2);
      const parts = [...document.querySelectorAll('.deck-eq-band, .deck-eq-flat, .deck-cluster-toggle')];
      return {
        edges: [c.left - core.left, c.right - core.right],
        vu: [left.width, right.width],
        gaps: centres.slice(1).map((x, i) => x - centres[i]),
        flatColumn: side.width,
        keyColumn: key.width + 2 * (scope.right - key.right), // key centred in its column
        outside: parts
          .map((e) => [e.className, e.getBoundingClientRect()] as const)
          .filter(([, b]) => b.left < scope.left - 0.5 || b.right > scope.right + 0.5 || b.top < scope.top - 0.5 || b.bottom > scope.bottom + 0.5)
          .map(([name, b]) => `${name} ${Math.round(b.top - scope.top)}/${Math.round(scope.bottom - b.bottom)}`),
      };
    });
    for (const e of m.edges) expect(Math.abs(e)).toBeLessThan(1); // no overhang onto the side modules
    expect(Math.abs(m.vu[0] - m.vu[1])).toBeLessThan(0.5);
    for (const g of m.gaps) expect(Math.abs(g - m.gaps[0])).toBeLessThan(1); // faders evenly distributed
    expect(Math.abs(m.keyColumn - m.flatColumn)).toBeLessThan(1); // key column mirrors the FLAT column
    expect(m.outside).toEqual([]);
  });
}
