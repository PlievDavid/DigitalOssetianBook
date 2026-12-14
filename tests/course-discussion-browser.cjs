const { randomUUID } = require('node:crypto');
const path = require('node:path');

module.exports = async function checkDiscussions({ browser, base, login, api, fixture, check, out }) {
  const author = await browser.newPage({ viewport: { width: 1264, height: 1100 } });
  const student = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const guest = await browser.newPage({ viewport: { width: 320, height: 740 } });
  const errors = [];
  for (const page of [author, student, guest]) page.on('pageerror', e => errors.push(e.message));

  const theory = { id: randomUUID(), kind: 'theory', title: 'Найдите букву ӕ',
    text: 'Прочитайте фразу и найдите обе формы буквы Ӕ:\n«Ӕз дӕ хонын нӕхимӕ аходӕн хӕрынмӕ».' };
  const practice = { id: randomUUID(), kind: 'translation', title: 'Соберите фразу', text: '', materialId: fixture.phraseId };
  const lesson = { id: randomUUID(), title: 'Буква Ӕ', blocks: [theory, practice] };
  const draft = { title: 'Буквы и звуки', description: 'Осетинский алфавит',
    modules: [{ id: randomUUID(), title: 'Алфавит', lessons: [lesson] }] };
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
  const start = async (page, id) => {
    await page.goto(base + '/courses/' + id);
    await page.getByRole('button', { name: 'Начать курс', exact: true }).click();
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
    await expand(student, true);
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

    const authorThread = thread(await start(author, id), theory);
    check((await api(author, studentThread)).status === 404, 'Преподаватель видит чужую сессию');
    const questionId = (await api(author, authorThread)).data.comments[0].id;
    check((await api(author, authorThread + '/' + questionId, 'DELETE')).status === 404, 'Другой участник удалил сообщение');
    await expand(author);
    const answer = 'Нажмите «Ӕ» под полем ввода. Слева от неё есть строчная «ӕ».';
    await message(author).fill(answer);
    await post(author).click();
    await panel(author).getByText(answer).waitFor();
    check(await panel(author).locator('li').count() === 2, 'Участники видят разные обсуждения одного блока');
    await author.reload();
    await expand(author);
    check(await fits(author), 'Обсуждение выходит за пределы широкого экрана');
    await author.screenshot({ path: path.join(out, 'discussion-desktop.png'), fullPage: true });

    await student.reload();
    await expand(student);
    await panel(student).getByText(answer).waitFor();
    check(await panel(student).getByText('Автор курса', { exact: true }).isVisible() && await fits(student),
      'На телефоне нет подписи автора или форма за пределами экрана');
    await student.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await student.screenshot({ path: path.join(out, 'discussion-mobile.png') });
    const guestThread = thread(await start(guest, id), theory);
    await expand(guest);
    check(await panel(guest).getByRole('link', { name: /Войдите/ }).isVisible() && !await message(guest).count() &&
      await panel(guest).locator('li').count() === 2 && await fits(guest), 'Гостевой режим на 320 px');
    const guestData = (await api(guest, guestThread)).data;
    check(guestData.comments.every(c => !c.mine && !c.userId && !c.email) && !JSON.stringify(guestData).includes('@'),
      'В обсуждении раскрыты данные аккаунтов');
    check((await api(guest, guestThread, 'POST', { text: 'От гостя' })).status === 401, 'Гость опубликовал сообщение');
    await guest.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await guest.screenshot({ path: path.join(out, 'discussion-guest.png') });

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
      (await api(student, studentThread)).data.comments.length === 2, 'Удаление затронуло не тот блок');
    check((await api(author, '/author/courses/' + id, 'DELETE', { stamp: 0 })).status === 204,
      'Не удалился курс с обсуждениями');
    check(!errors.length, 'Ошибка обсуждений: ' + errors.join('; '));
  } finally {
    await Promise.all([author.close(), student.close(), guest.close()]);
  }
};
