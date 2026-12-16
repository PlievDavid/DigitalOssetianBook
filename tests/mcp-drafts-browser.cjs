// Runs against a disposable local site. Writes exercises and issues/revokes a short-lived test key.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const { ADAM_TEST_URL: origin, ADAM_MCP_EDITOR: author, ADAM_MCP_OTHER: other,
    ADAM_MCP_PASSWORD: password, ADAM_MCP_DISPOSABLE: disposable } = process.env;
assert.ok(disposable === '1' && /^https?:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin) &&
    author && other && author !== other && password, 'Нужны локальный тестовый сервер и два отдельных тестовых редактора.');
const endpoint = origin + '/mcp';
const clientInfo = { name: 'adam-mcp-checks', version: '1' };
const legacy = '2025-11-25';
const modern = '2026-07-28';
const choice = {
    question: 'Выберите слова из фразы «Ӕз дзурын иронау».',
    options: ['Ӕз', 'дзурын', 'Адӕм'], correctOptions: [1, 2]
};
const phrase = { russianPrompt: 'Я говорю по-осетински', ossetianAnswer: 'Ӕз дзурын иронау' };
let id = 0;

// Test the real HTTP transport, including the version-specific envelope and SSE response.
async function rpc(key, method, params = {}, version = legacy, expected = 200, extra = {}) {
    const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream',
        'MCP-Protocol-Version': version, ...extra };
    if (key) headers.Authorization = 'Bearer ' + key;
    if (version === modern) {
        headers['MCP-Method'] = method;
        if (params.name) headers['MCP-Name'] = params.name;
        params = { ...params, _meta: {
            'io.modelcontextprotocol/protocolVersion': version,
            'io.modelcontextprotocol/clientInfo': clientInfo,
            'io.modelcontextprotocol/clientCapabilities': {}
        } };
    }
    const request = { jsonrpc: '2.0', method, params };
    if (!method.startsWith('notifications/')) request.id = ++id;
    const r = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(request), redirect: 'manual' });
    assert.equal(r.status, expected, method + ' HTTP ' + r.status);
    if (expected !== 200) return;
    const raw = await r.text();
    assert.ok(!raw.includes(key), 'В ответе недопустим ключ доступа.');
    const reply = raw.trimStart().startsWith('{') ? JSON.parse(raw)
        : raw.split(/\r?\n/).filter(x => x.startsWith('data:')).map(x => JSON.parse(x.slice(5))).find(x => x.id === request.id);
    assert.equal(reply.id, request.id);
    return reply;
}

async function signIn(browser, email) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    await page.goto(origin + '/account/login');
    await page.fill('#Email', email);
    await page.fill('#Password', password);
    await submit(page, 'form.stack-form button[type=submit]');
    assert.equal((await page.goto(origin + '/editor')).status(), 200);
    assert.equal(new URL(page.url()).pathname, '/editor');
    return page;
}

async function submit(page, selector) {
    await Promise.all([page.waitForEvent('load'), page.locator(selector).click()]);
}

async function sizes(page) {
    for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => document.fonts.ready);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            'Горизонтальная прокрутка: ' + new URL(page.url()).pathname + ' ' + width);
    }
}

async function post(page, path, form) {
    const csrf = await page.locator('input[name=__RequestVerificationToken]').first().inputValue();
    const response = await page.request.post(origin + path, { maxRedirects: 0, form: { __RequestVerificationToken: csrf, ...form } });
    return response.status();
}

async function review(page) {
    const box = page.locator('#editor-review-confirmation');
    assert.equal(await box.isChecked(), false);
    assert.equal(await box.evaluate(e => e.validity.valueMissing), true);
    const nonce = await page.locator('.mcp-confirmation [name=mcpReviewNonce]').inputValue();
    assert.match(nonce, /^[0-9a-f-]{36}$/);
    return nonce;
}

async function save(page, text) {
    await page.fill('#RussianPrompt', text);
    await submit(page, '.editor-form-actions button[type=submit]');
    assert.ok(new URL(page.url()).pathname.endsWith('/preview'));
    await page.waitForLoadState('networkidle');
}

