const { randomUUID } = require('node:crypto');
const path = require('node:path');

module.exports = async function checkNotifications({ browser, base, login, api, fixture, check, out }) {
  const author = await browser.newPage({ viewport: { width: 1264, height: 900 } });
  const reader = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const desktop = await browser.newPage({ viewport: { width: 1264, height: 844 } });
  const errors = [];
  for (const p of [author, reader, desktop]) {
    p.setDefaultTimeout(9000);
    p.on('pageerror', e => errors.push(e.message));
  }
  const course = {
    title: 'Первые шаги в осетинском', description: 'Осетинский алфавит и первые фразы',
    modules: [{ id: randomUUID(), title: 'Знакомство', lessons: ['Буква Ӕ', 'Первые фразы'].map(title => ({
      id: randomUUID(), title, blocks: [{ id: randomUUID(), kind: 'theory', title, text: 'Прочитайте вслух: «Ӕз дзурын иронау».' }]
    })) }]
  };
  const notices = base + '/notifications';
  const count = async page => (await api(page, '/notifications/unread')).data.count;
  const post = async (page, url) => {
    const csrf = await page.locator('#api-antiforgery input').inputValue();
    return page.request.post(url, { maxRedirects: 0, form: { __RequestVerificationToken: csrf } });
  };
  const bell = page => page.locator('.notice-bell:visible');
  const fit = async (page, width, height = 844) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    if (width >= 600) await bell(page).waitFor();
    else check(!await page.locator('.mobile-bottom-nav .notice-bell, .mobile-bottom-nav .ui-language').count(),
      'В нижней панели остались события или язык');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.notice-bell, .notice-actions button, .notice-filters a')].filter(e => e.offsetWidth).every(e => {
        const r = e.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.height >= 44 && r.width >= 44;
      })), 'Горизонтальная прокрутка или маленькая цель уведомлений: ' + width);
    if (width >= 600 && width < 1024) check(await page.locator('.mobile-menu-toggle').evaluate(e => {
      const r = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }), 'Колокольчик перекрывает меню планшета: ' + width);
    if (width >= 1024) check(await page.locator('.site-header').evaluate(e => e.offsetHeight <= 100), 'Шапка перенесена: ' + width);
  };
  try {
    await desktop.goto(base + '/');
    check(!(await desktop.locator('.notice-bell').count()) && (await api(desktop, '/notifications/unread')).status === 401 &&
      (await desktop.request.get(notices, { maxRedirects: 0 })).status() === 302, 'Личные уведомления доступны гостю');
    await login(author, fixture.owner);
    await login(reader, fixture.learner);
    await reader.goto(notices);
    await reader.locator('.notice-empty a[href="/my-courses"]').waitFor();
    check(await count(reader) === 0, 'Лента должна быть пустой до первого ответа');
    await reader.screenshot({ path: path.join(out, 'notifications-empty.png') });
    const creation = await api(author, '/author/courses', 'POST', course);
    check(creation.status === 201, 'Не удалось создать курс уведомлений');
    const id = creation.data.id;
    check((await api(author, '/author/courses/' + id + '/publish', 'POST', { stamp: 0, reviewed: true })).status === 200,
      'Не удалось опубликовать курс уведомлений');
    const threads = [];
    for (const lesson of course.modules[0].lessons) {
      async function thread(page) {
        const session = (await api(page, '/courses/' + id + '/lessons/' + lesson.id + '/sessions', 'POST', {})).data;
        return '/course-sessions/' + session.id + '/blocks/' + lesson.blocks[0].id + '/comments';
      }
      const mine = await thread(reader), theirs = await thread(author);
      const question = (await api(reader, mine, 'POST', { text: 'Вопрос только в обсуждении' })).data.comments[0];
      await api(reader, mine, 'POST', { text: 'Дополнение к вопросу', parentId: question.id });
      const reply = (await api(author, theirs, 'POST', { text: 'Ответ только в обсуждении', parentId: question.id })).data.comments[0];
      threads.push({ mine, theirs, question, reply });
    }
    const { mine, theirs, question, reply } = threads[0];
    check(await count(reader) === 2 && await count(author) === 0, 'Лишнее уведомление или уведомление о собственном ответе');
    const url = notices + '/' + reply.id;
    check((await post(author, url + '/read')).status() === 404 && (await post(author, url + '/open')).status() === 404 &&
      (await reader.request.post(url + '/read')).status() === 400 && (await reader.request.post(notices + '/read-all')).status() === 400 &&
      await count(reader) === 2, 'Права или CSRF уведомлений не проверяются');
    await reader.goto(base + '/my-courses');
    await reader.locator('.mobile-bottom-nav a[href="/profile"]').tap();
    await reader.locator('.profile-heading .notice-bell').waitFor();
    check(await reader.locator('.profile-row[href="/support"]').isVisible() &&
      !await reader.locator('.footer-support').isVisible(), 'Поддержка должна быть в профиле');
    await bell(reader).locator('b').filter({ hasText: '2' }).waitFor();
    await bell(reader).tap();
    await reader.locator('.notice-list').waitFor();
    const html = await reader.content();
    check(!html.includes(reply.text) && !html.includes(question.text) && !html.includes(fixture.owner) &&
      await reader.locator('.notice-row.is-unread').count() === 2 && await count(reader) === 2,
      'В ленте есть приватный текст или открытие списка сбросило отметки');
    for (const width of [320, 390, 600, 768]) {
      await fit(reader, width);
      if (width < 600)
        await reader.screenshot({ path: path.join(out, 'notifications-' + width + '.png') });
    }
    for (const width of [1024, 1264]) await fit(author, width);
    await login(desktop, fixture.learner);
    await desktop.goto(base + '/my-courses');
    await bell(desktop).locator('b').filter({ hasText: '2' }).waitFor();
    await bell(desktop).press('Enter');
    await desktop.locator('.notice-list').waitFor();
    await fit(desktop, 1264);
    await desktop.screenshot({ path: path.join(out, 'notifications-1264.png') });
    await desktop.locator('.notice-row').first().getByRole('button', { name: /Отметить прочитанным/ }).press('Enter');
    await desktop.locator('.notice-row:not(.is-unread)').waitFor();
    await reader.reload();
    await reader.locator('.notice-row:not(.is-unread)').waitFor();
    check(await count(reader) === 1, 'Клавиатура не изменила статус');
    await reader.locator('.notice-filters a').last().click();
    check(await reader.locator('.notice-row').count() === 1, 'Не работает фильтр непрочитанных');
    // Push both the question and its response beyond the first page after the inbox was opened.
    for (let i = 0; i < 20; i++) {
      await api(author, theirs, 'POST', { text: 'Следующее сообщение ' + i });
      await api(author, theirs, 'POST', { text: 'Следующий ответ ' + i, parentId: question.id });
    }
    await fit(reader, 390);
    await reader.locator('.notice-actions .button').tap();
    const target = reader.locator('.cv-discussion[open] .cv-replies .notice-target');
    await target.waitFor();
    check((await target.innerText()).includes(reply.text) && await target.evaluate(e => e === document.activeElement) &&
      new URL(reader.url()).searchParams.get('block') === course.modules[0].lessons[0].blocks[0].id && await count(reader) === 20,
      'Из ленты не открылось нужное сообщение или потеряны новые уведомления');
    await reader.goto(notices);
    await reader.locator('form[action="/notifications/read-all"] button').tap();
    await reader.locator('.notice-row:not(.is-unread)').first().waitFor();
    check(await count(reader) === 0 && !(await bell(reader).locator('b').isVisible()), 'Массовая отметка не обновила счётчик');
    await reader.locator('.notice-next').click();
    check(await reader.locator('.notice-row').count() === 2, 'Не открылась вторая страница уведомлений');
    await api(author, theirs + '/' + reply.id, 'DELETE');
    const gone = await post(reader, url + '/open');
    check(gone.status() === 404 && (await gone.text()).includes('Ответ недоступен'), 'Старая ссылка открыла удалённый ответ');
    await api(reader, mine + '/' + question.id, 'DELETE');
    await reader.goto(notices);
    check(await reader.locator('.notice-row').count() === 1, 'Удалённый вопрос остался в ленте');
    check((await api(author, '/author/courses/' + id, 'DELETE', { stamp: 0 })).status === 204, 'Курс уведомлений не удалён');
    await reader.goto(notices);
    check(await reader.locator('.notice-empty').isVisible() && !errors.length, 'Ошибка уведомлений: ' + errors.join('; '));
  } finally {
    await Promise.all([reader.close(), author.close(), desktop.close()]);
  }
};
