const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const base = process.env.ADAM_TEST_URL;
assert(base && ['localhost', '127.0.0.1'].includes(new URL(base).hostname),
  'Set ADAM_TEST_URL to a disposable local instance');

const viewports = [[1280, 720], [1366, 768], [1536, 864], [1920, 1080],
  [2560, 1440], [768, 1024], [390, 844], [360, 800]];
const exercises = [
  { id: 'compact-translate', kind: 'translation', russianPrompt: 'Утренний привет' },
  { id: 'compact-video', kind: 'video', russianPrompt: 'Утреннее видео' },
];
const tokens = ['Дӕ', 'бон', 'хорз'];

(async () => {
  const options = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH }
    : process.platform === 'win32' ? { channel: 'msedge' } : {};
  const browser = await chromium.launch(options);
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const mockExerciseApi = route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/v1/catalog') return route.fulfill({ json: { exercises } });
      if (path === '/api/v1/exercises/compact-translate/attempts') {
        return route.fulfill({ json: { attemptId: 'compact-translate', card: { tokens, words: [], russianPrompt: 'Утренний привет' } } });
      }
      if (path === '/api/v1/exercises/compact-video/attempts') {
        return route.fulfill({ json: { attemptId: 'compact-video',
          card: { russianPrompt: 'Утреннее видео', tokens, audioPath: '/compact-layout-fixture.mp4',
            steps: tokens.map(word => [word, 'бонæ']), words: [] } } });
      }
      if (path === '/api/v1/attempts/compact-translate/answer') {
        const payload = route.request().postDataJSON();
        return route.fulfill({ json: { correct: JSON.stringify(payload.tokenIndices) === '[0,1,2]',
          expectedAnswer: tokens.join(' ') } });
      }
      return route.continue();
    };
    await page.route('**/api/v1/**', mockExerciseApi);
    const open = async url => {
      await page.goto(base + url);
      const card = page.locator('#exercise-list .exercise-card-open').first();
      await card.waitFor();
      await card.click();
      await page.locator('body.compact-practice .compact-play-bar').waitFor();
    };
    const layout = () => page.evaluate(() => {
      const heading = document.querySelector('#exercise-prompt').getBoundingClientRect();
      const submit = document.querySelector('#exercise-submit').getBoundingClientRect();
      const frame = document.scrollingElement;
      return { overflow: frame.scrollWidth - innerWidth, height: frame.scrollHeight,
        heading: heading.top, action: submit.bottom, viewport: innerHeight };
    });
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await open('/translate');
      const header = page.locator('.site-header');
      assert(await header.isVisible());
      assert(await header.locator('.brand-mark').isVisible());
      assert(await header.locator('.brand-copy strong').isVisible());
      assert(await header.locator('.account-action').isVisible());
      const headerBounds = await header.boundingBox();
      assert(headerBounds.height >= 44 && headerBounds.height <= (width < 600 ? 48 : 56),
        JSON.stringify({ width, headerBounds }));
      assert(await page.locator('.mobile-bottom-nav').isHidden());
      const menu = header.locator('.compact-site-menu');
      const toggle = menu.locator('summary');
      await toggle.click();
      assert(await menu.locator('a[href="/courses"]').isVisible());
      assert(await menu.locator('a[href="/exercises"]').isVisible());
      await page.keyboard.press('Escape');
      assert(await menu.locator('a[href="/courses"]').isHidden());
      assert(await toggle.evaluate(element => document.activeElement === element));
      assert.equal(await page.locator('.compact-play-bar h1').count(), 1);
      const result = await layout();
      assert(result.overflow <= 1, JSON.stringify({ width, height, result }));
      assert(result.heading >= 0 && result.action <= result.viewport, JSON.stringify({ width, height, result }));
      if (width === 1366) assert(result.height <= height + 1, JSON.stringify(result));
      const fullscreen = page.locator('.compact-fullscreen');
      if (width === 1366 && await fullscreen.count()) {
        await fullscreen.click();
        await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
        assert(await header.isHidden());
        await fullscreen.click();
        await page.waitForFunction(() => document.fullscreenElement === null);
        assert(await header.isVisible());
      }
      await page.locator('#exercise-back').click();
      await page.locator('#exercise-list .exercise-card-open').first().waitFor();
      await page.locator('body:not(.compact-practice)').waitFor();
      if (width >= 600) assert(await page.locator('.site-header').isVisible());
      else assert(await page.locator('.mobile-bottom-nav').isVisible());
      assert(await page.locator('.compact-site-menu').isHidden());
    }

    // Wrong/correct feedback and reset are not lost by the compact shell.
    await open('/translate');
    const clickWords = async order => {
      for (const position of order) {
        await page.locator('#exercise-tiles button[data-token-index="' + position + '"]').click();
      }
    };
    await clickWords([1]);
    assert(await page.locator('#exercise-clear').isVisible());
    await page.locator('#exercise-clear').click();
    assert.equal(await page.locator('#exercise-picked button').count(), 0);
    await clickWords([1, 0, 2]);
    await page.locator('#exercise-submit').click();
    await page.locator('#exercise-result.is-incorrect').waitFor();
    await page.locator('#exercise-back').click();
    await page.locator('#exercise-list .exercise-card-open').first().click();
    await page.locator('#exercise-play').waitFor();
    await clickWords([0, 1, 2]);
    await page.locator('#exercise-submit').click();
    await page.locator('#exercise-result.is-correct').waitFor();
    assert(await page.locator('#exercise-submit').isHidden());

    for (const [width, height] of [[1366, 768], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await open('/video-puzzles');
      const composition = page.locator('.practice-composition');
      const columns = await composition.evaluate(element => getComputedStyle(element).gridTemplateColumns);
      assert.equal(columns.split(' ').length, width > 890 ? 2 : 1);
      assert((await layout()).overflow <= 1);
    }
    // On touch, tapping a link normally activates it. Compact mode hides the
    // regular language menus: its explicit picker must still translate the
    // back link without leaving the exercise, in either display mode.
    for (const [width, mode, language] of [[320, 'on', 'ru'], [390, 'inline', 'os'], [390, 'off', 'ru']]) {
      const touch = await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
      try {
        await touch.addCookies([
          { name: 'Adam.UiTooltips', value: mode, url: base },
          { name: 'Adam.UiLanguage', value: language, url: base }
        ]);
        const phone = await touch.newPage();
        phone.on('pageerror', error => errors.push(error.message));
        await phone.route('**/api/v1/**', mockExerciseApi);
        await phone.goto(base + '/translate');
        await phone.locator('#exercise-list .exercise-card-open').first().tap();
        const back = phone.locator('.compact-play-bar #exercise-back');
        await back.waitFor();
        const menu = phone.locator('.compact-site-menu');
        await menu.locator('summary').tap();
        const picker = menu.locator('[data-pick-translation]');
        if (mode === 'off') {
          assert.equal(await picker.count(), 0, 'disabled preferences must not add a menu item');
          continue;
        }
        await picker.tap();
        await phone.locator('.ui-hint-prompt').waitFor();
        await back.tap();
        const caption = mode === 'inline' ? back : phone.getByRole('tooltip');
        await caption.waitFor();
        assert.equal(await caption.innerText(), language === 'ru' ? '← Номхыгъдмӕ' : '← К списку');
        assert(await back.isVisible(), 'translated tap must not navigate');
        await back.tap();
        await phone.locator('body:not(.compact-practice)').waitFor();
      } finally { await touch.close(); }
    }
    assert.deepEqual(errors, []);
    console.log('Compact exercise shell passed: eight viewports, return and fullscreen, feedback and reset, video grid desktop/mobile, and opt-in touch translation.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
