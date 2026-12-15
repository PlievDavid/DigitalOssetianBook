// Seek the actual SVG keyframes in Chromium; no app or test hooks in the animation.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.AVATAR_TEST_URL;
assert(base && ["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Use a local AVATAR_TEST_URL.");

function measure(emotion) {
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
    const digits = [...joint("hand").querySelectorAll("[data-finger]")].map(finger => {
      const root = finger.querySelector('[data-joint="base"]');
      const tip = finger.querySelector('[data-joint="tip"]');
      const end = tip.querySelector("path").getBBox().height - .45;
      return { root, tip, end, length: distance(pt(root), pt(tip)) };
    });
    if (digits.length !== 5) throw new Error("Missing finger");
    const opens = ["Happy", "Surprised"].includes(emotion) || (emotion === "Wave" && side === "right");
    return { side, digits, opens, back: layer("back").querySelector('[data-bone="shoulder"]'), shoulder: joint("shoulder"),
      elbow: joint("elbow"), wrist: joint("wrist"), hand: joint("hand"), fingerPaths };
  });
  const result = { duration, mismatch: 0, bend: 0, clearance: 320, maxStep: 0, elbowTravel: 0, handTravel: 0, returnError: 0, faceOverlap: 0, spread: 0 };
  const still = pt(pelvis);
  const steps = Math.ceil(duration * 60 / 1000);
  for (let frame = 0; frame <= steps; frame++) {
    motions.forEach(m => { m.currentTime = duration * frame / steps; });
    for (const arm of arms) {
      // The knuckles roll with the palm, but both phalanges stay rigid.
      for (const digit of arm.digits) {
        const joint = pt(digit.tip), end = pt(digit.tip, 0, digit.end);
        if (!frame) { digit.rest = end; digit.previous = end; }
        result.mismatch = Math.max(result.mismatch, Math.abs(distance(pt(digit.root), joint) - digit.length),
          Math.abs(distance(joint, end) - digit.end));
        result.maxStep = Math.max(result.maxStep, distance(end, digit.previous));
        if (frame === steps) result.returnError = Math.max(result.returnError, distance(end, digit.rest));
        digit.previous = end;
      }
      const [thumb, little, , , index] = arm.digits;
      // Measure against the wrist, not the screen: each arm has its own mirror
      // and the thumb changes sides only when the palm turns towards us.
      const progress = frame / steps;
      const thumbX = new DOMPoint(0, thumb.end).matrixTransform(transform(thumb.tip, arm.hand)).x;
      if (frame && Math.abs(thumbX - arm.thumbX) > 4) throw new Error(arm.side + " thumb jumped");
      arm.thumbX = thumbX;
      if (!arm.opens || progress < .1 || progress > .94 || (progress > .34 && progress < .7)) {
        const facing = arm.opens && progress > .34 && progress < .7 ? 1 : -1;
        const root = digit => transform(digit.root, arm.hand).e;
        if (thumbX * facing < 8 || root(thumb) * facing < 4 || (root(index) - root(little)) * facing < 10)
          throw new Error(arm.side + " reversed fingers in " + emotion + " at " + frame);
      }
      const span = distance(little.previous, index.previous);
      if (!frame) arm.span = span;
      result.spread = Math.max(result.spread, span - arm.span);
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
  if (svg.querySelector(".syllable")) {
    const lips = document.querySelector(".syllable");
    const rest = document.querySelector(".lips-rest");
    const face = document.querySelector('[data-avatar-layer="head"]');
    const vowel = document.querySelector(".round-sound");
    result.speech = [0, 15, 22, 29, 47, 61, 100, 110].map(at => {
      motions.forEach(a => { a.currentTime = duration * at / 100; });
      const shape = lips.getBoundingClientRect();
      return { width: shape.width, height: shape.height, chinY: pt(face, 160, 206).y,
        vowel: +getComputedStyle(vowel).opacity, open: +getComputedStyle(lips).opacity, closed: +getComputedStyle(rest).opacity };
    });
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
      ["female", "adult", "tee", "waves", "none"], ["female", "senior", "jacket", "short", "roundglasses"],
      ["female", "classic", "hoodie", "curls", "scarf"], ["female", "child", "hoodie", "long", "scarf"],
      ["male", "child", "hoodie", "curls", "roundglasses"],
      ["female", "adult", "dress", "braid", "earrings"], ["male", "classic", "cherkeska", "crop", "glasses"],
      ["neutral", "senior", "jacket", "bob", "earrings"]]) {
      for (const emotion of ["Wave", "Happy", "Supportive", "Surprised", "Thinking", "Sad", "Neutral", "Talking"]) {
        if (emotion === "Neutral") {
          for (const idle of [false, true]) {
            const params = new URLSearchParams({ Gender, Age, Top, Hair, Accessory, idle });
            await page.goto(base + "/avatars/render?" + params);
            const inward = await page.evaluate(() => {
              const body = document.querySelector('[data-avatar-layer="body"]');
              const hands = document.querySelectorAll('[data-bone="hand"]');
              const x = el => body.getCTM().inverse().multiply(el.getCTM()).e;
              const fromCenter = el => Math.abs(x(el) - 160);
              return hands.length === 2 && [...hands].every(hand => {
                const thumb = hand.querySelector('[data-finger="thumb"] [data-joint="tip"]');
                return fromCenter(thumb) < fromCenter(hand) - 5;
              });
            });
            assert(inward, "Thumbs face the torso: " + params);
          }
        }
        const params = new URLSearchParams({ Gender, Age, Top, Hair, Accessory, emotion, animate: "true" });
        await page.goto(base + "/avatars/render?" + params);
        const r = await page.evaluate(measure, emotion);
        const name = [Gender, Age, Top, emotion].join("/");
        assert(r.duration >= 1000 && r.duration < 3000, name + " finite duration");
        assert(r.mismatch < .01 && r.returnError < .01, name + " disconnected joint or incomplete return");
        assert(r.bend < 26 && r.maxStep < 23, name + " wrist bend or frame jump");
        assert(r.clearance >= .5 && r.faceOverlap === 0, name + " cropped palm or face collision");
        if (["Wave", "Happy", "Surprised"].includes(emotion)) assert(r.spread > 4, name + " fingers do not open");
        if (!["Neutral", "Sad", "Talking"].includes(emotion)) {
          assert(r.elbowTravel > 16 && r.handTravel > 88, name + " must move elbow and hand independently");
        }
        if (emotion === "Talking") {
          const [start, wide, narrow, round, pause, next, end, settled] = r.speech;
          assert([start, pause, end, settled].every(f => f.closed > .99 && f.open < .01), name + " mouth at rest");
          assert([wide, narrow, round, next].every(f => f.open > .99 && f.closed < .01), name + " speech and pause: " + JSON.stringify(r.speech));
          assert(wide.height > narrow.height * 2 && wide.width > round.width * 1.5 && round.vowel > .99 && wide.vowel < .01,
            name + " different mouth shapes");
          assert(narrow.chinY - wide.chinY > 1 && Math.abs(start.chinY - end.chinY) < .01,
            name + " nod: " + JSON.stringify(r.speech));
        }
        count++;
      }
    }
    console.log("Avatar rig passed: " + count + " clips at 60 samples per second.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
