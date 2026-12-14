const path = require('node:path');

// Use the course and student who just completed an actual lesson in courses-v2-browser.
module.exports = async ({ student, guestPage, page, id, base, api, check, out }) => {
  const url = '/courses/' + id + '/reviews';
  const launch = student.locator('.rv-launch');
  const dialog = student.locator('.rv-dialog');
  const button = name => dialog.getByRole('button', { name, exact: true });
  const put = { score: 4, text: 'Текст Ӕ/ӕ' };
  const submit = base + '/api/v1' + url + '/mine';
  check((await api(guestPage, url + '/mine', 'PUT', put)).status === 401, 'Гость выставил оценку');
  check((await api(page, url + '/mine', 'PUT', put)).status === 403, 'Владелец оценил свой курс');
  check((await student.request.put(submit, { data: put })).status() === 400 &&
    (await student.request.delete(submit)).status() === 400, 'Изменение отзыва без CSRF');
  check((await api(student, url + '?hidden=true')).status === 403, 'Ученик видит скрытые отзывы');
  check((await api(student, url + '/mine', 'PUT', { score: 8 })).status === 400, 'Допущено 8 звёзд');
  check((await api(student, url + '/mine', 'PUT', { score: 4, text: 'я'.repeat(1001) })).status === 400, 'Нет ограничения длины');
  const initial = student.viewportSize();
  await student.setViewportSize({ width: 320, height: 568 });
  await launch.focus();
  await student.keyboard.press('Enter');
  await dialog.getByText('Пока нет оценок', { exact: true }).waitFor();
  await button('Оценить курс').click();
  await student.keyboard.press('ArrowRight');
  check(await dialog.getByRole('radio').nth(1).isChecked(), 'Выбор звезды недоступен с клавиатуры');
  await dialog.getByRole('radio').nth(3).check();
  await dialog.getByRole('textbox').fill('Текст Ӕ/ӕ <b>только текст</b>');
  check(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.querySelector('.rv-body').scrollWidth <= el.clientWidth),
    'Редактор отзыва выходит за экран');
  await student.screenshot({ path: path.join(out, 'course-review-320.png') });
  await button('Опубликовать').click();
  await dialog.getByText('Спасибо за оценку!', { exact: true }).waitFor();
  const saved = (await api(guestPage, url)).data;
  check(saved.count === 1 && saved.average === 4 && saved.textCount === 1 && !saved.mine && !saved.items[0].reviewId &&
    !saved.items[0].userId && !JSON.stringify(saved).includes('@'), 'Раскрыты служебные поля отзыва');
  check(await dialog.locator('.rv-comment b').count() === 0 && (await dialog.locator('.rv-comment').innerText()).includes('<b>'),
    'Отзыв вставлен как разметка');
  await button('Изменить').click();
  await dialog.getByRole('radio').nth(4).check();
  await dialog.getByRole('textbox').fill('');
  await button('Сохранить').click();
  await dialog.getByText('Изменения сохранены.', { exact: true }).waitFor();
  const updated = (await api(guestPage, url)).data;
  check(updated.count === 1 && updated.average === 5 && updated.textCount === 0 && updated.items.length === 0,
    'Обновление создало дубль или сохранило текст');
  await button('Удалить').click();
  await button('Отмена').click();
  check(await dialog.locator('.rv-mine').isVisible(), 'Отмена удаления убрала оценку');
  await button('Удалить').click();
  await button('Удалить').click();
  await dialog.getByText('Оценка удалена.', { exact: true }).waitFor();
  check((await api(guestPage, url)).data.count === 0, 'Оценка осталась после удаления');
  await student.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  check(await launch.evaluate(el => document.activeElement === el), 'Не восстановлен фокус после отзывов');
  await student.setViewportSize(initial);
};
