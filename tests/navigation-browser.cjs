// Read-only regression for mobile overlays, detached SVG click targets and desktop navigation.
// Run with ADAM_TEST_URL pointing to a local preview, Playwright and Edge installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.ADAM_TEST_URL;
assert(base && ['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Set ADAM_TEST_URL to a local preview.');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  let checks = 0;
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const width of [360, 478, 599]) {
      await page.setViewportSize({ width, height: 668 });
      await page.goto(base);
      assert(await page.locator('.site-header').isHidden());
      assert(await page.locator('.mobile-menu-toggle').isHidden());
      assert(await page.locator('#main-navigation').isHidden());
      assert(await page.locator('.mobile-bottom-nav').isVisible());
      assert.deepEqual(await page.locator('.mobile-bottom-nav a span').allTextContents(), ['Главная', 'Курсы', 'Профиль']);
      assert.equal(await page.locator('.mobile-bottom-nav [aria-current="page"]').getAttribute('href'), '/');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      checks += 6;
      for (const [route, activeHref, currentPage] of [['/exercises', '/', false], ['/courses', '/courses', true], ['/audio-puzzles', '/', false], ['/translate', '/', false], ['/dialogs', '/', false], ['/matching', '/', false], ['/picture', '/', false], ['/vocabulary', '/profile', false], ['/word-practice', '/profile', false], ['/game', '/', false], ['/reading', '/', false], ['/account/login', '/profile', false]]) {
        await page.goto(base + route);
        assert.equal(await page.locator('.mobile-bottom-nav .is-current').getAttribute('href'), activeHref);
        assert.equal(await page.locator('.mobile-bottom-nav [aria-current="page"]').count(), currentPage ? 1 : 0);
        checks += 2;
      }
      await page.goto(base);
      for (const route of ['/games/crosswords', '/games/wordle', '/games/word-connect']) {
        const card = page.locator(`#games a[href="${route}"]`);
        assert.equal(await card.count(), 1);
        await card.focus(); await page.keyboard.press('Enter');
        await page.waitForURL(base + route);
        assert.deepEqual(await page.locator('.mobile-bottom-nav a span').allTextContents(), ['Главная', 'Курсы', 'Профиль']);
        assert.equal(await page.locator('.mobile-bottom-nav .is-current').getAttribute('href'), '/');
        assert.equal(await page.locator('.mobile-bottom-nav [aria-current="page"]').count(), 0);
        const back = page.locator('#main-content .feature-shell .back-link[href="/games"]:visible');
        assert(await back.isVisible());
        await back.focus(); await page.keyboard.press('Enter');
        await page.waitForURL(base + '/games');
        assert(await page.locator('#games-catalog').isVisible());
        assert.equal(await page.locator('#games-catalog .format-card').count(), 4);
        assert.equal(await page.locator('#games-catalog a[href="/game"]').count(), 1);
        await page.goto(base);
        checks += 6;
      }
    }
    for (const width of [600, 768, 1023]) {
      await page.setViewportSize({ width, height: 668 });
      await page.goto(base);
      assert(await page.locator('.site-header').isVisible());
      assert.deepEqual(await page.locator('.mobile-bottom-nav a span').allTextContents(), ['Главная', 'Курсы', 'Профиль']);
      assert.equal(await page.locator('#main-navigation a[href="/Home/Privacy"], #main-navigation a[href="/Home/Illustrations"]').count(), 0);
      checks += 3;
      const toggle = page.locator('.mobile-menu-toggle');
      // Click the SVG itself: its paths are replaced while the event is still bubbling.
      await toggle.locator('svg').click();
      assert(await page.locator('.mobile-bottom-nav').isHidden());
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      assert(await page.locator('#main-content').evaluate(element => element.inert));
      assert(await page.locator('#main-navigation').isVisible());
      const headerBottom = await page.locator('.site-header').evaluate(element => element.getBoundingClientRect().bottom);
      const menuTop = await page.locator('#main-navigation').evaluate(element => element.getBoundingClientRect().top);
      assert(Math.abs(menuTop - headerBottom - 12) < 1, 'Tablet menu has a 12px gap below the actual header.');
      const headings = await page.locator('.tablet-nav-title').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top));
      assert(Math.abs(headings[0] - headings[1]) < 1, 'Mobile section headings share the same top edge.');
      assert.deepEqual(await page.locator('.tablet-nav-title span').allTextContents(), ['Курсы', 'Задания', 'Игры', 'Чтение']);
      assert.equal(await page.locator('.tablet-nav-group[aria-label="Игры"] a[href="/game"]').count(), 1);
      assert.equal(await page.locator('.tablet-nav-group[aria-label="Игры"] a[href="/games/word-connect"]').count(), 1);
      assert.equal(await page.locator('.tablet-nav-group[aria-label="Слова"]').count(), 0);
      assert(await page.locator('.tablet-account-actions a[href="/account/login"]').isVisible());
      assert(await page.locator('.tablet-account-actions a[href="/account/register"]').isVisible());
      checks += 3;
      assert(await page.locator('#main-navigation').evaluate(element => element.getBoundingClientRect().bottom <= innerHeight));
      await toggle.focus();
      await page.keyboard.press('Tab');
      assert(await page.locator('.brand').evaluate(element => element === document.activeElement));
      await page.keyboard.press('Shift+Tab');
      assert(await toggle.evaluate(element => element === document.activeElement));
      await page.keyboard.press('Escape');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert(await page.locator('#main-content').evaluate(element => !element.inert));
      assert(await toggle.evaluate(element => element === document.activeElement));
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width <= 700) assert(await page.locator('.site-footer .footer-support').isVisible());
      checks += width <= 700 ? 14 : 13;
    }
    await page.locator('.mobile-menu-toggle').click();
    await page.setViewportSize({ width: 478, height: 668 });
    await page.waitForFunction(() => document.querySelector('.mobile-menu-toggle').getAttribute('aria-expanded') === 'false');
    assert.equal(await page.locator('.mobile-menu-toggle').getAttribute('aria-expanded'), 'false');
    assert(await page.locator('#main-content').evaluate(element => !element.inert));
    assert(await page.locator('.menu-backdrop').isHidden());
    assert(await page.evaluate(() => !document.body.classList.contains('mobile-nav-open')));
    checks += 4;
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(base);
    assert(await page.locator('.site-header').isVisible());
    assert.equal(await page.locator('#practice-menu a[href="/"], #games-menu a[href="/games"]').count(), 0);
    assert.equal(await page.locator('#games-menu a[href="/game"]').count(), 1);
    assert.equal(await page.locator('#games-menu a[href="/games/word-connect"]').count(), 1);
    for (const width of [1024, 1110, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      const textTops = await page.locator('.nav-inner > a, .nav-inner > .nav-menu > .nav-menu-trigger').evaluateAll(nodes => nodes.map(el => {
        const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect().top;
      }));
      assert(Math.max(...textTops) - Math.min(...textTops) < .5, 'Navigation text shares the same height at ' + width);
      checks++;
    }
    const section = page.locator('#main-navigation .nav-inner > a[href="/exercises"]');
    await section.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(base + '/exercises');
    assert.equal(await section.getAttribute('aria-current'), 'page');
    assert.equal(await section.getAttribute('aria-haspopup'), null);
    await page.goto(base);
    const courses = page.locator('a[aria-controls="courses-menu"]');
    const catalogue = page.locator('#courses-menu a[href="/courses"]');
    await courses.hover();
    assert(await catalogue.isVisible(), 'Desktop course submenu is available on hover');
    await courses.click();
    await page.waitForURL(base + '/courses');
    assert.equal(await courses.getAttribute('aria-current'), 'page');
    await page.goto(base);
    await courses.focus();
    await page.keyboard.press('ArrowDown');
    assert(await catalogue.evaluate(el => document.activeElement === el));
    await page.keyboard.press('Escape');
    assert(await courses.evaluate(el => document.activeElement === el));
    await page.keyboard.press('Enter');
    await page.waitForURL(base + '/courses');

    assert.deepEqual(errors, []);
    checks += 11;
    console.log('Navigation browser checks passed: ' + checks);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
