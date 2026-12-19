// Run against a local build. Change only language preferences in isolated browser contexts.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.ADAM_TEST_URL;
assert(base && ['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const primary = '.hero-actions a[href="/exercises"]';
const menu = '.ui-language summary:visible';
const picker = '.ui-language [data-pick-translation]:visible';
const tip = '#ui-hint';
const prompt = '.ui-hint-prompt';
const shown = page => page.locator(tip).waitFor({ state: 'visible', timeout: 3000 });
const hidden = page => page.locator(tip).waitFor({ state: 'hidden', timeout: 1500 });
async function checkHint(page, selector, expected) {
  await shown(page);
  assert.equal(await page.getByRole('tooltip').innerText(), expected);
  const { offset, gap } = await page.locator(selector).evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    const bubble = document.getElementById('ui-hint').getBoundingClientRect();
    const center = (text.left + text.right) / 2;
    const x = Math.max(12, Math.min(center - bubble.width / 2, document.documentElement.clientWidth - 12 - bubble.width));
    return { offset: bubble.left - x, gap: bubble.top - el.getBoundingClientRect().bottom };
  });
  assert(Math.abs(offset) <= 1, selector + ' horizontal offset: ' + offset);
  assert(gap >= 6 && gap <= 12, selector + ' gap below: ' + gap);
}
const checkContrast = async (page, selector) => {
  const ratio = await page.locator(selector).evaluate(el => {
    const luminosity = colour => colour.match(/[\d.]+/g).slice(0, 3).map(n => n / 255)
      .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const css = getComputedStyle(el);
    const a = luminosity(css.color), b = luminosity(css.backgroundColor);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  assert(ratio >= 4.5, 'Insufficient contrast: ' + selector + ' ' + ratio);
};

// Measure the rendered caption, not the box of a full-width heading or card.
async function below(label) {
  const { gap, offset } = await label.evaluate(el => {
    const text = document.createRange();
    text.selectNodeContents(el);
    const caption = text.getBoundingClientRect();
    const hint = document.getElementById('ui-hint').getBoundingClientRect();
    return {
      gap: hint.top - caption.bottom,
      offset: hint.left + hint.width / 2 - caption.left - caption.width / 2
    };
  });
  assert(gap >= 0 && gap <= 26, 'Expected translation just below caption, gap: ' + gap);
  assert(Math.abs(offset) <= 1, 'Expected translation centred on text, offset: ' + offset);
}

async function configure(page, { language = 'ru', variant = 'iron', on = true } = {}) {
  await chooseMode(page, on ? 'on' : 'off', language, variant);
}

async function chooseMode(page, mode, language = 'ru', variant = 'iron') {
  const url = page.url();
  await page.locator(menu).click();
  await page.locator('.ui-language a:visible').click();
  const form = page.locator('.language-settings form');
  await form.locator('[name=language][value=' + language + ']').check();
  await form.locator('[name=variant][value=' + variant + ']').check();
  const selected = (await page.context().cookies()).find(c => c.name === 'Adam.UiTooltips');
  assert.equal(await form.locator('[name=tooltips]:checked').inputValue(), selected?.value ?? 'off');
  await form.locator('[name=tooltips][value=' + mode + ']').check();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await checkContrast(page, '.language-pair label:first-child');
  await checkContrast(page, '.language-pair label:last-child');
  await form.locator('[type=submit]').click();
  await page.waitForURL(url);
  const preference = (await page.context().cookies()).find(c => c.name === 'Adam.UiTooltips');
  assert.equal(preference.value, mode);
  assert(preference.httpOnly && preference.sameSite === 'Lax' && preference.expires > Date.now() / 1000);
  assert.equal(await page.locator('html').getAttribute('data-ui-hints') || null, mode !== 'off' ? language === 'os' ? 'ru' : 'os' : null);
}

async function desktop(browser, errors) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/?from=a%26b');
  assert.equal(await page.locator('[data-ui-key], [data-pick-translation], #ui-hint, script[src*="language/os/"]').count(), 0);
  await configure(page);
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  for (const [selector, expected] of [['#home-title', 'Ирон ӕвзаг хӕстӕгдӕр'],
    ['#practice-formats h2', 'Куыд ахуыр кӕндзыстӕм'], ['.format-dialogs h3', 'Курстӕ']]) {
    await page.locator(selector).hover();
    await checkHint(page, selector, expected);
    await page.keyboard.press('Escape');
  }
  await page.locator('.format-dialogs').focus();
  await checkHint(page, '.format-dialogs h3', 'Курстӕ');
  await page.keyboard.press('Escape');
  const button = page.locator(primary);
  assert.equal(await button.innerText(), 'Начать заниматься');
  const bounds = await button.boundingBox();
  await button.hover();
  await shown(page);
  assert.equal(await page.getByRole('tooltip').innerText(), 'Ахуыр райдайын');
  assert.equal(await page.locator(tip).getAttribute('lang'), 'os');
  assert.deepEqual(await button.boundingBox(), bounds);
  await below(button);
  await page.locator(tip).hover();
  await page.waitForTimeout(260);
  assert(await page.locator(tip).isVisible(), 'Can move onto tooltip');
  await page.keyboard.press('Escape');
  await hidden(page);
  await page.mouse.move(2, 2);
  await page.locator('.hero-copy > p').focus();
  await page.keyboard.press('Tab');
  assert(await button.evaluate(el => el === document.activeElement));
  await shown(page);
  assert.equal(await button.getAttribute('aria-describedby'), 'ui-hint');
  await below(button);
  await page.keyboard.press('Escape');
  assert.equal(await button.getAttribute('aria-describedby'), null);
  assert(await button.evaluate(el => el === document.activeElement));
  const title = page.locator('#formats-title');
  const before = await title.boundingBox();
  await title.hover({ position: { x: 32, y: 12 } });
  await shown(page);
  await below(title);
  assert.deepEqual(await title.boundingBox(), before);
  const trigger = page.locator('.nav-inner [href="/courses"].nav-menu-trigger');
  await trigger.hover();
  await shown(page);
  await below(trigger);
  const dropdown = page.locator('#courses-menu a').first();
  await dropdown.waitFor();
  const link = await dropdown.boundingBox();
  const hint = await page.locator(tip).boundingBox();
  assert(hint.y + hint.height <= link.y, 'Translation must not cover the first menu link');
  await page.mouse.move(link.x + 28, link.y + 12, { steps: 10 });
  assert.equal(await dropdown.getAttribute('aria-describedby'), 'ui-hint');
  assert.deepEqual(await dropdown.boundingBox(), link);
  const subtitle = await page.locator(tip).boundingBox();
  assert(subtitle.x >= link.x && subtitle.x + subtitle.width <= link.x + link.width);
  assert(subtitle.y > link.y && subtitle.y + subtitle.height <= link.y + link.height);
  await dropdown.click({ trial: true });
  await page.locator(menu).click();
  await page.locator('.ui-language button[value=os]:visible').click();
  await page.locator('#home-title').hover();
  await checkHint(page, '#home-title', 'Осетинский становится ближе');
  await page.keyboard.press('Escape');
  await button.hover();
  await shown(page);
  assert.equal(await page.locator(tip).innerText(), 'Начать заниматься');
  assert.equal(await page.locator(tip).getAttribute('lang'), 'ru');
  await button.click();
  const card = page.locator('.exercise-catalog-link[href="/choice"]');
  const original = await card.getAttribute('aria-describedby');
  const cardTitle = card.locator('.exercise-catalog-title');
  const captionPoint = await cardTitle.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return { x: text.x + text.width / 2 - box.x, y: text.y + text.height / 2 - box.y };
  });
  const hoverTitle = () => cardTitle.hover({ position: captionPoint });
  await hoverTitle();
  await shown(page);
  assert.equal(await page.locator(tip).innerText(), 'Прочитай и выбери ответ');
  assert.equal(await card.getAttribute('aria-describedby'), original + ' ui-hint');
  await below(cardTitle);
  const inlineTip = await page.locator(tip).boundingBox();
  const x = inlineTip.x + inlineTip.width / 2;
  const y = inlineTip.y + inlineTip.height / 2;
  assert(await card.evaluate((el, point) => el.contains(document.elementFromPoint(point.x, point.y)), { x, y }),
    'Inline tooltip must leave the underlying card clickable');
  await page.mouse.move(x, y, { steps: 12 });
  await page.waitForTimeout(260);
  assert.equal(await page.locator(tip).textContent(), 'Прочитай и выбери ответ',
    'Moving onto a transparent inline tooltip must retain the title translation');
  assert(await page.locator(tip).isVisible(), 'The retained translation must stay visible');
  assert.equal(await card.getAttribute('aria-describedby'), original + ' ui-hint');
  await page.mouse.move(2, 2);
  await hidden(page);
  assert.equal(await card.getAttribute('aria-describedby'), original);
  await hoverTitle();
  await shown(page);
  await page.mouse.move(x, y);
  await page.keyboard.press('Escape');
  await hidden(page);
  assert.equal(await card.getAttribute('aria-describedby'), original);
  await page.waitForTimeout(260);
  assert(await page.locator(tip).isHidden(), 'Escape must not reactivate the hint at a stationary pointer');
  await hoverTitle();
  await shown(page);
  await page.mouse.move(x, y);
  await page.mouse.click(x, y);
  await page.waitForURL(base + '/choice');

  await page.route('**/api/v1/courses', route => route.fulfill({ json: [
    { id: 'sample', title: 'Курсы', description: 'Слова', author: 'Игры', level: 'Начальный', lessons: 1 }
  ] }));
  await page.goto(base + '/courses');
  await page.locator('.cm-catalog-level').hover();
  await shown(page);
  assert.equal(await page.locator(tip).innerText(), 'Начальный');
  // Leave the level hint first: it may visually overlap the author-supplied
  // content below it, which must never open its own translation.
  await page.mouse.move(2, 2);
  await hidden(page);
  for (const selector of ['.cm-catalog-card h3', '.cm-catalog-description', '.cm-catalog-author']) {
    await page.locator(selector).hover();
    await hidden(page);
  }
  await page.goto(base + '/exercises');
  await configure(page, { language: 'os', variant: 'kudar' });
  assert.equal(await page.locator('.exercise-find button').innerText(), 'Уарын');
  await page.locator('.exercise-find button').hover();
  await shown(page);
  assert.equal(await page.locator(tip).innerText(), 'Найти');
  await page.locator('.exercise-catalog-title').first().hover();
  await hidden(page);
  assert.equal(await page.locator('.exercise-catalog-title[data-ui-key]').count(), 0, 'No invented fallback hints');
  const token = await page.locator('#ui-language-form input[name=__RequestVerificationToken]').inputValue();
  const invalid = await page.request.post(base + '/language/settings', { form: {
    language: 'os', variant: 'iron', tooltips: 'invalid', __RequestVerificationToken: token
  }, maxRedirects: 0 });
  assert.equal(invalid.status(), 400);
  assert(!invalid.headers()['set-cookie']?.includes('Adam.Ui'));
  await configure(page, { on: false });
  assert.equal(await page.locator('[data-ui-key], [data-pick-translation], #ui-hint, script[src*="language/os/"]').count(), 0);
  await page.close();
}

