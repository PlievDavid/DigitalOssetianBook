// The real /reading page and scripts, with a guest-only, local book fixture. No database writes.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.ADAM_TEST_URL;
assert(base && ['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const books = Array.from({ length: 5 }, (_, i) => ({
  id: 'book-' + i, title: i === 4 ? 'Ӕ'.repeat(75) : 'Книга ' + i,
  authors: 'Имя автора', difficulty: 'Начальный', chapterIds: ['a', 'b', 'c'], translationCount: 1
}));
const parts = books[0].chapterIds.map((id, i) => ({
  id, title: 'Часть ' + (i + 1), tokens: [{ text: 'Ӕз' }], translation: i === 0 ? 'Я' : ''
}));

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'msedge', headless: true });
  try {
    for (const width of [320, 390, 700, 1024, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: width === 320 ? 568 : 844 }, hasTouch: true });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      let catalog = books;
      await page.route('**/api/v1/books**', route => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() !== 'GET' || path.endsWith('/position')) errors.push('Guest read or wrote an account bookmark');
        if (path === '/api/v1/books') return route.fulfill({ json: catalog });
        const book = catalog.find(b => path === '/api/v1/books/' + b.id);
        return book ? route.fulfill({ json: { ...book, chapters: parts, translationReviewed: true } }) : route.fulfill({ status: 404 });
      });
      const list = page.locator('#reading-library'), story = page.locator('#reading-story');
      const cards = page.locator('#reading-library-grid button'), recent = page.locator('.reading-continue');
      const current = page.locator('#reading-current'), next = page.locator('#reading-next');
      const back = async () => { await page.locator('#reading-back').tap(); await list.waitFor(); };
      const fits = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.goto(base);
      await page.locator('.reading-flow a').first().click();
      await cards.first().waitFor();
      assert.equal(await recent.count(), 0);
      assert.equal(await cards.count(), 5);
      assert.equal((await cards.first().innerText()).split('Имя автора').length, 2);
      await fits();
      await cards.last().tap(); await story.waitFor();
      await fits();
      const bounds = await story.boundingBox(), shell = await page.locator('#reading-app').boundingBox();
      assert(Math.abs(bounds.width - shell.width) < 1, 'Reader width at ' + width);
      assert(Math.abs(bounds.x + bounds.width / 2 - shell.x - shell.width / 2) < 1, 'Reader center at ' + width);
      await next.tap();
      assert((await current.innerText()).includes('Часть 2'));
      assert(await page.locator('.reading-language').isHidden());
      const flow = await page.locator('#reading-flow').boundingBox();
      assert(flow.width <= Math.min(760, shell.width) + 1, 'Single-language line length at ' + width);
      assert(Math.abs(flow.x + flow.width / 2 - shell.x - shell.width / 2) < 1, 'Single-language text centered at ' + width);
      await page.goBack(); await list.waitFor();
      assert.equal(new URL(page.url()).pathname, '/reading');
      assert(await cards.last().evaluate(el => document.activeElement === el && el.getBoundingClientRect().bottom > 0
        && el.getBoundingClientRect().top < innerHeight - 70));
      assert((await recent.first().innerText()).includes('Глава 2'));
      await page.goForward(); await story.waitFor();
      assert((await current.innerText()).includes('Часть 2'));
      await page.reload(); await story.waitFor();
      assert((await current.innerText()).includes('Часть 2'));
      await next.tap(); assert(await next.isHidden());
      await back(); await recent.first().tap(); await story.waitFor();
      assert((await current.innerText()).includes('Часть 3'));
      await current.focus(); await page.keyboard.press('Enter');
      await page.locator('[data-chapter-id="a"]').focus(); await page.keyboard.press('Enter');
      assert(await current.evaluate(el => document.activeElement === el));
      assert((await current.innerText()).includes('Часть 1'));
      await back();
      for (const i of [1, 2, 3, 1]) {
        await cards.nth(i).tap(); await story.waitFor(); await back();
      }
      assert.deepEqual(await recent.evaluateAll(nodes => nodes.map(n => n.dataset.bookId)), ['book-1', 'book-3', 'book-2']);
      await fits();
      await page.goto(base); await page.goto(base + '/reading#book-0'); await story.waitFor(); await back();
      assert.equal(page.url(), base + '/reading', 'Shared link left the catalogue');
      catalog = []; await page.reload();
      await page.locator('#reading-status').filter({ hasText: 'Здесь появятся книги' }).waitFor();
      assert(await page.locator('#reading-recent').isHidden());
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('Reading library: 5 widths, long titles, guest chapters, recents, reload, keyboard, Back/Forward, direct link, empty shelf.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
