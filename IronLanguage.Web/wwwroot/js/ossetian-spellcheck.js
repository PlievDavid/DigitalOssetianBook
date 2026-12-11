(() => {
  const ENDPOINT = "/api/v1/editor/spellcheck";
  const DEBOUNCE = 900;
  const SHOWN_ISSUES = 3;
  const states = new WeakMap();
  let hintCounter = 0;
  const STYLE_PROPERTIES = [
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontVariant",
    "lineHeight", "letterSpacing", "wordSpacing", "textIndent", "textTransform", "textAlign",
    "direction", "unicodeBidi", "tabSize", "textRendering",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"
  ];

  const antiforgeryToken = () =>
    document.querySelector('#api-antiforgery input[name="__RequestVerificationToken"]')?.value;

  const isField = node =>
    (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) &&
    node.matches("[data-ossetian]") &&
    node.dataset.spellcheck !== "off" &&
    node.type !== "hidden" &&
    node.type !== "search" &&
    !node.disabled &&
    !node.readOnly;

  const hintFor = (field, state) => {
    if (!state.hint?.isConnected) {
      const hint = document.createElement("span");
      hint.className = "spellcheck-hint";
      hint.id = `spellcheck-hint-${++hintCounter}`;
      hint.setAttribute("role", "status");
      hint.setAttribute("aria-live", "polite");
      hint.hidden = true;
      (field.closest(".letter-field") || field).insertAdjacentElement("afterend", hint);
      state.hint = hint;
    }
    const describedBy = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    if (!describedBy.includes(state.hint.id)) {
      describedBy.push(state.hint.id);
      field.setAttribute("aria-describedby", describedBy.join(" "));
    }
    return state.hint;
  };

  const hideHint = state => {
    if (!state.hint) return;
    state.hint.hidden = true;
    state.hint.textContent = "";
    const field = state.field;
    if (field) {
      const describedBy = (field.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter(id => id && id !== state.hint.id);
      if (describedBy.length) field.setAttribute("aria-describedby", describedBy.join(" "));
      else field.removeAttribute("aria-describedby");
    }
  };

  const ensureOverlay = (field, state) => {
    const wrapper = field.closest(".letter-field") || field.parentElement;
    if (!wrapper) return null;
    if (state.overlay && (!state.overlay.isConnected || state.wrapper !== wrapper)) {
      state.overlay.remove();
      state.overlay = null;
    }
    if (state.overlay) return state.overlay;
    if (getComputedStyle(wrapper).position === "static") wrapper.style.position = "relative";
    const overlay = document.createElement("span");
    overlay.className = "spellcheck-overlay";
    overlay.setAttribute("aria-hidden", "true");
    wrapper.append(overlay);
    state.overlay = overlay;
    state.wrapper = wrapper;
    return overlay;
  };

  const syncScroll = (field, state) => {
    if (!state.overlay) return;
    state.overlay.scrollTop = field.scrollTop;
    state.overlay.scrollLeft = field.scrollLeft;
  };

  const layout = (field, state) => {
    const overlay = ensureOverlay(field, state);
    if (!overlay) return;
    const style = getComputedStyle(field);
    for (const property of STYLE_PROPERTIES) overlay.style[property] = style[property];
    overlay.style.position = "absolute";
    overlay.style.display = "block";
    overlay.style.boxSizing = "border-box";
    overlay.style.overflow = "hidden";
    overlay.style.whiteSpace = field instanceof HTMLTextAreaElement ? "pre-wrap" : "pre";
    overlay.style.overflowWrap = "break-word";
    overlay.style.background = "transparent";
    overlay.style.borderStyle = "solid";
    overlay.style.borderColor = "transparent";
    overlay.style.color = "transparent";
    overlay.style.pointerEvents = "none";
    overlay.style.userSelect = "none";
    overlay.style.zIndex = "2";
    overlay.style.margin = "0";
    overlay.style.top = `${field.offsetTop}px`;
    overlay.style.left = `${field.offsetLeft}px`;
    overlay.style.width = `${field.offsetWidth}px`;
    overlay.style.height = `${field.offsetHeight}px`;
    const scrollbar = field.offsetWidth - field.clientWidth
      - Number.parseFloat(style.borderLeftWidth || "0")
      - Number.parseFloat(style.borderRightWidth || "0");
    if (field instanceof HTMLTextAreaElement && scrollbar > 0) {
      const paddingRight = Number.parseFloat(style.paddingRight || "0");
      overlay.style.paddingRight = `${paddingRight + scrollbar}px`;
    }
    if (field instanceof HTMLInputElement) {
      const contentHeight = field.clientHeight
        - Number.parseFloat(style.paddingTop || "0")
        - Number.parseFloat(style.paddingBottom || "0");
      overlay.style.lineHeight = `${Math.max(contentHeight, 0)}px`;
    }
    syncScroll(field, state);
  };

  const clearMarks = state => {
    state.overlay?.replaceChildren();
  };

  const hide = state => {
    hideHint(state);
    clearMarks(state);
  };

  const renderMarks = (field, state, marks) => {
    const overlay = ensureOverlay(field, state);
    if (!overlay) return;
    layout(field, state);
    const value = field.value;
    const parts = [];
    let cursor = 0;
    const sorted = (Array.isArray(marks) ? marks : [])
      .filter(mark => mark && mark.text === 0 && Number.isInteger(mark.start) && Number.isInteger(mark.length))
      .filter(mark => mark.start >= 0 && mark.length > 0 && mark.start + mark.length <= value.length)
      .sort((left, right) => left.start - right.start);
    for (const mark of sorted) {
      const start = Math.max(mark.start, cursor);
      const end = Math.min(mark.start + mark.length, value.length);
      if (end <= start) continue;
      if (start > cursor) parts.push(document.createTextNode(value.slice(cursor, start)));
      const span = document.createElement("span");
      span.className = "spellcheck-mark";
      span.textContent = value.slice(start, end);
      parts.push(span);
      cursor = end;
    }
    if (cursor < value.length) parts.push(document.createTextNode(value.slice(cursor)));
    overlay.replaceChildren(...parts);
    syncScroll(field, state);
  };

  const formatIssue = issue => issue.suggestions?.length
    ? `«${issue.word}» → ${issue.suggestions.join(", ")}`
    : `«${issue.word}»`;

  const render = (field, state, issues, marks) => {
    renderMarks(field, state, marks);
    if (!issues.length) { hideHint(state); return; }
    const hint = hintFor(field, state);
    const shown = issues.slice(0, SHOWN_ISSUES).map(formatIssue).join("; ");
    const rest = issues.length > SHOWN_ISSUES ? ` и ещё ${issues.length - SHOWN_ISSUES}` : "";
    hint.textContent = `Возможно, ошибка: ${shown}${rest}.`;
    hint.hidden = false;
  };

  const abort = state => {
    state.controller?.abort();
    state.controller = null;
  };

  const check = async field => {
    const state = states.get(field);
    if (!state || !field.isConnected || !isField(field)) { if (state) hide(state); return; }
    const value = field.value;
    if (!value.trim()) { hide(state); state.lastChecked = ""; abort(state); return; }
    if (value === state.lastChecked) return;

    abort(state);
    const controller = new AbortController();
    state.controller = controller;
    try {
      const token = antiforgeryToken();
      const response = await fetch(ENDPOINT, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { RequestVerificationToken: token } : {})
        },
        body: JSON.stringify({ texts: [value] }),
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`Spellcheck failed: ${response.status}`);
      const result = await response.json();
      if (field.value !== value) return;
      state.lastChecked = value;
      render(
        field,
        state,
        Array.isArray(result.issues) ? result.issues : [],
        Array.isArray(result.marks) ? result.marks : []
      );
    } catch (error) {
      if (error?.name !== "AbortError") state.lastChecked = null;
    } finally {
      if (state.controller === controller) state.controller = null;
    }
  };

  const schedule = field => {
    const state = states.get(field);
    if (!state) return;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => void check(field), DEBOUNCE);
  };

  const attach = field => {
    if (!isField(field) || field.dataset.ossetianSpellcheck === "done") return;
    field.dataset.ossetianSpellcheck = "done";
    const state = {
      field,
      timer: null,
      controller: null,
      hint: null,
      overlay: null,
      wrapper: null,
      lastChecked: null,
      resizeObserver: null
    };
    states.set(field, state);
    if (typeof ResizeObserver === "function") {
      state.resizeObserver = new ResizeObserver(() => layout(field, state));
      state.resizeObserver.observe(field);
    }
    field.addEventListener("input", event => {
      if (event.isComposing) return;
      hide(state);
      schedule(field);
    });
    field.addEventListener("blur", () => {
      clearTimeout(state.timer);
      void check(field);
    });
    field.addEventListener("scroll", () => syncScroll(field, state));
    layout(field, state);
  };

  const scan = root => {
    if (!(root instanceof Element)) return;
    attach(root);
    root.querySelectorAll("[data-ossetian]").forEach(attach);
  };

  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "childList") record.addedNodes.forEach(scan);
      else attach(record.target);
    }
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-ossetian"]
  });
  scan(document.documentElement);
})();
