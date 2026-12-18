// Headless browser regression for the same lesson shell across theory and practice.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { randomUUID } = require('node:crypto');

const base = process.env.ADAM_TEST_URL;
assert(base && ['localhost', '127.0.0.1'].includes(new URL(base).hostname),
  'Set ADAM_TEST_URL to a disposable local application');

const ids = Object.fromEntries(['course', 'lesson', 'session', 'preview', 'first', 'word', 'last'].map(key => [key, randomUUID()]));
const first = { id: ids.first, kind: 'theory', title: 'Первое объяснение',
  text: 'Короткое объяснение на одной странице.',
  theoryImages: [{
    url: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="100%" height="100%" fill="lightgreen"/></svg>'),
    alt: 'Тестовая иллюстрация', caption: 'Подпись к изображению', alignment: 'left'
  }]
};
const word = { id: ids.word, kind: 'word', title: 'Слово дня',
  practice: { complete: true, board: { ossetian: 'фӕндыр', russian: 'Музыкальный инструмент' } }
};
const last = { id: ids.last, kind: 'theory', title: 'Объяснение после задания',
  text: Array(80).fill('Длинное объяснение не должно пропадать или обрезаться.').join('\n')
};
const blocks = [first, word, last];
const steps = blocks.map(b => ({ id: b.id, title: b.title, available: true, completed: true }));
const state = (id, block) => ({
  id, courseId: ids.course, lessonId: ids.lesson, preview: id === ids.preview,
  title: 'Урок: теория и упражнение', steps, lessons: [{
    id: ids.lesson, title: 'Урок: теория и упражнение', module: 'Модуль', available: true,
    completedBlocks: 3, totalBlocks: 3
  }],
  count: blocks.length, block, viewStep: blocks.indexOf(block)
});

(async () => {
  const launch = process.platform === 'win32' ? { channel: 'msedge' } : {};
  const browser = await chromium.launch(launch);
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/v1/course-sessions/**', route => {
      const url = new URL(route.request().url());
      const id = url.pathname.split('/')[4];
      if (![ids.session, ids.preview].includes(id)) return route.continue();
      if (url.pathname.includes('/comments')) return route.fulfill({ json: { threads: [] } });
      if (route.request().method() !== 'GET') return route.fulfill({ json: {} });
      return route.fulfill({ json: state(id, blocks.find(b => b.id === url.searchParams.get('block')) ?? first) });
    });
    const lesson = id => new URL('/courses/sessions/' + id, base).href;
    await page.goto(lesson(ids.session));
    const shared = page.locator('.cv-player[data-compact-lesson]');
    await shared.waitFor();
    const header = shared.locator('.cv-player-header.has-compact-nav');
    assert.equal(await header.locator('.cv-lesson-nav .back-link').count(), 1);
    assert.equal(await header.locator('nav.cv-steps').count(), 1);
    const split = shared.locator('.cv-theory-card .cv-theory-split');
    const desktop = await split.evaluate(el => getComputedStyle(el).gridTemplateColumns);
    assert.equal(desktop.split(' ').length, 2);
    await page.getByRole('img', { name: first.theoryImages[0].alt }).waitFor();
    const full = shared.locator('.cv-lesson-nav button.compact-fullscreen');
    if (await page.evaluate(() => Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen))) {
      await full.waitFor({ state: 'visible' });
      await full.click();
      await page.waitForFunction(() => document.fullscreenElement !== null);
      await full.click();
      await page.waitForFunction(() => document.fullscreenElement === null);
      assert(await split.isVisible());
    }
    for (const [width, height] of [[1280, 720], [1366, 768], [1536, 864], [1920, 1080], [2560, 1440], [768, 1024], [360, 800], [390, 844]]) {
      await page.setViewportSize({ width, height });
      const overflow = await page.evaluate(() => document.scrollingElement.scrollWidth > innerWidth);
      assert.equal(overflow, false, `Theory overflows at ${width}x${height}`);
      assert(await header.isVisible());
    }
    const mobile = await split.evaluate(el => getComputedStyle(el).gridTemplateColumns);
    assert.equal(mobile, 'none');
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth > innerWidth), false);
    await page.locator('.cv-theory-actions > .button.primary').click();
    await page.locator('.cv-exercise-block').waitFor();
    assert(await header.isVisible());
    await page.locator('.cv-exercise-actions > .button.primary').click();
    await page.getByRole('heading', { name: last.title, exact: true }).waitFor();
    assert(await header.isVisible());
    await page.waitForFunction(() => document.activeElement?.textContent === 'Объяснение после задания');
    assert(await page.evaluate(() => window.scrollY < 3 && document.scrollingElement.scrollHeight > innerHeight));
    await page.locator('.cv-theory-actions > .button.secondary').click();
    await page.locator('.cv-exercise-block').waitFor();
    await page.goto(lesson(ids.preview));
    await page.locator('.cv-theory-card').waitFor();
    assert.equal(await shared.count(), 0, 'Preview must not be confused with a progressing lesson');
    await page.locator('body.compact-workspace:not(.compact-practice) .cv-player[data-compact-course-preview]').waitFor();
    assert(await page.locator('.site-header .brand').isVisible());
    assert(await page.locator('.cv-lesson-nav .back-link').isVisible());
    assert.equal(await page.locator('.cv-player-guest').count(), 0);
    assert.deepEqual(errors, []);
    console.log('Compact course theory: desktop/mobile media, fullscreen, theory–practice–theory, focus and preview isolation passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
