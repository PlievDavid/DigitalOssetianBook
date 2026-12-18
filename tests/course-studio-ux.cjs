const { randomUUID: uuid } = require('node:crypto');

module.exports = async function checkCourseStudio({ api, base, page, check, author, browser }) {
  const button = (parent, name) => parent.getByRole('button', { name, exact: true });
  const focused = locator => locator.evaluate(el => el === document.activeElement);
  const reachable = locator => locator.evaluate(el => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    const x = (left + right) / 2;
    return top >= 0 && bottom <= innerHeight && left >= 0 && right <= innerWidth
      && [top + 3, bottom - 3].every(y => el.contains(document.elementFromPoint(x, y)));
  });
  const create = async modules => {
    const result = await api(page, '/author/courses', 'POST', { title: 'Осетинский с нуля', description: '', modules });
    check(result.status === 201, 'Не удалось создать черновик без описания');
    return '/author/courses/' + result.data.id;
  };

  const storageState = await author.storageState();
  for (const viewport of [{ width: 320, height: 720 }, { width: 390, height: 844 }]) {
    const phone = await browser.newPage({ viewport, hasTouch: true, isMobile: true, storageState });
    const errors = [];
    phone.on('pageerror', e => errors.push(e.message));
    try {
      const course = await create([]);
      await phone.goto(base + course);
      const settings = phone.locator('.cs-settings-form');
      await settings.waitFor();
      await phone.evaluate(() => document.fonts.ready);
      const description = settings.getByLabel('Описание', { exact: true });
      check(await reachable(description) && await description.evaluate(el =>
        el.getBoundingClientRect().bottom < document.querySelector('.cs-cover-settings').getBoundingClientRect().top),
        'Описание перекрыто или расположено после обложки: ' + viewport.width);
      await button(phone, 'Добавить модуль').tap();
      const dialog = phone.getByRole('dialog');
      check(await focused(dialog.getByLabel('Название модуля', { exact: true })), 'Фокус не на названии модуля');
      await button(dialog, 'Продолжить').tap();
      const add = button(phone, 'Добавить блок');
      await add.waitFor();
      check(await reachable(add) && await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Первый блок не помещается на экране: ' + viewport.width);
      await add.tap();
      const choices = dialog.locator('.cs-block-choice');
      check(await choices.evaluateAll(rows => {
        const labels = rows.map(row => row.querySelector('small')?.textContent);
        return labels.length >= 12 && labels.every(text => text && text !== 'Упражнение из библиотеки')
          && labels.length === new Set(labels).size
          && rows.every(row => row.getBoundingClientRect().height >= 44);
      }), 'Пропали форматы, подписи повторяются или кнопки слишком малы');
      check(await reachable(dialog.getByRole('button', { name: /Видеопазл/ })), 'Видеопазл недоступен на телефоне');
      const enlarged = await phone.addStyleTag({ content: 'html { font-size: 24px !important; }' });
      await choices.last().focus();
      check(await reachable(choices.last()) && await dialog.evaluate(el => el.scrollWidth <= el.clientWidth),
        'При крупном шрифте нельзя выбрать последний формат');
      await enlarged.evaluate(el => el.remove());
      await phone.keyboard.press('Escape');
      check(await focused(add), 'Escape не вернул фокус на добавление блока');
      await add.tap();
      await dialog.getByRole('button', { name: /Собери фразу/ }).tap();
      const first = dialog.locator('.cs-material-item').first();
      await first.waitFor();
      check(await focused(dialog.locator('h2')) && await reachable(button(dialog, 'Создать упражнение'))
        && await reachable(button(first, 'Добавить')) && await reachable(first.locator('summary')),
        'При открытии библиотеки недоступен выбор или открылся поиск: ' + viewport.width);
      const search = dialog.getByLabel('Найти упражнение');
      await search.fill('Фраза');
      await button(dialog, 'Очистить поиск').tap();
      check(await focused(search) && !await search.inputValue(), 'Не очищается поиск в библиотеке');
      await phone.keyboard.press('Escape');
      check(await focused(add), 'После библиотеки фокус потерян');
      await button(phone, 'Сохранить').tap();
      await phone.locator('.cs-context').getByText('Все изменения сохранены').waitFor();
      check(!errors.length, 'Ошибки конструктора на телефоне: ' + errors.join('; '));
    } finally { await phone.close(); }
  }

  const lesson = title => ({ id: uuid(), title, blocks: [{ id: uuid(), title, kind: 'theory', text: 'Пример из урока' }] });
  const second = lesson('Как представиться?');
  const course = await create([{ id: uuid(), title: 'Знакомство', lessons: [lesson('Приветствие'), second] }]);
  const editor = base + course + '?lesson=' + second.id;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(editor);
  const selected = page.locator('.cs-lesson[aria-current="true"]');
  const heading = page.locator('.cs-lesson-heading');
  const description = page.getByRole('dialog').getByLabel('Описание', { exact: true });
  const preview = button(page, 'Предпросмотр');
  await preview.click();
  const next = button(page, 'Сохранить и посмотреть');
  check(await description.evaluate(el => {
    const ids = el.getAttribute('aria-describedby')?.split(' ') ?? [];
    return ids.includes('cs-preview-error') && ids.some(id => document.getElementById(id)?.matches('[role=tooltip]'));
  }), 'Предпросмотр должен связывать описание и с подсказкой, и с ошибкой');
  await description.fill('   ');
  await next.click();
  const warning = page.getByRole('dialog').getByRole('alert');
  check(await focused(description) && await description.getAttribute('aria-invalid') === 'true'
    && await warning.isVisible() && (await warning.innerText()).includes('Заполните описание'),
    'Пустое описание не проверено перед предпросмотром');
  await description.fill('Первые слова при знакомстве');
  check(await description.getAttribute('aria-invalid') === null && !await warning.isVisible()
    && await page.locator('#cs-preview-error').textContent() === '',
    'При повторном вводе осталось замечание о пустом описании');
  await next.click();
  const back = page.getByRole('link', { name: /В конструктор/ }).first();
  await back.waitFor();
  check(await page.locator('.cv-player-card h2').textContent() === second.title && await back.evaluate(a => a.href) === editor,
    'Предпросмотр открыт не на выбранном уроке или потерян адрес возврата');
  await button(page, 'Продолжить').click();
  await page.getByRole('link', { name: 'Вернуться в конструктор' }).click();
  await heading.waitFor();
  check(await focused(heading) && (await selected.innerText()).includes(second.title),
    'После завершения предпросмотра потеряно выделение или фокус второго урока');
  await page.keyboard.press('Tab');
  check(await focused(page.locator('.cs-lesson-title')), 'Tab не переводит фокус к названию урока');
  await page.keyboard.press('Tab');
  check(await focused(button(heading, 'Подсказка: Название урока')) && await heading.getByRole('tooltip').isVisible(),
    'Подсказка к названию урока недоступна с клавиатуры');
  await page.keyboard.press('Escape');
  const saved = (await api(page, course)).data;
  check(!saved.publishedVersionId && JSON.parse(saved.draftJson).description === 'Первые слова при знакомстве',
    'Описание не сохранено в черновике или предпросмотр опубликовал курс');
  await page.goto(base + course + '?lesson=' + uuid());
  await page.getByText('Этого урока больше нет', { exact: false }).waitFor();
  check(!await selected.count() && await preview.isDisabled() && !new URL(page.url()).searchParams.has('lesson'),
    'Ссылка на удалённый урок незаметно открыла другой');
  await page.locator('.cs-lesson').last().click();
  check(await preview.isEnabled() && await page.locator('.cs-lesson-title').inputValue() === second.title,
    'Нельзя продолжить работу после возврата к удалённому уроку');

  const longLesson = lesson('Говорим по-осетински');
  longLesson.blocks = Array.from({ length: 32 }, (_, i) => ({
    id: uuid(), title: 'Пример ' + (i + 1), kind: 'theory', text: 'Прочитайте пример.'
  }));
  const eightSteps = lesson('У двери магазина');
  eightSteps.blocks = longLesson.blocks.slice(0, 8).map(block => ({ ...block, id: uuid() }));
  const created = await api(page, '/author/courses', 'POST', {
    title: 'Первые фразы', description: 'Проверка длинного урока',
    modules: [{ id: uuid(), title: 'Начинаем разговор', lessons: [longLesson, eightSteps] }]
  });
  check(created.status === 201, 'Не создан курс с длинным уроком');
  const path = '/courses/' + created.data.id;
  check((await api(page, '/author' + path + '/publish', 'POST', { stamp: 0, reviewed: true })).status === 200,
    'Не опубликован курс с длинным уроком');
  const session = await api(page, path + '/lessons/' + longLesson.id + '/sessions', 'POST', {});
  const phone = await browser.newPage({ storageState, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  try {
    await phone.goto(base + '/author' + path);
    const toolbar = phone.locator('.cs-block-head').first();
    await toolbar.waitFor();
    await phone.evaluate(() => document.fonts.ready);
    for (const width of [320, 390, 768, 1440]) {
      await phone.setViewportSize({ width, height: 820 });
      check(await toolbar.evaluate(row => {
        const [edit, more] = [...row.querySelectorAll('button')].map(b => b.getBoundingClientRect());
        return edit.top === more.top && more.right <= row.getBoundingClientRect().right + 1
          && edit.height >= 44 && more.width >= 44 && more.height >= 44 && document.documentElement.scrollWidth <= innerWidth;
      }), 'Действия блока не вмещаются в одну строку: ' + width);
      if (width > 700) check(await phone.locator('.cs-save-bar').evaluate(bar =>
        bar.getBoundingClientRect().left >= document.querySelector('.cs-program').getBoundingClientRect().right - 1),
        'Сохранение перекрывает колонку модулей: ' + width);
    }
    await phone.setViewportSize({ width: 320, height: 680 });
    await phone.goto(base + '/courses/sessions/' + session.data.id);
    const picker = phone.locator('.cv-step-picker > summary');
    await picker.waitFor();
    check(await reachable(picker) && await reachable(button(phone, 'Продолжить')) &&
      await phone.locator('.cv-content-tab').evaluate(el => el.getBoundingClientRect().bottom <=
        document.querySelector('.cv-player-header').getBoundingClientRect().top), 'Навигация вытеснила или перекрыла урок');
    await picker.press('Enter');
    check(await phone.locator('.cv-step:visible').count() === 32, 'Доступны не все шаги урока');
    await phone.locator('.cv-step').last().tap();
    await phone.getByRole('heading', { name: 'Пример 32', exact: true }).waitFor();
    check(await focused(picker) && !(await phone.locator('.cv-steps').isVisible()), 'После выбора потерян фокус или раскрыта сетка');
    const contents = button(phone, 'Содержание');
    await contents.tap();
    const close = button(phone, 'Закрыть содержание');
    check(await reachable(close) && await close.evaluate(b => b.offsetWidth >= 44 && b.offsetHeight >= 44),
      'Не видна кнопка закрытия программы');
    await close.tap();
    await phone.locator('.cv-course-drawer').waitFor({ state: 'hidden' });
    check(await focused(contents), 'Закрытие содержания не вернуло фокус');

    const medium = await api(page, path + '/lessons/' + eightSteps.id + '/sessions', 'POST', {});
    await phone.goto(base + '/courses/sessions/' + medium.data.id);
    await picker.waitFor();
    const header = phone.locator('.cv-player-header');
    check(await header.evaluate(el => el.offsetHeight < 120) && await reachable(button(phone, 'Продолжить')),
      'Восемь шагов вытесняют урок на телефоне');
    await picker.press('Enter');
    check(await phone.locator('.cv-step:visible').count() === 8, 'Скрыты шаги короткого урока');
    await phone.locator('.cv-step').last().press('Enter');
    await phone.getByRole('heading', { name: 'Пример 8', exact: true }).waitFor();
    check(await focused(picker), 'После выбора потерян фокус на списке');
    await phone.setViewportSize({ width: 1440, height: 900 });
    const current = phone.locator('.cv-step[aria-current="step"]');
    await current.waitFor();
    check(await focused(current) && await current.textContent() === '8' &&
      await header.evaluate(el => el.offsetHeight < 90) && await phone.locator('.cv-step:visible').count() === 8,
      'На широком экране кнопки не помещаются в строку или потерялся текущий шаг');
    await phone.setViewportSize({ width: 390, height: 844 });
    await picker.waitFor();
    check(await focused(picker), 'При повороте телефона потерян фокус');
  } finally { await phone.close(); }
};
