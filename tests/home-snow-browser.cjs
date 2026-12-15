// Запуск: ADAM_TEST_URL указывает на локальный сайт; нужны Playwright и Edge.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const base = process.env.ADAM_TEST_URL;
assert(base && ['127.0.0.1', 'localhost'].includes(new URL(base).hostname));

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    for (const width of [320, 390, 600, 768, 1280]) {
      const touch = width < 600;
      const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: touch });
      const hero = page.locator('.home-hero');
      const snow = () => hero.evaluate(el => {
        const { animationName, animationIterationCount, pointerEvents, backgroundImage, width, height } =
          getComputedStyle(el, '::after');
        const art = el.querySelector('.home-hero-art').getBoundingClientRect();
        return {
          animationName, animationIterationCount, pointerEvents, backgroundImage,
          fitsArt: Math.abs(art.width - parseFloat(width)) < 1 && Math.abs(art.height - parseFloat(height)) < 1,
        };
      });
      const visit = async date => {
        await page.clock.setFixedTime(new Date(date));
        await page.goto(base);
        return snow();
      };

      assert.equal((await visit('2026-11-15')).backgroundImage, 'none');
      const image = page.waitForResponse(response => response.url().endsWith('/images/green/home-snow.svg'));
      const winter = await visit('2026-12-15');
      assert((await image).ok());
      assert(winter.fitsArt);
      assert.equal(winter.pointerEvents, 'none');
      assert.equal(winter.animationName, 'home-snowfall');
      assert.equal(winter.animationIterationCount, '1');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

      const start = hero.locator('.theme-button-primary');
      if (touch) await start.tap();
      else await start.press('Enter');
      await page.waitForURL(new URL('/exercises', base).href);
      assert.equal(await page.locator('.home-hero-winter').count(), 0);

      await page.emulateMedia({ reducedMotion: 'reduce' });
      for (const date of ['2027-01-15', '2027-02-15']) {
        const still = await visit(date);
        assert.equal(still.animationName, 'none');
        assert.equal(still.backgroundImage, winter.backgroundImage);
      }
      assert.equal((await visit('2027-03-15')).backgroundImage, 'none');
      await page.close();
    }
    console.log('Снежинки на главной: сезон, размер, анимация и навигация проверены.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
