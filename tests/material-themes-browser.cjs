const path = require('node:path');

// Reuse the live course fixture, but never change the main test's cookies, drafts or theme.
module.exports = async function materialThemes({ browser, author, learner, base, session, editor, check, out }) {
  const contexts = [];
  async function openFor(as) {
    const cookies = as ? await as.cookies() : [];
    const context = await browser.newContext({
      storageState: { cookies, origins: [] }, viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce', hasTouch: true
    });
    contexts.push(context);
    await context.addInitScript(() => {
      // Record the first renderable frame, not just the attributes after load.
      function firstFrame() {
        const root = document.documentElement, frame = document.querySelector('.site-frame');
        if (!frame || !getComputedStyle(root).getPropertyValue('--theme-surface')) return requestAnimationFrame(firstFrame);
        window.firstTheme = [
          root.dataset.palette, root.dataset.mode,
          getComputedStyle(document.body).backgroundColor, getComputedStyle(frame).backgroundColor
        ];
      }
      requestAnimationFrame(firstFrame);
    });
    return context.newPage();
  }

  const settings = '/settings/appearance';
  const radio = (p, value) => p.locator('#appearance-settings input[value="' + value + '"]');
  const capture = (p, name) => p.screenshot({ path: path.join(out, 'theme-' + name + '.png'), animations: 'disabled' });
  const viewports = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 960 }];
  const palettes = ['green', 'blue', 'terracotta'];
  const modes = ['light', 'dark'];

  function verify({ palette, mode, selectors, first }) {
    const root = document.documentElement, frame = document.querySelector('.site-frame');
    const styles = getComputedStyle(root);
    const rgb = value => value.match(/[\d.]+/g).slice(0, 3).map(Number);
    const lum = values => values.reduce((sum, n, i) =>
      sum + [.2126, .7152, .0722][i] * (n <= 10.31 ? n / 3294.6 : ((n / 255 + .055) / 1.055) ** 2.4), .05);
    const contrast = (a, b) => Math.max(lum(a) / lum(b), lum(b) / lum(a));
    const role = name => styles.getPropertyValue('--md-sys-color-' + name).trim().slice(1)
      .replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3').match(/../g).map(n => Number.parseInt(n, 16));
    const bg = getComputedStyle(document.body).backgroundColor, surface = getComputedStyle(frame).backgroundColor;
    if (root.dataset.palette !== palette || root.dataset.mode !== mode) return 'Не восстановлена тема';
    if (first && String(window.firstTheme) !== String([palette, mode, bg, surface])) return 'Тема сменилась после первого кадра';
    const paper = palette === 'green' && mode === 'light' && innerWidth < 600;
    if (String(rgb(surface)) !== String(role(paper ? 'surface-container-low' : 'surface')) ||
        String(rgb(bg)) !== String(role(paper ? 'surface-container-low' : 'background'))) return 'Неверный фон';
    if (root.scrollWidth > innerWidth + 1) return 'Горизонтальная прокрутка';
    if (document.querySelector('.appearance-page')) {
      for (const pair of ['primary', 'secondary', 'tertiary', 'primary-container', 'secondary-container',
        'tertiary-container', 'error', 'error-container', 'surface', 'success-container']) {
        if (contrast(role(pair), role('on-' + pair)) < 4.5) return 'Низкий контраст ' + pair;
      }
      for (const background of ['surface', 'surface-container', 'primary-container']) {
        if (contrast(role('focus'), role(background)) < 3) return 'Слабый контур фокуса';
        if (contrast(role('on-surface-variant'), role(background)) < 4.5) return 'Бледный вторичный текст';
      }
    }
    for (const selector of selectors) {
      const elements = [...document.querySelectorAll(selector)].filter(e => e.getClientRects().length);
      if (!elements.length) return 'Не видно ' + selector;
      for (const element of elements) {
        let parent = element;
        while (parent !== document.body && getComputedStyle(parent).backgroundColor === 'rgba(0, 0, 0, 0)' &&
               getComputedStyle(parent).backgroundImage === 'none') parent = parent.parentElement;
        const style = getComputedStyle(parent);
        const stops = style.backgroundImage.match(/rgb\([^)]+\)/g) || [style.backgroundColor];
        if (stops.some(stop => contrast(rgb(getComputedStyle(element).color), rgb(stop)) < 4.5))
          return 'Слабый контраст ' + selector;
      }
    }
    return '';
  }

  try {
    const guest = await openFor();
    await guest.goto(base + '/account/login');
    await guest.getByRole('link', { name: 'Оформление' }).click();
    await guest.waitForURL(base + settings);
    check(await radio(guest, 'green').isChecked() && await radio(guest, 'light').isChecked(), 'Новому посетителю нужна зелёная светлая тема');
    await guest.evaluate(() => localStorage.setItem('adam.appearance', '{'));
    await guest.reload();
    check(await radio(guest, 'green').isChecked() && await radio(guest, 'light').isChecked(), 'Повреждённое значение не сброшено');
    await guest.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked'); } }));
    await guest.reload();
    await radio(guest, 'dark').tap();
    check(await guest.locator('#appearance-status').innerText().then(text => text.includes('запретил')), 'Нет сообщения о блокировке хранилища');

    const p = await openFor(learner), a = await openFor(author);
    await p.goto(base + '/');
    await p.locator('.mobile-bottom-nav a[href="/profile"]').tap();
    await p.getByRole('link', { name: /^Оформление/ }).tap();
    await p.waitForURL(base + settings);
    await radio(p, 'light').focus();
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Tab');
    await p.keyboard.press('ArrowRight');
    check(await radio(p, 'dark').isChecked() && await radio(p, 'blue').isChecked(), 'Два выбора с клавиатуры');
    check(await radio(p, 'blue').evaluate(input => input === document.activeElement &&
      getComputedStyle(input.nextElementSibling).outlineStyle === 'solid'), 'Клавиатурный фокус невидим');
    const otherTab = await p.context().newPage();
    await otherTab.goto(base + settings);
    await radio(p, 'terracotta').tap();
    await otherTab.waitForSelector('html[data-palette="terracotta"][data-mode="dark"]');
    check(await radio(otherTab, 'terracotta').isChecked(), 'В соседней вкладке старое значение');
    await otherTab.close();

    for (const mode of modes) for (const palette of palettes) {
      const name = palette + '-' + mode;
      for (const page of [p, a]) {
        await page.goto(base + settings);
        await radio(page, mode).check();
        await radio(page, palette).check();
        await page.reload();
        check(await radio(page, mode).isChecked() && await radio(page, palette).isChecked(), 'Перезагрузка: ' + name);
      }
      for (const [page, url, area, selectors] of [
        [p, base + settings, 'settings', ['.appearance-option', '#appearance-status']],
        [p, base + '/', 'home', ['.home-hero .theme-button-primary', '.home-shell .format-card h3']],
        [p, session, 'lesson', ['.cv-player-header .cv-step']],
        [a, editor, 'studio', ['.cs-primary', '.cs-save-bar .cs-save-bar-button']]
      ]) {
        for (const viewport of viewports) {
          await page.setViewportSize(viewport);
          await page.goto(url);
          await page.locator(selectors[0]).first().waitFor();
          await page.waitForFunction(() => !!window.firstTheme);
          await page.evaluate(() => document.fonts.ready);
          const targets = viewport.width < 600 ? [...selectors, '.mobile-bottom-nav a'] : selectors;
          const reason = await page.evaluate(verify, { palette, mode, selectors: targets, first: true });
          check(!reason, [name, area, viewport.width, reason].join(' '));
          if (viewport.width === 390 && ['settings', 'home'].includes(area)) await capture(page, area + '-' + name);
        }
        if (area === 'studio') {
          await a.locator('.cs-add-block').first().click();
          await a.locator('.cs-block-choice').first().waitFor();
          const reason = await a.evaluate(verify, { palette, mode, selectors: ['.cs-block-choice'] });
          check(!reason, name + ' окно блоков: ' + reason);
          await a.keyboard.press('Escape');
          // Only open and dismiss the confirmation. The destructive action must not become a normal primary.
          await a.getByRole('button', { name: 'Действия с курсом', exact: true }).click();
          await a.getByRole('button', { name: 'Удалить курс', exact: true }).click();
          const action = a.locator('.cs-delete-dialog .cs-delete-course');
          await action.waitFor();
          check(await action.evaluate(button => {
            const probe = document.createElement('span');
            probe.style.color = 'var(--md-sys-color-error)';
            button.append(probe);
            const matches = getComputedStyle(button).backgroundColor === getComputedStyle(probe).color;
            probe.remove();
            return matches;
          }), name + ' пропал предупреждающий цвет');
          await a.keyboard.press('Escape');
        }
      }
    }
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
};