async function verifyChoiceFields(page, expectedPrompt, expectedOptions) {
    assert.equal(await page.inputValue('#RussianPrompt'), expectedPrompt);
    const rows = page.locator('#listening-option-rows');
    assert.deepEqual(await rows.locator('[name^="ListeningOptions["]').evaluateAll(fields => fields.map(f => f.value)), expectedOptions);
    assert.deepEqual(await rows.locator('input:checked').evaluateAll(fields => fields.map(f => Number(f.value))), choice.correctOptions);
    assert.equal(await page.inputValue('#Explanation'), 'Первая строка\nВторая строка');
}

// Simulate the values of an older draft without maintaining a second server or modifying the database.
async function rejectMultilineEdit(page) {
    await page.evaluate(() => {
        for (const id of ['RussianPrompt', 'listening-option-1']) {
            const field = document.getElementById(id);
            const replacement = document.createElement('textarea');
            replacement.name = field.name;
            replacement.value = 'Ӕз\nдзурын';
            field.replaceWith(replacement);
        }
    });
    await submit(page, '.editor-form-actions button[type=submit]');
    assert.match(await page.locator('.validation-summary-errors').innerText(), /одну строку/);
    for (const selector of ['textarea#RussianPrompt', 'textarea#listening-option-1'])
        assert.equal(await page.inputValue(selector), 'Ӕз\nдзурын');
    await sizes(page);
    await page.setViewportSize({ width: 320, height: 900 });
    assert.ok((await page.locator('#listening-option-1').boundingBox()).width >= 100);
    // A second submit with the unmodified form must still reject rather than join the lines.
    await submit(page, '.editor-form-actions button[type=submit]');
    assert.equal(await page.inputValue('textarea#listening-option-1'), 'Ӕз\nдзурын');
}

async function approve(page) {
    await page.locator('#editor-review-confirmation').press('Space');
    await submit(page, '.mcp-confirmation button[type=submit]');
    assert.match(await page.locator('.editor-status').innerText(), /опубликовано/);
    assert.equal(await page.locator('.mcp-confirmation').count(), 0);
}

