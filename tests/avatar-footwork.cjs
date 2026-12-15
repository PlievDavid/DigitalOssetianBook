// Sample the rendered SVG (not a copy of the motion curves), including in-between poses.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.AVATAR_TEST_URL;
assert(base && ["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Use a local AVATAR_TEST_URL.");

function measure({ emotion, Top, idle }) {
  const svg = document.documentElement;
  const layer = name => svg.querySelector('[data-avatar-layer="' + name + '"]');
  const bone = name => svg.querySelector('[data-bone="' + name + '"]');
  const hem = svg.querySelector('[data-outfit="' + Top + '"] > path');
  if (["dress", "cherkeska"].includes(Top) && !hem) throw new Error("Missing " + Top);
  const shoe = svg.querySelector("#shoe path");
  if (shoe.getAttribute("fill") !== (hem ? "#493b35" : "#fafaf3")) throw new Error("Footwear mismatch: " + Top);
  const shadow = svg.querySelector('ellipse[cy="495"]');
  const motions = document.getAnimations();
  motions.forEach(a => { a.pause(); a.currentTime = 0; });
  const duration = motions.find(a => a.animationName === "heel").effect.getTiming().duration;
  // Freeze the reference transform: translating the whole figure would otherwise conceal sliding.
  const inverse = layer("body").getCTM().inverse();
  const pt = (el, x = 0, y = 0) => new DOMPoint(x, y).matrixTransform(inverse.multiply(el.getCTM()));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const ground = pt(shadow, 160, 495);
  const legs = ["left", "right"].map(side => ({
    side, foot: svg.querySelector('[data-foot="' + side + '"]'),
    thigh: bone("thigh-" + side), shin: bone("shin-" + side),
    x: side === "left" ? 126 : 176, toe: side === "left" ? 104 : 198
  }));
  const r = { slide: 0, seam: 0, ankle: 0, lift: 0, knee: 0, shift: 0, rest: 0, covered: false };
  const free = emotion === "Happy" ? "left" : "right";
  const steps = Math.ceil(duration * (idle ? 12 : 60) / 1000);
  for (let frame = 0; frame <= steps; frame++) {
    const ms = frame * duration / steps;
    motions.forEach(a => { a.currentTime = ms; });
    const waist = pt(bone("waist"), 160, 337);
    r.seam = Math.max(r.seam, dist(waist, pt(bone("spine"))), dist(waist, pt(layer("torso"), 160, 337)));
    r.slide = Math.max(r.slide, dist(ground, pt(shadow, 160, 495)));
    for (const { side, foot, thigh, shin, x, toe } of legs) {
      const tip = pt(foot), heel = pt(foot, -39), knee = pt(shin, x, 410);
      const heelAtRest = { x: toe + (side === "left" ? 39 : -39), y: 494 };
      const bend = dist(knee, { x, y: 410 });
      r.slide = Math.max(r.slide, dist(tip, { x: toe, y: 494 }), Math.abs(dist(tip, heel) - 39),
        side === free ? heel.y - 494 : dist(heel, heelAtRest));
      r.seam = Math.max(r.seam, dist(pt(bone("waist"), x, 371), pt(thigh, x, 371)), dist(knee, pt(thigh, x, 410)));
      r.ankle = Math.max(r.ankle, dist(pt(shin, x, 471), pt(foot, -22, -23)));
      if (hem) {
        const toHem = hem.getCTM().inverse().multiply(foot.getCTM());
        r.covered ||= hem.isPointInFill(new DOMPoint(-4, -5).matrixTransform(toHem));
      }
      if (side === free && 494 - heel.y > r.lift) {
        r.lift = 494 - heel.y;
        r.shift = (waist.x - 160) * (free === "left" ? 1 : -1);
        r.knee = bend;
      }
      if (!frame || frame === steps || (idle && (ms <= 2400 || ms >= 9600)))
        r.rest = Math.max(r.rest, bend, dist(heel, heelAtRest), dist(waist, { x: 160, y: 337 }));
    }
  }
  return r;
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, headless: true }
    : { channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    const render = async params => assert((await page.goto(base + "/avatars/render?" + new URLSearchParams(params))).ok());
    let count = 0;
    for (const [Gender, Age, Top, Bottom] of [["neutral", "classic", "hoodie", "chinos"], ["male", "adult", "tee", "jeans"],
      ["female", "child", "tee", "joggers"], ["female", "senior", "shirt", "cargo"],
      ["female", "child", "dress", "jeans"], ["male", "senior", "cherkeska", "cargo"]]) {
      for (const emotion of ["Wave", "Happy", "Neutral"]) {
        const idle = emotion === "Neutral";
        const params = { Gender, Age, Top, Bottom, emotion, animate: !idle, idle };
        await render(params);
        const r = await page.evaluate(measure, params);
        const clue = JSON.stringify({ params, r });
        assert(r.slide < .01 && r.rest < .01 && !r.covered, "Foot contact, hem or rest: " + clue);
        assert(r.seam < .15 && r.ankle < .5, "Disconnected leg or waist: " + clue);
        assert(idle ? r.lift > 2 && r.lift < 4 && r.shift > 2 && r.shift < 3 && r.knee > 1
          : r.lift > 10 && r.lift < 15 && r.shift > 5 && r.shift < 8 && r.knee > 4, "Weight transfer: " + clue);
        count++;
      }
    }
    for (const params of [{}, { emotion: "Wave" }, { portrait: true, idle: true }, { portrait: true, animate: true, emotion: "Happy" }]) {
      await render(params);
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const params of [{ idle: true }, { emotion: "Wave", animate: true }, { emotion: "Happy", animate: true }]) {
      await render(params);
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    }
    console.log("Avatar footwork passed: " + count + " clips, fixed soles and shadow, joint continuity, static and reduced motion.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
