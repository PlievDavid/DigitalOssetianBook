const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.ADAM_TEST_URL;
assert(base && new URL(base).hostname === '127.0.0.1');
const fixture = JSON.parse(process.env.ADAM_COURSE_FIXTURE);
(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, headless: true }
    : { channel: 'msedge', headless: true });
  let checks = 0; const errors = [];
  const draftMediaFiles = new Set();
  async function trackDraftAudio(page) {
    const audio = page.locator('.editor-preview-shell audio[src]');
    await audio.waitFor({ state: 'attached' });
    const src = await audio.getAttribute('src');
    if (/^\/media\/[a-f0-9]{32}\.wav$/.test(src) && src !== fixture.audioPath)
      draftMediaFiles.add(path.resolve('IronLanguage.Web/wwwroot/media', path.basename(src)));
  }
  const check = (value, message) => { assert(value, message); checks++; };
  const out = path.resolve('.run-local/course-v2-checks'); fs.mkdirSync(out, { recursive: true });
  const author = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const learner = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await author.newPage(); page.on('pageerror', e => errors.push(e.message));
  const student = await learner.newPage(); student.on('pageerror', e => errors.push(e.message));
  async function login(p, email) {
    await p.goto(base + '/account/login'); await p.locator('#Email').fill(email); await p.locator('#Password').fill(fixture.password);
    await Promise.all([p.waitForURL(url => !url.pathname.startsWith('/account/login')), p.locator('form button[type=submit]').click()]);
  }
  async function api(p, url, method = 'GET', body) {
    return p.evaluate(async ({ url, method, body }) => {
      const token = document.querySelector('#api-antiforgery input')?.value;
      const r = await fetch('/api/v1' + url, { method, headers: { 'Content-Type': 'application/json', RequestVerificationToken: token }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = null; } return { status: r.status, data };
    }, { url, method, body });
  }
  try {
    await require('./exercise-feedback-language.cjs')({ browser, base, check, out });
    const guestPage = await guest.newPage(); await guestPage.goto(base + '/courses');
    await guestPage.getByLabel('Поиск по названию', { exact: true }).waitFor(); check(true, 'Гостевой каталог');
    await login(page, fixture.owner);
    check(await guestPage.locator('header a[href="/courses/teaching"]').count() === 0, 'Гостю доступна ссылка преподавания');
    await page.locator('header a[href="/courses/teaching"]').filter({ visible: true }).click();
    await page.waitForURL('**/courses/teaching');
    check(await page.locator('header .nav-inner a[href="/courses/teaching"]').evaluate(link =>
      link.getAttribute('aria-current') === 'page' && Number(getComputedStyle(link).fontWeight) >= 700), 'Преподавание не выделено в шапке');
    await page.goto(base + '/reading');
    check(await page.locator('header .nav-inner a[href="/reading"]').evaluate(link =>
      link.getAttribute('aria-current') === 'page' && Number(getComputedStyle(link).fontWeight) >= 700), 'Чтение не выделено в шапке');
    await page.goto(base + '/courses/teaching');
    check(await page.locator('#courses-workspace a.back-link[href="/profile"]').count() === 0, 'В преподавании осталась ссылка назад в профиль');
    await page.goto(base + '/editor#editor-archived');
    const editorCss = await page.locator('link[href*="/css/editor.css"]').getAttribute('href');
    const cssResponse = await page.request.get(base + editorCss, { headers: { 'Accept-Encoding': 'gzip' } });
    check(cssResponse.ok() && (await cssResponse.text()).includes('.editor-choices { display: grid;'),
      'Запрос стилей редактора с gzip вернул пустой или неполный файл');
    for (const width of [320, 1264]) {
      await page.setViewportSize({ width, height: 678 });
      check(await page.locator('.editor-choices').evaluate(grid =>
        getComputedStyle(grid).display === 'grid' && grid.scrollWidth <= grid.clientWidth
        && getComputedStyle(grid.querySelector('a')).display === 'grid'), 'Карточки редактора потеряли сетку');
    }
    await require('./exercise-illustrations-browser.cjs')({ browser, base, login, fixture, check });
    await require('./course-notifications-browser.cjs')({ browser, base, login, api, fixture, check, out });
    await require('./course-discussion-browser.cjs')({ browser, base, login, api, fixture, check, out });
    const choiceContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const choicePage = await choiceContext.newPage();
    try {
      await login(choicePage, fixture.learner);
      await choicePage.goto(base + '/courses/' + fixture.practiceCourseId);
      const start = await api(choicePage, `/courses/${fixture.practiceCourseId}/lessons/${fixture.practiceLessonId}/sessions`, 'POST', {});
      check(start.status === 200, 'Не удалось открыть курс с выбором вариантов');
      await choicePage.goto(base + `/courses/sessions/${start.data.id}?block=${fixture.choiceBlockId}`);
      const checkboxes = choicePage.locator('#listening-options input[type=checkbox]');
      await checkboxes.nth(0).check();
      await checkboxes.nth(1).check();
      await choicePage.getByRole('button', { name: 'Проверить ответ' }).click();
      await choicePage.locator('#listening-result.is-incorrect').waitFor();
      await choicePage.reload();
      await choicePage.locator('#listening-result.is-incorrect').waitFor();
      check(await checkboxes.nth(0).isChecked() && await checkboxes.nth(1).isChecked() && !await checkboxes.nth(2).isChecked(),
        'После перезагрузки урока не восстановились галочки ответа');
      await choicePage.waitForFunction(() => document.querySelector('#listening-illustration img')?.naturalWidth > 0);
      check(await choicePage.locator('#listening-illustration img').getAttribute('alt') === 'Первый вид', 'Не восстановилась карточка с фото');
      await choicePage.locator('#listening-illustration .is-next').click();
      await choicePage.waitForFunction(() => document.querySelector('#listening-illustration img')?.naturalWidth > 0);
      const image = choicePage.locator('#listening-illustration img');
      check(await image.getAttribute('alt') === 'Второй вид', 'Второе фото потеряно после перезагрузки');
      check((await guest.request.get(base + await image.getAttribute('src'))).status() === 404, 'Ссылка урока открылась вне сессии');
      check(await choicePage.locator('#listening-options .is-wrong').getByText('Первый', { exact: true }).isVisible(),
        'После перезагрузки урока не восстановилась подсветка неверного варианта');
    } finally { await choiceContext.close(); }
    await require('./editor-choice-exit-browser.cjs')({ browser, author, base, check, out });
    const archivedBook = page.locator('#editor-archived .editor-item').filter({ hasText: 'Книга для проверки кнопки удаления' });
    const deleteBook = archivedBook.getByRole('button', { name: 'Удалить' });
    await deleteBook.waitFor();
    check(await archivedBook.locator('.editor-icon-button[data-tooltip] svg use').count() === 3,
      'Архив не показывает три действия с иконками и подсказками');
    const deletePath = '/editor/archived/book/' + fixture.archiveBookId + '/delete';
    check((await page.request.post(base + deletePath, { maxRedirects: 0 })).status() === 400, 'Удаление из архива без CSRF');
    page.once('dialog', dialog => dialog.dismiss());
    await deleteBook.click();
    check(await archivedBook.isVisible(), 'Отмена подтверждения должна сохранить книгу');
    page.once('dialog', dialog => dialog.accept());
    await deleteBook.click();
    await page.getByRole('status').getByText('Материал удалён.', { exact: true }).waitFor();
    check(await archivedBook.count() === 0, 'Книга исчезла из архива');
    await page.goto(base + '/vocabulary');
    const days = page.locator('.words-week-chart li');
    const dayWithProgress = days.filter({ has: page.locator('.words-sr', { hasText: /: 1$/ }) });
    check((await dayWithProgress.getAttribute('title')).endsWith(' — 1') &&
      await page.locator('.words-week-chart li.words-week-empty[title]').count() === 0,
      'Нативная подсказка должна быть только у дней с выученными словами');
    for (const path of ['/profile', '/progress']) {
      let finishProgressRequest;
      const delayedProgress = new Promise(resolve => { finishProgressRequest = resolve; });
      await page.route('**/api/v1/progress', async route => {
        await delayedProgress;
        await route.fulfill({ json: { points: 318, streak: 1, achievements: ['legacy-fixture'] } });
      });
      try {
        await page.goto(base + path);
        await page.locator('.profile-stats[aria-busy=true]').waitFor();
        check((await page.locator('#progress-status').textContent()) === '', path + ' показывает текст во время загрузки статистики');
      } finally {
        finishProgressRequest();
      }
      await page.waitForFunction(() => document.querySelector('#progress-points')?.textContent === '318');
      if (path === '/progress') {
        check(await page.locator('#progress-awards a[href="/achievements"]').isVisible(), 'Нет перехода к коллекции');
        check(!await page.locator('#progress-awards').getByText('legacy-fixture', { exact: true }).count(),
          'Показана устаревшая награда из API статистики');
      }
      check(await page.locator('.profile-stats[aria-busy]').count() === 0, path + ' после загрузки не сбросил aria-busy');
      await page.unroute('**/api/v1/progress');
    }
    await page.route('**/api/v1/progress', route => route.fulfill({ status: 503 }));
    await page.reload();
    await page.getByText('Не удалось загрузить результаты.', { exact: true }).waitFor();
    await page.unroute('**/api/v1/progress');
    await page.getByRole('button', { name: 'Повторить' }).press('Enter');
    await page.locator('#progress-retry').waitFor({ state: 'hidden' });
    check(await page.locator('#progress-status').textContent() === '', 'Ошибка загрузки осталась после успешного повтора');
    const collection = await page.locator('#progress-awards progress').evaluate(el => [el.value, el.max]);
    await page.locator('#progress-awards a[href="/achievements"]').click();
    check(await page.locator('.achievement-header progress').evaluate((el, [opened, total]) =>
      el.value === opened && el.max === total, collection), 'Счётчик достижений расходится с коллекцией');
    await page.goBack();
    console.log('Archive deletion, native chart tooltip and delayed results passed.');
    await require('./editor-option-touch.cjs')({ browser, author, base, check });
    {
      await page.goto(base + '/editor/new/translation');
      for (const width of [320, 1264]) {
        await page.setViewportSize({ width, height: 678 });
        check(await page.locator('.editor-form').evaluate(form => {
          const field = form.querySelector('#RussianPrompt');
          return getComputedStyle(form).display === 'grid' && form.scrollWidth <= form.clientWidth
            && getComputedStyle(field.closest('label')).display === 'grid'
            && field.getBoundingClientRect().height >= 44;
        }), 'Форма сборки фразы потеряла раскладку и размеры полей');
      }
      await page.locator('#RussianPrompt').fill('Я говорю по-осетински');
      await page.locator('#OssetianAnswer').fill('з дзурын иронау');
      await page.locator('#OssetianAnswer').press('Home');
      await page.locator('#OssetianAnswer').locator('..').getByRole('button', { name: 'Вставить букву Ӕ', exact: true }).click();
      check(await page.locator('#OssetianAnswer').inputValue() === 'Ӕз дзурын иронау',
        'Форма сборки фразы меняет регистр вставленной буквы');
      check(!(await page.locator('.editor-piece-options').getAttribute('open')), 'Настройка вариантов раскрыта у нового задания');
      await page.getByText('Отвлекающие слова', { exact: true }).click();
      const previewWords = page.locator('#editor-piece-preview .word-tile');
      check(await previewWords.count() === 3, 'Из фразы не получились видимые варианты слов');
      await page.locator('#TranslationDistractorsText').fill('чиныг, кӕсын');
      check((await previewWords.allTextContents()).join(' ') === 'Ӕз дзурын иронау чиныг кӕсын',
        'Дополнительные слова заменили правильную фразу');
      await page.getByRole('button', { name: 'Сохранить черновик' }).click();
      await page.waitForURL('**/editor/translation/*/preview');
      const draftPreviewPath = new URL(page.url()).pathname;
      await page.getByRole('link', { name: 'Изменить' }).click();
      await page.waitForURL('**/editor/draft/translation/*');
      check(await page.locator('#OssetianAnswer').inputValue() === 'Ӕз дзурын иронау',
        'Регистр фразы потерян после повторного открытия');
      const linkedWord = page.locator('#selected-words').getByRole('button', { name: /^Убрать дзурын$/i });
      await linkedWord.waitFor();
      check(await linkedWord.isVisible(), 'Фраза не связалась со словом, которое было только в словаре чтения');
      await page.goto(base + '/editor');
      const draftItem = page.locator('#editor-drafts .editor-item').filter({ has: page.locator('a[href="' + draftPreviewPath + '"]') });
      check(await draftItem.locator('.editor-icon-button[data-tooltip] svg use').count() === 3,
        'Черновик не показывает три действия с иконками и подсказками');
      await draftItem.getByRole('link', { name: 'Предпросмотр' }).press('Enter');
      await page.locator('#exercise-tiles button').first().waitFor();
      check(await page.locator('#exercise-tiles').getByRole('button', { name: 'чиныг', exact: true }).isVisible()
        && await page.locator('#exercise-tiles button').count() === 5, 'Отвлекающие слова не сохранились в наборе ученика');
      for (const word of ['Ӕз', 'дзурын', 'иронау'])
        await page.locator('#exercise-tiles').getByRole('button', { name: word, exact: true }).press('Enter');
      await page.getByRole('button', { name: 'Проверить ответ' }).click();
      await page.locator('#exercise-result.is-correct').waitFor();
      await page.getByRole('button', { name: 'Попробовать заново' }).click();
      await page.locator('#exercise-tiles button').first().waitFor();
      const confirmReview = page.locator('#editor-review-confirmation');
      check(await confirmReview.isChecked(), 'Подтверждение не установлено при открытии');
      await confirmReview.uncheck();
      await page.getByRole('button', { name: 'Опубликовать' }).click();
      check(await confirmReview.evaluate(input => input.validity.valueMissing), 'Форма допускает публикацию без галочки');
      await confirmReview.check();
      await page.getByRole('button', { name: 'Опубликовать' }).click();
      await page.getByRole('heading', { name: 'Доступ к упражнению' }).waitFor();
      check(await page.locator('input[name="inCatalog"]').isChecked() && await page.locator('input[name="shared"]').isChecked(),
        'Настройки доступа нового упражнения не включены');
      const previewPath = new URL(page.url()).pathname;
      await page.goto(base + '/editor');
      await page.getByRole('tab', { name: 'Опубликовано' }).click();
      const published = page.locator('#editor-published .editor-item').filter({ has: page.locator('a[href="' + previewPath + '"]') });
      check(await published.locator('time[datetime]').isVisible() && await published.locator('.editor-icon-button svg').count() === 3,
        'У опубликованного упражнения нет даты или кнопок с иконками');
      await page.goto(base + '/editor/new/word');
      check((await page.locator('#audio-record svg use').getAttribute('href')).endsWith('#mic'),
        'У записи с микрофона отсутствует иконка');
      check((await page.locator('#audio-stop svg use').getAttribute('href')).endsWith('#stop')
        && (await page.locator('#audio-file-picker svg use').getAttribute('href')).endsWith('#upload_file'),
        'У остановки или выбора файла отсутствует иконка');
      await page.locator('#Ossetian').press('Shift+A');
      await page.locator('#Ossetian').press('b');
      check(await page.locator('#Ossetian').inputValue() === 'Ab'
        && await page.locator('#Ossetian').evaluate(input => getComputedStyle(input).textTransform === 'none'),
        'Редактор меняет регистр при вводе с клавиатуры или при отображении');
      await page.locator('#Ossetian').fill('ВЗАГ');
      await page.locator('#Ossetian').press('Home');
      await page.getByRole('button', { name: 'Вставить букву Ӕ', exact: true }).first().click();
      check(await page.locator('#Ossetian').inputValue() === 'ӔВЗАГ'
        && !await page.locator('#Ossetian').evaluate(input => input.spellcheck), 'Не вставляется заглавная Ӕ или включена проверка орфографии');
      await page.locator('#Ossetian').fill('ЧИНЫГ');
      await page.locator('#Russian').fill('книга');
      await page.getByRole('button', { name: 'Сохранить черновик' }).click();
      await page.waitForURL('**/editor/word/*/preview');
      await page.getByRole('link', { name: 'Изменить' }).click();
      check(await page.locator('#Ossetian').inputValue() === 'ЧИНЫГ', 'Регистр слова потерян после повторного открытия');
      await page.goto(base + '/editor/new/listening');
      check(await page.locator('input[name="CorrectOption"]:checked').count() === 0, 'Правильный ответ заранее выбран');
      const wave = await page.request.get(base + fixture.audioPath);
      await page.locator('#editor-audio').setInputFiles({ name: 'draft.wav', mimeType: 'audio/wav', buffer: await wave.body() });
      check(await page.locator('.audio-trim-label').evaluate(element => getComputedStyle(element).alignItems === 'baseline'),
        'Подпись обрезки должна стоять на одной базовой линии с названием');
      check((await page.locator('#audio-edit svg use').getAttribute('href')).endsWith('#content_cut'),
        'У панели обрезки отсутствует значок ножниц');
      await page.locator('#audio-edit').click();
      // The panel opens after decodeAudioData, not on the click itself.
      await page.locator('#audio-trim').waitFor({ state: 'visible' });
      check(await page.locator('#audio-trim .editor-icon-button[aria-label][data-tooltip] svg:visible use').count() === 3,
        'Действия обрезки не показывают иконки с подсказками');
      await page.locator('#audio-trim-start').fill('0,04');
      check(await page.locator('#audio-trim-start').evaluate(field => field.validity.valid), 'Дробная секунда препятствует сохранению');
      await page.locator('#RussianPrompt').fill('Какой вариант верный?');
      check(await page.locator('.editor-listening-option').count() === 2, 'Начальное число вариантов');
      for (let i = 0; i < 3; i++) await page.locator('#listening-add-option').click();
      for (const [index, answer] of ['Первый', 'Второй', 'Третий', 'Четвёртый', 'Пятый'].entries())
        await page.locator('#listening-option-' + (index + 1)).fill(answer);
      await page.getByRole('radio', { name: /— правильный/ }).last().check();
      await page.getByRole('button', { name: 'Удалить вариант 2' }).click();
      check(await page.getByRole('radio', { name: /— правильный/ }).last().isChecked(), 'При удалении сдвинулся правильный ответ');
      await page.locator('#listening-add-option').click();
      await page.locator('#listening-option-5').fill('Новый вариант');
      await page.getByRole('radio', { name: /— правильный/ }).last().check();
      await page.getByRole('button', { name: 'Сохранить черновик' }).click();
      await page.waitForURL('**/editor/listening/*/preview');
      await trackDraftAudio(page);
      const listeningOption = page.locator('#listening-options button').filter({ hasText: 'Новый вариант' });
      await listeningOption.click();
      await page.locator('#listening-result.is-correct').waitFor();
      check(await page.locator('#listening-options button').count() === 5, 'Интерактивный предпросмотр потерял варианты аудирования');
      check(await page.locator('.listening-play-body').evaluate(body =>
        parseFloat(getComputedStyle(body).paddingLeft) >= 14 && parseFloat(getComputedStyle(body).paddingRight) >= 14),
        'В предпросмотре аудирования нет боковых отступов');
      await page.goto(base + '/editor/new/audio');
      await page.locator('#RussianPrompt').fill('Я говорю по-осетински');
      const audioPrompt = page.locator('#TokensText');
      await audioPrompt.fill('з дзурын иронау');
      await audioPrompt.press('Home');
      await audioPrompt.locator('..').getByRole('button', { name: 'Вставить букву Ӕ', exact: true }).click();
      const audioRows = page.locator('.editor-step-row');
      check(await audioRows.count() === 3 && await audioPrompt.inputValue() === 'Ӕз дзурын иронау'
        && await audioRows.first().locator('strong').textContent() === '1. Ӕз'
        && await audioPrompt.evaluate(field => getComputedStyle(field).textTransform === 'none'),
        'Форма аудиопазла изменила регистр предложения или слова шага');
      for (const [index, words] of [['дзурын', 'иронау'], ['иронау', 'Ӕз'], ['Ӕз', 'дзурын']].entries())
        for (const [variant, word] of words.entries())
          await audioRows.nth(index).locator('input').nth(variant).fill(word);
      check(await audioRows.nth(1).locator('input').nth(1).inputValue() === 'Ӕз', 'Редактор меняет регистр в ручном варианте');
      await audioPrompt.fill('ӕз дзурын иронау');
      check(await audioRows.nth(1).locator('input').nth(1).inputValue() === 'Ӕз', 'Смена регистра сбросила ручные варианты');
      await audioPrompt.fill('Ӕз дзурын иронау');
      for (const width of [320, 1264]) {
        await page.setViewportSize({width, height: 844});
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Аудиопазл выходит за границы формы');
      }
      await page.locator('#editor-audio').setInputFiles({ name: 'puzzle.wav', mimeType: 'audio/wav', buffer: await wave.body() });
      await page.getByRole('button', { name: 'Сохранить черновик' }).click();
      await page.waitForURL('**/editor/audio/*/preview');
      await trackDraftAudio(page);
      const audioPreviewUrl = page.url();
      await page.getByRole('link', { name: 'Изменить' }).click();
      await page.waitForURL('**/editor/draft/audio/*');
      check(await audioPrompt.inputValue() === 'Ӕз дзурын иронау'
        && await audioRows.nth(1).locator('input').nth(1).inputValue() === 'Ӕз',
        'Регистр предложения или отвлекающего слова потерян после повторного открытия');
      await page.goto(audioPreviewUrl);
      for (const word of ['ӕз', 'дзурын', 'иронау'])
        await page.locator('#exercise-options').getByRole('button', { name: word, exact: true }).click();
      await page.locator('#exercise-result.is-correct').waitFor();
      check(await page.locator('#exercise-options').isHidden() && await page.locator('#exercise-words').isHidden()
        && await page.locator('#exercise-play #exercise-preview-retry').isVisible(),
        'В завершённом аудиопазле остались пустые секции или повтор вынесен за карточку');
      await page.getByRole('button', { name: 'Попробовать заново' }).click();
      await page.locator('#exercise-options button').first().waitFor();
      check((await page.locator('#exercise-step-slots .word-tile').count()) === 0, 'Предпросмотр аудиопазла сохранил прошлый ответ');
      await page.goto(base + '/editor/new/picture');
      const pictureBytes = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 400; canvas.height = 200;
        const context = canvas.getContext('2d');
        context.fillStyle = '#2c7056'; context.fillRect(0, 0, 200, 200);
        context.fillStyle = '#e9aa31'; context.fillRect(200, 0, 200, 200);
        return canvas.toDataURL().split(',')[1];
      });
      const imageField = page.locator('#picture-image');
      await imageField.setInputFiles({ name: 'image.png', mimeType: 'image/png', buffer: Buffer.from(pictureBytes, 'base64') });
      const cropOpen = page.getByRole('button', { name: 'Обрезать картинку' });
      const crop = page.getByRole('dialog', { name: 'Обрезка картинки' });
      for (const width of [320, 1264]) {
        await page.setViewportSize({ width, height: 678 });
        await cropOpen.press('Enter');
        await crop.getByText('400 × 200 пикселей', { exact: true }).waitFor();
        check(await crop.evaluate(element => element.scrollWidth <= element.clientWidth), 'Редактор обрезки шире окна');
        await crop.screenshot({ path: path.join(out, 'picture-crop-' + width + '.png') });
        await page.keyboard.press('Escape');
        await crop.waitFor({ state: 'hidden' });
      }
      await cropOpen.click();
      const cropFrame = crop.getByRole('group', { name: 'Рамка обрезки' });
      await cropFrame.waitFor();
      check(await crop.locator('input[type=range], select').count() === 0, 'В обрезке остались ползунки или меню');
      const stageBox = await crop.locator('#picture-crop-stage').boundingBox();
      const edge = await crop.locator('[data-edge=se]').boundingBox();
      await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
      await page.mouse.down();
      await page.mouse.move(edge.x + edge.width / 2 - stageBox.width / 4, edge.y + edge.height / 2 - stageBox.height / 4, { steps: 5 });
      await page.mouse.up();
      const cornerFrame = await cropFrame.boundingBox();
      check(cornerFrame.width < stageBox.width && cornerFrame.height < stageBox.height, 'Угол не изменил высоту и ширину рамки');
      const topEdge = await crop.locator('[data-edge=n]').boundingBox();
      await page.mouse.move(topEdge.x + topEdge.width / 2, topEdge.y + topEdge.height / 2);
      await page.mouse.down();
      await page.mouse.move(topEdge.x + topEdge.width / 2, topEdge.y + topEdge.height / 2 + 12, { steps: 4 });
      await page.mouse.up();
      const smaller = await cropFrame.boundingBox();
      check(smaller.height < cornerFrame.height && smaller.width === cornerFrame.width, 'Верхний край меняет ширину или не двигается');
      await cropFrame.press('ArrowRight');
      const movedFrame = await cropFrame.boundingBox();
      check(movedFrame.x > smaller.x && movedFrame.width === smaller.width, 'Рамка не перемещается с клавиатуры');
      const frameSize = await crop.locator('#picture-crop-status').innerText();
      const [cropWidth, cropHeight] = frameSize.match(/\d+/g).map(Number);
      await crop.getByRole('button', { name: 'Применить обрезку' }).click();
      await crop.waitFor({ state: 'hidden' });
      await cropOpen.click();
      await crop.getByText(frameSize, { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await crop.waitFor({ state: 'hidden' });
      check(await imageField.evaluate(input => input.files[0].type === 'image/webp'), 'Обрезка не заменила файл формы');
      await page.locator('#picture-mode').selectOption('free');
      await page.locator('#PictureTitle').fill('Картинка для проверки обрезки');
      await page.locator('#PictureWord').fill('чиныг');
      await page.getByRole('button', { name: 'Сохранить черновик' }).click();
      await page.waitForURL('**/editor/picture/*/preview');
      const cropped = page.locator('#picture-figure img');
      await cropped.waitFor();
      const croppedPath = await cropped.getAttribute('src');
      if (/^\/media\/pictures\/[a-f0-9]{32}\.webp$/.test(croppedPath))
        draftMediaFiles.add(path.resolve('IronLanguage.Web/wwwroot', croppedPath.slice(1)));
      check(await cropped.evaluate(async (image, size) => {
        await image.decode();
        return image.naturalWidth === size.width && image.naturalHeight === size.height;
      }, { width: cropWidth, height: cropHeight }), 'Предпросмотр не загрузил сохранённую обрезку');
      await page.locator('#picture-answer').fill('чиныг');
      await page.getByRole('button', { name: 'Проверить ответ' }).click();
      await page.locator('#picture-result.is-correct').waitFor();
      await page.goto(base + '/editor/new/grammar');
      check(await page.locator('.validation-summary-valid').isHidden()
        && await page.locator('.editor-form .form-error:empty:visible').count() === 0,
        'Пустые области ошибок занимают место в форме');
      const grammarPrompt = page.locator('#GrammarPrompt');
      const grammarAnswer = page.locator('#GrammarCorrect');
      const sentenceInput = page.locator('#grammar-sentence');
      const hidePart = page.getByRole('button', { name: 'Скрыть выделенное' });
      const sentence = 'Ӕз дзурын иронау.';
      const wordStart = sentence.indexOf('иронау');
      await sentenceInput.fill(sentence);
      async function hideRange(start, end) {
        await sentenceInput.evaluate((input, [start, end]) => {
          input.focus();
          input.setSelectionRange(start, end);
          input.dispatchEvent(new Event('select', { bubbles: true }));
        }, [start, end]);
        await hidePart.press('Enter');
      }
      await hideRange(wordStart, wordStart + 6);
      check(await grammarPrompt.inputValue() === 'Ӕз дзурын ___.'
        && await grammarAnswer.inputValue() === 'иронау', 'Выбор целого слова потерял знак препинания или ответ');
      await hideRange(wordStart, wordStart + 2);
      check(await grammarPrompt.inputValue() === 'Ӕз дзурын ___онау.'
        && await grammarAnswer.inputValue() === 'ир', 'Не удалось скрыть начало слова');
      await hideRange(wordStart + 2, wordStart + 4);
      check(await grammarPrompt.inputValue() === 'Ӕз дзурын ир___ау.'
        && await grammarAnswer.inputValue() === 'он', 'Не удалось скрыть середину слова');
      await page.setViewportSize({ width: 320, height: 678 });
      await hideRange(wordStart + 4, wordStart + 6);
      check(await grammarPrompt.inputValue() === 'Ӕз дзурын ирон___.'
        && await grammarAnswer.inputValue() === 'ау'
        && await grammarAnswer.isHidden(), 'Правильный ответ не выведен из выделения');
      check(await page.locator('#grammar-word-preview').innerText() === 'Ӕз дзурын ирон….'
        && await page.locator('#grammar-word-preview').evaluate(element => element.scrollWidth <= element.clientWidth),
        'Предпросмотр с пропуском не помещается в узкую форму или потерял текст');
      check(await page.locator('.editor-grammar-distractors').evaluate(group => {
        const [first, second] = group.querySelectorAll(':scope > label');
        return second.getBoundingClientRect().top - first.getBoundingClientRect().bottom >= 12;
      }), 'Между вариантами нет читаемого интервала');
      await page.locator('#GrammarTitle').fill('Окончание для проверки');
      await page.locator('#GrammarRule').fill('Подсказка для проверки');
      for (const [index, variant] of ['ы', 'ыст', 'ӕй'].entries())
        await page.locator('#GrammarDistractor' + (index + 1)).fill(variant);
      await page.getByRole('button', { name: 'Сохранить черновик' }).click();
      await page.waitForURL('**/editor/grammar/*/preview');
      const grammarPreview = page.locator('#grammar-play');
      await grammarPreview.waitFor();
      check(await grammarPreview.locator('#grammar-options button').count() === 4
        && !(await grammarPreview.locator('#grammar-rule').isVisible()), 'Предпросмотр раскрывает подсказку до ответа');
      await grammarPreview.getByRole('button', { name: 'ы', exact: true }).click();
      await grammarPreview.getByText('Подсказка: Подсказка для проверки').waitFor();
      await grammarPreview.getByRole('button', { name: 'ау', exact: true }).click();
      await grammarPreview.locator('.grammar-inserted').waitFor();
      check(await grammarPreview.locator('#grammar-sentence').innerText() === 'Ӕз дзурын иронау.',
        'Предпросмотр потерял окончание при подстановке');
      await page.getByRole('button', { name: 'Попробовать заново' }).click();
      await grammarPreview.locator('#grammar-options button').first().waitFor();
      check(!(await grammarPreview.locator('#grammar-rule').isVisible()), 'Повтор сохранил старую подсказку');
      await page.setViewportSize({ width: 1264, height: 844 });
      await page.goto(base + '/editor/dialogue/' + fixture.previewDialogueId + '/preview');
      const dialoguePreview = page.locator('#dialog-play');
      const reply = dialoguePreview.getByRole('button', { name: 'ӕ', exact: true });
      const checkRoute = '**/api/v1/editor/preview/play/dialogue/sessions/*/check';
      let finishReply;
      const waitReply = new Promise(resolve => { finishReply = resolve; });
      await page.route(checkRoute, async route => { await waitReply; await route.continue(); });
      try {
        await reply.click();
        const pendingReply = dialoguePreview.locator('.dialog-line--student.is-pending');
        await pendingReply.waitFor();
        check(await pendingReply.innerText() === 'ӕ' && await dialoguePreview.locator('#dialog-result.is-pending').isVisible()
          && await dialoguePreview.locator('.dialog-line.is-wrong').count() === 0, 'Проверка реплики показала красный результат или не добавила реплику');
        check(await pendingReply.evaluate(line => getComputedStyle(line).animationName === 'dialog-message-enter'),
          'Отправленная реплика не анимируется');
      } finally {
        finishReply();
      }
      await dialoguePreview.locator('#dialog-summary').waitFor();
      check(await dialoguePreview.locator('.dialog-line--student').count() === 1
        && await dialoguePreview.locator('.dialog-line--student.is-right').count() === 1,
        'После ответа сервера реплика продублировалась или результат не применился');
      await page.unroute(checkRoute);
      await page.goto(base + '/editor/grouping/' + fixture.previewGroupingId + '/preview');
      const groupingPreview = page.locator('#grouping-play');
      await groupingPreview.locator('.cv-theory-gallery-arrow.is-next').click();
      await page.waitForFunction(() => document.querySelector('#grouping-illustration img')?.naturalWidth > 0);
      await groupingPreview.getByRole('button', { name: 'один', exact: true }).click();
      await groupingPreview.getByRole('button', { name: 'Положить выбранное слово в группу «А»' }).click();
      await groupingPreview.getByText('Разложено: 1 из 4', { exact: true }).waitFor();
      check(await groupingPreview.locator('.exercise-illustration img').getAttribute('alt') === 'Второй вид',
        'После распределения слова карусель вернулась к первому фото');
      await page.goto(base + '/editor/new/book');
      await page.getByRole('button', { name: 'Добавить главу' }).click();
      check(await page.locator('#editor-chapters label').filter({ hasText: 'Название главы' })
        .last().locator('.editor-required').isVisible(), 'У новой главы нет звёздочки');
      await page.locator('#InteriorImage').setInputFiles({ name: 'illustration.png', mimeType: 'image/png', buffer: Buffer.from(pictureBytes, 'base64') });
      await cropOpen.click();
      const bookCrop = crop.locator('#picture-crop-frame');
      await crop.getByText('400 × 200 пикселей', { exact: true }).waitFor();
      await bookCrop.focus();
      await bookCrop.press('Shift+ArrowLeft');
      await crop.getByRole('button', { name: 'Применить обрезку' }).click();
      await crop.waitFor({ state: 'hidden' });
      const bookImage = await page.locator('#interior-image-preview').evaluate(async image => {
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      });
      check(bookImage[0] < 400 && bookImage[1] === 200, 'Обрезка не попала в предпросмотр иллюстрации');
      await page.goto(base + '/editor/new/grouping');
      check(await page.locator('#grouping-groups input').evaluateAll(inputs => inputs.every(input => input.value === '')),
        'Конструктор навязывает названия групп');
    }
    {
      const preview = '/editor/matching/' + fixture.previewMatchingId + '/preview';
      const startPreview = '/editor/preview/matching/' + fixture.previewMatchingId + '/sessions';
      const denied = await api(guestPage, startPreview, 'POST');
      check([401, 403, 404].includes(denied.status), 'Гость получил черновик редактора');
      await page.goto(base + preview);
      const play = page.locator('#matching-play');
      const review = page.getByRole('checkbox', { name: /Я проверил текст/ });
      const island = page.locator('.editor-publish-form');
      const left = play.getByRole('group', { name: 'Слова слева' });
      const right = play.getByRole('group', { name: 'Пары' });
      await left.getByRole('button', { name: 'Дом', exact: true }).waitFor();
      check((await review.isChecked()) && await island.getByRole('link', { name: 'Изменить' }).isVisible(), 'Подтверждение и редактирование в нижней панели');
      check((await page.evaluate(path => fetch('/api/v1' + path, { method: 'POST' }).then(r => r.status), startPreview)) === 400, 'Начало предпросмотра без CSRF');
      for (const width of [320, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        for (const container of [play, island]) {
          check(await container.evaluate(node => {
            const rect = node.getBoundingClientRect();
            return rect.left >= 0 && rect.right <= innerWidth && node.scrollWidth <= node.clientWidth;
          }), 'Предпросмотр выходит за экран при ширине ' + width);
        }
      }
      await left.getByRole('button', { name: 'Дом', exact: true }).press('Enter');
      await right.getByRole('button', { name: 'дуар', exact: true }).press('Enter');
      await play.getByText('Не подходит. Попробуйте другую пару.').waitFor();
      await left.getByRole('button', { name: 'Дом', exact: true }).press('Enter');
      await right.getByRole('button', { name: 'хӕдзар', exact: true }).press('Enter');
      await play.getByText('Найдено: 1 из 2').waitFor();
      await left.getByRole('button', { name: 'Кровать', exact: true }).press('Enter');
      await right.getByRole('button', { name: 'хуыссӕн', exact: true }).press('Enter');
      await play.getByText('Все пары найдены: 2 из 2.').waitFor();
      check(await play.locator('svg path').count() === 2, 'После проверки пары соединены нитками');
      await play.getByRole('button', { name: 'Пройти заново' }).click();
      await play.getByText('Найдено: 0 из 2').waitFor();
      const ownerBoard = (await api(page, startPreview, 'POST')).data;
      const attemptPath = '/editor/preview/matching/sessions/' + ownerBoard.sessionId + '/check';
      const otherEditor = await browser.newPage();
      await login(otherEditor, fixture.other);
      check((await api(otherEditor, startPreview, 'POST')).status === 404, 'Другой редактор получил черновик');
      check((await api(otherEditor, attemptPath, 'POST', { leftIndex: 0, rightIndex: 0 })).status === 404, 'Другой редактор получил попытку предпросмотра');
      await otherEditor.close();
      check((await api(page, '/matching/sessions/' + ownerBoard.sessionId)).status === 404, 'Предпросмотр доступен через учебный API');
      await review.check();
      await page.reload();
      check(await review.isChecked(), 'Галочка не восстановилась после обновления');
      await review.uncheck();
      await island.getByRole('button', { name: 'Опубликовать' }).click();
      check(await review.evaluate(input => input.validity.valueMissing), 'Форма допускает публикацию без галочки');
      await review.check();
      await island.getByRole('button', { name: 'Опубликовать' }).click();
      await page.getByRole('button', { name: 'Создать новую версию' }).click();
      await page.waitForURL(/\/editor\/revisions\/.+\/edit/);
      await page.locator('form').getByRole('button', { name: /сохранить/i }).click();
      await page.waitForURL(/\/editor\/revisions\/.+\/preview/);
      await left.getByRole('button', { name: 'Дом', exact: true }).waitFor();
      check(await review.isChecked(), 'У новой версии нет подтверждения по умолчанию');
      check(true, 'Предпросмотр черновика и новой версии соотнесения');
    }
    await require('./course-field-help.cjs')({ api, base, page, browser, author, check, out });
    await page.goto(base + '/author/courses');
    const create = page.getByRole('button', { name: 'Создать курс', exact: true });
    const courseCount = (await api(page, '/author/courses')).data.length;
    await create.click();
    const createDialog = page.getByRole('dialog', { name: 'Новый курс' });
    await createDialog.waitFor();
    check(await createDialog.locator('.cs-help').count() === 0, 'В окне нового курса осталась подсказка под редактором');
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      check(await createDialog.evaluate(dialog => {
        const bounds = dialog.getBoundingClientRect();
        const text = dialog.querySelector('.ql-container').getBoundingClientRect();
        const buttons = dialog.querySelector('.cv-actions').getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth && dialog.scrollWidth <= dialog.clientWidth && text.bottom < buttons.top;
      }), 'Диалог выходит за пределы экрана при ширине ' + width);
      await createDialog.screenshot({ path: path.join(out, `new-course-${width}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createDialog.getByRole('button', { name: 'Создать черновик' }).click();
    await createDialog.press('Escape');
    check((await api(page, '/author/courses')).data.length === courseCount, 'Пустая или отменённая форма создала курс');
    await create.click();
    await createDialog.getByLabel('Название курса', { exact: true }).fill('Проверка создания курса');
    const initialOutcomes = createDialog.getByRole('textbox', { name: 'Результаты обучения' });
    await initialOutcomes.fill('Результаты при создании Ӕ ӕ');
    await initialOutcomes.press('ControlOrMeta+a');
    await createDialog.getByRole('button', { name: 'Курсив', exact: true }).click();
    await initialOutcomes.press('Escape');
    await createDialog.getByRole('button', { name: 'Создать черновик' }).click();
    await page.waitForURL(/author\/courses\/[0-9a-f-]+$/);
    check((await api(page, '/author/courses')).data.length === courseCount + 1, 'Именованный черновик должен создаться один раз');
    const id = new URL(page.url()).pathname.split('/').pop();
    check(JSON.parse((await api(page, '/author/courses/' + id)).data.draftJson).outcomesRichText.ops
      .some(op => op.attributes?.italic && op.insert.includes('Ӕ ӕ')), 'Форма создания потеряла оформление результатов');
    const photo = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 420;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#176348'; ctx.fillRect(0, 0, 420, 240);
      ctx.fillStyle = '#89b4d4'; ctx.fillRect(210, 0, 210, 240);
      return canvas.toDataURL().split(',')[1];
    });
    await page.getByLabel('Загрузить главное фото курса').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
    const frame = page.getByRole('group', { name: 'Квадрат кадрирования' });
    await frame.waitFor();
    check(await page.locator('.cs-crop-editor input[type=range], .cs-crop-editor dialog').count() === 0, 'Обрезка открылась с ползунками или отдельным окном');
    const originalFrame = await frame.boundingBox();
    await frame.press('Shift+ArrowLeft');
    await frame.press('ArrowRight');
    const adjustedFrame = await frame.boundingBox();
    check(adjustedFrame.width < originalFrame.width && adjustedFrame.x > originalFrame.x, 'Клавиатура не перемещает и не изменяет квадрат');
    const resizeHandle = frame.locator('.cs-crop-handle');
    await resizeHandle.hover();
    const handle = await resizeHandle.boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 - 24, handle.y + handle.height / 2 - 24);
    await page.mouse.up();
    const smaller = await frame.boundingBox();
    check(smaller.width < adjustedFrame.width - 12, 'Угол рамки не изменяет размер при перетаскивании');
    await page.mouse.move(smaller.x + smaller.width / 3, smaller.y + smaller.height / 3);
    await page.mouse.down();
    await page.mouse.move(smaller.x + smaller.width / 3 + 15, smaller.y + smaller.height / 3);
    await page.mouse.up();
    check((await frame.boundingBox()).x > smaller.x + 8, 'Рамка не перемещается мышью');
    await page.locator('.cs-crop-editor').screenshot({ path: path.join(out, 'course-photo-crop.png') });
    await page.getByRole('button', { name: 'Применить кадр', exact: true }).click();
    await page.locator('.cs-course-photo').evaluate(async img => img.decode());
    check(await page.locator('.cs-course-photo').evaluate(img => img.naturalWidth === img.naturalHeight), 'Сохранённое главное фото не квадратное');
    await page.getByLabel('Оформление страницы', { exact: true }).selectOption('sky');
    check(true, 'Обложка загружена, тема выбрана');
    await page.getByLabel('Название курса', { exact: true }).fill('Проверка курса Ӕ/ӕ');
    await page.getByLabel('Описание', { exact: true }).fill('Проверка конструктора, сохранения и опубликованной программы.');
    await page.getByLabel('Результаты обучения', { exact: true }).fill('Познакомиться с устройством учебного курса.');
    await page.getByLabel('Результаты обучения', { exact: true }).press('ControlOrMeta+a');
    await page.getByRole('button', { name: 'Жирный', exact: true }).click();
    await page.getByLabel('Результаты обучения', { exact: true }).press('Escape');
    const settingsTab = page.getByRole('tab', { name: 'О курсе', exact: true });
    const programTab = page.getByRole('tab', { name: 'Программа', exact: true });
    await settingsTab.press('ArrowLeft');
    check(await programTab.getAttribute('aria-selected') === 'true'
      && await page.getByRole('tabpanel', { name: 'Программа', exact: true }).isVisible(), 'Клавиатура не переключает вкладки конструктора');
    await programTab.press('ArrowRight');
    check(await settingsTab.getAttribute('aria-selected') === 'true', 'Вкладка о курсе не выделена');
    await programTab.click();
    await page.getByRole('button', { name: 'Добавить модуль', exact: true }).first().click();
    await page.getByLabel('Название модуля', { exact: true }).fill('Первый модуль');
    await page.locator('dialog').getByRole('button', { name: 'Продолжить', exact: true }).click();
    await page.getByLabel('Название урока', { exact: true }).fill('Первый урок');
    const addBlock = page.getByRole('button', { name: 'Добавить блок', exact: true });
    for (const width of [1600, 390]) {
      await page.setViewportSize({ width, height: 844 });
      check(await addBlock.evaluate(button => {
        const canvas = button.parentElement;
        const b = button.getBoundingClientRect(), c = canvas.getBoundingClientRect();
        return Math.abs((b.left + b.right) / 2 - (c.left + c.right) / 2) < 2;
      }), `Кнопка добавления блока не по центру при ширине ${width}`);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: 'Добавить блок', exact: true }).click();
    await page.locator('dialog').getByRole('button', { name: /Объяснение/ }).click();
    await page.getByLabel('Текст объяснения', { exact: true }).fill('Прочитайте объяснение, затем выполните задание. Ӕ ӕ');
    await page.getByLabel('Текст объяснения', { exact: true }).press('ControlOrMeta+a');
    await page.getByRole('toolbar', { name: 'Оформление выделенного текста' }).waitFor();
    await page.getByRole('button', { name: 'Жирный', exact: true }).click();
    await page.getByRole('button', { name: 'Курсив', exact: true }).click();
    await page.getByRole('button', { name: 'Зачёркнутый', exact: true }).click();
    await page.getByLabel('Цвет текста', { exact: true }).selectOption('#173f32');
    await page.getByLabel('Размер текста', { exact: true }).selectOption('22px');
    await page.getByLabel('Шрифт', { exact: true }).selectOption('golos');
    await page.getByLabel('Выравнивание абзаца', { exact: true }).selectOption('center');
    await page.getByLabel('Отступ абзаца', { exact: true }).selectOption('2');
    await page.screenshot({ path: path.join(out, 'rich-editor-wide.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Панель выделения выходит за экран');
    await page.screenshot({ path: path.join(out, 'rich-editor-phone.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByLabel('Текст объяснения', { exact: true }).press('Escape');
    await page.getByLabel('Выравнивание содержимого блока', { exact: true }).selectOption('right');
    await page.getByRole('button', { name: 'Готово', exact: true }).click();
    await page.getByRole('button', { name: 'Добавить блок', exact: true }).click();
    await page.locator('dialog').getByRole('button', { name: /Собери фразу/ }).click();
    const materialDialog = page.getByRole('dialog', { name: 'Библиотека упражнений' });
    await materialDialog.getByLabel('Тип упражнения').selectOption('listening');
    await materialDialog.locator('.cs-material-item strong').filter({ hasText: 'Проверка записи' }).waitFor();
    await materialDialog.getByLabel('Тип упражнения').selectOption('translation');
    await materialDialog.getByPlaceholder('Название, автор или номер').fill(fixture.phraseId);
    await materialDialog.getByText('По номеру ищем сразу в обоих разделах.').waitFor();
    const phrase = materialDialog.locator('.cs-material-item').filter({ hasText: fixture.phraseTitle });
    await phrase.getByText('Предпросмотр', { exact: true }).click();
    check(await phrase.getByText('Тип задания: Собери фразу', { exact: true }).isVisible(), 'Предпросмотр не показывает тип');
    check(await phrase.getByText(fixture.expected, { exact: true }).isVisible(), 'Предпросмотр не показывает ответ');
    await phrase.getByRole('button', { name: 'Добавить', exact: true }).click();
    check(true, 'Фильтр типов упражнений работает в библиотеке');
    await page.getByRole('button', { name: 'Готово', exact: true }).click();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    // Context actions target the clicked lesson, including when another lesson is selected.
    await page.locator('.cs-lesson').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Дублировать', exact: true }).click();
    check(await page.locator('.cs-lesson').count() === 2, 'Контекстное меню не дублирует урок');
    await page.locator('.cs-lesson').first().click();
    await page.locator('.cs-lesson').last().click({ button: 'right' });
    await page.keyboard.press('End');
    check(await page.getByRole('menuitem', { name: 'Удалить урок', exact: true }).evaluate(el => el === document.activeElement), 'Клавиатура не выбирает удаление');
    await page.keyboard.press('Escape');
    check(await page.getByRole('menu').count() === 0, 'Escape не закрывает меню');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Модули и уроки', exact: true }).click();
    await page.getByRole('button', { name: 'Действия с уроком Первый урок — копия', exact: true }).click();
    check(await page.getByRole('menu').evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }), 'Меню выходит за экран');
    await page.getByRole('menuitem', { name: 'Удалить урок', exact: true }).click();
    await page.locator('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
    check(await page.locator('.cs-lesson').count() === 1, 'Удалён неверный урок');
    await page.setViewportSize({ width: 1440, height: 1000 });
    check(await page.getByLabel('Название урока', { exact: true }).inputValue() === 'Первый урок', 'Удаление другого урока сбросило выбранный');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await page.locator('.cs-context').getByText('Все изменения сохранены', { exact: true }).waitFor();
    check((await api(page, '/author/courses/' + id)).status === 200, 'Автор видит черновик');
    await page.screenshot({ path: path.join(out, 'editor-wide.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Редактор выходит за мобильный экран');
    await page.screenshot({ path: path.join(out, 'editor-phone.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    const saved = (await api(page, '/author/courses/' + id)).data;
    const draft = JSON.parse(saved.draftJson), lesson = draft.modules[0].lessons[0];
    check(lesson.blocks.length === 2 && lesson.blocks[1].materialId === fixture.phraseId, 'Редактор не сохранил структуру');
    check(lesson.blocks[0].richText.ops.some(op => op.attributes?.bold && op.attributes?.color === '#173f32' && op.attributes?.size === '22px'), 'Оформление выделения не сохранено');
    check(lesson.blocks[0].richText.ops.some(op => op.attributes?.italic && op.attributes?.strike && op.attributes?.font === 'golos'), 'Курсив, зачёркивание или шрифт не сохранены');
    check(lesson.blocks[0].richText.ops.some(op => op.attributes?.align === 'center' && op.attributes?.indent === 2), 'Выравнивание и отступ абзаца не сохранены');
    check(lesson.blocks[0].alignment === 'right', 'Выравнивание блока не сохранено');
    check(draft.outcomesRichText.ops.some(op => op.attributes?.bold), 'Оформление результатов обучения не сохранено');
    await addBlock.click();
    await page.getByRole('dialog').getByRole('button', { name: /Собери фразу/ }).click();
    await materialDialog.getByRole('button', { name: 'Создать упражнение' }).click();
    await page.waitForURL(url => url.pathname === '/editor/new/translation' && url.searchParams.get('lessonId') === lesson.id);
    await page.locator('#RussianPrompt').fill('Проверка возврата к уроку');
    await page.locator('#OssetianAnswer').fill('Ӕ ӕ');
    await page.getByText('Отвлекающие слова', { exact: true }).click();
    await page.locator('#TranslationDistractorsText').fill('чиныг');
    await page.getByRole('button', { name: 'Сохранить черновик' }).click();
    await page.waitForURL(/\/editor\/translation\/.+\/preview/);
    await page.locator('.editor-publish-form input[type=checkbox]').check();
    await page.getByRole('button', { name: 'Опубликовать', exact: true }).click();
    await page.getByRole('button', { name: 'Создать новую версию' }).click();
    await page.waitForURL(url => /\/editor\/revisions\/.+\/edit/.test(url.pathname) && url.searchParams.get('lessonId') === lesson.id);
    check(await page.locator('#TranslationDistractorsText').inputValue() === 'чиныг', 'В новой версии правильные слова попали в поле отвлекающих');
    await page.getByRole('button', { name: 'Сохранить черновик' }).click();
    await page.waitForURL(url => /\/editor\/revisions\/.+\/preview/.test(url.pathname) && url.searchParams.get('courseId') === id);
    await page.getByRole('link', { name: 'Изменить', exact: true }).click();
    await page.getByRole('button', { name: 'Сохранить черновик' }).click();
    await page.locator('.editor-publish-form input[type=checkbox]').check();
    await page.getByRole('button', { name: 'Опубликовать', exact: true }).click();
    await page.waitForURL(url => /\/editor\/translation\/.+\/preview/.test(url.pathname) && url.searchParams.get('lessonId') === lesson.id);
    await page.getByRole('link', { name: 'Вернуться к выбору задания' }).click();
    await page.waitForURL(url => url.pathname === '/author/courses/' + id && url.searchParams.get('lesson') === lesson.id);
    await materialDialog.getByRole('strong').filter({ hasText: /^Проверка возврата к уроку$/ }).waitFor();
    check((await api(page, '/author/courses')).data.length === courseCount + 1, 'Создание задания создало лишний курс');
    await materialDialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
    check(await page.locator('.cs-touch-menu:visible').count() === 0, 'На компьютере остались кнопки меню строк');
    await page.locator('.cs-lesson').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Сохранить в библиотеку', exact: true }).click();
    await page.getByText('Версия урока сохранена. Обновления можно применить в библиотеке преподавания.', { exact: true }).waitFor();
    const library = (await api(page, '/author/lesson-library')).data;
    check(library.length === 1 && library[0].lesson.blocks.length === 2, 'Библиотека не сохранила урок');
    await api(page, `/author/courses/${id}/lessons/${lesson.id}/library`, 'POST', { stamp: saved.draftStamp });
    check((await api(page, '/author/lesson-library')).data.length === 1, 'Повтор создал дубль урока');
    const second = (await api(page, '/author/courses', 'POST', { title: 'Другой курс', description: '', modules: [{ id: require('node:crypto').randomUUID(), title: 'Модуль', lessons: [] }] })).data;
    await page.goto(base + '/author/courses/' + second.id);
    await page.getByRole('button', { name: 'Из библиотеки', exact: true }).click();
    await page.locator('dialog').getByRole('button', { name: 'Независимая копия', exact: true }).click();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await page.locator('.cs-context').getByText('Все изменения сохранены', { exact: true }).waitFor();
    const reused = JSON.parse((await api(page, '/author/courses/' + second.id)).data.draftJson).modules[0].lessons[0];
    check(reused.id !== lesson.id && reused.blocks[0].id !== lesson.blocks[0].id && reused.blocks[0].text === lesson.blocks[0].text, 'Копия не независима');
    await page.getByLabel('Название урока', { exact: true }).fill('Изменённая копия');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await page.locator('.cs-context').getByText('Все изменения сохранены', { exact: true }).waitFor();
    check((await api(page, '/author/lesson-library')).data[0].lesson.title === 'Первый урок', 'Правка копии изменила библиотеку');
    const colleague = await browser.newContext(); const colleaguePage = await colleague.newPage();
    await login(colleaguePage, fixture.other);
    check((await api(colleaguePage, '/author/lesson-library')).data.length === 0, 'Другому автору видна чужая библиотека');
    check((await api(colleaguePage, `/author/courses/${id}/lessons/${lesson.id}/library`, 'POST', { stamp: saved.draftStamp })).status === 404, 'Другой автор сохранил чужой урок');
    await page.goto(base + '/profile');
    await page.getByRole('region', { name: 'Настройки' }).getByRole('link', { name: /Преподавание/ }).press('Enter');
    await page.waitForURL(base + '/courses/teaching');
    await page.getByRole('heading', { name: 'Преподавание', exact: true }).waitFor();
    const teaching = page.getByRole('navigation', { name: 'Разделы преподавания' });
    const switcher = teaching.locator('.cv-teaching-switch');
    check(await switcher.evaluate(el => parseFloat(getComputedStyle(el, '::before').transitionDuration) > 0), 'Индикатор вкладок не анимируется');
    const coursesSection = page.locator('#cv-teaching-courses');
    await coursesSection.getByRole('link', { name: 'Редактировать курс', exact: true }).first().waitFor();
    await page.screenshot({ path: path.join(out, 'teaching-courses-wide.png'), fullPage: true });
    await teaching.getByRole('button', { name: 'Библиотека уроков', exact: true }).press('Enter');
    await page.locator('.cv-library').getByRole('heading', { name: 'Первый урок', exact: true }).waitFor();
    check(!await coursesSection.isVisible() && new URL(page.url()).searchParams.has('library'), 'Библиотека не скрыла курсы или не сохранила вкладку в адресе');
    for (const width of [320, 390, 1176]) {
      await page.setViewportSize({ width, height: 844 });
      check(await switcher.evaluate(group => {
        const tab = group.lastElementChild;
        const text = document.createRange();
        text.selectNodeContents(tab);
        const line = text.getBoundingClientRect(), button = tab.getBoundingClientRect();
        return text.getClientRects().length === 1 && line.left >= button.left && line.right <= button.right &&
          button.height >= 44 && button.height <= 46;
      }), 'Подпись библиотеки перенеслась или кнопка потеряла компактность при ширине ' + width);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: path.join(out, 'teaching-wide.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Преподавание выходит за мобильный экран');
    await page.screenshot({ path: path.join(out, 'teaching-phone.png'), fullPage: true });
    await page.reload();
    await page.locator('.cv-library').getByRole('heading', { name: 'Первый урок', exact: true }).waitFor();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    check(await switcher.evaluate(el => getComputedStyle(el, '::before').transitionDuration === '0s'), 'Настройка уменьшенного движения не отключила анимацию вкладок');
    await teaching.getByRole('button', { name: 'Курсы', exact: true }).press('Enter');
    check(await coursesSection.isVisible() && !await page.locator('.cv-library').isVisible() &&
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Мобильный список курсов не открывается или выходит за экран');
    await page.screenshot({ path: path.join(out, 'teaching-courses-phone.png'), fullPage: true });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('[aria-controls="courses-menu"]').hover();
    const courseMenu = page.locator('#courses-menu');
    await courseMenu.getByRole('link', { name: 'Мои курсы', exact: true }).waitFor({ state: 'visible' });
    check(await courseMenu.getByRole('link', { name: 'Преподавание', exact: true }).count() === 0,
      'В меню курсов осталась ссылка на преподавание');
    await page.goto(base + '/author/courses/' + id);
    await page.getByLabel('Название урока', { exact: true }).waitFor();
    const exerciseCard = page.locator('.cs-block').filter({ has: page.locator('.cs-block-body').filter({ hasText: fixture.phraseTitle }) });
    check(await exerciseCard.count() === 1, 'Название материала потерялось после открытия черновика');
    await exerciseCard.getByRole('button', { name: 'Редактировать', exact: true }).click();
    check(await page.locator('.cs-block-edit').getByRole('button', { name: 'Открыть оригинал' }).isVisible(), 'Не восстановилось действие для своего материала');
    await page.getByRole('button', { name: 'Готово', exact: true }).click();
    check(await page.locator('.cr-text s').first().evaluate(el => getComputedStyle(el).fontSize === '22px'), 'Оформление не восстановилось');
    const preview = await api(page, `/author/courses/${id}/preview/${lesson.id}`, 'POST', {});
    check(preview.status === 200, 'Предпросмотр не запустился');
    const previewState = (await api(page, `/course-sessions/${preview.data.id}`)).data;
    check(previewState.preview === true, 'Предпросмотр стал реальным занятием');
    await page.getByRole('button', { name: 'Опубликовать', exact: true }).click();
    await page.getByText('Я проверил учебные тексты, переводы и права на материалы.', { exact: true }).click();
    await page.getByRole('button', { name: 'Опубликовать курс', exact: true }).click();
    await page.getByRole('heading', { name: 'Курс опубликован', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Продолжить редактирование', exact: true }).click();
    await require('./touch-feedback-browser.cjs')({ api, base, browser, author, id, check, errors });
    await login(student, fixture.learner); await student.goto(base + '/courses/' + id);
    await student.getByRole('heading', { name: 'Проверка курса Ӕ/ӕ' }).waitFor();
    check(await student.locator('.cv-course-outcomes .cr-text span').evaluate(el => getComputedStyle(el).fontWeight === '700'),
      'Результаты обучения потеряли оформление после публикации');
    check(await student.getByText('Автор курса видит ваше имя и учебные результаты по этому курсу.', { exact: true }).count() === 0, 'На странице курса остался баннер');
    check(await student.locator('.cv-tabs').count() === 0, 'На странице курса остались вкладки каталога');
    check(await student.locator('.cv-summary, progress').count() === 0, 'На странице курса осталась боковая карточка прогресса');
    check((await api(student, '/author/courses/' + id)).status === 403, 'Ученик получил авторский доступ');
    check((await api(student, '/author/lesson-library')).status === 403, 'Ученик получил библиотеку автора');
    check((await api(student, `/courses/${id}/reviews/mine`, 'PUT', { score: 5 })).status === 403, 'Оценка до прохождения урока');
    const noCsrf = await student.request.post(base + `/api/v1/courses/${id}/enroll`, { data: {} }); check(noCsrf.status() === 400, 'Нет CSRF-защиты');
    await student.getByRole('button', { name: 'Начать курс', exact: true }).click(); await student.waitForURL(/courses\/sessions\//);
    const sessionId = new URL(student.url()).pathname.split('/').pop();
    await student.getByRole('button', { name: 'Продолжить', exact: true }).waitFor();
    check(await student.locator('.cv-step[aria-current="step"]').textContent() === '1', 'Новый курс открылся не с первого блока');
    await student.goto(base + '/courses/' + id);
    await student.locator('.cv-course-status').getByRole('button', { name: 'Продолжить', exact: true }).waitFor();
    check(await student.getByRole('button', { name: 'Начать курс', exact: true }).count() === 0, 'Начатый курс снова предлагает начать');
    await student.screenshot({ path: path.join(out, 'course-started-phone.png'), fullPage: true });
    await student.locator('.cv-course-status').getByRole('button', { name: 'Продолжить', exact: true }).click();
    await student.waitForURL(base + '/courses/sessions/' + sessionId);
    check(true, 'Продолжение создало прежнюю сессию');
    const restarts = await Promise.all([1, 2, 3].map(() => api(student, `/courses/${id}/lessons/${lesson.id}/sessions`, 'POST', {})));
    check(restarts.every(r => r.status === 200 && r.data.id === sessionId), 'Повторный запуск создал дубликат');
    check(await student.locator('.cv-tabs, .cv-player progress:visible').count() === 0, 'В занятии остались вкладки или полоска вне содержания');
    check(await student.getByText('Автор курса видит ваше имя и учебные результаты по этому курсу.', { exact: true }).count() === 0, 'В проигрывателе остался баннер');
    check(await student.locator('.cv-step').nth(1).isEnabled(), 'Свободный переход к блоку заблокирован');
    const initial = (await api(student, `/course-sessions/${sessionId}`)).data;
    check(initial.theme === 'sky', 'Палитра не передана в занятие');
    check((await api(student, `/course-sessions/${sessionId}?block=${initial.steps[1].id}`)).status === 200, 'Просмотр блока недоступен');
    await student.locator('.cv-step').first().click();
    check(await student.locator('.cr-text s').first().evaluate(el => {
      const style = getComputedStyle(el), paragraph = getComputedStyle(el.parentElement);
      return style.fontSize === '22px' && style.fontStyle === 'italic' && style.fontSynthesisStyle === 'auto'
        && style.textDecorationLine.includes('line-through') && style.backgroundImage === 'none'
        && paragraph.textAlign === 'center' && parseFloat(paragraph.paddingInlineStart) > 0;
    }), 'Публикация потеряла курсив, зачёркивание или оформление абзаца');
    check(await student.locator('.cr-block-content').evaluate(el => getComputedStyle(el).textAlign === 'right'),
      'Выравнивание блока не дошло до проигрывателя');
    await student.getByRole('button', { name: 'Продолжить', exact: true }).click();
    await student.getByRole('button', { name: 'Проверить ответ', exact: true }).waitFor();
    check(await student.locator('.course-exercise-heading h2').evaluate(el => el === document.activeElement),
      'После объяснения фокус не перешёл к заголовку упражнения');
    await student.locator('.cv-step').first().click();
    await student.locator('.cr-text').waitFor();
    check(await student.locator('.cv-step').first().evaluate(el => el.classList.contains('is-complete')), 'Пройденный квадрат не зелёный');
    await student.reload(); await student.locator('.cr-text').waitFor();
    check((await api(student, `/course-sessions/${sessionId}`)).data.step === 1, 'Просмотр предыдущего шага сбросил прогресс');
    await student.locator('.cv-step').nth(1).click();
    await student.getByRole('button', { name: 'Проверить ответ', exact: true }).waitFor();
    await student.reload(); await student.getByRole('button', { name: 'Проверить ответ', exact: true }).waitFor();
    const resumed = (await api(student, `/course-sessions/${sessionId}`)).data;
    check(resumed.step === 1 && resumed.block.result === null, 'Не восстановлен незавершённый блок');
    const drawerToggle = student.getByRole('button', { name: 'Содержание', exact: true });
    const contents = student.getByRole('dialog', { name: 'Программа курса' });
    const courseMeter = contents.getByRole('progressbar', { name: 'Прогресс по курсу' });
    await drawerToggle.click();
    check(await courseMeter.evaluate(el => el.value === 1 && el.max === 2), 'Общий прогресс не учитывает частично пройденный урок');
    const lessonMeter = contents.getByRole('button', { name: /Первый урок\. Пройдено 1 из 2 блоков/ });
    check(await lessonMeter.evaluate(el => el.style.getPropertyValue('--cv-lesson-fill') === '50%'), 'Шкала урока не заполнена наполовину');
    await contents.screenshot({ path: path.join(out, 'drawer-progress-phone.png'), animations: 'disabled' });
    await student.keyboard.press('Escape');
    await contents.waitFor({ state: 'hidden' });
    check(!JSON.stringify(resumed).includes('expectedAnswer'), 'Эталон раскрыт до ответа');
    const foreign = await api(page, `/course-sessions/${sessionId}`); check(foreign.status === 404, 'Чужая сессия доступна');
    check(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Урок выходит за мобильный экран');
    await student.screenshot({ path: path.join(out, 'lesson-phone.png'), fullPage: true });
    // A failed attempt remains in history, but must not complete a course block.
    const tiles = student.locator('#exercise-tiles button');
    const draftRequest = student.waitForResponse(response => response.request().method() === 'PUT' &&
      response.url().endsWith('/draft') && response.status() === 204);
    await tiles.first().click();
    await draftRequest;
    const selectedWord = await student.locator('#exercise-picked button').textContent();
    await student.reload();
    await student.locator('#exercise-picked button').waitFor();
    check(await student.locator('#exercise-picked button').textContent() === selectedWord, 'Выбранное слово не восстановилось');
    await student.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
    await student.locator('#exercise-result.is-incorrect').waitFor();
    check(await student.locator('#exercise-picked.is-correct').count() === 0, 'Неверная фраза подсвечена зелёным');
    const repeated = await api(student, `/course-sessions/${sessionId}/answers`, 'POST', { blockId: lesson.blocks[1].id, tokenIndices: [0] });
    check(repeated.status === 200 && repeated.data.alreadySubmitted, 'Повтор ответа создал новый результат');
    check((await api(student, `/course-sessions/${sessionId}/next`, 'POST', { blockId: lesson.blocks[1].id })).status === 409, 'Неверный ответ завершил блок');
    await student.getByRole('button', { name: 'Попробовать снова', exact: true }).click();
    await student.getByRole('button', { name: 'Проверить ответ', exact: true }).waitFor();
    for (const word of fixture.expected.split(/\s+/)) await student.locator('#exercise-tiles').getByRole('button', { name: word, exact: true }).first().click();
    const phraseResult = student.locator('#exercise-result');
    check(await student.locator('#exercise-picked.is-correct').count() === 0, 'Фраза подсвечена до проверки');
    const feedbackOffset = () => phraseResult.evaluate(el =>
      el.getBoundingClientRect().top - el.closest('.cv-exercise-block').getBoundingClientRect().top);
    const beforeFeedback = await feedbackOffset();
    await student.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
    await student.locator('#exercise-result.is-correct').waitFor();
    check(await student.locator('#exercise-picked.is-correct + #exercise-result.is-correct').isVisible() &&
      (await phraseResult.innerText()).includes('Отлично! Фраза собрана верно.') &&
      !(await student.locator('#exercise-result').innerText()).includes('Правильный ответ:') &&
      !await student.locator('#exercise-submit').isVisible(), 'Верный ответ в уроке показывается отдельно от собранной фразы');
    check(Math.abs((await feedbackOffset()) - beforeFeedback) < 1, 'Результат меняет положение после проверки');
    const phraseUrl = `/course-sessions/${sessionId}?block=${lesson.blocks[1].id}`;
    const completedPhrase = (await api(student, phraseUrl)).data;
    const exerciseFooter = student.locator('.cv-exercise-block > .cv-exercise-actions');
    const replay = exerciseFooter.getByRole('button', { name: 'Собрать заново', exact: true });
    check(await replay.isVisible() && await exerciseFooter.getByRole('button', { name: 'Продолжить', exact: true }).isVisible() &&
      await student.locator('#exercise-result button').count() === 0,
      'Действия после ответа должны остаться в нижней панели');
    await student.reload();
    await student.locator('#exercise-result.is-correct').waitFor();
    check(await phraseResult.evaluate(el => el.getAnimations().length === 0 &&
      !el.previousElementSibling.classList.contains('show-correct-transition')),
      'Восстановленный результат проигрывает анимацию снова');
    await replay.press('Enter');
    await student.locator('#exercise-result.is-correct').waitFor({ state: 'hidden' });
    const replayedPhrase = (await api(student, phraseUrl)).data;
    check(replayedPhrase.completed && replayedPhrase.steps[1].completed && !replayedPhrase.block.result &&
      replayedPhrase.block.attemptId !== completedPhrase.block.attemptId, 'Повтор фразы сбросил зачёт или не открыл новую попытку');
    check(await student.locator('#exercise-picked button').count() === 0 &&
      await student.locator('#exercise-tiles button').first().evaluate(el => el === document.activeElement),
      'Повтор фразы не очистил ответ или не вернул фокус');
    for (const word of fixture.expected.split(/\s+/)) {
      await student.locator('#exercise-tiles').getByRole('button', { name: word, exact: true }).first().click();
    }
    await student.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
    await replay.waitFor();
    await student.getByRole('button', { name: 'Продолжить', exact: true }).click();
    await student.getByRole('heading', { name: 'Урок пройден', exact: true }).waitFor();
    await drawerToggle.click();
    check(await courseMeter.evaluate(el => el.value === 2 && el.max === 2), 'Общий прогресс не обновился после ответа');
    await student.keyboard.press('Escape');
    await contents.waitFor({ state: 'hidden' });
    await student.goto(base + '/courses/' + id); await student.getByText('Курс пройден', { exact: true }).waitFor();
    await require('./course-reviews-browser.cjs')({ student, guestPage, page, id, base, api, check, out });
    const heroPhoto = student.locator('.cv-hero-image');
    for (const width of [320, 390, 531]) {
      await student.setViewportSize({ width, height: 844 });
      check(await heroPhoto.evaluate(img => {
        const image = img.getBoundingClientRect();
        const intro = img.parentElement.querySelector('.cv-hero-intro').getBoundingClientRect();
        const copy = img.parentElement.querySelector('.cv-hero-copy').getBoundingClientRect();
        return Math.abs(image.width - image.height) < 1 && image.width <= 112 &&
          image.left >= intro.right && image.top < intro.bottom && copy.top >= image.bottom &&
          document.documentElement.scrollWidth <= innerWidth + 1;
      }), 'Фото вытеснило текст или вышло за экран при ширине ' + width);
      if (width === 531) await student.screenshot({ path: path.join(out, 'course-compact-531.png'), fullPage: true });
    }
    await student.setViewportSize({ width: 390, height: 844 });
    await student.screenshot({ path: path.join(out, 'course-completed-phone.png'), fullPage: true });
    await student.setViewportSize({ width: 1440, height: 1000 });
    check(await heroPhoto.evaluate(img => {
      const image = img.getBoundingClientRect();
      const title = img.parentElement.querySelector('.cv-hero-text').getBoundingClientRect();
      return Math.abs(image.width - image.height) < 1 && image.left > title.right;
    }), 'На широком экране фото не справа от текста');
    await student.screenshot({ path: path.join(out, 'course-completed-wide.png'), fullPage: true });
    await student.setViewportSize({ width: 390, height: 844 });
    const completedLesson = student.locator('.cv-course-program').getByRole('button', { name: lesson.title, exact: true });
    check(await completedLesson.getAttribute('aria-describedby') !== null, 'В строке урока недоступен статус прохождения');
    await completedLesson.press('Enter');
    await student.waitForURL(url => url.pathname.includes('/courses/sessions/') && url.searchParams.get('block') === lesson.blocks[1].id);
    check(await student.locator('.cv-step[aria-current="step"]').textContent() === '2', 'Повторное открытие показало не последний блок');
    await student.goto(base + '/courses/' + id);
    await student.getByRole('button', { name: 'Повторить курс', exact: true }).click();
    await student.waitForURL(url => url.pathname.includes('/courses/sessions/') && url.searchParams.get('block') === lesson.blocks[0].id);
    check(await student.locator('.cv-step[aria-current="step"]').textContent() === '1' &&
      (await api(student, `/course-sessions/${sessionId}`)).data.completed, 'Повтор курса не открыл начало или сбросил прогресс');
    await student.goto(base + '/my-courses');
    const myCourse = student.locator('.cm-list').getByRole('progressbar', { name: 'Прогресс: Проверка курса Ӕ/ӕ', exact: true });
    await myCourse.waitFor();
    check(await myCourse.getAttribute('aria-valuetext') === '100%, 2 из 2 блоков', 'Прогресс моих курсов');
    await student.goto(base + '/profile');
    await student.getByRole('heading', { name: 'Профиль', exact: true }).waitFor();
    check(await student.getByRole('link', { name: /Преподавание/ }).count() === 0, 'У ученика виден преподавательский раздел');
    await student.goto(base + '/my-courses?level=' + encodeURIComponent('Продвинутый'));
    await myCourse.waitFor();
    check(await student.getByRole('radiogroup', { name: 'Уровень курса' }).count() === 0 &&
      !new URL(student.url()).searchParams.has('level'), 'Личные курсы всё ещё фильтруются по уровню');
    const phoneCourseNav = student.getByRole('navigation', { name: 'Навигация по курсам' });
    check(await phoneCourseNav.getByRole('link', { name: 'Мои курсы', exact: true }).getAttribute('aria-current') === 'page', 'Личные курсы не отмечены в мобильной навигации');
    await phoneCourseNav.getByRole('link', { name: 'Каталог', exact: true }).press('Enter');
    await student.getByRole('heading', { name: 'Каталог курсов', exact: true }).waitFor();
    check(await phoneCourseNav.getByRole('link', { name: 'Каталог', exact: true }).getAttribute('aria-current') === 'page', 'Каталог не отмечен в мобильной навигации');
    await student.setViewportSize({ width: 768, height: 840 });
    await student.getByRole('button', { name: 'Открыть меню' }).click();
    await student.locator('.tablet-navigation').getByRole('link', { name: 'Мои курсы' }).click();
    await student.getByRole('heading', { name: 'Мои курсы', exact: true }).waitFor();
    await student.setViewportSize({ width: 390, height: 844 });
    // Save from two tabs: the stale draft must lose, while the published version remains pinned.
    const stale = (await api(page, '/author/courses/' + id)).data;
    const updated = JSON.parse(stale.draftJson); updated.title = 'Новая публикация';
    const changed = await api(page, '/author/courses/' + id + '/draft', 'PATCH', { stamp: stale.draftStamp, draft: updated }); check(changed.status === 200, 'Изменение курса');
    check((await api(page, '/author/courses/' + id + '/draft', 'PATCH', { stamp: stale.draftStamp, draft })).status === 409, 'Устаревшая вкладка перезаписала данные');
    check((await api(page, '/author/courses/' + id + '/publish', 'POST', { stamp: changed.data.draftStamp, reviewed: true })).status === 200, 'Новая публикация');
    check((await api(student, '/courses/' + id)).data.title === 'Новая публикация', 'Программа ученика не обновилась');
    const versions = (await api(page, `/author/courses/${id}/versions`)).data.versions;
    check(versions.length === 2 && versions[0].title === 'Новая публикация', 'Не видна история публикаций');
    const historic = await api(page, `/author/courses/${id}/preview/${lesson.id}?version=${versions[1].id}`, 'POST', {});
    check(historic.status === 200 && (await api(page, `/course-sessions/${historic.data.id}`)).data.preview, 'Исторический предпросмотр не открылся');
    check((await api(page, `/author/courses/${id}/versions/${versions[1].id}/restore`, 'POST', { stamp: changed.data.draftStamp })).status === 200, 'Версия не восстановлена');
    check((await api(student, '/courses/' + id)).data.title === 'Новая публикация', 'Восстановление изменило публикацию');
    const restored = (await api(page, `/author/courses/${id}`)).data;
    const linkedVersion = (await api(page, `/author/courses/${id}/lessons/${lesson.id}/library`, 'POST', { stamp: restored.draftStamp })).data;
    const linkedCourses = [];
    for (let i = 0; i < 2; i++) {
      const inclusion = (await api(page, `/author/lesson-library/${library[0].id}/inclusion`)).data;
      const response = await api(page, '/author/courses', 'POST', { title: 'Связанный курс ' + i, description: 'Проверка', modules: [
        { id: require('node:crypto').randomUUID(), title: 'Модуль', lessons: [inclusion] }
      ] });
      check(response.status === 201, 'Связанный урок не сохранён');
      linkedCourses.push(response.data);
    }
    const changes = await api(page, `/author/lesson-library/${linkedVersion.id}/update`, 'POST', { courses: [{ courseId: linkedCourses[0].id, stamp: 0 }] });
    check(changes.status === 200 && changes.data[0].saved, 'Связанный черновик не обновился');
    const included = async course => JSON.parse((await api(page, `/author/courses/${course.id}`)).data.draftJson).modules[0].lessons[0];
    const firstLink = await included(linkedCourses[0]); const secondLink = await included(linkedCourses[1]);
    check(firstLink.libraryVersionId === linkedVersion.id && secondLink.libraryVersionId === library[0].id && firstLink.blocks[0].id !== secondLink.blocks[0].id, 'Обновились чужие включения или совпали ID блоков');
    check((await api(student, `/author/courses/${id}/analytics`)).status === 403, 'Ученик видит отчёт автора');
    await page.goto(base + `/author/courses/${id}/analytics?days=7`);
    await page.getByRole('heading', { name: 'Результаты учеников', exact: true }).waitFor();
    await page.locator('.cv-report-student').first().waitFor();
    check(await page.locator('.cv-report-table img').count() === 0, 'В отчёте остались аватары');
    check((await api(page, `/author/courses/${id}/analytics`)).data.students.every(student => !('avatar' in student)), 'Отчёт передаёт данные аватара');
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Отчёт переполняет экран шириной ' + width);
      if (width === 390) await page.screenshot({ path: path.join(out, 'analytics-phone.png'), fullPage: true });
    }
    await page.screenshot({ path: path.join(out, 'analytics-wide.png'), fullPage: true });
    await page.locator('.cv-report-student').first().focus();
    await page.keyboard.press('Enter');
    await page.getByRole('link', { name: '← Результаты курса', exact: true }).waitFor();
    check(await page.locator('#courses-workspace .back-link').count() === 1, 'В карточке ученика две ссылки назад');
    check((await page.locator('#courses-workspace .back-link').getAttribute('href')).endsWith('?days=7'), 'Возврат сбрасывает период отчёта');
    await guestPage.goto(base + '/courses/' + id); await guestPage.getByRole('heading', { name: 'Новая публикация' }).waitFor();
    await guestPage.getByRole('button', { name: 'Начать курс', exact: true }).click(); await guestPage.waitForURL(/courses\/sessions\//);
    await guestPage.getByRole('button', { name: 'Продолжить', exact: true }).click(); await guestPage.getByRole('button', { name: 'Проверить ответ', exact: true }).waitFor();
    const guestSessionUrl = guestPage.url();
    await guestPage.goto(base + '/courses/' + id);
    await guestPage.locator('.cv-course-status').getByRole('button', { name: 'Продолжить', exact: true }).click();
    await guestPage.waitForURL(url => url.pathname === new URL(guestSessionUrl).pathname); check(true, 'Гость продолжает начатую сессию');
    check(true, 'Гостевое прохождение');
    await page.goto(base + '/courses');
    const catalogSearch = page.getByLabel('Поиск по названию', { exact: true });
    const clearSearch = page.getByRole('button', { name: 'Очистить поиск' });
    const levelFilter = page.getByRole('radiogroup', { name: 'Уровень курса' });
    const allLevels = levelFilter.getByRole('radio', { name: 'Все уровни' });
    const advanced = levelFilter.getByRole('radio', { name: 'Продвинутый' });
    const searchBounds = await catalogSearch.boundingBox();
    check(await allLevels.isChecked() && await levelFilter.getByRole('radio').count() === 4, 'Варианты уровня доступны сразу');
    await catalogSearch.fill('Новая публикация');
    await page.waitForURL(url => url.searchParams.get('q') === 'Новая публикация');
    const catalogCard = page.getByRole('link', { name: 'Новая публикация', exact: true });
    check(await catalogCard.isVisible() && await page.locator('.cm-catalog-grid a').count() === 1 &&
      (await catalogSearch.boundingBox()).width === searchBounds.width, 'Поиск не отфильтровал карточки или изменил ширину поля');
    await clearSearch.click();
    check(await catalogSearch.inputValue() === '' && await catalogSearch.evaluate(el => el === document.activeElement), 'Сброс не вернул фокус полю');
    await allLevels.press('ArrowLeft');
    await page.waitForURL(url => url.searchParams.get('level') === 'Продвинутый');
    await page.reload();
    check(await advanced.isChecked(), 'Уровень не восстановился из ссылки');
    await page.screenshot({ path: path.join(out, 'catalog-filter-wide.png') });
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    check(await levelFilter.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
    }), 'Фильтр выходит за экран');
    await allLevels.check();
    await page.waitForURL(url => !url.searchParams.has('level'));
    await catalogSearch.fill('Новая публикация');
    await page.waitForURL(url => url.searchParams.get('q') === 'Новая публикация');
    await page.screenshot({ path: path.join(out, 'catalog-filter-phone.png') });
    await catalogCard.press('Enter');
    await page.waitForURL(base + '/courses/' + id);
    await page.getByRole('heading', { name: 'Новая публикация', exact: true }).waitFor();
    check(true, 'Карточка открывает программу курса с клавиатуры');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    // Switching lessons within a free-order course preserves the unfinished session.
    const secondDraft = (await api(page, '/author/courses/' + second.id)).data;
    const nextDraft = JSON.parse(secondDraft.draftJson);
    const nextLesson = {
      id: require('node:crypto').randomUUID(), title: 'Следующее занятие',
      blocks: ['Объяснение', 'Закрепление'].map(title => ({
        id: require('node:crypto').randomUUID(), kind: 'theory', title, text: 'Прочитайте пример и повторите его вслух.\n\n'.repeat(30)
      }))
    };
    nextDraft.description = 'Проверка переходов'; nextDraft.modules[0].lessons.push(nextLesson);
    const savedSecond = (await api(page, '/author/courses/' + second.id + '/draft', 'PATCH', { stamp: secondDraft.draftStamp, draft: nextDraft })).data;
    check((await api(page, '/author/courses/' + second.id + '/publish', 'POST', { stamp: savedSecond.draftStamp, reviewed: true })).status === 200, 'Курс для переходов не опубликован');
    await student.goto(base + '/courses/' + second.id); await student.getByRole('button', { name: 'Начать курс', exact: true }).click();
    const contentsToggle = student.getByRole('button', { name: 'Содержание', exact: true });
    await contentsToggle.waitFor(); const firstSessionUrl = student.url();
    await contentsToggle.click(); await student.locator('.cv-drawer-lesson').filter({ hasText: nextLesson.title }).click();
    await student.getByRole('heading', { name: 'Следующее занятие', exact: true }).waitFor();
    const continueTheory = student.getByRole('button', { name: 'Продолжить', exact: true });
    for (const [width, height] of [[320, 568], [1440, 900], [390, 844]]) {
      await student.setViewportSize({ width, height });
      if (await student.locator('.cv-step[aria-current="step"]').textContent() === '2') await student.locator('.cv-step').first().click();
      await student.getByRole('heading', { name: 'Объяснение', exact: true }).waitFor();
      await continueTheory.scrollIntoViewIfNeeded();
      if (width === 1440) await continueTheory.press('Enter'); else await continueTheory.click();
      await student.getByRole('button', { name: 'Шаг 2: Закрепление, пройден', exact: true }).waitFor();
      check(await student.getByRole('heading', { name: 'Закрепление', exact: true }).evaluate(el => {
        const rect = el.getBoundingClientRect();
        return document.activeElement === el && rect.top >= 0 && rect.bottom < innerHeight / 2;
      }), 'После «Продолжить» начало следующего объяснения не в фокусе или вне экрана: ' + width);
    }
    const completedSession = new URL(student.url()).pathname;
    await contentsToggle.click(); await student.waitForTimeout(350); check(await student.locator('.cv-course-drawer').evaluate(e => e.open), 'Панель свернулась сразу после открытия'); await student.locator('.cv-course-drawer').hover(); await student.mouse.move(student.viewportSize().width - 20, 300); await student.locator('.cv-course-drawer').waitFor({ state: 'hidden' }); check(true, 'Панель закрылась при уходе мыши'); await contentsToggle.click(); await student.keyboard.press('Escape'); await student.locator('.cv-course-drawer').waitFor({ state: 'hidden' }); check(await student.locator('.cv-course-drawer').evaluate(e => !e.open), 'Панель не закрывается Escape'); await contentsToggle.click(); await student.locator('.cv-drawer-lesson').first().click();
    await student.waitForURL(url => url.pathname === new URL(firstSessionUrl).pathname); check(true, 'Переход вернул сохранённую сессию');
    await contentsToggle.click();
    await student.getByRole('button', { name: /Следующее занятие\. Пройдено 2 из 2 блоков/ }).click();
    await student.waitForURL(url => url.pathname === completedSession && url.searchParams.get('block') === nextLesson.blocks[0].id);
    check(await student.locator('.cv-step[aria-current="step"]').textContent() === '1' &&
      await student.locator('.cv-step.is-complete').count() === 2, 'Переход в завершённый урок открыл последний блок или изменил прогресс');
    await student.goto(base + '/courses');
    const enrolledCard = student.getByRole('link', { name: 'Другой курс', exact: true });
    await enrolledCard.locator('.cm-art').click();
    await student.waitForURL(base + '/courses/' + second.id);
    await student.locator('.cv-course-status').getByRole('button', { name: 'Продолжить', exact: true }).click();
    await student.waitForURL(/\/courses\/sessions\//);
    check(true, 'Щелчок по миниатюре открывает программу, из которой можно продолжить курс');
    await student.goto(firstSessionUrl);
    await student.setViewportSize({ width: 1440, height: 1000 });
    await student.getByRole('heading', { name: 'Изменённая копия', exact: true }).waitFor();
    check(await student.locator('.cv-player').evaluate(el => el.getBoundingClientRect().width > 1000), 'Контейнер остался узким');
    await student.screenshot({ path: path.join(out, 'lesson-wide.png'), fullPage: true });
    await require('./material-themes-browser.cjs')({
      browser, author, learner, base, session: student.url(), editor: base + '/author/courses/' + second.id, check, out
    });
    await page.keyboard.press('Tab'); check(await page.evaluate(() => document.activeElement !== document.body), 'Нет клавиатурного фокуса');
    await page.goto(base + '/courses');
    await page.locator('.cm-catalog-card').first().waitFor();
    await page.screenshot({ path: path.join(out, 'catalog-wide.png'), fullPage: true });
    await page.goto(base + '/courses/teaching');
    await page.getByRole('link', { name: 'Материалы упражнений', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/editor');
    await page.getByRole('heading', { name: 'Что вы хотите добавить?' }).waitFor();
    const dialogueEntry = page.locator('.editor-choices a[href^="/editor/new/dialogue"]');
    check(await page.locator('.editor-choices > a').count() === 12 &&
      await dialogueEntry.count() === 1 && await dialogueEntry.isVisible() && (await dialogueEntry.innerText()).includes('комикс') &&
      await page.locator('.editor-choices a[href="/editor/new/video"]').isVisible() &&
      await page.locator('.editor-choices a[href="/editor/new/grouping"]').isVisible(), 'При объединении потерялись типы материалов');
    await page.screenshot({ path: path.join(out, 'materials-wide.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Материалы выходят за экран');
    await page.screenshot({ path: path.join(out, 'materials-phone.png'), fullPage: true });

    const uuid = require('node:crypto').randomUUID;
    const mediaBlock = { id: uuid(), kind: 'listening', title: 'Запись', text: '', materialId: fixture.missingAudioId };
    const mediaLesson = { id: uuid(), title: 'Аудирование', blocks: [mediaBlock] };
    const mediaDraft = { title: 'Курс с записью', description: 'Проверка медиа', modules: [{ id: uuid(), title: 'Программа', lessons: [mediaLesson] }],
      coverPath: '/media/course-covers/' + uuid().replaceAll('-', '') + '.png' };
    const mediaCourse = (await api(page, '/author/courses', 'POST', mediaDraft)).data;
    const mediaAuthorUrl = '/author/courses/' + mediaCourse.id;
    const publicationIssues = await api(page, mediaAuthorUrl + '/publication-issues');
    check(publicationIssues.status === 200 && publicationIssues.data.some(issue => issue.message.includes('Главное фото')), 'Проверка пропустила отсутствующее главное фото');
    check(publicationIssues.data.some(issue => issue.blockId === mediaBlock.id && issue.lessonId === mediaLesson.id), 'Проверка не указала блок с отсутствующей записью');
    mediaDraft.coverPath = null;
    const withoutCover = await api(page, mediaAuthorUrl + '/draft', 'PATCH', { stamp: mediaCourse.draftStamp, draft: mediaDraft });
    check(withoutCover.status === 200 && (await api(page, mediaAuthorUrl + '/publish', 'POST', { stamp: withoutCover.data.draftStamp, reviewed: true })).status === 400, 'Курс опубликовался с отсутствующей записью');
    check((await api(guestPage, '/courses/' + mediaCourse.id)).status === 404, 'Неудачная публикация открыла черновик');

    mediaBlock.materialId = fixture.playableAudioId;
    const withAudio = await api(page, mediaAuthorUrl + '/draft', 'PATCH', { stamp: withoutCover.data.draftStamp, draft: mediaDraft });
    check(withAudio.status === 200 && (await api(page, mediaAuthorUrl + '/publish', 'POST', { stamp: withAudio.data.draftStamp, reviewed: true })).status === 200, 'Курс с существующей записью не опубликовался');
    check((await author.request.get(base + fixture.audioPath)).status() === 200, 'Автор не может открыть свою запись');
    check((await guest.request.get(base + fixture.audioPath)).status() === 404 && (await learner.request.get(base + fixture.audioPath)).status() === 404, 'Прямая ссылка открывает личную запись');
    const mediaStart = await api(student, `/courses/${mediaCourse.id}/lessons/${mediaLesson.id}/sessions`, 'POST', {});
    check(mediaStart.status === 200, 'Ученик не может начать аудирование');
    await student.goto(base + '/courses/sessions/' + mediaStart.data.id);
    await student.locator('audio').waitFor();
    await student.waitForFunction(() => document.querySelector('audio')?.readyState >= 1);
    const streamUrl = await student.locator('audio').getAttribute('src');
    check(streamUrl.startsWith('/api/v1/course-sessions/') && streamUrl !== fixture.audioPath, 'Плеер использует прямую ссылку вместо защищённой');
    const range = await learner.request.get(base + streamUrl, { headers: { Range: 'bytes=0-43' } });
    check(range.status() === 206 && (await range.body()).subarray(0, 4).toString() === 'RIFF', 'Плеер не может загружать запись по частям');
    check((await guest.request.get(base + streamUrl)).status() === 404 && (await author.request.get(base + streamUrl)).status() === 404, 'Чужая сессия открывает запись');
    const listeningOptions = student.locator('#listening-options button');
    check(await listeningOptions.count() === 4 && await student.locator('#listening-transcript-block').isHidden(), 'У аудирования неверный формат или открыт текст записи до ответа');
    await listeningOptions.nth(2).click();
    await student.locator('#listening-result.is-correct').waitFor();
    check(await listeningOptions.nth(2).evaluate(option => option.classList.contains('is-correct')), 'Правильный вариант аудирования не выделен');
    check(await student.getByRole('button', { name: 'Продолжить', exact: true }).isVisible(), 'Верный ответ аудирования не завершил блок');


    const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const adminPage = await admin.newPage();
    await login(adminPage, fixture.admin);
    await adminPage.goto(base + '/profile');
    const accountLinks = adminPage.getByRole('navigation', { name: 'Учётная запись' }).getByRole('link');
    check((await accountLinks.allTextContents()).map(text => text.trim()).join('|') ===
        'Учётная запись|Мои результаты|Панель администратора', 'Неверный порядок пунктов меню аккаунта');
    const nameForm = adminPage.locator('.profile-public-name');
    const publicName = nameForm.getByLabel('Имя', { exact: true });
    const existingName = await adminPage.locator('.profile-person-name').innerText();
    const nameTrigger = adminPage.getByRole('button', { name: /Публичное имя/ });
    await nameTrigger.click();
    check(await adminPage.getByRole('link', { name: 'Панель администратора', exact: true }).locator('svg').isVisible(), 'В профиле нет иконки админки');
    check(await publicName.getAttribute('required') !== null, 'Публичное имя не отмечено обязательным');
    await publicName.fill('   ');
    await nameForm.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await nameForm.getByRole('alert').filter({ hasText: 'Введите имя.' }).waitFor();
    check(await publicName.inputValue() === '   ' &&
        await adminPage.locator('.profile-person-name').innerText() === existingName &&
        await publicName.getAttribute('aria-invalid') === 'true', 'Ошибка имени потеряла введённое или сохранённое значение');
    await adminPage.setViewportSize({ width: 390, height: 800 });
    check(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Форма профиля переполняет мобильный экран');
    await publicName.press('Escape');
    await adminPage.waitForFunction(() => document.activeElement?.id === 'profile-name-trigger');
    check(await nameForm.isHidden(), 'Диалог имени не закрылся клавишей Escape');
    await adminPage.getByRole('link', { name: 'Все результаты' }).waitFor();
    await adminPage.waitForFunction(() => document.getElementById('progress-points')?.textContent !== '—');
    const profileLayouts = [];
    for (const width of [320, 390, 538, 1280]) {
        await adminPage.setViewportSize({ width, height: 800 });
        profileLayouts.push(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    check(profileLayouts.every(Boolean), 'Профиль переполняет экран');
    await adminPage.emulateMedia({ reducedMotion: 'reduce' });
    check(await adminPage.locator('.profile-summary').evaluate(node => getComputedStyle(node).animationName === 'none'),
        'Профиль игнорирует настройку уменьшения движения');
    await nameTrigger.click();
    await publicName.fill('Имя Ӕ ӕ');
    await nameForm.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await adminPage.getByRole('status').filter({ hasText: 'Имя сохранено.' }).waitFor();
    check(await adminPage.locator('.profile-person-name').innerText() === 'Имя Ӕ ӕ', 'Новое имя не отобразилось в профиле');

    await page.goto(base + mediaAuthorUrl);
    const publishButton = page.getByRole('button', { name: 'Опубликовать', exact: true });
    await publishButton.waitFor();
    const blockReason = 'Проверка уведомления автора';
    await adminPage.goto(base + '/admin/courses/' + mediaCourse.id);
    await adminPage.getByLabel('Причина').fill(blockReason);
    await adminPage.getByRole('button', { name: 'Заблокировать курс', exact: true }).click();
    await adminPage.getByRole('button', { name: 'Разблокировать курс', exact: true }).waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.locator('#courses-workspace [role=alert]').filter({ hasText: blockReason }).waitFor();
    check(await publishButton.isDisabled(), 'Открытый редактор не отреагировал на блокировку');
    check((await api(page, mediaAuthorUrl + '/lessons/' + mediaLesson.id + '/phrase-batch', 'POST',
      { stamp: withAudio.data.draftStamp, text: 'Ӕз цӕуын | Я иду', confirm: true })).status === 404,
      'Автор может добавить список заданий в заблокированный курс');
    check((await api(page, mediaAuthorUrl + '/publish', 'POST', { stamp: withAudio.data.draftStamp, reviewed: true })).data.error.includes(blockReason), 'Сервер скрыл причину при попытке публикации');
    await page.goto(base + '/courses/teaching');
    await page.locator('.cv-author-row').filter({ hasText: mediaDraft.title }).getByText('Причина: ' + blockReason).waitFor();
    check(true, 'Причина блокировки видна в списке автора');
    await page.goto(base + mediaAuthorUrl);
    await publishButton.waitFor();
    await adminPage.getByLabel('Причина').fill('Проверка снятия блокировки');
    await adminPage.getByRole('button', { name: 'Разблокировать курс', exact: true }).click();
    await adminPage.getByRole('button', { name: 'Заблокировать курс', exact: true }).waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(() => document.querySelector('.cs-header .cs-primary')?.disabled === false);
    check(await publishButton.isEnabled(), 'После снятия блокировки нельзя опубликовать курс');
    await admin.close();

    {
      const exerciseLesson = { id: uuid(), title: 'Первые фразы', blocks: [] };
      const batchCourse = (await api(page, '/author/courses', 'POST', {
        title: 'Осетинский язык', description: 'Собираем предложения из слов.',
        modules: [{ id: uuid(), title: 'Начальный уровень', lessons: [exerciseLesson] }]
      })).data;
      const courseUrl = '/author/courses/' + batchCourse.id;
      const endpoint = courseUrl + '/lessons/' + exerciseLesson.id + '/phrase-batch';
      const text = 'Ӕз дзурын иронау | Я говорю по-осетински\nӔз цӕуын\tЯ иду';
      const data = { stamp: batchCourse.draftStamp, text, confirm: true };
      check((await author.request.post(base + '/api/v1' + endpoint, { data })).status() === 400, 'Список принят без CSRF');
      check((await api(colleaguePage, endpoint, 'POST', data)).status === 404, 'Другой автор может добавить список');
      check((await api(student, endpoint, 'POST', data)).status === 403, 'Ученик может добавить список');
      check((await api(page, endpoint, 'POST', { ...data, text: text + '\nошибка' })).status === 400,
        'Подтверждение обошло проверку строк на сервере');
      const studio = await author.newPage();
      studio.on('pageerror', e => errors.push(e.message));
      await studio.setViewportSize({ width: 390, height: 844 });
      await studio.goto(base + courseUrl);
      await studio.getByRole('button', { name: 'Добавить блок', exact: true }).press('Enter');
      const picker = studio.getByRole('dialog', { name: 'Добавить блок', exact: true });
      check(await picker.getByRole('button', { name: /^Диалог / }).count() === 1
        && await picker.getByRole('button', { name: /^Комикс(?: |$)/ }).count() === 0,
        'Пакетное добавление вернуло дублирующий выбор комикса');
      await picker.getByRole('button', { name: /Добавить список фраз/ }).press('Enter');
      const panel = studio.getByRole('dialog', { name: 'Список фраз', exact: true });
      const input = panel.getByLabel('Фразы и переводы', { exact: true });
      const preview = panel.getByRole('button', { name: 'Проверить список' });
      const apply = panel.getByRole('button', { name: 'Добавить в урок' });
      await input.fill('Ӕз дзурын иронау | Я говорю по-осетински\nошибка');
      await preview.click();
      await panel.getByText(/Строка 2:/).waitFor();
      check(await apply.isDisabled(), 'Список с ошибкой можно сохранить');
      await panel.screenshot({ path: path.join(out, 'phrase-list-error.png') });
      await input.fill(text.slice(1));
      await input.press('Control+Home');
      await panel.getByRole('button', { name: 'Вставить букву Ӕ', exact: true }).click();
      check(await input.inputValue() === text, 'Не удалось вставить заглавную Ӕ в список');
      await preview.press('Enter');
      await panel.getByText('Заданий к добавлению: 2.').waitFor();
      check(await panel.locator('li').count() === 2 && await apply.isEnabled(), 'В списке нет двух отдельных заданий');
      const before = (await api(studio, courseUrl)).data;
      check(before.draftStamp === data.stamp && before.materials.length === 0, 'Проверка записала упражнения в урок');
      await input.fill(text.replace('\t', ' | '));
      check(await apply.isDisabled() && await panel.locator('li').count() === 0, 'После правки остался предыдущий просмотр');
      await preview.click();
      await panel.getByText('Заданий к добавлению: 2.').waitFor();
      for (const width of [320, 390, 1264]) {
        await studio.setViewportSize({ width, height: width < 600 ? 844 : 960 });
        check(await panel.evaluate(d => d.scrollWidth <= d.clientWidth + 1), 'Список выходит за пределы окна: ' + width);
        if (width === 390) check(await panel.evaluate(d => d.scrollHeight <= d.clientHeight + 1), 'Подтверждение скрыто на телефоне');
        if (width !== 320) await panel.screenshot({ path: path.join(out, 'phrase-list-' + width + '.png') });
      }
      await apply.click();
      await studio.getByText('Задания добавлены в черновик урока: 2.').waitFor();
      check((await api(studio, endpoint, 'POST', data)).status === 409, 'Повтор подтверждения создал ещё один список');
      await studio.setViewportSize({ width: 1264, height: 1180 });
      await studio.reload();
      const cards = studio.locator('.cs-canvas .cs-block');
      await cards.nth(1).waitFor();
      check(await cards.count() === 2 && (await cards.locator('.cs-block-body').allTextContents()).join('|') === 'Я говорю по-осетински|Я иду',
        'После перезагрузки задания объединены или перепутаны');
      await studio.locator('.cs-canvas').screenshot({ path: path.join(out, 'phrase-list-result.png') });
      await studio.getByRole('button', { name: 'Предпросмотр', exact: true }).click();
      for (const word of ['Ӕз', 'дзурын', 'иронау'])
        await studio.locator('#exercise-tiles').getByRole('button', { name: word, exact: true }).click();
      await studio.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
      await studio.locator('#exercise-result.is-correct').waitFor();
      await studio.getByRole('button', { name: 'Продолжить', exact: true }).click();
      for (const word of ['Ӕз', 'цӕуын'])
        await studio.locator('#exercise-tiles').getByRole('button', { name: word, exact: true }).click();
      await studio.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
      await studio.locator('#exercise-result.is-correct').waitFor();
      check(true, 'Каждую фразу можно отдельно пройти в уроке');

      // Размер следующего PATCH: как в редакторе, с обёрткой {stamp, draft}, а не длина JSON из БД.
      const saved = (await api(page, courseUrl)).data;
      const draft = JSON.parse(saved.draftJson);
      const lesson = draft.modules[0].lessons[0];
      const sample = lesson.blocks.slice();
      let stamp = saved.draftStamp;
      const patch = async () => {
        const response = await api(page, courseUrl + '/draft', 'PATCH', { stamp, draft });
        check(response.status === 200, 'Обычное сохранение рядом с лимитом: ' + response.status);
        stamp = response.data.draftStamp;
      };
      // При первом подтверждении версия перейдёт с 9 на 10: дополнительный байт тоже нужен.
      while (stamp < 8) await patch();
      draft.description = 'Ӕӕ «Текст» "кавычки" \\ <>&+\n\t🙂\u2028';
      const padding = Array.from({ length: 25 }, () => ({
        ...sample[0], id: uuid(), kind: 'theory', materialId: null, text: 'Ӕ'.repeat(20_000)
      }));
      draft.modules[0].lessons.push({ ...lesson, id: uuid(), title: 'Теория', blocks: padding });
      for (const target of [1_000_001, 1_000_000, 999_999]) {
        padding.at(-1).text = '';
        // Два уже созданных блока имеют те же поля и длины UUID, что и будущие.
        lesson.blocks.push(...sample);
        const remaining = target - Buffer.byteLength(JSON.stringify({ stamp: stamp + 2, draft }));
        padding.at(-1).text = 'ӕ'.repeat(Math.floor(remaining / 2)) + 'x'.repeat(remaining % 2);
        lesson.blocks.splice(-sample.length);
        await patch();
        const review = await api(page, endpoint, 'POST', { stamp, text });
        const result = await api(page, endpoint, 'POST', { stamp, text, confirm: true });
        if (target > 1_000_000) {
          check(review.status === 400 && result.status === 400 && result.data.error.includes('автосохранения'),
            'Импорт на один байт сверх лимита не отклонён до записи');
          await studio.setViewportSize({ width: 320, height: 568 });
          await studio.goto(base + courseUrl);
          await studio.getByRole('button', { name: 'Добавить блок', exact: true }).click();
          await studio.getByRole('button', { name: /Добавить список фраз/ }).click();
          const source = text.replace('\t', ' | ');
          await input.fill(source);
          await preview.press('Enter');
          const error = panel.getByRole('status').filter({ hasText: 'автосохранения' });
          await error.waitFor();
          for (const [width, height] of [[320, 568], [390, 844]]) {
            await studio.setViewportSize({ width, height });
            check(await error.evaluate(e => {
              const d = e.closest('dialog'), field = d.querySelector('textarea');
              const rect = e.getBoundingClientRect(), box = d.getBoundingClientRect();
              return document.activeElement === e && field.getAttribute('aria-describedby') === e.id &&
                field.getAttribute('aria-invalid') === 'true' && rect.top >= box.top && rect.bottom <= box.bottom &&
                d.scrollWidth <= d.clientWidth + 1;
            }), 'Ошибка размера недоступна на ширине ' + width);
            check(await input.inputValue() === source && await apply.isDisabled(), 'Ввод потерян или подтверждение активно');
            await panel.screenshot({ path: path.join(out, 'phrase-limit-' + width + '.png') });
          }
          await input.fill(source.split('\n')[0]);
          await preview.click();
          await panel.getByText('Заданий к добавлению: 1.').waitFor();
          check(await apply.isEnabled() && !await input.getAttribute('aria-invalid'), 'Нельзя исправить список после ошибки размера');
          await panel.getByRole('button', { name: 'Закрыть' }).click();
          const unchanged = (await api(page, courseUrl)).data;
          check(unchanged.draftStamp === stamp && unchanged.materials.length === sample.length &&
            JSON.stringify(JSON.parse(unchanged.draftJson)) === JSON.stringify(draft), 'Часть большого пакета сохранилась');
          continue;
        }
        check(review.status === 200 && result.status === 200, 'Допустимый пакет отклонён: ' + target);
        lesson.blocks.push(...result.data.blocks);
        stamp = result.data.draftStamp;
        draft.title = draft.title === 'Осетинский язык' ? 'Осетинский Язык' : 'Осетинский язык';
        const request = page.waitForRequest(r => r.method() === 'PATCH' && r.url().endsWith(courseUrl + '/draft'));
        await patch();
        check((await request).postDataBuffer().length === target, 'Размер PATCH в браузере отличается от ожидаемого');
      }
      await studio.close();
    }
    const deleteBody = { stamp: withAudio.data.draftStamp };
    check((await api(colleaguePage, mediaAuthorUrl, 'DELETE', deleteBody)).status === 404, 'Другой преподаватель может удалить курс');
    await colleague.close();
    const deleteWithoutCsrf = await author.request.delete(base + '/api/v1' + mediaAuthorUrl, { data: deleteBody });
    check(deleteWithoutCsrf.status() === 400, 'Удаление не защищено от CSRF');
    check((await api(page, mediaAuthorUrl, 'DELETE', { stamp: deleteBody.stamp + 1 })).status === 409, 'Курс удаляется из устаревшей вкладки');
    const savedLesson = await api(page, mediaAuthorUrl + '/lessons/' + mediaLesson.id + '/library', 'POST', deleteBody);
    check(savedLesson.status === 200, 'Урок не сохранён в личной библиотеке');
    const courseActions = page.getByRole('button', { name: 'Действия с курсом', exact: true });
    const deleteAction = page.getByRole('button', { name: 'Удалить курс', exact: true });
    const confirmDeletion = page.getByRole('dialog', { name: 'Удалить курс навсегда?' });
    await page.setViewportSize({ width: 390, height: 844 });
    await courseActions.click();
    await deleteAction.click();
    check(await confirmDeletion.getByRole('button', { name: 'Отмена', exact: true }).evaluate(el => el === document.activeElement), 'Подтверждение не ставит фокус на отмену');
    await confirmDeletion.screenshot({ path: path.join(out, 'delete-course-phone.png') });
    await page.keyboard.press('Escape');
    await confirmDeletion.waitFor({ state: 'hidden' });
    check((await api(page, mediaAuthorUrl)).status === 200, 'Отмена удалила курс');
    await courseActions.click();
    await deleteAction.click();
    await confirmDeletion.getByRole('button', { name: 'Удалить навсегда', exact: true }).click();
    await page.waitForURL(base + '/courses/teaching');
    check((await api(guestPage, '/courses/' + mediaCourse.id)).status === 404 &&
        (await api(student, '/course-sessions/' + mediaStart.data.id)).status === 404 &&
        (await learner.request.get(base + streamUrl)).status() === 404, 'Старые ссылки открывают удалённый курс, урок или запись');
    for (const [viewer, list] of [[page, '/author/courses'], [student, '/me/courses'], [guestPage, '/courses']]) {
      check(!(await api(viewer, list)).data.some(course => course.id === mediaCourse.id), 'Удалённый курс остался в списке ' + list);
    }
    const libraryAfterDeletion = (await api(page, '/author/lesson-library')).data.find(entry => entry.id === savedLesson.data.id);
    check(libraryAfterDeletion?.sourceAvailable === false && libraryAfterDeletion.lesson.title === mediaLesson.title, 'Удаление затронуло сохранённый урок библиотеки');
    await page.setViewportSize({ width: 1440, height: 1000 });

    await require('./course-studio-ux.cjs')({ api, base, page, check, author, browser });
    await require('./course-publication-issues.cjs')({ api, base, page, check, out, legacySettingsId: fixture.legacySettingsId });
    await require('./course-theory-media.cjs')({ api, base, page, student, author, learner, guest, browser, login, fixture, check, out });
    await require('./video-puzzle-browser.cjs')({ api, base, page, student, author, learner, guest, browser, login, fixture, check, out });
    await require('./exercise-dialects-browser.cjs')({ api, base, page, student, check, out });
    const shared = await guest.newPage();
    shared.on('pageerror', error => errors.push(error.message));
    await shared.goto(base + '/courses/' + fixture.practiceCourseId);
    const practice = await api(shared, `/courses/${fixture.practiceCourseId}/lessons/${fixture.practiceLessonId}/sessions`, 'POST', {});
    check(practice.status === 200, 'Гостевая сессия для общих проигрывателей не открылась: ' + practice.status);
    const practiceUrl = '/course-sessions/' + practice.data.id;
    const practiceState = (await api(shared, practiceUrl)).data;
    const media = await author.request.get(base + fixture.audioPath);
    const wave = await media.body();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2uoAAAAASUVORK5CYII=', 'base64');
    await shared.route('**/api/v1' + practiceUrl + '/media/*', route => {
      const audioBlock = route.request().url().endsWith(practiceState.steps[0].id);
      return route.fulfill({ contentType: audioBlock ? 'audio/wav' : 'image/png', body: audioBlock ? wave : png });
    });
    await shared.goto(base + '/courses/sessions/' + practice.data.id);
    const audioOptions = shared.locator('#exercise-options');
    await audioOptions.getByRole('button', { name: 'а', exact: true }).click();
    check(await audioOptions.getByRole('button', { name: 'а', exact: true }).isDisabled() &&
      await shared.locator('#exercise-hint').isVisible(), 'Аудиопазл не обрабатывает неверный выбор по шагам');
    await audioOptions.getByRole('button', { name: 'ӕ', exact: true }).click();
    await audioOptions.getByRole('button', { name: 'ӕ', exact: true }).click();
    await shared.locator('#exercise-result.is-correct').waitFor();
    const nextShared = shared.getByRole('button', { name: 'Продолжить', exact: true });
    await nextShared.click();

    const sharedTiles = shared.locator('#exercise-tiles');
    for (const word of ['Ӕ', 'Б', 'Ӕ'])
      await sharedTiles.getByRole('button', { name: word, exact: true }).first().click();
    await shared.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
    await shared.locator('#exercise-result.is-correct').waitFor();
    await nextShared.click();

    const choiceOptions = shared.locator('#listening-options input[type=checkbox]');
    await choiceOptions.nth(1).check();
    await choiceOptions.nth(2).check();
    await shared.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
    await shared.locator('#listening-result.is-correct').waitFor();
    await nextShared.click();

    await shared.locator('.cv-word-flip').click();
    await shared.locator('.cv-word-continue').click();

    const match = (side, name) => shared.locator('#matching-' + side).getByRole('button', { name, exact: true });
    await match('left', 'А').click();
    await match('right', 'Б').click();
    const matchedThread = shared.locator('#matching-threads .game-thread-matched');
    // A horizontal SVG path has a zero-height bounding box, even with a visible stroke.
    await matchedThread.waitFor({ state: 'attached' });
    await shared.reload();
    await matchedThread.waitFor({ state: 'attached' });
    check(await match('left', 'А').isDisabled(), 'Сохранённая пара потерялась после перезагрузки');
    await match('left', 'В').click();
    await match('right', 'Г').click();
    await nextShared.click();

    const picture = shared.locator('#picture-play');
    await picture.getByRole('textbox', { name: 'Осетинское слово' }).fill('Ӕ');
    await picture.getByRole('button', { name: 'Проверить ответ' }).click();
    await picture.locator('#picture-result.is-correct').waitFor();
    await nextShared.click();

    const grouping = shared.locator('#grouping-play');
    const putWord = async (word, group) => {
      await grouping.getByRole('button', { name: word, exact: true }).click();
      await grouping.getByRole('button', { name: 'Положить выбранное слово в группу «' + group + '»' }).click();
    };
    await putWord('один', 'Б');
    await grouping.getByText('Не подходит. Попробуйте другую группу.').waitFor();
    check(!await nextShared.isVisible(), 'Неверный ответ открыл переход к следующему шагу');
    await putWord('один', 'А');
    await grouping.getByText('Разложено: 1 из 4', { exact: true }).waitFor();
    await shared.reload();
    await grouping.getByText('Разложено: 1 из 4', { exact: true }).waitFor();
    for (const [word, group] of [['два', 'А'], ['три', 'Б'], ['четыре', 'Б']])
      await putWord(word, group);
    await grouping.getByText('Разложено: 4 из 4', { exact: true }).waitFor();
    await nextShared.click();

    const grammar = shared.locator('#grammar-play');
    await grammar.getByRole('button', { name: 'А', exact: true }).click();
    await grammar.locator('#grammar-rule').waitFor();
    check((await grammar.locator('#grammar-rule').textContent()).includes('Правило'), 'Форма слова не показала подсказку');
    await grammar.getByRole('button', { name: 'ӕ', exact: true }).click();
    await grammar.locator('.grammar-inserted').waitFor();
    check((await grammar.locator('.grammar-inserted').textContent()) === 'ӕ', 'Форма слова не вставлена в предложение');
    await nextShared.click();

    const dialog = shared.locator('#dialog-play');
    await dialog.locator('#dialog-options').getByRole('button', { name: 'ӕ', exact: true }).click();
    await dialog.locator('#dialog-summary').waitFor();
    await nextShared.click();
    await shared.getByRole('heading', { name: 'Урок пройден', exact: true }).waitFor();
    check(await shared.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Общий проигрыватель выходит за экран телефона');
    await shared.close();
    await require('./dialogue-comic-browser.cjs')({ api, base, page, student, guestPage, check, out });
    await require('./exercise-discovery-browser.cjs')({ api, base, page, student, guestPage, check, out });
    await require('./course-preview-finish.cjs')({ api, base, page, student, check });
    check(errors.length === 0, 'Ошибки JavaScript: ' + errors.join('; '));
    console.log(`Course browser checks: ${checks} passed.`);
  } catch (e) {
    console.error('Ошибки страницы:', errors.join('; '));
    if (await student.locator('#courses-workspace').count())
      console.error('Состояние занятия:', await student.locator('#courses-workspace').innerText());
    await page.screenshot({ path: path.join(out, 'failure-author.png'), fullPage: true }).catch(() => {});
    await student.screenshot({ path: path.join(out, 'failure-student.png'), fullPage: true }).catch(() => {});
    throw e;
  } finally {
    await browser.close();
    for (const file of draftMediaFiles) fs.rmSync(file, { force: true });
  }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
