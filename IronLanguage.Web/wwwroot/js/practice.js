(window.AdamExercisePlayers ??= {}).translation = function (root, embedded) {
  const ui = window.AdamText ?? String;
  const ux = window.AdamExerciseUx;
  const kind = root.dataset.kind;
  const lessonUrl = root.dataset.startUrl;
  const preview = root.dataset.editorStart;
  const restart = root.querySelector('#exercise-preview-retry');
  if (preview) {
    let previewAttemptId;
    embedded = {
      load: async () => {
        const data = await AdamApi(preview, { method: "POST" });
        previewAttemptId = data.attemptId;
        return data;
      },
      saveDraft: () => {},
      answer: tokenIndices => AdamApi(`/editor/preview/translation/sessions/${previewAttemptId}/answer`, {
        method: "POST", body: JSON.stringify({ tokenIndices })
      })
    };
  }
  const inLesson = Boolean(embedded || lessonUrl);
  const video = kind === "video";
  const puzzle = kind === "audio" || video;
  const wrongWords = new Set();
  const $ = id => root.querySelector("#" + id);
  const status = $("exercise-status");
  const list = $("exercise-list");
  const play = $("exercise-play");
  const picked = $("exercise-picked");
  const tiles = $("exercise-tiles");
  const tileBank = $("exercise-tile-bank");
  const tilesBlock = $("exercise-tiles-block");
  const stepsBlock = $("exercise-steps");
  const slots = $("exercise-step-slots");
  const options = $("exercise-options");
  const progress = $("exercise-progress");
  const hint = $("exercise-hint");
  const eyebrow = $("exercise-eyebrow");
  const result = $("exercise-result");
  const media = $(video ? "exercise-video" : "exercise-audio");
  const readyToPlay = () => !media.error && media.readyState >= 2 && (!video || media.videoWidth > 0);
  const actionsBar = $("exercise-actions");
  const submit = $("exercise-submit");
  const clear = $("exercise-clear");
  let card, attemptId, indices = [], submitted = false, checking = false, generation = 0, pendingDraft = Promise.resolve();
  let listScroll = 0, listTrigger;

  const button = (label, action, className = "button secondary") => {
    const b = document.createElement("button"); b.type = "button"; b.className = className; b.textContent = label; b.addEventListener("click", action); return b;
  };
  const lowercaseWord = value => value.toLocaleLowerCase("ru").replaceAll("æ", "ӕ");
  const norm = value => value.trim().replace(/\s+/g, " ").toUpperCase();
  const render = () => { if (puzzle) renderSteps(); else renderTiles(); };
  async function load() {
    window.AdamExerciseUx.catalogLoading(status);
    try {
      const data = await AdamApi("/catalog");
      const exercises = data.exercises.filter(x => x.kind === kind);
      list.replaceChildren();
      for (const item of exercises) {
        list.append(ux.card(item, item.russianPrompt, event => {
          listTrigger = event.currentTarget;
          listScroll = window.scrollY;
          start(item.id);
        }));
      }
      window.AdamExerciseUx.catalog(status, exercises.length ? "" : ui('Пока нет проверенных материалов для этого раздела.'));
    } catch (error) {
      console.error(error);
      window.AdamExerciseUx.catalog(status, ui('Не удалось загрузить задания.'), load);
    }
  }
  async function start(id) {
    const request = ++generation;
    checking = false;
    if (restart) restart.hidden = true;
    try {
      const data = embedded ? await embedded.load() : lessonUrl ? await AdamApi(lessonUrl.replace(/^\/api\/v1/, "")) : await AdamApi(`/exercises/${id}/attempts`, { method: "POST" });
      if (request !== generation || !root.isConnected) return;
      card = puzzle ? {
        ...data.card,
        tokens: data.card.tokens.map(lowercaseWord),
        steps: data.card.steps.map(options => options.map(lowercaseWord))
      } : data.card;
      attemptId = data.attemptId; submitted = false;
      const draft = data.draftIndices || [];
      indices = puzzle ? (draft.every((value, position) => value === position) ? [...draft] : []) : [...draft];
      list.hidden = true; play.hidden = false; result.textContent = ""; result.classList.remove("exercise-feedback", "is-correct", "is-incorrect"); status.textContent = ""; clear.hidden = false;
      picked.classList.remove("is-correct", "show-correct-transition");
      $("exercise-words").replaceChildren();
      actionsBar.hidden = false;
      play.removeAttribute("aria-busy");
      eyebrow.hidden = !puzzle; if (puzzle) ux.label('ПЕРЕВОД', eyebrow);
      $("exercise-prompt").textContent = card.russianPrompt;
      ux.illustration($("exercise-illustration"), card.illustrations, card.russianPrompt, embedded, "attempt", attemptId);
      tilesBlock.hidden = puzzle; stepsBlock.hidden = !puzzle;
      wrongWords.clear();
      hint.hidden = true;
      submit.hidden = puzzle; ux.label('Проверить ответ', submit);
      media.hidden = !puzzle; $("exercise-audio-error").hidden = true;
      if (puzzle && card.audioPath) { media.src = card.audioPath; media.load(); if (!embedded && !video) media.play().catch(() => {}); }
      else if (puzzle) { media.hidden = true; $("exercise-audio-error").hidden = false; }
      render();
      if (!inLesson) {
        const prompt = $("exercise-prompt");
        prompt.tabIndex = -1;
        prompt.focus();
      }
      if (data.completed && data.result) showAnswer(data.result);
      if (puzzle && indices.length === card.tokens.length && indices.length && readyToPlay()) submitAnswer();
    } catch (error) { if (request !== generation || !root.isConnected) return; status.textContent = lessonUrl ? "Не удалось загрузить задание. Обновите страницу или вернитесь к содержанию курса." : error.message; }
  }
  function renderTiles() {
    picked.replaceChildren(); tiles.replaceChildren();
    const tile = (index, position) => {
      const selected = position !== undefined;
      const control = button(card.tokens[index], event => moveTile(index, position, event.detail === 0),
        selected ? "word-tile selected" : "word-tile");
      control.dataset.tokenIndex = index;
      control.disabled = submitted || checking;
      return control;
    };
    indices.forEach((index, position) => picked.append(tile(index, position)));
    card.tokens.forEach((_, index) => { if (!indices.includes(index)) tiles.append(tile(index)); });
    tileBank.hidden = submitted;
    submit.disabled = indices.length < (embedded ? 1 : 2) || submitted || checking;
    clear.disabled = !indices.length || submitted || checking;
  }
  function moveTile(index, position, keyboard) {
    if (submitted || checking) return;
    const selected = position !== undefined;
    const source = selected ? picked : tiles;
    const oldPosition = [...source.children].findIndex(tile => Number(tile.dataset.tokenIndex) === index);
    if (selected) indices.splice(position, 1);
    else indices.push(index);
    renderTiles();
    ux.reveal((selected ? tiles : picked).querySelector(`[data-token-index="${index}"]`));
    if (keyboard) {
      const next = source.children[Math.min(oldPosition, source.children.length - 1)] ||
        (submit.disabled ? picked.lastElementChild : submit);
      next?.focus({ preventScroll: true });
    }
    saveDraft();
  }
  function renderSteps() {
    slots.replaceChildren();
    indices.forEach(index => {
      const slot = document.createElement("span"); slot.className = "word-tile selected"; slot.textContent = card.tokens[index]; slots.append(slot);
    });
    const step = indices.length;
    progress.hidden = submitted;
    if (step < card.tokens.length) progress.replaceChildren(ux.label('Слово'), ` ${step + 1}`, ux.label(' из '), String(card.tokens.length));
    else progress.replaceChildren(ux.label('Фраза собрана.'));
    $("exercise-options-label").hidden = step >= card.tokens.length;
    options.replaceChildren();
    const ready = readyToPlay();
    if (step < card.tokens.length) {
      const choices = card.steps && card.steps[step] ? card.steps[step] : [card.tokens[step]];
      choices.forEach(word => {
        const choice = button(word, event => pick(word, step, event.detail === 0), "word-tile");
        choice.disabled = submitted || checking || !ready || wrongWords.has(word);
        choice.classList.toggle("is-wrong", wrongWords.has(word));
        if (video && wrongWords.size >= 2 && norm(word) === norm(card.tokens[step]))
          choice.classList.add("is-hint");
        options.append(choice);
      });
    }
    clear.disabled = !indices.length || submitted || checking;
  }
  function pick(word, step, keyboard) {
    if (submitted || checking || step !== indices.length || wrongWords.has(word) || !readyToPlay()) return;
    if (norm(word) === norm(card.tokens[step])) {
      wrongWords.clear();
      hint.hidden = true;
      indices.push(step);
      renderSteps();
      ux.reveal(slots.lastElementChild);
      if (keyboard) options.querySelector("button:enabled")?.focus({ preventScroll: true });
      saveDraft();
      if (indices.length === card.tokens.length) submitAnswer();
      return;
    }
    wrongWords.add(word);
    hint.hidden = false;
    hint.textContent = "Неверный вариант. Выберите другой.";
    if (video && wrongWords.size >= 2) {
      const expected = card.tokens[step];
      hint.textContent = "Подсказка: выберите «" + expected + "».";
      Array.from(options.children).find(button => norm(button.textContent) === norm(expected))?.classList.add("is-hint");
    }
    const choice = Array.from(options.children).find(element => element.textContent === word && !element.disabled);
    if (choice) {
      choice.disabled = true;
      choice.classList.add("is-wrong");
      ux.reveal(choice, 120, 0);
      if (keyboard) options.querySelector("button:enabled")?.focus({ preventScroll: true });
    }
  }
  $("exercise-audio-retry").addEventListener("click", () => {
    if (card?.audioPath) media.load();
  });
  media.addEventListener("error", () => {
    if (!puzzle || !card) return;
    $("exercise-audio-error").hidden = false;
    renderSteps();
  });
  media.addEventListener("canplay", () => {
    if (!puzzle || !card) return;
    $("exercise-audio-error").hidden = readyToPlay();
    renderSteps();
    if (readyToPlay() && !submitted && indices.length > 0 && indices.length === card.tokens.length) submitAnswer();
  });
  function saveDraft() {
    if (!AdamAuthenticated && !inLesson) return;
    const current = [...indices], id = attemptId, request = generation;
    const draftUrl = embedded ? null : AdamAuthenticated ? `/attempts/${id}/draft` : lessonUrl.replace(/\/exercise(?=\?|$)/, "/draft").replace(/^\/api\/v1/, "");
    pendingDraft = pendingDraft.catch(() => {}).then(() => embedded ? embedded.saveDraft(current) : AdamApi(draftUrl, { method: "PUT", body: JSON.stringify({ tokenIndices: current }) }))
      .catch(() => {
        if (request === generation && root.isConnected) status.textContent = "Не удалось сохранить выбранные слова.";
      });
  }
  async function submitAnswer() {
    if (submitted || checking) return;
    if (puzzle && !readyToPlay()) { $("exercise-audio-error").hidden = false; return; }
    const request = generation, id = attemptId, selection = [...indices];
    const current = () => request === generation && root.isConnected;
    checking = true;
    result.replaceChildren(ux.label('Проверяем…'));
    play.setAttribute("aria-busy", "true");
    render();
    try {
      await pendingDraft;
      if (!current()) return;
      const answer = embedded ? await embedded.answer(selection) : await AdamApi(`/attempts/${id}/answer`, { method: "POST", body: JSON.stringify({ tokenIndices: selection }) });
      if (!current()) return;
      showAnswer(answer, true);
      if (!puzzle && answer.correct) ux.reveal(result, 180, 0);
      else if (!inLesson) ux.reveal(result);
      result.focus({ preventScroll: inLesson });
    } catch (error) {
      if (!current()) return;
      result.classList.remove("exercise-feedback", "is-correct", "is-incorrect");
      result.replaceChildren(ux.label('Не удалось проверить ответ. Попробуйте ещё раз.'));
      if (puzzle && indices.length === card.tokens.length) {
        submit.hidden = false; submit.disabled = false; ux.label('Отправить ответ', submit);
      }
    } finally {
      if (current()) {
        checking = false;
        play.removeAttribute("aria-busy");
        if (!submitted) {
          render();
          submit.focus({ preventScroll: true });
        }
      }
    }
  }
  function showAnswer(answer, justSubmitted = false) {
      submitted = true;
      if (restart) restart.hidden = false;
      if (!puzzle && answer.correct) {
        picked.classList.toggle("show-correct-transition", justSubmitted);
        picked.classList.add("is-correct");
      }
      submit.hidden = true; submit.disabled = true;
      actionsBar.hidden = true;
      hint.hidden = true; clear.hidden = true;
      render();
      result.classList.add("exercise-feedback", answer.correct ? "is-correct" : "is-incorrect");
      const line = answer.correct
        ? ux.message(ux.label(puzzle ? 'Верно!' : 'Отлично! Фраза собрана верно.'))
        : ux.message(ux.label('Пока неверно.'), ' ', ux.label('Правильный ответ'),
          `: ${puzzle ? lowercaseWord(answer.expectedAnswer) : answer.expectedAnswer}.`);
      if (answer.explanation?.trim()) line.append(' ', answer.explanation);
      result.replaceChildren(line);
      if (!inLesson) result.append(ux.label(video ? 'К видеопазлам' : puzzle ? 'К аудиопазлам' : 'К заданиям «Собери фразу»', button('', back)));
      const words = $("exercise-words"); words.replaceChildren();
      for (const word of card.words) {
        const el = document.createElement("div"); el.className = "feature-card";
        const title = document.createElement("h3"); title.textContent = `${lowercaseWord(word.ossetian)} — ${word.russian}`;
        el.append(title);
        if (AdamAuthenticated) {
          const save = button(ui('В мой словарь'), async () => {
          try { await AdamApi(`/vocabulary/${word.id}`, { method: "POST" }); status.replaceChildren(ux.label('Слово сохранено.')); }
          catch (error) { status.textContent = error.message; }
          });
          AdamSavedWordButton(save, `/vocabulary/${word.id}`);
          el.append(save);
        }
        words.append(el);
      }
  }
  submit.addEventListener("click", submitAnswer);
  function back() {
    generation++;
    card = null;
    media.pause();
    status.textContent = "";
    play.hidden = true;
    list.hidden = false;
    document.dispatchEvent(new Event("adam:restore-practice-layout"));
    listTrigger?.focus({ preventScroll: true });
    window.scrollTo({ top: listScroll, behavior: "instant" });
  }
  $("exercise-back").addEventListener("click", event => { event.preventDefault(); back(); });
  clear.addEventListener("click", () => {
    if (submitted || checking) return;
    indices = []; wrongWords.clear(); hint.hidden = true;
    render(); saveDraft();
  });
  restart?.addEventListener("click", () => start());
  if (inLesson) start(); else load();
  return () => { generation++; card = null; media.pause(); };
};
window.AdamExercisePlayers.audio = window.AdamExercisePlayers.translation;
window.AdamExercisePlayers.video = window.AdamExercisePlayers.translation;
(() => {
  const root = document.getElementById("exercise-app");
  if (root) window.AdamExercisePlayers.translation(root);
})();
