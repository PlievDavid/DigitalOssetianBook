// Seek the actual SVG keyframes in Chromium; no app or test hooks in the animation.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.AVATAR_TEST_URL;
assert(base && ["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Use a local AVATAR_TEST_URL.");

function measure() {
  const svg = document.querySelector("svg");
  const body = svg.querySelector('[data-avatar-layer="body"]');
  const pelvis = svg.querySelector('[data-avatar-layer="pelvis"]');
  const spine = svg.querySelector('[data-bone="spine"]');
  const face = svg.querySelector('[data-avatar-layer="face"]');
  const motions = document.getAnimations();
  motions.forEach(m => m.pause());
  const duration = Math.max(...motions.map(m => m.effect.getTiming().duration));
  const transform = (element, relative = body) => relative.getCTM().inverse().multiply(element.getCTM());
  const pt = (element, x = 0, y = 0) => new DOMPoint(x, y).matrixTransform(transform(element));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  motions.forEach(m => { m.currentTime = duration / 2; });
  const arms = ["left", "right"].map(side => {
    const layer = name => svg.querySelector('[data-avatar-layer="arms-' + name + '"] [data-side="' + side + '"]');
    const joint = bone => layer("front").querySelector('[data-bone="' + bone + '"]');
    const fingerPaths = [...joint("hand").querySelectorAll('path:not([fill="none"])')].map(path => {
      const samples = [], length = path.getTotalLength();
      for (let i = 0; i < length; i += 2) samples.push(path.getPointAtLength(i));
      return { path, samples };
    });
    return { side, back: layer("back").querySelector('[data-bone="shoulder"]'), shoulder: joint("shoulder"),
      elbow: joint("elbow"), wrist: joint("wrist"), hand: joint("hand"), fingerPaths };
  });
  const result = { duration, mismatch: 0, bend: 0, clearance: 320, maxStep: 0, elbowTravel: 0, handTravel: 0, returnError: 0, faceOverlap: 0 };
  const palms = [...svg.querySelectorAll(".gesture-palm")];
  const fingers = svg.querySelector(".gesture-palm .fingers");
  const width = () => fingers.getBBox().width * transform(fingers, fingers.parentNode).a;
  if (fingers) {
    const open = width();
    motions.forEach(m => { m.currentTime = duration * .14; });
    if (open < width() * 1.3) throw new Error("Fingers do not unfold");
  }
  const still = pt(pelvis);
  const steps = Math.ceil(duration * 60 / 1000);
  for (let frame = 0; frame <= steps; frame++) {
    motions.forEach(m => { m.currentTime = duration * frame / steps; });
    for (const palm of palms) {
      const shown = Number(getComputedStyle(palm).opacity);
      const folded = Number(getComputedStyle(palm.previousElementSibling).opacity);
      if (shown + folded !== 1 || shown * folded !== 0) throw new Error("Missing or doubled hand");
    }
    for (const arm of arms) {
      const shoulder = pt(arm.shoulder), elbow = pt(arm.elbow), wrist = pt(arm.wrist);
      const hand = pt(arm.hand, 0, 20);
      result.mismatch = Math.max(result.mismatch, distance(pt(pelvis), still),
        distance(shoulder, pt(spine, arm.side === "left" ? -41 : 41, -95)),
        distance(shoulder, pt(arm.back)), distance(elbow, pt(arm.back, 0, 46)),
        distance(wrist, pt(arm.elbow, 0, 46)), distance(wrist, pt(arm.hand)),
        Math.abs(distance(shoulder, elbow) - 46), Math.abs(distance(elbow, wrist) - 46));
      const wristTurn = transform(arm.hand, arm.elbow);
      result.bend = Math.max(result.bend, Math.abs(Math.atan2(wristTurn.b, wristTurn.a) * 180 / Math.PI));
      if (frame === 0) { arm.start = { shoulder, elbow, wrist, hand }; arm.previous = hand; }
      result.maxStep = Math.max(result.maxStep, distance(hand, arm.previous));
      result.elbowTravel = Math.max(result.elbowTravel, distance(elbow, arm.start.elbow));
      result.handTravel = Math.max(result.handTravel, distance(hand, arm.start.hand));
      arm.previous = hand;
      if (frame === steps) result.returnError = Math.max(result.returnError, distance(shoulder, arm.start.shoulder),
        distance(elbow, arm.start.elbow), distance(wrist, arm.start.wrist), distance(hand, arm.start.hand));
      for (const { path, samples } of arm.fingerPaths) {
        if (Number(getComputedStyle(path.parentNode).opacity) === 0) continue;
        const toImage = transform(path, svg), toFace = transform(path, face);
        // The open contour is also the outer bound of the unfolding fingers.
        for (const point of samples) {
          const pixel = point.matrixTransform(toImage);
          result.clearance = Math.min(result.clearance, pixel.x, 320 - pixel.x, pixel.y, 520 - pixel.y);
          // The thinking pose may reach the chin, but not the eyes, nose or mouth.
          const local = point.matrixTransform(toFace);
          if (local.y < 190 && local.x > 104 && local.x < 216 && face.isPointInFill(local)) result.faceOverlap++;
        }
      }
    }
  }
  return result;
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, headless: true }
    : { channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    let count = 0;
    for (const [Gender, Age, Top, Hair, Accessory] of [["male", "adult", "tee", "waves", "roundglasses"],
      ["female", "child", "hoodie", "long", "scarf"], ["neutral", "senior", "jacket", "bob", "earrings"]]) {
      for (const emotion of ["Wave", "Happy", "Supportive", "Surprised", "Thinking", "Sad", "Neutral"]) {
        const params = new URLSearchParams({ Gender, Age, Top, Hair, Accessory, emotion, animate: "true" });
        await page.goto(base + "/avatars/render?" + params);
        const r = await page.evaluate(measure);
        const name = Age + "/" + emotion;
        assert(r.duration >= 1000 && r.duration < 3000, name + " finite duration");
        assert(r.mismatch < .01 && r.returnError < .01, name + " disconnected joint or incomplete return");
        assert(r.bend < 26 && r.maxStep < 23, name + " wrist bend or frame jump");
        assert(r.clearance >= .5 && r.faceOverlap === 0, name + " cropped palm or face collision");
        if (!["Neutral", "Sad"].includes(emotion)) {
          assert(r.elbowTravel > 16 && r.handTravel > 88, name + " must move elbow and hand independently");
        }
        count++;
      }
    }
    console.log("Avatar rig passed: " + count + " clips at 60 samples per second.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