async function run(browser) {
    const p = await signIn(browser, author);
    const second = await signIn(browser, other);
    const errors = [];
    p.on('pageerror', e => errors.push(e.name));
    await p.locator('a[href="/editor/mcp"]').click();
    await sizes(p);
    assert.equal(await p.inputValue('#mcp-endpoint'), endpoint);
    const issue = 'form[action="/editor/mcp/issue"] button';
    assert.equal(await p.locator(issue).count(), 1, 'Нужен новый тестовый редактор без активного ключа.');
    assert.equal((await p.request.post(endpoint, { data: {} })).status(), 401, 'Cookie не заменяет ключ MCP.');
    assert.equal((await p.request.post(origin + '/editor/mcp/issue')).status(), 400, 'Ключ требует CSRF.');
    const [issued] = await Promise.all([p.waitForResponse(r => r.url().endsWith('/editor/mcp/issue')), submit(p, issue)]);
    assert.match(issued.headers()['cache-control'], /no-store/);
    const key = await p.inputValue('#mcp-key');
    assert.ok(/^adam_mcp_[A-Za-z0-9_-]{43}$/.test(key));
    await sizes(p);
    await p.goto(origin + '/editor/mcp');
    assert.equal(await p.locator('#mcp-key').count(), 0, 'Ключ отображается только при создании.');
    assert.ok(!(await p.content()).includes(key));
    assert.equal((await fetch(origin + '/editor', { redirect: 'manual', headers: { Authorization: 'Bearer ' + key } })).status, 302);
    await rpc(null, 'tools/list', {}, legacy, 401);
    await rpc('invalid', 'tools/list', {}, legacy, 401);
    await rpc(key, 'tools/list', {}, legacy, 403, { Origin: 'https://other.invalid' });

    const handshake = await rpc(key, 'initialize', { protocolVersion: legacy, clientInfo, capabilities: {} });
    assert.equal(handshake.result.protocolVersion, legacy);
    await rpc(key, 'notifications/initialized', {}, legacy, 202);
    const discovery = await rpc(key, 'server/discover', {}, modern);
    assert.ok(discovery.result?.capabilities?.tools);
    for (const version of [legacy, modern]) {
        const { tools } = (await rpc(key, 'tools/list', {}, version)).result;
        assert.deepEqual(tools.map(t => t.name).sort(), ['create_choice_draft', 'create_translation_draft']);
        for (const tool of tools) {
            assert.ok(tool.outputSchema.properties.previewUrl);
            assert.ok(!('owner' in tool.inputSchema.properties));
            assert.equal(tool.annotations.readOnlyHint, false);
        }
    }
    const call = (name, args, version = legacy) => rpc(key, 'tools/call', { name, arguments: args }, version);
    for (const bad of [{ editorId: 'other' }, { publish: true }, { correctOptions: [0] }, { correctOptions: [2, 2] },
        { options: ['Ӕз', 'Ӕз'] }, { question: ' ' }]) {
        assert.equal((await call('create_choice_draft', { ...choice, ...bad })).result?.isError, true);
    }
    assert.equal((await call('create_translation_draft', { ...phrase, ossetianAnswer: 'Ӕз' })).result?.isError, true);
    for (const separator of ['\n', '\r', '\r\n', '\u0085', '\u2028', '\u2029', '\v', '\f']) {
        const broken = 'Ӕз' + separator + 'дзурын';
        const result = (await call('create_choice_draft', { ...choice, options: ['Ӕз', broken] })).result;
        assert.equal(result.isError, true);
        assert.match(result.content[0].text, /Вариант 2.*одну строку/);
    }
    for (const [tool, args] of [
        ['create_choice_draft', { ...choice, question: 'Вопрос\nв две строки' }],
        ['create_translation_draft', { ...phrase, russianPrompt: 'Я говорю\rпо-осетински' }],
        ['create_translation_draft', { ...phrase, ossetianAnswer: 'Ӕз\nдзурын иронау' }],
        ['create_translation_draft', { ...phrase, distractors: ['\nАдӕм'] }]
    ]) {
        const result = (await call(tool, args, modern)).result;
        assert.equal(result.isError, true);
        assert.match(result.content[0].text, /одну строку/);
    }
    const unknown = await call('publish', {});
    assert.ok(unknown.error || unknown.result.isError);
    const draft = (await call('create_choice_draft', {
        ...choice, options: [' Æз ', 'дзурын', 'Адæм'], explanation: 'Первая строка\nВторая строка'
    })).result.structuredContent;
    const translation = (await call('create_translation_draft', phrase, modern)).result.structuredContent;
    for (const [result, kind] of [[draft, 'choice'], [translation, 'translation']]) {
        assert.equal(result.kind, kind);
        assert.equal(result.status, 'draft');
        assert.equal(result.previewUrl, origin + '/editor/' + kind + '/' + result.draftId + '/preview');
        assert.ok(!JSON.stringify(result).includes('Nonce'));
        assert.equal((await second.request.get(result.previewUrl)).status(), 404);
        assert.equal((await second.request.get(origin + '/editor/draft/' + kind + '/' + result.draftId)).status(), 404);
        assert.equal((await fetch(result.previewUrl, { redirect: 'manual' })).status, 302);
    }
    console.log('MCP: авторизация, два протокола, два инструмента, валидация и приватность черновиков.');

    // A direct POST with a valid editor cookie and CSRF must fail before the first preview.
    const action = '/editor/publish/choice/' + draft.draftId;
    const approved = { confirmReviewed: 'true' };
    assert.equal(await post(p, action, approved), 409);
    assert.equal(await post(p, '/editor/publish/exercise/' + draft.draftId, approved), 409);
    await p.goto(origin + '/editor');
    assert.equal(await p.locator('.editor-item-type').filter({ hasText: 'нужна проверка' }).count(), 2);
    await p.goto(draft.previewUrl, { waitUntil: 'networkidle' });
    assert.equal(await p.locator('#listening-options input').count(), 3);
    await p.locator('#listening-options input').nth(0).check();
    await p.locator('#listening-options input').nth(1).check();
    await p.locator('#choice-submit').click();
    await p.locator('#listening-options .is-correct').first().waitFor();
    assert.equal(await p.locator('#listening-options .is-correct').count(), 2);
    const nonce = await review(p);
    const confirmed = { ...approved, mcpReviewNonce: nonce };
    assert.equal(await post(second, action, confirmed), 404, 'Даже с кодом другой редактор не может опубликовать задание.');
    assert.equal(await post(p, action, { mcpReviewNonce: nonce }), 400);
    assert.equal(await post(p, '/editor/publish/translation/' + translation.draftId, confirmed), 409);
    await p.locator('.mcp-review summary').press('Enter');
    assert.deepEqual(await p.locator('.mcp-review strong').allInnerTexts(), ['1. Ӕз', '2. дзурын']);
    await sizes(p);

    // Re-saving in another tab must invalidate an already checked form.
    await p.locator('#editor-review-confirmation').check();
    const edit = await p.context().newPage();
    const editUrl = origin + '/editor/draft/choice/' + draft.draftId;
    await edit.goto(editUrl);
    await verifyChoiceFields(edit, choice.question, choice.options);
    await rejectMultilineEdit(edit);
    await edit.goto(draft.previewUrl);
    assert.equal(await review(edit), nonce, 'Неудачная правка не должна менять черновик.');
    await edit.goto(editUrl);
    await verifyChoiceFields(edit, choice.question, choice.options);
    const changed = 'Какие слова есть во фразе «Ӕз дзурын иронау»?';
    await save(edit, changed);
    assert.notEqual(await review(edit), nonce);
    await edit.goto(editUrl);
    await verifyChoiceFields(edit, changed, choice.options);
    await edit.locator('#listening-option-3').fill('АДӔМ');
    await save(edit, changed);
    await edit.goto(editUrl);
    await verifyChoiceFields(edit, changed, ['Ӕз', 'дзурын', 'АДӔМ']);
    console.log('Переносы отклонены до записи; Ӕ/ӕ, пояснение и варианты проверены после повторного редактирования.');
    assert.equal(await post(p, action, confirmed), 409);
    await p.goto(draft.previewUrl, { waitUntil: 'networkidle' });
    const updated = await review(p);
    await approve(p);
    assert.equal(await post(p, action, { ...approved, mcpReviewNonce: updated }), 409);
    console.log('Черновик: прямой запрос, чужая учётная запись, устаревшая форма и повторная публикация отклонены.');

    await submit(p, 'form[action$="/revise"] button');
    await save(p, choice.question);
    const revision = new URL(p.url()).pathname;
    const publishRevision = revision.replace('/preview', '/publish');
    const old = await review(p);
    assert.notEqual(old, updated);
    assert.equal(await post(p, publishRevision, approved), 409);
    assert.equal(await post(p, publishRevision, { mcpReviewNonce: old }), 400);
    await edit.goto(origin + revision.replace('/preview', '/edit'));
    await save(edit, 'Найдите слова из фразы «Ӕз дзурын иронау».');
    assert.equal(await post(p, publishRevision, { ...approved, mcpReviewNonce: old }), 409);
    await p.goto(origin + revision);
    assert.notEqual(await review(p), old);
    await approve(p);
    assert.match(await p.locator('.editor-status').innerText(), /версия 2/);

    await p.goto(translation.previewUrl, { waitUntil: 'networkidle' });
    await review(p);
    await p.locator('.mcp-review summary').press('Enter');
    assert.equal(await p.locator('.mcp-review strong').innerText(), phrase.ossetianAnswer);
    await sizes(p);
    await approve(p);
    await p.goto(origin + '/editor/mcp');
    await submit(p, 'form[action="/editor/mcp/revoke"] button');
    await rpc(key, 'tools/list', {}, legacy, 401);
    assert.equal(await p.locator(issue).count(), 1);
    assert.deepEqual(errors, []);
    console.log('Повторная проверка изменённой версии, публикация обоих типов, отзыв ключа и экраны 320/390/1280: OK.');
}

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined });
    try { await run(browser); } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
