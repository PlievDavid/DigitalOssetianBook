// Read-only local check against a published, translated text. Mutations below are browser fixtures only.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.ADAM_TEST_URL;
assert(base && ['localhost', '127.0.0.1'].includes(new URL(base).hostname));
(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    const catalog = await (await page.request.get(base + '/api/v1/books')).json();
    const item = catalog.find(book => book.translationCount && book.chapterIds.length === 1);
    assert(item, 'Нужна опубликованная книга с переводом из reading-seed');
    const endpoint = base + '/api/v1/books/' + item.id;
    const open = async () => {
      await page.goto(base + '/books');
      assert.equal(new URL(page.url()).pathname, '/reading');
      const response = page.waitForResponse(r => r.url() === endpoint);
      await page.locator('#reading-library-grid [data-book-id="' + item.id + '"]').click();
      const book = await (await response).json();
      await page.locator('#reading-flow .reading-word').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      return book;
    };
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const book = await open(), chapter = book.chapters[0];
    const original = chapter.tokens.map(token => token.text).join('');
    const translated = chapter.translation.replace(/\r\n?/g, '\n');
    const originals = page.locator('#reading-flow .reading-line-original:not(:has(.reading-line-original))');
    const translations = page.locator('#reading-flow .reading-line-translation');
    const lines = async locator => (await locator.allTextContents()).join('\n');
    assert(translated && original.split('\n').length > 1 && original.split('\n').length === translated.split('\n').length);
    for (const width of [320, 360, 498, 600, 700, 701, 768, 1024, 1280, 1480, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      for (const size of [null, '40px']) {
        const style = size ? await page.addStyleTag({ content: '#reading-flow {font-size:' + size + '}' }) : null;
        await settle();
        assert.equal(await lines(originals), original, 'Original text/spacing changed');
        assert.equal(await lines(translations), translated, 'Translation changed');
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow at ' + width);
        assert.equal(await translations.first().isVisible(), width > 700, 'Translation visibility at ' + width);
        if (width <= 700) {
          const centers = await originals.first().evaluate(el => {
            const text = el.getBoundingClientRect();
            const pane = document.getElementById('reading-flow').getBoundingClientRect();
            return [text.left + text.width / 2, pane.left + pane.width / 2];
          });
          assert(Math.abs(centers[0] - centers[1]) < 1, 'Original block not centered at ' + width);
          assert(await originals.first().evaluate(el => !el.style.minHeight));
        } else {
          const boxes = locator => locator.evaluateAll(els => els.map(el => {
            const rect = el.getBoundingClientRect(); return [rect.top, rect.height];
          }));
          const left = await boxes(originals), right = await boxes(translations);
          assert(left.length > 1);
          left.forEach((row, i) => row.forEach((v, k) => assert(Math.abs(v - right[i][k]) < 1, 'Misaligned row ' + i + ' at ' + width)));
        }
        if (style) await style.evaluate(el => el.remove());
      }
    }
    await page.locator('.reading-word').first().focus();
    await page.keyboard.press('Enter');
    assert(await page.locator('#reading-word-panel').isVisible());
    assert.equal(await page.locator('.reading-word.is-current').count(), 1);
    await page.keyboard.press('Escape');
    assert(await page.locator('#reading-word-panel').isHidden());
    assert.equal(await page.locator('.reading-word.is-current').count(), 0);

    // An entry near the mobile navigation must stay readable without moving the bookmark.
    await page.setViewportSize({ width: 320, height: 568 }); await settle();
    const lastWord = page.locator('#reading-flow .reading-word').last();
    await lastWord.evaluate(word => {
      const bottom = document.querySelector('.mobile-bottom-nav').getBoundingClientRect().top;
      window.scrollBy({ top: word.getBoundingClientRect().bottom - bottom + 32, behavior: 'instant' });
      word.focus({ preventScroll: true });
    });
    const beforeHint = await page.evaluate(() => scrollY);
    await page.keyboard.press('Enter'); await settle();
    const hint = await page.locator('#reading-word-panel').boundingBox();
    const selected = await lastWord.boundingBox();
    assert(hint && Math.max(selected.y - hint.y - hint.height, hint.y - selected.y - selected.height) >= 8,
      'Dictionary card obscures the selected word');
    assert.equal(await page.evaluate(() => scrollY), beforeHint);
    await page.keyboard.press('Escape');
    assert(await lastWord.evaluate(word => word === document.activeElement));

    // Native grid stretches the paired translation without a JS scan of the chapter.
    await page.setViewportSize({ width: 1280, height: 800 }); await settle();
    await page.evaluate(() => {
      window.rowMeasurements = 0;
      const originalRect = Element.prototype.getBoundingClientRect;
      window.restoreRowMeasurements = () => { Element.prototype.getBoundingClientRect = originalRect; };
      Element.prototype.getBoundingClientRect = function () {
        if (this.matches('.reading-line-original,.reading-line-translation')) window.rowMeasurements++;
        return originalRect.call(this);
      };
      document.querySelector('#reading-flow .reading-line-original').style.minHeight = '150px';
    });
    await settle();
    assert.equal(await translations.first().evaluate(el => el.offsetHeight), 150);
    assert((await page.evaluate(() => window.rowMeasurements)) <= 4, 'A row resize measures only its pair');
    await page.evaluate(() => { window.restoreRowMeasurements(); document.querySelector('#reading-flow .reading-line-original').style.minHeight = ''; });

    for (const translation of [translated.split('\n').slice(0, -1).join('\n'), '']) {
      await page.route(endpoint, route => route.fulfill({ json: { ...book, chapters: [{ ...chapter, translation }] } }));
      await open(); await settle();
      assert.equal(await lines(originals), original);
      assert.equal(await translations.first().isVisible(), !!translation);
      if (translation) {
        assert.equal(await translations.count(), 1);
        assert.equal(await translations.first().textContent(), translation);
      } else {
        assert(await page.locator('.reading-column-headings').isHidden());
      }
      await page.unroute(endpoint);
    }
    assert.deepEqual(errors, []);
    console.log('Reader lines: 11 widths, text 40px, whitespace, aligned pairs, keyboard dictionary, translation fallbacks, /books redirect.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
