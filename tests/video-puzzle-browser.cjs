const { randomUUID: uuid } = require('node:crypto');
const clip = require('./video-clip.cjs');

module.exports = async function checkVideoPuzzle({ api, base, page, student, author, learner, guest, browser, login, fixture, check, out }) {
  const title = 'Я говорю по-осетински';
  const phrase = ['ӕз', 'дзурын', 'иронау'];
  const file = { name: 'clip.webm', mimeType: 'video/webm', buffer: clip };
  const button = (p, name) => p.getByRole('button', { name, exact: true });
  const word = (p, name) => button(p.locator('#exercise-options'), name);
  const play = async p => {
    const video = p.locator('#exercise-video');
    await video.waitFor();
    await p.waitForFunction(() => document.getElementById('exercise-video')?.readyState >= 1);
    check(await video.evaluate(async element => {
      element.muted = true;
      await element.play();
      element.pause();
      return element.controls && element.playsInline && !element.autoplay && element.videoWidth > 0;
    }), 'Видео не воспроизводится в карточке задания');
    return video.getAttribute('src');
  };
  const upload = async buffer => {
    const response = page.waitForResponse(r => r.url().endsWith('/api/v1/author/video-puzzles'));
    await page.locator('#editor-video').setInputFiles({ ...file, buffer });
    check((await response).ok(), 'Редактор не загрузил видео');
    await page.waitForFunction(() => document.getElementById('editor-video-preview')?.videoWidth > 0);
    return page.locator('#VideoFile').inputValue();
  };
  const open = async p => {
    await p.goto(base + '/exercises');
    await p.locator('a[href="/video-puzzles"]').press('Enter');
    await button(p, title).click();
    return play(p);
  };
  const other = await browser.newContext();
  const visitor = await guest.newPage();
  try {
    const colleague = await other.newPage();
    await login(colleague, fixture.other);
    await page.goto(base + '/editor');
    await page.locator('a[href="/editor/new/video"]').click();
    const noToken = await author.request.post(base + '/api/v1/author/video-puzzles', { multipart: { file } });
    check(noToken.status() === 400, 'Загрузка прошла без CSRF');
    await page.locator('#editor-video').setInputFiles({ ...file, buffer: Buffer.from('not a video') });
    await page.locator('#editor-video-status').filter({ hasText: 'не соответствует' }).waitFor();
    check(!await page.locator('#VideoFile').inputValue(), 'Принят файл с подменённым расширением');
    const key = await upload(clip);
    const raw = base + '/api/v1/author/theory-media/' + key;
    check((await learner.request.get(raw)).status() === 403 && (await other.request.get(raw)).status() === 404,
      'Файл из черновика доступен чужому пользователю');
    await colleague.goto(base + '/editor/new/video');
    const foreign = await other.request.post(base + '/editor/new/video', { form: {
      __RequestVerificationToken: await colleague.locator('.editor-form [name="__RequestVerificationToken"]').inputValue(),
      VideoFile: key, TokensText: 'Ӕз дзурын иронау', RussianPrompt: title,
      DistractorsText: 'дзурын | иронау\nиронау | Ӕз\nӔз | дзурын'
    } });
    check((await foreign.text()).includes('MP4') && foreign.url().endsWith('/editor/new/video'), 'Чужой файл добавлен в задание по имени');

    await page.locator('#RussianPrompt').fill(title);
    await page.locator('#TokensText').fill('Ӕз дзурын иронау');
    const rows = page.locator('.editor-step-row');
    for (const [i, correct] of phrase.entries()) {
      for (const [j, option] of phrase.filter(x => x !== correct).entries())
        await rows.nth(i).locator('input').nth(j).fill(option);
    }
    for (const width of [320, 1264]) {
      await page.setViewportSize({ width, height: 844 });
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Видеопазл выходит за границы формы');
    }
    await button(page, 'Сохранить черновик').click();
    await page.waitForURL('**/editor/video/*/preview');
    const id = new URL(page.url()).pathname.split('/')[3];
    check((await api(student, '/exercises/' + id + '/attempts', 'POST')).status === 404,
      'Приватный видеопазл открылся в общем каталоге');
    check(await play(page) === new URL(raw).pathname, 'Предпросмотр использует другой ролик');
    check((await learner.request.get(base + '/api/v1/author/video-puzzles/' + id)).status() === 403, 'Ученик видит черновик в библиотеке');
    for (const w of phrase) await word(page, w).press('Enter');
    await page.locator('#exercise-result.is-correct').waitFor();
    await page.getByRole('link', { name: 'Изменить' }).click();
    check(await page.locator('#VideoFile').inputValue() === key && await page.locator('#TokensText').inputValue() === 'Ӕз дзурын иронау',
      'Редактирование потеряло файл или регистр Ӕ');
    await button(page, 'Сохранить черновик').click();
    await button(page, 'Опубликовать').click();
    await page.locator('input[name=inCatalog]').waitFor();
    await page.locator('input[name=inCatalog]').check();
    await page.locator('input[name=shared]').check();
    await button(page, 'Сохранить доступ').click();
    const shared = await api(colleague, '/author/course-materials?kind=video&own=false&q=' + id);
    const item = shared.data.items[0];
    check(item?.id === id && (await other.request.get(base + item.audioPath)).status() === 200,
      'Доступное упражнение не воспроизводится в библиотеке другого автора');

    const src = await open(student);
    const attempt = src.split('/')[4];
    check(src === '/api/v1/attempts/' + attempt + '/video' &&
      (await learner.request.get(base + src, { headers: { Range: 'bytes=0-15' } })).status() === 206 &&
      (await guest.request.get(base + src)).status() === 404, 'Ошибка доступа или перемотки записи ученика');
    const draft = student.waitForResponse(r => r.url().endsWith('/attempts/' + attempt + '/draft'));
    await word(student, 'ӕз').press('Enter');
    check((await draft).ok(), 'Не сохранился первый шаг');
    await word(student, 'иронау').click();
    check(await word(student, 'иронау').isDisabled() && !await student.locator('.is-hint').count(), 'Подсказка открылась при первой ошибке');
    await word(student, 'ӕз').press('Enter');
    check(await student.locator('#exercise-options .is-hint').textContent() === 'дзурын' &&
      (await student.locator('#exercise-hint').textContent()).includes('дзурын'), 'Нет подсветки и текста после двух ошибок');
    check(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Задание шире экрана телефона');
    await student.locator('#exercise-play').screenshot({ path: out + '/video-puzzle-phone.png', animations: 'disabled' });

    await button(page, 'Создать новую версию').click();
    // Change the WebM writing-app metadata, keeping the same byte lengths and a playable video.
    const replacement = Buffer.from(clip.toString('latin1').replace('Adam', 'Test'), 'latin1');
    const nextKey = await upload(replacement);
    check(nextKey !== key, 'Новая версия перезаписала файл первой');
    await button(page, 'Сохранить черновик').click();
    await button(page, 'Опубликовать').click();
    await button(page, 'Создать новую версию').waitFor();
    check((await open(student)) === src && (await (await learner.request.get(base + src)).body()).equals(clip),
      'Начатая попытка потеряла старый файл');
    check(await student.locator('#exercise-step-slots').textContent() === 'ӕз', 'Черновик не восстановился');
    await word(student, 'дзурын').click();
    await word(student, 'иронау').click();
    await student.locator('#exercise-result.is-correct').waitFor();
    const repeat = await api(student, '/attempts/' + attempt + '/answer', 'POST', { tokenIndices: [1, 0, 2] });
    check(repeat.data?.correct && repeat.data.alreadySubmitted, 'Повторная отправка изменила зачёт');
    const guestSrc = await open(visitor);
    check((await (await guest.request.get(base + guestSrc)).body()).equals(replacement) &&
      (await learner.request.get(base + guestSrc)).status() === 404, 'Гость получил другую версию или его видео открыто посторонним');
    const guestAnswer = '/attempts/' + guestSrc.split('/')[4] + '/answer';
    check((await api(visitor, guestAnswer, 'POST', { tokenIndices: [0, 0] })).status === 400 &&
      (await api(visitor, guestAnswer, 'POST', { tokenIndices: [1, 0, 2] })).data?.correct === false, 'Сервер принял неверный ответ');
    const block = { id: uuid(), kind: 'video', title: 'Видеопазл', text: '', materialId: id };
    const lesson = { id: uuid(), title, blocks: [block] };
    const course = (await api(colleague, '/author/courses', 'POST', {
      title: 'Видеопазлы', description: 'Проверка', modules: [{ id: uuid(), title: 'Видео', lessons: [lesson] }]
    })).data;
    check((await api(colleague, '/author/courses/' + course.id + '/publish', 'POST', {
      stamp: course.draftStamp, reviewed: true
    })).status === 200, 'Не опубликован курс с чужим разрешённым видеопазлом');
    await page.locator('input[name=shared]').uncheck();
    await page.locator('input[name=inCatalog]').uncheck();
    await button(page, 'Сохранить доступ').click();
    check((await other.request.get(base + item.audioPath)).status() === 404 &&
      (await learner.request.get(base + src)).status() === 404, 'Отзыв разрешений оставил прямые ссылки на видео');
    const session = (await api(student, '/courses/' + course.id + '/lessons/' + lesson.id + '/sessions', 'POST', {})).data;
    await student.goto(base + '/courses/sessions/' + session.id);
    const lessonSrc = await play(student);
    check(lessonSrc.startsWith('/api/v1/course-sessions/') && (await guest.request.get(base + lessonSrc)).status() === 404,
      'Видео урока не защищено сессией');
    for (const w of phrase) await word(student, w).click();
    await student.locator('#exercise-result.is-correct').waitFor();
    check((await api(student, '/courses/' + course.id)).data.completedBlocks === 1, 'Ответ не зачтён в курсе');
  } finally {
    await other.close();
    await visitor.close();
  }
};
