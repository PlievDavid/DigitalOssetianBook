const { randomUUID: uuid } = require('node:crypto');

// The editor starts in the same place a teacher uses: the second lesson, not /editor.
module.exports = async function checkComicStudio({ api, base, page, student, check, out }) {
  const button = name => page.getByRole('button', { name, exact: true });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 &&
    [...document.querySelectorAll('dialog[open]')].every(d => d.scrollWidth <= d.clientWidth + 1));
  const shot = async (name, locator) => {
    if (locator) await locator.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.evaluate(() => document.fonts.ready);
    if (name.startsWith('comic-studio-') && !name.endsWith('-320')) {
      await page.mouse.move(0, 0);
      await page.locator('#lines-heading').click();
      await page.evaluate(() => window.scrollBy(0, innerWidth > 600 ? -60 : -32));
    }
    await page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled' });
  };
  const lesson = () => ({ id: uuid(), title: 'Приветствие', blocks: [
    { id: uuid(), kind: 'theory', title: 'Перед диалогом', text: 'Прочитайте реплики и ответьте за Алана.' }
  ] });
  const target = lesson();
  const course = (await api(page, '/author/courses', 'POST', { title: 'Первые фразы', description: 'Приветствие',
    modules: [{ id: uuid(), title: 'Знакомство', lessons: [lesson(), target] }] })).data;
  const coursePath = '/author/courses/' + course.id;
  const savedLessons = async () => JSON.parse((await api(page, coursePath)).data.draftJson).modules[0].lessons;
  const editor = page.locator('#dialogue-builder');
  const greeting = 'Дӕ бон хорз!', reply = 'Бузныг, ницы мын у.', farewell = 'Фӕндараст';
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + coursePath + '?lesson=' + target.id);
  await page.getByLabel('Название урока', { exact: true }).fill('Первая встреча');
  await button('Добавить блок').click();
  const dialogueChoice = page.locator('.cs-block-choice').filter({ hasText: /диалог|комикс/i });
  check(await dialogueChoice.count() === 1, 'Диалог и комикс дублируются в списке блоков');
  await dialogueChoice.click();
  check(await button('Создать чат').isVisible() && await button('Создать комикс').isVisible(),
    'Общий вход не даёт начать оба формата');
  const search = page.locator('.cs-material-search input');
  await search.focus();
  check(await search.evaluate(el => {
    const style = getComputedStyle(el);
    return style.outlineStyle !== 'none' && style.boxShadow === 'none' && parseFloat(style.outlineOffset) < 0;
  }), 'Фокус поиска перекрывает соседнее поле или не виден');
  const scope = page.locator('.cs-scope-hint');
  check((await scope.innerText()).includes('Ваши опубликованные'), 'Неясно, какие материалы автора показаны');
  await button('Другие авторы').click();
  check((await scope.innerText()).includes('разрешили'), 'Не объяснено, какие упражнения доступны автору');
  await button('Мои материалы').click();
  await button('Создать комикс').click();
  await page.waitForURL(url => url.pathname === '/editor/new/dialogue' && url.searchParams.get('lessonId') === target.id);
  check((await savedLessons())[1].title === 'Первая встреча', 'Потеряно изменение названия перед созданием');
  await editor.locator('.comic-role').first().waitFor();
  check(await editor.locator('.comic-role').count() === 2 && await page.locator('#DialogueFormat').inputValue() === 'comic',
    'Для новой сцены не предложены готовые роли');
  await page.locator('#add-character').click();
  await page.locator('#character-portraits input:checked').press('ArrowRight');
  check(await page.locator('#character-portraits input:checked').evaluate(input =>
    document.activeElement === input && getComputedStyle(input).outlineStyle === 'none' &&
    getComputedStyle(input.closest('label')).outlineStyle !== 'none'),
    'Фокус должен обводить портрет, а не дублироваться вокруг кружка');
  await page.keyboard.press('Escape');
  await page.locator('#DialogueTitle').fill('Встреча с Зариной');
  await page.locator('#add-line').click();
  await page.locator('#line-text').fill(greeting);
  await page.locator('#save-line').click();
  await page.waitForSelector('#add-turn:focus');
  await page.keyboard.press('Enter');
  const rows = page.locator('#line-answers label input');
  await rows.nth(0).fill(farewell);
  await rows.nth(1).fill(greeting);
  await page.locator('#save-line').click();
  check(await page.locator('#line-error').isVisible() && await page.locator('#line-kind').isHidden(),
    'Неотмеченный ответ принят автоматически или предложен ввод');
  await page.locator('#line-answers input[type=radio]').first().press('ArrowDown');
  check(await page.locator('#line-answers input[type=radio]').nth(1).isChecked(), 'Выбор ответа не работает с клавиатуры');
  check(!(await page.locator('#line-error').textContent()) &&
    await page.locator('#line-answers input:checked').evaluate(input => getComputedStyle(input).borderRadius === '50%' &&
      getComputedStyle(input).outlineStyle !== 'none'), 'Осталась ошибка выбора или потерян круглый фокус');
  await page.locator('#save-line').click();
  await page.getByRole('button', { name: /Изменить реплику 2/ }).click();
  await shot('comic-answer-390');
  await page.keyboard.press('Escape');
  const firstMenu = page.locator('.comic-more').first();
  await firstMenu.locator('summary').click();
  await firstMenu.getByRole('button', { name: 'Вставить после' }).click();
  await page.locator('#line-text').fill('Куыд дӕ?');
  await page.locator('#save-line').click();
  check((await page.locator('#TurnsText').inputValue()).startsWith('3 | choice'), 'Вставка потеряла привязку ответа');
  const secondMenu = page.locator('.comic-more').nth(1);
  await secondMenu.locator('summary').click();
  await secondMenu.getByRole('button', { name: 'Ниже' }).click();
  await page.locator('#add-turn').click();
  await rows.nth(0).fill(reply);
  await rows.nth(1).fill(farewell);
  await page.locator('#line-answers input[type=radio]').first().check();
  await page.locator('#save-line').click();
  const script = await page.locator('#TurnsText').inputValue();
  check(script.startsWith('2 | choice') && script.includes('4 | choice') && !script.includes('free'),
    'После перестановки кадров изменились условия');
  for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
    await page.setViewportSize(size);
    await shot('comic-studio-' + size.width, size.width === 320 ? page.locator('.comic-frame').nth(1) : page.locator('#builder-lines'));
    check(await fits(), 'Кадр не помещается на ' + size.width);
    await page.locator('.comic-frame-edit').nth(3).click();
    check(await fits() && await page.locator('#line-text').isHidden(), 'Настройка ответа: ' + size.width);
    if (size.width === 320) await shot('comic-answer-320');
    await page.keyboard.press('Escape');
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Сохранить черновик').click();
  await page.locator('#dialog-play.is-comic .dialog-option').first().waitFor();
  const id = new URL(page.url()).pathname.split('/')[3];
  await button('Опубликовать').click();
  await page.getByRole('link', { name: 'Вернуться в урок с комиксом' }).click();
  await button('Добавить в урок').waitFor();
  check((await savedLessons())[1].blocks.length === 1, 'Открытие ссылки не должно изменять курс');
  await button('Добавить в урок').click();
  const card = page.locator('.cs-block-edit');
  await card.getByLabel('Заголовок блока', { exact: true }).fill('Приветствие с Зариной');
  await card.getByLabel('Описание задания (необязательно)', { exact: true }).fill('Выберите ответ за Алана.');
  await shot('comic-linked-390', card);
  await button('Изменить комикс').click();
  await page.locator('.comic-frame-edit').first().waitFor();
  const lessons = await savedLessons(), block = lessons[1].blocks[1];
  check(lessons[0].blocks.length === 1 && lessons[1].blocks.length === 2 && block.kind === 'dialogue' &&
    block.materialId === id && block.text === 'Выберите ответ за Алана.' &&
    new URL(page.url()).searchParams.get('blockId') === block.id, 'Выбран неверный блок или не сохранено описание');
  await page.locator('#DialogueTitle').fill('Первая встреча с Зариной');
  await button('Сохранить черновик').click();
  await page.getByRole('link', { name: 'В конструктор курса' }).click();
  await button('Изменить комикс').waitFor();
  check(await card.getByLabel('Заголовок блока', { exact: true }).inputValue() === block.title, 'Потеряно место в уроке');
  await button('Изменить комикс').click();
  await editor.locator('.comic-role').first().waitFor();
  check(await page.locator('#DialogueTitle').inputValue() === 'Первая встреча с Зариной' &&
    await page.locator('#TurnsText').inputValue() === script, 'Повторный вход должен продолжать черновик');
  await button('Сохранить черновик').click();
  await button('Опубликовать').click();
  await page.getByRole('link', { name: 'Вернуться к блоку' }).click();
  await button('Изменить комикс').waitFor();
  await page.reload();
  await button('Изменить комикс').waitFor();
  check(await card.getByText('Первая встреча с Зариной', { exact: true }).isVisible() &&
    (await savedLessons())[1].blocks.length === 2 && await fits(), 'Повторное открытие создало дубликат или выбрало не тот блок');

  await button('Готово').click();
  const heading = page.locator('.cs-block .course-exercise-heading');
  check((await heading.locator('h3').innerText()).includes('Первая встреча с Зариной') &&
    !(await heading.innerText()).includes('Диалоги') && (await heading.innerText()).includes(block.title),
    'В блоке не показано имя комикса или потерян авторский заголовок');
  const stamp = (await api(page, coursePath)).data.draftStamp;
  check((await api(page, coursePath + '/publish', 'POST', { stamp, reviewed: true })).status === 200,
    'Курс с добавленным из конструктора комиксом не публикуется');
  const session = await api(student, '/courses/' + course.id + '/lessons/' + target.id + '/sessions', 'POST', {});
  check(session.status === 200, 'Опубликованный урок не открылся ученику');
  await student.setViewportSize({ width: 390, height: 844 });
  await student.goto(base + '/courses/sessions/' + session.data.id);
  await student.getByRole('button', { name: 'Продолжить', exact: true }).click();
  const play = student.locator('#dialog-play.is-comic');
  const answer = name => play.getByRole('button', { name, exact: true });
  await play.waitFor();
  check((await student.locator('.course-exercise-heading h2').innerText()).includes('Комикс'),
    'В уроке опубликованный комикс помечен как чат');
  await answer(greeting).click();
  await answer(reply).waitFor();
  check(await play.locator('#dialog-title').innerText() === 'Первая встреча с Зариной' &&
    await play.locator('#dialog-input').isHidden() && await play.locator('.dialog-option').count() === 2,
    'В опубликованном уроке не та версия комикса или не предложен выбор');
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 1100 }]) {
    await student.setViewportSize(size);
    await play.evaluate(async el => {
      await Promise.all([...el.querySelectorAll('img')].map(image => image.decode()));
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await play.screenshot({ path: out + '/comic-student-' + size.width + '.png', animations: 'disabled' });
  }
  await answer(reply).press('Enter');
  await play.locator('#dialog-summary').waitFor();
  check((await play.locator('#dialog-summary').innerText()).includes('Ходов: 2, ошибок: 0'),
    'Ученик не смог пройти только что созданный комикс');
};
