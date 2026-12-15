const { randomUUID: uuid } = require('node:crypto');
// 80×48 synthetic clips: VP8+Opus and H.264+AAC, a 550 Hz tone or encoded silence.
const clips = require('./video-clips.json');
const bytes = key => Buffer.from(clips[key], 'base64');
const clip = bytes('toneWebm');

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
    await page.waitForLoadState('domcontentloaded');
    const response = page.waitForResponse(r => r.url().endsWith('/api/v1/author/video-puzzles'));
    await page.locator('#editor-video').setInputFiles({ ...file, buffer });
    const result = await response;
    const { file: key, error } = await result.json();
    check(result.ok() && key, 'Редактор не загрузил видео: ' + error);
    await page.waitForFunction(expected => {
      const preview = document.getElementById('editor-video-preview');
      return document.getElementById('VideoFile').value === expected &&
        preview.currentSrc.endsWith('/' + expected) && preview.videoWidth > 0;
    }, key);
    return key;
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
    await page.waitForURL('**/editor/new/video');
    const noToken = await author.request.post(base + '/api/v1/author/video-puzzles', { multipart: { file } });
    check(noToken.status() === 400, 'Загрузка прошла без CSRF');
    await page.locator('#editor-video').setInputFiles({ ...file, buffer: Buffer.from('not a video') });
    await page.locator('#editor-video-status').filter({ hasText: 'не соответствует' }).waitFor();
    check(!await page.locator('#VideoFile').inputValue(), 'Принят файл с подменённым расширением');
    const token = await page.locator('.editor-form [name="__RequestVerificationToken"]').inputValue();
    const headers = { RequestVerificationToken: token };
    const puzzleUpload = (name, buffer) => author.request.post(base + '/api/v1/author/video-puzzles', {
      headers, multipart: { file: { name, mimeType: 'application/octet-stream', buffer } }
    });
    const audioError = 'Нужна звуковая дорожка';
    const videoOnly = bytes('videoOnlyWebm');
    const noAudioMp4 = await puzzleUpload('clip.mp4', bytes('videoOnlyMp4'));
    check(noAudioMp4.status() === 400 && (await noAudioMp4.json()).error.includes(audioError),
      'MP4 без аудио принят');
    check((await puzzleUpload('audio.mp4', bytes('audioOnlyMp4'))).status() === 400, 'Аудиофайл принят за видео');
    check((await puzzleUpload('sound.mp4', bytes('toneMp4'))).ok(), 'MP4 с декодируемой AAC-дорожкой отклонён');
    const header = clip.subarray(0, clip.indexOf(Buffer.from('1f43b675', 'hex')));
    check(header.includes('A_OPUS') && (await puzzleUpload('header.webm', header)).status() === 400,
      'Описание Opus без аудиокадров заменило настоящую запись');
    const legacy = fixture.silentDraft;
    const rejected = await author.request.post(base + '/editor/new/video', { headers, form: {
      VideoFile: fixture.clipFile, HasAudio: true, TokensText: 'Ӕз дзурын иронау', RussianPrompt: title,
      DistractorsText: 'дзурын | иронау\nиронау | Ӕз\nӔз | дзурын'
    } });
    check(rejected.url().endsWith('/editor/new/video') && (await rejected.text()).includes('field-validation-error'),
      'Повторное использование файла из теории обошло проверку звука');
    const preview = await api(page, '/editor/preview/video/' + legacy + '/sessions', 'POST');
    check(preview.status === 422 && preview.data.error.includes(audioError), 'Старый немой черновик открылся без предупреждения');
    const publish = await author.request.post(base + '/editor/publish/video/' + legacy, { headers, form: { confirmReviewed: true } });
    check(publish.status() === 400 && (await publish.text()).includes(audioError), 'Старый немой черновик опубликован');
    const revision = '/editor/revisions/' + fixture.silentRevision + '/publish';
    const revisionPublish = await author.request.post(base + revision, { headers, form: { confirmReviewed: true } });
    check(revisionPublish.url().endsWith(revision) && (await revisionPublish.text()).includes('role="alert"'),
      'Новая версия с немым видео опубликована');
    const stale = (await api(page, '/author/courses', 'POST', {
      title: 'Проверка старого ролика', description: 'Проверка', modules: [{ id: uuid(), title, lessons: [{
        id: uuid(), title, blocks: [{ id: uuid(), title, kind: 'video', text: '', materialId: fixture.silentPublished }]
      }] }]
    })).data;
    check((await api(page, '/author/courses/' + stale.id + '/publish', 'POST', {
      stamp: stale.draftStamp, reviewed: true
    })).status === 400, 'Курс с немым видеопазлом опубликован');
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

    await page.locator('#Dialect').selectOption('Kudar');
    await page.locator('#RussianPrompt').fill(title);
    await page.locator('#TokensText').fill('Ӕз дзурын иронау');
    const rows = page.locator('.editor-step-row');
    for (const [i, correct] of phrase.entries()) {
      for (const [j, option] of phrase.filter(x => x !== correct).entries())
        await rows.nth(i).locator('input').nth(j).fill(option);
    }
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.locator('#editor-video').setInputFiles({ ...file, buffer: videoOnly });
      const problem = page.locator('#editor-video-status').filter({ hasText: audioError });
      await problem.waitFor();
      check(await problem.evaluate(node => {
        const rect = node.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
      }), 'Ошибка звука не видна на телефоне ' + width);
      check(await page.locator('#VideoFile').inputValue() === key &&
        await page.locator('#RussianPrompt').inputValue() === title &&
        await page.locator('#TokensText').inputValue() === 'Ӕз дзурын иронау' &&
        (await page.locator('.editor-step-row input').first().inputValue()) === 'дзурын',
        'Неудачная замена сбросила прежнее видео или поля автора');
      if (width === 390) await page.locator('#editor-video-field').screenshot({ path: out + '/video-audio-error.png', animations: 'disabled' });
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
    check(await page.locator('#exercise-video').evaluate(async video => {
      const ctx = new AudioContext();
      try {
        const buffer = await ctx.decodeAudioData(await (await fetch(video.src)).arrayBuffer());
        return buffer.getChannelData(0).some(x => Math.abs(x) > 0.01);
      } finally { await ctx.close(); }
    }), 'В предпросмотре нет синтетического тона');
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
    const videoItem = (await api(student, '/catalog')).data.exercises.find(x => x.id === id);
    check(item?.dialect === 'Kudar' && videoItem?.dialect === 'Kudar' && videoItem.audioPath === null,
      'Список видеопазлов потерял диалект или раскрыл закрытый путь');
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
    await page.waitForURL('**/editor/revisions/*/edit');
    // A real, decodable Opus stream containing silence is not the same as a missing track.
    const replacement = bytes('silenceWebm');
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
