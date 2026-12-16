const path = require('node:path');

module.exports = async function exerciseIllustrations({ browser, base, login, fixture, check }) {
  const author = await browser.newContext({ viewport: { width: 320, height: 720 } });
  const reader = await browser.newContext();
  try {
    const page = await author.newPage(), other = await reader.newPage();
    await login(page, fixture.owner);
    await page.goto(base + '/editor/new/choice');
    const gallery = page.locator('#editor-illustration-media');
    const file = gallery.locator('input[type=file]');
    const saved = () => page.locator('#ExerciseIllustrationsJson').evaluate(input => JSON.parse(input.value));
    await file.setInputFiles({ name: 'empty.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
    await gallery.getByRole('status').filter({ hasText: 'не соответствует' }).waitFor();
    check((await saved()).length === 0, 'Ошибка загрузки изменила черновик');
    for (const name of ['green-light', 'blue-dark']) {
      const uploaded = page.waitForResponse(response => response.url().endsWith('/editor/illustration-media'));
      await file.setInputFiles(path.resolve('IronLanguage.Web/wwwroot/images/home-hero', name + '-440.webp'));
      check((await uploaded).ok(), 'Редактор не загрузил ' + name);
      await gallery.getByRole('group', { name: name === 'green-light' ? 'Изображение 1' : 'Изображение 2' }).waitFor();
    }
    const [first, second] = await saved();
    const image = base + '/api/v1/author/theory-media/' + first.file;
    check((await author.request.get(image)).ok(), 'Автор не видит изображение');
    check(!(await reader.request.get(image, { maxRedirects: 0 })).ok(), 'Гость открыл черновик');
    await login(other, fixture.other);
    check((await reader.request.get(image)).status() === 404, 'Другой редактор видит чужую загрузку');
    await gallery.getByRole('button', { name: 'Выше' }).last().click();
    check((await saved())[0].file === second.file, 'Перестановка потеряла изображение');
    await gallery.getByRole('button', { name: 'Убрать изображение' }).last().click();
    check((await saved()).length === 1 && (await saved())[0].file === second.file, 'Удалён не тот слайд');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Редактор шире экрана');
    for (const kind of ['word', 'book', 'picture']) {
      await page.goto(base + '/editor/new/' + kind);
      check(!await page.locator('#editor-illustration-media').count(), 'Лишняя галерея у ' + kind);
    }
  } finally {
    await author.close();
    await reader.close();
  }
};
