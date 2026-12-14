// Raster regression checks for opacity and occlusion; no test accounts or database writes.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const base = process.env.AVATAR_TEST_URL;
assert(base && ["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Set AVATAR_TEST_URL to the local preview.");
(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, headless: true }
    : { channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  let checks = 0;
  const check = (ok, message) => { assert(ok, message); checks++; };
  await page.goto(base);
  async function svg(params) {
    const response = await page.request.get(base + "/avatars/render?" + new URLSearchParams(params));
    assert(response.ok());
    return response.text();
  }
  async function occlusion(markup, layers, points, alternateBackground = null) {
    return page.evaluate(async ({ markup, layers, points, alternateBackground }) => {
      const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
      if (doc.querySelector("parsererror")) return false;
      const render = async source => {
        const image = new Image();
        image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source);
        await image.decode();
        const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 520;
        const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0, 320, 520);
        return points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
      };
      const before = await render(markup);
      layers.forEach(layer => doc.querySelectorAll('[data-avatar-layer="' + layer + '"]').forEach(el => el.remove()));
      if (alternateBackground) {
        const background = doc.querySelector('[data-avatar-background="true"]');
        if (!background) throw new Error("Avatar background not found");
        background.setAttribute("fill", alternateBackground);
      }
      const after = await render(new XMLSerializer().serializeToString(doc));
      return JSON.stringify(before) === JSON.stringify(after);
    }, { markup, layers, points, alternateBackground });
  }
  // Render the actual mouth by itself on transparent pixels. A translucent white
  // stroke blended onto skin can be hard to distinguish from the skin on light looks.
  async function mouthInk(markup) {
    return page.evaluate(async markup => {
      const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
      const layer = doc.querySelector('[data-avatar-layer="mouth"]');
      const source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="130 163 60 40">' +
        new XMLSerializer().serializeToString(layer) + "</svg>";
      const image = new Image();
      image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source);
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 180; canvas.height = 120;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let painted = 0, bright = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 24) continue;
        painted++;
        if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 200) bright++;
      }
      return { painted, bright };
    }, markup);
  }
  try {
    check(await svg({ Hair: "bob" }) === await svg({ Hair: "bob", Gender: "neutral", Age: "classic" }), "Old query URLs keep their original defaults.");
    const looks = new Set();
    for (const Gender of ["neutral", "female", "male"]) {
      for (const Age of ["classic", "child", "adult", "senior"]) {
        const markup = await svg({ Gender, Age });
        check(!markup.includes("<style>"), "Catalog entries have no animation timelines.");
        looks.add(markup);
      }
    }
    check(looks.size === 12, "All twelve looks have different artwork.");
    check(!(await svg({ portrait: true, animate: true })).includes("<style>"), "Even an explicit request cannot animate a portrait.");
    // Seek genuine SVG animations instead of taking a timing-sensitive screenshot.
    const reaction = await browser.newPage();
    await reaction.emulateMedia({ reducedMotion: "no-preference" });
    await reaction.goto(base + "/avatars/render?Gender=female&Age=child&Accessory=roundglasses&animate=true");
    const motion = await reaction.evaluate(() => {
      const timeline = document.getAnimations();
      timeline.forEach(animation => animation.pause());
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      // The head now tilts. Check the glasses in the moving face's local coordinate space.
      const face = document.querySelector('[data-avatar-layer="face"]');
      const glasses = document.querySelector('[data-avatar-layer="glasses"]');
      function frame(at) {
        timeline.forEach(animation => { animation.currentTime = at; });
        return [rect(".blink").height, rect('[data-avatar-layer="mouth"]').width,
          rect('[data-avatar-layer="brows"]').top, face.getCTM().toString() === glasses.getCTM().toString()];
      }
      return { initial: frame(0), mid: frame(500), end: frame(1800) };
    });
    check(motion.mid[0] < motion.initial[0] / 4 && motion.mid[1] > motion.initial[1] && motion.mid[2] < motion.initial[2], "Eyelid, smile and brows move in the SVG.");
    check(motion.mid[3] && motion.initial[3] && motion.initial.every((v, i) => v === motion.end[i]), "The glasses stay anchored and the gesture ends in the original pose.");
    await reaction.emulateMedia({ reducedMotion: "reduce" });
    check(await reaction.evaluate(() => document.getAnimations().length === 0), "The SVG itself respects reduced motion.");
    await reaction.close();
    for (const skin of ["light", "warm", "golden", "tan", "brown", "deep"]) {
      for (const emotion of ["Neutral", "Happy", "Talking"]) {
        const { painted, bright } = await mouthInk(await svg({ Skin: skin, emotion }));
        check(painted > 100 && !bright, "No pale stripe on the lips: " + skin + "/" + emotion);
      }
      for (const face of ["oval", "round", "angular"]) {
        const markup = await svg({ Skin: skin, Face: face, Hair: "ponytail", HairColor: "silver" });
        check(await occlusion(markup, ["neck", "ears"], [[160, 201], [113, 140], [204, 140]]), "Ears and neck do not affect pixels inside face: " + skin + "/" + face);
      }
    }
    for (const top of ["tee", "sweatshirt", "hoodie", "shirt", "jacket", "knit"]) {
      for (const emotion of ["Neutral", "Happy", "Surprised"]) {
        const markup = await svg({ Top: top, emotion });
        check(await occlusion(markup, ["arms-back"], [[118, 242], [202, 242]]), "Torso covers shoulder joins: " + top + "/" + emotion);
      }
    }
    const backgroundControl = await svg({ Background: "sky" });
    check(!await occlusion(backgroundControl, [], [[160, 10]], "#fcf5e9"), "Background replacement changes exposed pixels");
    for (const hair of ["short", "waves", "curls", "long", "bob", "ponytail"]) {
      for (const face of ["oval", "round", "angular"]) {
        const markup = await svg({ Hair: hair, Face: face, HairColor: "copper", Background: "sky" });
        check(await occlusion(markup, [], [[210, 112], [210, 108], [110, 112]], "#fcf5e9"), "No background shows through the temples: " + hair + "/" + face);
      }
    }
    const emotions = ["Neutral", "Happy", "Thinking", "Surprised", "Sad", "Supportive"];
    const emotionLabels = { Neutral: "Спокойствие", Happy: "Радость", Thinking: "Задумчивость", Surprised: "Удивление", Sad: "Грусть", Supportive: "Поддержка" };
    const topLabels = { tee: "Футболка", shirt: "Рубашка", hoodie: "Худи" };
    const variants = [];
    for (const top of ["tee", "shirt", "hoodie"]) {
      for (const emotion of emotions) {
        const markup = await svg({ Skin: "golden", Face: "oval", Hair: "ponytail", HairColor: "silver", Eyes: "round", Accessory: "earrings", Top: top, TopColor: "slate", Background: "plain", emotion });
        variants.push({ top, emotion, markup });
      }
    }
    await page.setContent('<html lang="ru"><body style="margin:0;padding:24px;background:#f1f0ec;font-family:Arial"><h1 style="font-size:24px">Лицо и позы после исправлений</h1><main style="display:grid;grid-template-columns:repeat(6,1fr);gap:12px">' +
      variants.map(({ top, emotion, markup }) => '<figure style="margin:0;padding:8px;background:white;border-radius:12px"><img width="210" height="342" src="data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup) + '"/><figcaption style="text-align:center">' + topLabels[top] + ' · ' + emotionLabels[emotion] + '</figcaption></figure>').join("") + '</main></body></html>');
    await page.locator("img").evaluateAll(async images => { await Promise.all(images.map(image => image.decode())); });
    fs.mkdirSync(".run-avatar", { recursive: true });
    await page.screenshot({ path: path.resolve(".run-avatar/avatar-anatomy-sheet.png"), fullPage: true });
    await page.setContent('<html lang="ru"><body style="margin:0;padding:24px;background:#f1f0ec;color:#101b34;font-family:Arial"><h1 style="font-size:24px">Исправленные лицо, рукава и жесты</h1><main style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px">' +
      variants.filter(item => item.top === "tee").map(({ emotion, markup }) => '<figure style="margin:0;padding:8px;background:white;border-radius:12px"><img style="width:100%;height:auto" src="data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup) + '"/><figcaption style="text-align:center">' + emotionLabels[emotion] + '</figcaption></figure>').join("") + '</main></body></html>');
    await page.locator("img").evaluateAll(async images => { await Promise.all(images.map(image => image.decode())); });
    await page.setViewportSize({ width: 1440, height: 480 });
    await page.screenshot({ path: path.resolve(".run-avatar/avatar-emotions-fixed.png"), fullPage: true });
    const hairLabels = { short: "Короткая", waves: "Волнистая", curls: "Кудри", long: "Длинная", bob: "Каре", ponytail: "Хвост" };
    const portraits = [];
    for (const hair of Object.keys(hairLabels)) {
      const markup = await svg({ Hair: hair, Face: "oval", Skin: "golden", Eyes: "round", HairColor: "copper", Top: "tee", TopColor: "slate", Accessory: "roundglasses", Background: "sand", portrait: "true" });
      portraits.push({ hair, markup });
    }
    await page.setViewportSize({ width: 1440, height: 400 });
    await page.setContent('<html lang="ru"><body style="margin:0;padding:24px;background:#f1f0ec;color:#101b34;font-family:Arial"><h1 style="font-size:24px">Исправленные стыки волос у висков</h1><main style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px">' +
      portraits.map(({ hair, markup }) => '<figure style="margin:0;padding:8px;background:white;border-radius:12px"><img style="width:100%;height:auto" src="data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup) + '"/><figcaption style="text-align:center">' + hairLabels[hair] + '</figcaption></figure>').join("") + '</main></body></html>');
    await page.locator("img").evaluateAll(async images => { await Promise.all(images.map(image => image.decode())); });
    await page.screenshot({ path: path.resolve(".run-avatar/avatar-hair-seams-fixed.png"), fullPage: true });
    for (const background of ["mountains", "lake", "forest", "sunset", "snow", "sage", "sky", "sand", "plain"]) {
      const avatar = await svg({ Background: background });
      const avatarPixels = await page.evaluate(async markup => {
        const image = new Image();
        image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup);
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = 320; canvas.height = 520;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        return [[0, 0], [319, 0], [0, 519], [319, 519], [160, 10]]
          .map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3]);
      }, avatar);
      check(avatarPixels.slice(0, 4).every(alpha => alpha === 0), "Avatar has rounded corners: " + background);
      if (background !== "plain") check(avatarPixels[4] === 255, "Avatar background remains opaque: " + background);
      const corners = await page.evaluate(async background => {
        const scene = new Image();
        scene.src = "/avatars/render?" + new URLSearchParams({ Background: background, sceneOnly: true });
        await scene.decode();
        const canvas = document.createElement("canvas");
        canvas.width = 500;
        canvas.height = 330;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(scene, 0, 0, canvas.width, canvas.height);
        return [[0, 0], [499, 0], [0, 329], [499, 329]].map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3]);
      }, background);
      check(corners.every(alpha => alpha === (background === "plain" ? 0 : 255)), "Scene fills all four corners: " + background);
    }
    console.log("Avatar artwork checks passed: " + checks);
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
