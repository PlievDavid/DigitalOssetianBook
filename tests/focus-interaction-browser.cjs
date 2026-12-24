'use strict';

const { chromium, firefox, webkit } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.ADAM_TEST_URL;
assert(base && ['127.0.0.1', 'localhost'].includes(new URL(base).hostname),
  'Set ADAM_TEST_URL to a disposable local preview');
const observe = process.env.ADAM_FOCUS_OBSERVE === '1';
const names = (process.env.ADAM_BROWSER_ENGINES || 'chromium').split(',');
const engines = { chromium, firefox, webkit };
const modes = ['light', 'dark'];
const palettes = ['green', 'blue', 'terracotta'];
const viewports = [[1366, 768], [1920, 1080], [768, 1024], [390, 844], [360, 800]];

function focusStyle(locator) {
  return locator.evaluate(el => {
    const s = getComputedStyle(el);
    const swatch = document.createElement('span');
    swatch.style.color = 'var(--theme-focus)';
    swatch.hidden = true;
    document.body.append(swatch);
    const token = getComputedStyle(swatch).color;
    swatch.remove();
    return {
      token, outline: s.outlineStyle, width: parseFloat(s.outlineWidth),
      color: s.outlineColor, border: s.borderTopColor, shadow: s.boxShadow,
      background: s.backgroundColor, foreground: s.color,
      keyboard: el.matches(':focus-visible'), current: el === document.activeElement,
      tap: s.getPropertyValue('-webkit-tap-highlight-color')
    };
  });
}

function blueLegacy(style) {
  const colors = [style.color, style.border, style.shadow].join(' ');
  return /rgb\(61, 102, 221\)|rgb\(40, 106, 171\)/.test(colors);
}

function contrast(a, b) {
  const luminance = c => {
    const rgb = c.match(/\d+([.]\d+)?/g).slice(0, 3).map(v => Number(v) / 255);
    const lin = rgb.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return .2126 * lin[0] + .7152 * lin[1] + .0722 * lin[2];
  };
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + .05) / (low + .05);
}

async function checkBrowser(name) {
  assert(engines[name], 'Unknown engine: ' + name);
  const browser = await engines[name].launch(name === 'chromium' && process.platform === 'win32'
    ? { channel: process.env.ADAM_CHROMIUM_CHANNEL || 'msedge' } : {});
  let checks = 0;
  try {
    for (let index = 0; index < viewports.length; index++) {
      const [width, height] = viewports[index];
      for (const [mode, palette] of modes.flatMap(m => palettes.map(p => [m, p]))) {
        // Cover all six themes on the principal laptop, and all required screens.
        if (index && (mode !== 'light' || palette !== 'green')) continue;
        const context = await browser.newContext({
          viewport: { width, height }, hasTouch: width <= 768, reducedMotion: 'reduce'
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const details = { name, width, height, mode, palette };
        try {
          await page.addInitScript(theme => localStorage.setItem('adam.appearance', JSON.stringify(theme)), { mode, palette });
          await page.goto(base + '/account/login');
          const email = page.locator('#Email');
          const password = page.locator('#Password');
          const submit = page.locator('.auth-panel button[type="submit"]');
          await page.locator('label[for=Email]').click();
          await email.fill('qa@example.invalid');
          const input = await focusStyle(email);
          assert(input.current);
          await page.keyboard.press('Tab');
          assert((await focusStyle(password)).current);
          await page.keyboard.press('Tab');
          const button = await focusStyle(submit);
          assert(button.current && button.keyboard, JSON.stringify({ details, button }));
          await page.keyboard.press('Shift+Tab');
          assert((await focusStyle(password)).current);
          // The email field retains its value; native email inputs do not
          // expose selectionStart/End across engines. Test public text below.
          assert.equal(await email.inputValue(), 'qa@example.invalid');
          if (!observe) {
            assert(button.width >= 2 && button.outline !== 'none' && button.color === button.token,
              'Missing palette keyboard outline: ' + JSON.stringify({ details, button }));
            assert(contrast(button.color, input.background) >= 3,
              'Focus indicator needs contrast against the form surface: ' + JSON.stringify({ details, button, input }));
            assert(!blueLegacy(input) && (input.border === input.token || input.shadow.includes(input.token) ||
              (input.width >= 2 && input.color === input.token)), 'Input focus is not themed: ' + JSON.stringify({ details, input }));
          }
          checks++;

          await page.goto(base);
          const skip = page.locator('.skip-link');
          // Start at the real skip link; after activation the content should
          // receive focus, not a rectangle around the whole page.
          await page.keyboard.press('Tab');
          // WebKit's default platform policy can skip anchors in the Tab
          // sequence. It must still honor activation of a focused skip link.
          if (name === 'webkit' && !(await focusStyle(skip)).current) await skip.focus();
          assert((await focusStyle(skip)).current);
          await page.keyboard.press('Enter');
          const main = await focusStyle(page.locator('#main-content'));
          assert(main.current);
          const copy = page.locator('.home-hero .hero-copy > p');
          await copy.selectText();
          assert(await page.evaluate(() => window.getSelection().toString().trim().length > 0),
            'Public instructional text must remain selectable');
          if (!observe) {
            assert(main.width === 0 || main.outline === 'none', 'Container outline: ' + JSON.stringify({ details, main }));
            assert(main.shadow.includes('inset') && main.shadow.includes(main.token),
              'Skip target lost the themed side indicator: ' + JSON.stringify({ details, main }));
          }
          checks++;

          if (index === 0 || width <= 768) {
            const menu = width < 600
              ? page.locator('.mobile-bottom-nav .ui-language summary')
              : page.locator('.site-header .ui-language summary');
            if (width <= 768) await menu.tap();
            else await menu.click();
            const pointer = await focusStyle(menu);
            assert(await menu.evaluate(el => el.parentElement.open));
            if (!observe) {
              assert(!pointer.keyboard && (pointer.width === 0 || pointer.outline === 'none'),
                'Pointer retained a keyboard ring: ' + JSON.stringify({ details, pointer }));
              if (pointer.tap) assert.equal(pointer.tap, 'rgba(0, 0, 0, 0)');
            }
            // Keyboard dismissal from the open menu restores its summary.
            await menu.locator('..').locator('.language-options button').first().focus();
            await page.keyboard.press('Escape');
            assert.equal(await menu.evaluate(el => el.parentElement.open), false);
            assert((await focusStyle(menu)).current);
            checks++;
            if (observe) console.log(JSON.stringify({ details, input, button, main, pointer }));
          }
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      }
    }
    if (name === 'chromium' && !observe) {
      const page = await browser.newPage({ forcedColors: 'active' });
      try {
        await page.goto(base + '/account/login');
        await page.locator('label[for=Password]').click();
        await page.keyboard.press('Tab');
        const button = await focusStyle(page.locator('.auth-panel button[type="submit"]'));
        assert(button.keyboard && button.current && button.width >= 2 && button.outline !== 'none',
          'Forced-colors users must still see keyboard focus');
        checks++;
      } finally { await page.close(); }
    }
    console.log(name + ': ' + checks + ' focus/accessibility scenario checks.');
  } finally { await browser.close(); }
}

(async () => {
  for (const name of names) await checkBrowser(name);
})().catch(error => { console.error(error); process.exitCode = 1; });
