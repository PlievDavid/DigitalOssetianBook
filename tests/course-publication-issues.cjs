const { randomUUID: uuid } = require('node:crypto');
const path = require('node:path');

module.exports = async function checkPublicationIssues({ api, base, page, check, out, legacySettingsId }) {
  const publish = page.getByRole('button', { name: 'Опубликовать', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Проверьте курс перед публикацией' });
  const program = page.getByRole('button', { name: 'Модули и уроки' });
  const focused = locator => locator.evaluate(el => el === document.activeElement && el.getBoundingClientRect().width > 0);
  const open = async () => { await publish.click(); await dialog.waitFor(); };
  const fix = async location => {
    await dialog.getByRole('button', { name: location }).press('Enter');
    await dialog.waitFor({ state: 'hidden' });
  };
  const create = async fields => {
    const result = await api(page, '/author/courses', 'POST', { title: 'Первые шаги в осетинском', ...fields });
    check(result.status === 201, 'Не создан черновик для проверки переходов');
    await page.goto(base + '/author/courses/' + result.data.id);
    await publish.waitFor();
    return result.data;
  };
  await page.setViewportSize({ width: 320, height: 720 });
  const legacyUrl = '/author/courses/' + legacySettingsId;
  await page.goto(base + legacyUrl);
  await open();
  check(await dialog.locator('.cs-issue').count() === 2 && await dialog.getByText('О курсе · Описание').isVisible()
    && await dialog.getByText('О курсе · Уровень').isVisible(), 'Замечания к настройкам не разделены или продублированы у блока');
  await page.screenshot({ path: path.join(out, 'publication-settings-320.png') });
  await fix(/О курсе · Уровень/);
  const level = page.getByLabel('Уровень', { exact: true });
  check(await focused(level) && await level.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return el.selectedOptions[0]?.disabled && getComputedStyle(el).outlineStyle !== 'none'
      && rect.top >= 0 && rect.bottom < document.querySelector('.cs-save-bar').getBoundingClientRect().top
      && document.documentElement.scrollWidth <= innerWidth;
  }), 'Старый уровень выглядит допустимым или фокус скрыт на телефоне');
  await page.screenshot({ path: path.join(out, 'publication-level-focus-320.png') });
  await level.selectOption('Начальный');
  await open();
  check(await dialog.locator('.cs-issue').count() === 1 && await dialog.getByText('О курсе · Описание').isVisible(),
    'Исправление уровня скрыло описание или не устранило замечание');
  await fix(/О курсе · Описание/);
  const repaired = (await api(page, legacyUrl)).data;
  check(JSON.parse(repaired.draftJson).level === 'Начальный' && !repaired.publishedVersionId,
    'Исправленный уровень не сохранился в черновике');

  // Проверяем маршрутизацию независимо от текста ошибки, в том числе ответ прежнего сервера.
  const endpoint = '**/api/v1' + legacyUrl + '/publication-issues';
  for (const [target, label] of [['theme', 'Оформление страницы'], ['authorName', 'Имя автора'],
    ['title', 'Название курса'], ['outcomes', 'Результаты обучения'], ['settings'], ['unknown']]) {
    await page.route(endpoint, route => route.fulfill({ json: [{ target, message: 'Проверьте настройки.' }] }), { times: 1 });
    await open();
    const prefix = label ? 'О курсе · ' + label : 'О курсе';
    await fix(prefix + ' Проверьте настройки. Исправить');
    const control = label ? page.getByLabel(label, { exact: true }) : page.getByRole('tab', { name: 'О курсе' });
    check(await focused(control), 'Неверный переход для ' + target);
  }

  await create({ description: '', modules: [], coverPath: '/media/course-covers/' + uuid().replaceAll('-', '') + '.png' });
  await open();
  await fix(/Программа/);
  check(await focused(page.locator('.cs-add-module')), 'Вместо добавления модуля открыты настройки курса');
  await open();
  await dialog.getByRole('button', { name: /Главное фото/ }).click();
  check(await focused(page.getByRole('button', { name: 'Заменить фото' })), 'Ошибка обложки не открыла выбор фото');
  await open();
  await fix(/Описание/);
  check(await focused(page.getByRole('textbox', { name: 'Описание', exact: true })), 'Фокус не на описании курса');
  await program.click();
  check(await program.getAttribute('aria-expanded') === 'true' && await page.locator('.cs-program').isVisible(),
    'Из настроек не раскрывается мобильная программа');

  const emptyModule = () => ({ id: uuid(), title: 'Повторение', lessons: [] });
  const greeting = () => ({ id: uuid(), title: 'Приветствие', blocks: [] });
  await create({ description: 'Первые занятия', modules: [
    emptyModule(), { id: uuid(), title: 'Знакомство', lessons: [greeting()] }, emptyModule()
  ] });
  check(await page.getByLabel('Название урока', { exact: true }).inputValue() === 'Приветствие',
    'Пустой первый модуль скрыл следующий урок');
  await open();
  check(await dialog.getByText('Добавьте урок в модуль «Повторение».', { exact: true }).count() === 2,
    'Одинаковые названия скрыли пустой модуль');
  check(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth),
    'Список ошибок шире экрана 320 px');
  await fix(/Модуль 3/);
  check(await focused(page.locator('.cs-module').nth(2).getByRole('button', { name: 'Добавить урок' })),
    'Выбран не тот одноимённый модуль');
  await open();
  await fix(/Урок 1/);
  check(await focused(page.getByRole('button', { name: 'Добавить блок' })) && await program.getAttribute('aria-expanded') === 'false',
    'Список модулей закрыл кнопку добавления блока');

  await page.setViewportSize({ width: 390, height: 844 });
  const theory = (title, text = '') => ({ id: uuid(), kind: 'theory', title, text });
  const draft = await create({ description: 'Первые занятия', modules: [
    { id: uuid(), title: 'Знакомство', lessons: [greeting(),
      { id: uuid(), title: 'Буквы Ӕ и ӕ', blocks: [theory('Буквы', 'Сравните Ӕ и ӕ.'),
        theory('Пример'), theory('Пример'), { id: uuid(), kind: 'translation', title: 'Собери фразу', text: '' }] }
    ] }
  ] });
  await program.click();
  await open();
  await page.screenshot({ path: path.join(out, 'publication-issues-390.png') });
  await fix(/Урок 2 «Буквы Ӕ и ӕ» · Блок 3/);
  const text = page.locator('.cs-block').nth(2).getByRole('textbox', { name: 'Текст объяснения' });
  check(await focused(text) && await text.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth;
  }), 'После перехода не видно редактируемое объяснение');
  await page.screenshot({ path: path.join(out, 'publication-focus-390.png') });
  await text.fill('Ӕ и ӕ');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open();
  check(await dialog.getByText(/Блок 3/).count() === 0 && await dialog.getByText(/Блок 2/).count() === 1,
    'После исправления одного блока изменились замечания к соседнему');
  await page.screenshot({ path: path.join(out, 'publication-issues-1440.png') });
  await fix(/Блок 4/);
  check(await focused(page.getByRole('button', { name: 'Выбрать упражнение', exact: true })),
    'Фокус не перешёл к выбору упражнения');
  const saved = (await api(page, '/author/courses/' + draft.id)).data;
  check(saved.draftStamp === draft.draftStamp + 1 && !saved.publishedVersionId,
    'Навигация без редактирования изменила черновик или опубликовала курс');
};
