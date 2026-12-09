import { resolve, sep } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Runs against the real workbench player (Video.js v10). Chromium/mobile play the Mux HLS stream (needs network).
// Playwright's Windows WebKit has no MSE or native HLS, so it plays a local H.264 clip instead (tests/fixtures).
const IDLE = 1500;
const fixture = (name: string) => `/@fs/${resolve('tests/fixtures', name).replaceAll(sep, '/')}`;

// Loads the player (closed: compact) and, unless asked not to, opens the full console like most tests need.
async function open(page: Page, width = 800, clip?: string, expand = true) {
  await page.goto(`/preview.html#width=${width}`);
  await expect(page.locator('media-deck')).toHaveAttribute('data-deck', 'compact');
  const local = clip ?? (test.info().project.name === 'webkit' ? 'clip.mp4' : undefined);
  if (local) await page.locator('mux-video').evaluate((el, src) => ((el as HTMLMediaElement).src = src), fixture(local));
  await page.waitForFunction(() => (document.querySelector('mux-video') as HTMLMediaElement | null)?.readyState! >= 1);
  // Swap the source before waiting on anything: WebKit's HLS error would otherwise open the error dialog.
  if (expand) await page.locator('media-deck').evaluate((el) => (el as HTMLElement & { setState(s: string): void }).setState('expanded'));
  await page.waitForFunction(() => document.body.offsetWidth >= 0 && document.querySelector('media-deck')!.getAnimations({ subtree: true }).length === 0); // flush style first (WebKit), then wait until unfolded
  await page.locator('media-deck').evaluate((el, ms) => el.setAttribute('idle-ms', String(ms)), IDLE);
}

const media = (page: Page) => page.locator('mux-video');
const prop = <T>(page: Page, name: string) =>
  media(page).evaluate((el, n) => (el as unknown as Record<string, T>)[n], name);
const deck = (page: Page) => page.locator('media-deck');
const btn = (page: Page, name: string | RegExp) => page.locator('media-deck').getByRole('button', { name, exact: true });

async function play(page: Page) {
  await btn(page, 'Play').click();
  await expect.poll(() => prop<boolean>(page, 'paused')).toBe(false);
  await page.mouse.move(2, 2); // Park the pointer outside the player so hover isn't a hold.
}

const REQUIRED = ['Play', 'Mute', 'Enter fullscreen'];

test('loads closed (compact) and paused with every required control; opens to the full console', async ({ page }) => {
  await open(page, 800, undefined, false);
  expect(await prop(page, 'paused')).toBe(true);
  for (const name of [...REQUIRED, 'Expand controls']) await expect(btn(page, name)).toBeVisible();
  await expect(btn(page, 'Seek backward 10 seconds')).toBeHidden();
  await expect(deck(page).getByRole('slider', { name: 'Seek' })).toBeVisible();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(IDLE * 2);
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact'); // stays closed until asked

  await btn(page, 'Expand controls').click();
  for (const name of [...REQUIRED, 'Collapse controls', 'Seek backward 10 seconds', 'Seek forward 10 seconds'])
    await expect(btn(page, name)).toBeVisible();
  await expect(deck(page).getByRole('slider', { name: 'Seek' })).toBeVisible();
  await expect(deck(page).locator('.deck-time')).toHaveText(/\d+:\d\d\s*\/\s*\d+:\d\d/);
});

test('play and pause', async ({ page }) => {
  test.skip(test.info().project.name === 'webkit', 'Playwright Windows WebKit has no working media backend: currentTime never advances. Verify in real Safari.');
  await open(page);
  await play(page);
  const t = await prop<number>(page, 'currentTime');
  await expect.poll(() => prop<number>(page, 'currentTime')).toBeGreaterThan(t);
  await btn(page, 'Pause').click();
  await expect.poll(() => prop<boolean>(page, 'paused')).toBe(true);
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');
});

