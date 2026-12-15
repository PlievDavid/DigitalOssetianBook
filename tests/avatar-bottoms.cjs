// Run with Playwright, CHROMIUM_PATH and AVATAR_TEST_URL pointing at a disposable local DB.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const { chromium } = require("playwright");
const base = process.env.AVATAR_TEST_URL;
assert(base && ["127.0.0.1", "localhost"].includes(new URL(base).hostname));
const names = ["chinos", "jeans", "joggers", "cargo"];

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, headless: true }
    : { channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: "reduce", hasTouch: true });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const section = name => page.locator('[data-avatar-section="' + name + '"]').click();
    const choose = id => page.locator('label[for="avatar-' + id + '"]').tap();
    const selected = () => page.locator('[data-avatar-property="Bottom"]:checked').inputValue();
    const bottoms = page.locator('[data-group="Bottom"]');
    const choices = bottoms.locator(".avatar-choices");
    const note = bottoms.locator(".avatar-bottom-note");
    const preview = page.locator("#avatar-preview-image");
    const render = async query => {
      const response = await page.request.get(base + "/avatars/render?" + query);
      assert(response.ok());
      return response.text();
    };
    fs.mkdirSync(".run-avatar", { recursive: true });
    assert.equal((await page.request.get(base + "/avatars/render?Bottom=unknown")).status(), 400);
    assert.equal(await render("Top=tee"), await render("Top=tee&Bottom=chinos"), "Old URLs keep the same trousers");
    for (const [gender, costume] of [["male", "cherkeska"], ["female", "dress"]]) {
      for (const age of ["classic", "child", "adult", "senior"]) {
        const look = "Gender=" + gender + "&Age=" + age;
        const variants = await Promise.all(names.map(name => render(look + "&Top=shirt&Bottom=" + name)));
        assert.equal(new Set(variants).size, names.length);
        const formal = await Promise.all(names.map(name => render(look + "&Top=" + costume + "&Bottom=" + name)));
        assert.equal(new Set(formal).size, 1, "Casual trousers do not appear in a traditional outfit");
      }
    }
    await page.goto(base + "/account/register");
    await page.fill("#PublicName", "Проверка гардероба");
    await page.fill("#Email", "avatar-" + crypto.randomUUID() + "@example.invalid");
    const password = crypto.randomBytes(18).toString("base64url");
    await page.fill("#Password", password);
    await page.fill("#ConfirmPassword", password);
    await Promise.all([page.waitForURL("**/profile/avatar?onboarding=true"),
      page.getByRole("button", { name: "Зарегистрироваться", exact: true }).click()]);
    assert.equal(await selected(), "chinos");
    await choose("Gender-male");
    await section("clothes");
    const tiles = choices.locator("img");
    assert.equal(await tiles.count(), 4);
    await choices.scrollIntoViewIfNeeded();
    await tiles.evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
    const swatches = await tiles.evaluateAll(imgs => imgs.map(img => img.src));
    assert.equal(new Set(swatches).size, 4);
    for (const url of swatches) {
      assert(url.startsWith("data:image/svg+xml;base64,"));
      const markup = Buffer.from(url.split(",")[1], "base64").toString("utf8");
      assert(!/data-avatar-background|data-avatar-layer="head"|data-foot=/.test(markup));
    }
    await page.locator("#avatar-Bottom-chinos").focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await selected(), "jeans");
    for (const [i, width] of [320, 390, 768, 1440].entries()) {
      await page.setViewportSize({ width, height: 900 });
      await choose("Bottom-" + names[i]);
      assert.equal(await selected(), names[i]);
      assert.equal(new URL(await preview.getAttribute("src"), base).searchParams.get("Bottom"), names[i]);
      await preview.evaluate(img => img.decode());
      assert(await choices.evaluate(el => document.documentElement.scrollWidth <= innerWidth &&
        [...el.children].every(label => label.clientWidth >= 44 && label.clientHeight >= 44 &&
          label.scrollWidth <= label.clientWidth + 1)), "Tap size or overflow at " + width);
      await bottoms.screenshot({ path: ".run-avatar/bottoms-" + width + ".png" });
    }
    await choose("Top-cherkeska");
    assert(await choices.isHidden() && await note.isVisible());
    assert.equal(await selected(), "cargo");
    await section("look");
    await choose("Gender-female");
    await section("clothes");
    assert(await page.locator("#avatar-Top-dress").isChecked());
    assert(await choices.isHidden() && await note.isVisible());
    await Promise.all([page.waitForURL(base + "/"), page.locator('#avatar-form button[type="submit"]').click()]);
    await page.goto(base + "/profile/avatar");
    await section("clothes");
    assert.equal(await selected(), "cargo", "A full outfit preserves the selected pair in PostgreSQL");
    assert(await choices.isHidden());
    await choose("Top-shirt");
    assert(await choices.isVisible() && await note.isHidden());
    assert.equal(await selected(), "cargo");
    await choose("Bottom-joggers");
    await Promise.all([page.waitForURL(base + "/profile"), page.locator('#avatar-form button[type="submit"]').click()]);
    const plain = await browser.newPage({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    await plain.goto(base + "/profile/avatar");
    assert(await plain.locator("#avatar-Bottom-joggers").isChecked(), "Restored on a new visit without JavaScript");
    await plain.locator('label[for="avatar-Bottom-jeans"]').click();
    await Promise.all([plain.waitForURL(base + "/profile"), plain.locator('#avatar-form button[type="submit"]').click()]);
    await page.goto(base + "/profile/avatar");
    assert.equal(await selected(), "jeans");
    assert.deepEqual(errors, []);
    console.log("Avatar bottoms passed: four styles, 2 × 4 looks, keyboard, touch, 4 widths, traditional outfits, 3 saves with and without JS.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