async function inlineMode(browser, errors) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/');
  await chooseMode(page, 'inline');
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  const button = page.locator(primary);
  const original = 'Начать заниматься', translated = 'Ахуыр райдайын';
  const bounds = await button.boundingBox();
  await button.hover();
  await hidden(page);
  assert.equal(await button.innerText(), translated);
  assert.equal(await button.getAttribute('lang'), 'os');
  assert.deepEqual(await button.boundingBox(), bounds);
  assert.equal(await button.getAttribute('aria-describedby'), null);
  await page.mouse.move(2, 2);
  assert.equal(await button.innerText(), original);
  assert.equal(await button.getAttribute('lang'), 'ru');
  await page.locator('.hero-copy > p').focus();
  await page.keyboard.press('Tab');
  assert.equal(await button.innerText(), translated);
  await page.keyboard.press('Escape');
  assert.equal(await button.innerText(), original);
  assert(await button.evaluate(el => el === document.activeElement));
  const link = page.locator('.nav-inner [href="/courses"].nav-menu-trigger');
  const nav = await link.boundingBox();
  await link.hover();
  assert.equal(await link.innerText(), 'Курстӕ');
  assert.deepEqual(await link.boundingBox(), nav);
  await page.locator('#courses-menu a').first().hover();
  assert.equal(await link.innerText(), 'Курсы');
  for (const [selector, expected] of [['.nav-inner > [href="/exercises"]', 'Хӕслӕвӕрдтӕ'],
    ['.nav-inner .nav-menu-games .nav-menu-trigger', 'Хъӕзтытӕ']]) {
    const item = page.locator(selector);
    await item.hover();
    assert.equal(await item.innerText(), expected);
    assert(await item.evaluate(el => el.scrollWidth <= el.clientWidth && el.offsetHeight <= 46),
      'A longer translation must fit the navigation row');
  }

  // A quick language switch keeps the mode but reverses the translation.
  await page.locator(menu).click();
  await page.locator('.ui-language button[value=os]:visible').click();
  await button.hover();
  assert.equal(await button.innerText(), original);
  assert.equal(await button.getAttribute('lang'), 'ru');
  await button.click();
  await page.waitForURL(base + '/exercises');
  const card = page.locator('.exercise-catalog-link[href="/choice"]');
  const title = card.locator('.exercise-catalog-title');
  const detail = card.locator('.exercise-catalog-description');
  const description = await detail.innerText();
  await title.hover();
  assert.equal(await title.innerText(), 'Прочитай и выбери ответ');
  assert.equal(await detail.innerText(), description);
  await title.evaluate(el => { el.textContent = 'Ответ ученика'; el.lang = 'os'; });
  await page.mouse.move(2, 2);
  assert.equal(await title.innerText(), 'Ответ ученика', 'Do not restore over a new value');
  assert.equal(await title.getAttribute('lang'), 'os');
  await chooseMode(page, 'inline', 'ru', 'kudar');
  await page.locator('.exercise-find button').hover();
  assert.equal(await page.locator('.exercise-find button').innerText(), 'Уарын');
  await title.hover();
  assert.equal(await title.innerText(), 'Прочитай и выбери ответ', 'No translation from a different catalog');
  await configure(page, { on: false });
  assert.equal(await page.locator('[data-ui-key], #ui-hint').count(), 0);
  await page.close();

  const mobile = await browser.newPage({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
  mobile.on('pageerror', e => errors.push(e.message));
  await mobile.goto(base + '/');
  await chooseMode(mobile, 'inline');
  await mobile.locator(menu).tap();
  assert.equal(await mobile.locator(picker).count(), 0);
  await mobile.locator(menu).tap();
  const phoneTitle = await mobile.locator('#home-title').innerText();
  await mobile.locator('#home-title').tap();
  assert.equal(await mobile.locator('#home-title').innerText(), phoneTitle);
  await hidden(mobile);
  assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await mobile.locator(primary).tap();
  await mobile.waitForURL(base + '/exercises');
  await mobile.close();
}

async function touch(browser, errors, width, palette, mode) {
  const page = await browser.newPage({ viewport: { width, height: width === 320 ? 568 : 844 },
    isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(settings => localStorage.setItem('adam.appearance', JSON.stringify(settings)), { palette, mode });
  await page.goto(base + '/');
  await configure(page, { language: mode === 'dark' ? 'os' : 'ru' });
  await page.evaluate(() => document.fonts.ready);
  await page.locator('#home-title').tap();
  await hidden(page);
  assert.equal(await page.locator('#home-title').getAttribute('tabindex'), null);
  await page.locator(menu).tap();
  assert.equal(await page.locator(picker).count(), 0);
  await page.locator(menu).tap();
  await page.setViewportSize({ width: 768, height: 900 });
  await page.locator('#home-title').tap();
  await checkHint(page, '#home-title', mode === 'dark' ? 'Осетинский становится ближе' : 'Ирон ӕвзаг хӕстӕгдӕр');
  await page.touchscreen.tap(4, 4);
  await hidden(page);
  const choose = async () => {
    await page.locator(menu).tap();
    await page.locator(picker).tap();
    assert(await page.locator(prompt).isVisible());
    await checkContrast(page, prompt);
  };
  await choose();
  await page.locator(prompt + ' button').tap();
  assert(await page.locator(prompt).isHidden());
  await choose();
  await page.locator(primary).tap();
  await shown(page);
  assert.equal(new URL(page.url()).pathname, '/');
  assert.equal(await page.locator(tip).innerText(), mode === 'dark' ? 'Начать заниматься' : 'Ахуыр райдайын');
  await checkContrast(page, tip);
  await below(page.locator(primary));
  const background = await page.locator(tip).evaluate(el => getComputedStyle(el).backgroundColor);
  assert.equal(background, await page.locator(prompt).evaluate(el => getComputedStyle(el).backgroundColor));
  assert(await page.locator(tip).evaluate(el => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth;
  }));
  await page.touchscreen.tap(4, 4);
  await hidden(page);
  await choose();
  await page.setViewportSize({ width, height: 844 });
  await page.locator(prompt).waitFor({ state: 'hidden' });
  await hidden(page);
  await page.locator(primary).tap();
  await page.waitForURL(base + '/exercises');
  assert(await page.locator(tip).isHidden());
  await page.close();
  return background;
}

(async () => {
  const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'msedge' });
  const errors = [];
  try {
    await inlineMode(browser, errors);
    await desktop(browser, errors);
    const backgrounds = new Set();
    for (const palette of ['green', 'blue', 'terracotta'])
      for (const mode of ['light', 'dark']) backgrounds.add(await touch(browser, errors, mode === 'dark' ? 390 : 320, palette, mode));
    assert.equal(backgrounds.size, 6, 'Each light/dark palette needs its own hint colour');
    assert.deepEqual(errors, []);
    console.log('Translation hints: tooltip and inline opt-in, both languages, keyboard, mouse, one-tap mode, 6 themes, dynamic labels, content boundaries, fallback, POST guards and disabling passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
