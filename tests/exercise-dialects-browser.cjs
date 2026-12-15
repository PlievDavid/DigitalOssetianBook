module.exports = async function checkExerciseDialects({ api, base, page, student, check, out }) {
  const title = 'Выберите букву Ӕ';
  const button = name => page.getByRole('button', { name, exact: true });
  const selector = page.locator('#Dialect');
  const prompt = page.locator('#RussianPrompt');
  const publish = async () => {
    await button('Опубликовать').click();
    await button('Создать новую версию').waitFor();
  };
  const catalog = async id => (await api(student, '/choice')).data.find(x => x.id === id);
  const draft = async dialect => {
    await page.goto(base + '/editor/new/choice');
    check(await selector.inputValue() === '', 'Новой карточке присвоен вариант по умолчанию');
    await selector.selectOption(dialect);
    await prompt.fill(title);
    await page.locator('#listening-option-1').fill('Ӕ');
    await page.locator('#listening-option-2').fill('А');
    await page.locator('[name=CorrectOptions]').first().check();
    if (dialect === 'Dval') {
      await page.setViewportSize({ width: 940, height: 1080 });
      await page.locator('#editor-form-app').screenshot({ path: out + '/dialect-editor.png', animations: 'disabled' });
    }
    await button('Сохранить черновик').click();
    await page.waitForURL('**/editor/choice/*/preview');
    return new URL(page.url()).pathname.split('/')[3];
  };
  for (const kind of ['word', 'audio', 'video', 'translation', 'listening', 'choice', 'dialogue', 'matching', 'picture', 'grammar', 'grouping']) {
    await page.goto(base + '/editor/new/' + kind);
    check(await selector.count() === 1 && await selector.inputValue() === '' &&
      (await selector.locator('option').allTextContents()).join('|') === 'Не указан|Иронский|Дигорский|Кударский',
      'Неверное поле варианта: ' + kind);
  }
  await page.goto(base + '/editor/new/book');
  check(await selector.count() === 0, 'У произведения появилось поле упражнения');
  const iron = await draft('Iron');
  check(!await catalog(iron), 'Черновик доступен ученику');
  await publish();
  const digor = await draft('Dval');
  await page.getByRole('link', { name: 'Изменить' }).click();
  check(await selector.inputValue() === 'Dval', 'При повторном открытии потерян дигорский вариант');
  // Simulate an older client which cannot submit the optional selector.
  await selector.evaluate(field => field.disabled = true);
  await button('Сохранить черновик').click();
  await page.waitForURL('**/editor/choice/*/preview');
  await publish();
  check((await catalog(digor))?.dialect === 'Dval', 'Старая форма сбросила вариант задания');
  const third = await draft('');
  await publish();
  check((await catalog(third))?.dialect == null, 'Пустое значение превратилось в иронский вариант');

  await button('Создать новую версию').click();
  await selector.selectOption('Kudar');
  await button('Сохранить черновик').click();
  await page.waitForURL('**/editor/revisions/*/preview');
  const preview = page.url();
  check(await page.locator('.editor-preview-heading .exercise-dialect').textContent() === 'Кударский' &&
    (await catalog(third))?.dialect == null, 'Новая версия изменила опубликованную метку до публикации');
  await page.goto(base + '/editor');
  const libraryFilter = page.locator('#editor-dialect-filter');
  await libraryFilter.selectOption('Kudar');
  check(await page.locator('#editor-drafts .editor-item:visible').filter({ hasText: title }).count() === 1,
    'Библиотека скрыла вариант черновика новой версии');
  await page.getByRole('tab', { name: 'Опубликовано' }).click();
  check(await page.locator('#editor-published .editor-item:visible').filter({ hasText: title }).count() === 0,
    'Фильтр публикаций учитывает черновики');
  await libraryFilter.selectOption('Dval');
  check(await page.locator('#editor-published .editor-item:visible').filter({ hasText: title }).count() === 1,
    'Фильтр библиотеки не различает одинаковые названия');
  await page.goto(preview);
  await publish();
  check((await catalog(third))?.dialect === 'Kudar', 'Не обновился вариант опубликованного задания');
  const materials = (await api(page, '/author/course-materials?kind=choice&dialect=Kudar')).data;
  check(materials.items.some(x => x.id === third && x.dialect === 'Kudar') &&
    materials.items.every(x => x.dialect === 'Kudar'), 'Фильтр выбора задания для курса не работает');
  check((await api(page, '/author/course-materials?dialect=Unknown')).status === 400, 'Неизвестный вариант принят');

  await student.setViewportSize({ width: 390, height: 940 });
  await student.goto(base + '/choice');
  const filter = student.locator('.exercise-dialect-filter select');
  const rows = student.locator('.exercise-entry:visible').filter({ hasText: title });
  await filter.waitFor();
  check(await rows.count() === 3 && await rows.locator('.exercise-dialect').count() === 3,
    'Не видны три одноимённых задания с различными вариантами');
  await student.locator('#listening-list').screenshot({ path: out + '/dialect-catalog.png', animations: 'disabled' });
  await student.setViewportSize({ width: 320, height: 760 });
  for (const code of ['Iron', 'Dval', 'Kudar']) {
    await filter.selectOption(code);
    check(await rows.count() === 1 && await rows.getAttribute('data-dialect') === code,
      'Неверная карточка в фильтре ' + code);
  }
  check(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Фильтр выходит за экран');
  await rows.locator('.exercise-card-open').press('Enter');
  await student.locator('#listening-options button').first().click();
  await student.locator('#listening-result.is-correct').waitFor();
  check(true, 'Вариант осетинского не меняет ответ');
  await page.goto(base + '/editor/choice/' + third + '/preview');
  await button('Создать новую версию').click();
  check(await selector.inputValue() === 'Kudar', 'Копия опубликованного задания не сохранила вариант');
  await selector.selectOption('');
  await button('Сохранить черновик').click();
  await page.waitForURL('**/editor/revisions/*/preview');
  await publish();
  check((await catalog(third))?.dialect == null, 'Не удалось убрать метку');

  // The chosen variety disappeared while the learner was in an exercise.
  const back = async (control, list) => {
    const response = student.waitForResponse(r => r.url().endsWith('/api/v1/' + list) && r.request().method() === 'GET');
    await student.locator(control).press('Enter');
    await response;
    await student.locator('.exercise-list:not([inert]) .exercise-card-open:visible').first().waitFor();
  };
  // Do not leave an old, now inaccurate list actionable while the retry message is visible.
  await student.route('**/api/v1/choice', route => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await student.locator('#listening-back').press('Enter');
  const retry = student.getByRole('button', { name: 'Повторить загрузку' });
  await retry.waitFor();
  check(await student.locator('#listening-list').isHidden(), 'Устаревшие карточки активны после ошибки обновления');
  await retry.click();
  await filter.waitFor();
  check(await filter.inputValue() === '' && await rows.count() === 3 &&
    await filter.locator('option[value="Kudar"]').count() === 0, 'Устаревший вариант оставил список пустым');

  for (const [path, code, name, control, width] of [
    ['listening', 'Dval', 'Повторите звук', '#listening-back', 320],
    ['dialogs', 'Kudar', 'Учебный диалог', '#dialog-back-link', 390]
  ]) {
    await student.setViewportSize({ width, height: 844 });
    await student.goto(base + '/' + path);
    await filter.waitFor();
    check(await filter.inputValue() === '', 'Фильтр другого списка повлиял на ' + path);
    await filter.selectOption(code);
    const launch = student.getByRole('button', { name, exact: true });
    await launch.press('Enter');
    await student.locator(control).waitFor();
    await back(control, path);
    const shown = student.locator('.exercise-entry:visible');
    check(await filter.inputValue() === code && await shown.count() === (path === 'listening' ? 2 : 1) &&
      await shown.evaluateAll((entries, value) => entries.every(row => row.dataset.dialect === value), code),
      'При возврате из задания сбросился вариант: ' + path);
    check(await launch.evaluate(element => element === document.activeElement), 'При возврате потерялся фокус: ' + path);
    check(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Фильтр шире экрана: ' + path);
    await student.screenshot({ path: out + '/dialect-return-' + path + '.png', animations: 'disabled' });
  }
  await student.goto(base + '/listening');
  await filter.waitFor();
  check(await filter.inputValue() === 'Dval', 'Диалоги заменили выбранный вариант аудирования');
  await student.getByRole('button', { name: 'Сбросить фильтр варианта' }).click();
  check(await filter.inputValue() === '' && await filter.evaluate(el => el === document.activeElement)
    && await student.locator('.exercise-entry:visible').count() >= 3, 'Сброс не вернул все задания или фокус');
  await student.reload();
  await filter.waitFor();
  check(await filter.inputValue() === '', 'Сброшенный вариант появился снова');

  // A second exercise must also work when the browser refuses per-tab storage.
  await student.setViewportSize({ width: 1264, height: 900 });
  await student.evaluate(() => Object.defineProperty(window, 'sessionStorage', {
    configurable: true, get() { throw new DOMException('Storage blocked', 'SecurityError'); }
  }));
  await filter.selectOption('Dval');
  await student.getByRole('button', { name: 'Первая буква', exact: true }).click();
  await student.locator('#listening-back').waitFor();
  await back('#listening-back', 'listening');
  check(await filter.inputValue() === 'Dval' && await student.locator('.exercise-entry:visible').count() === 2,
    'Запрет хранения в браузере сбросил фильтр');
  await student.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/editor/history/choice/' + third + '/2');
  check(await page.locator('.editor-preview-heading .exercise-dialect').textContent() === 'Кударский',
    'Старый снимок получил новую метку');
  await page.goto(base + '/editor/new/word');
  await page.locator('#Ossetian').fill('Ӕ');
  await page.locator('#Russian').fill('Буква');
  await selector.evaluate(field => { field.add(new Option('X', 'Unknown')); field.value = 'Unknown'; });
  await button('Сохранить черновик').click();
  await page.getByText('Выберите вариант осетинского из списка.', { exact: true }).first().waitFor();
  check(page.url().endsWith('/editor/new/word'), 'Принят неизвестный вариант');
};
