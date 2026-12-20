// Real author form, library, guest and learner: do not rely on a mock catalog.
module.exports = async function discovery({ api, base, page, student, guestPage: guest, check, out }) {
  const button = name => page.getByRole('button', { name, exact: true });
  const title = page.locator('#GroupingTitle');
  const auto = 'Группы: Деревья, Цветы';
  const manual = 'Что растёт в нашем саду?';
  const search = async (q, dialect = '') => {
    await guest.goto(base + '/exercises?' + new URLSearchParams({ q, dialect }));
    await guest.locator('.exercise-found').waitFor();
    return guest.locator('.exercise-hit');
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/editor/new/grouping');
  await page.locator('#Dialect').selectOption('Iron');
  const names = page.locator('#grouping-groups input');
  await names.first().fill('Деревья');
  await names.nth(1).fill('Цветы');
  const words = ['Яблоня', 'Слива', 'Ромашка', 'Колокольчик'];
  for (const [i, text] of words.entries()) {
    await page.locator('#grouping-add-word').click();
    await page.locator('#grouping-words input').nth(i).fill(text);
    await page.locator('#grouping-words select').nth(i).selectOption(i < 2 ? '0' : '1');
  }
  check((await page.locator('#exercise-title-hint').textContent()).includes(auto) && !await title.inputValue(),
    'Редактор должен показать предложение, не меняя поле');
  await button('Сохранить черновик').click();
  await page.waitForURL('**/editor/grouping/*/preview');
  const id = new URL(page.url()).pathname.split('/')[3];
  const short = '№ ' + id.slice(0, 8).toUpperCase();
  check(await (await search(id)).count() === 0 && await (await search(auto)).count() === 0,
    'Гость нашёл приватный черновик');
  await button('Опубликовать').click();
  await button('Создать новую версию').waitFor();
  const card = async () => (await api(student, '/groupings')).data.find(x => x.id === id);
  const generated = await card();
  check(generated.title === auto && generated.detail === auto && generated.dialect === 'Iron' &&
    !words.some(word => JSON.stringify(generated).includes(word)), 'Сервер подставил неверную подсказку или раскрыл слова');
  await button('Создать новую версию').click();
  await title.fill(manual);
  await names.first().fill('Садовые деревья');
  check(await title.inputValue() === manual, 'Добавление деталей перезаписало авторское название');
  await button('Сохранить черновик').click();
  await page.waitForURL('**/editor/revisions/*/preview');
  const preview = page.url();
  check((await card()).title === auto && await (await search(manual)).count() === 0,
    'Черновик новой версии изменил публичный каталог');
  await page.goto(base + '/editor');
  await page.getByRole('tab', { name: 'Черновики' }).click();
  await page.locator('#editor-search').fill(manual);
  check(await page.locator('#editor-drafts .editor-item:visible').filter({ hasText: short }).count() === 1,
    'Поиск черновика не учитывает его собственный заголовок и номер');
  await page.goto(preview);
  await button('Опубликовать').click();
  await button('Создать новую версию').waitFor();
  check((await card()).title === manual, 'Потеряно название автора');
  const lookup = q => '/author/course-materials?kind=grouping&q=' + encodeURIComponent(q);
  for (const q of [id, short, 'садовые деревья']) {
    const result = await api(page, lookup(q));
    check(result.data?.items.some(x => x.id === id && x.title === manual && x.fragment.includes('Садовые деревья')),
      'Не найдено задание в библиотеке курса: ' + q);
  }
  check((await api(page, lookup('Колокольчик'))).data.items.every(x => x.id !== id),
    'Поиск в библиотеке использовал ключи вместо публичных подсказок');
  check((await api(student, lookup(id))).status === 403, 'Ученик видит служебное превью');
  for (const q of ['Колокольчик', 'скрытая расшифровка']) {
    check(await (await search(q)).count() === 0 &&
      await guest.getByText('Нет совпадений.', { exact: false }).isVisible(), 'Выдача по скрытому ответу: ' + q);
  }
  check(await (await search('Повторите звук', 'Dval')).count() === 1, 'Нет опубликованного задания с записью');
  check(await (await search(id, 'Dval')).count() === 0, 'Поиск по номеру игнорирует вариант');
  check(await (await search(short)).count() === 1, 'Короткий номер не нашёл карточку');
  const starts = [];
  guest.on('request', request => {
    if (request.method() === 'POST' && request.url().includes('/groupings/')) starts.push(request.url());
  });
  // A missing target with the same short prefix must not substitute another active exercise.
  const otherId = id.slice(0, -1) + (id.endsWith('0') ? '1' : '0');
  await guest.goto(base + '/grouping#exercise-' + otherId);
  await guest.locator('.exercise-dialect-filter input').waitFor();
  check(await guest.locator('.exercise-entry:visible').count() === 0 && !starts.length,
    'Переход по полному номеру открыл другую карточку с тем же началом');
  await guest.getByRole('button', { name: 'Сбросить поиск и фильтр' }).click();
  check(await guest.locator('.exercise-entry:visible').count() > 0, 'Не удалось сбросить поиск недоступной карточки');
  for (const width of [320, 390, 1440]) {
    await guest.setViewportSize({ width, height: width === 320 ? 568 : width === 390 ? 844 : 950 });
    await guest.goto(base + '/exercises');
    check(await guest.locator('.exercise-catalog-link').count() === 10 && !await guest.locator('.exercise-hit').count()
      && !await guest.evaluate(() => performance.getEntriesByType('resource').some(r =>
        /\/api\/v1\/(catalog|groupings|dialogs|choice|listening|pictures|matchings|grammars)/.test(r.name))),
    'Витрина без запроса загружает списки упражнений или потеряла тип');
    await guest.getByRole('searchbox', { name: 'Поиск по всем заданиям' }).fill('садовые деревья');
    await guest.locator('.exercise-find select').selectOption('Iron');
    await guest.getByRole('button', { name: 'Найти', exact: true }).press('Enter');
    const hit = guest.locator('.exercise-hit');
    await hit.first().waitFor();
    check(await hit.count() === 1 && (await hit.textContent()).includes(manual) &&
      (await hit.textContent()).includes(short) && !/Колокольчик|Скрытая расшифровка/i.test(await guest.content()),
    'Неверная выдача, ключ ответа или расшифровка на экране ' + width);
    await guest.screenshot({ path: out + '/exercise-search-' + width + '.png', animations: 'disabled' });
    const key = 'adam.exerciseDialect:/grouping:grouping-list';
    await guest.evaluate(key => sessionStorage.setItem(key, 'Dval'), key);
    await hit.press('Enter');
    const selected = guest.locator('.exercise-entry:visible .exercise-card-open');
    await selected.first().waitFor();
    check(await selected.count() === 1 && await selected.getAttribute('data-exercise-id') === id &&
      await selected.evaluate(el => el === document.activeElement) && !starts.length &&
      await guest.evaluate(key => sessionStorage.getItem(key) === 'Dval', key), 'Переход скрывает цель или запускает попытку');
    check(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Карточка шире экрана ' + width);
  }
  await guest.locator('.exercise-entry:visible .exercise-card-open').press('Enter');
  await guest.locator('#grouping-play').waitFor();
  check(starts.length === 1 && await guest.locator('#grouping-title').textContent() === manual,
    'Попытка не стартовала по явному выбору карточки');
};