test('seek bar, rewind and fast-forward', async ({ page }) => {
  test.skip(test.info().project.name === 'webkit', 'Playwright Windows WebKit has no working media backend: seeks stall. Verify in real Safari.');
  await open(page);
  const slider = deck(page).getByRole('slider', { name: 'Seek' });
  await expect.poll(() => slider.evaluate((el) => Number(el.getAttribute('aria-valuemax')))).toBeGreaterThan(0);
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => prop<number>(page, 'currentTime')).toBeGreaterThanOrEqual(1.9); // 1s per arrow step

  await media(page).evaluate((el) => ((el as HTMLMediaElement).currentTime = 30));
  await expect.poll(() => prop<number>(page, 'currentTime')).toBeCloseTo(30, 0);
  await btn(page, 'Seek forward 10 seconds').click();
  await expect.poll(() => prop<number>(page, 'currentTime')).toBeCloseTo(40, 0);
  await btn(page, 'Seek backward 10 seconds').click();
  await expect.poll(() => prop<number>(page, 'currentTime')).toBeCloseTo(30, 0);
});

test('mute and volume slider', async ({ page }) => {
  await open(page);
  await btn(page, 'Mute').click();
  await expect.poll(() => prop<boolean>(page, 'muted')).toBe(true);
  await btn(page, 'Unmute').click();
  await expect.poll(() => prop<boolean>(page, 'muted')).toBe(false);

  await btn(page, 'Mute').hover();
  const volume = page.getByRole('slider', { name: /volume/i });
  await expect(volume).toBeVisible();
  await volume.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => prop<number>(page, 'volume')).toBeLessThan(1);
});

test('fullscreen enter and exit', async ({ page, browserName }) => {
  await open(page);
  await btn(page, 'Enter fullscreen').click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement), {
    message: `fullscreen in ${browserName}`,
  }).toBe(true);
  await btn(page, 'Exit fullscreen').click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
});

test('expand / collapse toggle', async ({ page }) => {
  await open(page);
  const toggle = btn(page, 'Collapse controls');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact');
  await expect(btn(page, 'Expand controls')).toHaveAttribute('aria-expanded', 'false');
  await expect(btn(page, 'Seek backward 10 seconds')).toBeHidden();
  // Required controls stay in compact.
  for (const name of REQUIRED) await expect(btn(page, name)).toBeVisible();
  await expect(deck(page).getByRole('slider', { name: 'Seek' })).toBeVisible();
  await expect(deck(page).locator('.deck-time')).toBeVisible();

  await btn(page, 'Expand controls').click();
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');
  await expect(btn(page, 'Seek backward 10 seconds')).toBeVisible();
});

test('auto-collapse: never while paused, after idle while playing', async ({ page }) => {
  await open(page);
  await page.mouse.move(2, 2);
  await page.waitForTimeout(IDLE * 2);
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');

  await play(page);
  await page.locator('media-container').press('Shift'); // known start: play()'s polling eats into the window (WebKit)
  await page.waitForTimeout(IDLE * 0.5);
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded'); // Not early.
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact', { timeout: IDLE * 3 });

  // Pausing re-expands.
  await page.keyboard.press('k');
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');
});

test('activity resets the idle countdown', async ({ page }) => {
  await open(page);
  await play(page);
  // Start from a known activity: play()'s own polling eats into the first window (tight in WebKit).
  await page.locator('media-container').press('Shift');
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(IDLE * 0.6);
    await page.locator('media-container').press('Shift'); // keyboard-only activity, no pointer movement
  }
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact', { timeout: IDLE * 3 });
});

test('hold: keyboard focus inside the deck', async ({ page }) => {
  await open(page);
  await deck(page).evaluate((el) => el.setAttribute('idle-ms', '60000')); // don't race the focus (slow in WebKit)
  await play(page);
  await btn(page, 'Mute').focus(); // programmatic focus after keyboard use counts as focus-visible
  await deck(page).evaluate((el, ms) => el.setAttribute('idle-ms', String(ms)), IDLE);
  await page.keyboard.press('Shift'); // re-arms with the short timeout
  await expect(btn(page, 'Mute')).toBeFocused();
  await page.waitForTimeout(IDLE * 3);
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');

  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact', { timeout: IDLE * 3 });
});

