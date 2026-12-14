(() => {
  const root = document.getElementById("avatar-editor");
  if (!root) return;
  const form = document.getElementById("avatar-form");
  const preview = document.getElementById("avatar-preview-image");
  const scene = root.querySelector(".avatar-preview-scene");
  const status = document.getElementById("avatar-preview-status");
  const fields = [...form.querySelectorAll("[data-avatar-property]")];
  const categories = root.querySelector(".avatar-categories");
  const buttons = [...categories.querySelectorAll("button")];
  const random = document.getElementById("avatar-random");
  const wink = document.getElementById("avatar-wink");
  const wave = document.getElementById("avatar-wave");
  const reactions = [...root.querySelectorAll("[data-avatar-preview-emotion]")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const values = () => Object.fromEntries(fields.filter(x => x.checked).map(x => [x.dataset.avatarProperty, x.value]));
  const url = (state, emotion = "Neutral", portrait = false) => "/avatars/render?" + new URLSearchParams({ v: root.dataset.avatarRendererVersion, ...state, emotion, portrait });

  function setSource(img, source) {
    if (img.getAttribute("src") !== source) img.src = source;
  }
  function samples(state) {
    // Hidden sections are updated on entry, not on every keystroke.
    root.querySelectorAll(".avatar-panel:not([hidden]) [data-avatar-thumbnail]").forEach(img => {
      const property = img.dataset.avatarThumbnail;
      const sample = { ...state, [property]: img.dataset.avatarChoice };
      if (property === "Gender" || property === "Age") sample.Background = "plain";
      setSource(img, url(sample, "Neutral", property !== "Top" && property !== "Age"));
    });
  }
  function update() {
    const state = values();
    const figure = { ...state, Background: "plain" };
    preview.dataset.avatarUrl = url(figure);
    setSource(preview, preview.dataset.avatarUrl);
    setSource(scene, "/avatars/render?" + new URLSearchParams({ v: root.dataset.avatarRendererVersion, Background: state.Background, sceneOnly: true }));
    samples(state);
    for (const img of reactions) {
      img.dataset.avatarUrl = url(figure, img.dataset.avatarPreviewEmotion);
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
  function syncMotion() {
    wink.hidden = wave.hidden = reduced.matches;
    document.getElementById("avatar-reaction-hint").hidden = reduced.matches;
    root.querySelectorAll(".avatar-play").forEach(button => { button.hidden = reduced.matches; });
    if (reduced.matches) [preview, ...reactions].forEach(img => setSource(img, img.dataset.avatarUrl));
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
      const options = fields.filter(x => x.dataset.avatarProperty === property);
      options[Math.floor(Math.random() * options.length)].checked = true;
    });
    update();
  });
  // Play only on the large figure, never on a thumbnail or saved portrait.
  let returnToRest;
  function bindGesture(button, emotion) {
    button.addEventListener("click", async () => {
      if (reduced.matches) return;
      clearTimeout(returnToRest);
      const rect = preview.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > innerHeight) {
        preview.scrollIntoView({ block: "center", behavior: "instant" });
        preview.focus({ preventScroll: true });
      }
      AdamAvatar.setEmotion(preview.parentElement, emotion);
      const source = preview.src;
      try { await preview.decode(); } catch { return; } // A new gesture may supersede this request.
      if (preview.src !== source) return;
      returnToRest = setTimeout(() => {
        if (preview.src === source) setSource(preview, preview.dataset.avatarUrl);
      }, Number(button.dataset.avatarDuration) + 60);
    });
  }
  bindGesture(wink, "Neutral");
  bindGesture(wave, "Wave");
  reactions.forEach(img => bindGesture(img.closest("figure").querySelector("button"), img.dataset.avatarPreviewEmotion));
  reduced.addEventListener("change", syncMotion);
  syncMotion();
  categories.hidden = false;
  root.querySelector(".avatar-tools").hidden = false;
  showSection("look");
})();
