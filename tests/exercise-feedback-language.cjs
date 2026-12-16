// Use the published listening fixture, including its real player, audio and answer endpoint.
module.exports = async function checkFeedback({ browser, base, check, out }) {
  const page = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce', isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const result = page.locator('#listening-result');
  const open = async () => {
    await page.getByRole('button', { name: 'Проверка подписи', exact: true }).click();
    await page.locator('#listening-options button:enabled').first().waitFor();
  };
  const geometry = () => page.locator('#listening-question, #listening-options').evaluateAll(elements => elements.map(el => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return [left, top + scrollY, width, height].map(Math.round);
  }));
  try {
    const cdp = await page.context().newCDPSession(page);
    for (const [mode, width, expected, lang] of [
      ['digor', 320, 'Раст!', 'os'], ['kudar', 390, 'Верно!', 'ru'],
      ['iron', 390, 'Раст у!', 'os'], ['ru', 320, 'Верно!', 'ru']
    ]) {
      await page.setViewportSize({ width, height: 844 });
      await page.context().addCookies([
        { name: 'Adam.UiTooltips', value: 'on', url: base },
        { name: 'Adam.UiLanguage', value: mode === 'ru' ? 'ru' : 'os', url: base },
        { name: 'Adam.UiOsVariant', value: mode === 'ru' ? 'digor' : mode, url: base }
      ]);
      await page.goto(base + '/listening');
      await open();
      await page.evaluate(() => document.fonts.ready);
      const before = await geometry();
      // Hold the real request briefly so the intermediate announcement can be inspected too.
      let resume;
      const gate = new Promise(resolve => { resume = resolve; });
      await page.route('**/api/v1/listening/attempts/*/answer', async route => {
        await gate; await route.continue();
      }, { times: 1 });
      try {
        await page.locator('#listening-options button').nth(2).press('Enter');
        await result.waitFor();
        check(await result.getAttribute('lang') === (mode === 'iron' ? 'os' : 'ru'), 'Язык ожидания: ' + mode);
      } finally { resume(); }
      await page.locator('#listening-result.is-correct').waitFor();
      check(await result.innerText() === expected && await result.getAttribute('lang') === lang, 'Язык результата: ' + mode);
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#listening-result' });
      const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId });
      check(nodes.some(n => n.role.value === 'status' && n.properties.some(p => p.name === 'live' && p.value.value === 'polite')) &&
        nodes.some(n => n.role.value === 'StaticText' && n.name.value === expected), 'Нет доступного сообщения: ' + mode);
      check(JSON.stringify(before) === JSON.stringify(await geometry()) &&
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Сдвинулся вопрос или варианты: ' + mode);
      check(await page.locator('#listening-transcript').textContent() === 'Слово' &&
        await page.locator('#listening-explanation').textContent() === 'ПЕРЕВОД' &&
        await page.locator('#listening-transcript[lang], #listening-explanation[lang], #listening-options span[lang]').count() === 0,
        'Текст автора не должен обрабатываться как подпись: ' + mode);
      check(await page.locator('#listening-transcript[data-ui-key], #listening-explanation[data-ui-key], #listening-options [data-ui-key]').count() === 0,
        'Подсказки не должны раскрывать ответы или переводить текст автора: ' + mode);
      check(await result.getAttribute('data-ui-key') === (mode === 'kudar' ? null : 'Верно!'),
        'Неверный ключ перевода результата: ' + mode);
      if (mode !== 'digor') continue;
      await page.screenshot({ path: out + '/listening-feedback-digor.png', animations: 'disabled' });
      await page.locator('#listening-back').click();
      await open();
      await page.locator('#listening-options button').first().click();
      await page.locator('#listening-result.is-incorrect').waitFor();
      check(await result.getAttribute('lang') === null && await result.locator('[lang=ru]').count() === 2 &&
        await result.innerText() === 'Неверно. Правильный ответ: Игры.', 'Язык старого ответа перешёл на русские подписи или текст задания');
    }
    check(!errors.length, 'Ошибки динамических сообщений: ' + errors.join('; '));
  } finally { await page.close(); }
};
