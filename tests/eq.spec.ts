import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Five-band graphic EQ. Acoustic checks use a quiet 1 kHz stereo tone (tests/fixtures/tone-1k.mp4) and the
// post-EQ level meter, so they prove the filters really change the playback signal.
const fixture = (name: string) => `/@fs/${resolve('tests/fixtures', name).replaceAll(sep, '/')}`;
const deck = (page: Page) => page.locator('media-deck');
const cluster = (page: Page) => page.locator('media-deck-instruments');
const media = (page: Page) => page.locator('mux-video');
const slider = (page: Page, name: string) => page.getByRole('slider', { name });
const SLIDERS = ['Bass 60 Hz', 'Low mid 250 Hz', 'Mid 1 kHz', 'High mid 4 kHz', 'Treble 12 kHz'];
const flat = (page: Page) => page.getByRole('button', { name: 'FLAT' });
const gains = (page: Page) => cluster(page).evaluate((el) => (el as HTMLElement & { eqGains: number[] }).eqGains);
const level = (page: Page) =>
  cluster(page).evaluate((el) => (el as HTMLElement & { levels: { left: number } }).levels.left);
const time = (page: Page) => media(page).evaluate((el) => (el as HTMLMediaElement).currentTime);

async function open(page: Page, clip?: string) {
  await page.goto('/preview.html#width=1000');
  await expect(deck(page)).toHaveAttribute('data-deck', 'compact'); // the machine loads closed
  if (clip) await media(page).evaluate((el, src) => ((el as HTMLMediaElement).src = src), clip);
  await page.waitForFunction(() => (document.querySelector('mux-video') as HTMLMediaElement | null)?.readyState! >= 1);
  await deck(page).evaluate((el) => (el as HTMLElement & { setState(s: string): void }).setState('expanded'));
  await page.waitForFunction(() => document.body.offsetWidth >= 0 && document.querySelector('media-deck')!.getAnimations({ subtree: true }).length === 0); // flush style first (WebKit), then wait until unfolded
  await deck(page).evaluate((el) => el.setAttribute('idle-ms', '60000'));
}

async function playAndUnfold(page: Page) {
  await deck(page).getByRole('button', { name: 'Play', exact: true }).click(); // user gesture arms the tap
  await expect(cluster(page)).toHaveAttribute('data-signal', 'live');
  await page.locator('.deck-cluster-toggle').click();
  await expect(cluster(page)).toHaveAttribute('data-cluster', 'expanded');
}

/** Waits for the VU ballistics to settle, then averages a few readings. */
async function steadyLevel(page: Page) {
  await page.waitForTimeout(2200);
  let sum = 0;
  for (let i = 0; i < 5; i++) {
    sum += await level(page);
    await page.waitForTimeout(100);
  }
  return sum / 5;
}

test.beforeEach(() => {
  test.skip(test.info().project.name === 'mobile', 'the instrument cluster is hidden on small players');
});

test('five bands start flat, are labelled, and are disabled until processing is live', async ({ page }) => {
  await open(page, test.info().project.name === 'webkit' ? fixture('clip.mp4') : undefined);
  // Unfold without a user gesture (a click would itself arm the audio tap and enable the EQ).
  await cluster(page).evaluate((el) => (el as HTMLElement & { setState(s: string): void }).setState('expanded'));
  await page.waitForFunction(() => document.body.offsetWidth >= 0 && document.querySelector('media-deck')!.getAnimations({ subtree: true }).length === 0); // flush style first (WebKit), then wait until unfolded
  for (const name of SLIDERS) {
    await expect(slider(page, name)).toHaveValue('0');
    await expect(slider(page, name)).toHaveAttribute('aria-valuetext', '0 dB');
    await expect(slider(page, name)).toBeDisabled(); // no gesture yet: nothing is processing
  }
  await expect(flat(page)).toBeDisabled();
  await expect(page.locator('.deck-eq-status')).toHaveText('EQ standby: press play');
  expect(await gains(page)).toEqual([0, 0, 0, 0, 0]);
});

