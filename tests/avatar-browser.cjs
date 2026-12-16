// Run against a prepared local database. Creates temporary test accounts with runtime-only passwords.
// Requires Playwright and Edge or CHROMIUM_PATH; screenshots go to the ignored .run-avatar directory.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const base = process.env.AVATAR_TEST_URL;
assert(base && ["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Set AVATAR_TEST_URL to the local preview.");

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, headless: true }
    : { channel: "msedge", headless: true });
  const failures = [];
  const first = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await first.newPage();
  page.on("pageerror", error => failures.push(error.message));
  let checks = 0;
  const check = (condition, message) => { assert(condition, message); checks++; };
  const out = path.resolve(".run-avatar");
  fs.mkdirSync(out, { recursive: true });
  async function checkReactions(page, touch = false) {
    await page.evaluate(() => document.fonts.ready);
    const viewport = page.viewportSize();
    const screen = viewport.width + "×" + viewport.height;
    const visible = () => page.evaluate(() => {
      const buttons = [...document.querySelectorAll(".avatar-play")];
      return buttons.length === 4 && document.getElementById("avatar-preview-image").getBoundingClientRect().top >= 0 &&
        buttons.every(button => {
          const r = button.getBoundingClientRect();
          return r.width >= 44 && r.height >= 44 && [r.top + 1, r.bottom - 1].every(y =>
            button.contains(document.elementFromPoint(r.left + r.width / 2, y)));
        });
    });
    check(await visible(), "Avatar and all four reactions fit the first screen at " + screen);
    const scroll = await page.evaluate(() => scrollY);
    for (const [index, emotion] of ["Happy", "Talking", "Surprised", "Sad"].entries()) {
      const button = page.locator(".avatar-play").nth(index);
      if (touch) await button.tap();
      else if (index % 2) await button.press("Enter");
      else await button.click();
      check(await page.locator("#avatar-preview-image").evaluate((img, expected) =>
        img.src.includes("emotion=" + expected) && img.src.includes("animate=true"), emotion),
        "Plays " + emotion + " at " + screen);
      check(await visible() && await page.evaluate(() => scrollY) === scroll, "No jump on " + emotion + " at " + screen);
      check(await button.evaluate(b => b.classList.contains("is-playing") &&
        document.querySelectorAll("#avatar-editor .is-playing").length === 1), "Only the last gesture is active.");
      if (!touch && index % 2) check(await button.evaluate(b => document.activeElement === b), "Keyboard replay keeps focus.");
    }
  }
  async function register(context) {
    const p = await context.newPage();
    await p.goto(base + "/account/register");
    await p.locator("#PublicName").fill("Проверка аватара");
    await p.locator("#Email").fill("avatar-check-" + crypto.randomUUID() + "@example.invalid");
    const password = crypto.randomBytes(18).toString("base64url");
    await p.locator("#Password").fill(password);
    await p.locator("#ConfirmPassword").fill(password);
    await Promise.all([p.waitForURL("**/profile/avatar?onboarding=true"), p.getByRole("button", { name: "Зарегистрироваться", exact: true }).click()]);
    return p;
  }
  try {
    for (const asset of ["/css/theme-green.css", "/css/avatar.css", "/js/nav.js", "/js/avatar.js", "/js/avatar-editor.js", "/images/material-icons/avatar-rounded.svg"]) {
      for (const encoding of ["identity", "gzip", "br"]) {
        const response = await page.request.get(base + asset, { headers: { "Accept-Encoding": encoding } });
        const body = await response.body();
        check(response.ok() && body.length > 100, "Static asset is not empty with " + encoding + ": " + asset);
      }
    }
    const anonymous = await page.request.get(base + "/profile/avatar", { maxRedirects: 0 });
    check(anonymous.status() === 302, "Editor requires authentication.");
    for (const query of ["Hair=unknown", "HairColor=%3Cscript%3E", "Gender=%3Csvg%3E", "Age=42", "emotion=99", "portrait=invalid", "animate=unknown", "idle=unknown"]) {
      const response = await page.request.get(base + "/avatars/render?" + query);
      check(response.status() === 400, "Renderer rejects unknown values: " + query);
    }
    const p = await register(first);
    p.on("pageerror", error => failures.push(error.message));
    check(await p.getByRole("link", { name: "Пропустить →", exact: true }).isVisible(), "Registration is skippable.");
    const choose = id => p.locator('label[for="avatar-' + id + '"]').click();
    const isChosen = id => p.locator("#avatar-" + id).isChecked();
    const preview = p.locator("#avatar-preview-image");
    const gender = p.locator('[data-group="Gender"]');
    check(await p.locator("#avatar-gender-hint").isHidden() && await gender.locator("input").count() === 2 && !(await gender.locator(":checked").count()) && await isChosen("Age-classic"),
      "Unconfigured avatars keep the original drawing until a choice, not a preselected gender.");
    check(await gender.getByRole("radio", { name: "Он", exact: true }).count() === 1 &&
      await gender.getByRole("radio", { name: "Она", exact: true }).count() === 1, "Only the two character choices are editable.");
    await p.getByRole("button", { name: "Одежда", exact: true }).click();
    check(await p.locator(".avatar-wardrobe-hint").isVisible() &&
      !(await p.locator('label[for="avatar-Top-cherkeska"]').isVisible()),
      "An unconfigured avatar explains how to unlock traditional outfits.");
    await p.getByRole("button", { name: "Выбрать пол", exact: true }).click();
    check(await p.evaluate(() => document.activeElement?.id === "avatar-Gender-male"),
      "The wardrobe link opens the required choice with keyboard focus.");
    await p.getByRole("button", { name: "Волосы", exact: true }).click();
    await p.getByRole("button", { name: "Сохранить и продолжить", exact: true }).click();
    check(await gender.getAttribute("aria-invalid") === "true" && await p.locator("#avatar-gender-hint").isVisible() && await p.evaluate(() => document.activeElement?.id === "avatar-Gender-male"),
      "Save reveals and focuses the required radio group even from a hidden section.");
    await p.locator("#avatar-Gender-female").focus();
    await p.keyboard.press("ArrowLeft");
    check(await isChosen("Gender-male") && (await preview.getAttribute("src")).includes("Gender=male"), "Gender selection works with arrow keys.");
    await choose("Gender-female");
    await choose("Age-senior");
    check(await isChosen("Hair-waves") && await isChosen("Top-sweatshirt") && await isChosen("HairColor-chestnut"), "A new look preserves chosen hair and clothes.");
    await p.locator("#avatar-random").click();
    check(await isChosen("Gender-female") && await isChosen("Age-senior"), "Shuffle only changes details.");
    await p.reload();
    await choose("Gender-female");
    await choose("Age-senior");
    const hairButton = p.getByRole("button", { name: "Волосы", exact: true });
    await hairButton.focus(); await p.keyboard.press("Enter");
    check(await p.locator("#avatar-panel-hair").isVisible(), "Category works with keyboard.");
    await p.locator("#avatar-Hair-short").focus(); await p.keyboard.press("ArrowRight");
    check(await p.locator("#avatar-Hair-waves").isChecked(), "Native radio keyboard navigation.");
    await p.locator('label[for="avatar-Hair-bob"]').click();
    await p.locator('label[for="avatar-HairColor-copper"]').click();
    await p.getByRole("button", { name: "Одежда", exact: true }).click();
    const dressCard = p.locator('label[for="avatar-Top-dress"]');
    check(!await p.locator(".avatar-wardrobe-hint").isVisible() &&
      await dressCard.evaluate(card => card === card.parentElement.querySelector("label:not([hidden])") &&
        Math.abs(card.offsetWidth - card.nextElementSibling.offsetWidth) <= 1),
      "The traditional garment comes first without stretching across the grid.");
    const hoodieSwatch = p.locator('[data-avatar-thumbnail="Top"][data-avatar-choice="hoodie"]');
    const outfitUrl = new URL(await hoodieSwatch.getAttribute("src"), base);
    check(outfitUrl.searchParams.get("outfitOnly") === "true" &&
      !["Background", "Hair", "Accessory"].some(key => outfitUrl.searchParams.has(key)),
      "Garment previews are independent of scenery and accessories.");
    const outfitSvg = await (await p.request.get(outfitUrl.href)).text();
    check(outfitSvg.includes('viewBox="75 200 170 166"') && outfitSvg.includes("[data-avatar-background]"),
      "The image endpoint renders a garment crop.");
    await p.locator('label[for="avatar-Top-hoodie"]').click();
    check((await p.locator("#avatar-preview-image").getAttribute("src")).includes("Hair=bob"), "Live preview uses chosen details.");
    await p.getByRole("button", { name: "Фон", exact: true }).click();
    const scene = p.locator(".avatar-preview-scene");
    const figure = p.locator("#avatar-preview-image");
    const figureUrl = (await figure.getAttribute("src")).replace("&idle=true", "");
    const newScenes = ["lake", "forest", "sunset", "snow"];
    for (const background of newScenes) {
      await p.locator(`label[for="avatar-Background-${background}"]`).click();
      check((await scene.getAttribute("src")).includes("Background=" + background), "Live scene uses " + background);
      check((await scene.getAttribute("src")).replace("&idle=true", "") === await p.locator(`label[for="avatar-Background-${background}"] img`).getAttribute("src"), "Scene and tile share the same illustration.");
    }
    check((await figure.getAttribute("src")).replace("&idle=true", "") === figureUrl, "Changing a background doesn't reload the character.");
    check(await p.locator('[data-avatar-property="Bottom"]').count() === 4 &&
      await p.locator('input[name*="Shoes"]').count() === 0, "Four trouser cuts; footwear follows the outfit.");
    await Promise.all([p.waitForURL(base + "/"), p.getByRole("button", { name: "Сохранить и продолжить", exact: true }).click()]);
    await p.goto(base + "/profile");
    check((await p.locator(".profile-portrait img").getAttribute("src")).includes("Hair=bob"), "Avatar persists in profile.");
    check((await p.locator(".profile-portrait img").getAttribute("src")).includes("Background=snow"), "Profile uses the selected background.");
    check((await p.locator(".header-actions .profile-avatar img").getAttribute("src")).includes("Top=hoodie"), "Header uses saved clothing.");
    for (const selector of [".profile-portrait img", ".header-actions .profile-avatar img"]) {
      const src = await p.locator(selector).getAttribute("src");
      check(src.includes("Gender=female") && src.includes("Age=senior") && !src.includes("animate="), "Saved portrait is static and retains the look: " + selector);
    }
    await p.goto(base + "/profile/avatar");
    check(await isChosen("Gender-female") && await isChosen("Age-senior"), "Reload restores gender and age.");
    check(await p.locator("#avatar-Hair-bob").isChecked(), "Reload restores choices from database.");
    check(await p.locator("#avatar-Background-snow").isChecked(), "Reload restores the background.");
    const token = await p.locator('#avatar-form input[name="__RequestVerificationToken"]').inputValue();
    for (const extra of [{}, { "Options.Gender": "neutral" }]) {
      const rejected = await p.request.post(base + "/profile/avatar", {
        form: { __RequestVerificationToken: token, "Options.Hair": "short", ...extra }, maxRedirects: 0
      });
      const html = await rejected.text();
      check(rejected.status() === 200 && await p.evaluate(markup => {
        const doc = new DOMParser().parseFromString(markup, "text/html");
        return doc.querySelector(".validation-summary-errors")?.textContent.includes("Выберите пол аватара");
      }, html), "Save rejects missing and legacy neutral gender with an actionable message.");
    }
    const noCsrf = await p.request.post(base + "/profile/avatar", { form: { "Options.Hair": "long" }, maxRedirects: 0 });
    check(noCsrf.status() === 400, "Saving requires CSRF token.");
    const invalid = await p.request.post(base + "/profile/avatar", {
      form: { __RequestVerificationToken: token, "Options.Gender": "female", "Options.HairColor": "#fff;script", "Options.Hair": "long" }, maxRedirects: 0
    });
    check(invalid.status() === 200 && (await invalid.text()).includes("validation-summary-errors"), "Invalid details return a safe editor with validation.");
    for (const [key, value] of [["Gender", "<svg>"], ["Age", "40"]]) {
      const rejected = await p.request.post(base + "/profile/avatar", {
        form: { __RequestVerificationToken: token, "Options.Gender": "female", ["Options." + key]: value }, maxRedirects: 0
      });
      check(rejected.status() === 200 && (await rejected.text()).includes("validation-summary-errors"), "Reject invalid " + key);
    }
    await p.reload();
    check(await isChosen("Gender-female") && await isChosen("Age-senior"), "Invalid values did not alter saved look.");
    check(await p.locator("#avatar-Hair-bob").isChecked(), "Rejected save does not alter database.");
    await p.getByRole("button", { name: "Волосы", exact: true }).click();
    await p.locator('label[for="avatar-Hair-long"]').click();
    await p.getByRole("link", { name: "Отмена", exact: true }).click();
    await p.goto(base + "/profile/avatar");
    check(await p.locator("#avatar-Hair-bob").isChecked(), "Cancel does not save preview.");
    const second = await browser.newContext();
    const other = await register(second);
    await other.getByRole("link", { name: "Пропустить →", exact: true }).click();
    await other.goto(base + "/profile/avatar");
    check(await other.locator("#avatar-Hair-waves").isChecked(), "Skipping leaves default avatar; accounts are isolated.");
    check(!(await other.locator('[data-group="Gender"] input:checked').count()) && await other.locator("#avatar-Age-classic").isChecked(), "Skipping does not set a gender or an age.");
    const legacy = await browser.newContext({ javaScriptEnabled: false, storageState: await second.storageState() });
    const simple = await legacy.newPage();
    await simple.goto(base + "/profile/avatar");
    check(await simple.evaluate(() => !document.getElementById("avatar-form").checkValidity()), "No-JS form requires a choice.");
    await simple.locator('label[for="avatar-Gender-female"]').click();
    check(await simple.evaluate(() => document.getElementById("avatar-form").checkValidity()), "Age remains optional.");
    await Promise.all([simple.waitForURL("**/profile"), simple.getByRole("button", { name: "Сохранить аватар", exact: true }).click()]);
    await legacy.close();
    await second.close();
    // Capture real, touch-operated editors as well as a desktop view.
    await p.locator("#avatar-panel-look img").evaluateAll(images => Promise.all(images.map(img => img.decode())));
    await preview.evaluate(img => img.decode());
    await p.screenshot({ path: path.join(out, "avatar-look-1440.png") });
    const phone = await browser.newContext({ isMobile: true, hasTouch: true, storageState: await first.storageState() });
    const mobile = await phone.newPage();
    mobile.on("pageerror", error => failures.push(error.message));
    for (const [width, height] of [[320, 568], [390, 844]]) {
      await mobile.setViewportSize({ width, height });
      await mobile.goto(base + "/profile/avatar");
      const look = mobile.locator("#avatar-panel-look");
      const figure = mobile.locator("#avatar-preview-image");
      check(await look.isVisible(), "Look controls are visible on mobile.");
      await checkReactions(mobile, true);
      for (const [gender, age] of [["male", "child"], ["female", "senior"]]) {
        await mobile.locator('label[for="avatar-Gender-' + gender + '"]').tap();
        await mobile.locator('label[for="avatar-Age-' + age + '"]').tap();
        const src = await figure.getAttribute("src");
        check(src.includes("Age=" + age) && src.includes("Gender=" + gender), "Touch updates the preview at " + width);
        await mobile.locator(".avatar-preview").evaluate(el => el.scrollIntoView({ block: "start" }));
        await look.locator("img").evaluateAll(images => Promise.all(images.map(img => img.decode())));
        await figure.evaluate(img => img.decode());
        check(await mobile.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && scrollX === 0), "No sideways scrolling at " + width);
        await mobile.waitForTimeout(350); // Let the browser's native tap highlight fade in the screenshot.
        await mobile.screenshot({ path: path.join(out, "avatar-" + age + "-" + width + ".png") });
      }
      if (width === 320) {
        await mobile.locator(".avatar-categories").evaluate(el => el.scrollIntoView({ block: "start" }));
        await mobile.screenshot({ path: path.join(out, "avatar-choices-320.png") });
      }
      const save = mobile.getByRole("button", { name: "Сохранить аватар", exact: true });
      await save.evaluate(el => el.scrollIntoView({ block: "end", behavior: "instant" }));
      check(await save.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return rect.height >= 44 && [rect.top + 2, rect.bottom - 2].every(y => el.contains(document.elementFromPoint(rect.x + rect.width / 2, y)));
      }), "Mobile navigation does not cover the save action at " + width);
      const wave = mobile.getByRole("button", { name: "Помахать" });
      check(await wave.evaluate(el => el.getBoundingClientRect().height >= 44), "Wave touch target at " + width);
      await mobile.locator(".avatar-preview").evaluate(el => el.scrollIntoView({ block: "start" }));
      await mobile.waitForFunction(() => document.getElementById("avatar-preview-image").src.includes("idle=true"));
      check(await mobile.locator("img[src*='idle=true']:not(#avatar-preview-image):not(.avatar-preview-scene)").count() === 0,
        "Idle only reaches the large preview at " + width);
      await wave.tap();
      check(!(await figure.getAttribute("src")).includes("idle=true") && (await figure.getAttribute("src")).includes("emotion=Wave") &&
        await figure.evaluate(img => img.getBoundingClientRect().top >= 0 && img.getBoundingClientRect().bottom <= innerHeight),
        "The wave is visible at " + width);
      await mobile.getByRole("button", { name: "Оживить: Разговор" }).tap();
      check((await figure.getAttribute("src")).includes("emotion=Talking") && await figure.evaluate(img =>
        img.getBoundingClientRect().top >= 0 && img.getBoundingClientRect().bottom <= innerHeight),
        "A tap brings the speaking avatar back into view at " + width);
      await mobile.locator("#avatar-wink").tap();
      check((await figure.getAttribute("src")).includes("animate=true"), "A tap triggers the wink at " + width);
      await mobile.emulateMedia({ reducedMotion: "reduce" });
      await mobile.locator("#avatar-wink").waitFor({ state: "hidden" });
      check(await wave.isHidden() && await mobile.locator("#avatar-random").isVisible() && await look.isVisible(), "Reduced motion leaves all customization controls available at " + width);
      await mobile.emulateMedia({ reducedMotion: "no-preference" });
      // The compact look panel may no longer scroll beyond the preview. Exercise the longer wardrobe.
      await mobile.getByRole("button", { name: "Одежда", exact: true }).tap();
      await mobile.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      check(await figure.evaluate(img => img.getBoundingClientRect().bottom <= 0), "Preview is outside viewport at " + width);
      await mobile.waitForTimeout(4500);
      check(await mobile.locator("img[src*='idle=true']").count() === 0, "Offscreen preview stays inactive at " + width);
    }
    await phone.close();
    for (const [width, height] of [[1280, 720], [1630, 830]]) {
      await p.setViewportSize({ width, height });
      await p.goto(base + "/profile/avatar");
      await checkReactions(p);
    }
    await p.setViewportSize({ width: 1440, height: 1100 });
    await p.getByRole("button", { name: "Фон", exact: true }).click();
    await p.screenshot({ path: path.join(out, "avatar-desktop.png"), fullPage: true });
    for (const width of [320, 360, 390, 600, 768, 1024, 1280, 1440, 1920]) {
      await p.setViewportSize({ width, height: 1000 });
      check(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "No horizontal overflow at " + width);
      check(await p.getByRole("button", { name: "Сохранить аватар", exact: true }).isVisible(), "Save remains available at " + width);
      check(await scene.evaluate(img => {
        const frame = img.parentElement.getBoundingClientRect();
        const layer = img.getBoundingClientRect();
        return layer.x === frame.x && layer.y === frame.y && layer.width === frame.width && layer.height === frame.height;
      }), "Background covers the preview at " + width);
    }
    await p.setViewportSize({ width: 360, height: 900 });
    await p.screenshot({ path: path.join(out, "avatar-mobile.png"), fullPage: true });
    await p.getByRole("button", { name: "Лицо", exact: true }).click();
    await p.evaluate(() => {
      const elements = [...document.querySelectorAll("body *")];
      const sizes = elements.map(el => parseFloat(getComputedStyle(el).fontSize));
      elements.forEach((el, i) => { if (sizes[i] > 0) el.style.fontSize = sizes[i] * 2 + "px"; });
    });
    check(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "No horizontal overflow with enlarged text.");
    await p.goto(base + "/profile/avatar");
    await p.setViewportSize({ width: 1440, height: 1000 });
    await p.waitForTimeout(1000);
    check(await preview.evaluate(img => img.src.includes("idle=true")) && !await scene.evaluate(img => img.src.includes("idle=true")),
      "Breathing starts in the first second, not the landscape.");
    await p.waitForFunction(() => document.querySelector(".avatar-preview-scene").src.includes("idle=true"));
    check(await scene.evaluate(img => img.src.includes("idle=true")), "The scene wakes later than the visible avatar.");
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.waitForFunction(() => !document.querySelector("img[src*='idle=true']"));
    await p.waitForTimeout(4400);
    check(await p.locator("img[src*='idle=true']").count() === 0, "Reduced motion cancels current and future idle.");
    await p.emulateMedia({ reducedMotion: "no-preference" });
    check(await p.locator(".avatar-emotion-grid").evaluate(grid =>
      grid.children.length === 4 && getComputedStyle(grid).gridTemplateColumns.split(" ").length === 2),
      "Four reaction cards make a two-column grid.");
    const happy = p.locator('[data-avatar-preview-emotion="Happy"]');
    const play = p.getByRole("button", { name: "Оживить: Радость" });
    await play.focus();
    await p.keyboard.press("Enter");
    const reactionUrl = await preview.getAttribute("src");
    check(!(await happy.getAttribute("src")).includes("animate=true"), "The emotion catalog remains static.");
    check(["Hair=bob", "Top=hoodie", "Gender=female", "Age=senior", "emotion=Happy", "animate=true"].every(key => reactionUrl.includes(key)), "A reaction uses the saved appearance and chosen emotion.");
    check(await p.locator('img[src*="animate=true"]').count() === 1, "Only the activated reaction animates.");
    const wave = p.getByRole("button", { name: "Помахать" });
    await wave.focus();
    await p.keyboard.press("Space");
    check((await preview.getAttribute("src")).includes("emotion=Wave"), "Space triggers a full-body greeting.");
    await p.waitForFunction(() => {
      const img = document.querySelector("#avatar-preview-image");
      return img.getAttribute("src").replace("&idle=true", "") === img.dataset.avatarUrl;
    }, null, { timeout: 6000 });
    check((await preview.getAttribute("src")).includes("emotion=Neutral"), "Gesture returns to neutral.");
    const talk = p.getByRole("button", { name: "Оживить: Разговор" });
    await talk.focus();
    await p.keyboard.press("Enter");
    check((await preview.getAttribute("src")).includes("emotion=Talking") &&
      !(await p.locator('[data-avatar-preview-emotion="Talking"]').getAttribute("src")).includes("animate=true"),
      "Talking starts in the large preview only.");
    await p.waitForFunction(() => document.getElementById("avatar-preview-image").src.includes("emotion=Neutral"));
    check(await isChosen("Gender-female") && await isChosen("Age-senior"), "Speech keeps appearance intact.");
    await p.locator("#avatar-wink").click();
    const firstWink = await preview.getAttribute("src");
    await p.locator("#avatar-wink").click();
    check(firstWink.includes("animate=true") && firstWink !== await preview.getAttribute("src"), "A second click replays the wink.");
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.locator("#avatar-wink").waitFor({ state: "hidden" });
    await p.waitForFunction(() => !document.querySelector('img[src*="animate=true"]'));
    check(await p.locator("#avatar-editor .is-playing").count() === 0, "Reduced motion removes active playback state.");
    check(await play.isHidden() && await happy.isVisible(), "Reduced motion removes playback controls but keeps the static reactions.");
    await p.emulateMedia({ reducedMotion: "no-preference" });
    await play.waitFor({ state: "visible" });
    for (const emotion of ["Neutral", "Happy", "Thinking", "Surprised", "Sad", "Supportive", "Wave", "Talking"]) {
      const response = await p.request.get(base + "/avatars/render?emotion=" + emotion);
      check(response.ok() && (await response.text()).includes('<svg xmlns='), "Valid SVG for " + emotion);
    }
    for (const top of ["sweatshirt", "hoodie", "tee", "shirt", "jacket", "knit"]) {
      const response = await p.request.get(base + "/avatars/render?Top=" + top);
      const svg = await response.text();
      check(response.ok() && await p.evaluate(svg => !new DOMParser().parseFromString(svg, "image/svg+xml").querySelector("parsererror"), svg), "Valid clothing SVG: " + top);
    }
    const shirt = await (await p.request.get(base + "/avatars/render?Top=shirt")).text();
    const jacket = await (await p.request.get(base + "/avatars/render?Top=jacket")).text();
    check(shirt !== jacket, "Shirt and jacket have distinct artwork.");
    const plainContext = await browser.newContext({ javaScriptEnabled: false, storageState: await first.storageState() });
    const plain = await plainContext.newPage();
    await plain.goto(base + "/profile/avatar");
    check(await plain.locator("#avatar-panel-clothes").isVisible(), "All categories remain available without JavaScript.");
    check(await plain.locator("#avatar-wave").isHidden() && await plain.locator("#avatar-wink").isHidden() && await plain.locator(".avatar-play").first().isHidden(), "No dead playback controls without JavaScript.");
    await plain.locator('label[for="avatar-Gender-male"]').click();
    await plain.locator('label[for="avatar-Age-adult"]').click();
    await plain.locator('label[for="avatar-Hair-short"]').click();
    await plain.locator('label[for="avatar-Background-forest"]').click();
    await Promise.all([plain.waitForURL("**/profile"), plain.getByRole("button", { name: "Сохранить аватар", exact: true }).click()]);
    check((await plain.locator(".profile-portrait img").getAttribute("src")).includes("Hair=short"), "Plain HTML form saves without JavaScript.");
    await plain.goto(base + "/profile/avatar");
    check((await plain.locator(".avatar-preview-scene").getAttribute("src")).includes("Background=forest"), "Server renders the saved scene without JavaScript.");
    check(await plain.locator("#avatar-Gender-male").isChecked() && await plain.locator("#avatar-Age-adult").isChecked(), "Plain HTML saves the chosen look.");
    await plainContext.close();
    check(failures.length === 0, "No JavaScript exceptions.");
    console.log("Avatar browser checks passed: " + checks);
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
