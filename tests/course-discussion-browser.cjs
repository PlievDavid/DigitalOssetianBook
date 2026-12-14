const { randomUUID } = require('node:crypto');
const path = require('node:path');

module.exports = async function checkDiscussions({ browser, base, login, api, fixture, check, out }) {
  const author = await browser.newPage({ viewport: { width: 1264, height: 1100 } });
  const student = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const guest = await browser.newPage({ viewport: { width: 320, height: 740 } });
  const errors = [];
  for (const page of [author, student, guest]) page.setDefaultTimeout(9000);
  for (const page of [author, student, guest]) page.on('pageerror', e => errors.push(e.message));

  const theory = { id: randomUUID(), kind: 'theory', title: 'Найдите букву ӕ',
    text: 'Прочитайте фразу и найдите обе формы буквы Ӕ:\n«Ӕз дӕ хонын нӕхимӕ аходӕн хӕрынмӕ».' };
  const practice = { id: randomUUID(), kind: 'translation', title: 'Соберите фразу', text: '', materialId: fixture.phraseId };
  const lesson = { id: randomUUID(), title: 'Буква Ӕ', blocks: [theory, practice] };
  const intro = { id: randomUUID(), title: 'Введение', blocks: [{ ...theory, id: randomUUID() }] };
  const draft = { title: 'Буквы и звуки', description: 'Осетинский алфавит',
    modules: [{ id: randomUUID(), title: 'Алфавит', lessons: [intro, lesson] }] };
  const thread = (session, block) => '/course-sessions/' + session + '/blocks/' + block.id + '/comments';
  const panel = page => page.locator('.cv-discussion');
  const message = page => panel(page).getByRole('textbox', { name: 'Ваше сообщение' });
  const post = page => panel(page).getByRole('button', { name: 'Отправить' });
  const expand = async (page, byKeyboard = false) => {
    const opener = panel(page).locator('summary');
    if (byKeyboard) await opener.press('Enter');
    else if (page === student) await opener.tap();
    else await opener.click();
    await panel(page).locator('form, a').first().waitFor();
  };
  const reply = page => panel(page).getByRole('button', { name: 'Ответить', exact: true });
  const replyInput = page => panel(page).getByRole('textbox', { name: 'Ответ на комментарий' });
  const showReplies = async page => {
    await panel(page).getByRole('button', { name: /Ответы · 1/ }).click();
    await panel(page).locator('.cv-replies li').waitFor();
  };
  const start = async (page, id) => {
    await page.goto(base + '/courses/' + id);
    await page.locator('.cv-material-lesson').filter({ hasText: lesson.title }).click();
    await panel(page).locator('summary').waitFor();
    return new URL(page.url()).pathname.split('/').pop();
  };
  const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    [...document.querySelectorAll('.cv-discussion, .cv-discussion textarea, .cv-discussion button:not([hidden])')]
      .every(el => el.getBoundingClientRect().right <= innerWidth));
  try {
    await login(author, fixture.owner);
    await login(student, fixture.learner);
    const created = await api(author, '/author/courses', 'POST', draft);
    check(created.status === 201, 'Не создан курс для проверки обсуждений');
    const id = created.data.id;
    const preview = (await api(author, '/author/courses/' + id + '/preview/' + lesson.id, 'POST', {})).data;
    await author.goto(base + '/courses/sessions/' + preview.id);
    await author.locator('.cv-player-card').waitFor();
    const previewThread = thread(preview.id, theory);
    check(!await panel(author).count() && (await api(author, previewThread)).status === 404 &&
      (await api(author, previewThread, 'POST', { text: 'Черновик' })).status === 404, 'Обсуждения доступны в предпросмотре');
    check((await api(author, '/author/courses/' + id + '/publish', 'POST', { stamp: 0, reviewed: true })).status === 200,
      'Не опубликован курс для проверки обсуждений');

    const studentSession = await start(student, id);
    const studentThread = thread(studentSession, theory);
    await student.screenshot({ path: path.join(out, 'discussion-closed.png') });
    await expand(student, true);
    check(await panel(student).locator('summary').evaluate(summary =>
      getComputedStyle(summary).backgroundColor === 'rgba(0, 0, 0, 0)' &&
      getComputedStyle(summary).webkitTapHighlightColor === 'rgba(0, 0, 0, 0)' &&
      [...summary.querySelectorAll('use')].length === 2 && summary.querySelector('use').getBBox().width > 0),
    'Заголовок не использует Material Symbols или сохранил серое выделение');
    check(await post(student).isDisabled() && await panel(student).getByText('Здесь пока нет сообщений.').isVisible(),
      'Неверное начальное состояние обсуждения');
    check((await student.request.post(base + '/api/v1' + studentThread, { data: { text: 'Без токена' } })).status() === 400,
      'Нет защиты сообщения от CSRF');
    for (const text of [' \n ', 'ӕ'.repeat(2001), '\u0000'])
      check((await api(student, studentThread, 'POST', { text })).status === 400, 'Сохранён неверный текст сообщения');
    await message(student).fill('Как набрать заглавную ');
    await panel(student).getByRole('button', { name: 'Вставить букву Ӕ', exact: true }).click();
    await message(student).pressSequentially(' с телефона?');
    await post(student).click();
    const question = 'Как набрать заглавную Ӕ с телефона?';
    await panel(student).getByText(question).waitFor();
    check(await message(student).inputValue() === '' && await panel(student).getByText('Сослан').isVisible(),
      'После отправки не показано публичное имя или остался текст');

    const authorSession = await start(author, id);
    const authorThread = thread(authorSession, theory);
    check((await api(author, studentThread)).status === 404, 'Преподаватель видит чужую сессию');
    const questionId = (await api(author, authorThread)).data.comments[0].id;
    check((await api(author, authorThread + '/' + questionId, 'DELETE')).status === 404, 'Другой участник удалил сообщение');
    await expand(author);
    const answer = 'Нажмите «Ӕ» под полем ввода. Слева от неё есть строчная «ӕ».';
    await message(author).fill('Незаконченный комментарий');
    await reply(author).press('Enter');
    check(await replyInput(author).evaluate(input => input === document.activeElement && !input.value),
      'Ответ перехватил чужой черновик или не получил фокус');
    await replyInput(author).press('Escape');
    check(await message(author).inputValue() === 'Незаконченный комментарий' &&
      await reply(author).evaluate(button => document.activeElement === button), 'Отмена ответа потеряла черновик или фокус');
    await author.setViewportSize({ width: 320, height: 568 });
    await reply(author).click();
    await replyInput(author).fill(answer);
    await author.mouse.move(0, 0);
    await author.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await author.screenshot({ path: path.join(out, 'discussion-reply.png') });
    check(await fits(author) && await panel(author).getByText(question).evaluate(q => q.getBoundingClientRect().top >= 0) &&
      await post(author).evaluate(b => b.getBoundingClientRect().bottom < innerHeight - 64),
    'На 320 × 568 вопрос и отправка не помещаются вместе с ответом');
    await post(author).click();
    await panel(author).getByText(answer).waitFor();
    check(await panel(author).locator('li').count() === 2, 'Участники видят разные обсуждения одного блока');
    const replies = (await api(author, authorThread + '?parentId=' + questionId)).data.comments;
    check(replies.length === 1 && replies[0].parentId === questionId && replies[0].courseAuthor && replies[0].text === answer &&
      (await api(author, authorThread)).data.comments[0].replyCount === 1, 'Ответ не привязан к конкретному сообщению');
    check((await api(student, studentThread + '/' + replies[0].id, 'DELETE')).status === 404 &&
      (await api(student, studentThread, 'POST', { text: 'Третий уровень', parentId: replies[0].id })).status === 404 &&
      (await api(student, thread(studentSession, practice), 'POST', { text: 'Другой блок', parentId: questionId })).status === 404,
    'Обход владельца, глубины или границ обсуждения');
    await author.setViewportSize({ width: 1264, height: 1100 });
    await author.reload();
    await expand(author);
    await showReplies(author);
    check(await fits(author), 'Обсуждение выходит за пределы широкого экрана');
    await author.mouse.move(600, 400);
    await author.setViewportSize({ width: 1264, height: 900 });
    await author.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await author.screenshot({ path: path.join(out, 'discussion-desktop.png') });

    await student.reload();
    await expand(student);
    await showReplies(student);
    await panel(student).getByText(answer).waitFor();
    check(await panel(student).getByText('Автор курса', { exact: true }).isVisible() && await fits(student),
      'На телефоне нет подписи автора или форма за пределами экрана');
    await student.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await student.screenshot({ path: path.join(out, 'discussion-mobile.png') });
    await reply(student).tap();
    await replyInput(student).fill('Спасибо, получилось!');
    await student.setViewportSize({ width: 320, height: 568 });
    check(await fits(student) && await panel(student).getByRole('button', { name: 'Отмена' }).isVisible(),
      'На 320 px нет отмены или сломалась компоновка ответа');
    await student.setViewportSize({ width: 320, height: 320 });
    await student.waitForFunction(() => {
      const field = document.activeElement;
      const rect = field.getBoundingClientRect();
      return field.matches('textarea') && rect.top >= 0 && rect.bottom < innerHeight - 64;
    });
    check(true, 'При уменьшении доступной высоты прокрутка сохранила поле ответа над навигацией');
    await student.setViewportSize({ width: 390, height: 844 });
    await panel(student).getByRole('button', { name: 'Отмена' }).click();
    const guestSession = await start(guest, id);
    const guestThread = thread(guestSession, theory);
    await expand(guest);
    await showReplies(guest);
    check(await panel(guest).getByRole('link', { name: /Войдите/ }).isVisible() && !await message(guest).count() &&
      await panel(guest).locator('li').count() === 2 && await fits(guest), 'Гостевой режим на 320 px');
    const guestData = (await api(guest, guestThread)).data;
    check(guestData.comments.every(c => !c.mine && !c.userId && !c.email) && !JSON.stringify(guestData).includes('@'),
      'В обсуждении раскрыты данные аккаунтов');
    check((await api(guest, guestThread, 'POST', { text: 'От гостя' })).status === 401, 'Гость опубликовал сообщение');
    await guest.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await guest.screenshot({ path: path.join(out, 'discussion-guest.png') });

    const authorPractice = thread(authorSession, practice);
    const invitation = 'В каком слове вы заметили сразу две буквы ӕ?';
    const prompt = (await api(author, authorPractice, 'POST', { text: invitation })).data.comments[0];
    await guest.getByRole('button', { name: 'Продолжить', exact: true }).click();
    await guest.locator('.cv-course-exercise').waitFor();
    await expand(guest);
    await panel(guest).getByText(invitation).waitFor();
    const resumeUrl = thread(guestSession, practice) + '/resume';
    check((await api(student, resumeUrl, 'POST', {})).status === 404 &&
      (await api(guest, resumeUrl, 'POST', {})).status === 401, 'Возобновление чужого или анонимного занятия');
    await panel(guest).getByRole('link', { name: /Войдите/ }).click();
    await guest.locator('#Email').fill(fixture.other);
    await guest.locator('#Password').fill(fixture.password);
    await guest.locator('form button[type=submit]').click();
    await message(guest).waitFor();
    check(await message(guest).evaluate(field => {
      const box = field.getBoundingClientRect();
      return box.top >= 0 && box.bottom < innerHeight - 64;
    }), 'После входа открытая форма обсуждения скрыта за границами экрана');
    const restoredUrl = new URL(guest.url());
    const signedSession = restoredUrl.pathname.split('/').pop();
    const signedState = (await api(guest, '/course-sessions/' + signedSession + '?block=' + practice.id)).data;
    check(await panel(guest).evaluate(p => p.open) && signedSession !== guestSession &&
      restoredUrl.searchParams.get('block') === practice.id && !restoredUrl.searchParams.has('discussion') &&
      signedState.courseId === id && signedState.lessonId === lesson.id && signedState.block.id === practice.id &&
      !signedState.steps.some(step => step.completed), 'После входа потеряны урок, блок, обсуждение или перенесён прогресс гостя');
    check((await guest.request.post(base + '/api/v1' + resumeUrl, { data: {} })).status() === 400,
      'Возобновление не защищено от CSRF');
    await panel(guest).getByText(invitation).waitFor();
    await guest.screenshot({ path: path.join(out, 'discussion-resumed.png') });
    await reply(guest).click();
    await replyInput(guest).fill('В слове «нӕхимӕ».');
    await post(guest).click();
    await panel(guest).getByText('В слове «нӕхимӕ».').waitFor();
    const signedThread = thread(signedSession, practice);
    const posted = (await api(guest, signedThread + '?parentId=' + prompt.id)).data.comments[0];
    check(posted.mine && posted.parentId === prompt.id && (await api(guest, signedThread + '/' + posted.id, 'DELETE')).status === 204 &&
      (await api(author, authorPractice + '/' + prompt.id, 'DELETE')).status === 204,
      'После входа не удалось ответить в нужной ветке от своего имени или удалить своё сообщение');
    await student.getByRole('button', { name: 'Продолжить', exact: true }).click();
    await student.locator('.cv-course-exercise').waitFor();
    await expand(student);
    check(!await panel(student).locator('li').count(), 'Обсуждение теории перенеслось на соседнее задание');
    await student.setViewportSize({ width: 320, height: 740 });
    await message(student).fill('Где в этой фразе встречается строчная буква ӕ?');
    check(await fits(student) && await post(student).isEnabled(), 'На ширине 320 не помещается форма сообщения');
    await student.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await student.screenshot({ path: path.join(out, 'discussion-exercise.png') });
    const markup = '<b>Ӕ</b>\n' + 'ӕ'.repeat(120);
    await message(student).fill(markup);
    await post(student).click();
    await panel(student).locator('li').waitFor();
    check(await panel(student).locator('li p').textContent() === markup && !await panel(student).locator('li b').count() &&
      await fits(student), 'Сообщение вставлено как HTML или растянуло мобильную форму');
    check(!(await api(student, '/course-sessions/' + studentSession)).data.steps[1].completed, 'Сообщение засчитало упражнение');
    const largerText = await student.addStyleTag({ content: '.cv-discussion { font-size: 200%; }' });
    check(await fits(student), 'Увеличенный текст растянул обсуждение на телефоне');
    await largerText.evaluate(style => style.remove());
    await panel(student).getByRole('button', { name: 'Удалить своё сообщение' }).click();
    await student.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
    await panel(student).getByText('Сообщение удалено.').waitFor();
    check(!(await api(student, thread(studentSession, practice))).data.comments.length &&
      (await api(student, studentThread)).data.comments[0].replyCount === 1, 'Удаление затронуло не тот блок');
    check((await api(student, studentThread + '/' + questionId, 'DELETE')).status === 204 &&
      (await api(author, authorThread)).data.comments.some(c => c.text === answer && c.parentId === null),
      'Вместе с родительским сообщением удалён чужой ответ');
    check((await api(author, '/author/courses/' + id, 'DELETE', { stamp: 0 })).status === 204,
      'Не удалился курс с обсуждениями');
    check(!errors.length, 'Ошибка обсуждений: ' + errors.join('; '));
  } finally {
    await Promise.all([author.close(), student.close(), guest.close()]);
  }
};
