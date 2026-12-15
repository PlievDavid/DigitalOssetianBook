// Run against the local app (AVATAR_TEST_URL). No accounts, writes or external artwork.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.AVATAR_TEST_URL;
assert(base && ["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Set AVATAR_TEST_URL to a local app.");

// Compare in rendered coordinates: child/adult head transforms must move all its layers together.
function inspect({ Hair, Accessory, portrait, emotion }) {
  const svg = document.documentElement;
  if (svg.localName !== "svg") throw new Error("Missing avatar SVG");
  const layer = name => svg.querySelector('[data-avatar-layer="' + name + '"]');
  const fringe = layer("hair-front").querySelector("path");
  function check(condition, message) {
    if (!condition) throw new Error(message);
  }
  function project(source, target) {
    return target.getScreenCTM().inverse().multiply(source.getScreenCTM());
  }
  function trace(path, target, test) {
    const matrix = project(path, target);
    const length = path.getTotalLength();
    for (let distance = 0; distance <= length; distance++)
      test(path.getPointAtLength(distance).matrixTransform(matrix));
  }
  if (portrait) {
    const { x, y, width, height } = svg.viewBox.baseVal;
    trace(fringe, svg, point => {
      const radius = Math.hypot(point.x - x - width / 2, point.y - y - height / 2);
      check(radius <= width / 2 + 0.5, "Circular portrait crops hair");
    });
    return;
  }
  // Front and back of the head share a chin pivot with the neck and thinking hand.
  for (const part of ["head", "head-back"]) {
    const chin = new DOMPoint(160, 206).matrixTransform(project(layer(part), layer("body")));
    check(Math.hypot(chin.x - 160, chin.y - 206) < 0.1, "Head has drifted away from neck");
  }
  if (Hair === "bob") {
    const back = layer("hair-back").querySelector("path");
    const ears = layer("ears");
    for (const x of [106, 214]) {
      check(back.isPointInFill(new DOMPoint(x, 184).matrixTransform(project(ears, back))), "Missing side of bob");
      check(!fringe.isPointInFill(new DOMPoint(x, 158).matrixTransform(project(ears, fringe))), "Fringe covers earlobe");
    }
  }
  const inFrontOf = (front, back) =>
    layer(back).compareDocumentPosition(layer(front)) & Node.DOCUMENT_POSITION_FOLLOWING;
  if (Hair === "long") check(inFrontOf("arms-back", "hair-back"), "Hair highlights drawn on sleeves");
  if (Accessory === "scarf")
    check(inFrontOf("scarf", "torso") && inFrontOf("arms-front", "scarf"), "Scarf overlaps the folded forearm");
  const details = layer("age-details")?.querySelectorAll("circle, path") ?? [];
  const mouth = layer("mouth").firstElementChild;
  for (const detail of details)
    trace(detail, mouth, point => check(!mouth.isPointInFill(point) && !mouth.isPointInStroke(point), "Face details cross the mouth"));
  if (emotion === "Happy") return;
  const eyes = layer("eyes").querySelectorAll('[data-eye="sclera"]');
  check(eyes.length === 2, "Two eye openings expected");
  eyes.forEach((eye, index) => {
    const iris = eye.parentNode.querySelector('[data-eye="iris"]');
    const pupil = eye.parentNode.querySelector('[data-eye="pupil"]');
    const center = new DOMPoint(pupil.cx.baseVal.value, pupil.cy.baseVal.value);
    const anchor = (index ? 189 : 131) + (emotion === "Thinking" ? 2 : 0);
    check(eye.isPointInFill(center) && center.x === anchor && center.y === (emotion === "Sad" ? 139 : 134),
      "Pupils must point in the same direction");
    check(iris.cx.baseVal.value === center.x && iris.cy.baseVal.value === center.y &&
      iris.r.baseVal.value > pupil.r.baseVal.value + 2, "Keep a visible iris around each pupil");
    const box = eye.getBBox();
    check(box.height < box.width * .82 && box.y + box.height <= center.y + iris.r.baseVal.value + .3,
      "A startled expression must not leave a ring of white under the iris");
    trace(eye, fringe, point => check(!fringe.isPointInFill(point), "Fringe covers eye"));
  });
  if (!["glasses", "roundglasses"].includes(Accessory)) return;

  const lenses = layer("glasses").querySelectorAll(Accessory === "glasses" ? "rect" : "circle");
  check(eyes.length === 2 && lenses.length === 2, "Two eyes and two matching lenses expected");
  const brows = layer("brows").querySelector("path");
  eyes.forEach((eye, index) => {
    const lens = lenses[index];
    trace(eye, lens, point => check(lens.isPointInFill(point) && !lens.isPointInStroke(point), "Frame cuts through eye"));
    trace(brows, lens, point => check(!lens.isPointInFill(point) && !lens.isPointInStroke(point), "Brow inside lens"));
    for (const detail of details)
      trace(detail, lens, point => check(!lens.isPointInFill(point) && !lens.isPointInStroke(point), "Face details inside lens"));
  });
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, headless: true }
    : { channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    const hair = ["short", "waves", "curls", "long", "bob", "ponytail"];
    const tops = ["hoodie", "jacket", "knit", "shirt", "sweatshirt", "tee"];
    const looks = [];
    for (const Gender of ["neutral", "female", "male"])
      for (const Age of ["classic", "child", "adult", "senior"]) looks.push({ Gender, Age });
    // Rotate the 12 looks through each accessory and pose rather than multiplying every option.
    const cases = [];
    for (const [i, Hair] of hair.entries()) {
      for (const [j, Accessory] of ["glasses", "roundglasses"].entries())
        for (const [k, emotion] of ["Sad", "Surprised", "Thinking"].entries())
          cases.push({ ...looks[(2 * i + j + 4 * k) % looks.length], Hair, Accessory, emotion,
            Face: ["oval", "angular", "round"][(i + k) % 3], Eyes: "round", Brows: "bold", Top: tops[i] });
      cases.push({ ...looks[2 * i], Hair: "long", Top: tops[i], Accessory: "earrings", emotion: "Happy" });
      cases.push({ ...looks[2 * i + 1], Hair: "bob", Top: tops[i], Accessory: "scarf", emotion: "Thinking" });
    }
    for (const look of looks) {
      for (const Hair of ["curls", "waves"]) cases.push({ ...look, Hair, portrait: true });
      for (const Eyes of ["almond", "round", "relaxed"])
        cases.push({ ...look, Hair: "waves", Eyes, emotion: "Neutral" });
    }
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
      for (const options of cases) {
        const url = new URL("/avatars/render", base);
        url.search = new URLSearchParams(options);
        const response = await page.goto(url.href);
        assert(response.ok(), "SVG request failed: " + url.search);
        try { await page.evaluate(inspect, options); }
        catch (error) { throw new Error(width + "px " + url.search + ": " + error.message); }
      }
    }
    console.log("Avatar layer combinations passed: " + cases.length + " each at 320px and 1440px.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
