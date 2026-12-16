const { randomUUID: uuid } = require('node:crypto');

// Runs in the disposable CourseVersionChecks schema, never against a real catalog.
module.exports = async function checkDialogueComic({ api, base, page, student, guestPage, check, out }) {
  const title = 'Дӕ бон хорз, Алан!';
  const greeting = 'Дӕ бон хорз!';
  const reply = 'Бузныг, ницы мын у.';
  const farewell = 'Фӕндараст';
  const option = (p, name) => p.locator('#dialog-options').getByRole('button', { name, exact: true });
  const fits = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  const atEnd = p => p.locator('#dialog-feed').evaluate(feed =>
    feed.scrollHeight > feed.clientHeight && Math.abs(feed.scrollHeight - feed.clientHeight - feed.scrollTop) <= 1);
  const frameVisible = (p, index) => p.locator('#dialog-feed .dialog-line').nth(index).evaluate(async frame => {
    await Promise.all(frame.getAnimations().map(animation => animation.finished));
    await new Promise(requestAnimationFrame);
    const strip = frame.parentElement.getBoundingClientRect();
    const box = frame.getBoundingClientRect();
    const x = box.left + box.width / 2;
    return box.top >= strip.top - 1 && box.bottom <= strip.bottom + 1 &&
      [box.top + 2, box.bottom - 2].every(y => frame.contains(document.elementFromPoint(x, y)));
  });
  const controlsVisible = (p, count = 2) => p.locator('#dialog-composer :is(.dialog-option, #dialog-input, #dialog-send):visible')
    .evaluateAll((controls, expected) => controls.length === expected && controls.every(el => {
      const box = el.getBoundingClientRect();
      return !el.disabled && [box.top + 2, box.bottom - 2].every(y =>
        el.contains(document.elementFromPoint(box.left + box.width / 2, y)));
    }), count);
  const loaded = async p => p.waitForFunction(() => {
    const images = [...document.querySelectorAll('#dialog-play.is-comic img')];
    return images.length >= 4 && images.every(x => x.complete && x.naturalWidth > 0);
  });
  const newLine = async (speaker, text, answers) => {
    await page.locator('#add-line').click();
    await page.locator('#line-speaker').selectOption(speaker);
    if (!answers) await page.locator('#line-text').fill(text);
    else {
      check(await page.locator('#line-kind').isHidden() && await page.locator('#line-text').isHidden(),
        'Комикс предлагает вручную вводить ответ');
      const inputs = page.locator('#line-answers label input');
      for (const [i, value] of answers.entries()) {
        if (i >= 2) await page.locator('#add-answer').click();
        await inputs.nth(i).fill(value);
      }
      if (text === 'choice') {
        await page.locator('#line-answers input[type=radio]').nth(1).check();
        await page.locator('#line-options summary').click();
        await page.locator('#line-threshold').fill('1');
      }
    }
    await page.locator('#save-line').click();
    await page.locator('#line-dialog').waitFor({ state: 'hidden' });
  };

  await page.setViewportSize({ width: 1264, height: 1100 });
  await student.setViewportSize({ width: 390, height: 876 });
  await guestPage.setViewportSize({ width: 320, height: 568 });
  await page.goto(base + '/editor/new/dialogue');
  check(await page.locator('#DialogueFormat').inputValue() === 'chat', 'Формат новых диалогов изменился');
  await page.locator('#Dialect').selectOption('Iron');
  await page.locator('#DialogueTitle').fill(title);
  await page.locator('#DialogueFormat').selectOption('comic');
  check((await page.locator('.editor-page-heading h1').innerText()).includes('комикс'), 'Заголовок не переключился в режим комикса');
  await page.getByRole('button', { name: 'Настроить персонажа Алан' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('#character-portraits img')].every(x => x.naturalWidth));
  await page.locator('#character-dialog').screenshot({ path: out + '/comic-portraits.png' });
  await page.keyboard.press('Escape');
  for (const [key, name] of [['bob', 'Зарина'], ['curls', 'Сослан']]) {
    await page.locator('#add-character').click();
    await page.locator('#character-portraits input[value="' + key + '"]').check();
    await page.locator('#character-name').fill(name);
    await page.locator('#save-character').click();
  }
  // Each set of four panels is taller than the strip on a short phone.
  await newLine('Зарина', greeting);
  await newLine('Сослан', 'Куыд дӕ?');
  await newLine('Зарина', 'Бузныг!');
  await newLine('Зарина', title);
  await newLine('Ученик', 'choice', [farewell, greeting]);
  await newLine('Сослан', 'Куыд дӕ?');
  await newLine('Зарина', 'Бузныг!');
  await newLine('Сослан', 'Дӕхӕдӕг?');
  await newLine('Зарина', 'Куыд дӕ?');
  await newLine('Ученик', 'choice', [greeting, reply, 'Хорз бон!', 'Мӕ ном Алан у.']);
  await newLine('Сослан', reply);
  await newLine('Зарина', 'Бузныг!');
  await newLine('Сослан', farewell);
  await newLine('Зарина', farewell);
  await newLine('Ученик', 'choice', [greeting, farewell]);
  const cast = await page.locator('#CharactersText').inputValue();
  const turns = await page.locator('#TurnsText').inputValue();
  await page.locator('#DialogueFormat').selectOption('chat');
  check((await page.locator('.editor-page-heading h1').innerText()).includes('диалог'), 'Заголовок не вернулся в режим чата');
  check(!(await page.locator('#CharactersText').inputValue()).includes('bob'), 'Чат содержит образы');
  await page.locator('#DialogueFormat').selectOption('comic');
  check(await page.locator('#CharactersText').inputValue() === cast && await page.locator('#TurnsText').inputValue() === turns,
    'Смена формата потеряла персонажей или ответы');
  await page.locator('#dialogue-builder section').first().screenshot({ path: out + '/comic-cast.png' });
  await page.setViewportSize({ width: 320, height: 850 });
  check(await fits(page), 'Комикс выходит за пределы редактора на телефоне');
  await page.getByRole('button', { name: 'Сохранить черновик' }).click();
  await page.waitForURL('**/editor/dialogue/*/preview');
  const id = new URL(page.url()).pathname.split('/')[3];
  await loaded(page);
  check(await fits(page), 'Предпросмотр выходит за экран');
  check((await api(guestPage, '/dialogs/' + id)).status === 404, 'Гость открыл черновик комикса');
  await option(page, farewell).click();
  await page.locator('.dialog-option.is-hint').waitFor();
  check(await option(page, greeting).evaluate(el => el.classList.contains('is-hint')), 'Подсказка указала на другой ответ');
  await page.locator('[data-preview-retry]').click();
  await page.locator('#dialog-counters').getByText(/Попытки: 0/).waitFor();
  await page.getByRole('link', { name: 'Изменить', exact: true }).click();
  check(await page.locator('#DialogueFormat').inputValue() === 'comic' && await page.locator('#CharactersText').inputValue() === cast &&
    await page.locator('#TurnsText').inputValue() === turns, 'Образы или ответы изменились при открытии черновика');
  await page.getByRole('button', { name: 'Сохранить черновик' }).click();
  await page.getByRole('button', { name: 'Опубликовать', exact: true }).click();
  await page.getByRole('button', { name: 'Создать новую версию' }).waitFor();

  const catalog = (await api(guestPage, '/dialogs')).data.find(x => x.id === id);
  check(catalog?.comic && catalog.dialect === 'Iron' && catalog.detail.includes('Зарина') &&
    !JSON.stringify(catalog).includes(reply) && !('scriptJson' in catalog), 'Нет пометки комикса или опубликованы служебные данные');
  const start = await api(guestPage, '/dialogs/' + id + '/sessions', 'POST');
  check(start.status === 200 && !JSON.stringify(start.data).includes('references') &&
    start.data.comicCast.length === 3 && start.data.turn.kind === 'choice', 'Состав комикса или скрытие эталонов');
  const sessionUrl = '/dialogs/sessions/' + start.data.sessionId;
  check((await api(student, sessionUrl)).status === 404, 'Чужая гостевая сессия доступна ученику');
  const noToken = await guestPage.request.post(base + '/api/v1' + sessionUrl + '/answer', { data: { turnId: start.data.turn.line, value: greeting } });
  check(noToken.status() === 400, 'Ответ комикса без CSRF принят');
  for (const viewport of [{ width: 320, height: 568 }, { width: 1264, height: 920 }]) {
    await guestPage.setViewportSize(viewport);
    await guestPage.goto(base + '/dialogs');
    await guestPage.locator('#exercise-' + id).filter({ hasText: 'КОМИКС' })
      .getByRole('button', { name: title, exact: true }).click();
    await loaded(guestPage);
    check(await fits(guestPage) && await guestPage.locator('#dialog-input').isHidden(), 'Ошибка вёрстки хода выбора');
    check(await guestPage.locator('#dialog-feed').evaluate(feed => feed.scrollHeight > feed.clientHeight) &&
      await frameVisible(guestPage, 0), 'Не виден первый кадр комикса: ' + viewport.width);
    await option(guestPage, greeting).press('Enter');
    await option(guestPage, reply).waitFor();
    check(await fits(guestPage) && await guestPage.locator('#dialog-input').isHidden(), 'Вместо выбора появился ввод текста');
    check(await guestPage.locator('#dialog-options > button:first-child:focus').count() === 1,
      'После выбора с клавиатуры фокус не перешёл на следующий ответ');
    check(await frameVisible(guestPage, 5), 'Пропущена первая новая реплика: ' + viewport.width);
    await option(guestPage, reply).press('Enter');
    await option(guestPage, farewell).press('Enter');
    await guestPage.locator('#dialog-summary').waitFor();
    check(await frameVisible(guestPage, -1), 'Не виден последний ответ ученика');
    check(await guestPage.locator('#dialog-feed .dialog-line--student.is-right').count() === 3, 'Повтор или потеря ответов гостя');
  }

  const block = { id: uuid(), kind: 'dialogue', materialId: id, title: 'Встреча', text: '' };
  const lesson = { id: uuid(), title: 'Знакомство', blocks: [block] };
  const draft = { title: 'Разговорный осетинский', description: 'Диалог в картинках',
    modules: [{ id: uuid(), title: 'Приветствие', lessons: [lesson] }] };
  const course = (await api(page, '/author/courses', 'POST', draft)).data;
  check((await api(page, '/author/courses/' + course.id + '/publish', 'POST', { stamp: course.draftStamp, reviewed: true })).status === 200,
    'Комикс не опубликован в курсе');
  const begun = await api(student, '/courses/' + course.id + '/lessons/' + lesson.id + '/sessions', 'POST', {});
  await student.goto(base + '/courses/sessions/' + begun.data.id);
  await loaded(student);
  check(await fits(student), 'Комикс выходит за экран в курсе');
  check(await student.locator('.comic-player').innerText() === 'Ваша роль: Алан', 'Ученик не получил свою роль');
  await option(student, greeting).click();
  await option(student, reply).waitFor();
  await loaded(student);
  check(await student.locator('#dialog-feed .dialog-name').allTextContents().then(names => names.join('/') ===
    'Зарина/Сослан/Зарина/Зарина/Алан (вы)/Сослан/Зарина/Сослан/Зарина'),
    'Потерян персонаж или перепутан порядок реплик');
  await student.setViewportSize({ width: 320, height: 568 });
  await student.reload();
  await option(student, reply).waitFor();
  await loaded(student);
  check(await student.locator('#dialog-feed .dialog-line--student').count() === 1 && await student.locator('#dialog-options').isVisible(),
    'Продолжение комикса сбросило ход');
  check(await frameVisible(student, 5) && await controlsVisible(student, 4) &&
    await student.locator('#dialog-input').isHidden(),
    'После перезагрузки не видны начало вопроса или варианты ответа');
  await student.screenshot({ path: out + '/comic-resume-mobile.png' });
  await option(student, reply).press('Enter');
  await option(student, farewell).waitFor();
  await student.reload();
  await option(student, farewell).waitFor();
  await loaded(student);
  check(await frameVisible(student, 10) && await controlsVisible(student),
    'После двух ответов восстановлено начало старого вопроса или скрыты варианты');
  await student.screenshot({ path: out + '/comic-resume-choice.png' });
  await option(student, farewell).click();
  await student.locator('#dialog-summary').waitFor();
  await student.reload();
  await student.locator('#dialog-summary').waitFor();
  check(await atEnd(student), 'Завершённый комикс не открылся на последней реплике');
  await student.setViewportSize({ width: 390, height: 876 });
  await student.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await student.getByRole('heading', { name: 'Урок пройден' }).waitFor();
  await student.goto(base + '/dialogs');
  // This learner previously chose another variety. Open this specific comic through the real filter.
  await student.locator('#dialog-list .exercise-dialect-filter select').selectOption('Iron');
  const open = student.locator('#exercise-' + id).filter({ hasText: 'КОМИКС' })
    .getByRole('button', { name: title, exact: true });
  await open.click();
  await loaded(student);
  await student.locator('#dialog-play').screenshot({ path: out + '/comic-choice-mobile.png' });
  await option(student, greeting).click();
  await option(student, reply).waitFor();
  await loaded(student);
  check(await student.locator('#dialog-input').isHidden(), 'У авторизованного ученика появился ввод');
  await student.locator('#dialog-play').evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await student.locator('#dialog-play').screenshot({ path: out + '/comic-dialogue-mobile.png', animations: 'disabled' });
  await student.setViewportSize({ width: 1440, height: 1100 });
  await student.locator('#dialog-play').screenshot({ path: out + '/comic-dialogue.png', animations: 'disabled' });
  // Rename an NPC in a new revision. The active attempt must continue on the previous cast.
  await page.getByRole('button', { name: 'Создать новую версию' }).click();
  await page.getByRole('button', { name: 'Настроить персонажа Сослан' }).click();
  await page.locator('#character-portraits input[value="short"]').check();
  await page.locator('#character-name').fill('Алан');
  await page.locator('#save-character').click();
  check(await page.locator('#character-error').isVisible(), 'Принято имя героя ученика для собеседника');
  await page.locator('#character-name').fill('Батрадз');
  await page.locator('#save-character').click();
  await page.getByRole('button', { name: 'Сохранить черновик' }).click();
  await page.getByRole('button', { name: 'Опубликовать', exact: true }).click();
  await page.getByRole('button', { name: 'Создать новую версию' }).waitFor();
  const updated = (await api(guestPage, '/dialogs/' + id + '/sessions', 'POST')).data;
  check(updated.comicCast.some(c => c.name === 'Батрадз' && c.image.includes('Hair=short')), 'Новая версия потеряла имя или образ');
  await student.reload();
  await open.click();
  await option(student, reply).waitFor();
  check(await student.locator('#dialog-feed .dialog-line--student').count() === 1 &&
    await student.locator('#dialog-cast').getByText('Сослан', { exact: true }).isVisible(),
  'После новой публикации потерян ответ или подменён персонаж начатой попытки');
  await option(student, reply).press('Enter');
  await option(student, farewell).click();
  await student.locator('#dialog-summary').waitFor();
  check(await student.locator('#dialog-summary').innerText().then(s => s.includes('Ходов: 3, ошибок: 0')), 'Ошибочные итоги комикса');

  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole('button', { name: 'Создать новую версию' }).click();
  // The native select exists before the deferred cast builder is ready. Wait for the
  // actual actor controls, then verify the serialized role has switched to chat.
  await page.getByRole('button', { name: 'Настроить персонажа Батрадз' }).waitFor();
  await page.locator('#DialogueFormat').selectOption('chat');
  check(await page.locator('#ComicPlayerText').inputValue() === '', 'Смена формата не очистила роль комикса');
  await page.getByRole('button', { name: 'Изменить реплику 10', exact: true }).click();
  await page.locator('#line-kind').selectOption('free');
  await page.locator('#line-answers label input').first().fill(reply);
  await page.locator('#save-line').click();
  await page.getByRole('button', { name: 'Сохранить черновик' }).press('Enter');
  await page.waitForURL('**/editor/revisions/*/preview');
  await option(page, greeting).waitFor();
  check(await page.locator('#dialog-cast').isHidden() && await atEnd(page), 'Чат не открылся на последней реплике');
  await option(page, greeting).click();
  await page.locator('#dialog-input').waitFor();
  check(await atEnd(page), 'Чат перестал следовать за последней репликой после ответа');
  await require('./comic-studio-browser.cjs')({ api, base, page, student, check, out });
};
