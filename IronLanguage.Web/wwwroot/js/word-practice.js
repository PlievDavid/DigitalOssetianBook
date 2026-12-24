(() => {
  const ui = window.AdamText ?? String;
  const root = document.getElementById('spaced-review'); if (!root) return;
  const el = id => document.getElementById(id);
  const status = el('review-status');
  const settings = el('review-settings');
  const settingsForm = el('review-settings-form');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let session = null, busy = false, summary = null;
  let optionAnimation;
  const setText = (id, text) => { el(id).textContent = text; };
  const post = (path, body) => AdamApi(`/word-review/${path}`, { method: 'POST', body: JSON.stringify(body) });
  function lock(value) {
    busy = value; root.setAttribute('aria-busy', String(value));
    root.querySelectorAll('button,input').forEach(control => {
      if (value) { control.dataset.wasDisabled = String(control.disabled); control.disabled = true; }
      else { control.disabled = control.dataset.wasDisabled === 'true'; delete control.dataset.wasDisabled; }
    });
  }
  async function work(action) {
    if (busy) return;
    status.textContent = ''; el('review-retry').hidden = true; lock(true);
    try { await action(); }
    catch (error) {
      status.textContent = error.status ? error.message
        : 'Не удалось получить ответ сервера. Проверь связь и обнови занятие.';
      el('review-retry').hidden = false;
      setTimeout(() => el('review-retry').focus(), 0);
    }
    finally { lock(false); configureMode(); }
  }
  const { when, describe, watch } = AdamReviewPlan;
  const replace = el('review-replace');
  const modes = { due: 'Повторение', new: 'Первое знакомство', mixed: 'Всё вместе' };
  const selectedMode = () => root.querySelector('input[name=mode]:checked').value;
  const modeCount = mode => mode === 'mixed' ? summary.due + summary.new : summary[mode];

  function primary(id, active) {
    el(id).classList.toggle('primary', active);
    el(id).classList.toggle('secondary', !active);
  }
  function configureMode() {
    if (!summary || root.dataset.view !== 'start') return;
    const available = modeCount('mixed') > 0;
    const active = !!session?.card;
    const chosen = selectedMode();
    const mode = modeCount(chosen) ? chosen : summary.due ? 'due' : 'new';
    root.querySelectorAll('input[name=mode]').forEach(input => {
      input.checked = input.value === mode;
      input.disabled = busy || !modeCount(input.value);
    });
    el('review-continue').hidden = !active;
    if (active) setText('review-continue-step', `${modes[session.mode]} · шаг ${session.index + 1}`);
    setText('review-legend', active ? 'Другое занятие' : 'Что доступно сейчас');
    root.querySelector('.review-modes').hidden = !available;
    el('review-empty').hidden = available || active;
    setText('review-empty', summary.total ? 'Сейчас нет заданий' : 'Начни со слов');
    el('review-begin').hidden = !available;
    el('review-add-words').hidden = available;
    primary('review-begin', !active);
    primary('review-add-words', !active);
    window.AdamExerciseUx.label(active ? 'Начать другое занятие' : 'Начать занятие', el('review-begin'));

    const note = !available ? describe(summary)
      : modeCount(mode) > 100 ? 'За одно занятие пройдёшь часть слов. Остальные останутся на потом.'
      : mode === 'mixed' && summary.due && summary.new ? 'Повторение чередуется с новыми карточками.'
      : mode === 'new' || !summary.due ? 'Открой перевод и отметь, знаешь ли ты это слово.'
      : 'У каждого направления перевода свой срок повторения.';
    const next = available && !summary.due && when(summary.nextDue);
    setText('review-start-note', next ? `${note} Ближайший повтор — ${next}.` : note);
  }
  function updatePlan(data) {
    summary = data;
    const plural = new Intl.PluralRules(document.documentElement.dataset.formatLocale || 'ru-RU');
    const words = n => `${n} ${{ one: ui('слово'), few: ui('слова'), many: ui('слов'), other: ui('слов') }[plural.select(n)]}`;
    watch(data, refreshPlan);
    for (const mode of Object.keys(modes)) setText('review-count-' + mode, words(modeCount(mode)));
    if (root.dataset.view === 'finish') {
      const more = modeCount('mixed') > 0;
      setText('review-finish-plan', describe(summary));
      el('review-again').hidden = !more;
      primary('review-again', more);
      primary('review-to-words', !more);
    } else if (!busy) configureMode();
  }
  const planError = 'Не удалось обновить расписание.';
  async function refreshPlan() {
    // Don't disturb answers, the mode under confirmation or a more recent request.
    if (!summary || busy || replace.open || root.dataset.view === 'study') return;
    const previous = summary;
    try {
      const data = await AdamApi('/word-review/summary');
      if (previous !== summary || busy || replace.open || root.dataset.view === 'study') return;
      if (status.textContent === planError) {
        status.textContent = '';
        el('review-retry').hidden = true;
      }
      updatePlan(data);
    } catch {
      if (previous === summary && !busy && root.dataset.view !== 'study') {
        status.textContent = planError;
        el('review-retry').hidden = false;
      }
    }
  }
  replace.addEventListener('close', () => {
    if (summary?.nextDue && !when(summary.nextDue)) refreshPlan();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshPlan(); });
  window.addEventListener('pageshow', event => { if (event.persisted) refreshPlan(); });

  async function showStart(message = '') {
    const [data, current] = await Promise.all([AdamApi('/word-review/summary'), AdamApi('/word-review/session')]);
    const initial = !summary;
    session = current;
    root.dataset.view = 'start';
    el('review-start').hidden = false; el('review-study').hidden = true; el('review-finish').hidden = true;
    if (initial && (!data.due || !data.new)) root.querySelector(`input[name=mode][value="${data.due ? 'due' : 'new'}"]`).checked = true;
    updatePlan(data);
    status.textContent = message;
    if (!initial) setTimeout(() => {
      const button = session?.card ? 'review-resume' : modeCount('mixed') ? 'review-begin' : 'review-add-words';
      el(button).focus();
    }, 0);
  }
  function feedback(card, result, correction) {
    const line = el('review-feedback');
    line.replaceChildren();
    const schedule = el('review-schedule');
    line.hidden = !result || card.kind === 'cards';
    const next = line.hidden ? '' : when(result.nextDue);
    schedule.open = false;
    schedule.hidden = !next;
    if (line.hidden) return;
    const pairs = card.kind === 'pairs';
    el('review-pairs-schedule').hidden = !pairs;
    el('review-choice-schedule').hidden = !pairs && card.kind !== 'choice';
    const outcome = pairs ? `Верно: ${card.pairs.filter(p => p.correct).length} из ${card.pairs.length}.`
      : result.correct ? 'Верно!' : 'Ошибка.';
    const target = card.direction.startsWith('Русский') ? 'осетинский' : 'русский';
    const reminder = pairs ? 'Ближайший повтор в группе —' : `Повтори перевод на ${target}`;
    line.textContent = outcome + (next ? ` ${reminder} ${next}.` : '');
    if (correction) {
      const answer = document.createElement('span');
      answer.className = 'visually-hidden';
      answer.textContent = ' ' + correction;
      line.append(answer);
    }
  }
  function focusStep() {
    setTimeout(() => {
      if (!session?.card || root.dataset.view !== 'study') return;
      if (session.result) {
        el('review-next').focus({ preventScroll: true });
        root.querySelector('.review-step-actions').scrollIntoView({ block: 'nearest' });
      }
      else if (session.card.kind === 'input') el('review-input').focus();
      else if (session.card.kind === 'cards') el(session.revealed ? 'review-known' : 'review-flip').focus();
      else if (session.card.kind === 'pairs') AdamReviewPairs.focus();
      else root.querySelector('input[name=choice]')?.focus();
    }, 0);
  }
  function presentStep(unknown = false) {
    // Unlock the old controls before rendering, then keep the new state through
    // the end of the request/animation. Restoring the previous step is unsafe.
    lock(false);
    render(unknown);
    lock(true);
  }
  function render(unknown = false) {
    el('review-start').hidden = true;
    const card = session.card;
    root.dataset.view = card ? 'study' : 'finish';
    el('review-study').hidden = !card; el('review-finish').hidden = !!card;
    if (!card) {
      setText('review-total-correct', session.correct);
      setText('review-total-errors', session.errors);
      setText('review-total-skipped', session.skipped);
      el('review-totals').hidden = !(session.correct || session.errors || session.skipped);
      el('review-finish-note').hidden = !unknown;
      setText('review-finish-note', unknown ? '«Не знаю» не считается ошибкой. Слово осталось на повторение.' : '');
      setText('review-finish-plan', '');
      el('review-again').hidden = true;
      primary('review-to-words', true);
      el('review-finish-title').focus();
      return;
    }
    el('review-step').lang = ui.lang?.('Шаг') ?? 'ru';
    setText('review-step', `${ui('Шаг')} ${session.index + 1}`);
    const progress = el('review-word-progress');
    progress.max = Math.max(1, session.totalWords);
    progress.value = session.seenWords;
    const flash = card.kind === 'cards', pairs = card.kind === 'pairs', done = !!session.result;
    el('review-study').dataset.kind = card.kind;
    el('review-flashcard').hidden = !flash; el('review-check-form').hidden = flash || pairs;el('review-pairs').hidden = !pairs;
    if(pairs) AdamReviewPairs.render(card,done,`${session.id}:${session.index}`);
    const flip = el('review-flip');
    const sameCard = flip.dataset.key === `${session.id}:${session.index}`;
    flip.dataset.key = `${session.id}:${session.index}`;
    // Replacing the card must not animate the previous answer back into view.
    if (!sameCard) {
      flip.querySelector('.review-flip-inner').style.transition = 'none';
      flip.classList.remove('is-flipped');
      void flip.offsetWidth;
      flip.querySelector('.review-flip-inner').style.transition = '';
    }
    const direction = card.direction.toLocaleLowerCase('ru');
    const directionLabel = ['русский → осетинский', 'осетинский → русский'].includes(direction) ? ui(direction) : direction;
    setText('review-direction', directionLabel); setText('review-prompt', AdamWordText(card.prompt));
    setText('review-translation', AdamWordText(card.translation)); setText('review-original', session.revealed ? AdamWordText(card.prompt) : '');
    flip.classList.toggle('is-flipped', session.revealed);
    flip.setAttribute('aria-expanded', String(session.revealed));
    flip.lang = ui.lang?.(session.revealed ? 'Перевод' : 'Перевернуть карточку') ?? 'ru';
    flip.setAttribute('aria-label', session.revealed ? `${ui('Перевод')}: ${card.translation}` : `${card.prompt}. ${ui('Перевернуть карточку')}`);
    flip.querySelector('.review-front').setAttribute('aria-hidden', String(session.revealed));
    flip.querySelector('.review-back').setAttribute('aria-hidden', String(!session.revealed));
    // Keep the front button focusable, but a second click cannot reveal or award again.
    el('review-rating').hidden = !flash || !session.revealed || done;
    el('review-unknown-note').hidden = el('review-rating').hidden;
    el('review-reveal').hidden = !flash || session.revealed || done;
    el('review-next').hidden = !done; el('review-skip').hidden = done;
    el('review-check').hidden = flash || pairs || done;
    el('review-pairs-check').hidden = !pairs || done;
    const correction = done && !flash && !pairs && !session.result.correct ? `${ui('Правильный ответ')}: ${AdamWordText(session.result.expected)}` : '';
    feedback(card, session.result, correction);
    if (!flash && !pairs) {
      setText('review-test-direction', directionLabel); setText('review-test-prompt', AdamWordText(card.prompt));
      setText('review-choice-days', card.reason === 'opposite' ? 'Теперь в обратную сторону'
        : card.reason === 'initial-practice' ? 'Закрепим после знакомства'
        : card.kind === 'choice' ? ui('Выберите перевод') : ui('Введите перевод'));
      const options = el('review-options'); options.querySelectorAll('label').forEach(x => x.remove());
      options.hidden = card.kind !== 'choice'; el('review-input-wrap').hidden = card.kind !== 'input';
      el('review-letter').hidden = direction !== 'русский → осетинский';
      el('review-letter').disabled = done;
      const inputField = el('review-input');
      inputField.required = card.kind === 'input' && !done;
      inputField.disabled = done;
      inputField.setAttribute('aria-invalid', String(!!correction));
      const testKey = `${session.id}:${session.index}:${card.kind}`;
      if (inputField.dataset.key !== testKey) inputField.value = '';
      if (session.result?.answer != null) inputField.value = session.result.answer;
      inputField.dataset.key = testKey;
      el('review-input-wrap').dataset.outcome = done ? (correction ? 'incorrect' : 'correct') : '';
      setText('review-input-mark', done ? (correction ? '×' : '✓') : '');
      setText('review-input-answer', correction);
      el('review-input-answer').tabIndex = correction ? 0 : -1;
      card.options.forEach((text, index) => {
        const label = document.createElement('label'), input = document.createElement('input'), span = document.createElement('span'), mark = document.createElement('span');
        input.type = 'radio'; input.name = 'choice'; input.value = text; input.required = true; input.disabled = done;
        input.id = `review-option-${index}`; span.textContent = AdamWordText(text);
        mark.className = 'review-option-mark'; mark.setAttribute('aria-hidden', 'true');
        if (done) {
          input.checked = text === session.result.answer;
          const correctAnswers = session.result.correct
            ? [session.result.answer ?? session.result.expected]
            : (session.result.correctOptions ?? [session.result.expected]);
          if (correctAnswers.includes(text)) {
            label.dataset.outcome = 'correct'; mark.textContent = '✓';
          } else if (input.checked) {
            label.dataset.outcome = 'incorrect'; mark.textContent = '×';
          }
        }
        label.append(input, span, mark); options.append(label);
      });
      el('review-check').disabled = card.kind === 'choice';
    }
  }
  async function command(action, extra = {}) {
    if (!session?.card) return;
    const selfAssessment = action === 'answer' && session.card.kind === 'cards', submittedIndex=session.index,submittedWord=session.card.wordId;
    const checkingChoice = action === 'answer' && session.card.kind === 'choice' && !session.result;
    const send = async (index, action, data = {}) => {
      try { return await post(`sessions/${session.id}`, { index, action, ...data }); }
      catch (error) {
        if (error.status !== 404) throw error;
        await showStart(changed);
        return null;
      }
    };
    const response = await send(submittedIndex, action, extra);
    if (!response) return;
    const animate=action==='reveal' && !session.revealed && response.revealed && !reducedMotion.matches;
    const inner=el('review-flip').querySelector('.review-flip-inner'),controls=root.querySelector('.review-card-controls');
    let outgoing=null,incoming=null;
    try {
      if(animate){controls.classList.add('is-animating');outgoing=inner.animate([{transform:'rotateY(0deg)'},{transform:'rotateY(-90deg)'}],{duration:140,easing:'cubic-bezier(.45,0,.8,.5)',fill:'forwards'});await outgoing.finished;}
      session=response;
      if (selfAssessment && session.index === submittedIndex && session.card?.wordId === submittedWord && session.result) {
        const next = await send(session.index, 'next');
        if (!next) return;
        session = next;
      }
      presentStep(selfAssessment && extra.known === false);
      if (checkingChoice && session.index === submittedIndex && session.card?.wordId === submittedWord && session.result?.correct && !reducedMotion.matches) {
        el('review-options').querySelector('[data-outcome="correct"]')?.animate([
          { transform: 'scale(1)', boxShadow: '0 0 0 0 rgb(29 115 83 / .28)' },
          { transform: 'scale(1.035)', boxShadow: '0 0 0 4px rgb(29 115 83 / .18)', offset: .36 },
          { transform: 'scale(1)', boxShadow: '0 0 0 8px rgb(29 115 83 / 0)' }
        ], { duration: 360, easing: 'ease-out' });
      }
      if(animate){incoming=inner.animate([{transform:'rotateY(90deg)'},{transform:'rotateY(0deg)'}],{duration:170,easing:'cubic-bezier(.2,.5,.4,1)',fill:'forwards'});outgoing.cancel();await incoming.finished;}
    } finally {outgoing?.cancel();incoming?.cancel();controls.classList.remove('is-animating');}
    if (session.card) focusStep();
    else updatePlan(await AdamApi('/word-review/summary'));
  }
  const changed = 'Занятие изменилось. Выбери, как продолжить.';
  async function start() {
    const expectedSessionId = session?.card ? session.id : null;
    try {
      session = await post('sessions', { mode: selectedMode(), protectCurrent: true, expectedSessionId });
    } catch (error) {
      if (error.status === 409) return showStart(changed);
      if (error.status === 400) return showStart(error.message);
      throw error;
    }
    if (!session.card) return showStart('Для этого занятия сейчас нет слов.');
    presentStep();
    focusStep();
  }
  el('review-begin').onclick = () => {
    if (session?.card) replace.showModal();
    else work(start);
  };
  el('review-cancel').onclick = () => replace.close();
  el('review-confirm').onclick = () => { replace.close(); work(start); };
  async function resume() {
    // A lost response is ambiguous. Read the stored step, never replay the POST.
    const current = await AdamApi('/word-review/session');
    const recovering = root.dataset.view === 'study';
    if (!current || session.id !== current.id || (!current.card && !recovering)) return showStart(changed);
    if (recovering && current.card && !current.result && current.index === session.index &&
        current.revealed === session.revealed && current.card.wordId === session.card?.wordId) {
      // Keep the unsent text, radio selection or pair connections in the DOM.
      status.textContent = 'Задание не изменилось. Можно продолжить.';
      focusStep();
      return;
    }
    session = current;
    presentStep();
    if (session.card) focusStep();
    else updatePlan(await AdamApi('/word-review/summary'));
  }
  el('review-resume').onclick = () => work(resume);
  el('review-retry').onclick = () => work(async () => {
    if (root.dataset.view === 'study') return resume();
    if (root.dataset.view === 'finish') return updatePlan(await AdamApi('/word-review/summary'));
    await showStart();
  });
  el('review-exit').onclick = () => work(() => command('finish'));
  el('review-again').onclick = () => work(() => showStart());
  el('review-flip').onclick = () => { if (!session.revealed) work(() => command('reveal')); };
  el('review-reveal').onclick = () => work(() => command('reveal'));
  root.querySelectorAll('input[name=mode]').forEach(x => x.addEventListener('change', configureMode));
  el('review-known').onclick = () => work(() => command('answer', { known: true }));
  el('review-unknown').onclick = () => work(() => command('answer', { known: false }));
  el('review-next').onclick = () => work(() => command('next'));
  el('review-skip').onclick = () => work(() => command('skip'));
  el('review-check-form').onsubmit = event => {
    event.preventDefault();
    const answer = session.card.kind === 'choice' ? root.querySelector('input[name=choice]:checked')?.value : el('review-input').value;
    if (answer?.trim()) work(() => command('answer', { answer }));
  };
  el('review-options').addEventListener('change', () => { el('review-check').disabled = busy || !root.querySelector('input[name=choice]:checked'); });
  el('review-options').addEventListener('click', ({ target }) => {
    // A label forwards the tap to its radio, including taps on an already selected option.
    if (reducedMotion.matches || !target.matches('input[name=choice]:not(:disabled)')) return;
    optionAnimation?.cancel();
    optionAnimation = target.closest('label').animate([
      { transform: 'scale(1)', offset: 0 },
      { transform: 'scale(.95)', offset: .3 },
      { transform: 'scale(1.015)', offset: .72 },
      { transform: 'scale(1)', offset: 1 }
    ], { duration: 260, easing: 'ease-in-out' });
  });
  el('review-pairs-check').onclick=()=>work(()=>command('answer',{pairIndices:AdamReviewPairs.indices()}));
  el('review-letter').onclick = () => {
    const input = el('review-input'); input.setRangeText('ӕ', input.selectionStart, input.selectionEnd, 'end'); input.focus();
  };
  el('review-settings-open').onclick = () => work(async () => {
    const value = await AdamApi('/word-review/settings');
    settingsForm.elements.directInput.checked = value.directInput; setText('review-settings-error', '');
    settings.showModal();
    setTimeout(() => settingsForm.elements.directInput.focus(), 0);
  });
  el('review-settings-close').onclick = () => settings.close();
  settings.addEventListener('close', () => el('review-settings-open').focus());
  settingsForm.onsubmit = event => {
    event.preventDefault();
    work(async () => {
      try {
        await AdamApi('/word-review/settings', { method: 'PUT', body: JSON.stringify({ directInput: settingsForm.elements.directInput.checked }) });
        settings.close();
      } catch (error) { setText('review-settings-error', error.message); }
    });
  };
  work(() => showStart());
})();
