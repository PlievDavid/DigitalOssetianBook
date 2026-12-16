const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const base = process.env.ADAM_TEST_URL;
assert(base && ['127.0.0.1', 'localhost'].includes(new URL(base).hostname));

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let failCatalog = true;
    let catalogRequests = 0;
    let failAnswer = true;
    let finishListening;
    const delayedListening = new Promise(resolve => { finishListening = resolve; });
    const groupingTile = { index: 0, text: "Ӕвзаг", solved: false };
    await page.route('**/api/v1/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/v1/listening') {
        await delayedListening;
        return route.fulfill({ json: [] });
      }
      if (path === '/api/v1/catalog') {
        catalogRequests++;
        if (failCatalog) {
          failCatalog = false;
          return route.fulfill({ status: 503, json: { error: 'Тестовый сбой' } });
        }
        return route.fulfill({ json: { exercises: [
          { id: 'audio-fixture', kind: 'audio', russianPrompt: 'Я говорю' },
          ...Array.from({ length: 10 }, (_, i) =>
            ({ id: 'audio-' + i, kind: 'audio', russianPrompt: 'Аудиопазл ' + i })),
          { id: 'fixture', kind: 'translation', russianPrompt: 'Я говорю', author: 'Тестовый автор' },
          { id: 'legacy-fixture', kind: 'translation', russianPrompt: 'Я говорю' }
        ] } });
      }
      if (path === '/api/v1/exercises/audio-7/attempts') {
        return route.fulfill({ json: { attemptId: 'audio-7', card: { russianPrompt: 'Аудиопазл 7', tokens: ['ӕз'], steps: [['ӕз', 'ды', 'уыд']], words: [] } } });
      }
      if (path === '/api/v1/exercises/fixture/attempts') {
        return route.fulfill({ json: { attemptId: 'fixture', card: { russianPrompt: 'Я говорю', tokens: ['ӕз', 'дзурын'], words: [] } } });
      }
      if (path === '/api/v1/attempts/fixture/answer') {
        assert.deepEqual(route.request().postDataJSON(), { tokenIndices: [0, 1] });
        if (failAnswer) {
          failAnswer = false;
          return route.fulfill({ status: 503, json: { error: 'Тестовый сбой' } });
        }
        return route.fulfill({ json: { correct: true, expectedAnswer: 'ӕз дзурын' } });
      }
      if (path === '/api/v1/groupings') return route.fulfill({ json: [{ id: 'fixture', title: 'Группы слов' }] });
      if (path === '/api/v1/groupings/fixture/sessions') {
        return route.fulfill({ json: { sessionId: 'fixture', title: 'Группы слов', groups: ['Языки', 'Другое'],
          tiles: [groupingTile], placed: 0, total: 1, finished: false, words: [] } });
      }
      if (path === '/api/v1/groupings/sessions/fixture/check') {
        assert.deepEqual(route.request().postDataJSON(), { wordIndex: 0, groupIndex: 0 });
        return route.fulfill({ json: { correct: true, tiles: [{ ...groupingTile, solved: true, group: 0 }],
          placed: 1, total: 1, finished: true } });
      }
      return route.continue();
    });
    await page.setViewportSize({ width: 320, height: 700 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(base + '/translate');
    await page.getByRole('button', { name: 'Повторить загрузку' }).click();
    const cards = page.locator('#exercise-list .exercise-entry');
    await cards.nth(1).waitFor();
    assert.deepEqual(await cards.locator('.exercise-card-meta').allTextContents(),
      ['Автор: Тестовый автор', 'Автор не указан']);
    const cardHeight = (await cards.first().boundingBox()).height;
    await cards.first().getByRole('button', { name: 'Скопировать номер задания «Я говорю»' }).click();
    await cards.first().getByRole('status').getByText('Скопировано').waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'fixture');
    assert.equal((await cards.first().boundingBox()).height, cardHeight);
    assert(await page.locator('#exercise-play').isHidden());
    await cards.first().getByText('Скопировано', { exact: true }).waitFor({ state: 'hidden' });
    await cards.first().getByRole('button', { name: 'Я говорю', exact: true }).press('Enter');
    const tiles = page.locator('#exercise-tiles button');
    await tiles.first().waitFor();
    assert.equal(await page.locator('#exercise-avatar').count(), 0);
    await tiles.first().press('Enter');
    assert.equal(await page.locator(':focus').textContent(), 'дзурын');
    await page.keyboard.press('Enter');
    const submit = page.getByRole('button', { name: 'Проверить ответ', exact: true });
    assert.equal(await page.locator(':focus').textContent(), 'Проверить ответ');
    await page.keyboard.press('Enter');
    const result = page.locator('#exercise-picked + #exercise-result');
    await result.getByText('Не удалось проверить ответ. Попробуйте ещё раз.', { exact: true }).waitFor();
    assert.deepEqual(await page.locator('#exercise-picked button').allTextContents(), ['ӕз', 'дзурын']);
    assert.equal(await page.locator('#exercise-picked.is-correct').count(), 0);
    await submit.press('Enter');
    await result.getByText('Отлично! Фраза собрана верно.', { exact: false }).waitFor();
    assert(await page.locator('#exercise-picked.is-correct').isVisible());
    assert(!(await result.innerText()).includes('Правильный ответ:'));
    assert(await submit.isHidden());
    assert.equal(await result.evaluate(el => el.getAnimations().length), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    for (const width of [320, 1230]) {
      await page.setViewportSize({ width, height: 678 });
      await page.goto(base + '/audio-puzzles');
      const selected = page.getByRole('button', { name: 'Аудиопазл 7', exact: true });
      await selected.scrollIntoViewIfNeeded();
      const scroll = await page.evaluate(() => scrollY);
      assert(scroll > 0);
      const requests = catalogRequests;
      await selected.press('Enter');
      await page.locator('#exercise-play').waitFor();
      assert.equal(await page.locator('#exercise-avatar').count(), 0);
      await page.locator('#exercise-back').press('Enter');
      await selected.waitFor();
      assert(await selected.evaluate(el => el === document.activeElement));
      assert.equal(await page.evaluate(() => scrollY), scroll);
      assert.equal(catalogRequests, requests);
    }
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(base + '/grouping');
    const groupingCard = page.locator('#grouping-list .exercise-choice');
    await groupingCard.waitFor();
    const bounds = await groupingCard.boundingBox();
    await groupingCard.click({ position: { x: bounds.width - 8, y: bounds.height - 8 } });
    await page.getByRole('button', { name: 'Ӕвзаг', exact: true }).press('Enter');
    assert.equal(await page.locator('.grouping-group.is-target').count(), 2);
    await page.getByRole('button', { name: 'Положить выбранное слово в группу «Языки»' }).press('Enter');
    const placed = page.locator('[data-group="0"] .grouping-placed');
    await placed.waitFor();
    assert.equal(await placed.textContent(), 'Ӕвзаг');
    assert.equal(await placed.evaluate(el => el.getAnimations().length), 0);
    assert.equal(await page.locator('.grouping-group.is-target').count(), 0);
    try {
      await page.goto(base + '/listening');
      await page.locator('.section-heading-banner').getByRole('heading', { name: 'Аудирование' }).waitFor();
      const loading = page.locator('#listening-status[aria-busy=true]');
      assert.equal(await loading.textContent(), '');
    } finally {
      finishListening();
    }
    const empty = page.locator('#listening-status .exercise-empty');
    await empty.getByText('Пока нет опубликованных заданий.').waitFor();
    assert.equal(await page.locator('#listening-status').getAttribute('aria-busy'), null);
    assert.match(await empty.locator('.exercise-empty-icon use').getAttribute('href'), /#assignment$/);
    await page.waitForFunction(() => [...document.querySelectorAll('.section-symbol use, .exercise-empty-icon use')]
      .every(icon => icon.getBBox().width > 0));
    const centered = await empty.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      const parent = el.parentElement.getBoundingClientRect();
      return Math.abs((bounds.left + bounds.right) - (parent.left + parent.right)) <= 2;
    });
    assert(centered);
    await empty.getByRole('link', { name: 'Все задания' }).click();
    await page.waitForURL(base + '/exercises');

    // The surrounding player is localized, not the author's prompt or answers.
    await page.locator('.ui-language summary:visible').click();
    await Promise.all([page.waitForEvent('load'), page.locator('.ui-language button[value="os"]:visible').click()]);
    await page.goto(base + '/audio-puzzles');
    await page.getByRole('button', { name: 'Аудиопазл 7', exact: true }).press('Enter');
    await page.locator('#exercise-play').waitFor();
    assert.equal(await page.locator('#exercise-prompt').textContent(), 'Аудиопазл 7');
    assert.equal(await page.locator('#exercise-options-label').textContent(), 'Дзырд равзар');
    assert.equal(await page.locator('#exercise-progress').textContent(), 'Дзырд 1 / 1');
    assert.deepEqual(await page.locator('#exercise-options .word-tile').allTextContents(), ['ӕз', 'ды', 'уыд']);
    assert.deepEqual(errors, []);
    console.log('Exercise UX passed: catalog retry, keyboard focus, answer retry, inline result, grouping, reduced motion and 320 px.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
