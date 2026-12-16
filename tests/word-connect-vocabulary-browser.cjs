// Disposable local instance only. Uses fresh synthetic accounts; never point at production.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const base = process.env.ADAM_TEST_URL;
assert(base && ['localhost', '127.0.0.1'].includes(new URL(base).hostname) &&
  process.env.ADAM_WORDS_DISPOSABLE === '1', 'Specify ADAM_TEST_URL and ADAM_WORDS_DISPOSABLE=1.');
const progress = '/word-connect/1/1/vocabulary';

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'msedge' });
  try {
    const errors = [];
    async function player() {
      const p = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
      p.on('pageerror', e => errors.push(e.message));
      p.setDefaultTimeout(7500);
      await p.goto(base + '/account/register');
      await p.fill('#PublicName', 'Ученик');
      await p.fill('#Email', 'circle-' + crypto.randomUUID() + '@example.invalid');
      const pwd = 'Aa1!' + crypto.randomBytes(18).toString('base64url');
      await p.fill('#Password', pwd);
      await p.fill('#ConfirmPassword', pwd);
      await Promise.all([p.waitForURL('**/profile/avatar?onboarding=true'),
        p.getByRole('button', { name: 'Зарегистрироваться', exact: true }).click()]);
      await p.goto(base + '/games/word-connect#1');
      await p.locator('#wc-stage').waitFor();
      return p;
    }
    const post = (p, id, path = progress) => p.evaluate(async url => {
      try { return await window.AdamApi(url, { method: 'POST' }); }
      catch (error) { return error.status; }
    }, path + '/' + id);
    const saved = p => p.evaluate(url => window.AdamApi(url), progress);
    const p = await player();
    const save = p.getByRole('button', { name: 'В мой словарь: СЫФ' });
    const done = p.getByRole('button', { name: 'В словаре: СЫФ' });
    const open = async () => { await p.locator('#wc-words').click(); };
    assert.deepEqual(await saved(p), []);
    assert.equal(await post(p, 1), 404, 'Unsolved word');
    await p.locator('#wc-hint').tap();
    await p.locator('.wc-hinted').waitFor();
    assert.equal(await post(p, 1), 404, 'Hint is not a solution');
    for (const index of [2, 0, 1]) await p.locator('[data-tile="' + index + '"]').tap();
    await p.locator('#wc-submit').tap();
    await p.locator('#wc-meaning').waitFor();
    assert.equal(await post(p, 2), 404, 'Unsolved crossing');
    assert.equal(await post(p, 1, '/word-connect/1/99/vocabulary'), 404, 'Unknown version');
    assert.equal((await p.request.post(base + '/api/v1' + progress + '/1')).status(), 400, 'Missing CSRF rejected');
    const fail = route => route.fulfill({ status: 503 });
    await p.route('**' + progress, fail, { times: 1 });
    await p.locator('#wc-meaning').tap();
    await p.getByRole('button', { name: /Повторить проверку/ }).tap();
    await p.route('**' + progress + '/1', fail, { times: 1 });
    await save.tap();
    await p.locator('.wc-save-status').getByText(/не удалось сохранить/).waitFor();
    assert.deepEqual(await saved(p), []);
    await p.getByRole('button', { name: 'Повторить: СЫФ' }).press('Enter');
    await done.waitFor();
    assert(await done.isDisabled());
    assert.deepEqual(await saved(p), [1]);
    assert.deepEqual(await post(p, 1), { added: 0 }, 'Repeat should not duplicate');
    await p.reload();
    await open();
    await done.waitFor();
    const other = await player();
    assert.equal(await post(other, 1), 404, 'Another player’s solution is not accepted');
    assert.deepEqual(await saved(other), []);
    await p.goto(base + '/vocabulary/all');
    const word = p.locator('.words-row').filter({ hasText: 'сыф' });
    await word.waitFor();
    assert.equal(await word.count(), 1);
    assert.equal(await word.locator('.words-row-translation').textContent(), 'лист');
    assert.equal(await p.locator('.words-row').count(), 1);
    await p.goto(base + '/games/word-connect#1');
    await p.locator('button.wc-cell').first().press('Enter');
    await done.waitFor();
    await p.keyboard.press('Escape');
    for (const index of [1, 0, 2]) await p.locator('[data-tile="' + index + '"]').tap();
    await p.locator('#wc-submit').tap();
    await p.locator('#wc-finish').waitFor();
    const calls = [];
    p.on('request', r => { if (r.url().endsWith(progress)) calls.push(r.url()); });
    await p.locator('button.wc-cell').filter({ hasText: 'Ы' }).tap();
    await done.waitFor();
    assert.equal(calls.length, 1, 'One status request per dialog');
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    await p.route('**' + progress + '/2', async route => { await pending; await route.continue(); }, { times: 1 });
    await p.getByRole('button', { name: 'В мой словарь: ФЫС' }).tap();
    await p.keyboard.press('Escape');
    await open();
    await p.getByRole('button', { name: 'Проверяем…: ФЫС' }).waitFor();
    assert.equal(calls.length, 1, 'Reopening waits for the save');
    finish();
    await p.getByRole('button', { name: 'В словаре: ФЫС' }).waitFor();
    assert.deepEqual((await saved(p)).sort(), [1, 2]);
    for (const width of [320, 390, 768, 1366]) {
      await p.setViewportSize({ width, height: width === 320 ? 568 : 900 });
      assert(await p.locator('#wc-body').evaluate(node => node.scrollWidth <= node.clientWidth));
    }
    assert.deepEqual(errors, []);
    console.log('Word Circle → vocabulary: ownership, solved-only, CSRF, retry, save, reload, repeat, crossing, mobile, desktop OK.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