test('hold: open settings menu; Escape exits it', async ({ page }) => {
  await open(page);
  await deck(page).evaluate((el) => el.setAttribute('idle-ms', '60000')); // don't race the click (slow in WebKit)
  await play(page);
  await btn(page, 'Settings').click();
  const menu = page.locator('media-menu.media-menu-popup');
  await expect(menu).toHaveAttribute('data-open', '');
  await deck(page).evaluate((el, ms) => el.setAttribute('idle-ms', String(ms)), IDLE);
  await page.mouse.move(2, 2); // the Escape keypress below re-arms with the short timeout
  await page.waitForTimeout(IDLE * 3);
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');

  await page.keyboard.press('Escape');
  await expect(menu).not.toHaveAttribute('data-open', '');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact', { timeout: IDLE * 3 });
});

test('hold: dragging the seek bar', async ({ page }) => {
  await open(page);
  await play(page);
  const box = (await deck(page).getByRole('slider', { name: 'Seek' }).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, { steps: 4 });
  await page.waitForTimeout(IDLE * 3);
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');
  await page.mouse.up();
  await page.mouse.move(2, 2);
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact', { timeout: IDLE * 3 });
});

test('hold: volume popover open', async ({ page }) => {
  await open(page);
  await deck(page).evaluate((el) => el.setAttribute('idle-ms', '60000')); // don't race the hover (slow in WebKit)
  await play(page);
  await btn(page, 'Mute').hover();
  await expect(page.locator('media-volume-popover')).toHaveAttribute('data-open', '');
  await deck(page).evaluate((el, ms) => el.setAttribute('idle-ms', String(ms)), IDLE);
  const box = (await btn(page, 'Mute').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2); // re-arm with the short timeout
  await page.waitForTimeout(IDLE * 3);
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');
});

