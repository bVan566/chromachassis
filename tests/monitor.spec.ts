import { resolve, sep } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Monitor: dormant CRT tube, one-shot power-on on first play, never in the way.
// Activation needs real playback ([data-started]); Playwright's Windows WebKit cannot play media, so those
// tests run in Chromium. Dormant-state, input and layout checks run everywhere.
const fixture = (name: string) => `/@fs/${resolve('tests/fixtures', name).replaceAll(sep, '/')}`;
const deck = (page: Page) => page.locator('media-deck');
const media = (page: Page) => page.locator('mux-video');
const time = (page: Page) => media(page).evaluate((el) => (el as HTMLMediaElement).currentTime);
const isChromium = () => test.info().project.name === 'chromium';

async function open(page: Page, width = 896, clip?: string) {
  await page.goto(`/preview.html#width=${width}`);
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact'); // dormant machine: closed
  if (clip) await media(page).evaluate((el, src) => ((el as HTMLMediaElement).src = src), fixture(clip));
  else if (test.info().project.name === 'webkit') await media(page).evaluate((el, src) => ((el as HTMLMediaElement).src = src), fixture('clip.mp4'));
  await page.waitForFunction(() => (document.querySelector('mux-video') as HTMLMediaElement | null)?.readyState! >= 1);
  await deck(page).evaluate((el) => el.setAttribute('idle-ms', '60000'));
}

const monitorState = (page: Page) =>
  page.evaluate(() => {
    const ignition = document.querySelector('.deck-ignition')!;
    const top = getComputedStyle(ignition, '::before');
    const lamp = getComputedStyle(document.querySelector('.deck-monitor-lamp')!);
    return {
      shutter: document.querySelector('.deck-shutter') !== null, // removed: must never come back
      tubeOpen: -new DOMMatrix(top.transform).m42 / (ignition.getBoundingClientRect().height / 2), // 0 closed, 1 parted
      igniteVisible: getComputedStyle(ignition).visibility === 'visible',
      lamp: lamp.backgroundImage + lamp.backgroundColor,
      animations: document.querySelector('.deck-monitor')!.getAnimations({ subtree: true }).map((a) => ({
        name: (a as CSSAnimation).animationName,
        state: a.playState,
        start: a.startTime,
        end: Number(a.effect!.getComputedTiming().endTime),
      })),
    };
  });
const LAMP_OFF = 'nonergb(42, 42, 42)';

test('dormant on load: dark tube (no shutter), lamp off, compact deck in the housing, Play keyboard-operable', async ({ page }) => {
  await open(page);
  await expect(page.locator('#deck-instruments')).toHaveAttribute('data-cluster', 'compact');
  for (const bay of ['.deck-bay-left', '.deck-bay-core', '.deck-bay-right', '.deck-bay-upper'])
    await expect(page.locator(bay)).toBeVisible();
  const s = await monitorState(page);
  expect(s.shutter).toBe(false);
  expect(s.igniteVisible).toBe(true); // powered-down glass covers the screen
  expect(Math.abs(s.tubeOpen)).toBeLessThan(0.001);
  expect(s.lamp).toBe(LAMP_OFF);
  const play = deck(page).getByRole('button', { name: 'Play', exact: true });
  await expect(play).toBeVisible();
  await play.focus();
  await expect(play).toBeFocused();
  // The decorative layers never take input: the centre of the screen hits the player, not the monitor.
  const hit = await page.evaluate(() => {
    const r = document.querySelector('media-container')!.getBoundingClientRect();
    return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 3)?.closest('.deck-monitor');
  });
  expect(hit).toBe(false);
});

type Frame = { t: number; line: number; lineOpacity: number; open: number };

