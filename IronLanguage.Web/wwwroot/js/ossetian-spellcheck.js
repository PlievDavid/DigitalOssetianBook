(() => {
  const ENDPOINT = "/api/v1/editor/spellcheck";
  const DEBOUNCE = 900;
  const SHOWN_ISSUES = 3;
  const states = new WeakMap();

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
    if (state.hint?.isConnected) return state.hint;
    const hint = document.createElement("span");
    hint.className = "spellcheck-hint";
    hint.setAttribute("role", "status");
    hint.setAttribute("aria-live", "polite");
    hint.hidden = true;
    (field.closest(".letter-field") || field).insertAdjacentElement("afterend", hint);
    state.hint = hint;
    return hint;
  };

  const hide = state => {
    if (!state.hint) return;
    state.hint.hidden = true;
    state.hint.textContent = "";
  };

  const formatIssue = issue => issue.suggestions?.length
    ? `«${issue.word}» → ${issue.suggestions.join(", ")}`
    : `«${issue.word}»`;

  const render = (field, state, issues) => {
    if (!issues.length) { hide(state); return; }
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
    const value = field.value.trim();
    if (!value) { hide(state); state.lastChecked = ""; abort(state); return; }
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
      if (field.value.trim() !== value) return;
      state.lastChecked = value;
      render(field, state, Array.isArray(result.issues) ? result.issues : []);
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
    states.set(field, { timer: null, controller: null, hint: null, lastChecked: null });
    field.addEventListener("input", event => {
      if (event.isComposing) return;
      schedule(field);
    });
    field.addEventListener("blur", () => {
      const state = states.get(field);
      if (!state) return;
      clearTimeout(state.timer);
      void check(field);
    });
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
