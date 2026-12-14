// Uses the real local registration, editor, save and profile endpoints. Requires a disposable DB.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const base = process.env.AVATAR_TEST_URL;
assert(base && ["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Use a local AVATAR_TEST_URL.");

const recommendations = {
  male: { Hair: ["crop", "short", "waves"], Top: ["cherkeska", "shirt", "jacket"] },
  female: { Hair: ["braid", "long", "bob"], Top: ["dress", "sweatshirt", "knit"] }
};

async function order(page, gender) {
  const keys = {};
  for (const [property, first] of Object.entries(recommendations[gender])) {
    const ids = await page.locator('[data-group="' + property + '"] input').evaluateAll(inputs => inputs.map(i => i.value));
    assert.deepEqual(ids.slice(0, first.length), first, "Recommendations follow DOM order: " + property);
    assert.equal(new Set(ids).size, ids.length, "No duplicated controls");
    keys[property] = ids.sort();
  }
  return keys;
}

async function checkSource(page, selector, expected) {
  const src = await page.locator(selector).getAttribute("src");
  const params = new URL(src, base).searchParams;
  for (const [key, value] of Object.entries(expected)) assert.equal(params.get(key), value, selector + ": " + key);
  await page.locator(selector).evaluate(img => img.decode());
}

function checkLayers({ Top, Hair }) {
  const layer = name => document.querySelector('[data-avatar-layer="' + name + '"]');
  const hair = layer("hair-front").querySelector('[data-hair="' + Hair + '"] > path');
  const torso = layer("torso");
  const outfit = torso.querySelector('[data-outfit="' + Top + '"]');
  const cuffs = layer("arms-front").querySelectorAll('[data-bone="elbow"] > [data-cuff="' + Top + '"]');
  const fingers = layer("arms-front").querySelectorAll('[data-bone="hand"] [data-finger]');
  if (!hair || !outfit || cuffs.length !== 2 || fingers.length !== 10) return false;
  if (Hair === "braid" && !layer("head-back").querySelector('[data-hair="braid"]')) return false;
  for (let x = 119; x <= 201; x += 2)
    for (let y = 113; y <= 149; y += 2)
      if (hair.isPointInFill(new DOMPoint(x, y))) return false;
  const animations = document.getAnimations();
  if (!animations.length) return false;
  for (const time of [0, 360, 800, 1200, 1700]) {
    animations.forEach(a => { a.pause(); a.currentTime = time; });
    for (const cuff of cuffs) {
      // The wrist rotates, but its pivot must stay under its cuff.
      const wrist = cuff.parentElement.querySelector('[data-bone="wrist"]');
      const pivot = new DOMPoint().matrixTransform(cuff.getCTM().inverse().multiply(wrist.getCTM()));
      if (![...cuff.querySelectorAll("path")].some(path => path.isPointInFill(pivot))) return false;
    }
  }
  return true;
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, headless: true }
    : { channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    const svg = await browser.newPage({ reducedMotion: "no-preference" });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const section = name => page.locator('[data-avatar-section="' + name + '"]').click();
    const choose = id => page.locator('label[for="avatar-' + id + '"]').click();
    const state = p => p.locator("[data-avatar-property]:checked").evaluateAll(inputs =>
      Object.fromEntries(inputs.map(input => [input.dataset.avatarProperty, input.value])));
    await page.goto(base + "/account/register");
    await page.fill("#PublicName", "Проверка образа");
    await page.fill("#Email", "avatar-" + crypto.randomUUID() + "@example.invalid");
    const password = crypto.randomBytes(18).toString("base64url");
    await page.fill("#Password", password);
    await page.fill("#ConfirmPassword", password);
    await Promise.all([page.waitForURL("**/profile/avatar?onboarding=true"),
      page.getByRole("button", { name: "Зарегистрироваться", exact: true }).click()]);
    assert.equal((await state(page)).Hair, "waves");
    assert.equal((await state(page)).Top, "sweatshirt");

    for (const [width, gender, Hair, Top, Background, Skin, Face, TopColor] of [
      [320, "male", "crop", "cherkeska", "mountains", "golden", "angular", "forest"],
      [390, "female", "braid", "dress", "lake", "warm", "oval", "berry"],
      [1440, "male", "braid", "dress", "snow", "deep", "round", "blue"]
    ]) {
      const viewport = { width, height: width < 400 ? 780 : 1000 };
      await page.setViewportSize(viewport);
      await svg.setViewportSize(viewport);
      await choose("Gender-" + gender);
      await choose("Age-adult");
      const available = await order(page, gender);
      await section("face");
      await choose("Face-" + Face);
      await choose("Skin-" + Skin);
      for (const [group, panel, selected] of [["Hair", "hair", Hair], ["Top", "clothes", Top]]) {
        await section(panel);
        const first = recommendations[gender][group][0];
        await page.locator("#avatar-" + group + "-" + first).focus();
        await page.keyboard.press("ArrowRight");
        assert.equal((await state(page))[group], recommendations[gender][group][1], "Arrow follows visible order");
        await choose(group + "-" + selected);
        assert(await page.locator('[data-group="' + group + '"] label').evaluateAll(labels =>
          document.documentElement.scrollWidth <= innerWidth && labels.every(label => label.scrollWidth <= label.clientWidth + 1)),
          "No overflow at " + width + "px: " + group);
      }
      await choose("TopColor-" + TopColor);
      await section("background");
      await choose("Background-" + Background);
      const before = await state(page);
      const Gender = gender === "male" ? "female" : "male";
      await section("look");
      await choose("Gender-" + Gender);
      const expected = { ...before, Gender };
      assert.deepEqual(await state(page), expected, "Switching recommendations cannot reset a choice");
      assert.deepEqual(await order(page, Gender), available, "No filtered styles");
      await checkSource(page, "#avatar-preview-image", { ...expected, Background: "plain" });
      await checkSource(page, ".avatar-preview-scene", { Background });
      await svg.goto(base + "/avatars/render?" + new URLSearchParams({ ...expected, emotion: "Wave", animate: "true" }));
      assert(await svg.evaluate(checkLayers, { Top, Hair }), "Hair, outfit, hands and moving cuffs at " + width + "px");
      const onboarding = page.url().includes("onboarding=true");
      await Promise.all([page.waitForURL(base + (onboarding ? "/" : "/profile")),
        page.locator('#avatar-form button[type="submit"]').click()]);
      if (onboarding) await page.goto(base + "/profile");
      for (const selector of [".profile-portrait img", ".header-actions .profile-avatar img"])
        await checkSource(page, selector, expected);
      await page.goto(base + "/profile/avatar");
      assert.deepEqual(await state(page), expected, "Reopening an avatar restores all choices");
      const plain = await browser.newPage({ javaScriptEnabled: false, storageState: await page.context().storageState() });
      await plain.goto(base + "/profile/avatar");
      assert.deepEqual(await state(plain), expected, "Server selection without JS");
      assert.deepEqual(await order(plain, Gender), available, "Server order without JS");
      await plain.close();
    }
    assert.deepEqual(errors, []);
    console.log("Avatar wardrobe passed: 320/390/1440px, both recommendation orders, animated cuffs, three saves and reopens (with and without JS).");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