test('first play: lamp, ignition line, vertical opening, clean picture; brief; playback continuous', async ({ page }) => {
  test.skip(!isChromium(), 'needs real playback');
  await open(page);
  await deck(page).getByRole('button', { name: 'Play', exact: true }).focus();
  // Sample the tube every frame from the moment the machine powers on.
  const frames = page.evaluate(
    () =>
      new Promise<Frame[]>((done) => {
        const root = document.querySelector('media-container')!;
        const out: Frame[] = [];
        const begin = () => {
          const t0 = performance.now();
          const tick = () => {
            const line = getComputedStyle(document.querySelector('.deck-screen')!, '::before');
            const ig = document.querySelector('.deck-ignition')!;
            out.push({
              t: performance.now() - t0,
              line: Number(line.scale.split(' ')[0]) || 0,
              lineOpacity: Number(line.opacity),
              open: -new DOMMatrix(getComputedStyle(ig, '::before').transform).m42 / (ig.getBoundingClientRect().height / 2),
            });
            if (performance.now() - t0 < 1400) requestAnimationFrame(tick);
            else done(out);
          };
          tick();
        };
        if (root.hasAttribute('data-powered')) begin();
        else new MutationObserver((_, o) => root.hasAttribute('data-powered') && (o.disconnect(), begin())).observe(root, { attributes: true });
      })
  );
  await page.keyboard.press('Enter'); // keyboard activation
  await expect.poll(() => media(page).evaluate((el) => (el as HTMLMediaElement).paused)).toBe(false);
  const t0 = await time(page);
  const f = await frames;

  // 1. The ignition line reaches full width while the tube is still (almost) closed ...
  const lineFull = f.find((x) => x.line > 0.9 && x.lineOpacity > 0.8);
  expect(lineFull, 'full-width ignition line').toBeTruthy();
  expect(lineFull!.open).toBeLessThan(0.05);
  // 2. ... then the picture opens vertically out of it.
  expect(f.some((x) => x.t > lineFull!.t && x.open > 0.2 && x.open < 0.95), 'vertical expansion caught mid-way').toBe(true);

  const done = await monitorState(page);
  expect(done.lamp).not.toBe(LAMP_OFF);
  expect(done.igniteVisible).toBe(false); // no persistent overlay: clean picture
  expect(done.animations.every((a) => a.state === 'finished')).toBe(true);
  expect(Math.max(...done.animations.map((a) => a.end))).toBeLessThanOrEqual(1200); // brief: ~1s from Play
  expect(await time(page)).toBeGreaterThan(t0 + 0.5); // playback never waited for the effect
});

test('pause, resume and seek: the screen stays on, nothing replays', async ({ page }) => {
  test.skip(!isChromium(), 'needs real playback');
  await open(page, 896, 'clip.mp4'); // local media: the seek must not depend on network buffering
  await deck(page).getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(1600);
  const before = await monitorState(page);

  await deck(page).getByRole('button', { name: 'Pause', exact: true }).click();
  await page.waitForTimeout(300);
  await deck(page).getByRole('button', { name: 'Play', exact: true }).click();
  await media(page).evaluate((el) => ((el as HTMLMediaElement).currentTime = 30));
  await expect.poll(() => time(page)).toBeGreaterThan(30);
  await page.waitForTimeout(300);

  const after = await monitorState(page);
  expect(after.igniteVisible).toBe(false);
  expect(after.animations).toEqual(before.animations); // same finished animations, none restarted
});

test('reduced motion: power-on is an immediate cut to the picture', async ({ page }) => {
  test.skip(!isChromium(), 'needs real playback');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await deck(page).getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => media(page).evaluate((el) => (el as HTMLMediaElement).paused)).toBe(false);
  const s = await monitorState(page);
  expect(s.igniteVisible).toBe(false);
  expect(s.animations.filter((a) => a.state === 'running')).toEqual([]);
});

test('fullscreen: picture edge to edge, no bezel over it', async ({ page }) => {
  test.skip(!isChromium(), 'needs real playback + fullscreen');
  await open(page);
  await deck(page).getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(1600);
  await deck(page).getByRole('button', { name: 'Enter fullscreen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const c = document.querySelector('media-container')!.getBoundingClientRect();
    const s = document.querySelector('.deck-screen')!.getBoundingClientRect();
    return { dx: s.width - c.width, dy: s.height - c.height }; // window == whole player: no bezel over the picture
  });
  expect(Math.abs(r.dx)).toBeLessThan(1);
  expect(Math.abs(r.dy)).toBeLessThan(1);
  await deck(page).getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
});

for (const width of [320, 560, 896, 1280]) {
  test(`@layout chassis at ${width}px: 16:9 screen, picture = video, deck docked in the lower housing`, async ({ page }) => {
    await open(page, width);
    const r = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const c = box('media-container'), s = box('.deck-screen'), p = box('media-poster');
      const v = (document.querySelector('mux-video')!.shadowRoot!.querySelector('video') ?? document.querySelector('mux-video'))!.getBoundingClientRect();
      const modules = ['.deck-left', '.deck-core', '.deck-right'].map(box);
      return {
        inside: s.left >= c.left && s.right <= c.right && s.top >= c.top && s.bottom <= c.bottom,
        ratio: s.width / s.height,
        videoMatches: Math.max(...[v.left - s.left, v.top - s.top, v.width - s.width, v.height - s.height, p.left - s.left, p.width - s.width].map(Math.abs)),
        side: (s.left - c.left) / c.width,
        screenShare: (s.width * s.height) / (c.width * c.height),
        width: c.width, // actual size: phones cap the requested width
        docked: modules.every((m) => m.top >= s.bottom - 0.5 && m.bottom <= c.bottom && m.left >= c.left && m.right <= c.right),
      };
    });
    expect(r.inside).toBe(true);
    expect(r.ratio).toBeCloseTo(16 / 9, 1); // screen keeps the media ratio: the chassis grows, the picture is not cropped
    expect(r.videoMatches).toBeLessThan(1); // video and poster fill exactly the screen window
    expect(r.side).toBeGreaterThan(0.004); // a visible bezel ...
    expect(r.side).toBeLessThan(0.025); // ... that costs little width
    expect(r.screenShare).toBeGreaterThan(r.width < 480 ? 0.6 : 0.75); // the video stays the main surface
    expect(r.docked).toBe(true); // closed machine: the command center sits in the housing, clear of the picture
  });
}

