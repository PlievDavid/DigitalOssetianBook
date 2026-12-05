const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const assets = path.resolve(__dirname, '../IronLanguage.Web/wwwroot');
const url = 'http://127.0.0.1:8080';
(async () => {
  const browser = await chromium.launch(process.env.ADAM_CHROMIUM_PATH
    ? { executablePath: process.env.ADAM_CHROMIUM_PATH }
    : {});
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.route(url + '/**', async route => {
        const name = new URL(route.request().url()).pathname;
        if (name === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' });
        if (!['/js/course-rich-text.js', '/vendor/quill/quill.js', '/vendor/quill/quill.core.css'].includes(name)) return route.abort();
        await route.fulfill({
          contentType: name.endsWith('.css') ? 'text/css' : 'application/javascript',
          body: await fs.readFile(path.join(assets, name))
        });
      });
      await page.goto(url);
      await page.addScriptTag({ url: url + '/js/course-rich-text.js' });
      await page.evaluate(async () => {
        await window.AdamCourseRichText.load();
        document.body.append(window.AdamCourseRichText.editor({ text: 'до выбор после' },
          (text, delta) => { window.savedDraft = { text, ops: delta.ops }; }));
      });
      const field = page.getByRole('textbox', { name: 'Текст объяснения' });
      await field.focus();
      const paste = (text, html) => field.evaluate((element, { text, html }) => {
        window.Quill.find(element.parentNode).setSelection(3, 5);
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        if (html) clipboardData.setData('text/html', html);
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
        return window.savedDraft;
      }, { text, html });

      const plain = await paste('фæлǽ Æ ӕ Ӕ');
      assert.equal(plain.text, 'до фӕлӕ́ Ӕ ӕ Ӕ после');
      await field.press('Control+z');
      assert.equal(await field.innerText(), 'до выбор после');

      const rich = await paste('Æ и æ', '<strong>&AElig;</strong> и <em>&aelig;</em>');
      assert.equal(rich.text, 'до Ӕ и ӕ после');
      assert(rich.ops.some(op => op.insert === 'Ӕ' && op.attributes?.bold));
      assert(rich.ops.some(op => op.insert === 'ӕ' && op.attributes?.italic));
      await field.press('Control+z');
      assert.equal(await field.innerText(), 'до выбор после');
      await page.close();
      console.log(width + 'px: обычная и форматированная вставка, сохранение регистра и отмена');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
