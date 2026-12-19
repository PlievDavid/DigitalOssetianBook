// Real editor + server check against a disposable, published loopback instance.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const endpoint = '/api/v1/editor/spellcheck';
const editorPath = '/editor/new/word';

async function main() {
  const { ADAM_TEST_URL, ADAM_SPELLCHECK_EDITOR_EMAIL, ADAM_SPELLCHECK_EDITOR_PASSWORD } = process.env;
  if (!ADAM_TEST_URL || !ADAM_SPELLCHECK_EDITOR_EMAIL || !ADAM_SPELLCHECK_EDITOR_PASSWORD) {
    throw new Error('Set ADAM_TEST_URL and disposable Editor credentials in ADAM_SPELLCHECK_EDITOR_EMAIL/PASSWORD.');
  }
  const base = new URL(ADAM_TEST_URL);
  assert.ok(['http:', 'https:'].includes(base.protocol)
    && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
    && !base.username && !base.password, 'Use a disposable loopback test instance only.');

  const browser = await chromium.launch({
    channel: process.env.ADAM_TEST_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
    headless: true
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(new URL(editorPath, base).href);
    assert.equal(new URL(page.url()).origin, base.origin);
    assert.equal(new URL(page.url()).pathname, '/account/login');
    const signIn = page.locator('form:has(input[autocomplete="current-password"])');
    await signIn.locator('[name="Email"]').fill(ADAM_SPELLCHECK_EDITOR_EMAIL);
    await signIn.locator('[name="Password"]').fill(ADAM_SPELLCHECK_EDITOR_PASSWORD);
    await Promise.all([
      page.waitForURL(url => url.origin === base.origin && url.pathname === editorPath),
      signIn.locator('button[type="submit"]').click()
    ]);

    const currentField = page.locator('#Ossetian[data-ossetian]');
    const label = currentField.locator('xpath=ancestor::label[1]');
    const hint = label.locator('.spellcheck-hint');
    const mark = label.locator('.spellcheck-mark');
    const run = async (value, blur = true) => {
      const responsePromise = page.waitForResponse(response => {
        if (new URL(response.url()).pathname !== endpoint || response.request().method() !== 'POST') return false;
        return response.request().postDataJSON()?.texts?.[0] === value;
      });
      await currentField.fill(value);
      if (blur) await currentField.blur();
      const response = await responsePromise;
      assert.equal(response.status(), 200, 'Real spellcheck endpoint must answer successfully.');
      return response.json();
    };

    // Input debounce, real antiforgery-protected request, wavy underline and hint.
    const erroneous = await run('фӕндырр', false);
    assert.equal(erroneous.issues.length, 1);
    assert.equal(erroneous.issues[0].suggestions[0], 'фӕндыр');
    assert.deepEqual(erroneous.marks, [{ text: 0, start: 0, length: 7 }]);
    await hint.waitFor({ state: 'visible' });
    await mark.waitFor({ state: 'visible' });
    assert.equal(await mark.textContent(), 'фӕндырр');
    assert.equal(await mark.evaluate(element => getComputedStyle(element).textDecorationStyle), 'wavy');
    assert.match(await hint.textContent(), /фӕндырр.*фӕндыр/u);
    assert.equal(await hint.getAttribute('role'), 'status');
    assert.ok((await currentField.getAttribute('aria-describedby')).split(/\s+/).includes(await hint.getAttribute('id')));

    const corrected = await run('фӕндыр');
    assert.deepEqual(corrected, { issues: [], marks: [] });
    await hint.waitFor({ state: 'hidden' });
    await mark.waitFor({ state: 'detached' });
    const latin = await run('фæндырр');
    assert.equal(latin.issues[0].suggestions[0], 'фӕндыр');
    await hint.waitFor({ state: 'visible' });
    await mark.waitFor({ state: 'visible' });
    assert.equal(await mark.textContent(), 'фæндырр');
    assert.deepEqual(await run('фæндыр'), { issues: [], marks: [] });
    await hint.waitFor({ state: 'hidden' });
    await mark.waitFor({ state: 'detached' });

    let russianChecks = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname === endpoint && request.method() === 'POST'
        && request.postDataJSON()?.texts?.includes('Русский текст')) russianChecks++;
    });
    const russian = page.locator('#Russian');
    await russian.fill('Русский текст');
    await russian.blur();
    await page.waitForTimeout(1000); // Let the editor input debounce finish.
    assert.equal(russianChecks, 0);
    assert.deepEqual(errors, []);
    console.log('Published editor: authentication, Hunspell response, first suggestion, wavy underline, correction, ӕ/æ and Russian exclusion passed.');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