// States C and D at desktop sizes: each module ends inside the recess cut for it, the instrument module rises
// out of its hatch, and nothing overlaps the picture except the instrument module.
for (const width of [720, 896, 1280]) {
  test(`@layout bays at ${width}px: every module deploys into its own recess (states Aâ€“D)`, async ({ page }) => {
    test.skip(test.info().project.name === 'mobile', 'phone viewport is narrower than these players');
    await open(page, width);
    const fit = () =>
      page.evaluate(() => {
        const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const within = (a: DOMRect, b: DOMRect) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5;
        const pairs = [['.deck-left', '.deck-bay-left'], ['.deck-right', '.deck-bay-right']] as const;
        const core = box('.deck-core'), bayCore = box('.deck-bay-core'), inst = box('#deck-instruments'), hatch = box('.deck-bay-upper');
        return {
          sides: pairs.map(([m, b]) => within(box(m), box(b))),
          sideFill: pairs.map(([m, b]) => box(b).width - box(m).width), // recess = module + lip
          coreHorizontal: core.left >= bayCore.left - 0.5 && core.right <= bayCore.right + 0.5,
          coreFill: bayCore.width - core.width,
          instCentred: Math.abs(inst.left + inst.width / 2 - (hatch.left + hatch.width / 2)),
          instOnHatch: Math.abs(inst.bottom - hatch.top),
          instWidthVsHatch: inst.width - hatch.width,
          instInside: within(inst, box('media-container')),
        };
      });
    const settle = () => page.waitForFunction(() => document.querySelector('media-deck')!.getAnimations({ subtree: true }).length === 0);

    // C â€” main deck expanded: side modules + core fill their bays exactly (lip only); module rises out of the hatch.
    await deck(page).getByRole('button', { name: 'Expand controls' }).click();
    await settle();
    const c = await fit();
    expect(c.sides).toEqual([true, true]);
    for (const f of c.sideFill) expect(f).toBeLessThan(6);
    expect(c.coreHorizontal).toBe(true);
    expect(c.coreFill).toBeLessThan(6);
    expect(c.instCentred).toBeLessThan(1);
    expect(c.instOnHatch).toBeLessThan(2);
    expect(Math.abs(c.instWidthVsHatch)).toBeLessThan(1); // the hatch is cut to the module that rises through it

    // D â€” fully expanded: VU + EQ unfold from the same mount, still balanced and inside the machine.
    await deck(page).getByRole('button', { name: 'Show audio meters' }).click();
    await settle();
    const d = await fit();
    expect(d.sides).toEqual([true, true]);
    expect(d.instCentred).toBeLessThan(1);
    expect(d.instOnHatch).toBeLessThan(2);
    expect(d.instInside).toBe(true);

    // Back to A: the compact deck closes into the core recess area of the tray.
    await deck(page).getByRole('button', { name: 'Collapse controls' }).click();
    await settle();
    const a = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const s = box('.deck-screen');
      return ['.deck-left', '.deck-core', '.deck-right'].every((m) => box(m).top >= s.bottom - 0.5);
    });
    expect(a).toBe(true);
  });
}

test('transitions: modules travel inside the tray (never over the picture) while unfolding and folding', async ({ page }) => {
  test.skip(test.info().project.name === 'mobile', 'phone viewport: stacked narrow layout');
  await open(page, 896);
  const sample = async () => {
    let worst = Infinity;
    for (let i = 0; i < 12; i++) {
      worst = Math.min(worst, await page.evaluate(() => {
        const s = document.querySelector('.deck-screen')!.getBoundingClientRect();
        return Math.min(...['.deck-left', '.deck-right'].map((m) => document.querySelector(m)!.getBoundingClientRect().top - s.bottom));
      }));
      await page.waitForTimeout(60);
    }
    return worst;
  };
  await deck(page).getByRole('button', { name: 'Expand controls' }).click();
  expect(await sample()).toBeGreaterThanOrEqual(-0.5);
  await deck(page).getByRole('button', { name: 'Collapse controls' }).click();
  expect(await sample()).toBeGreaterThanOrEqual(-0.5);
});
