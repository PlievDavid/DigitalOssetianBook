const { randomUUID: uuid } = require('node:crypto');

module.exports = async function checkPreviewFinish({ api, base, page, student, check }) {
  const lessons = ['Первый', 'Второй', 'Третий'].map(title => ({
    id: uuid(), title, blocks: [{ id: uuid(), title: title + ' пример', kind: 'theory', text: 'Прочитайте пример.' }]
  }));
  const course = (await api(page, '/author/courses', 'POST', {
    title: 'Проверка итогов', description: 'Три урока', modules: [{ id: uuid(), title: 'Программа', lessons }]
  })).data;
  const editor = '/author/courses/' + course.id;
  const publication = await api(page, editor + '/publish', 'POST', { stamp: course.draftStamp, reviewed: true });
  check(publication.status === 200, 'Не удалось подготовить версию курса для проверки итогов');

  async function finish(p, lesson) {
    await p.getByRole('heading', { name: lesson.blocks[0].title, exact: true }).waitFor();
    await p.getByRole('button', { name: 'Продолжить', exact: true }).click();
    const card = p.locator('.cv-player .cv-empty');
    await card.waitFor();
    return card;
  }

  // Черновик содержит только выбранный урок, опубликованная версия — всю программу.
  for (const [lesson, query] of [[lessons[0], ''], [lessons[2], ''], [lessons[0], '?version=' + publication.data.id]]) {
    const session = await api(page, editor + '/preview/' + lesson.id + query, 'POST', {});
    check(session.status === 200, 'Не открылся предпросмотр: ' + lesson.title);
    await page.goto(base + '/courses/sessions/' + session.data.id);
    const card = await finish(page, lesson);
    const back = card.getByRole('link', { name: 'Вернуться в конструктор' });
    check(await card.getByRole('heading', { name: 'Предпросмотр завершён' }).isVisible()
      && await card.getByText('Прогресс не изменился.', { exact: true }).isVisible()
      && new URL(await back.getAttribute('href'), base).pathname === editor,
      'Предпросмотр показал учебный итог или потерял ссылку в конструктор: ' + lesson.title + query);
  }
  check(!(await api(page, '/me/courses')).data.some(c => c.id === course.id), 'Предпросмотр записал автора на курс');

  await student.goto(base + '/courses/' + course.id);
  await student.getByRole('button', { name: 'Начать курс', exact: true }).click();
  for (const lesson of lessons) {
    const card = await finish(student, lesson);
    const last = lesson === lessons.at(-1);
    const text = last ? 'Вы завершили все уроки курса.' : 'Переходите к следующему уроку программы.';
    check(await card.getByRole('heading', { name: 'Урок пройден' }).isVisible()
      && await card.getByText(text, { exact: true }).isVisible(), 'Неверный итог у ученика: ' + lesson.title);
    if (!last) await card.getByRole('button', { name: 'Продолжить курс' }).click();
    else await card.getByRole('link', { name: 'К программе курса' }).click();
  }
  await student.getByText('Курс пройден', { exact: true }).waitFor();
};