test.describe('with real playback (Chromium)', () => {
  test.beforeEach(() => {
    test.skip(test.info().project.name !== 'chromium', 'needs real media decoding + Web Audio');
  });

  test('each slider drives only its own band; player hotkeys do not steal slider keys', async ({ page }) => {
    await open(page, fixture('tone-1k.mp4'));
    await playAndUnfold(page);
    await expect(page.locator('.deck-eq-status')).toHaveText('EQ active');
    const volume = await media(page).evaluate((el) => (el as HTMLMediaElement).volume);

    for (const [i, name] of SLIDERS.entries()) {
      const before = await time(page);
      await slider(page, name).focus();
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowRight');
      const expected = [0, 0, 0, 0, 0];
      expected[i] = 3;
      await expect.poll(() => gains(page)).toEqual(expected);
      await expect(slider(page, name)).toHaveAttribute('aria-valuetext', '+3 dB');
      expect((await time(page)) - before).toBeLessThan(2); // no seek hotkey fired
      await page.keyboard.press('Home');
      await expect.poll(() => gains(page)).toEqual(expected.map((g) => (g ? -12 : 0)));
      await page.keyboard.press('End');
      await expect.poll(() => gains(page)).toEqual(expected.map((g) => (g ? 12 : 0)));
      await flat(page).click();
      await expect.poll(() => gains(page)).toEqual([0, 0, 0, 0, 0]);
    }
    expect(await media(page).evaluate((el) => (el as HTMLMediaElement).volume)).toBe(volume); // no volume hotkey
  });

  test('FLAT resets every band, by pointer and by keyboard', async ({ page }) => {
    await open(page, fixture('tone-1k.mp4'));
    await playAndUnfold(page);
    for (const name of SLIDERS) await slider(page, name).fill('5');
    await expect.poll(() => gains(page)).toEqual([5, 5, 5, 5, 5]);
    await flat(page).click();
    await expect.poll(() => gains(page)).toEqual([0, 0, 0, 0, 0]);
    for (const name of SLIDERS) await expect(slider(page, name)).toHaveValue('0');

    await slider(page, 'Treble 12 kHz').fill('-7');
    await flat(page).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => gains(page)).toEqual([0, 0, 0, 0, 0]);
  });

  test('the EQ audibly changes the signal: Mid boosts a 1 kHz tone, other bands leave it alone', async ({ page }) => {
    await open(page, fixture('tone-1k.mp4'));
    await playAndUnfold(page);
    const flatLevel = await steadyLevel(page);
    expect(flatLevel).toBeGreaterThan(0.3);
    expect(flatLevel).toBeLessThan(0.75); // headroom so a +12 dB boost cannot clip the meter

    await slider(page, 'Mid 1 kHz').fill('12');
    const boosted = await steadyLevel(page);
    expect(boosted - flatLevel).toBeGreaterThan(0.18); // ~+12 dB = +0.25 on the 48 dB meter scale

    await slider(page, 'Mid 1 kHz').fill('-12');
    const cut = await steadyLevel(page);
    expect(flatLevel - cut).toBeGreaterThan(0.18);

    await flat(page).click();
    expect(Math.abs((await steadyLevel(page)) - flatLevel)).toBeLessThan(0.04); // back to flat

    for (const name of ['Bass 60 Hz', 'Treble 12 kHz']) {
      await slider(page, name).fill('12');
      expect(Math.abs((await steadyLevel(page)) - flatLevel), `${name} must not move a 1 kHz tone`).toBeLessThan(0.05);
      await flat(page).click();
    }
  });

  test('volume, mute, pause/resume and seeking still work through the EQ', async ({ page }) => {
    await open(page, fixture('tone-1k.mp4'));
    await playAndUnfold(page);
    await slider(page, 'Mid 1 kHz').fill('6');
    const base = await steadyLevel(page);

    // Element volume still applies to what is heard (and measured) after rerouting through Web Audio.
    await media(page).evaluate((el) => ((el as HTMLMediaElement).volume = 0.25));
    const quieter = await steadyLevel(page);
    expect(base - quieter).toBeGreaterThan(0.18); // 0.25 â‰ˆ -12 dB
    await media(page).evaluate((el) => ((el as HTMLMediaElement).volume = 1));

    await deck(page).getByRole('button', { name: 'Mute', exact: true }).click();
    await expect.poll(() => level(page), { timeout: 3000 }).toBe(0);
    await deck(page).getByRole('button', { name: 'Unmute', exact: true }).click();

    await deck(page).getByRole('button', { name: 'Pause', exact: true }).click();
    await expect.poll(() => level(page), { timeout: 3000 }).toBe(0);
    await deck(page).getByRole('button', { name: 'Play', exact: true }).click();
    expect(Math.abs((await steadyLevel(page)) - base)).toBeLessThan(0.05); // EQ survives pause/resume
    expect(await gains(page)).toEqual([0, 0, 6, 0, 0]);

    await media(page).evaluate((el) => ((el as HTMLMediaElement).currentTime = 25));
    await expect.poll(() => time(page)).toBeGreaterThan(25);
    expect(Math.abs((await steadyLevel(page)) - base)).toBeLessThan(0.05); // and seeking
  });

  test('using the EQ keeps the deck from auto-collapsing', async ({ page }) => {
    await open(page, fixture('tone-1k.mp4'));
    await playAndUnfold(page);
    await deck(page).evaluate((el) => el.setAttribute('idle-ms', '1500'));
    await slider(page, 'Bass 60 Hz').focus();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(900);
    }
    await expect(deck(page)).toHaveAttribute('data-deck', 'expanded');
    await expect(cluster(page)).toHaveAttribute('data-cluster', 'expanded');
  });

  test('unsafe source: EQ disabled with a reason, no tap attached, playback continues', async ({ page }) => {
    const body = readFileSync(resolve('tests/fixtures/tone-1k.mp4'));
    await page.route('http://media.invalid/**', (route) =>
      route.fulfill({ status: 200, body, headers: { 'content-type': 'video/mp4' } })
    );
    await page.goto('/preview.html#width=1000');
    await media(page).evaluate((el) => {
      el.removeAttribute('crossorigin');
      (el as HTMLMediaElement).src = 'http://media.invalid/tone-1k.mp4';
    });
    await page.waitForFunction(() => (document.querySelector('mux-video') as HTMLMediaElement).readyState >= 1);
    await deck(page).getByRole('button', { name: 'Play', exact: true }).click();
    await expect(cluster(page)).toHaveAttribute('data-signal', 'unavailable');
    await deck(page).getByRole('button', { name: 'Expand controls' }).click(); // the machine loads closed
    await page.locator('.deck-cluster-toggle').click();
    for (const name of SLIDERS) await expect(slider(page, name)).toBeDisabled();
    await expect(flat(page)).toBeDisabled();
    await expect(page.locator('.deck-eq-status')).toHaveText('EQ unavailable for this source');
    const t = await time(page);
    await expect.poll(() => time(page)).toBeGreaterThan(t);
  });

  test('EQ panel stays contained and clear of the playback controls', async ({ page }) => {
    await open(page, fixture('tone-1k.mp4'));
    await playAndUnfold(page);
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const player = box('media-container'), eq = box('media-deck-instruments');
      const hits = ['.deck-left', '.deck-core', '.deck-right'].filter((s) => {
        const m = box(s);
        return Math.min(eq.right, m.right) > Math.max(eq.left, m.left) && Math.min(eq.bottom, m.bottom) - Math.max(eq.top, m.top) > 1;
      });
      const sliders = [...document.querySelectorAll('.deck-eq-slider')].map((s) => s.getBoundingClientRect());
      return {
        inside: eq.left >= player.left && eq.right <= player.right && eq.top >= player.top,
        heightShare: eq.height / player.height,
        overlaps: hits,
        sliderHeights: sliders.map((s) => Math.round(s.height)),
        sliderGapsOk: sliders.every((s, i) => i === 0 || s.left >= sliders[i - 1].right),
      };
    });
    expect(r.inside).toBe(true);
    expect(r.overlaps).toEqual([]);
    expect(r.heightShare).toBeLessThan(0.17);
    expect(Math.min(...r.sliderHeights)).toBeGreaterThanOrEqual(24); // usable travel
    expect(r.sliderGapsOk).toBe(true);
  });
});
