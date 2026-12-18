(() => {
  const root = document.getElementById("avatar-editor");
  if (!root) return;
  const form = document.getElementById("avatar-form");
  const preview = document.getElementById("avatar-preview-image");
  const scene = root.querySelector(".avatar-preview-scene");
  scene.dataset.sceneUrl = scene.getAttribute("src");
  const status = document.getElementById("avatar-preview-status");
  const fields = [...form.querySelectorAll("[data-avatar-property]")];
  const categories = root.querySelector(".avatar-categories");
  const buttons = [...categories.querySelectorAll("button")];
  const random = document.getElementById("avatar-random");
  const wink = document.getElementById("avatar-wink");
  const wave = document.getElementById("avatar-wave");
  const reactions = [...root.querySelectorAll("[data-avatar-preview-emotion]")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const values = () => ({ Gender: "neutral", ...Object.fromEntries(fields.filter(x => x.checked).map(x => [x.dataset.avatarProperty, x.value])) });
  const url = (state, emotion = "Neutral", portrait = false) => "/avatars/render?" + new URLSearchParams({ v: root.dataset.avatarRendererVersion, ...state, emotion, portrait });

  // Move the existing labels (not clones): checked values, radio arrow keys and tab order
  // follow the visible recommendations. No image, age or colour is reset by a gender change.
  const wardrobes = [...form.querySelectorAll("[data-male-order]")].map(grid => ({
    grid, labels: new Map([...grid.querySelectorAll("input")].map(input => [input.value, input.closest("label")]))
  }));
  const pairedTops = new Map([...form.querySelectorAll('[data-group="Top"] label[data-only-for]')]
    .filter(label => label.dataset.onlyFor)
    .map(label => [label.querySelector("input").value, label]));
  function wardrobeTop(gender, top) {
    const current = pairedTops.get(top);
    if (!current || current.dataset.onlyFor === gender) return top;
    return [...pairedTops].find(([, label]) => label.dataset.onlyFor === gender)?.[0] ?? "sweatshirt";
  }
  function orderWardrobe(gender) {
    const selected = form.querySelector('[data-avatar-property="Top"]:checked');
    if (selected) {
      const match = wardrobeTop(gender, selected.value);
      if (match !== selected.value) form.querySelector('[data-avatar-property="Top"][value="' + match + '"]').checked = true;
    }
    for (const label of pairedTops.values()) {
      label.hidden = label.dataset.onlyFor !== gender;
      label.querySelector("input").disabled = label.hidden;
    }
    for (const { grid, labels } of wardrobes) {
      const ids = grid.dataset[gender + "Order"]?.split(" ") ?? [...labels.keys()];
      ids.forEach((id, i) => {
        const label = labels.get(id);
        if (label && grid.children[i] !== label) grid.insertBefore(label, grid.children[i] ?? null);
      });
    }
  }

  function setSource(img, source) {
    if (img.getAttribute("src") !== source) img.src = source;
  }
  function samples(state) {
    // Hidden sections are updated on entry, not on every keystroke.
    root.querySelectorAll(".avatar-panel:not([hidden]) [data-avatar-thumbnail]").forEach(img => {
      if (img.closest("label[hidden]")) return;
      const property = img.dataset.avatarThumbnail;
      const sample = { ...state, [property]: img.dataset.avatarChoice };
      sample.Top = wardrobeTop(sample.Gender, sample.Top);
      if (property === "Top") {
        const { Gender, Top, TopColor, Skin } = sample;
        setSource(img, "/avatars/render?" + new URLSearchParams({
          v: root.dataset.avatarRendererVersion, outfitOnly: true, Gender, Top, TopColor, Skin
        }));
        return;
      }
      if (property === "Gender" || property === "Age") sample.Background = "plain";
      setSource(img, url(sample, "Neutral", property !== "Age"));
    });
  }
  function update() {
    orderWardrobe(form.querySelector('[data-avatar-property="Gender"]:checked')?.value ?? "neutral");
    const state = values();
    const figure = { ...state, Background: "plain" };
    const changed = preview.dataset.avatarUrl !== url(figure);
    preview.dataset.avatarUrl = url(figure);
    if (changed || playing) setSource(preview, preview.dataset.avatarUrl);
    scene.dataset.sceneUrl = "/avatars/render?" + new URLSearchParams({ v: root.dataset.avatarRendererVersion, Background: state.Background, sceneOnly: true });
    setSource(scene, scene.dataset.sceneUrl);
    if (changed || playing) resetPlayback();
    else if (resting) {
      clearTimeout(sceneDelay);
      sceneDelay = setTimeout(() => { if (resting) setIdleScene(true); }, 4200);
    }
    samples(state);
    for (const img of reactions) {
      img.dataset.avatarUrl = url(figure, img.dataset.avatarPreviewEmotion, true);
      setSource(img, img.dataset.avatarUrl);
    }
    status.textContent = "";
  }
  function showSection(id) {
    buttons.forEach(button => {
      const selected = button.dataset.avatarSection === id;
      button.setAttribute("aria-expanded", String(selected));
      document.getElementById("avatar-panel-" + button.dataset.avatarSection).hidden = !selected;
    });
    samples(values());
  }
  // A single visible, large preview may breathe. A new choice or an explicit gesture
  // always wins over a pending idle timer. Never keep a moving image in a hidden tab.
  let visible = false, resting = false, playing, idleDelay, sceneDelay, returnToRest, bridge;
  function setIdleFigure(active) {
    setSource(preview, preview.dataset.avatarUrl + (active ? "&idle=true" : ""));
  }
  function setIdleScene(active) {
    setSource(scene, scene.dataset.sceneUrl + (active ? "&idle=true" : ""));
  }
  function stopIdle(transition = false) {
    clearTimeout(idleDelay);
    clearTimeout(sceneDelay);
    bridge?.remove();
    if (!resting) return;
    if (transition && !reduced.matches && preview.animate) {
      // The gesture starts in the neutral rig pose. Ease out a partial breath over
      // its anticipation instead of snapping the head and shoulders back into place.
      const last = new Image();
      bridge = last;
      last.alt = "";
      last.className = "avatar-idle-exit";
      last.src = preview.src;
      preview.after(last);
      last.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: "ease-out" })
        .finished.then(() => last.remove(), () => last.remove());
    }
    resting = false;
    setIdleFigure(false);
    setIdleScene(false);
  }
  function scheduleIdle() {
    stopIdle();
    if (!visible || document.hidden || reduced.matches || playing) return;
    idleDelay = setTimeout(() => {
      if (!visible || document.hidden || reduced.matches || playing) return;
      resting = true;
      setIdleFigure(true);
    }, 200);
    // Start the first inhale promptly; keep landscape activity on a separate, slower clock.
    sceneDelay = setTimeout(() => {
      if (resting) setIdleScene(true);
    }, 4200);
  }
  function resetPlayback() {
    clearTimeout(returnToRest);
    playing?.classList.remove("is-playing");
    playing = null;
    scheduleIdle();
  }
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= .4;
      scheduleIdle();
    }, { threshold: .4 });
    observer.observe(preview);
  } else {
    visible = true;
  }
  document.addEventListener("visibilitychange", scheduleIdle);
  // Native radio validation also applies without JS. Reveal the required group before
  // focusing it when Save is pressed from another category.
  const genderHint = document.getElementById("avatar-gender-hint");
  const wardrobeGo = form.querySelector(".avatar-wardrobe-go");
  if (wardrobeGo) {
    wardrobeGo.hidden = false;
    wardrobeGo.addEventListener("click", () => {
      showSection("look");
      document.getElementById("avatar-Gender-male").focus();
    });
  }
  form.addEventListener("invalid", event => {
    if (event.target.dataset.avatarProperty !== "Gender") return;
    event.preventDefault();
    showSection("look");
    genderHint.hidden = false;
    genderHint.closest("fieldset").setAttribute("aria-invalid", "true");
    document.getElementById("avatar-Gender-male").focus();
  }, true);
  form.addEventListener("change", event => {
    if (event.target.dataset.avatarProperty !== "Gender") return;
    genderHint.hidden = true;
    genderHint.closest("fieldset").removeAttribute("aria-invalid");
  });
  function syncMotion() {
    wink.hidden = wave.hidden = reduced.matches;
    root.querySelectorAll(".avatar-play").forEach(button => { button.hidden = reduced.matches; });
    if (reduced.matches) [preview, ...reactions].forEach(img => setSource(img, img.dataset.avatarUrl));
    resetPlayback();
  }
  buttons.forEach(button => button.addEventListener("click", () => showSection(button.dataset.avatarSection)));
  fields.forEach(input => input.addEventListener("change", update));
  preview.addEventListener("error", () => { status.textContent = "Предпросмотр не загрузился. Попробуйте выбрать деталь ещё раз."; });
  scene.addEventListener("error", () => { status.textContent = "Фон не загрузился. Попробуйте выбрать другой фон."; });
  random.addEventListener("click", () => {
    const properties = new Set(fields.map(x => x.dataset.avatarProperty));
    properties.delete("Gender");
    properties.delete("Age");
    properties.forEach(property => {
      if (property === "Bottom" && pairedTops.has(form.querySelector('[data-avatar-property="Top"]:checked')?.value)) return;
      const options = fields.filter(x => x.dataset.avatarProperty === property && !x.disabled);
      options[Math.floor(Math.random() * options.length)].checked = true;
    });
    update();
  });
  // Play only on the large figure, never on a thumbnail or saved portrait.
  function bindGesture(button, emotion) {
    button.addEventListener("click", async () => {
      if (reduced.matches) return;
      clearTimeout(returnToRest);
      playing?.classList.remove("is-playing");
      playing = button;
      playing.classList.add("is-playing");
      stopIdle(true);
      const rect = preview.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > innerHeight) {
        // If the user manually scrolled past the figure, reveal only the clipped
        // part. Keep focus on the trigger for replay and keyboard navigation.
        preview.scrollIntoView({ block: "nearest", behavior: "instant" });
      }
      AdamAvatar.setEmotion(preview.parentElement, emotion);
      const source = preview.src;
      try { await preview.decode(); } catch {
        if (preview.src === source) resetPlayback();
        return;
      }
      if (preview.src !== source) return;
      returnToRest = setTimeout(() => {
        if (preview.src !== source) return;
        setSource(preview, preview.dataset.avatarUrl);
        resetPlayback();
      }, Number(button.dataset.avatarDuration) + 60);
    });
  }
  bindGesture(wink, "Neutral");
  bindGesture(wave, "Wave");
  reactions.forEach(img => bindGesture(img.closest("figure").querySelector("button"), img.dataset.avatarPreviewEmotion));
  reduced.addEventListener("change", syncMotion);
  orderWardrobe(values().Gender);
  syncMotion();
  categories.hidden = false;
  root.querySelector(".avatar-tools").hidden = false;
  showSection("look");
})();
