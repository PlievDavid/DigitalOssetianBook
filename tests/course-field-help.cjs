const { randomUUID: uuid } = require('node:crypto');
const path = require('node:path');

module.exports = async function checkCourseHelp({ api, base, page, browser, author, check, out }) {
  const hint = (scope, field) => scope.getByRole('button', { name: 'Подсказка: ' + field, exact: true });
  const inViewport = el => {
    const rect = el.getBoundingClientRect();
    return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight
      && document.documentElement.scrollWidth <= innerWidth;
  };
  await page.goto(base + '/author/courses');
  await page.getByRole('button', { name: 'Создать курс', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Новый курс' });
  const title = dialog.getByLabel('Название курса', { exact: true });
  const results = hint(dialog, 'Результаты обучения');
  const tip = dialog.getByRole('tooltip');
  await title.fill('Осетинский с нуля');
  check(await tip.count() === 0, 'Подсказка открылась без запроса');
  await results.hover();
  check((await tip.textContent()).includes('сможет') && await tip.evaluate(inViewport), 'Наведение не объясняет результаты обучения');
  await page.screenshot({ path: path.join(out, 'course-help-create-1440.png') });
  await dialog.getByRole('heading').hover();
  check(await tip.count() === 0, 'Подсказка осталась после ухода указателя');
  await dialog.locator('label').filter({ hasText: 'Название курса' }).click();
  check(await title.evaluate(el => el === document.activeElement), 'Подпись не переводит фокус в название курса');
  await title.press('Tab');
  check(await results.evaluate(el => el === document.activeElement) && await tip.count() === 1,
    'Подсказку в форме создания нельзя прочитать с клавиатуры');
  await page.keyboard.press('Escape');
  check(await dialog.isVisible() && await tip.count() === 0 && await results.evaluate(el => el === document.activeElement),
    'Escape закрыл окно курса или потерял фокус');
  await page.keyboard.press('Enter');
  check(await tip.count() === 1 && await title.inputValue() === 'Осетинский с нуля', 'Enter на вопросе отправил или очистил форму');
  await page.keyboard.press('Tab');
  check(await tip.count() === 0, 'Tab не закрыл подсказку');
  await dialog.getByRole('button', { name: 'Отмена' }).click();

  const draft = { title: 'Осетинский с нуля', description: 'Первые занятия для начинающих.',
    outcomes: 'Поздороваться, представиться и спросить имя собеседника.',
    modules: [{ id: uuid(), title: 'Знакомство', lessons: [{ id: uuid(), title: 'Приветствие',
      blocks: [{ id: uuid(), kind: 'theory', title: 'Буквы', text: 'Сравните Ӕ и ӕ.' }] }] }] };
  const course = (await api(page, '/author/courses', 'POST', draft)).data;
  const url = '/author/courses/' + course.id;
  await page.goto(base + url);
  await hint(page, 'Название урока').hover();
  check(await page.getByRole('tooltip').count() === 1, 'Нет подсказки у названия урока');
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  await hint(page, 'Текст объяснения').click();
  check(await page.getByRole('tooltip').count() === 1, 'Не открылась подсказка к тексту блока');
  await page.getByRole('tab', { name: 'О курсе' }).click();
  const order = hint(page, 'Порядок уроков');
  await order.evaluate(button => button.scrollIntoView({ block: 'center' }));
  await order.hover();
  const settingsTip = page.getByRole('tooltip');
  check((await settingsTip.textContent()).includes('Строго по порядку') && await settingsTip.evaluate(inViewport),
    'Подсказка не объясняет порядок уроков');
  check(await settingsTip.getAttribute('id') === await page.getByLabel('Порядок уроков', { exact: true }).getAttribute('aria-describedby'),
    'Подсказка не связана с полем');
  await page.screenshot({ path: path.join(out, 'course-help-1440.png') });
  await page.keyboard.press('Escape');
  check(await settingsTip.count() === 0, 'Escape не закрыл подсказку при наведении');

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    storageState: await author.storageState() });
  try {
    for (const fallback of [false, true]) {
      const mobile = await phone.newPage();
      const errors = [];
      mobile.on('pageerror', e => errors.push(e.message));
      if (fallback) await mobile.addInitScript(() => {
        // Chromium без методов и селектора Popover API, как в старом WebKit.
        for (const key of ['popover', 'showPopover', 'hidePopover', 'togglePopover']) delete HTMLElement.prototype[key];
        for (const [proto, key] of [[Document.prototype, 'querySelector'], [Element.prototype, 'matches']]) {
          const original = proto[key];
          proto[key] = function (selector) {
            if (String(selector).includes(':popover-open')) throw new SyntaxError('Нет поддержки :popover-open');
            return original.apply(this, arguments);
          };
        }
      });
      await mobile.goto(base + url);
      await mobile.getByRole('tab', { name: 'О курсе' }).tap();
      const orderHelp = hint(mobile, 'Порядок уроков');
      const mobileTip = mobile.getByRole('tooltip');
      await orderHelp.evaluate(button => button.scrollIntoView({ block: 'center' }));
      const before = await orderHelp.boundingBox();
      check(await mobileTip.count() === 0, 'Текст подсказок виден до касания');
      await orderHelp.tap();
      check(await mobileTip.count() === 1 && await mobileTip.evaluate(inViewport) && (await orderHelp.boundingBox()).height >= 40,
        'Подсказка на телефоне недоступна с первого касания');
      const orderField = mobile.getByLabel('Порядок уроков', { exact: true });
      const fieldBox = await orderField.boundingBox();
      const tipBox = await mobileTip.boundingBox();
      check((await orderHelp.boundingBox()).y === before.y && (tipBox.y + tipBox.height <= before.y ||
        tipBox.y >= fieldBox.y + fieldBox.height), 'Подсказка сдвинула форму или закрыла поле');
      await mobile.screenshot({ path: path.join(out, fallback ? 'course-help-fallback-390.png' : 'course-help-390.png') });
      await orderHelp.tap();
      check(await mobileTip.count() === 0, 'Повторное касание не закрывает подсказку');
      await mobile.setViewportSize({ width: 320, height: 720 });
      await orderHelp.evaluate(button => button.scrollIntoView({ block: 'center' }));
      await hint(mobile, 'Уровень').tap();
      await orderHelp.tap();
      check(await mobileTip.count() === 1 && await mobileTip.evaluate(inViewport) && (await mobileTip.textContent()).includes('Строго по порядку'),
        'На 320 px видны две подсказки или текст за краем экрана');
      if (fallback) await mobile.screenshot({ path: path.join(out, 'course-help-fallback-320.png') });
      const level = mobile.getByLabel('Уровень', { exact: true });
      await level.tap({ trial: true, timeout: 2000 });
      await hint(mobile, 'Уровень').tap({ timeout: 2000 });
      check(await mobileTip.count() === 1 && (await mobileTip.textContent()).includes('уровень'), 'Подсказка перекрыла соседний вопрос');
      await mobile.locator('.cs-settings-heading').tap();
      check(await mobileTip.count() === 0, 'Касание вне подсказки не закрывает её');

      if (fallback) {
        await mobile.goto(base + '/author/courses');
        await mobile.getByRole('button', { name: 'Создать курс', exact: true }).tap();
        const modal = mobile.getByRole('dialog', { name: 'Новый курс' });
        await modal.getByLabel('Название курса', { exact: true }).press('Tab');
        check(await mobileTip.count() === 1 && await mobileTip.evaluate(inViewport), 'Без Popover API не работает Tab');
        check(await hint(modal, 'Результаты обучения').evaluate(el => el.matches(':focus-visible')
          && getComputedStyle(el).outlineStyle !== 'none'), 'Не виден фокус на вопросе');
        await mobile.keyboard.press('Escape');
        check(await modal.isVisible() && await mobileTip.count() === 0, 'Без Popover API Escape закрыл окно курса');
      }
      check(errors.length === 0, 'Ошибки подсказок: ' + errors.join('; '));
      await mobile.close();
    }
  } finally { await phone.close(); }
  check((await api(page, url)).data.draftStamp === course.draftStamp, 'Просмотр подсказок изменил черновик');
};
