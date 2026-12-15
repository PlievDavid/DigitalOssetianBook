module.exports = async function checkOptionTouch({ browser, author, base, check }) {
  const phone = await browser.newContext({ isMobile: true, hasTouch: true, storageState: await author.storageState() });
  try {
    for (const [width, height] of [[320, 568], [390, 844]]) {
      for (const kind of ['choice', 'listening']) {
        const page = await phone.newPage();
        await page.setViewportSize({ width, height });
        await page.goto(base + '/editor/new/' + kind);
        const rows = page.locator('.editor-listening-option');
        const first = page.locator('#listening-option-1');
        const flags = () => rows.locator('.editor-correct-option input:checked').evaluateAll(inputs => inputs.map(i => i.value).join(','));
        const tapKey = async (row, letter) => {
          await row.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          const box = await row.getByRole('button', { name: 'Вставить букву ' + letter, exact: true }).boundingBox();
          // A locator tap could retry a missed hit. Test the actual centre of each key.
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        };
        const context = kind + ' ' + width;
        await first.fill('Уӕ хорзӕхӕй');
        await page.locator('#listening-option-2').fill('Дон');
        await tapKey(rows.first(), 'Ӕ');
        check(await first.inputValue() === 'Уӕ хорзӕхӕйӔ' && await flags() === '',
          'Касание Ӕ не вставило букву или изменило правильный ответ: ' + context);
        await rows.first().locator('.editor-correct-option').tap();
        check(await flags() === '1', 'Метка «Верный» недоступна: ' + context);
        await page.locator('#listening-add-option').tap();
        await tapKey(rows.last(), 'ӕ');
        await tapKey(rows.last(), 'Ӕ');
        check(await page.locator('#listening-option-3').inputValue() === 'ӕӔ' &&
          await page.locator('#listening-option-2').inputValue() === 'Дон' && await flags() === '1',
          'Клавиши добавленного варианта затронули другую строку или ключ: ' + context);
        await rows.last().locator('.editor-correct-option').tap();
        check(await flags() === (kind === 'choice' ? '1,3' : '3'), 'Нарушен выбор правильных вариантов: ' + context);
        check(await rows.evaluateAll(items => items.every(row => {
          const field = row.querySelector('input[name^="ListeningOptions"]');
          return field.clientWidth >= 180 && row.scrollWidth <= row.clientWidth && document.documentElement.scrollWidth <= innerWidth;
        })), 'Поле ответа сжалось или прокручивается по горизонтали: ' + context);
        await page.close();
      }
    }
  } finally { await phone.close(); }
};
