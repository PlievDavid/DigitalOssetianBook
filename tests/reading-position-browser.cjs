// Exercise the real reader against token/position fixtures without changing a database.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const script = fs.readFileSync(path.join(__dirname, '../IronLanguage.Web/wwwroot/js/reading.js'), 'utf8');
const html = `<!doctype html><meta charset="utf-8"><section id="reading-app" class="reading-preview">
<p id="reading-status"></p><div id="reading-library"><span id="reading-count"></span><div id="reading-library-grid"></div></div>
<article id="reading-story" hidden><button id="reading-back">К чтению</button><h1 id="reading-title" tabindex="-1"></h1><p id="reading-authors"></p>
<div id="reading-chapters"></div><p id="reading-draft-notice"></p><button id="reading-smaller">А−</button><button id="reading-larger">А+</button>
<button data-reading-language="ru">Перевод</button><button data-reading-language="os">Оригинал</button>
<div id="reading-flow" class="reading-flow"></div></article>
<aside id="reading-word-panel" hidden><h2 id="reading-word-title"></h2><div id="reading-word-definition"></div><button id="reading-word-close">Закрыть</button></aside></section>`;
(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'msedge', headless: true });
  try {
    for (const width of [390, 1280]) {
      for (const [index, expected] of [[0, null], [1, 1], [2, 2], [3, 4], [5, 4]]) {
        const page = await browser.newPage({ viewport: { width, height: 844 } });
        const errors = []; page.on('pageerror', error => errors.push(error.message));
        await page.setContent(html);
        await page.evaluate(index => {
          const tokens = ['Ӕз', ',', ' ', '\n', 'Фӕлмӕн', '\n'].map(text => ({ text, wordId: null }));
          const book = { id: 'book', title: 'Проверка', authors: 'Автор', translationReviewed: true, illustrations: [],
            chapters: [{ id: 'chapter', title: 'Глава', tokens, translation: '' }] };
          window.AdamAuthenticated = true;
          window.AdamBookCover = { create: () => document.createElement('div') };
          window.savedRequests = [];
          window.AdamApi = async (url, options) => {
            if (options?.method === 'PUT') { savedRequests.push({ url, options }); return {}; }
            if (url === '/books') return [book];
            if (url === '/words') return [];
            if (url.endsWith('/position')) return { chapterId: 'chapter', tokenIndex: index };
            return book;
          };
          window.restoredToken = null;
          const scroll = Element.prototype.scrollIntoView;
          Element.prototype.scrollIntoView = function(options) { window.restoredToken = Number(this.dataset.tokenIndex); scroll.call(this, options); };
        }, index);
        await page.addScriptTag({ content: script });
        await page.locator('.reading-card').click();
        await page.locator('#reading-story').waitFor({ state: 'visible' });
        assert.equal(await page.evaluate(() => restoredToken), expected, `Wrong restored token: ${index}, width ${width}`);
        assert.equal(await page.locator('#reading-flow [data-token-index="1"]').textContent(), ',');
        assert.equal(await page.locator('#reading-flow [data-token-index="2"]').textContent(), ' ');
        assert.equal(await page.locator('#reading-flow [data-token-index="1"]').getAttribute('role'), null);
        assert.equal(await page.locator('#reading-flow [data-token-index="2"]').getAttribute('tabindex'), null);
        assert.equal(await page.locator('.reading-word').count(), 2);
        assert.deepEqual(await page.evaluate(() => savedRequests), []);
        await page.locator('.reading-word').last().focus(); await page.keyboard.press('Enter');
        await page.locator('#reading-word-panel').waitFor({ state: 'visible' });
        assert.equal(await page.locator('#reading-word-title').textContent(), 'Фӕлмӕн');
        assert.deepEqual(await page.evaluate(() => savedRequests), [], 'Открытие словаря изменило закладку');
        assert.deepEqual(errors, []);
        await page.close();
      }
    }
    for (const width of [320, 390]) await checkScroll(browser, width, true);
    await checkScroll(browser, 320, false);
    await checkSuggestions(browser);
    console.log('Reading position passed: legacy tokens, scroll, reflow, dictionary, immediate return, chapters and guest.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });

async function checkScroll(browser, width, signedIn) {
  const page = await browser.newPage({ viewport: { width, height: width === 320 ? 568 : 844 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  // Local origin for history.replaceState when returning to the catalog.
  await page.route('http://127.0.0.1/reading', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto('http://127.0.0.1/reading');
  await page.addStyleTag({ path: path.join(__dirname, '../IronLanguage.Web/wwwroot/css/reading-preview.css') });
  await page.evaluate(signedIn => {
    const lines = Array.from({ length: 60 }, (_, i) => 'Строка ' + (i + 1));
    const chapters = ['A', 'B'].map(id => ({
      id, title: id, translation: lines.join('\n'),
      tokens: lines.flatMap(text => [{ text }, { text: '\n' }]).slice(0, -1)
    }));
    const book = { id: 'book', title: 'Книга', authors: 'Автор', translationReviewed: true, chapters };
    window.AdamAuthenticated = signedIn;
    window.AdamBookCover = { create: () => document.createElement('div') };
    window.writes = [];
    let saved = null;
    window.AdamApi = async (url, options) => {
      if (url === '/books') return [book];
      if (url === '/words') return [];
      if (url === '/books/book') return book;
      if (!signedIn || url !== '/books/book/position') { writes.push('unexpected: ' + url); return; }
      if (options?.method !== 'PUT') return saved;
      const payload = JSON.parse(options.body);
      writes.push(payload);
      await new Promise(resolve => setTimeout(resolve, 120));
      saved = payload;
    };
  }, signedIn);
  await page.addScriptTag({ content: script });
  const open = async () => { await page.locator('.reading-card').click(); await page.locator('#reading-story').waitFor(); };
  const writes = () => page.evaluate(() => window.writes);
  const onScreen = index => page.locator('[data-token-index="' + index + '"]').evaluate(el => {
    const rect = el.getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight;
  });
  await open();
  await page.keyboard.press('End');
  await page.waitForFunction(() => window.scrollY > 0);
  await page.waitForTimeout(500);
  assert.deepEqual(await writes(), signedIn ? [{ chapterId: 'A', tokenIndex: 118 }] : []);
  await page.locator('.reading-word').last().click();
  await page.locator('#reading-word-panel').waitFor();
  await page.keyboard.press('Escape');
  // Возврат к кнопке наверху за несколько кадров не должен стереть место чтения.
  await page.evaluate(async () => {
    const end = scrollY;
    for (let i = 5; i >= 0; i--) { scrollTo(0, end * i / 6); await new Promise(requestAnimationFrame); }
  });
  await page.locator('#reading-back').click();
  await open();
  assert.equal(await onScreen(118), signedIn);
  if (signedIn) {
    await page.locator('#reading-larger').click();
    await page.setViewportSize({ width: width === 320 ? 390 : 320, height: 640 });
    await page.waitForTimeout(500);
    assert(await onScreen(118));
    assert.equal((await writes()).length, 1, 'Восстановление или перевёрстка сдвинули закладку');

    // Скролл без паузы и повторный вход до завершения PUT.
    await page.evaluate(async () => {
      for (const y of [300, 500, 930]) { scrollTo(0, y); await new Promise(requestAnimationFrame); }
      document.getElementById('reading-back').click();
    });
    await open();
    const log = await writes();
    assert.equal(log.length, 2, 'Потерян последний якорь или записаны промежуточные движения');
    assert(log[1].tokenIndex > 0 && log[1].tokenIndex < 118 && await onScreen(log[1].tokenIndex));

    await page.locator('[data-chapter-id="B"]').click();
    await page.getByRole('button', { name: 'Перевод' }).click();
    await page.keyboard.press('End');
    await page.waitForFunction(() => writes.length === 4);
    await page.locator('#reading-back').click();
    await open();
    assert.equal(await page.locator('[aria-current=true]').textContent(), 'B');
    assert.deepEqual((await writes()).slice(2), [{ chapterId: 'B', tokenIndex: 0 }, { chapterId: 'B', tokenIndex: 118 }]);
    await page.getByRole('button', { name: 'Оригинал' }).click();
    assert(await onScreen(118));
  } else assert.deepEqual(await writes(), [], 'Гостевой читатель обратился к личной позиции');
  assert.deepEqual(errors, []);
  await page.close();
}

async function checkSuggestions(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  await page.setContent(html);
  await page.evaluate(() => {
    window.AdamAuthenticated = false;
    window.AdamBookCover = { create: () => document.createElement('div') };
    // Two exact senses, then several near matches including accent and alphabet variants.
    const dictionary = ['фӕзына', 'фӕзына', 'фæзы́нд', 'фӕзынд', 'фæзы́нын', 'фæзы́нын']
      .map((ossetian, id) => ({ id, ossetian, russianHeadword: 'значение ' + id }));
    const matches = dictionary.map(({ id }) => ({ senseId: id, approximate: id >= 2 }));
    const tokens = [{ text: 'фӕзына', matches }, { text: ' ' }, { text: 'фӕзына', matches: matches.slice(0, 2) }];
    const book = { id: 'book', title: 'Проверка', dictionary,
      chapters: [{ id: 'chapter', title: 'Глава', tokens, translation: '' }] };
    window.AdamApi = async url => url === '/books' ? [book] : url === '/words' ? [] : book;
  });
  await page.addScriptTag({ path: path.join(__dirname, '../IronLanguage.Web/wwwroot/js/exercise-ux.js') });
  await page.addScriptTag({ content: script });
  await page.locator('.reading-card').click();
  await page.locator('.reading-word').first().click();
  const visible = page.locator('#reading-word-definition details:visible summary');
  const more = page.locator('#reading-word-definition .dictionary-more');
  const first = ['значение 0', 'значение 1', 'Возможно: фæзы́нд — значение 2', 'Возможно: фæзы́нын — значение 4'];
  assert.deepEqual(await visible.allTextContents(), first);
  await more.press('Enter');
  assert.equal(await more.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(await visible.allTextContents(), [...first, 'Возможно: фӕзынд — значение 3', 'Возможно: фæзы́нын — значение 5']);
  await more.click();
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(await visible.allTextContents(), first);
  await page.locator('.reading-word').last().click();
  assert.equal(await more.count(), 0);
  assert.deepEqual(await visible.allTextContents(), first.slice(0, 2));
  await page.close();
}