test('compact: built into the chassis, it stays visible and operable at rest; fullscreen it hides when idle', async ({ page }) => {
  await open(page);
  await play(page);
  await btn(page, 'Collapse controls').click();
  await page.mouse.move(2, 2);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.waitForTimeout(3500); // past Video.js's own 2s controls idle
  expect(await deck(page).evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  await btn(page, 'Mute').click(); // still operable at rest
  await expect.poll(() => prop<boolean>(page, 'muted')).toBe(true);

  test.skip(test.info().project.name !== 'chromium', 'fullscreen idle checked in Chromium');
  await btn(page, 'Enter fullscreen').click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await page.mouse.move(2, 2);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect.poll(() => deck(page).evaluate((el) => getComputedStyle(el).opacity), { timeout: 6000 }).toBe('0');
  const player = (await page.locator('media-container').boundingBox())!;
  await page.mouse.move(player.x + player.width / 2, player.y + player.height / 2, { steps: 5 });
  await expect.poll(() => deck(page).evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  expect(await prop(page, 'paused')).toBe(false);
  await page.evaluate(() => document.exitFullscreen());
});

test('keyboard: toggle and controls operable in both states', async ({ page }) => {
  await open(page);
  const toggle = deck(page).locator('.deck-toggle');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact');
  await expect(toggle).toBeFocused(); // focus not lost on collapse
  await page.keyboard.press('Space');
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');

  // Tab order walks the deck in visual order; hidden expanded-only controls are skipped when compact.
  await page.keyboard.press('Enter');
  await btn(page, 'Play').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => prop<boolean>(page, 'paused')).toBe(false);
  // Compact: folded fast-forward is skipped; next stop is the core's toggle, then the seek bar.
  await page.keyboard.press('Tab');
  await expect(deck(page).locator('.deck-toggle')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(deck(page).getByRole('slider', { name: 'Seek' })).toBeFocused();
});

test('collapse moves focus to the toggle if the focused control disappears', async ({ page }) => {
  await open(page);
  await btn(page, 'Seek forward 10 seconds').focus();
  await deck(page).evaluate((el) => (el as HTMLElement & { setState(s: string): void }).setState('compact'));
  await expect(deck(page).locator('.deck-toggle')).toBeFocused();
});

test('transformation runs, and is immediate with reduced motion', async ({ page }) => {
  await open(page);
  const running = () => deck(page).evaluate((el) => el.getAnimations({ subtree: true }).length);
  await btn(page, 'Collapse controls').click();
  expect(await running()).toBeGreaterThan(0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(1500);
  await btn(page, 'Expand controls').click();
  expect(await running()).toBe(0);
  await expect(btn(page, 'Seek backward 10 seconds')).toBeVisible();
});

test('unfold is staged core -> left -> right -> centre, and collapse reverses it', async ({ page }) => {
  await open(page);
  // Each module's transition delay, in ms, for the state it is heading to.
  const delays = () =>
    page.evaluate(() =>
      Object.fromEntries(
        (
          [
            ['core-accent', '.deck-toggle-icon', 'transform'],
            ['left', '.deck-left', 'margin'],
            ['right', '.deck-right', 'margin'],
            ['core', '.deck-core', 'translate'],
          ] as const
        ).map(([k, selector, property]) => {
          const style = getComputedStyle(document.querySelector(selector)!);
          const i = style.transitionProperty.split(',').map((p) => p.trim()).indexOf(property);
          const v = style.transitionDelay.split(',')[i].trim();
          return [k, parseFloat(v) * (v.endsWith('ms') ? 1 : 1000)];
        })
      )
    );
  await btn(page, 'Collapse controls').click();
  const collapse = await delays();
  expect(collapse.core).toBeLessThan(collapse.right);
  expect(collapse.right).toBeLessThan(collapse.left);
  expect(collapse.left).toBeLessThan(collapse['core-accent']);

  await btn(page, 'Expand controls').click();
  const expand = await delays();
  expect(expand['core-accent']).toBeLessThan(expand.left);
  expect(expand.left).toBeLessThan(expand.right);
  expect(expand.right).toBeLessThan(expand.core);
});

test('compact is one centred core; expanded opens symmetric modules around it', async ({ page }) => {
  await open(page);
  const geometry = () =>
    page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const player = r('media-container'), core = r('.deck-core'), left = r('.deck-left'), right = r('.deck-right');
      return {
        coreOffset: Math.abs(core.left + core.width / 2 - (player.left + player.width / 2)),
        leftSeam: core.left - left.right,
        rightSeam: right.left - core.right,
        width: right.right - left.left,
      };
    });
  const expanded = await geometry();
  await btn(page, 'Collapse controls').click();
  await page.waitForTimeout(1200);
  const compact = await geometry();

  expect(compact.coreOffset).toBeLessThan(2); // core stays centred
  expect(expanded.coreOffset).toBeLessThan(2);
  expect(Math.abs(compact.leftSeam)).toBeLessThan(1); // modules fused into one chassis
  expect(Math.abs(compact.rightSeam)).toBeLessThan(1);
  expect(expanded.leftSeam).toBeGreaterThan(4); // seams open
  expect(expanded.rightSeam).toBeGreaterThan(4);
  expect(compact.width).toBeLessThan(expanded.width * 0.75); // small core vs. console
});

test('transformation does not interrupt playback', async ({ page }) => {
  test.skip(test.info().project.name === 'webkit', 'Playwright Windows WebKit has no working media backend: currentTime never advances. Verify in real Safari.');
  await open(page);
  await play(page);
  for (let i = 0; i < 4; i++) {
    await deck(page).locator('.deck-toggle').click();
    await page.waitForTimeout(150); // toggle mid-animation too
  }
  const t = await prop<number>(page, 'currentTime');
  await expect.poll(() => prop<number>(page, 'currentTime')).toBeGreaterThan(t);
  expect(await prop(page, 'paused')).toBe(false);
});

test('@touch tap operates toggle and play', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch project only');
  await open(page, 360);
  await btn(page, 'Collapse controls').tap();
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact');
  await btn(page, 'Expand controls').tap();
  await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');
  await btn(page, 'Play').tap();
  await expect.poll(() => prop<boolean>(page, 'paused')).toBe(false);
  // Touch targets: every deck button >= 44px when the pointer is coarse.
  const sizes = await deck(page).locator('.media-button:visible').evaluateAll((els) =>
    els.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height))
  );
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
});

