const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.ADAM_TEST_URL;
assert(base && new URL(base).hostname === '127.0.0.1');
const fixture = JSON.parse(process.env.ADAM_ADMIN_FIXTURE);
(async () => {
    const browser = await chromium.launch({ channel: 'msedge', headless: true });
    const errors = [];
    let checks = 0;
    const check = (value, message) => { assert(value, message); checks++; };
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    const out = path.resolve('.run-admin'); fs.mkdirSync(out, { recursive: true });
    async function login(ctx, email) {
        const p = await ctx.newPage();
        await p.goto(base + '/account/login');
        await p.locator('#Email').fill(email);
        await p.locator('#Password').fill(fixture.password);
        await Promise.all([p.waitForURL(url => !url.pathname.startsWith('/account/login')), p.locator('form button[type=submit]').click()]);
        return p;
    }
    async function change(action, reason = 'Проверка браузером') {
        await page.goto(base + '/admin/users/' + fixture.learnerId);
        await page.locator('#action').selectOption(action);
        const reasonField = page.locator('#reason');
        const needsReason = ['block', 'revoke-admin', 'revoke-editor'].includes(action);
        check(await reasonField.isVisible() === needsReason && await reasonField.isEnabled() === needsReason,
            'Unexpected reason field state for ' + action);
        if (needsReason) await reasonField.fill(reason);
        await page.getByRole('button', { name: 'Проверить и подтвердить' }).click();
        await page.locator('dialog[open] [data-confirm]').click();
        await page.waitForLoadState('domcontentloaded');
        await page.locator('[role=status]').waitFor();
    }
    try {
        let response = await page.request.get(base + '/admin', { maxRedirects: 0 });
        check(response.status() === 302, 'Guest admin route');
        response = await page.request.post(base + '/admin/users/' + fixture.learnerId, { form: { Action: 'grant-admin' }, maxRedirects: 0 });
        check([302, 400].includes(response.status()), 'Guest mutation');
        await context.addCookies([{ name: 'Adam.Auth', value: 'legacy-ticket', url: base }]);
        response = await page.request.get(base + '/admin', { maxRedirects: 0 }); check(response.status() === 302, 'Old cookie accepted');
        const registrationContext = await browser.newContext(); const registrationPage = await registrationContext.newPage();
        await registrationPage.goto(base + '/account/register');
        await registrationPage.locator('#PublicName').fill('Проверка регистрации ӕ');
        await registrationPage.locator('#Email').fill('registration-' + require('node:crypto').randomUUID() + '@example.invalid');
        const password = require('node:crypto').randomBytes(8).toString('hex').slice(0, 8);
        await registrationPage.locator('#Password').fill(password);
        await registrationPage.locator('#ConfirmPassword').fill(password + '0');
        await registrationPage.locator('form.stack-form button[type=submit]').click();
        await registrationPage.getByText('Пароли не совпадают.', { exact: true }).waitFor();
        check(new URL(registrationPage.url()).pathname === '/account/register', 'Registration accepted a password mismatch');
        await registrationPage.locator('#Password').fill(password);
        await registrationPage.locator('#ConfirmPassword').fill(password);
        await registrationPage.locator('form.stack-form').evaluate(form => { const input = document.createElement('input'); input.type = 'hidden'; input.name = 'IsEditor'; input.value = 'true'; form.append(input); });
        await Promise.all([registrationPage.waitForURL('**/profile/avatar?onboarding=true'), registrationPage.locator('form button[type=submit]').click()]);
        response = await registrationPage.request.get(base + '/admin', { maxRedirects: 0 }); check(response.status() === 302 && response.headers().location.includes('access-denied'), 'Registration granted Admin');
        response = await registrationPage.request.get(base + '/editor', { maxRedirects: 0 }); check(response.status() === 302 && response.headers().location.includes('access-denied'), 'Registration granted Editor');
        await registrationContext.close();
        const adminPage = await login(context, fixture.admin); await adminPage.close();
        await page.goto(base + '/profile');
        for (const width of [390, 600, 759, 760, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            const adminLink = page.getByRole('link', { name: 'Панель администратора', exact: true });
            check(await adminLink.count() === 1 && await adminLink.getAttribute('href') === '/admin',
                'Admin panel link missing or duplicated at ' + width);
        }
        response = await page.request.post(base + '/admin/users/' + fixture.learnerId, { form: { Action: 'grant-admin', Reason: 'Без CSRF' }, maxRedirects: 0 });
        check(response.status() === 400, 'Missing CSRF accepted');
        for (const route of ['/admin', '/admin?days=7', '/admin?days=90', '/admin/users', '/admin/courses', '/admin/materials', '/admin/audit']) {
            response = await page.goto(base + route); check(response.ok(), 'Admin route failed: ' + route);
            check((await page.locator('h1').textContent()).length > 0, 'Missing page heading');
        }
        await page.getByRole('link', { name: 'Вернуться в профиль', exact: true }).click();
        check(new URL(page.url()).pathname === '/profile', 'Admin navigation must return to the profile');
        const cold = await browser.newContext({ storageState: await context.storageState(), viewport: { width: 774, height: 667 } });
        let releaseFonts;
        const fontGate = new Promise(resolve => { releaseFonts = resolve; });
        try {
            await cold.route('**/*.woff2', async route => { await fontGate; await route.continue(); });
            const coldPage = await cold.newPage();
            async function checkFont(selector, expected) {
                await coldPage.locator(selector).waitFor();
                const inspector = await cold.newCDPSession(coldPage);
                try {
                    await inspector.send('DOM.enable');
                    await inspector.send('CSS.enable');
                    const { root } = await inspector.send('DOM.getDocument');
                    const { nodeId } = await inspector.send('DOM.querySelector', { nodeId: root.nodeId, selector });
                    const { fonts } = await inspector.send('CSS.getPlatformFontsForNode', { nodeId });
                    check(fonts.length === 1 && fonts[0].isCustomFont && fonts[0].familyName.replace(/\s/g, '') === expected,
                        `${coldPage.url()} ${selector} should render in ${expected}, got ${JSON.stringify(fonts)}`);
                } finally {
                    await inspector.detach();
                }
            }
            await coldPage.goto(base + '/admin', { waitUntil: 'domcontentloaded' });
            const preloads = coldPage.locator('link[rel="preload"][as="font"][crossorigin]');
            const fontUrls = () => preloads.evaluateAll(links => links.map(link => link.href));
            const adminFonts = await fontUrls();
            check(adminFonts.length === 2 && adminFonts.every(src => src.endsWith('.woff2')), 'Preload both web fonts.');
            await coldPage.waitForFunction(() => {
                const paint = performance.getEntriesByName('first-contentful-paint')[0];
                return paint && performance.now() - paint.startTime > 250;
            });
            releaseFonts();
            await coldPage.waitForLoadState('load');
            await coldPage.evaluate(() => document.fonts.ready);
            await checkFont('h1', 'Onest');
            await checkFont('#admin-navigation a[aria-current="page"]', 'GolosText');
            await Promise.all([coldPage.waitForURL('**/admin/users'), coldPage.getByRole('link', { name: 'Пользователи', exact: true }).click()]);
            await coldPage.evaluate(() => document.fonts.ready);
            await checkFont('h1', 'Onest');
            await checkFont('#admin-navigation a[aria-current="page"]', 'GolosText');
            await checkFont('label[for=q]', 'GolosText');
            await Promise.all([coldPage.waitForURL('**/profile'), coldPage.getByRole('link', { name: 'Вернуться в профиль', exact: true }).click()]);
            await coldPage.evaluate(() => document.fonts.ready);
            check(JSON.stringify(await fontUrls()) === JSON.stringify(adminFonts), 'The site and admin preload the same files.');
            await checkFont('h1', 'Onest');
            await checkFont('.profile-results-heading a', 'GolosText');
        } finally {
            releaseFonts();
            await cold.close();
        }
        response = await page.goto(base + '/editor'); check(response.ok(), 'Admin cannot edit');
        await page.goto(base + '/admin'); await page.screenshot({ path: path.join(out, 'overview-wide.png'), fullPage: true });
        await page.goto(base + '/admin/users');
        check(await page.locator('tbody tr').count() === 25, 'Pagination size');
        await page.getByRole('link', { name: 'Далее', exact: true }).click(); check(new URL(page.url()).searchParams.get('page') === '2', 'Next page link');
        await page.locator('#q').fill('НЕТ_ТАКОГО_ПОЛЬЗОВАТЕЛЯ'); await page.getByRole('button', { name: 'Найти', exact: true }).click();
        check(await page.locator('.empty').isVisible(), 'Empty search');
        await page.getByRole('button', { name: 'Очистить поиск' }).click(); await page.waitForLoadState('domcontentloaded');
        check(await page.locator('tbody tr').count() === 25, 'Clear search');
        await page.setViewportSize({ width: 920, height: 668 });
        await page.locator('#role').selectOption('Editor');
        await page.getByRole('button', { name: 'Найти', exact: true }).click();
        const editorRows = page.locator('tbody tr');
        check(await editorRows.count() === 1 && (await editorRows.first().textContent()).includes(fixture.legacy), 'Editor filter must exclude accounts with Admin alone');
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Tablet filters overflow');
        await page.screenshot({ path: path.join(out, 'users-tablet.png'), fullPage: true });
        await page.setViewportSize({ width: 1440, height: 1000 });
        const learnerContext = await browser.newContext(); const learnerPage = await login(learnerContext, fixture.learner);
        response = await learnerPage.request.get(base + '/admin', { maxRedirects: 0 }); check(response.status() === 302 && response.headers().location.includes('access-denied'), 'Learner sees admin');
        const editorContext = await browser.newContext(); const editorPage = await login(editorContext, fixture.legacy);
        response = await editorPage.request.get(base + '/admin', { maxRedirects: 0 }); check(response.status() === 302 && response.headers().location.includes('access-denied'), 'Editor sees admin');
        response = await editorPage.goto(base + '/editor'); check(response.ok(), 'Migrated Editor cannot edit');
        await change('grant-editor');
        response = await learnerPage.request.get(base + '/profile', { maxRedirects: 0 }); check(response.status() === 302 && response.headers().location.includes('login'), 'Grant did not invalidate session');
        await learnerPage.close(); const editorLearner = await login(learnerContext, fixture.learner);
        response = await editorLearner.goto(base + '/editor'); check(response.ok(), 'Granted Editor cannot edit');
        await change('revoke-editor');
        response = await editorLearner.request.get(base + '/editor', { maxRedirects: 0 }); check(response.status() === 302 && response.headers().location.includes('login'), 'Revoke did not invalidate session');
        await change('block');
        await page.goto(base + '/admin/users');
        await page.getByRole('radio', { name: 'Заблокированные' }).check();
        await page.getByRole('button', { name: 'Найти', exact: true }).click();
        check(await page.getByRole('radio', { name: 'Заблокированные' }).isChecked() &&
            (await page.locator('tbody').innerText()).includes(fixture.learner), 'Status filter lost the selected value or excluded a blocked user');
        const blocked = await learnerContext.newPage(); await blocked.goto(base + '/account/login'); await blocked.locator('#Email').fill(fixture.learner); await blocked.locator('#Password').fill(fixture.password); await blocked.locator('form button[type=submit]').click();
        check(new URL(blocked.url()).pathname === '/account/login', 'Blocked login accepted');
        await change('unblock'); const restored = await login(learnerContext, fixture.learner); await restored.close();
        await change('signout');
        response = await editorLearner.request.get(base + '/profile', { maxRedirects: 0 }); check(response.status() === 302, 'Signout failed');
        await page.goto(base + '/admin/users/' + fixture.learnerId);
        await page.locator('#action').selectOption('block');
        await page.locator('#reason').fill('x'); await page.getByRole('button', { name: 'Проверить и подтвердить' }).click();
        check(await page.locator('[data-cancel]').evaluate(el => document.activeElement === el), 'Confirmation focus');
        await page.keyboard.press('Escape'); check(!(await page.locator('dialog').evaluate(el => el.open)), 'Escape confirmation');
        await page.getByRole('button', { name: 'Проверить и подтвердить' }).click(); await page.locator('[data-confirm]').click();
        await page.locator('.validation-summary-errors').waitFor(); check((await page.locator('#reason').inputValue()) === 'x', 'Validation lost input');
        await page.goto(base + '/admin/users/' + fixture.learnerId); await page.screenshot({ path: path.join(out, 'user-wide.png'), fullPage: true });
        await page.setViewportSize({ width: 390, height: 844 }); await page.goto(base + '/admin');
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile overflow');
        await page.getByRole('button', { name: 'Разделы панели' }).click(); await page.getByRole('link', { name: 'Пользователи', exact: true }).click();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile table overflow');
        await page.screenshot({ path: path.join(out, 'users-mobile.png'), fullPage: true });
        await page.goto(base + '/admin/users/' + fixture.learnerId);
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile user details overflow');
        await page.goto(base + '/admin'); await page.screenshot({ path: path.join(out, 'overview-mobile.png'), fullPage: true });
        const menu = page.getByRole('button', { name: 'Разделы панели' });
        await menu.click();
        await page.keyboard.press('Escape');
        check(await menu.getAttribute('aria-expanded') === 'false' && await menu.evaluate(el => el === document.activeElement), 'Escape did not close mobile navigation or restore focus');
        await page.setViewportSize({ width: 320, height: 720 });
        for (const route of ['/admin?days=90', '/admin/users', '/admin/courses', '/admin/materials', '/admin/course-materials', '/admin/audit']) {
            await page.goto(base + route);
            check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile overflow: ' + route);
            if (route === '/admin/users') {
                check(await page.locator('.status-options span').evaluateAll(labels => labels.length === 3 && labels.every(label => {
                    const range = document.createRange();
                    range.selectNodeContents(label);
                    return range.getClientRects().length === 1 && label.offsetWidth >= 44;
                })), 'Mobile user statuses must fit, including «Заблокированные»');
            }
            if (route === '/admin/materials') {
                const cells = page.locator('.materials-table tbody tr:first-child td');
                const baselines = await cells.evaluateAll(items => items.map(el => {
                    const range = document.createRange();
                    range.selectNodeContents(el);
                    return range.getBoundingClientRect().top;
                }));
                check(baselines.length === 3 && Math.max(...baselines) - Math.min(...baselines) < 1,
                    'Mobile material counts must share a baseline');
            }
            if (route === '/admin/course-materials') {
                const table = page.locator('.table-wrap');
                check(await table.count() ? await table.evaluate(t => t.scrollWidth <= t.clientWidth) : await page.locator('.empty').isVisible(),
                    'Exercise access must show all columns without side scrolling or a clear empty state');
            }
        }
        await page.keyboard.press('Tab'); check(await page.evaluate(() => document.activeElement !== document.body), 'Keyboard focus');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        check(errors.length === 0, 'Browser runtime errors');
        console.log(`Admin browser: ${checks} checks passed.`);
        await learnerContext.close(); await editorContext.close();
    } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exit(1); });
