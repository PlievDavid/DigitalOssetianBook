// Local UI regression for the editor spellcheck. No accounts or database records are created.
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = require('node:path').resolve(__dirname, '..');
const read = path => fs.readFileSync(`${root}/${path}`, 'utf8');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<!doctype html><html lang="ru"><body>
      <div>
        <label for="os">Осетинский текст</label>
        <input id="os" data-ossetian aria-describedby="existing-help" value="" />
        <span id="existing-help">Подсказка к полю</span>
      </div>
      <div>
        <label for="russian">Русский текст</label>
        <input id="russian" data-ossetian data-spellcheck="off" value="" />
      </div>
      <div id="api-antiforgery"><input type="hidden" name="__RequestVerificationToken" value="test-token" /></div>
    </body></html>`);
    await page.evaluate(() => {
      window.__spellcheck = { requests: [] };
      window.fetch = async (url, options) => {
        const body = JSON.parse(options.body);
        const text = body.texts?.[0] || '';
        const start = text.indexOf('фӕндырр');
        window.__spellcheck.requests.push({ url, headers: options.headers, body });
        return new Response(JSON.stringify({
          issues: start >= 0 ? [{ word: 'фӕндырр', suggestions: ['фӕндыр'] }] : [],
          marks: start >= 0 ? [{ text: 0, start, length: 7 }] : []
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
    });
    await page.addScriptTag({ content: read('IronLanguage.Web/wwwroot/js/ossetian-spellcheck.js') });

    const field = page.locator('#os');
    await field.fill('фӕндырр');
    await field.blur();
    const hint = page.locator('.spellcheck-hint');
    await hint.waitFor({ state: 'visible' });
    assert.equal(await hint.getAttribute('role'), 'status');
    assert.equal(await hint.getAttribute('aria-live'), 'polite');
    assert.match(await hint.textContent(), /фӕндыр/);
    assert.equal(await page.locator('.spellcheck-mark').textContent(), 'фӕндырр');

    const hintId = await hint.getAttribute('id');
    const describedBy = (await field.getAttribute('aria-describedby')).split(/\s+/);
    assert.ok(describedBy.includes('existing-help'), 'existing description must be preserved');
    assert.ok(describedBy.includes(hintId), 'hint must be connected to the field');

    const firstRequest = await page.evaluate(() => window.__spellcheck.requests[0]);
    assert.equal(firstRequest.url, '/api/v1/editor/spellcheck');
    assert.equal(firstRequest.headers.RequestVerificationToken, 'test-token');
    assert.deepEqual(firstRequest.body, { texts: ['фӕндырр'] });

    await field.fill('фӕндыр');
    await field.blur();
    await page.waitForFunction(() => !document.querySelector('.spellcheck-mark'));
    assert.equal(await field.getAttribute('aria-describedby'), 'existing-help');
    assert.equal(await page.evaluate(() => window.__spellcheck.requests.length), 2);

    const off = page.locator('#russian');
    await off.fill('Привет');
    await off.blur();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.__spellcheck.requests.length), 2);
    assert.deepEqual(errors, []);
    console.log('Spellcheck browser checks passed.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
