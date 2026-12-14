// Read-only Playwright regression for the public scene renderer. No database or accounts needed.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.AVATAR_TEST_URL;
assert(base && ["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Set AVATAR_TEST_URL to the local preview.");
const url = (Background, idle = false) => base + "/avatars/render?" + new URLSearchParams({ Background, sceneOnly: true, idle });

// Measure the painted disc through an actual <img>. SVG bounding boxes alone miss stretching by
// the parent and occlusion by the selection checkmark on the smallest background thumbnails.
async function measure(page, image, fill) {
  const png = (await image.screenshot()).toString("base64");
  return page.evaluate(async ({ png, fill }) => {
    const photo = new Image();
    photo.src = "data:image/png;base64," + png;
    await photo.decode();
    const canvas = document.createElement("canvas");
    canvas.width = photo.width;
    canvas.height = photo.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(photo, 0, 0);
    const pixels = ctx.getImageData(0, 0, photo.width, photo.height).data;
    const rgb = fill.slice(1).match(/../g).map(pair => parseInt(pair, 16));
    let minX = photo.width, maxX = -1, minY = photo.height, maxY = -1, count = 0;
    for (let y = 0; y < photo.height * .36; y++) {
      for (let x = 0; x < photo.width; x++) {
        const offset = (y * photo.width + x) * 4;
        if (!rgb.every((v, i) => Math.abs(v - pixels[offset + i]) <= 2)) continue;
        count++;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
    const w = maxX - minX + 1, h = maxY - minY + 1;
    return { w, h, area: count / (w * h), clear: minY > 0 && minX > 0 && maxX < photo.width - 1 };
  }, { png, fill });
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, headless: true }
    : { channel: "msedge", headless: true });
  const page = await browser.newPage({ deviceScaleFactor: 2, reducedMotion: "no-preference" });
  const scene = await browser.newPage({ viewport: { width: 343, height: 219 } });
  let discs = 0;
  try {
    for (const bg of ["mountains", "lake", "forest", "sunset", "snow", "plain", "sage", "sky", "sand"]) {
      const still = await page.request.get(url(bg));
      assert(still.ok(), bg);
      const svg = await still.text();
      assert(!svg.includes("<style") && !svg.includes("data-avatar-weather"), "Static scene: " + bg);
      if (["plain", "sage", "sky", "sand"].includes(bg)) {
        assert.equal(await (await page.request.get(url(bg, true))).text(), svg, "No idle effects: " + bg);
        continue;
      }

      await scene.emulateMedia({ reducedMotion: "no-preference" });
      await scene.goto(url(bg, true));
      const motion = await scene.evaluate(() => {
        const animations = document.getAnimations();
        const kind = document.querySelector("[data-avatar-weather]")?.dataset.avatarWeather;
        if (animations.length !== 1) throw Error("Expected one moving detail, got " + animations.length);
        const [animation] = animations;
        animation.pause();
        const detail = animation.effect.target;
        const sun = document.querySelector("[data-avatar-sun]");
        const frame = time => {
          animation.currentTime = time;
          const box = detail.getBoundingClientRect();
          const style = getComputedStyle(detail);
          return { alpha: +(kind === "water" ? style.strokeOpacity : style.opacity),
            weight: parseFloat(style.strokeWidth), x: box.x, y: box.y,
            side: box.right < innerWidth / 4 || box.left > innerWidth * .75,
            sun: sun?.getBoundingClientRect().toJSON() };
        };
        return { kind, frames: [0, 5200, 9600, 16000, 35000].map(frame),
          fill: sun?.getAttribute("fill") };
      });
      const [start, a, b, end, pause] = motion.frames;
      assert.equal(motion.kind, bg === "lake" ? "water" : "sky");
      assert(a.alpha > start.alpha && end.alpha === start.alpha, "Fades in and out: " + bg);
      assert.deepEqual(pause, end, "Long still pause: " + bg);
      if (bg === "lake") {
        assert(a.weight > start.weight && b.weight === start.weight, "The reflection catches light");
        assert.deepEqual(end, start, "Water returns to rest");
      } else {
        assert(a.x !== b.x && Math.abs(a.x - b.x) < 10, "Gentle drift: " + bg);
      }
      assert(motion.frames.every(f => f.side && (bg === "lake" ? f.y > 110 : f.y < 55)), "Outside the face: " + bg);
      for (const f of motion.frames) assert.deepEqual(f.sun, start.sun, "Sun stays still: " + bg);
      await scene.emulateMedia({ reducedMotion: "reduce" });
      assert(await scene.evaluate(() => document.getAnimations().length === 0), "Reduced motion: " + bg);
      if (bg === "mountains") continue;
      assert(motion.fill, "Missing sun: " + bg);

      // Actual editor sizes on 320/390/1440 screens, a portrait, a panorama and two chosen tiles.
      for (const [width, height] of [[288, 174], [343, 219], [581, 535], [320, 520], [720, 150], [160, 100], [72, 45]]) {
        const tile = width <= 160;
        await page.setViewportSize({ width: tile ? 320 : 820, height: 610 });
        const content = tile
          ? '<div data-group="Background"><label class="avatar-choice" style="width:' + width + 'px"><input type="radio" checked><img class="avatar-scene-thumbnail" src="' + url(bg) + '"></label></div>'
          : '<div class="avatar-preview" style="width:' + width + 'px;height:' + height + 'px"><img class="avatar-preview-scene" src="' + url(bg) + '"></div>';
        await page.setContent('<link rel="stylesheet" href="' + base + '/css/avatar.css"><main style="--theme-green:#153a2f">' + content + '</main>');
        const { w, h, area, clear } = await measure(page, page.locator("img"), motion.fill);
        assert(w > 8 && Math.abs(w - h) <= 2 && area > .69 && area < .89 && clear,
          bg + " " + width + "x" + height + ": visible sun " + w + "x" + h + ", fill " + area);
        discs++;
      }
    }
    console.log("Avatar backdrop: " + discs + " round suns, four drifting clouds, one reflection and four plain/static options.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
