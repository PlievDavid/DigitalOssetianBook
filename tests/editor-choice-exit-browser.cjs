// Runs against the disposable PostgreSQL schema and editor account from CourseVersionChecks --browser.
const path = require('node:path');

module.exports = async function choiceExit({ browser, author, base, check, out }) {
  const storageState = await author.storageState();
  for (const [width, height] of [[320, 568], [390, 844], [1440, 960]]) {
    const mobile = width < 600;
    const context = await browser.newContext({ storageState, viewport: { width, height },
      hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      const errors = [], nativeDialogs = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('dialog', dialog => nativeDialogs.push({ type: dialog.type(), dismissed: dialog.dismiss() }));
      const menu = page.locator('.compact-site-menu');
      const exit = menu.locator('a[href="/courses"]');
      const dialog = page.getByRole('dialog', { name: 'Выйти из редактора?' });
      const stay = dialog.getByRole('button', { name: 'Остаться' });
      const open = page.locator('main a[href="/editor/new/choice"]');
      const rows = page.locator('#listening-option-rows .editor-listening-option');
      const checks = rows.locator('input[name=CorrectOptions]');
      const submit = page.getByRole('button', { name: 'Сохранить черновик', exact: true });
      const content = () => page.locator('form.editor-form').evaluate(form => {
        const data = new FormData(form);
        data.delete('__RequestVerificationToken');
        return JSON.stringify([...data]);
      });
      const shoot = name => page.screenshot({ path: path.join(out, 'choice-exit-' + name + '-' + width + '.png') });
      const tryExit = async () => {
        if (await menu.getAttribute('open') === null) {
          const trigger = menu.locator('summary');
          if (mobile) await trigger.tap(); else await trigger.click();
        }
        if (mobile) await exit.tap(); else await exit.click();
      };

      await page.goto(base + '/editor');
      await open.click();
      await page.fill('#RussianPrompt', 'Что относится к природе?');
      await page.fill('#listening-option-1', 'Вода');
      await page.fill('#listening-option-2', 'Стол');
      await page.click('#listening-add-option');
      await page.fill('#listening-option-3', 'Лист');
      await checks.first().check();
      await checks.last().check();
      await page.fill('#Explanation', 'Выберите два слова.');
      const expected = await content();
      await page.locator('#listening-options-editor').evaluate(el => el.scrollIntoView({ block: 'center' }));
      await tryExit();
      await dialog.waitFor();
      check(await stay.evaluate(button => button === document.activeElement), 'Фокус предупреждения должен быть на кнопке «Остаться»');
      check(await dialog.evaluate(box => box.scrollWidth <= box.clientWidth && box.getBoundingClientRect().bottom <= innerHeight),
        'Предупреждение вышло за экран ' + width);
      await shoot('dialog');
      await stay.click();
      check(!await dialog.isVisible() && await content() === expected, 'При отмене выхода изменились условия задания');
      check(await exit.evaluate(link => link === document.activeElement), 'Выход не вернул фокус на исходную ссылку');
      await page.locator('#listening-options-editor').evaluate(el => el.scrollIntoView({ block: 'center' }));
      await shoot('kept');
      if (await menu.getAttribute('open') !== null) await page.keyboard.press('Escape');

      await page.locator('main a.back-link').click();
      await dialog.waitFor();
      await page.keyboard.press('Escape');
      check(!await dialog.isVisible() && await content() === expected, 'Escape не вернул прежнее задание');
      await Promise.all([page.waitForEvent('dialog'), page.evaluate(() => history.back())]);
      await nativeDialogs[0].dismissed;
      check(nativeDialogs.length === 1 && nativeDialogs[0].type === 'beforeunload' && await content() === expected, 'Системное «Назад» не защитило правки');

      // Both browser-side and server-side validation must leave protection in place.
      if (width === 390) {
        await page.fill('#RussianPrompt', '');
        await submit.click();
        await tryExit();
        await stay.click();
        await page.fill('#RussianPrompt', 'Что относится к природе?');
        await checks.first().uncheck();
        await checks.last().uncheck();
        await submit.click();
        await page.locator('form.editor-form .validation-summary-errors').waitFor();
        await tryExit();
        await stay.click();
        await checks.first().check();
        await checks.last().check();
      }
      await submit.click();
      await page.waitForURL(/\/editor\/choice\/[\da-f-]+\/preview$/);
      await page.locator('main a[href^="/editor/draft/choice/"]').click();
      check(await content() === expected, 'После сохранения изменились порядок, текст или верные ответы');
      await page.locator('.editor-form-actions a').click();
      await page.waitForURL(base + '/editor');

      // Structural edits count even if no text changed. Reverting them restores a clean form.
      await open.click();
      await page.click('#listening-add-option');
      await tryExit();
      await stay.click();
      await rows.last().locator('.listening-remove').click();
      await checks.first().check();
      await tryExit();
      await stay.click();
      await checks.first().uncheck();
      await tryExit();
      await page.waitForURL(base + '/courses');
      await page.goto(base + '/editor/new/choice');
      await page.fill('#RussianPrompt', 'Вопрос без сохранения');
      await tryExit();
      await dialog.getByRole('button', { name: 'Выйти без сохранения' }).click();
      await page.waitForURL(base + '/courses');
      check(nativeDialogs.length === 1 && errors.length === 0,
        'Лишнее предупреждение или ошибка при сохранении, выходе или чистой форме: ' + errors.join('; '));
    } finally { await context.close(); }
  }
};
