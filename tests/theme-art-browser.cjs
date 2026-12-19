// ADAM_TEST_URL=http://127.0.0.1:порт node tests/theme-art-browser.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = process.env.ADAM_TEST_URL;
assert(base && ['127.0.0.1', 'localhost'].includes(new URL(base).hostname));

// Solid CSS foreground vs. the actual watercolour under the letters. Compare
// two paints to exclude empty line space, not the anti-aliased edges of glyphs.
async function descriptionContrast(page) {
  const copy = page.locator('.home-hero .hero-copy > p');
  const normal = await copy.screenshot();
  const background = await copy.screenshot({
    style: '.home-hero .hero-copy > p { -webkit-text-fill-color: transparent !important; }'
  });
  return copy.evaluate(async (el, images) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const pixels = async png => {
      const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    const light = (rgba, index) => {
      const linear = channel => {
        const c = rgba[index + channel] / 255;
        return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
      };
      return .2126 * linear(0) + .7152 * linear(1) + .0722 * linear(2);
    };
    const painted = await pixels(images[0]);
    const paper = await pixels(images[1]);
    ctx.fillStyle = getComputedStyle(el).color;
    ctx.fillRect(0, 0, 1, 1);
    const ink = light(ctx.getImageData(0, 0, 1, 1).data, 0);
    let minimum = Infinity;
    for (let i = 0; i < paper.length; i += 4) {
      if ([0, 1, 2].every(c => Math.abs(painted[i + c] - paper[i + c]) < 25)) continue;
      const under = light(paper, i);
      minimum = Math.min(minimum, (Math.max(ink, under) + .05) / (Math.min(ink, under) + .05));
    }
    return minimum;
  }, [normal.toString('base64'), background.toString('base64')]);
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'msedge' });
  try {
    let count = 0;
    let minimumContrast = Infinity;
    for (const width of [320, 380, 390, 599, 600, 650, 700, 701, 768, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 844 },
        deviceScaleFactor: width === 390 ? 2 : 1, hasTouch: width < 600, reducedMotion: 'reduce' });
      await page.clock.setFixedTime(new Date('2026-12-15T12:00:00Z'));
      const requests = [];
      page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (/\/home-hero\/|kurt-tag-watercolor|\/green\/hero\.png/.test(path)) requests.push(path);
      });
      for (const palette of ['green', 'blue', 'terracotta']) {
        for (const mode of ['light', 'dark']) {
          requests.length = 0;
          await page.goto(base + '/settings/appearance');
          await page.locator('input[name="palette"][value="' + palette + '"]').check();
          await page.locator('input[name="mode"][value="' + mode + '"]').check();
          await page.goto(base);
          const key = palette + '/' + mode + ' ' + width;
          assert.equal(await page.locator('html').getAttribute('data-palette'), palette, key);
          assert.equal(await page.locator('html').getAttribute('data-mode'), mode, key);
          await page.evaluate(() => document.fonts.ready);
          const art = await page.locator('.home-hero-art').evaluate(async img => {
            await img.decode();
            return { src: new URL(img.currentSrc).pathname, priority: img.fetchPriority,
              blend: getComputedStyle(img).mixBlendMode, alt: img.getAttribute('alt') };
          });
          const size = width >= 600 && width <= 700 ? 880 : 440;
          const winter = palette === 'blue' && mode === 'light' ? '' : 'winter-';
          const src = `/images/home-hero/${winter}${palette}-${mode}-${size}.webp`;
          assert.deepEqual(art, { src, priority: 'high', blend: 'normal', alt: '' }, key);
          assert.deepEqual(requests, [src], key + ': only one painting should be requested');
          const minimum = await descriptionContrast(page);
          assert(Number.isFinite(minimum) && minimum >= 4.5, key + ': contrast ' + minimum);
          minimumContrast = Math.min(minimumContrast, minimum);
          if (width < 600) {
            assert(await page.locator('.home-formats .format-icon').evaluateAll(icons =>
              icons.length > 0 && icons.every(el => getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)')),
            key + ': the compact icon background must not cover the title');
          }
          count++;
        }
      }
      await page.close();
    }

    // The already-open home page must follow changes in another tab, too.
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
    const home = await context.newPage();
    await home.clock.setFixedTime(new Date('2026-07-15T12:00:00Z'));
    const settings = await context.newPage();
    await home.goto(base);
    await settings.goto(base + '/settings/appearance');
    await settings.locator('input[value="blue"]').check();
    await settings.locator('input[value="dark"]').check();
    const checkNight = async () => {
      await home.waitForFunction(() => document.querySelector('.home-hero-art')?.currentSrc
        .endsWith('/images/home-hero/blue-dark-880.webp'));
      await home.locator('.home-hero-art').evaluate(img => img.decode());
    };
    await checkNight();
    await home.reload();
    await checkNight();
    await context.close();

    const noScript = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    await noScript.goto(base);
    assert.equal(await noScript.locator('.home-hero-art').evaluate(async img => {
      await img.decode();
      return new URL(img.currentSrc).pathname;
    }), '/images/home-hero/green-light-440.webp');
    await noScript.close();
    console.log(`Theme art: ${count} real settings, minimum contrast ${minimumContrast.toFixed(2)}:1, cross-tab, reload, no JS.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
