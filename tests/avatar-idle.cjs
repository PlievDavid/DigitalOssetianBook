// Seek the actual independent idle phases in Chromium. No credentials, writes or app hooks.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.AVATAR_TEST_URL;
assert(base && ["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Use a local AVATAR_TEST_URL.");

function inspect() {
  const svg = document.documentElement;
  const body = svg.querySelector('[data-avatar-layer="body"]');
  const layer = name => svg.querySelector('[data-avatar-layer="' + name + '"]');
  const point = (element, x = 0, y = 0) => new DOMPoint(x, y).matrixTransform(body.getCTM().inverse().multiply(element.getCTM()));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const animations = document.getAnimations();
  animations.forEach(a => a.pause());
  function at(ms) {
    animations.forEach(a => { a.currentTime = ms; });
    const bone = (name, part) => layer(name).querySelector('[data-side="right"] [data-bone="' + part + '"]');
    const head = point(layer("head"), 160, 206);
    const shoulder = point(bone("arms-back", "shoulder"));
    const elbow = point(bone("arms-front", "elbow"));
    const wrist = point(bone("arms-front", "wrist"));
    return {
      chest: point(layer("torso"), 160, 220), hip: point(layer("torso"), 160, 337),
      shoe: point(layer("pelvis"), 128, 490), head, shoulder,
      mismatch: Math.max(dist(head, point(layer("head-back"), 160, 206)), dist(elbow, point(bone("arms-back", "shoulder"), 0, 46)),
        Math.abs(dist(elbow, shoulder) - 46), Math.abs(dist(wrist, elbow) - 46)),
      eye: svg.querySelector(".blink").getBoundingClientRect().height,
      mouth: layer("mouth").getBoundingClientRect().width
    };
  }
  const first = at(0), peak = at(2040), end = at(9600);
  const delta = name => first[name].y - peak[name].y;
  return { chest: delta("chest"), head: delta("head"), shoulder: delta("shoulder"),
    mismatch: Math.max(dist(first.shoe, peak.shoe), dist(first.hip, peak.hip), dist(first.chest, end.chest), peak.mismatch),
    blink: at(4440).eye / first.eye, awake: at(4700).eye / first.eye, smile: at(9500).mouth / first.mouth };
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, headless: true }
    : { channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    for (const params of ["", "portrait=true&idle=true", "emotion=Happy&idle=true", "emotion=Talking&idle=true", "animate=true&idle=true"]) {
      const svg = await (await page.request.get(base + "/avatars/render?" + params)).text();
      assert(!svg.includes("soft-blink"), "Idle must not leak into portraits, gestures or static images");
    }
    let count = 0;
    for (const Gender of ["neutral", "male", "female"]) {
      for (const Age of ["classic", "child", "adult", "senior"]) {
        const params = new URLSearchParams({ Gender, Age, Top: Age === "adult" ? "tee" : Age === "senior" ? "jacket" : "hoodie", Hair: "long", Accessory: "roundglasses", idle: true });
        await page.goto(base + "/avatars/render?" + params);
        const r = await page.evaluate(inspect);
        assert(r.mismatch < .01 && r.chest > 2 && r.chest < 4 && r.head > 2 && r.head < r.chest &&
          r.shoulder > r.head && r.shoulder < r.chest, "Idle anchors " + params + ": " + JSON.stringify(r));
        assert(r.blink < .2 && r.awake > .95 && r.smile > 1.07, "Idle face: " + JSON.stringify(r));
        count++;
      }
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert(await page.evaluate(() => document.getAnimations().length === 0), "Reduced motion also applies inside SVG");
    await page.goto(base + "/avatars/render?emotion=Talking&animate=true");
    assert(await page.evaluate(() => !document.getAnimations().length &&
      getComputedStyle(document.querySelector(".syllable")).opacity === "0"), "No talking motion under reduced motion");
    console.log("Avatar idle passed: " + count + " looks, static defaults, reduced motion.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
