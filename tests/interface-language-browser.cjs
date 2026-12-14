// Run against a local preview; the only POST changes this browser context's language.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.ADAM_TEST_URL;
assert(base && ['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Set ADAM_TEST_URL to a local preview.');

(async () => {
  const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'os', reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const language = () => page.locator('html').getAttribute('lang');
    const toggle = page.locator('.ui-language button:visible');
    const switchTo = async (target, keyboard = false) => {
      assert.equal(await toggle.count(), 1);
      assert.equal(await toggle.getAttribute('value'), target);
      const url = page.url();
      if (keyboard) await toggle.focus();
      await Promise.all([
        page.waitForEvent('load'),
        keyboard ? page.keyboard.press('Enter') : toggle.click()
      ]);
      assert.equal(await language(), target);
      assert.equal(page.url(), url, 'Preserve route, query and fragment');
    };

    await page.goto(base + '/?from=a%26b#practice-formats');
    assert.equal(await language(), 'ru');
    assert.equal(await page.locator('#formats-title').innerText(), 'Как будем учиться');
    await switchTo('os', true);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert(await page.locator('.home-formats .format-card').evaluateAll(cards =>
        cards.every(card => card.querySelector('h3').scrollWidth <= card.clientWidth)), 'Fit long titles at ' + width);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal(await page.locator('.format-dialogs h3').textContent(), 'Курстӕ');
    assert.equal(await page.locator('.format-audio h3').textContent(), 'Хӕслӕвӕрдтӕ');
    assert.equal(await page.locator('.format-translate h3').textContent(), 'Кӕсын');
    const cookie = (await page.context().cookies()).find(item => item.name === 'Adam.UiLanguage');
    assert(cookie?.httpOnly && cookie.expires > Date.now() / 1000 && cookie.sameSite === 'Lax');

    await page.locator('.format-audio').click();
    assert.equal(await language(), 'os');
    assert.equal(await page.locator('.exercise-catalog-link').count(), 9);
    assert.equal(await page.locator('[href="/choice"] .exercise-catalog-title').textContent(), 'Бакӕс ӕмӕ дзуапп равзар');
    await page.reload();
    assert.equal(await language(), 'os');
    for (const width of [320, 390, 600, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert.equal(await toggle.count(), 1, 'Visible switch at ' + width);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No overflow at ' + width);
      if (width >= 600 && width < 1024) {
        await page.locator('.mobile-menu-toggle').click();
        assert.equal(await page.locator('.tablet-nav-title').first().innerText(), 'Курстӕ');
        await page.keyboard.press('Escape');
      }
    }

    // User content deliberately matches UI keys. Only the surrounding controls may be translated.
    await page.route('**/api/v1/courses', route => route.fulfill({ json: [
      { id: 'sample', title: 'Курсы', description: 'Слова', author: 'Игры', level: 'Начальный', lessons: 1 }
    ] }));
    await page.goto(base + '/courses');
    assert.equal(await page.locator('.cm-catalog-card h3').textContent(), 'Курсы');
    assert.equal(await page.locator('.cm-catalog-description').textContent(), 'Слова');
    assert.equal(await page.locator('.cm-catalog-author').textContent(), 'Игры');
    assert.equal(await page.locator('.cm-catalog-level').textContent(), 'Райдайӕн');
    const filter = page.locator('input[name="course-level"][value="Начальный"]');
    await filter.locator('..').click();
    assert.equal(new URL(page.url()).searchParams.get('level'), 'Начальный');
    const heading = await page.evaluate(() => {
      const row = window.AdamCourseExerciseHeading({ kind: 'choice', title: 'Курсы', text: 'Чтение' });
      return [row.querySelector('h2').lastChild.textContent, row.children[1].textContent, row.children[2].textContent];
    });
    assert.deepEqual(heading, ['Бакӕс ӕмӕ дзуапп равзар', 'Курсы', 'Чтение']);
    assert.equal(await page.evaluate(() => window.AdamText('Новая строка')), 'Новая строка');

    await page.setViewportSize({ width: 390, height: 844 });
    await switchTo('ru');
    assert.equal(await page.locator('.cm-catalog-level').textContent(), 'Начальный');
    await page.goto(base + '/account/login?ReturnUrl=%2Fword-practice');
    await switchTo('os');
    assert.equal(await page.locator('.auth-panel h1').innerText(), 'Бахизын');
    await page.goto(base + '/games');
    assert.equal(await page.locator('#games-catalog h1').innerText(), 'Хъӕзтытӕ');
    await page.goto(base + '/reading');
    assert.equal(await page.locator('#reading-library h1').innerText(), 'Иронау кӕсын');

    const token = await page.locator('#ui-language-form input[name="__RequestVerificationToken"]').first().inputValue();
    const post = form => page.request.post(base + '/language', { form, maxRedirects: 0 });
    assert.equal((await post({ language: 'ru' })).status(), 400);
    assert.equal((await post({ language: 'other', __RequestVerificationToken: token })).status(), 400);
    assert.equal((await page.context().cookies()).find(item => item.name === 'Adam.UiLanguage').value, 'os');
    const redirect = await post({ language: 'ru', returnUrl: '//example.invalid', __RequestVerificationToken: token });
    assert.equal(redirect.status(), 302);
    assert.equal(redirect.headers().location, '/');
    await page.context().addCookies([{ name: 'Adam.UiLanguage', value: 'other', url: base }]);
    await page.goto(base + '/');
    assert.equal(await language(), 'ru');
    assert.deepEqual(errors, []);

    const noJs = await browser.newPage({ javaScriptEnabled: false });
    await noJs.goto(base + '/exercises?mode=all');
    await noJs.locator('.ui-language button:visible').click();
    assert.equal(await noJs.locator('html').getAttribute('lang'), 'os');
    assert.equal(noJs.url(), base + '/exercises?mode=all');
    console.log('Interface language: RU/OS, 6 widths, keyboard, tablet menu, persistence, no JS, filters, author content, fallback and POST guards passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
