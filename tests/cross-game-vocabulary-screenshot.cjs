// Optional Playwright evidence for the real PostgreSQL/HTTP regression, never used against production.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const { ADAM_TEST_URL, ADAM_QA_EMAIL, ADAM_QA_PASSWORD, ADAM_WORDS_SCREENSHOTS, CHROMIUM_PATH } = process.env;
  assert(ADAM_WORDS_SCREENSHOTS && ['localhost', '127.0.0.1'].includes(new URL(ADAM_TEST_URL).hostname));
  const browser = await chromium.launch(CHROMIUM_PATH
    ? { executablePath: CHROMIUM_PATH, args: ['--no-sandbox'] } : { channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await page.goto(new URL('/account/login', ADAM_TEST_URL).toString());
    await page.locator('#Email').fill(ADAM_QA_EMAIL);
    await page.locator('#Password').fill(ADAM_QA_PASSWORD);
    await Promise.all([
      page.waitForURL(url => !url.pathname.startsWith('/account/login')),
      page.locator('form').filter({ has: page.locator('#Password') }).locator('button[type=submit]').click()
    ]);
    await page.goto(new URL('/vocabulary/all', ADAM_TEST_URL).toString());
    await page.locator('.words-row').filter({ hasText: 'сӕкӕр' }).first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: ADAM_WORDS_SCREENSHOTS, fullPage: true });
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