for (const width of [320, 480, 800, 1280]) {
  test(`@layout ${width}px: controls fit inside the player without overlapping`, async ({ page }) => {
    await open(page, width);
    for (const state of ['expanded', 'compact']) {
      await deck(page).evaluate((el, s) => (el as HTMLElement & { setState(s: string): void }).setState(s), state);
      await page.waitForTimeout(1200); // staged transition: 3 steps + travel
      const result = await page.evaluate(() => {
        const player = document.querySelector('media-container')!.getBoundingClientRect();
        const boxes = [...document.querySelectorAll('media-deck .media-button, media-deck [role="slider"], media-deck .deck-time')]
          .filter((e) => (e as HTMLElement).checkVisibility({ visibilityProperty: true }))
          .map((e) => e.getBoundingClientRect());
        const outside = boxes.filter(
          (b) => b.left < player.left - 0.5 || b.right > player.right + 0.5 || b.top < player.top - 0.5 || b.bottom > player.bottom + 0.5
        ).length;
        let overlaps = 0;
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i], b = boxes[j];
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps++;
          }
        return { count: boxes.length, outside, overlaps };
      });
      expect(result, `${state} at ${width}px`).toMatchObject({ outside: 0, overlaps: 0 });
      expect(result.count).toBeGreaterThanOrEqual(5);
    }
  });
}

// Measured, not assumed: brightest icon pixel vs the deck background, over solid white and solid black video.
for (const clip of ['white.mp4', 'black.mp4']) {
  test(`contrast: deck controls readable over ${clip.replace('.mp4', '')} video`, async ({ page }) => {
    test.skip(test.info().project.name === 'mobile', 'desktop only');
    await open(page, 800, clip);
    await page.waitForFunction(() => (document.querySelector('mux-video') as HTMLMediaElement).readyState >= 2);
    await page.locator('media-poster').evaluate((el) => ((el as HTMLElement).style.display = 'none'));
    // Power the monitor on so the deck is measured over the footage, not over the dark tube.
    // (Playwright's Windows WebKit cannot play media, so there the measurement is over the dark tube.)
    await deck(page).getByRole('button', { name: 'Play', exact: true }).click();
    await page.waitForTimeout(2200);
    await deck(page).getByRole('button', { name: /^(Pause|Play)$/ }).click();
    await page.mouse.move(2, 2);
    await page.waitForTimeout(300);
    for (const state of ['expanded', 'compact']) {
      await deck(page).evaluate((el, s) => (el as HTMLElement & { setState(s: string): void }).setState(s), state);
      await page.waitForTimeout(1200);
      await page.mouse.move(2, 2);
      for (const module of ['.deck-left', '.deck-core', '.deck-right']) {
      const shot = await deck(page).locator(module).screenshot({ animations: 'disabled' });
      const ratio = await page.evaluate(async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, img.width, img.height).data;
        const lum: number[] = [];
        const ch = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        for (let i = 0; i < d.length; i += 4) lum.push(0.2126 * ch(d[i]) + 0.7152 * ch(d[i + 1]) + 0.0722 * ch(d[i + 2]));
        lum.sort((a, b) => a - b);
        const background = lum[Math.floor(lum.length / 2)]; // median = surface
        const icon = lum[Math.floor(lum.length * 0.995)]; // near-brightest = white glyphs
        return (icon + 0.05) / (background + 0.05);
      }, shot.toString('base64'));
      expect(ratio, `${module} ${state} over ${clip}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
}
