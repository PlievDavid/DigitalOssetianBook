// Run against a local test instance with ADAM_TEST_URL and Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { levels } = require('../IronLanguage.Web/Data/word-connect/levels.json');
const base = process.env.ADAM_TEST_URL;
assert(base && ['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const output = path.resolve(__dirname, '../.run-local/word-connect');
fs.mkdirSync(output, { recursive: true });

(async () => {
  const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'msedge' }), headless: true });
  try {
    const errors = [];
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(7500);
    const el = id => page.locator('#wc-' + id);
    const tile = id => page.locator('[data-tile="' + id + '"]');
    const capture = (name, area = el('stage')) => area.screenshot({ path: path.join(output, name + '.png') });
    const check = () => page.waitForResponse(r => r.url().endsWith('/check') && r.request().method() === 'POST');
    const open = async id => {
      await el('levels').click();
      await page.locator('.wc-map button').nth(id - 1).click();
      assert.equal(await el('title').textContent(), 'Уровень ' + id + '/' + levels.length);
    };
    const screen = async (width, height) => {
      await page.setViewportSize({ width, height });
      const layout = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        guest: document.querySelector('.wc-guest').getBoundingClientRect().bottom,
        controls: document.querySelector('#wc-controls').getBoundingClientRect().bottom,
        nav: document.querySelector('.mobile-bottom-nav').getBoundingClientRect().top
      }));
      assert(layout.width <= width, 'Horizontal overflow at ' + width);
      assert(layout.controls <= (layout.nav || height) + 1, 'Wheel covered at ' + width + ': ' + JSON.stringify(layout));
      assert(layout.guest <= (layout.nav || height) + 1, 'Guest note covered at ' + width);
    };
    const points = async word => {
      const remaining = await page.locator('.wc-letter').evaluateAll(nodes => nodes.map(n => {
        const r = n.getBoundingClientRect();
        return { letter: n.textContent, x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }));
      return [...word].map(letter => {
        const i = remaining.findIndex(t => t.letter === letter);
        assert(i >= 0);
        const [{ x, y }] = remaining.splice(i, 1);
        return { x, y };
      });
    };
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
    const swipe = async (word, shot) => {
      const [first, ...rest] = await points(word);
      await touch('touchStart', first);
      for (const point of rest) await touch('touchMove', point);
      await page.waitForFunction(text => document.querySelector('#wc-note').textContent === text, word);
      if (shot) await capture(shot);
      const response = check();
      await touch('touchEnd');
      assert.equal((await response).status(), 200);
    };
    const tap = async word => {
      for (const { x, y } of await points(word)) await page.touchscreen.tap(x, y);
      const response = check();
      await el('submit').tap();
      assert.equal((await response).status(), 200);
    };
    await page.goto(base);
    await page.locator('#games a[href="/games/word-connect"]').tap();
    await el('stage').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await screen(390, 844);
    assert.equal(await page.locator('.wc-cell').count(), 5);
    const api = '/api/v1/word-connect/1/1/check';
    assert.equal((await page.request.post(base + api, { data: [2, 0, 1] })).status(), 400, 'Missing CSRF rejected');
    const initial = await page.evaluate(() => window.AdamApi('/word-connect'));
    assert.equal(initial.length, levels.length);
    assert(initial.every(l => l.words.every(w => !w.answer && !w.translation)));
    assert.equal(await page.evaluate(async () => {
      try { await window.AdamApi('/word-connect/1/1/check', { method: 'POST', body: '[2,2,1]' }); }
      catch (e) { return e.status; }
    }), 400);
    assert(await el('note').isVisible());
    assert.match(await el('note').textContent(), /Соедините буквы/);
    await el('help').click();
    for (const label of ['Звуки', 'Музыка']) {
      const setting = page.getByRole('switch', { name: label, exact: true });
      assert.equal(await setting.getAttribute('aria-checked'), 'false');
      await setting.click();
      assert.equal(await setting.getAttribute('aria-checked'), 'true');
      await setting.click();
      assert.equal(await setting.getAttribute('aria-checked'), 'false');
    }
    await capture('audio-settings-390', el('dialog'));
    await page.keyboard.press('Escape');
    assert(await el('dialog').isHidden());
    await el('hint').tap();
    await page.locator('.wc-hinted').waitFor();
    assert.equal(await el('note').textContent(), 'С · лист');
    await el('hint').tap();
    assert.equal(await page.locator('.wc-hinted').count(), 1);
    const [from, to] = await points('СЫ');
    await touch('touchStart', from);
    await touch('touchMove', to);
    await touch('touchCancel');
    assert.equal(await page.locator('.wc-letter[aria-pressed=true]').count(), 0, 'Cancelled pointer cleared');
    await tap('ЫФС');
    await page.getByText('Этого слова нет на поле', { exact: true }).waitFor();
    assert.equal(await el('progress').textContent(), 'Слова 0/2');
    await swipe('СЫФ', 'touch-390');
    await el('meaning').waitFor();
    assert.equal(await el('meaning').textContent(), 'СЫФ — лист');
    await capture('inline-390');
    await el('meaning').tap();
    assert.equal(await page.locator('.wc-definitions dd').textContent(), 'лист');
    assert.equal(await page.locator('.wc-definitions .wc-save').count(), 0);
    assert.equal(await page.locator('.wc-definitions .wc-login').getAttribute('href'), '/account/login?ReturnUrl=%2Fgames%2Fword-connect%231');
    assert.equal(await page.evaluate(async () => {
      try { await window.AdamApi('/word-connect/1/1/vocabulary/1', { method: 'POST' }); }
      catch (error) { return error.status; }
    }), 401, 'Guests can play but cannot write to vocabulary');
    await el('close').tap();

    // Подсказка должна следовать за разгадкой, даже если страницу не обновляли.
    const expectSheepHint = async () => {
      await el('hint').tap();
      await page.locator('#wc-hint:enabled').waitFor();
      assert.equal(await el('note').textContent(), 'Ф · овца');
      assert.deepEqual(await page.locator('.wc-hinted').allTextContents(), ['Ф']);
    };
    await expectSheepHint();
    await capture('next-hint-390');
    await el('note').waitFor({ state: 'hidden', timeout: 6000 });
    assert.deepEqual(await page.locator('.wc-hinted').allTextContents(), ['Ф']);
    const login = page.getByRole('link', { name: 'Войдите до начала игры, чтобы прогресс сохранялся в аккаунте.' });
    assert.equal(await login.getAttribute('href'), '/account/login?ReturnUrl=%2Fgames%2Fword-connect');
    await page.reload();
    await page.locator('button.wc-cell').first().waitFor();
    assert.equal(await el('progress').textContent(), 'Слова 1/2');
    await swipe('СЫФ');
    await page.getByText('Слово уже найдено', { exact: true }).waitFor();
    const before = await el('letters').textContent();
    await el('shuffle').tap();
    await page.getByText('Буквы перемешаны', { exact: true }).waitFor();
    assert.notEqual(await el('letters').textContent(), before);
    await expectSheepHint();
    const stageHeight = (await el('stage').boundingBox()).height;
    await tap('ФЫС');
    await el('finish').waitFor();
    assert.equal((await el('stage').boundingBox()).height, stageHeight);
    await capture('win-390');
    assert(await el('hint').isHidden());
    assert.equal(await page.locator('.wc-hinted').count(), 0);
    assert.equal(await el('result').textContent(), 'Уровень пройден!');
    assert.equal(await page.locator('button.wc-cell').count(), 5);
    await page.locator('button.wc-cell').filter({ hasText: 'Ы' }).tap();
    assert.deepEqual(await page.locator('.wc-definitions dd').allTextContents(), ['лист', 'овца']);
    await el('close').tap();
    await el('next').tap();
    await page.getByText('Уровень 2/' + levels.length, { exact: true }).waitFor();
    assert(await el('note').isHidden());
    assert.equal((await el('stage').boundingBox()).height, stageHeight);
    await open(6);
    await tap('КАРК');
    await el('meaning').waitFor();
    await open(3);
    for (const i of [2, 0, 3, 1]) await tile(i).press('Enter');
    await el('submit').press('Enter');
    await el('meaning').waitFor();
    assert.equal(await el('meaning').textContent(), 'АДӔМ — народ');
    await open(51);
    await screen(390, 844);
    await capture('hard-51-390');
    await open(50);
    await screen(320, 568);
    await capture('last-320');
    await screen(390, 844);
    await swipe('ӔХСЫР');
    await el('meaning').waitFor();
    await swipe('НЫХАС', 'chain-390');
    await page.getByText('Слова 2/6', { exact: true }).waitFor();
    await el('words').click();
    assert.deepEqual(await page.locator('.wc-definitions dd').allTextContents(), ['беседа', 'молоко']);
    await capture('meaning-390', page);
    await el('close').click();
    await open(24);
    await screen(450, 686);
    assert(await page.evaluate(() => {
      const bounds = selector => document.querySelector(selector).getBoundingClientRect();
      return bounds('#wc-stage').bottom <= bounds('.mobile-bottom-nav').top + 1 &&
        bounds('#wc-grid').bottom < bounds('#wc-wheel').top && document.documentElement.scrollHeight <= innerHeight + 1;
    }), 'The entire playing field should fit above the phone navigation');
    await screen(768, 1024);
    await open(57);
    await screen(1214, 686);
    const board = await el('grid').boundingBox();
    const wheel = await el('wheel').boundingBox();
    const stage = await el('stage').boundingBox();
    assert(stage.width >= 1200 && Math.abs(stage.y + stage.height - 686) <= 1, 'Stage should fill the window');
    assert(board.height >= 310 && board.y + board.height < wheel.y, 'Wheel should be below the large grid');
    assert(Math.abs(board.x + board.width / 2 - wheel.x - wheel.width / 2) <= 1, 'Grid and wheel should be centered');
    assert((await page.locator('.wc-cell').first().boundingBox()).height >= 42);
    await open(50);
    await screen(1366, 920);
    const [head, ...tail] = await points('АРС');
    await page.mouse.move(head.x, head.y);
    await page.mouse.down();
    for (const p of tail) await page.mouse.move(p.x, p.y, { steps: 6 });
    await capture('chain-desktop');
    await page.mouse.up();
    await page.getByText('Слова 3/6', { exact: true }).waitFor();
    await el('levels').click();
    assert.equal(await page.locator('.wc-map button').count(), levels.length);
    assert.equal(await page.locator('.wc-map button[data-state=done]').count(), 1);
    await capture('map', el('dialog'));
    await el('close').click();

    // Проходим все сетки в том же браузере, включая возврат к начатым уровням и повторы букв.
    for (const level of levels) {
      await open(level.id);
      for (const word of level.words) {
        const solved = await page.locator('button.wc-cell').evaluateAll((buttons, answer) =>
          buttons.some(b => b.getAttribute('aria-label').slice('Перевод: '.length).split(', ').includes(answer)), word.word);
        if (solved) continue;
        await page.evaluate(answer => {
          for (const key of answer) {
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
          }
        }, word.word);
        assert.equal(await el('submit').textContent(), word.word + ' · Проверить');
        await page.keyboard.press('Enter');
        await page.waitForFunction(answer => Array.from(document.querySelectorAll('button.wc-cell')).some(b =>
          b.getAttribute('aria-label').slice('Перевод: '.length).split(', ').includes(answer)), word.word);
      }
      assert(await el('finish').isVisible(), 'Не закончен уровень ' + level.id);
    }
    assert.equal(await el('result').textContent(), 'Все уровни пройдены!');
    await page.reload();
    await el('finish').waitFor();
    assert.equal(await el('result').textContent(), 'Все уровни пройдены!');
    assert.deepEqual(errors, []);
    console.log('Словесный круг: ' + levels.length + ' уровней, CSRF, свайп, отмена, нажатия, клавиатура, повтор буквы, подсказка, перевод, карта и восстановление: OK.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
