(window.AdamExercisePlayers ??= {}).listening = function (root, embedded) {
  const ui = window.AdamText ?? String;
  const $ = id => root.querySelector("#" + id);
  const ux = window.AdamExerciseUx;
  const apiPath = "/" + root.dataset.kind;
  const lessonPath = root.dataset.lessonPath;
  const status = $("listening-status");
  const list = $("listening-list");
  const play = $("listening-play");
  const question = $("listening-question");
  const audio = $("listening-audio");
  const audioError = $("listening-audio-error");
  const options = $("listening-options");
  const result = $("listening-result");
  const transcriptBlock = $("listening-transcript-block");
  const transcript = $("listening-transcript");
  const explanation = $("listening-explanation");
  const submit = $("choice-submit");
  const selected = new Set();
  let attemptId, card, chosenIndex = null, answer = null, checking = false, submitted = false, audioReady = !audio, generation = 0;

  async function load() {
    window.AdamExerciseUx.catalogLoading(status);
    try {
      const exercises = await AdamApi(apiPath);
      list.replaceChildren();
      list.hidden = exercises.length === 0;
      for (const item of exercises) {
        list.append(window.AdamExerciseUx.card(item, item.question, () => start(item.id)));
      }
      window.AdamExerciseUx.catalog(status, exercises.length ? "" : ui('Пока нет опубликованных заданий.'));
    } catch (error) {
      console.error(error);
      window.AdamExerciseUx.catalog(status, ui('Не удалось загрузить задания.'), load);
    }
  }

  async function start(id) {
    if (checking) return;
    checking = true;
    const request = ++generation;
    try {
      const data = embedded ? await embedded.load() : lessonPath ? await AdamApi(lessonPath) :
        await AdamApi(`${apiPath}/${id}/attempts`, { method: "POST" });
      if (request !== generation || !root.isConnected) return;
      card = data.card; attemptId = data.attemptId; selected.clear();
      chosenIndex = null; answer = null; submitted = false; audioReady = !audio;
      question.textContent = card.question;
      ux.illustration($("listening-illustration"), card.illustrations, card.question, embedded, "attempt", attemptId);
      list.hidden = true; play.hidden = false;
      status.textContent = ""; result.removeAttribute("lang"); result.textContent = ""; result.className = "";
      transcriptBlock.hidden = true; transcript.textContent = ""; explanation.hidden = true; explanation.textContent = "";
      if (audio) {
        audioError.hidden = true;
        audio.pause(); audio.hidden = false;
        if (card.audioPath) {
          audio.src = card.audioPath; audio.load();
          if (!embedded && !lessonPath) audio.play().catch(() => {});
        } else {
          audio.removeAttribute("src"); audio.hidden = true;
          audioError.hidden = false;
          audioReady = false;
        }
      }
      if (data.result) {
        const submittedIndices = Array.isArray(data.draftIndices) ? data.draftIndices : [];
        submittedIndices.forEach(index => selected.add(index));
        chosenIndex = submittedIndices[0] ?? null;
        showAnswer(data.result);
      }
      renderOptions();
    } catch (error) { status.textContent = error.message; }
    finally {
      if (request === generation && root.isConnected) { checking = false; renderOptions(); }
    }
  }

  // Keep options disabled until the recording can actually be played.
  function renderOptions() {
    options.replaceChildren();
    if (!card) return;
    if (submit) {
      submit.hidden = !card.multiple || submitted;
      submit.disabled = checking || selected.size === 0;
    }
    card.options.forEach((text, index) => {
      const option = document.createElement(card.multiple ? "label" : "button");
      option.type = "button";
      option.className = "listening-option";
      option.disabled = !audioReady || checking || submitted;
      const number = document.createElement("span"); number.className = "listening-option-number"; number.textContent = index + 1;
      const label = document.createElement("span"); label.textContent = text;
      if (card.multiple) {
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = selected.has(index);
        checkbox.disabled = checking || submitted;
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) selected.add(index);
          else selected.delete(index);
          submit.disabled = selected.size === 0;
        });
        option.classList.add("choice-checkbox-option");
        option.append(checkbox);
      } else {
        option.addEventListener("click", () => submitAnswer([index]));
        option.append(number);
      }
      option.append(label);
      if (checking && !submitted && index === chosenIndex) option.classList.add("is-pending");
      if (answer) {
        if ((answer.correctOptions ?? [answer.correctOption]).includes(index)) option.classList.add("is-correct");
        else if (card.multiple ? selected.has(index) : index === chosenIndex) option.classList.add("is-wrong");
      }
      options.append(option);
    });
  }

  submit?.addEventListener("click", () => submitAnswer([...selected]));

  async function submitAnswer(indices) {
    const [index] = indices;
    if (!card || submitted || checking || !audioReady) return;
    const request = generation;
    const current = () => request === generation && root.isConnected;
    checking = true; chosenIndex = index;
    ux.label('Проверяем…', result);
    renderOptions();
    try {
      const saved = embedded ? await embedded.answer(indices) : await AdamApi(`${apiPath}/attempts/${attemptId}/answer`, { method: "POST", body: JSON.stringify(audio ? { optionIndex: index } : { optionIndices: indices }) });
      if (!current()) return;
      showAnswer(saved);
      renderOptions();
      ux.reveal(options.querySelector(".is-correct"));
      ux.reveal(result);
      result.focus();
    } catch (error) {
      if (!current()) return;
      chosenIndex = null;
      result.className = "";
      ux.label('Не удалось проверить ответ. Выберите вариант ещё раз.', result);
    } finally {
      if (current()) {
        checking = false;
        if (!submitted) {
          renderOptions();
          (card.multiple ? submit : options.children[index])?.focus({ preventScroll: true });
        }
      }
    }
  }

  function showAnswer(saved) {
    answer = saved;
    submitted = true;
    result.className = answer.correct ? "exercise-feedback is-correct" : "exercise-feedback is-incorrect";
    if (answer.correct) {
      ux.label('Верно!', result);
    } else {
      result.removeAttribute("lang");
      result.replaceChildren(ux.message(ux.label('Неверно.'), ' ',
        ux.label(card.multiple ? 'Правильные ответы' : 'Правильный ответ'), `: ${answer.correctAnswer}.`));
    }
    if (answer.transcript && answer.transcript.trim()) {
      transcript.textContent = answer.transcript;
      transcriptBlock.hidden = false;
    }
    if (answer.explanation && answer.explanation.trim()) {
      explanation.textContent = answer.explanation;
      explanation.hidden = false;
    }
  }

  function back() {
    generation++;
    if (audio) { audio.pause(); audio.removeAttribute("src"); audio.load(); }
    audioReady = !audio;
    play.hidden = true; card = null; attemptId = null;
    chosenIndex = null; answer = null; submitted = false; checking = false;
    result.removeAttribute("lang"); result.textContent = ""; result.className = "";
    transcriptBlock.hidden = true; transcript.textContent = ""; explanation.hidden = true; explanation.textContent = "";
    options.replaceChildren();
    ux.returnToList(list, load);
  }

  $("listening-audio-retry")?.addEventListener("click", () => {
    if (card?.audioPath) audio.load();
  });
  audio?.addEventListener("canplay", () => {
    if (!card) return;
    audioReady = true; audioError.hidden = true;
    renderOptions();
  });
  audio?.addEventListener("canplaythrough", () => {
    if (!card) return;
    audioReady = true; audioError.hidden = true;
    renderOptions();
  });
  audio?.addEventListener("error", () => {
    if (!card) return;
    audioReady = false; audioError.hidden = false;
    renderOptions();
  });
  // «emptied» приходит и при смене src в start(), поэтому состояние сбрасываем только вне задания.
  audio?.addEventListener("emptied", () => {
    if (card) return;
    audioReady = !audio;
    renderOptions();
  });
  $("listening-back")?.addEventListener("click", event => { event.preventDefault(); back(); });
  if (embedded || lessonPath) start();
  else load();
  return () => { generation++; card = null; audio?.pause(); };
};
(() => {
  const root = document.getElementById("listening-app");
  if (root && !root.closest('[data-practice-preview]')) window.AdamExercisePlayers.listening(root);
})();
window.AdamExercisePlayers.choice = window.AdamExercisePlayers.listening;
