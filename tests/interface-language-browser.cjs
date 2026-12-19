// Local preview only. POSTs change interface preferences for this browser context.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const base = process.env.ADAM_TEST_URL;
assert(base && ['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Set ADAM_TEST_URL to a local preview.');

// Use a real en-US context: Chromium builds without Ossetian ICU data silently
// fall back to English if only "os" is requested.
async function checkWordleLanguage(browser) {
  const page = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/v1/wordle', route => route.fulfill({ json: {
    day: '2026-12-14', nextDay: '2026-12-15T00:00:00Z', revision: 1, finished: false,
    rows: [{ word: 'хӕдон', marks: Array(5).fill('absent') }]
  } }));
  for (const variant of ['iron', 'digor', 'kudar']) {
    await page.context().addCookies([
      { name: 'Adam.UiLanguage', value: 'os', url: base },
      { name: 'Adam.UiOsVariant', value: variant, url: base }
    ]);
    await page.goto(base + '/games/wordle');
    await page.waitForFunction(() => document.getElementById('wl-date').dateTime === '2026-12-14');
    const iron = variant === 'iron';
    assert.equal(await page.locator('html').getAttribute('lang'), iron ? 'os' : 'ru', 'Document language: ' + variant);
    assert.equal(await page.locator('html').getAttribute('data-format-locale'), iron ? 'os' : 'ru-RU');
    const supportsOs = await page.evaluate(() => Intl.DateTimeFormat.supportedLocalesOf('os').length > 0);
    const date = page.locator('#wl-date');
    assert.equal(await date.getAttribute('lang'), iron && supportsOs ? 'os' : 'ru');
    if (!iron || !supportsOs) assert.equal(await date.textContent(), '14 декабря');
    assert.equal(await page.locator('title').getAttribute('lang'), iron ? 'os' : 'ru');
    assert.equal(await page.locator('#wl-input').getAttribute('lang'), iron ? 'os' : 'ru');
    if (!iron) {
      assert.equal(await page.getByRole('textbox', { name: 'Слово из пяти букв', exact: true }).count(), 1);
      assert.equal(await page.getByRole('group', { name: 'Шесть попыток по пять букв', exact: true }).count(), 1);
    }
    const cells = page.locator('#wl-board .wl-cell');
    assert.equal(await cells.first().getAttribute('lang'), iron ? 'os' : 'ru', 'One language per mark description');
    assert.equal(await cells.nth(5).getAttribute('lang'), variant === 'kudar' ? 'ru' : 'os');
    if (!iron) assert.equal(await page.getByRole('img', { name: 'Попытка 1, буква 1: х, нет в слове', exact: true }).count(), 1);
    assert.equal(await page.locator('[ui-text], [ui-aria-label]').count(), 0, 'No template tokens in HTML');
    const toggle = page.locator('.ui-language summary:visible');
    for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      const geometry = () => page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return ['#wl-date', '#wl-statistics', '#wl-keyboard', '.ui-language summary'].map(selector => {
          const el = Array.from(document.querySelectorAll(selector)).find(e => e.offsetWidth);
          if (!el) return null;
          const { left, top, width, height } = el.getBoundingClientRect();
          return [left, top, width, height].map(Math.round);
        });
      });
      if (width >= 600) await toggle.focus();
      const bounds = await geometry();
      assert(await page.locator('.wl-key.is-wide').evaluateAll(keys => keys.every(key => key.scrollWidth <= key.clientWidth)), 'Action key text fits');
      assert.equal(!!bounds[0], width >= 600, 'The phone layout omits the date by design');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width < 600) {
        const [keyboardBottom, navTop] = await page.evaluate(() =>
          [document.querySelector('#wl-keyboard').getBoundingClientRect().bottom,
            document.querySelector('.mobile-bottom-nav').getBoundingClientRect().top]);
        assert(keyboardBottom <= navTop, `Keyboard bottom ${keyboardBottom}, nav top ${navTop}: ${variant} / ${width}`);
        assert.equal(await page.locator('.mobile-bottom-nav .ui-language').count(), 0);
        continue;
      }
      await page.keyboard.press('Enter');
      await page.locator('.ui-language[open] button[value=os]:visible').waitFor();
      assert.deepEqual(await geometry(), bounds, 'Opening language menu must not move game controls');
      await page.keyboard.press('Escape');
      assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
      assert.deepEqual(await geometry(), bounds, 'Focus returns without moving controls');
    }
  }
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'msedge' });
  try {
    await checkWordleLanguage(browser);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'os', reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const toggle = page.locator('.ui-language summary:visible');
    const variant = () => page.locator('html').getAttribute('data-os-variant');
    // A partially translated page is mostly Russian even when the switch is set to Ossetian.
    const language = async () => (await variant()) ? 'os' : 'ru';
    const settings = () => page.locator('.ui-language[open] .language-options a:visible');
    const openMenu = async (keyboard = false) => {
      if (keyboard) { await toggle.focus(); await page.keyboard.press('Enter'); }
      else await toggle.click();
      const choices = page.locator('.ui-language[open] button[name=language]:visible');
      assert.deepEqual(await choices.allTextContents(), ['Русский', 'Осетинский']);
      assert.equal(await page.locator('.ui-language[open] [aria-pressed=true]:visible').getAttribute('value'), await language());
    };
    const switchTo = async (target, keyboard = false) => {
      assert.equal(await toggle.count(), 1);
      const url = page.url();
      await openMenu(keyboard);
      const choice = page.locator('.ui-language[open] button[value="' + target + '"]:visible');
      if (keyboard) await choice.focus();
      await Promise.all([
        page.waitForEvent('load'),
        keyboard ? page.keyboard.press('Enter') : choice.click()
      ]);
      assert.equal(await language(), target);
      assert.equal(page.url(), url, 'Preserve route, query and fragment');
    };

    await page.goto(base + '/?from=a%26b#practice-formats');
    assert.equal(await language(), 'ru');
    assert.equal(await page.locator('html').getAttribute('lang'), 'ru');
    assert.equal(await page.locator('#formats-title').innerText(), 'Как будем учиться');
    await switchTo('os', true);
    assert.equal(await variant(), 'iron', 'Default for existing Ossetian language preference');
    const script = new URL(await page.locator('script[src*="/language/os/"]').getAttribute('src'), base);
    const labels = await page.request.get(script.href);
    const version = createHash('sha256').update(await labels.body()).digest('hex').slice(0, 16).toUpperCase();
    assert.equal(script.searchParams.get('v'), version, 'Dictionary updates must invalidate cached labels');
    assert.deepEqual(await page.evaluate(() =>
      ['Электронная почта', 'Публичное имя', 'Преподавание', 'Политика конфиденциальности'].map(window.AdamText)),
    ['Электронон почта', 'Ном', 'Преподавание', 'Политика конфиденциальности']);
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
    assert.equal(await page.locator('.exercise-catalog-link').count(), 10);
    assert.equal(await page.locator('[href="/video-puzzles"] .exercise-catalog-title').getAttribute('lang'), 'ru');
    assert.equal(await page.locator('[href="/choice"] .exercise-catalog-title').textContent(), 'Бакӕс ӕмӕ дзуапп равзар');
    await page.reload();
    assert.equal(await language(), 'os');
    for (const width of [320, 390, 600, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert.equal(await toggle.count(), 1, 'Visible switch at ' + width);
      await openMenu();
      const rect = await settings().boundingBox();
      assert(rect && rect.x >= 0 && rect.x + rect.width <= width && rect.y >= 0 && rect.y + rect.height <= 850);
      await page.keyboard.press('Escape');
      assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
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

    await page.setViewportSize({ width: 320, height: 740 });
    const choose = async (language, selected) => {
      const url = page.url();
      await openMenu();
      await settings().click();
      await page.waitForURL(/\/language\/settings/);
      const form = page.locator('.language-settings form');
      assert.deepEqual(await form.locator('[name=variant]').evaluateAll(inputs => inputs.map(i => i.value)),
        ['iron', 'digor', 'kudar']);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await form.locator('[name=language][value=' + language + ']').check();
      await form.locator('[name=variant][value=' + selected + ']').check();
      await Promise.all([page.waitForEvent('load'), form.locator('button[type=submit]').click()]);
      assert.equal(page.url(), url, 'Preserve filters, query and fragment through settings');
    };
    await page.evaluate(() => { location.hash = 'selected'; });
    await choose('os', 'digor');
    assert.equal(await variant(), 'digor');
    assert.equal(await page.locator('html').getAttribute('lang'), 'ru');
    assert.equal(await page.locator('.cm-catalog-level').getAttribute('lang'), 'os');
    assert.equal(await page.locator('.cm-catalog-card h3').getAttribute('lang'), null, 'Never infer language from a course title');
    assert.equal(await page.locator('.cv-level-options').evaluate(e => e.closest('[lang]').lang), 'ru');
    assert.equal(await page.locator('.cm-catalog-card h3').textContent(), 'Курсы');
    assert.equal(await page.locator('.cm-catalog-description').textContent(), 'Слова');
    assert.equal(await page.locator('.cm-catalog-author').textContent(), 'Игры');
    assert.deepEqual(await page.evaluate(() => ['Слово', 'Игры', 'Курсы'].map(window.AdamText)), ['Дзурд', 'Гъӕзтитӕ', 'Курсы']);
    await page.goto(base + '/');
    assert.equal(await page.locator('.format-translate h3').textContent(), 'Кӕсун');
    assert.equal(await page.locator('.format-translate h3').getAttribute('lang'), 'os');
    assert.equal(await page.locator('.format-translate p').getAttribute('lang'), 'ru');
    assert.equal(await page.locator('.format-dialogs h3').getAttribute('lang'), 'ru');
    assert.equal(await page.locator('#games-menu').getAttribute('lang'), 'os');
    assert.equal(await page.locator('#games-menu [href="/games/wordle"]').getAttribute('lang'), 'ru');
    assert.equal(await page.locator('.mobile-bottom-nav').getAttribute('lang'), 'ru');
    assert.equal(await page.locator('.format-audio h3').textContent(), 'Ихӕстӕ');
    await switchTo('ru');
    await page.reload();
    await switchTo('os');
    assert.equal(await variant(), 'digor', 'Language switch preserves variant');
    await choose('os', 'kudar');
    await page.reload();
    assert.equal(await variant(), 'kudar');
    assert.equal(await page.locator('html').getAttribute('lang'), 'ru');
    assert.equal(await page.locator('.format-translate h3').textContent(), 'Чтение');
    assert.equal(await page.locator('.format-translate h3').getAttribute('lang'), 'ru');
    await page.goto(base + '/language/settings');
    assert.equal(await page.locator('.language-settings .back-link').getAttribute('lang'), 'os');
    assert.equal(await page.locator('.language-settings button[type=submit]').getAttribute('lang'), 'ru');
    await page.goto(base + '/');
    assert.equal(await page.locator('.format-audio h3').textContent(), 'Задания');
    assert.deepEqual(await page.evaluate(() => ['Найти', 'Слово', 'Игры', 'Курсы'].map(window.AdamText)), ['Уарын', 'Слово', 'Игры', 'Курсы']);
    await switchTo('ru');
    await switchTo('os');
    assert.equal(await variant(), 'kudar');
    await choose('ru', 'iron');
    assert.equal(await language(), 'ru');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + '/courses');
    assert.equal(await page.locator('.cm-catalog-level').textContent(), 'Начальный');
    await page.goto(base + '/account/login?ReturnUrl=%2Fword-practice');
    await switchTo('os');
    assert.equal(await page.locator('.auth-panel h1').innerText(), 'Бахизын');
    await page.goto(base + '/games');
    assert.equal(await page.locator('#games-catalog h1').innerText(), 'Хъӕзтытӕ');
    await page.goto(base + '/reading');
    assert.equal(await page.locator('#reading-library h1').innerText(), 'Кӕсын');

    const token = await page.locator('#ui-language-form input[name="__RequestVerificationToken"]').first().inputValue();
    const post = form => page.request.post(base + '/language', { form, maxRedirects: 0 });
    assert.equal((await post({ language: 'ru' })).status(), 400);
    assert.equal((await post({ language: 'other', __RequestVerificationToken: token })).status(), 400);
    assert.equal((await page.context().cookies()).find(item => item.name === 'Adam.UiLanguage').value, 'os');
    const update = form => page.request.post(base + '/language/settings', { form, maxRedirects: 0 });
    assert.equal((await update({ language: 'os', variant: 'digor' })).status(), 400);
    for (const [language, variant] of [['os', 'other'], ['unsupported', 'kudar'], ['os', '']]) {
      const invalid = await update({ language, variant, __RequestVerificationToken: token });
      assert.equal(invalid.status(), 400);
      assert(!invalid.headers()['set-cookie']?.includes('Adam.Ui'));
    }
    assert.equal((await page.request.get(base + '/language/os/missing.js')).status(), 404);
    const safeRedirect = await update({ language: 'ru', variant: 'kudar', returnUrl: '//example.invalid', __RequestVerificationToken: token });
    assert.equal(safeRedirect.headers().location, '/');
    const preference = (await page.context().cookies()).find(item => item.name === 'Adam.UiOsVariant');
    assert(preference?.httpOnly && preference.expires > Date.now() / 1000 && preference.sameSite === 'Lax');
    const redirect = await post({ language: 'ru', returnUrl: '//example.invalid', __RequestVerificationToken: token });
    assert.equal(redirect.status(), 302);
    assert.equal(redirect.headers().location, '/');
    await page.context().addCookies([{ name: 'Adam.UiLanguage', value: 'other', url: base }]);
    await page.goto(base + '/');
    assert.equal(await language(), 'ru');
    assert.deepEqual(errors, []);

    const noJs = await browser.newPage({ javaScriptEnabled: false });
    await noJs.goto(base + '/exercises?mode=all');
    await noJs.locator('.ui-language summary:visible').click();
    await noJs.locator('.ui-language button[value="os"]:visible').click();
    assert.equal(await noJs.locator('html').getAttribute('lang'), 'os');
    assert.equal(noJs.url(), base + '/exercises?mode=all');
    await noJs.locator('.ui-language summary:visible').click();
    await noJs.locator('.ui-language a:visible').click();
    await noJs.locator('.language-settings input[value=digor]').check();
    await noJs.locator('.language-settings button[type=submit]').click();
    assert.equal(await noJs.locator('html').getAttribute('data-os-variant'), 'digor');
    assert.equal(await noJs.locator('html').getAttribute('lang'), 'ru');
    assert.equal(await noJs.locator('title').getAttribute('lang'), 'os');
    assert.equal(noJs.url(), base + '/exercises?mode=all');
    assert.equal(await noJs.locator('#category-words').getAttribute('lang'), 'os');
    assert.equal(await noJs.locator('.exercise-catalog-title').first().getAttribute('lang'), 'ru');
    assert.equal(await noJs.locator('.exercise-catalog-description').first().getAttribute('lang'), 'ru');
    console.log('Interface language: RU/OS, Iron/Digor/Kudar, 6 widths, keyboard, tablet menu, persistence, no JS, filters, author content, language of fallback labels, en-US Wordle, focus and POST guards passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
