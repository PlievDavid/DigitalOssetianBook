// Проверяем именно touchStart: обычный .click() не воспроизводит системную подсветку.
module.exports = async function touchFeedback({ api, base, browser, author, id, check, errors }) {
  async function press(control, cancel = false) {
    const page = control.page();
    const cdp = await page.context().newCDPSession(page);
    try {
      await control.waitFor();
      const { x, y, name } = await control.evaluate(el => {
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, name: el.textContent.trim() };
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      check(await control.evaluate(el => {
        const style = getComputedStyle(el);
        return style.webkitTapHighlightColor === 'rgba(0, 0, 0, 0)' && style.boxShadow.includes('inset');
      }), 'У элемента нет своей подсветки при касании: ' + name);
      await cdp.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
      check(await page.locator('[data-touch-pressed]').count() === 0, 'Залипло нажатие: ' + name);
    } finally { await cdp.detach(); }
  }

  async function copy(control) {
    const page = control.page();
    await control.selectText();
    const selected = await control.evaluate(el => {
      if (getComputedStyle(el).userSelect === 'none') return '';
      return el instanceof HTMLInputElement ? el.value.slice(el.selectionStart, el.selectionEnd) : getSelection().toString();
    });
    await page.keyboard.press('Control+c');
    check(selected.trim() && (await page.evaluate(() => navigator.clipboard.readText())).trim() === selected.trim(),
      'Нельзя выделить и скопировать текст: ' + control);
  }

  const storageState = await author.storageState();
  for (const width of [320, 390]) {
    const phone = { viewport: { width, height: width === 320 ? 720 : 844 }, isMobile: true, hasTouch: true };
    const editor = await browser.newPage({ ...phone, storageState });
    const guest = await browser.newPage(phone);
    for (const page of [editor, guest]) {
      page.on('pageerror', error => errors.push(error.message));
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    }
    try {
      await editor.bringToFront();
      await editor.goto(base + '/profile/avatar');
      const background = editor.getByRole('button', { name: 'Фон', exact: true });
      await press(editor.locator('.mobile-bottom-nav a[href="/courses"]'), true);
      await press(background, true);
      check(await background.getAttribute('aria-expanded') === 'false', 'Отмена касания сменила раздел');
      await press(background);
      const snow = editor.locator('label[for="avatar-Background-snow"]');
      await press(snow);
      check(await editor.locator('#avatar-Background-snow').isChecked(), 'Касание плитки не изменило фон');
      await editor.getByRole('button', { name: 'Аксессуары', exact: true }).press('Tab');
      check(await background.evaluate(el => el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineWidth) > 0),
        'После касания пропал видимый клавиатурный фокус');

      await editor.goto(base + '/author/courses/' + id);
      await press(editor.getByRole('tab', { name: 'О курсе' }));
      await copy(editor.getByLabel('Название курса', { exact: true }));
      const word = await api(editor, '/word-review/words', 'POST', { ossetian: 'фыссын', russian: 'писать' });
      check(word.status === 200, 'Не удалось подготовить слово для проверки копирования');
      await editor.goto(base + '/vocabulary/all');
      await copy(editor.locator('.words-row-translation').first());

      await guest.bringToFront();
      await guest.goto(base + '/courses/' + id);
      await guest.getByRole('button', { name: 'Начать курс', exact: true }).tap();
      await guest.waitForURL(/courses\/sessions\//);
      await copy(guest.locator('.cr-block-content .cr-text'));
      await press(guest.getByRole('button', { name: 'Продолжить', exact: true }));
      await press(guest.locator('#exercise-tiles button').first());
      await guest.locator('#exercise-picked button').waitFor();
      check(await guest.locator('#exercise-picked button').count() === 1, 'Нажатие должно выбрать одно слово');
    } finally { await editor.close(); await guest.close(); }
  }
};
