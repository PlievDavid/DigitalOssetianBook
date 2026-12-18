(() => {
  const main = document.getElementById("main-content");
  if (!main) return;

  // Standalone lists and their players share URLs. Follow the player's existing
  // hidden state instead of duplicating it in routes, history or storage.
  const players = [
    ["#exercise-play", "#exercise-back", "#exercise-progress"],
    ["#listening-play", "#listening-back"],
    ["#dialog-play", "#dialog-back-link", "#dialog-counters"],
    ["#matching-play", "#matching-back-link", "#matching-counters"],
    ["#grouping-play", "#grouping-back-link", "#grouping-counters"],
    ["#picture-play", "#picture-back-link"],
    ["#grammar-play", "#grammar-back-link"],
    ["#cw-play", "#cw-back", "#cw-progress"],
    ["#wc-stage", "#wc-app > .back-link, #wc-app .wc-top .back-link"],
    ["#wordle-app .wl-shell", "#wordle-app > .back-link"],
    ["#game-app .game-play-area", "#game-app > .back-link"]
  ];
  const standalone = players.flatMap(([selector, back, progress]) => {
    const board = main.querySelector(selector);
    if (!board || board.closest("#courses-workspace, .editor-preview, [data-editor-start]:not([data-editor-start=''])")
      || /^\/(editor|author|admin)(\/|$)/.test(location.pathname)) return [];
    return [{ board, back: main.querySelector(back), progress: progress ? board.querySelector(progress) : null }];
  });
  const course = main.querySelector("#courses-workspace");
  const courseSession = course && /^\/courses\/sessions\//.test(location.pathname);
  if (!standalone.length && !courseSession) return;

  let active, modeButton;
  const ui = window.AdamText ?? String;
  function fullscreenLabel(button) {
    const key = document.fullscreenElement ? "Выйти из полноэкранного режима" : "Полноэкранный режим";
    button.lang = ui.lang?.(key) ?? "ru";
    button.setAttribute("aria-label", ui(key));
    button.title = ui(key);
    button.setAttribute("aria-pressed", String(Boolean(document.fullscreenElement)));
  }

  function fullscreenControl() {
    if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen) return null;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button secondary compact-fullscreen";
    button.append(document.createTextNode("⛶"));
    fullscreenLabel(button);
    button.addEventListener("click", async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        // A browser or an embedding page may deny fullscreen even when advertised.
        const note = document.createElement("span");
        note.setAttribute("role", "status");
        note.lang = "ru";
        note.textContent = "Браузер не разрешил полноэкранный режим.";
        button.after(note);
        window.setTimeout(() => note.remove(), 4000);
      }
    });
    return button;
  }
  document.addEventListener("fullscreenchange", () => { if (modeButton) fullscreenLabel(modeButton); });

  // Keep the original return/progress elements (including listeners and live regions).
  const bars = new WeakMap();
  const lightbars = new WeakMap();
  function barFor(item) {
    const { board, back, progress } = item;
    if (bars.has(board)) return bars.get(board);
    const shell = board.closest(".feature-shell");
    if (!shell) return null;
    const heading = shell.querySelector("h1");
    if (!heading) return null;
    if (back && !board.contains(back)) {
      const row = heading.closest(".game-page-heading") || heading.parentElement;
      row.classList.add("compact-game-head");
      const button = fullscreenControl();
      if (button) row.append(button);
      shell.classList.add("compact-active-game");
      const info = { button, shell };
      bars.set(board, info);
      return info;
    }
    const bar = document.createElement("div");
    bar.className = "compact-play-bar";
    const materialTitle = board.querySelector("#dialog-title, #matching-title, #grouping-title, #picture-title, #grammar-title, #cw-title");
    const title = materialTitle ?? heading.cloneNode(true);
    if (materialTitle) {
      title.setAttribute("role", "heading");
      title.setAttribute("aria-level", "1");
    } else title.removeAttribute("id");

    title.classList.add("compact-play-title");
    const button = fullscreenControl();
    if (back) bar.append(back);
    bar.append(title);
    if (progress) bar.append(progress);
    if (button) bar.append(button);
    board.prepend(bar);
    shell.classList.add("compact-active-player");
    const sourceHeading = heading.closest(".section-heading, .section-heading-banner, .catalog-heading, .game-page-heading");
    if (sourceHeading && !board.contains(sourceHeading)) {
      sourceHeading.classList.add("compact-catalog-heading");
    } else if (!board.contains(heading)) {
      heading.classList.add("compact-catalog-heading");
    }
    const info = { button, shell };
    bars.set(board, info);
    return info;
  }

  function refresh() {
    const item = standalone.find(({ board }) => !board.hidden);
    const lesson = courseSession && course.querySelector(".cv-player:has(> .cv-player-header.has-compact-nav):has(> .cv-exercise-block)");
    const next = item?.board || lesson || null;
    if (active !== next) {
      const leaving = active && !next;
      active = next;
      document.body.classList.toggle("compact-practice", Boolean(next));
      if (leaving && document.fullscreenElement === document.documentElement) {
        document.exitFullscreen().catch(() => {});
      }
    }
    for (const player of standalone) {
      const info = bars.get(player.board);
      info?.shell.classList.toggle("compact-in-play", player === item);
    }
    modeButton = null;
    if (item) {
      const info = barFor(item);
      info?.shell.classList.add("compact-in-play");
      modeButton = info?.button;
    } else if (lesson) {
      const navigation = lesson.querySelector(".cv-lesson-nav");
      if (navigation) {
        if (!lightbars.has(navigation)) {
          const button = fullscreenControl();
          lightbars.set(navigation, button);
          if (button) navigation.append(button);
        }
        modeButton = lightbars.get(navigation);
      }
    }
    if (modeButton) fullscreenLabel(modeButton);
  }

  let queued = false;
  const invalidate = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; refresh(); });
  };
  const observer = new MutationObserver(invalidate);
  for (const { board } of standalone) observer.observe(board, { attributes: true, attributeFilter: ["hidden"] });
  if (courseSession) observer.observe(course, { childList: true, subtree: true });
  refresh();

  // Restore normal geometry before the existing scroll restoration.
  document.addEventListener("adam:restore-practice-layout", refresh);

  // A keyboard can shrink the visual viewport without changing CSS media queries.
  const viewport = window.visualViewport;
  if (viewport) {
    const keyboard = () => document.body.classList.toggle("compact-short-viewport",
      viewport.height < 400 || (viewport.scale === 1 && window.innerHeight - viewport.height > 140));
    viewport.addEventListener("resize", keyboard);
    keyboard();
  }
})();
