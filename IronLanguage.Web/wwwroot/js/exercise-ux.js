(() => {
  const ui = window.AdamText ?? String;
  // Only interface keys go through AdamText. Set the language before changing live text.
  function label(key, element = document.createElement("span")) {
    element.lang = ui.lang?.(key) ?? "ru";
    element.textContent = ui(key);
    if (ui.hint?.(key)) element.dataset.uiKey = key;
    else if (element.hasAttribute("data-ui-key")) delete element.dataset.uiKey;
    return element;
  }

  // Keep a mixed sentence in one flex item. Plain strings (answers, hints) stay unmarked.
  function message(...parts) {
    const line = document.createElement("span");
    line.append(...parts);
    return line;
  }

  const dialects = JSON.parse(document.currentScript?.dataset.dialects || "{}");
  const dialectOptions = [{ value: "", label: "Все варианты" },
    ...Object.entries(dialects).map(([value, label]) => ({ value, label })),
    { value: "none", label: "Не указан" }];

  const lastOpened = new WeakMap();

  // Dialect survives a new page in this tab. Search stays only on the current list,
  // including a return from a player that re-fetches the cards.
  const normalize = text => text.toLocaleLowerCase("ru").replaceAll("æ", "ӕ")
    .replaceAll("\u0301", "").replace(/\s+/g, " ").trim();
  function filterCatalog(list) {
    if (!list || list.querySelector(".exercise-dialect-filter")) return;
    const cards = [...list.querySelectorAll(".exercise-entry")];
    if (!cards.length) return;
    const index = cards.map(card => {
      const id = card.querySelector(".exercise-card-open").dataset.exerciseId;
      const fields = [...card.querySelectorAll(".exercise-entry-copy .eyebrow, .exercise-entry-copy h2, .exercise-card-detail, .exercise-card-meta, .exercise-dialect")];
      return { card, id, text: normalize([...fields.map(x => x.textContent), id].join(" ")) };
    });
    const present = new Set(cards.map(card => card.dataset.dialect));
    const key = "adam.exerciseDialect:" + location.pathname + ":" + list.id;
    let previous = list.dataset.selectedDialect;
    if (previous === undefined) {
      try { previous = sessionStorage.getItem(key); } catch { /* use only this page */ }
    }

    // A public result selects a card, not a new attempt. An unrelated stored dialect
    // should neither hide this exact card nor be overwritten by following its link.
    const linked = list.dataset.search === undefined &&
      /^#exercise-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(location.hash);
    if (linked) list.dataset.linkedId = location.hash.slice("#exercise-".length).toLowerCase();
    const controls = document.createElement("div");
    controls.className = "exercise-dialect-filter";
    const search = document.createElement("input");
    search.type = "search";
    search.value = linked ? shortNumber(list.dataset.linkedId) : list.dataset.search ?? "";
    search.placeholder = "Название, автор или номер";
    search.setAttribute("aria-label", "Поиск заданий");
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Вариант осетинского");
    for (const option of dialectOptions) {
      if (!option.value || present.has(option.value)) select.add(new Option(option.label, option.value));
    }
    select.hidden = present.size < 2;
    select.value = !linked && !select.hidden && present.has(previous) ? previous : "";
    if (linked) list.dataset.selectedDialect = "";
    const count = document.createElement("span");
    count.setAttribute("role", "status");
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "exercise-dialect-reset";
    label("Сбросить", reset);
    reset.addEventListener("click", () => {
      const focus = search.value || select.hidden ? search : select;
      delete list.dataset.linkedId;
      delete list.dataset.selectedDialect;
      search.value = select.value = "";
      refresh();
      focus.focus({ preventScroll: true });
    });
    function refresh() {
      list.dataset.search = search.value;
      if (list.dataset.selectedDialect !== select.value) {
        list.dataset.selectedDialect = select.value;
        try {
          if (select.value) sessionStorage.setItem(key, select.value);
          else sessionStorage.removeItem(key);
        } catch { /* the list itself also keeps the selection */ }
      }
      const query = normalize(search.value).replace(/^[№#]\s*/, "");
      reset.hidden = !select.value && !search.value;
      reset.setAttribute("aria-label", search.value ? "Сбросить поиск и фильтр" : "Сбросить фильтр варианта");
      let visible = 0;
      for (const { card, id, text } of index) {
        const match = list.dataset.linkedId ? id === list.dataset.linkedId : text.includes(query);
        card.hidden = Boolean(select.value && card.dataset.dialect !== select.value) || !match;
        if (!card.hidden) visible++;
      }
      count.textContent = visible ? `Найдено: ${visible} из ${cards.length}` : "Нет совпадений";
    }
    search.addEventListener("input", () => {
      delete list.dataset.linkedId;
      refresh();
    });
    select.addEventListener("change", refresh);
    const results = document.createElement("div");
    results.className = "exercise-dialect-results";
    results.append(count, reset);
    controls.append(search, select, results);
    list.prepend(controls);
    refresh();
    if (linked) {
      const target = list.querySelector(".exercise-entry:not([hidden]) .exercise-card-open") ?? search;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }

  async function returnToList(list, load) {
    // Keep the filtered cards visible (but not actionable) until the fresh list is ready.
    const previous = lastOpened.get(list);
    lastOpened.delete(list);
    list.inert = true;
    list.hidden = false;
    document.dispatchEvent(new Event("adam:restore-practice-layout"));
    if (previous) window.scrollTo({ top: previous.scroll, behavior: "instant" });
    try { await load(); }
    finally { list.inert = false; }
    if (!previous || !list.isConnected || list.hidden || document.activeElement !== document.body) return;
    const visible = list.querySelectorAll(".exercise-entry:not([hidden]) .exercise-card-open");
    const target = [...visible].find(button => button.dataset.exerciseId === previous.id)
      ?? list.querySelector(".exercise-dialect-filter input") ?? visible[0];
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }

  const motion = matchMedia("(prefers-reduced-motion: no-preference)");
  function reveal(element, duration = 160, distance = 4) {
    if (!element?.animate || !motion.matches) return;
    element.animate(
      [{ opacity: 0.6, transform: `translateY(${distance}px)` }, { opacity: 1, transform: "none" }],
      { duration, easing: "ease-out" }
    );
  }

  function catalogLoading(status) {
    status.setAttribute("aria-busy", "true");
    status.replaceChildren();
  }

  function catalog(status, message, retry) {
    status.removeAttribute("aria-busy");
    status.replaceChildren();
    const list = status.parentElement?.querySelector(":scope > .exercise-list");
    if (!message) {
      if (list) list.hidden = false;
      filterCatalog(list);
      return;
    }
    const action = document.createElement(retry ? "button" : "a");
    action.className = "button secondary";
    if (retry) {
      action.type = "button";
      action.addEventListener("click", retry);
      label('Повторить загрузку', action);
    } else {
      action.href = "/exercises";
      label('Все задания', action);
    }
    const actions = document.createElement("div");
    actions.className = "exercise-catalog-actions";
    actions.append(action);
    if (retry) {
      // A failed refresh must not make stale assignments actionable again.
      if (list?.querySelector(".exercise-entry")) list.hidden = true;
      status.append(message, actions);
      return;
    }

    const empty = document.createElement("div");
    empty.className = "exercise-empty";
    const illustration = document.createElement("span");
    illustration.className = "exercise-empty-icon";
    illustration.append(materialIcon("assignment"));
    const text = document.createElement("p");
    text.textContent = message;
    empty.append(illustration, text, actions);
    status.append(empty);
  }

  function materialIcon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(svg.namespaceURI, "use");
    use.setAttribute("href", `/images/material-icons/navigation-rounded.svg#${name}`);
    svg.append(use);
    return svg;
  }

  function card(item, title, start, subtitle) {
    const entry = document.createElement("article");
    entry.className = "exercise-entry exercise-choice";
    entry.id = "exercise-" + item.id;
    const copy = document.createElement("div");
    copy.className = "exercise-entry-copy";
    const tags = document.createElement("div");
    tags.className = "exercise-card-tags";
    const describedBy = [];
    if (subtitle) {
      const eyebrow = document.createElement("span");
      eyebrow.className = "eyebrow";
      eyebrow.textContent = subtitle;
      tags.append(eyebrow);
    }
    const heading = document.createElement("h2");
    const open = document.createElement("button");
    open.className = "exercise-card-open";
    open.type = "button";
    open.textContent = title;
    open.dataset.exerciseId = item.id;
    open.addEventListener("click", event => {
      const list = entry.closest(".exercise-list");
      if (list) lastOpened.set(list, { id: open.dataset.exerciseId, scroll: window.scrollY });
      start(event);
    });
    heading.append(open);

    const meta = document.createElement("p");
    meta.className = "exercise-card-meta";
    const author = item.author?.trim();
    if (author) meta.textContent = `Автор: ${author}`;
    else label('Автор не указан', meta);
    const copyControl = document.createElement("div");
    copyControl.className = "exercise-copy-control";
    const feedback = document.createElement("span");
    feedback.className = "exercise-copy-feedback";
    feedback.setAttribute("role", "status");

    const copyNumber = document.createElement("button");
    copyNumber.className = "exercise-copy-number";
    copyNumber.type = "button";
    copyNumber.title = ui('Скопировать номер');
    copyNumber.setAttribute("aria-label", `Скопировать номер задания «${title}»`);
    copyNumber.append(materialIcon("content_copy"));
    let dismissFeedback;
    copyNumber.addEventListener("click", async () => {
      clearTimeout(dismissFeedback);
      feedback.textContent = "";
      try {
        await navigator.clipboard.writeText(item.id);
        label('Скопировано', feedback);
      } catch {
        label('Не удалось скопировать', feedback);
      }
      dismissFeedback = setTimeout(() => { feedback.textContent = ""; }, 2000);
    });
    const specified = Object.hasOwn(dialects, item.dialect);
    entry.dataset.dialect = specified ? item.dialect : "none";
    if (specified) {
      const badge = document.createElement("span");
      badge.className = "exercise-dialect";
      badge.id = "exercise-dialect-" + item.id;
      badge.textContent = dialects[item.dialect];
      describedBy.push(badge.id);
      tags.append(badge);
    }
    const number = document.createElement("span");
    number.className = "exercise-number";
    number.id = "exercise-number-" + item.id;
    number.textContent = shortNumber(item.id);
    tags.append(number);
    copy.append(tags, heading);
    if (item.detail && item.detail !== title) {
      const detail = document.createElement("p");
      detail.id = "exercise-detail-" + item.id;
      detail.className = "exercise-card-detail";
      detail.textContent = item.detail;
      copy.append(detail);
      describedBy.push(detail.id);
    }
    copy.append(meta);
    describedBy.push(number.id);
    open.setAttribute("aria-describedby", describedBy.join(" "));
    copyNumber.setAttribute("aria-describedby", number.id);
    copyControl.append(copyNumber, feedback);
    entry.append(copy, copyControl);
    return entry;
  }

  let galleryModule;
  const galleryVersions = new WeakMap();
  function illustration(host, items, title, embedded, kind, sessionId) {
    if (!host) return;
    const list = Array.isArray(items) ? items.filter(item => item?.file) : [];
    const base = embedded?.illustrationBase ?? (embedded
      ? "/api/v1/author/theory-media/"
      : `/api/v1/exercise-illustrations/${kind}/${sessionId}/`);
    // Re-rendering a board after an answer must not rewind the current slide.
    const version = JSON.stringify([base, list]);
    if (galleryVersions.get(host) === version) return;
    galleryVersions.set(host, version);
    host.replaceChildren();
    host.hidden = list.length === 0;
    if (!list.length) return;
    galleryModule ??= import("/js/course-theory-media.js");
    galleryModule.then(({ illustrationGallery }) => {
      if (!host.isConnected || galleryVersions.get(host) !== version) return;
      const node = (tag, text, cls) => {
        const element = document.createElement(tag);
        if (text != null) element.textContent = text;
        if (cls) element.className = cls;
        return element;
      };
      host.append(illustrationGallery(list, node, base));
      if (title) host.setAttribute("aria-label", `Изображения к заданию «${title}»`);
    }).catch(() => {
      if (!host.isConnected || galleryVersions.get(host) !== version) return;
      galleryVersions.delete(host);
      galleryModule = null;
      host.textContent = "Не удалось показать изображения. Обновите страницу.";
    });
  }

  // Older book snapshots can contain several translations of the same near match.
  // Show different forms first. Exact meanings stay visible and in their original order.
  function compactSuggestions(container) {
    const suggestions = [...container.children].filter(entry => entry.dataset.suggestion);
    if (suggestions.length < 2) return;
    const forms = new Set(), extra = [];
    for (const entry of suggestions) {
      const key = normalize(entry.dataset.suggestion);
      if (forms.size < 2 && !forms.has(key)) forms.add(key);
      else extra.push(entry);
    }
    if (!extra.length) return;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'dictionary-more';
    toggle.textContent = ui('Варианты слова') + ' (+' + extra.length + ')';
    const expand = open => {
      toggle.setAttribute('aria-expanded', String(open));
      for (const entry of extra) entry.hidden = !open;
    };
    toggle.onclick = () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      expand(open);
      // Scroll the popup, never the book. On small screens more results start below its fold.
      const panel = container.closest('.reading-word-panel, .reader-popup');
      if (!panel) return;
      if (!open) panel.scrollTop = 0;
      else panel.scrollTop += Math.max(0, toggle.getBoundingClientRect().top - panel.firstElementChild.getBoundingClientRect().bottom);
    };
    expand(false);
    container.append(toggle, ...extra);
  }

  const shortNumber = id => "№ " + String(id).slice(0, 8).toUpperCase();
  window.AdamExerciseUx = { illustration, compactSuggestions, normalize, shortNumber, reveal, catalogLoading, catalog, card, label, message, returnToList, dialects, dialectOptions };
})();
