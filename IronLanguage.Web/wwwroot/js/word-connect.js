(() => {
  'use strict';
  const $ = name => document.getElementById('wc-' + name);
  const wheel = $('wheel'), dialog = $('dialog');
  const fullscreen = $('fullscreen');
  if (document.fullscreenEnabled) {
    fullscreen.hidden = false;
    fullscreen.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        // Embedded browsers can disallow native fullscreen. Keep the viewport layout.
        fullscreen.hidden = true;
      }
    };
    document.addEventListener('fullscreenchange', () => {
      const active = Boolean(document.fullscreenElement);
      fullscreen.querySelector('use').setAttribute('href', '/images/material-icons/games-rounded.svg#' + (active ? 'fullscreen_exit' : 'fullscreen'));
      fullscreen.setAttribute('aria-pressed', String(active));
      fullscreen.title = active ? 'Выйти из полноэкранного режима' : 'На весь экран';
      fullscreen.setAttribute('aria-label', fullscreen.title);
    });
  }
  const node = (tag, text, cls) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (cls) element.className = cls;
    return element;
  };
  const solved = level => level.words.filter(w => w.answer);
  const complete = level => level.words.every(w => w.answer);
  const cells = word => Array.from({ length: word.length }, (_, i) =>
    [word.row + (word.down ? i : 0), word.col + (word.down ? 0 : i)]);
  const prompt = 'Соедините буквы или нажмите по одной';
  const introKey = 'adem:word-connect:intro-seen';
  let introDismissed = false, feedbackTimer;
  try { introDismissed = localStorage.getItem(introKey) === '1'; } catch { /* Optional local hint memory. */ }
  function dismissIntro() {
    if (introDismissed) return;
    introDismissed = true;
    try { localStorage.setItem(introKey, '1'); } catch { /* Only hide for this page. */ }
  }
  let levels = [], level, tiles = [], selected = [], drag, busy = false;

  function openDialog(title, content) {
    $('dialog-title').textContent = title;
    $('body').replaceChildren(content);
    dialog.showModal();
  }
  $('close').onclick = () => dialog.close();
  $('help').onclick = () => {
    const list = node('ol');
    for (const step of [
      'Проведите по буквам осетинского слова и отпустите палец. Каждый кружок можно выбрать один раз.',
      'Можно нажимать буквы по одной или печатать на клавиатуре. Затем нажмите «Проверить» или Enter.',
      'Перемешивайте буквы в центре круга. Лампочка откроет одну букву и подскажет перевод.',
      'Нажмите на заполненные клетки или на «Слова», чтобы увидеть значения найденных слов.'
    ]) list.append(node('li', step));
    openDialog('Как играть', window.WordAudio?.settings(list) ?? list);
  };

  function setMeaningLabel(button, word) {
    const term = node('span', word.answer, 'wc-term');
    term.lang = 'os';
    const translation = node('span', word.translation, 'wc-definition');
    translation.lang = 'ru';
    const sep = node('span', ' — ', 'wc-term-sep');
    button.replaceChildren(term, sep, translation);
  }
  const pendingSaves = new Map();
  function showWords(words) {
    if (!words.length) {
      openDialog('Найденные слова', node('p', 'Соберите первое слово, и здесь появится его перевод.'));
      return;
    }
    const list = node('div', '', 'wc-definitions');
    const login = node('a', '', 'wc-login');
    window.AdamExerciseUx.label('Войти, чтобы сохранять слова', login);
    login.href = '/account/login?ReturnUrl=' + encodeURIComponent('/games/word-connect#' + level.id);
    // One status request for the entire dialog, including words found at a crossing.
    const path = '/word-connect/' + level.id + '/' + level.version + '/vocabulary';
    const rows = words.map(word => {
      const row = node('div', '', 'wc-definition-row');
      const pair = node('dl');
      const term = node('dt', word.answer);
      term.lang = 'os';
      const definition = node('dd', word.translation);
      definition.lang = 'ru';
      pair.append(term, definition);
      row.append(pair);
      list.append(row);
      return { id: level.words.indexOf(word) + 1, row, word };
    });
    openDialog(words.length === 1 ? 'Значение слова' : 'Найденные слова', list);
    if (!window.AdamAuthenticated) { list.append(login); return; }

    const status = node('div', '', 'wc-save-status');
    status.setAttribute('role', 'status');
    list.append(status);
    const signIn = () => {
      for (const { button } of rows) button.remove();
      status.replaceChildren(login);
    };
    function state(item, key, disabled) {
      const { button, word } = item;
      window.AdamExerciseUx.label(key, button);
      button.setAttribute('aria-label', button.textContent + ': ' + word.answer);
      button.disabled = disabled;
      button.classList.toggle('wc-saved', key === 'В словаре');
    }
    async function save(item) {
      status.replaceChildren();
      state(item, 'Сохраняем…', true);
      const url = path + '/' + item.id;
      try {
        const request = window.AdamApi(url, { method: 'POST' });
        pendingSaves.set(url, request);
        await request;
        state(item, 'В словаре', true);
      } catch (error) {
        if (error.status === 401) return signIn();
        status.textContent = item.word.answer + ': ' + (error.status === 409 ? error.message : 'не удалось сохранить. Попробуйте ещё раз.');
        state(item, 'Повторить', false);
      } finally { pendingSaves.delete(url); }
    }
    async function check() {
      status.replaceChildren();
      for (const item of rows) state(item, 'Проверяем…', true);
      try {
        // Reopening the dialog during a save must not race the write.
        await Promise.allSettled(rows.map(item => pendingSaves.get(path + '/' + item.id)));
        if (!list.isConnected) return;
        const saved = new Set(await window.AdamApi(path));
        for (const item of rows) {
          const has = saved.has(item.id);
          state(item, has ? 'В словаре' : 'В мой словарь', has);
          item.button.onclick = () => save(item);
        }
      } catch (error) {
        if (error.status === 401) return signIn();
        status.textContent = 'Не удалось проверить словарь.';
        for (const item of rows) {
          state(item, 'Повторить проверку', false);
          item.button.onclick = check;
        }
      }
    }
    for (const item of rows) {
      item.button = node('button', '', 'wc-save');
      item.row.append(item.button);
    }
    check();
  }
  $('words').onclick = () => showWords(solved(level));
  $('levels').onclick = () => {
    const box = node('div');
    box.append(node('p', 'Пройдено: ' + levels.filter(complete).length + ' из ' + levels.length));
    const map = node('div', '', 'wc-map');
    for (const item of levels) {
      const button = node('button', String(item.id));
      const count = solved(item).length;
      button.dataset.state = complete(item) ? 'done' : count ? 'started' : 'new';
      if (item === level) button.setAttribute('aria-current', 'step');
      button.setAttribute('aria-label', 'Уровень ' + item.id + '. Найдено слов: ' + count + ' из ' + item.words.length);
      button.onclick = () => { dialog.close(); start(item); };
      map.append(button);
    }
    box.append(map);
    openDialog('Уровни', box);
    map.querySelector('[aria-current]').focus();
  };

  function renderBoard(last) {
    const grid = $('grid'), filled = new Map();
    let rows = 0, cols = 0;
    for (const word of level.words) {
      cells(word).forEach(([row, col], index) => {
        rows = Math.max(row + 1, rows);
        cols = Math.max(col + 1, cols);
        const key = row + ',' + col;
        if (!filled.has(key)) filled.set(key, { row, col, words: [] });
        const cell = filled.get(key);
        if (word.answer) {
          cell.letter = word.answer[index];
          cell.words.push(word);
        }
      });
    }
    grid.style.setProperty('--rows', rows);
    grid.style.setProperty('--cols', cols);
    // Never hide a letter the player already saw at a crossing or in a hint.
    const shownHint = last && grid.querySelector('.wc-hinted')?.style.gridArea;
    grid.replaceChildren();
    for (const [key, cell] of filled) {
      const hint = level.hint;
      const hinted = !cell.letter && hint && key === hint.row + ',' + hint.col;
      const element = node(cell.letter ? 'button' : 'span', cell.letter || (hinted ? hint.letter : ''), 'wc-cell');
      element.style.gridArea = (cell.row + 1) + ' / ' + (cell.col + 1);
      if (cell.letter) {
        element.setAttribute('aria-label', 'Перевод: ' + cell.words.map(w => w.answer).join(', '));
        element.onclick = () => showWords(cell.words);
        if (last && cell.words.includes(last)) {
          // The grid's insertion order differs from reading order at intersections.
          const step = last.down ? cell.row - last.row : cell.col - last.col;
          element.style.setProperty('--wc-step', step);
          element.classList.add('wc-new');
          if (cell.words.length > 1 || shownHint === element.style.gridArea) element.classList.add('wc-known');
        }
      } else if (hinted) element.classList.add('wc-hinted');
      grid.append(element);
    }
    const words = solved(level);
    $('progress').textContent = 'Слова ' + words.length + '/' + level.words.length;
    $('play').hidden = complete(level);
    $('finish').hidden = !complete(level);
    if (complete(level)) {
      // Only celebrate a fresh finish; reload and map navigation are static.
      $('finish').classList.toggle('wc-just-won', !!last);
      if (last) $('finish').style.setProperty('--wc-step', last.length - 1);
      $('result').textContent = levels.every(complete) ? 'Все уровни пройдены!' : 'Уровень пройден!';
      $('found').replaceChildren(...words.map(w => {
        const button = node('button');
        setMeaningLabel(button, w);
        button.onclick = () => showWords([w]);
        return button;
      }));
      const next = levels.find(l => l.id > level.id && !complete(l)) || levels.find(l => !complete(l));
      $('next').textContent = next ? 'Следующий уровень →' : 'Все уровни';
      $('next').onclick = () => next ? start(next) : $('levels').click();
    }
  }

  function start(item) {
    if (level) history.replaceState(null, '', '#' + item.id);
    if (level || item.id !== 1 || levels.some(x => solved(x).length)) dismissIntro();
    level = item;
    $('title').textContent = 'Уровень ' + level.id + '/' + levels.length;
    selected = [];
    tiles = Array.from(level.letters, (letter, id) => {
      const button = node('button', letter, 'wc-letter');
      button.dataset.tile = id;
      button.setAttribute('aria-label', 'Буква ' + letter + ', позиция ' + (id + 1));
      // Pointer input is handled separately, including touch drags.
      button.onclick = e => { if (!e.detail && !busy && !drag) tap(id); };
      return { button, id };
    });
    placeTiles(tiles.slice());
    renderBoard();
    paint();
  }

  function placeTiles(order) {
    order.forEach((tile, i) => {
      const angle = 2 * Math.PI * i / order.length;
      tile.x = 50 + 35 * Math.sin(angle);
      tile.y = 50 - 35 * Math.cos(angle);
      tile.button.style.left = tile.x + '%';
      tile.button.style.top = tile.y + '%';
    });
    $('letters').replaceChildren(...order.map(t => t.button));
  }

  $('shuffle').onclick = () => {
    if (busy || drag) return;
    dismissIntro();
    const order = tiles.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (order.map(t => t.button.textContent).join('') === $('letters').textContent) order.push(order.shift());
    placeTiles(order);
    selected = [];
    paint('Буквы перемешаны');
  };

  function drawLine(point) {
    const points = selected.map(id => tiles[id]);
    if (point) points.push(point);
    $('path').setAttribute('points', points.map(p => p.x + ',' + p.y).join(' '));
  }
  function paint(message, word) {
    clearTimeout(feedbackTimer);
    const text = selected.map(id => level.letters[id]).join('');
    for (const tile of tiles) tile.button.setAttribute('aria-pressed', String(selected.includes(tile.id)));
    drawLine();
    $('levels').disabled = $('hint').disabled = $('shuffle').disabled = !!drag || busy;
    $('undo').disabled = busy || !!drag || !text;
    const note = message || (drag ? text : '') || (!introDismissed && !text && !word ? prompt : '');
    $('note').hidden = !!word || !note;
    $('note').textContent = note;
    $('submit').hidden = !!message || !text || !!drag;
    $('submit').disabled = busy || selected.length < 2;
    $('submit').textContent = text + ' · Проверить';
    $('meaning').hidden = !word;
    if (word) {
      setMeaningLabel($('meaning'), word);
      $('meaning').onclick = () => showWords([word]);
    }
    if (!busy && !drag && (message || word)) {
      feedbackTimer = setTimeout(() => {
        $('note').hidden = $('meaning').hidden = true;
        $('submit').hidden = !selected.length;
      }, 5000);
    }
  }
  function tap(id) {
    dismissIntro();
    if (id === selected.at(-1)) selected.pop();
    else if (!selected.includes(id)) selected.push(id);
    paint();
  }
  $('undo').onclick = () => { selected.pop(); paint(); };

  async function submit() {
    if (busy || selected.length < 2 || complete(level)) return;
    busy = true;
    paint('Проверяем…');
    try {
      const match = await window.AdamApi('/word-connect/' + level.id + '/' + level.version + '/check',
        { method: 'POST', body: JSON.stringify(selected) });
      busy = false;
      selected = [];
      if (!match.found) {
        window.WordAudio?.cue('miss');
        return paint('Этого слова нет на поле');
      }
      const word = level.words[match.index];
      if (word.answer) return paint('Слово уже найдено');
      word.answer = match.answer;
      word.translation = match.translation;
      level.hint = null;
      window.WordAudio?.cue(complete(level) ? 'win' : 'word');
      renderBoard(word);
      if (complete(level)) {
        paint();
        $('result').focus({ preventScroll: true });
      } else paint(null, word);
    } catch {
      busy = false;
      paint('Ошибка сети');
    }
  }
  $('submit').onclick = submit;
  $('hint').onclick = async () => {
    if (busy || drag) return;
    dismissIntro();
    busy = true;
    selected = [];
    paint('Ищем подсказку…');
    try {
      level.hint ??= await window.AdamApi('/word-connect/' + level.id + '/' + level.version + '/hint');
      busy = false;
      renderBoard();
      paint(level.hint.letter ? level.hint.letter + ' · ' + level.hint.translation : 'Все буквы уже открыты');
    } catch {
      busy = false;
      paint('Не удалось загрузить подсказку');
    }
  };

  function trace(event) {
    const rect = wheel.getBoundingClientRect();
    const point = { x: 100 * (event.clientX - rect.left) / rect.width, y: 100 * (event.clientY - rect.top) / rect.height };
    const tile = tiles.find(t => Math.hypot(point.x - t.x, point.y - t.y) <= 11);
    if (tile && tile.id !== selected.at(-1)) {
      if (tile.id === selected.at(-2)) selected.pop();
      else if (!selected.includes(tile.id)) selected.push(tile.id);
      drag.traced = true;
      paint();
    }
    drawLine(point);
  }
  wheel.addEventListener('pointerdown', event => {
    const letter = event.target.closest('.wc-letter');
    if (!letter || !event.isPrimary || event.button !== 0 || busy || drag) return;
    event.preventDefault();
    dismissIntro();
    wheel.setPointerCapture(event.pointerId);
    const id = Number(letter.dataset.tile);
    drag = { id: event.pointerId, tile: id, before: selected.slice(), traced: false };
    if (!selected.includes(id)) selected.push(id);
    paint();
  });
  wheel.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    for (const point of event.getCoalescedEvents?.() || []) trace(point);
    trace(event);
  });
  wheel.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    trace(event);
    if (!drag.traced && drag.tile === drag.before.at(-1)) selected.pop();
    const shouldSubmit = drag.traced && selected.length > 1;
    drag = null;
    if (shouldSubmit) submit(); else paint();
  });
  function cancelDrag(event) {
    if (drag?.id !== event.pointerId) return;
    selected = drag.before;
    drag = null;
    paint();
  }
  wheel.addEventListener('pointercancel', cancelDrag);
  wheel.addEventListener('lostpointercapture', cancelDrag);

  document.addEventListener('keydown', event => {
    if (!level || busy || drag || complete(level) || dialog.open || event.altKey || event.metaKey || event.ctrlKey ||
      (event.target !== document.body && !$('stage').contains(event.target))) return;
    if (event.key === 'Enter' && !event.target.closest('button')) submit();
    else if (event.key === 'Escape' || event.key === 'Backspace') {
      if (event.key === 'Escape') selected = []; else selected.pop();
      paint();
    } else {
      const letter = event.key.toUpperCase().replace('Æ', 'Ӕ');
      const tile = tiles.find(t => level.letters[t.id] === letter && !selected.includes(t.id));
      if (!tile) return;
      dismissIntro();
      selected.push(tile.id);
      paint();
      $('submit').focus({ preventScroll: true });
    }
    event.preventDefault();
  });

  async function init() {
    $('retry').hidden = true;
    $('status').textContent = 'Загружаем уровни…';
    try {
      levels = await window.AdamApi('/word-connect');
      const requested = Number(location.hash.slice(1));
      start(levels.find(l => l.id === requested) || levels.find(l => !complete(l)) || levels.at(-1));
      $('status').hidden = true;
      $('stage').hidden = false;
    } catch {
      $('status').textContent = 'Не удалось загрузить уровни.';
      $('retry').hidden = false;
    }
  }
  $('retry').onclick = init;
  init();
})();
