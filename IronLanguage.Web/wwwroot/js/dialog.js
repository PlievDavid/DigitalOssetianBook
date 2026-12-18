(window.AdamExercisePlayers ??= {}).dialogue = function (root, embedded) {
  const ui = window.AdamText ?? String;
  const lessonUrl = root.dataset.startUrl;
  const inLesson = Boolean(embedded || lessonUrl);
  const events = new AbortController();
  const $ = id => root.querySelector("#" + id);
  const status = $("dialog-status");
  const list = $("dialog-list");
  const play = $("dialog-play");
  const feed = $("dialog-feed");
  const cast = $("dialog-cast");
  const actors = new Map();
  const hintBox = $("dialog-hint");
  const result = $("dialog-result");
  const summaryBox = $("dialog-summary");
  const composer = $("dialog-composer");
  const optionsBox = $("dialog-options");
  const input = $("dialog-input");
  const guidance = $("comic-guidance");
  const sendButton = $("dialog-send");
  const skipButton = $("dialog-skip");
  const wordPopup = $("dialog-word-popup");
  let session = null;
  let busy = false;
  let lastValue = "";
  let meanings = new Map();
  let generation = 0;
  let controller = null;

  const isStale = token => token !== generation;

  function cancelPending() {
    generation++;
    if (controller) { controller.abort(); controller = null; }
  }

  const syncActions = $("dialog-sync-actions");

  function hideSyncActions() {
    if (!syncActions) return;
    syncActions.hidden = true;
    syncActions.replaceChildren();
  }

  function showSyncError(captured, token, message) {
    if (!syncActions) { status.textContent = message; return; }
    syncActions.hidden = false;
    syncActions.replaceChildren(
      button("Обновить диалог", async () => {
        syncActions.replaceChildren();
        const ok = await resync(captured, token);
        if (!ok && !isStale(token)) showSyncError(captured, token, "Не удалось загрузить состояние диалога.");
      }, "button primary"),
      button(ui('К списку'), back, "button secondary")
    );
    status.textContent = message;
  }

  async function resync(captured, token) {
    if (!captured || !captured.sessionId) return false;
    try {
      const fresh = embedded ? await embedded.resync() : await AdamApi(`/dialogs/sessions/${captured.sessionId}`);
      if (isStale(token)) return false;
      if (!session || session.sessionId !== fresh.sessionId) return false;
      session = fresh;
      closeWord();
      rememberDictionary(fresh);
      renderCast();
      feed.replaceChildren();
      renderLines(fresh.lines, null, true);
      updateCounters();
      if (fresh.finished) renderSummary(); else renderTurn();
      hideSyncActions();
      setBusy(false);
      return true;
    } catch (error) {
      if (!isStale(token)) showSyncError(captured, token, error.message);
      return false;
    }
  }

  const button = (label, action, className = "button secondary") => {
    const b = document.createElement("button"); b.type = "button"; b.className = className;
    b.textContent = label; b.addEventListener("click", action); return b;
  };

  async function load() {
    window.AdamExerciseUx.catalogLoading(status);
    try {
      const [dialogs, history] = await Promise.all([AdamApi("/dialogs"), (AdamAuthenticated ? AdamApi("/dialogs/sessions/history") : Promise.resolve([]))]);
      list.replaceChildren();
      for (const item of dialogs) {
        const subtitle = `${ui(item.comic ? "КОМИКС" : "ДИАЛОГ")} · ${ui("УРОВЕНЬ")} ${item.level}`;
        list.append(window.AdamExerciseUx.card(item, item.title, () => start(item.id), subtitle));
      }
      renderHistory(history);
      window.AdamExerciseUx.catalog(status, dialogs.length ? "" : ui('Пока нет опубликованных диалогов.'));
    } catch (error) {
      console.error(error);
      window.AdamExerciseUx.catalog(status, ui('Не удалось загрузить задания.'), load);
    }
  }

  function renderHistory(history) {
    if (!AdamAuthenticated) return;
    const block = $("dialog-history");
    block.replaceChildren();
    if (!history.length) {
      const empty = document.createElement("p"); empty.className = "field-help";
      empty.textContent = "Пройденных диалогов пока нет.";
      block.append(empty); return;
    }
    for (const item of history) {
      const row = document.createElement("div"); row.className = "dialog-history-row";
      const date = new Date(item.completedAt);
      const when = document.createElement("span"); when.textContent = date.toLocaleDateString("ru-RU");
      const title = document.createElement("strong"); title.textContent = item.title;
      const counters = document.createElement("span"); counters.className = "field-help";
      counters.textContent = `ходов ${item.turns} · ошибок ${item.errors} · подсказок ${item.hints}`;
      row.append(when, title, counters); block.append(row);
    }
  }

  async function start(id) {
    cancelPending();
    try {
      session = embedded ? await embedded.load() : lessonUrl ? await AdamApi(lessonUrl) : await AdamApi(`/dialogs/${id}/sessions`, { method: "POST" });
      hideSyncActions();
      list.hidden = true; if ($("dialog-history-block")) $("dialog-history-block").hidden = true; play.hidden = false;
      $("dialog-title").textContent = session.title;
      window.AdamExerciseUx.illustration($("dialog-illustration"), session.illustrations, session.title, embedded, "dialogue", session.sessionId);
      feed.replaceChildren(); result.textContent = ""; summaryBox.hidden = true;
      closeWord();
      meanings.clear();
      rememberDictionary(session);
      renderCast();
      renderLines(session.lines, null, true);
      renderTurn();
      updateCounters();
      status.textContent = "";
    } catch (error) {
      setBusy(false);
      status.textContent = error.message;
    }
  }

  function rememberDictionary(source) {
    for (const meaning of (source && source.dictionary) || []) meanings.set(meaning.id, meaning);
  }

  function closeWord() {
    if (!wordPopup) return;
    wordPopup.hidden = true; wordPopup.replaceChildren();
    feed.querySelectorAll(".dialog-current").forEach(node => node.classList.remove("dialog-current"));
  }

  function showWord(word, span) {
    if (!wordPopup) return;
    feed.querySelectorAll(".dialog-current").forEach(node => node.classList.remove("dialog-current"));
    if (span) span.classList.add("dialog-current");
    wordPopup.replaceChildren();
    const header = document.createElement("div"); header.className = "reader-popup-header";
    const heading = document.createElement("strong"); heading.textContent = word.text;
    const close = document.createElement("button"); close.type = "button"; close.textContent = "×";
    close.setAttribute("aria-label", ui('Закрыть перевод'));
    close.addEventListener("click", closeWord);
    header.append(heading, close); wordPopup.append(header);
    const entries = (word.matches || []).map(match => ({ match, meaning: meanings.get(match.senseId) }))
      .filter(entry => entry.meaning);
    for (const { match, meaning } of entries) {
      const entry = document.createElement("div"); entry.className = "reader-meaning";
      const title = document.createElement("strong");
      if (match.approximate) entry.dataset.suggestion = meaning.ossetian;
      title.textContent = `${match.approximate ? ui('Возможно: ') : ""}${meaning.ossetian} — ${meaning.russianHeadword}`;
      entry.append(title);
      if (meaning.note) { const note = document.createElement("p"); note.textContent = meaning.note; entry.append(note); }
      const save = button(ui('В мой словарь'), async () => {
        try {
          await AdamApi(`/vocabulary/dictionary/${meaning.id}`, { method: "POST" });
          save.textContent = ui('Сохранено'); save.disabled = true;
        } catch (error) { status.textContent = error.message; }
      }, "book-text-button");
      AdamSavedWordButton(save, `/vocabulary/dictionary/${meaning.id}`);
      if (AdamAuthenticated && !embedded?.preview) entry.append(save);
      wordPopup.append(entry);
    }
    if (!entries.length) {
      const missing = document.createElement("p");
      missing.textContent = ui('Перевод пока не найден в словаре.');
      wordPopup.append(missing);
    }
    window.AdamExerciseUx.compactSuggestions(wordPopup);
    wordPopup.hidden = false; wordPopup.scrollTop = 0;
  }

  function appendWords(bubble, line) {
    let cursor = 0;
    for (const word of line.words || []) {
      bubble.append(document.createTextNode(line.text.slice(cursor, word.position)));
      const span = document.createElement("span"); span.className = "dialog-word";
      span.dataset.word = word.text; span.dataset.position = String(word.position);
      span.textContent = word.text;
      span.tabIndex = 0;
      span.setAttribute("role", "button");
      span.setAttribute("aria-label", `Перевод слова ${word.text}`);
      span.addEventListener("click", () => showWord(word, span));
      span.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); showWord(word, span); }
      });
      bubble.append(span);
      cursor = word.position + word.text.length;
    }
    bubble.append(document.createTextNode(line.text.slice(cursor)));
  }

  function illustration(actor) {
    const image = document.createElement("img");
    image.alt = "";
    image.src = actor.image;
    return image;
  }

  function renderCast() {
    actors.clear();
    play.classList.toggle("is-comic", Boolean(session.comicCast));
    cast.hidden = !session.comicCast;
    cast.replaceChildren();
    for (const actor of session.comicCast || []) {
      actors.set(actor.id, actor);
      const role = document.createElement("span");
      role.setAttribute("role", "listitem");
      const player = actor.id === "student";
      role.className = player ? "comic-player" : "comic-actor";
      role.append(illustration(actor), player ? `Ваша роль: ${actor.name}` : actor.name);
      cast.append(role);
    }
    cast.scrollTop = 0;
  }

  function lineElement(line, correct) {
    const row = document.createElement("div");
    row.className = `dialog-line dialog-line--${line.side}` + (correct === true ? " is-right" : correct === false ? " is-wrong" : "");
    const bubble = document.createElement("div"); bubble.className = "dialog-bubble";
    const actor = actors.get(line.side === "student" ? "student" : line.characterId);
    if (actor) {
      const name = document.createElement("strong");
      name.className = "dialog-name";
      name.style.setProperty("--speaker-color", actor.color);
      name.textContent = line.side === "student" ? `${actor.name} (вы)` : actor.name;
      const text = document.createElement("span");
      text.className = "comic-speech";
      appendWords(text, line);
      bubble.append(name, text);
      row.append(illustration(actor), bubble);
    } else if (line.side === "npc") {
      const avatar = document.createElement("span"); avatar.className = "dialog-avatar";
      avatar.style.background = line.color;
      avatar.textContent = (line.name || "?").trim().charAt(0).toUpperCase();
      const name = document.createElement("strong"); name.className = "dialog-name"; name.textContent = line.name;
      bubble.append(name);
      appendWords(bubble, line);
      row.append(avatar, bubble);
    } else {
      appendWords(bubble, line);
      row.append(bubble);
    }
    return row;
  }

  const atLatest = () => feed.scrollHeight - feed.scrollTop - feed.clientHeight < 48;

  function renderLines(lines, correct, all, pendingRow = null) {
    const items = lines || [];
    const answerIndex = items.findIndex(line => line.side === "student");
    const follow = all || atLatest();
    let firstReply;
    items.forEach((line, index) => {
      const isAnswer = !all && index === answerIndex;
      if (isAnswer && pendingRow) {
        const bubble = pendingRow.querySelector(".comic-speech") || pendingRow.querySelector(".dialog-bubble");
        bubble.replaceChildren();
        appendWords(bubble, line);
        pendingRow.classList.remove("is-pending");
        pendingRow.classList.toggle("is-right", correct === true);
        pendingRow.classList.toggle("is-wrong", correct === false);
        return;
      }
      const row = lineElement(line, isAnswer ? correct : null);
      if (!all) row.classList.add("dialog-line--new");
      feed.append(row);
      // When restoring the full log, only replies after the last student line belong to this turn.
      if (all && line.side === "student") firstReply = null;
      if (line.side === "npc") firstReply ??= row;
    });
    if (answerIndex < 0) pendingRow?.remove();
    if (!actors.size || (all && session.finished)) {
      if (follow) feed.scrollTop = feed.scrollHeight;
      return;
    }
    const frame = firstReply ?? feed.lastElementChild;
    const turn = session.turn;
    // Wait for the choices to set the strip height, then keep it above the mobile navigation.
    requestAnimationFrame(() => {
      if (session?.turn !== turn || (busy && !session.finished) || !play.isConnected || events.signal.aborted) return;
      // Layout offsets ignore the entrance animation and work after reload with four choices.
      feed.scrollTop = frame && feed.contains(frame) ? frame.offsetTop - feed.firstElementChild.offsetTop : 0;
      const controls = session.finished ? summaryBox : composer;
      controls.scrollIntoView({ block: "nearest", behavior: "instant" });
      // If the whole turn cannot fit, keep the first new panel rather than the last option.
      if (firstReply) feed.scrollIntoView({ block: "nearest", behavior: "instant" });
    });
  }

  function updateCounters() {
    const c = session.counters;
    $("dialog-counters").textContent = `Попытки: ${c.attempts} · Ошибки: ${c.errors} · Подсказки: ${c.hints}`;
  }

  function renderTurn(previousLine) {
    hintBox.hidden = true;
    if (!session || session.finished) { composer.hidden = true; renderSummary(); return; }
    const turn = session.turn;
    if (!turn) { composer.hidden = true; return; }
    composer.hidden = false;
    summaryBox.hidden = true;
    const isChoice = actors.size > 0 || turn.kind === "choice";
    guidance.hidden = !turn.guided;
    if (turn.guided) guidance.textContent = turn.options.length === 1
      ? "Нажмите на реплику, чтобы продолжить." : "Выберите любую реплику героя.";
    optionsBox.hidden = !isChoice;
    input.hidden = isChoice;
    sendButton.hidden = isChoice;
    skipButton.hidden = !turn.skippable;
    if (isChoice && previousLine !== turn.line) {
      const shuffled = turn.options.map((text, index) => ({ text, index }))
        .sort(() => Math.random() - 0.5);
      optionsBox.replaceChildren(...shuffled.map(entry => {
        const b = button(entry.text, event => send(entry.text, false, event.detail === 0), "dialog-option");
        b.dataset.index = String(entry.index);
        return b;
      }));
      optionsBox.scrollTop = 0;
    } else if (!isChoice) {
      input.value = ""; input.focus();
    }
    setBusy(false);
  }

  function renderSummary() {
    composer.hidden = true; hintBox.hidden = true;
    const s = session.summary;
    summaryBox.hidden = false;
    summaryBox.replaceChildren();
    const text = document.createElement("p");
    text.textContent = s
      ? `Диалог пройден. Ходов: ${s.turns}, ошибок: ${s.errors}, подсказок: ${s.hints}.`
      : "Диалог уже завершён.";
    summaryBox.append(text);
    if (!inLesson) summaryBox.append(
      button(ui('Пройти заново'), () => start(session.dialogueId), "button primary"),
      button(ui('К списку'), back, "button secondary"));
  }

  function setBusy(value) {
    busy = value;
    sendButton.disabled = value;
    skipButton.disabled = value;
    input.disabled = value;
    optionsBox.querySelectorAll("button").forEach(b => { b.disabled = value; });
  }

  function commonPrefix(a, b) {
    let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return i;
  }
  function commonSuffix(a, b, from) {
    let i = 0; while (i < from && i < b.length && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
    return i;
  }

  function showHint(hint) {
    hintBox.hidden = false;
    hintBox.replaceChildren();
    const turn = session.turn;
    if (turn.kind === "choice") {
      const target = optionsBox.querySelector(`[data-index="${hint.correctIndex}"]`);
      if (target) target.classList.add("is-hint");
      const label = document.createElement("span");
      label.textContent = hint.stage >= 2 && hint.expected
        ? `Подсказка: верный ответ — ${hint.expected}.`
        : "Подсказка: верная кнопка выделена.";
      hintBox.append(label);
      return;
    }
    if (hint.stage === 1) {
      const label = document.createElement("span");
      label.textContent = `Подсказка: ответ начинается с «${hint.prefix}».`;
      hintBox.append(label);
      return;
    }
    const label = document.createElement("span");
    label.textContent = "Подсказка: правильный ответ — ";
    hintBox.append(label);
    const expected = hint.expected || "";
    const value = lastValue || "";
    const prefix = commonPrefix(expected, value);
    const suffix = commonSuffix(expected, value, expected.length - prefix);
    if (value && prefix + suffix < expected.length) {
      hintBox.append(document.createTextNode(expected.slice(0, prefix)));
      const mark = document.createElement("strong"); mark.className = "dialog-hint-diff";
      mark.textContent = expected.slice(prefix, expected.length - suffix);
      hintBox.append(mark, document.createTextNode(expected.slice(expected.length - suffix)));
    } else {
      const strong = document.createElement("strong"); strong.textContent = expected;
      hintBox.append(strong);
    }
  }

  async function send(value, skip = false, keyboard = false) {
    if (busy || !session || session.finished || !session.turn) return;
    const captured = { sessionId: session.sessionId, turnId: session.turn.line, guided: session.turn.guided };
    const token = generation;
    const current = new AbortController();
    controller = current;
    setBusy(true);
    result.classList.add("is-pending");
    result.textContent = "Отправляем…";
    const text = skip ? "" : (value || "").trim();
    let pendingRow = null;
    if (text) {
      const follow = atLatest();
      pendingRow = lineElement({ side: "student", text }, null);
      pendingRow.classList.add("dialog-line--new", "is-pending");
      feed.append(pendingRow);
      if (follow) feed.scrollTop = feed.scrollHeight;
    }
    try {
      const payload = { turnId: captured.turnId, value, skip };
      const response = embedded ? await embedded.answer(payload) : await AdamApi(`/dialogs/sessions/${captured.sessionId}/answer`, {
        method: "POST",
        signal: current.signal,
        body: JSON.stringify(payload)
      });
      if (isStale(token)) return;
      result.classList.remove("is-pending");
      result.textContent = "";
      lastValue = text;
      session.lines = session.lines.concat(response.lines);
      session.turn = response.turn;
      session.finished = response.finished;
      session.summary = response.summary;
      session.counters = response.counters;
      closeWord();
      rememberDictionary(response);
      renderLines(response.lines, captured.guided ? null : response.correct, false, pendingRow);
      updateCounters();
      if (response.finished) renderSummary(); else renderTurn(captured.turnId);
      if (keyboard && actors.size && !response.finished && response.correct)
        optionsBox.querySelector('button')?.focus({ preventScroll: true });
      if (!response.correct && !response.finished && actors.size)
        result.textContent = "Пока неверно. Попробуйте ещё раз.";
      if (response.correct) hintBox.hidden = true;
      else if (response.hint) showHint(response.hint);
    } catch (error) {
      pendingRow?.remove();
      if (isStale(token) || error.name === "AbortError") return;
      result.classList.remove("is-pending");
      controller = null;
      if (error.status === 409) {
        result.textContent = error.message;
        await resync(captured, token);
        return;
      }
      result.textContent = error.message;
      setBusy(false);
      if (!actors.size && !isChoice()) input.focus();
    } finally {
      if (!isStale(token) && controller === current) controller = null;
    }
  }

  const isChoice = () => session && session.turn && session.turn.kind === "choice";

  function back() {
    cancelPending();
    hideSyncActions();
    setBusy(false);
    closeWord();
    play.hidden = true; if ($("dialog-history-block")) $("dialog-history-block").hidden = false;
    session = null; window.AdamExerciseUx.returnToList(list, load);
  }

  sendButton.addEventListener("click", () => send(input.value));
  skipButton.addEventListener("click", () => send(null, true));
  input.addEventListener("keydown", event => { if (event.key === "Enter") send(input.value); });
  $("dialog-back-link").addEventListener("click", event => { event.preventDefault(); back(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") closeWord(); }, { signal: events.signal });
  if (inLesson) start(); else load();
  return () => { events.abort(); controller?.abort(); generation++; };
};
(() => {
  const root = document.getElementById("dialog-app");
  if (root && !root.closest('[data-practice-preview]')) window.AdamExercisePlayers.dialogue(root);
})();
