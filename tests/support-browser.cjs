// Runs against the temporary AdminChecks schema and its generated users only.
const path = require('node:path');
module.exports = async function checkSupport(browser, base, fixture, check, out) {
    const learner = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true });
    const admin = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await learner.newPage();
    const staff = await admin.newPage();
    const subject = 'Не слышно запись в задании';
    const message = 'В упражнении «Ӕ» нажимаю кнопку.\nЗапись не начинается.';
    const answer = 'Спасибо за сообщение! Запись обновили. Попробуйте ещё раз.';
    const errors = [];
    for (const p of [page, staff]) p.on('pageerror', e => errors.push(e.message));
    const fits = async p => check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Support layout overflows');
    const login = async (p, email) => {
        await p.locator('#Email').fill(email);
        await p.locator('#Password').fill(fixture.password);
        await p.locator('form.stack-form button[type=submit]').click();
    };
    const screenshot = async (p, name) => {
        await p.evaluate(() => document.fonts.ready.then(() => undefined));
        await p.screenshot({ path: path.join(out, 'support-' + name + '.png'), fullPage: true });
    };
    try {
        await page.goto(base + '/account/login');
        const link = page.getByRole('link', { name: 'Сообщить о проблеме' });
        await link.scrollIntoViewIfNeeded();
        await link.focus();
        check(await link.evaluate(el => el === document.activeElement &&
            el.getBoundingClientRect().bottom <= document.querySelector('.mobile-bottom-nav').getBoundingClientRect().top), 'Footer behind mobile navigation');
        await page.keyboard.press('Enter');
        await page.waitForURL('**/account/login?**');
        const url = new URL(page.url());
        check(url.pathname === '/account/login' && url.searchParams.get('ReturnUrl') === '/support', 'Guest sign-in target');
        await login(page, fixture.learner);
        check(new URL(page.url()).pathname === '/support', 'Return after login');
        await fits(page);
        const key = page.locator('[name=RequestId]');
        const firstKey = await key.inputValue();
        await page.getByLabel('Тема', { exact: true }).fill(subject);
        await page.getByLabel('Сообщение', { exact: true }).fill(message);
        await page.setViewportSize({ width: 390, height: 844 });
        await screenshot(page, 'form-390');
        await page.setViewportSize({ width: 320, height: 568 });
        await page.locator('#Subject').fill('   ');
        await page.getByRole('button', { name: 'Отправить обращение' }).click();
        check(await page.locator('#subject-error').isVisible(), 'Empty subject accepted');
        check(await key.inputValue() === firstKey && await page.locator('#Message').inputValue() === message, 'Validation lost report');
        await page.locator('#Subject').fill(subject);
        await page.setViewportSize({ width: 390, height: 844 });
        const submit = page.getByRole('button', { name: 'Отправить обращение' });
        await submit.focus();
        await page.keyboard.press('Enter');
        await page.locator('.support-sent').waitFor();
        const report = new URL(page.url()).pathname;
        check(/^\/support\/[a-f0-9-]{36}$/.test(report), 'Report redirect');
        check(await page.locator('.support-thread p').textContent() === message, 'Message changed');
        await page.reload();
        check(!await page.locator('.support-sent').count(), 'Acknowledgement should show once');
        await page.locator('.support-back').click();
        check(await page.locator('.support-list').getByText(subject).count() === 1, 'Expected one report');
        await staff.goto(base + '/admin');
        await login(staff, fixture.admin);
        await staff.getByRole('link', { name: 'Обращения', exact: true }).click();
        await staff.getByRole('link', { name: 'Без ответа', exact: true }).click();
        const author = await staff.locator('.support-list li').filter({ hasText: subject }).locator('.support-author').innerText();
        check(author.trim().length > 0, 'Sender missing in inbox');
        await staff.locator('.support-list').getByText(subject).click();
        check(await staff.locator('.support-thread .support-author[href^="/admin/users/"]').innerText() === author, 'Sender mismatch');
        check(await staff.locator('.support-thread p').textContent() === message, 'Admin cannot open report');
        const replyKey = await staff.locator('[name=RequestId]').inputValue();
        await staff.locator('#Message').fill('   ');
        await staff.getByRole('button', { name: 'Отправить ответ' }).click();
        check(await staff.locator('#message-error').isVisible() && await staff.locator('[name=RequestId]').inputValue() === replyKey, 'Reply validation');
        await staff.getByLabel('Ответ', { exact: true }).fill(answer);
        await staff.getByRole('button', { name: 'Отправить ответ' }).click();
        check(await staff.getByRole('status').isVisible() && await staff.locator('.support-answer p').textContent() === answer, 'Reply confirmation');
        await screenshot(staff, 'reply-1280');
        await staff.setViewportSize({ width: 320, height: 568 });
        await fits(staff);
        await staff.locator('.support-back').click();
        check(new URL(staff.url()).searchParams.get('pending') === 'true', 'Pending filter lost after reply');
        check(!await staff.locator('.support-list').getByText(subject).count(), 'Answered report still pending');
        await page.goto(base + '/profile');
        await link.tap();
        await page.locator('.support-list').getByText(subject).click();
        check(await page.locator('.support-answer p').textContent() === answer, 'Answer missing in the learner view');
        await fits(page);
        await screenshot(page, 'answered-390');
        await staff.goto(base + '/support');
        check(!await staff.locator('.support-list').getByText(subject).count(), 'Personal list included a different user');
        check(errors.length === 0, 'Support page runtime errors');
    } finally { await learner.close(); await admin.close(); }
};

if (require.main === module) {
    const { chromium } = require('playwright');
    const assert = require('node:assert/strict');
    const base = process.env.ADAM_TEST_URL;
    assert(base && new URL(base).hostname === '127.0.0.1');
    const fixture = JSON.parse(process.env.ADAM_ADMIN_FIXTURE);
    const out = path.resolve('.run-admin');
    require('node:fs').mkdirSync(out, { recursive: true });
    (async () => {
        const executablePath = process.env.ADAM_CHROMIUM_PATH;
        const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'msedge' });
        let checks = 0;
        try {
            await module.exports(browser, base, fixture, (value, message) => { assert(value, message); checks++; }, out);
            console.log('Support browser: ' + checks + ' checks passed.');
        } finally { await browser.close(); }
    })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
