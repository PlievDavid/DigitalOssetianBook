(() => {
  'use strict';
  const ui = window.AdamText ?? String;
  const $ = id => document.getElementById(`wl-${id}`);
  const api = window.AdamApi;
  const input = $('input');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const phoneInput = window.matchMedia('(max-width: 599px) and (pointer: coarse)');
  const syncInputMode = () => { input.inputMode = phoneInput.matches ? 'none' : 'text'; };
  syncInputMode(); phoneInput.addEventListener('change', syncInputMode);
  const keyboard = ['йцукенгшщзхъ', 'фывапролджэ', 'ӕячсмитьбю'];
  const markLabels = { correct: 'на своём месте', present: 'есть в другом месте', absent: 'нет в слове' };
  const language = key => ui.lang?.(key) ?? 'ru';
  const dateFormat = new Intl.DateTimeFormat(
    document.documentElement.dataset.formatLocale === 'os' ? ['os', 'ru-RU'] : 'ru-RU',
    { day: 'numeric', month: 'long', timeZone: 'UTC' });
  let state = null, busy = true, typed = '', pending = null;
  let savedDay = null, saving = false, loading = null;
  let noticeTimer = 0, shareTimer = 0, resultTimer = 0;
  const normalize = text => text.toLowerCase().replace(/æ/g, 'ӕ').replace(/\u0301/g, '').replace(/[^а-яёӕ]/gu, '').slice(0, 5);
  const errorText = error => error.status ? error.message : 'Не удалось связаться с сервером. Попробуйте ещё раз.';
  function message(text, duration = 3000, detail = '', lang = 'ru') {
    $('notice-title').lang = lang;
    clearTimeout(noticeTimer);
    $('notice-title').textContent = text;
    $('notice-detail').textContent = detail; $('notice-detail').hidden = !detail;
    $('notice').hidden = !text;
    if (text) {
      animate($('notice'), [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
      if (duration) noticeTimer = setTimeout(() => message(''), duration);
    }
  }
  function fitBoard() {
    const board = $('board'), game = board.closest('.wl-game'), navigation = document.querySelector('.mobile-bottom-nav');
    const gameStyle = getComputedStyle(game), boardGap = parseFloat(getComputedStyle(board).rowGap) || 0;
    const content = [...game.children].filter(element => {
      const style = getComputedStyle(element);
      return element !== board && style.display !== 'none' && style.position !== 'absolute';
    });
    const occupied = content.reduce((height, element) => height + element.getBoundingClientRect().height, 0)
      + (parseFloat(gameStyle.rowGap) || 0) * content.length;
    const bottom = navigation && getComputedStyle(navigation).display !== 'none' ? navigation.getBoundingClientRect().top : innerHeight;
    const stageHeight = parseFloat(gameStyle.minHeight) || 0;
    const available = (stageHeight || bottom - game.getBoundingClientRect().top - scrollY - 8) - occupied
      - parseFloat(gameStyle.paddingTop) - parseFloat(gameStyle.paddingBottom)
      - parseFloat(gameStyle.borderTopWidth) - parseFloat(gameStyle.borderBottomWidth);
    const limit = `${Math.floor(Math.max(126, (available - boardGap * 5) * 5 / 6 + boardGap * 4))}px`;
    if (game.style.getPropertyValue('--wl-board-limit') !== limit) game.style.setProperty('--wl-board-limit', limit);
    game.style.setProperty('--wl-notice-top', `${board.offsetTop + board.offsetHeight / 2}px`);
  }
  function animate(element, frames, options) {
    if (!reducedMotion.matches && element?.animate) element.animate(frames, options);
  }
  function animateErasedLetter(cell, letter) {
    if (!letter || reducedMotion.matches || !cell?.animate) return;
    const ghost = document.createElement('span'); ghost.className = 'wl-letter-exit';
    ghost.textContent = letter.toUpperCase(); ghost.setAttribute('aria-hidden', 'true'); cell.append(ghost);
    const animation = ghost.animate([{ opacity: 1, transform: 'scale(1)' },
      { opacity: 0, transform: 'translateY(3px) scale(.65)' }], { duration: 180, easing: 'ease-out' });
    animation.finished.then(() => ghost.remove(), () => ghost.remove());
  }
  const rowCells = row => [...$('board').children].slice(row * 5, row * 5 + 5);
  function shakeRow() {
    rowCells(state.revision).forEach(cell => animate(cell,
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }],
      { duration: 220, easing: 'ease-out' }));
  }
  function revealRow(row) {
    rowCells(row).forEach((cell, index) => {
      const style = getComputedStyle(cell);
      const front = { backgroundColor: '#f0f4e9', color: '#244e39', borderColor: '#709578' };
      const back = { backgroundColor: style.backgroundColor, color: style.color, borderColor: style.borderColor };
      animate(cell, [
        { ...front, transform: 'perspective(400px) rotateX(0deg)', offset: 0 },
        { ...front, transform: 'perspective(400px) rotateX(90deg)', offset: .45 },
        { ...back, transform: 'perspective(400px) rotateX(90deg)', offset: .55 },
        { ...back, transform: 'perspective(400px) rotateX(0deg)', offset: 1 }
      ], { duration: 360, delay: index * 65, easing: 'ease-in-out', fill: 'backwards' });
      if (state.won) animate(cell,
        [{ transform: 'translateY(0)' }, { transform: 'translateY(-6px)' }, { transform: 'translateY(0)' }],
        { duration: 320, delay: 680 + index * 55, easing: 'ease-in-out' });
    });
  }
  function lock(value) {
    busy = value;
    $('board').setAttribute('aria-busy', String(value));
    input.disabled = value || !state || state.finished;
    $('keyboard').querySelectorAll('button').forEach(button => button.disabled = value || !state || state.finished);
  }
  function render() {
    const ranks = { absent: 1, present: 2, correct: 3 }, letters = {};
    for (let r = 0; r < 6; r++) for (let c = 0; c < 5; c++) {
      const row = state?.rows[r], letter = row ? row.word[c] : state && !state.finished && r === state.revision ? typed[c] || '' : '';
      const cell = $('board').children[r * 5 + c] || document.createElement('span');
      cell.className = 'wl-cell'; cell.textContent = letter.toUpperCase(); cell.onclick = null;
      // A single aria-label cannot declare a language for its individual fragments.
      const mark = row?.marks[c];
      const keys = ['Попытка', 'буква', !letter && 'пусто', mark && markLabels[mark]];
      const translated = keys.every(key => !key || language(key) === 'os');
      const label = translated ? ui : String;
      cell.lang = translated ? 'os' : 'ru';
      let description = `${label('Попытка')} ${r + 1}, ${label('буква')} ${c + 1}: ${letter || label('пусто')}`;
      if (row) {
        cell.classList.add(`is-${mark}`); description += `, ${label(markLabels[mark])}`;
        if ((ranks[letters[letter]] || 0) < ranks[mark]) letters[letter] = mark;
      } else if (state && !state.finished && r === state.revision) {
        cell.classList.add('is-current');
        if (c === Math.min(typed.length, 4)) cell.classList.add('is-cursor');
        cell.onclick = () => { if (!busy) input.focus(); };
      }
      cell.setAttribute('aria-label', description);
      if (!cell.parentNode) {
        // Generic spans have no name in the accessibility tree.
        cell.setAttribute('role', 'img');
        $('board').append(cell);
      }
    }
    for (const button of $('keyboard').querySelectorAll('[data-letter]')) {
      const letter = button.dataset.letter;
      button.className = 'wl-key';
      if (letters[letter]) button.classList.add(`is-${letters[letter]}`);
      const mark = markLabels[letters[letter]];
      button.lang = mark ? language(mark) : 'os';
      button.setAttribute('aria-label', `${letter.toUpperCase()}${mark ? `, ${ui(mark)}` : ''}`);
    }
    input.value = typed;
    input.hidden = !!state?.finished;
    if (!state?.finished && $('result').open) $('result').close();
    $('result').hidden = !state?.finished;
    $('save').hidden = !state?.finished || !window.AdamAuthenticated;
    $('save').disabled = saving || savedDay === state?.day;
    window.AdamExerciseUx.label(savedDay === state?.day ? 'В словаре' : 'В мой словарь', $('save'));
    if (state?.finished) {
      window.AdamExerciseUx.label(state.won ? 'Слово угадано!' : 'Сегодня не получилось', $('result-title'));
      $('result-summary').textContent = `${ui('Попытки:')} ${state.revision}${ui(' из ')}6`;
      $('result-symbol').classList.toggle('is-complete', !state.won);
      $('result-symbol').querySelector('path').setAttribute('d', state.won ? 'm5 12 4 4L19 6' : 'M12 6v6l4 2');
      $('answer').textContent = state.answer.toUpperCase();
      $('translation').textContent = state.russian;
      $('next').textContent = `${ui('Следующее слово — в')} ${new Date(state.nextDay).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
    }
    const date = $('date');
    if (state && date.dateTime !== state.day) {
      date.lang = dateFormat.resolvedOptions().locale.split('-')[0];
      date.textContent = dateFormat.format(new Date(`${state.day}T12:00:00Z`));
      date.dateTime = state.day;
    }
  }
  function updateTyped(value) {
    if (busy || !state || state.finished) return;
    const previous = typed, previousLength = typed.length;
    typed = normalize(value); pending = null; render(); message('');
    if (typed.length < previousLength) rowCells(state.revision).slice(typed.length, previousLength)
      .forEach((cell, index) => animateErasedLetter(cell, previous[typed.length + index]));
    rowCells(state.revision).slice(previousLength, typed.length).forEach(cell => animate(cell,
      [{ transform: 'scale(.92)' }, { transform: 'scale(1.04)' }, { transform: 'scale(1)' }],
      { duration: 140, easing: 'ease-out' }));
  }
  function type(letter) { updateTyped(typed + letter); }
  function backspace() { updateTyped(typed.slice(0, -1)); }
  function load() {
    // All refresh triggers share one request, including conflict recovery.
    if (loading) return loading;
    loading = (async () => {
      clearTimeout(resultTimer);
      message(''); lock(true); $('retry').hidden = true;
      try {
        state = await api('/wordle'); typed = ''; pending = null; render(); message('');
      } catch (error) { message(errorText(error)); $('retry').hidden = false; }
      finally {
        await document.fonts.ready;
        fitBoard(); lock(false); openResult(); loading = null;
      }
    })();
    return loading;
  }
  async function submit() {
    if (busy || !state || state.finished) return;
    if (typed.length !== 5) { message(ui('Нужно пять букв.'), 3000, '', language('Нужно пять букв.')); shakeRow(); return; }
    const wasInputFocused = document.activeElement === input;
    pending ??= { day: state.day, revision: state.revision, guess: typed };
    const previousRevision = state.revision;
    message(''); lock(true); $('retry').hidden = true;
    try {
      state = await api('/wordle/guess', { method: 'POST', body: JSON.stringify(pending) });
      typed = ''; pending = null; render(); message('');
      if (state.revision > previousRevision) {
        revealRow(previousRevision);
      }
      if (state.finished) resultTimer = setTimeout(openResult, reducedMotion.matches ? 0 : state.won ? 1300 : 700);
      if (state.countedInStreak) document.dispatchEvent(new Event('adam-progress-changed'));
    } catch (error) {
      if (error.status === 400 && error.message === 'Этого слова нет в нашем словаре. Попытка не потрачена.')
        message(ui('Нет такого слова'), 3000, 'Попытка не потрачена', language('Нет такого слова'));
      else message(errorText(error));
      if (error.status === 400 || error.status === 422) shakeRow();
      if (error.status === 409) { await load(); message(error.message); }
    } finally { lock(false); if (wasInputFocused && !state?.finished) input.focus(); }
  }
  keyboard.forEach((row, i) => {
    const container = document.createElement('div'); container.className = 'wl-key-row';
    const addAction = (label, action) => { const button = document.createElement('button'); button.type = 'button'; button.className = 'wl-key is-wide'; window.AdamExerciseUx.label(label, button); button.addEventListener('click', action); container.append(button); };
    if (i === 2) addAction('Ввод', submit);
    for (const letter of row) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'wl-key'; button.textContent = letter.toUpperCase(); button.dataset.letter = letter;
      button.addEventListener('click', () => type(letter)); container.append(button);
    }
    if (i === 2) { addAction('⌫', backspace); container.lastChild.setAttribute('aria-label', ui('Удалить букву')); }
    $('keyboard').append(container);
  });
  input.addEventListener('input', event => { if (!event.isComposing) updateTyped(input.value); });
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); submit(); } });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('stats-dialog').open && !$('result').open && !$('notice').hidden) { message(''); return; }
    if (busy || $('stats-dialog').open || $('result').open || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.target === input || event.target.closest('input,textarea,select,a,summary,.ui-language')) return;
    if (event.key === 'Enter' && (event.target.tagName !== 'BUTTON' || event.target.matches('.wl-key[data-letter]'))) { event.preventDefault(); submit(); }
    else if (event.key === 'Backspace') { event.preventDefault(); backspace(); }
    else if (event.key.length === 1 && /^[а-яёӕæ]$/iu.test(event.key)) { event.preventDefault(); type(event.key); }
  });
  $('retry').addEventListener('click', load);
  const boardResize = new ResizeObserver(fitBoard);
  for (const element of [$('keyboard'), document.querySelector('.wl-heading'), document.querySelector('.site-header')])
    if (element) boardResize.observe(element);
  window.addEventListener('resize', fitBoard);
  window.visualViewport?.addEventListener('resize', fitBoard);
  document.fonts.ready.then(fitBoard);
  $('save').addEventListener('click', async () => {
    if (saving || !state?.finished || !window.AdamAuthenticated || savedDay === state.day) return;
    const day = state.day;
    saving = true; $('save').disabled = true; $('save-status').lang = language('Сохраняем…'); $('save-status').textContent = ui('Сохраняем…');
    try {
      await api('/wordle/vocabulary', { method: 'POST', body: JSON.stringify({ day }) });
      savedDay = day; $('save-status').textContent = ui('Слово добавлено в ваш словарь.');
    } catch (error) { $('save-status').lang = 'ru'; $('save-status').textContent = errorText(error); }
    finally { saving = false; render(); }
  });
  function openResult() {
    if (!state?.finished || $('result').open || $('stats-dialog').open) return;
    $('result').showModal();
  }
  async function openStatistics() {
    $('stats-dialog').showModal(); $('stats-content').hidden = true; $('stats-status').lang = language('Загружаем статистику…');
    if (!window.AdamAuthenticated) { $('stats-status').textContent = ui('Войдите в аккаунт, чтобы сохранять результаты и видеть статистику.'); return; }
    $('stats-status').textContent = ui('Загружаем статистику…');
    try {
      const stats = await api('/wordle/statistics'); $('stats-metrics').replaceChildren();
      for (const [label, value] of [[ui('Завершено игр'), stats.played], [ui('Побед'), stats.won], [ui('Процент побед'), `${stats.winRate}%`], [ui('Серия занятий'), stats.streak]]) {
        const metric = document.createElement('div'); metric.className = 'wl-stat'; const number = document.createElement('strong'); number.textContent = value; const text = document.createElement('span'); text.textContent = label; metric.append(number, text); $('stats-metrics').append(metric);
      }
      $('distribution').replaceChildren(); const max = Math.max(1, ...stats.distribution);
      stats.distribution.forEach((count, i) => { const row = document.createElement('div'), label = document.createElement('span'), bar = document.createElement('span'); label.textContent = i + 1; bar.className = 'wl-bar'; bar.textContent = count; bar.style.width = `${Math.max(8, count / max * 85)}%`; row.setAttribute('aria-label', `${i + 1} попыток: ${count} побед`); row.append(label, bar); $('distribution').append(row); });
      $('stats-status').textContent = ''; $('stats-content').hidden = false;
    } catch (error) { $('stats-status').lang = 'ru'; $('stats-status').textContent = errorText(error); }
  }
  $('statistics').addEventListener('click', () => openStatistics());
  $('result-close').addEventListener('click', () => $('result').close());
  $('result-statistics').addEventListener('click', () => { $('result').close(); openStatistics(); });
  $('stats-close').addEventListener('click', () => $('stats-dialog').close());
  for (const dialog of [$('stats-dialog'), $('result')]) {
    dialog.addEventListener('close', () => {
      if (!$('stats-dialog').open && !$('result').open) $('statistics').focus({ preventScroll: true });
    });
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Tab') return;
      const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),[tabindex="0"]')].filter(element => element.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    dialog.addEventListener('click', event => { if (event.target === dialog) { const bounds = dialog.getBoundingClientRect(); if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close(); } });
  }
  $('share').addEventListener('click', async () => {
    if (!state?.finished) return;
    clearTimeout(shareTimer);
    message('');
    $('share-status').textContent = '';
    const marks = { correct: '🟩', present: '🟨', absent: '⬜' };
    const link = new URL('/games/wordle', window.location.origin).href;
    const text = `Адӕм · ${ui('Пять букв')} ${state.day} ${state.won ? state.revision : 'X'}/6\n${state.rows.map(row => row.marks.map(mark => marks[mark]).join('')).join('\n')}\n\n${link}`;
    try {
      await navigator.clipboard.writeText(text);
      window.AdamExerciseUx.label('Скопировано', $('share'));
      shareTimer = setTimeout(() => { window.AdamExerciseUx.label('Поделиться', $('share')); }, 3000);
    } catch {
      window.AdamExerciseUx.label('Поделиться', $('share'));
      $('share-status').textContent = 'Не удалось скопировать. Разрешите доступ к буферу обмена.';
    }
  });
  // Date checks use the server's next-day timestamp. A resumed tab refreshes before another guess.
  const checkDay = () => { if (state && !busy && Date.now() >= Date.parse(state.nextDay)) load(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
  setInterval(checkDay, 30000);
  render(); fitBoard(); load();
})();
