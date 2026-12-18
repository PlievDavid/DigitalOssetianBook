// Live authenticated exercise editor on a disposable loopback database.
// Usage: ADAM_TEST_URL, ADAM_SPELLCHECK_EDITOR_EMAIL, ADAM_SPELLCHECK_EDITOR_PASSWORD.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const { ADAM_TEST_URL, ADAM_SPELLCHECK_EDITOR_EMAIL: email,
  ADAM_SPELLCHECK_EDITOR_PASSWORD: password } = process.env;
assert(ADAM_TEST_URL && email && password, 'Set the local URL and disposable Editor credentials');
const base = new URL(ADAM_TEST_URL);
assert(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a disposable local database only');
const kinds = ['translation', 'audio', 'video', 'picture', 'matching', 'grouping', 'dialogue',
  'dialogue?format=comic', 'choice', 'listening', 'grammar', 'word', 'book'];
const viewports = [[1280, 720], [1366, 768], [1536, 864], [1920, 1080],
  [2560, 1440], [768, 1024], [390, 844], [360, 800]];

(async () => {
  const browser = await chromium.launch({ channel: process.env.ADAM_TEST_BROWSER_CHANNEL
    || (process.platform === 'win32' ? 'msedge' : undefined), headless: true });
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const go = suffix => page.goto(new URL(suffix, base).href);
    await go('/editor/new/translation');
    const signIn = page.locator('form:has(input[autocomplete="current-password"])');
    await signIn.locator('[name="Email"]').fill(email);
    await signIn.locator('[name="Password"]').fill(password);
    await signIn.locator('button[type="submit"]').click();
    const form = page.locator('#editor-form-app[data-compact-author] form.editor-form');
    await form.waitFor();
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await go('/editor/new/translation');
      await page.locator('body.compact-authoring').waitFor();
      const save = form.locator('.editor-form-actions button');
      assert(await save.isVisible());
      assert(await save.evaluate(el => {
        const r = el.getBoundingClientRect(), root = document.documentElement;
        const front = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return root.scrollWidth <= root.clientWidth + 1 && r.height >= 43 && r.bottom <= innerHeight + 1
          && (front === el || el.contains(front));
      }), 'save visible / reachable without page overflow at ' + width + 'x' + height);
    }

    for (const width of [360, 1366]) {
      await page.setViewportSize({ width, height: width < 600 ? 800 : 768 });
      for (const kind of kinds) {
        await go('/editor/new/' + kind);
        await page.locator('body.compact-authoring').waitFor();
        assert(await form.isVisible(), 'author form missing: ' + kind);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
          'horizontal overflow: ' + kind + ' at ' + width);
        assert(await form.locator('.editor-form-actions button').isVisible(), 'save missing: ' + kind);
      }
    }

    await go('/editor/new/translation');
    assert.equal(await form.evaluate(el => el.checkValidity()), false);
    const ru = 'Иду домой. Проверка компактного редактора';
    const os = 'Мӕ хӕдзармӕ цӕуын';
    await page.locator('#RussianPrompt').fill(ru);
    await page.locator('#OssetianAnswer').fill(os);
    await page.locator('#Explanation').fill('Проверка сохранения после полноэкранного режима.');
    const full = page.locator('[data-compact-author-controls] .compact-fullscreen');
    if (await full.isVisible()) {
      await full.click();
      await page.waitForFunction(() => Boolean(document.fullscreenElement));
      assert.equal(await page.locator('#RussianPrompt').inputValue(), ru);
      assert.equal(await page.locator('#OssetianAnswer').inputValue(), os);
      await full.click();
      await page.waitForFunction(() => !document.fullscreenElement);
      assert.equal(await page.locator('#OssetianAnswer').inputValue(), os);
    }
    await form.locator('.editor-form-actions button[type=submit]').click();
    await page.waitForURL(url => /^\/editor\/translation\/[\da-f-]+\/preview$/.test(url.pathname));
    await page.locator('.editor-preview-actions a[href^="/editor/draft/translation/"]').click();
    assert.equal(await page.locator('#RussianPrompt').inputValue(), ru);
    assert.equal(await page.locator('#OssetianAnswer').inputValue(), os);
    await page.locator('#RussianPrompt').fill(ru + ' (правка)');
    await form.locator('.editor-form-actions button[type=submit]').click();
    await page.waitForURL(url => /\/preview$/.test(url.pathname));
    await page.locator('.editor-preview-actions a[href^="/editor/draft/translation/"]').click();
    assert.equal(await page.locator('#RussianPrompt').inputValue(), ru + ' (правка)');
    assert.deepEqual(errors, []);
    console.log('Author workspace: 8 viewport checks; 26 builder pages; real draft save, edit, preview, and persisted values.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
