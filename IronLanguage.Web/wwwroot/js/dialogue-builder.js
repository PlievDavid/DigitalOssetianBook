(() => {
  const root = document.getElementById('dialogue-builder');
  if (!root) return;
  const el = id => document.getElementById(id);
  const rows = text => text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const comic = () => el('DialogueFormat').value === 'comic';
  const sourceLines = rows(el('LinesText').value);
  const turnNumbers = rows(el('TurnsText').value).map(row => row.split('|')[0].trim());
  // Do not normalize malformed input: it must reach server validation without data loss.
  if (sourceLines.some(row => !row.includes(':')) ||
      turnNumbers.some(number => !/^[+-]?\d+$/.test(number) || !Number.isInteger(Number(number)) || Number(number) < 1 || Number(number) > sourceLines.length) ||
      new Set(turnNumbers.map(Number)).size !== turnNumbers.length) {
    root.querySelectorAll('section').forEach(section => section.remove());
    const warning = document.createElement('p');
    warning.className = 'form-error'; warning.setAttribute('role', 'alert');
    warning.textContent = 'В исходном диалоге есть реплика без «:», неверный номер хода или повторный ход. Данные сохранены без изменений. Исправьте текст ниже и сохраните черновик; сервер проверит его, после чего снова откроется конструктор.';
    root.prepend(warning);
    const actorFields = comic() ? [['ComicPlayerText', 'Персонаж ученика: имя | цвет | образ']] : [];
    for (const [id, title] of [...actorFields, ['CharactersText', comic() ? 'Персонажи: имя | цвет | образ' : 'Персонажи: имя | цвет'], ['LinesText', 'Реплики: персонаж: текст'],
      ['TurnsText', comic() ? 'Ходы: № реплики | choice | верный ответ | варианты через ; | порог подсказки | да или нет'
        : 'Ходы: № реплики | choice или free | эталоны через ; | варианты через ; | порог подсказки | да или нет']]) {
      const input = el(id), label = document.createElement('label'), textarea = document.createElement('textarea');
      label.className = 'editor-field-label'; label.textContent = title;
      textarea.id = id; textarea.name = input.name; textarea.value = input.value; textarea.rows = 6; textarea.spellcheck = false;
      label.append(textarea); input.replaceWith(label);
    }
    return;
  }
  const parseCharacter = row => {
    const [name, color, portrait] = row.split('|').map(x => x.trim());
    return { name, color: color || '#203f34', portrait };
  };
  const characters = rows(el('CharactersText').value).map(parseCharacter);
  const portraits = [...el('character-portraits').querySelectorAll('input')];
  let player = el('ComicPlayerText').value ? parseCharacter(el('ComicPlayerText').value) : null;
  const sameName = (a, b) => a.toLocaleLowerCase('ru') === b.toLocaleLowerCase('ru');
  const nextPortrait = () => portraits.find(option =>
    ![player, ...characters].some(c => c && (c.portrait === option.value || sameName(c.name, option.dataset.name)))) || portraits[0];
  const initCast = () => {
    if (!comic()) return;
    if (!player) {
      const option = nextPortrait();
      let name = option.dataset.name, number = 2;
      while (characters.some(c => sameName(c.name, name))) name = `${option.dataset.name} ${number++}`;
      player = { name, color: '#203f34', portrait: option.value };
    }
    for (const actor of characters) actor.portrait ||= nextPortrait().value;
  };
  const turns = new Map(rows(el('TurnsText').value).map(row => {
    const [number, kind, references, options, threshold, skip] = row.split('|').map(x => x.trim());
    return [Number(number), { kind, references: (references || '').split(';').map(x => x.trim()).filter(Boolean),
      options: (options || '').split(';').map(x => x.trim()).filter(Boolean), threshold: threshold || '2', skippable: /^(да|yes|true)$/i.test(skip) }];
  }));
  const lines = rows(el('LinesText').value).map((row, i) => {
    const colon = row.indexOf(':');
    return { speaker: row.slice(0, colon).trim(), text: row.slice(colon + 1).trim(), turn: turns.get(i + 1) };
  });
  const student = name => sameName(name, 'Ученик');
  const speakerLabel = name => comic() && student(name) ? `${player.name} (ученик)` : name;
  // Match the server's comparison when locating the correct option in existing material.
  const answerKey = value => {
    let text = value.normalize('NFC').replace(/[\u00a0\u202f]/g, ' ').replace(/[‘’ʼ`]/g, "'")
      .replace(/[“”«»]/g, '"').replace(/[‐‑‒–—−]/g, '-').replace(/[Ææ]/g, 'ӕ')
      .replace(/\s+/g, ' ').trim().replace(/[.,?!]+$/, '');
    while (text.length > 1 && /["')\]]$/.test(text)) {
      const last = text.at(-1), opening = last === ')' ? '(' : last === ']' ? '[' : last;
      if (!text.startsWith(opening)) break;
      text = text.slice(1, -1).replace(/[.,?!]+$/, '');
    }
    return text.toLocaleLowerCase('ru');
  };
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const button = (text, action, label) => {
    const node = element('button', text, 'builder-small-button'); node.type = 'button';
    if (label) node.setAttribute('aria-label', label);
    node.addEventListener('click', action); return node;
  };
  const sync = () => {
    const serialize = c => [c.name, c.color, ...(comic() ? [c.portrait] : [])].join(' | ');
    el('CharactersText').value = characters.map(serialize).join('\n');
    el('ComicPlayerText').value = comic() ? serialize(player) : '';
    el('LinesText').value = lines.map(line => `${line.speaker}: ${line.text}`).join('\n');
    el('TurnsText').value = lines.flatMap((line, i) => line.turn ? [
      `${i + 1} | ${line.turn.kind} | ${line.turn.references.join('; ')} | ${line.turn.options.join('; ')} | ${line.turn.threshold} | ${line.turn.skippable ? 'да' : 'нет'}`
    ] : []).join('\n');
  };
  const invalidText = value => /[A-Za-z|\r\n]/.test(value);
  let characterIndex = -1, lineIndex = -1, insertAt = null, opener;
  const open = (dialog, trigger) => { opener = trigger; dialog.showModal(); };
  for (const dialog of [el('character-dialog'), el('line-dialog')]) {
    // Modal drafts are independent of the material form, including native validation.
    dialog.querySelectorAll('input, select, textarea').forEach(control => control.setAttribute('form', 'dialogue-modal-fields'));
    dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('close', () => { if (document.activeElement === document.body && opener?.isConnected) opener.focus(); });
    // Enter in a modal must never submit the outer draft form.
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Tab') {
        const focusable = [...dialog.querySelectorAll('button, input, select, textarea, [tabindex]')]
          .filter(control => !control.disabled && control.tabIndex >= 0 && control.getClientRects().length);
        const first = focusable[0], last = focusable.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
      if (event.key === 'Enter' && event.target.tagName === 'INPUT' && event.target.type !== 'checkbox' && event.target.type !== 'radio') {
        event.preventDefault(); el(dialog.id === 'character-dialog' ? 'save-character' : 'save-line').click();
      }
    });
  }
  const playerIndex = -2;
  for (const portrait of portraits) portrait.addEventListener('change', () => {
    const name = el('character-name');
    if (!name.value.trim() || portraits.some(option => option.dataset.name === name.value))
      name.value = portrait.dataset.name;
  });
  const editCharacter = (index, trigger) => {
    characterIndex = index;
    const actor = index === playerIndex ? player : characters[index];
    el('character-portraits').hidden = !comic();
    el('character-name').value = actor?.name || '';
    if (comic()) {
      const selected = portraits.find(option => option.value === actor?.portrait) || nextPortrait();
      selected.checked = true;
      if (!actor && ![player, ...characters].some(c => sameName(c.name, selected.dataset.name)))
        el('character-name').value = selected.dataset.name;
    }
    const palette = el('character-color');
    const color = actor?.color.toLowerCase();
    palette.querySelector('[data-custom]')?.remove();
    if (color && ![...palette.options].some(option => option.value === color)) {
      const custom = new Option('Текущий цвет · ' + color, color);
      custom.dataset.custom = '';
      palette.add(custom);
    }
    palette.value = color || palette.options[0].value;
    el('remove-actor').hidden = !comic() || index < 0 || lines.some(l => sameName(l.speaker, actor.name));
    el('character-error').textContent = '';
    el('character-dialog-title').textContent = index === playerIndex ? 'Персонаж ученика' : actor ? 'Настройки персонажа' : 'Добавить персонажа';
    el('save-character').textContent = actor ? 'Сохранить изменения' : 'Добавить персонажа';
    open(el('character-dialog'), trigger);
    if (!comic()) el('character-name').focus();
    else {
      portraits.find(option => option.checked)?.focus({ preventScroll: true });
      el('character-dialog').scrollTop = 0;
    }
  };
  el('remove-actor').addEventListener('click', () => {
    if (characterIndex < 0 || !comic() || lines.some(l => sameName(l.speaker, characters[characterIndex].name))) return;
    characters.splice(characterIndex, 1);
    render(); el('character-dialog').close(); el('add-character').focus();
  });

  // The role picker and the scene strip share exactly the same avatar templates.
  const portraitFor = actor => {
    const image = portraits.find(option => option.value === actor?.portrait)?.nextElementSibling?.cloneNode();
    if (image) image.className = 'builder-portrait';
    return image;
  };
  const focusFrame = index => {
    const target = el('builder-lines').children[index]?.querySelector('.comic-frame-edit') ?? el('add-line');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  };
  const drawComic = (cast, conversation) => {
    [player, ...characters].forEach((actor, index) => {
      const role = index ? 'Собеседник' : 'Ученик';
      const control = button('', e => editCharacter(index ? index - 1 : playerIndex, e.currentTarget),
        'Настроить персонажа ' + actor.name + ' · ' + role);
      control.className = 'comic-role';
      const image = portraitFor(actor);
      if (image) control.append(image);
      control.append(element('strong', actor.name), element('span', role));
      cast.append(control);
    });
    const legacy = lines.findIndex(line => line.turn?.kind === 'free');
    const upgrade = el('comic-upgrade');
    upgrade.replaceChildren();
    upgrade.hidden = legacy < 0;
    if (legacy >= 0) {
      upgrade.append(element('p', 'В прежних ответах нет вариантов. До сохранения дополните их, не меняя опубликованную версию.'),
        button('Исправить кадр ' + (legacy + 1), e => editLine(legacy, e.currentTarget)));
    }
    if (!lines.length) conversation.append(element('p',
      characters.length ? 'Начните с реплики собеседника. Затем добавьте ответ ученика.' : 'Добавьте собеседника для героя ученика.', 'builder-empty'));
    el('add-line').disabled = !characters.length || lines.length >= 200;
    el('add-turn').disabled = !characters.length || lines.length >= 200 || lines.filter(line => line.turn).length >= 100;
    lines.forEach((line, i) => {
      const actor = student(line.speaker) ? player : characters.find(c => sameName(c.name, line.speaker));
      const card = element('article', undefined, 'comic-frame' + (line.turn ? ' is-student' : ''));
      const edit = button('', e => editLine(i, e.currentTarget), 'Изменить реплику ' + (i + 1) + ' · ' + speakerLabel(line.speaker));
      edit.className = 'comic-frame-edit';
      const name = element('span', (i + 1) + '. ' + speakerLabel(line.speaker), 'comic-frame-name');
      const image = portraitFor(actor);
      if (image) name.prepend(image);
      edit.append(name, element('span', 'Изменить', 'comic-edit-label'));
      if (line.turn) {
        const turn = line.turn, old = turn.kind === 'free';
        if (old) edit.append(element('span', 'Добавьте варианты', 'comic-upgrade-label'));
        for (const answer of old ? turn.references : turn.options) {
          const right = !old && turn.references.some(v => answerKey(v) === answerKey(answer));
          const option = element('span', answer, 'comic-option' + (right ? ' is-correct' : ''));
          if (right) option.prepend(element('span', '✓ Верно', 'comic-badge'));
          edit.append(option);
        }
      } else edit.append(element('span', line.text, 'comic-bubble'));
      const more = element('details', undefined, 'comic-more');
      const summary = element('summary', '•••');
      summary.setAttribute('aria-label', 'Действия с кадром ' + (i + 1));
      const controls = element('div', undefined, 'builder-actions');
      const move = delta => {
        [lines[i], lines[i + delta]] = [lines[i + delta], lines[i]];
        render(); focusFrame(i + delta);
      };
      const up = button('Выше', () => move(-1)), down = button('Ниже', () => move(1));
      up.disabled = !i; down.disabled = i === lines.length - 1;
      const insert = button('Вставить после', e => editLine(-1, e.currentTarget, false, i + 1));
      insert.disabled = lines.length >= 200;
      const copy = button('Дублировать', () => {
        lines.splice(i + 1, 0, structuredClone(line)); render(); focusFrame(i + 1);
      });
      copy.disabled = insert.disabled || Boolean(line.turn && el('add-turn').disabled);
      const remove = button('Удалить', () => {
        if (!window.confirm('Удалить кадр ' + (i + 1) + ' вместе с репликой?')) return;
        lines.splice(i, 1); render(); focusFrame(Math.min(i, lines.length - 1));
      });
      controls.append(insert, copy, up, down, remove);
      more.append(summary, controls); card.append(edit, more); conversation.append(card);
    });
  };
  const render = () => {
    initCast();
    sync();
    root.dataset.format = comic() ? 'comic' : 'chat';
    const formatTitle = el('dialogue-format-title');
    if (formatTitle) formatTitle.textContent = comic() ? 'комикс' : 'диалог';
    const title = el('dialogue-title-label');
    if (title) title.textContent = comic() ? 'Название комикса' : 'Название диалога';
    (comic() ? el('builder-lines').parentElement : el('lines-heading').parentElement).append(el('builder-add'));
    for (const dialog of [el('line-dialog'), el('character-dialog')]) dialog.classList.toggle('is-comic', comic());
    el('lines-heading').firstChild.textContent = comic() ? 'Кадры ' : 'Диалог ';
    el('builder-lines-help').hidden = comic();
    el('add-turn').hidden = !comic();
    el('add-line').textContent = comic() ? 'Реплика' : 'Добавить реплику';
    el('add-line').disabled = false;
    el('comic-upgrade').hidden = true;
    el('characters-help').textContent = comic()
      ? 'Нажмите на героя, чтобы изменить имя и внешний вид.'
      : 'Добавьте собеседников. Ученик уже доступен при создании реплики.';
    const cast = el('builder-characters'), conversation = el('builder-lines');
    cast.replaceChildren(); conversation.replaceChildren();
    if (comic()) { drawComic(cast, conversation); return; }
    const renderCharacter = (c, i) => {
      const card = element('div', undefined, 'builder-character');
      const dot = element('span', c.name.slice(0, 1), 'builder-avatar'); dot.style.backgroundColor = c.color;
      card.append(dot);
      const actions = element('div', undefined, 'builder-actions');
      actions.append(button('Настроить', event => editCharacter(i, event.currentTarget), `Настроить персонажа ${c.name}`));
      const remove = button('Удалить', () => { characters.splice(i, 1); render(); el('add-character').focus(); }, `Удалить персонажа ${c.name}`);
      remove.disabled = lines.some(l => l.speaker === c.name);
      if (remove.disabled) remove.title = 'Сначала удалите или измените реплики этого персонажа';
      actions.append(remove);
      card.append(element('strong', c.name), actions);
      cast.append(card);
    };
    characters.forEach(renderCharacter);
    if (!characters.length) cast.append(element('p', 'Здесь появятся персонажи диалога.', 'builder-empty'));
    if (!lines.length) conversation.append(element('p', 'Добавьте первую реплику собеседника или ответ ученика.', 'builder-empty'));
    lines.forEach((line, i) => {
      const card = element('article', undefined, `builder-line${student(line.speaker) ? ' is-student' : ''}`);
      const heading = element('div', undefined, 'builder-heading');
      heading.append(element('strong', `${i + 1}. ${speakerLabel(line.speaker)}`));
      const actions = element('div', undefined, 'builder-actions');
      actions.append(button('Изменить', event => editLine(i, event.currentTarget), `Изменить реплику ${i + 1}`));
      const move = delta => { [lines[i], lines[i + delta]] = [lines[i + delta], lines[i]]; render();
        el('builder-lines').children[i + delta].querySelector('button').focus(); };
      const up = button('↑', () => move(-1), `Поднять реплику ${i + 1}`); up.disabled = i === 0;
      const down = button('↓', () => move(1), `Опустить реплику ${i + 1}`); down.disabled = i === lines.length - 1;
      actions.append(up, down, button('Удалить', () => { lines.splice(i, 1); render(); el('add-line').focus(); }, `Удалить реплику ${i + 1}`));
      heading.append(actions); card.append(heading);
      if (line.text) card.append(element('p', line.text));
      if (line.turn) {
        card.append(element('p', line.turn.kind === 'choice' ? 'Выбор из вариантов' : 'Ввод текста', 'field-help'));
        const answers = element('ul', undefined, 'builder-answer-preview');
        (line.turn.kind === 'choice' ? line.turn.options : line.turn.references).forEach(answer => {
          answers.append(element('li', `${line.turn.references.includes(answer) ? '✓ ' : ''}${answer}`));
        });
        card.append(answers);
      }
      conversation.append(card);
    });
  };
  el('DialogueFormat').addEventListener('change', render);
  el('add-character').addEventListener('click', event => editCharacter(-1, event.currentTarget));
  el('save-character').addEventListener('click', () => {
    const name = el('character-name').value.trim();
    const duplicate = characters.some((c, i) => i !== characterIndex && sameName(c.name, name)) ||
      (comic() && characterIndex !== playerIndex && sameName(player.name, name));
    const error = !name ? 'Укажите имя персонажа.' : invalidText(name) || /[:;]/.test(name) ? 'Используйте имя без латинских букв, двоеточия и разделителей.' :
      student(name) ? 'Ученик уже добавлен. Выберите его при создании реплики.' :
      duplicate ? 'Персонаж с таким именем уже есть.' : '';
    el('character-error').textContent = error;
    if (error) { el('character-name').focus(); return; }
    const c = { name, color: el('character-color').value,
      portrait: comic() ? portraits.find(p => p.checked).value : characters[characterIndex]?.portrait };
    if (characterIndex === playerIndex) player = c;
    else if (characterIndex < 0) characters.push(c);
    else { const old = characters[characterIndex].name; lines.forEach(l => { if (sameName(l.speaker, old)) l.speaker = name; }); characters[characterIndex] = c; }
    render(); el('character-dialog').close(); el('add-character').focus();
  });

  const missingCorrect = 'Отметьте верный вариант кружком слева.';
  let choiceAnswers = [], freeAnswers = [], correct = 0;
  const choice = () => comic() || el('line-kind').value === 'choice';
  const renderAnswers = () => {
    const answers = choice() ? choiceAnswers : freeAnswers;
    const container = el('line-answers'); container.replaceChildren();
    el('answer-help').textContent = choice() ? 'Добавьте 2–4 варианта и отметьте один правильный.' : 'Добавьте 1–3 допустимые формулировки ответа.';
    el('add-answer').textContent = choice() ? 'Добавить вариант' : 'Добавить допустимый ответ';
    el('add-answer').disabled = answers.length >= (choice() ? 4 : 3);
    answers.forEach((answer, i) => {
      const row = element('div', undefined, 'builder-answer-row');
      if (choice()) {
        const radio = document.createElement('input'); radio.type = 'radio'; radio.name = 'builder-correct'; radio.checked = i === correct;
        radio.setAttribute('form', 'dialogue-modal-fields');
        radio.setAttribute('aria-label', `Вариант ${i + 1} правильный`);
        radio.addEventListener('change', () => {
          correct = i;
          if (el('line-error').textContent === missingCorrect) el('line-error').textContent = '';
        });
        row.append(radio);
      }
      const label = element('label', choice() ? `Вариант ${i + 1}` : `Допустимый ответ ${i + 1}`);
      if (comic()) label.append(element('span', ' · Верный', 'comic-correct'));
      const input = document.createElement('input'); input.dataset.ossetian = ''; input.value = answer; input.maxLength = choice() ? 200 : 300;
      input.setAttribute('form', 'dialogue-modal-fields');
      input.addEventListener('input', () => { answers[i] = input.value; }); label.append(input); row.append(label);
      const remove = button('×', () => {
        answers.splice(i, 1); if (correct === i) correct = comic() ? -1 : 0; else if (correct > i) correct--;
        renderAnswers(); el('add-answer').focus();
      }, `Удалить ответ ${i + 1}`);
      remove.disabled = answers.length <= (choice() ? 2 : 1); row.append(remove); container.append(row);
    });
  };
  const updateSpeaker = () => { const isStudent = student(el('line-speaker').value);
    el('student-settings').hidden = !isStudent;
    el('line-text-label').hidden = comic() && isStudent && !el('line-text').value;
    el('line-text-label').firstChild.textContent = !isStudent ? 'Текст реплики'
      : comic() ? 'Заметка к ответу (видна только автору)' : 'Текст реплики ученика (необязательно)';
    if (comic()) el('line-dialog-title').textContent = isStudent ? 'Ответ ученика' : lineIndex < 0 ? 'Новая реплика' : 'Кадр ' + (lineIndex + 1);
  };
  const editLine = (index, trigger, answer = false, after = null) => {
    lineIndex = index; insertAt = after;
    const line = lines[index], turn = line?.turn;
    const select = el('line-speaker'); select.replaceChildren();
    [...characters.map(c => c.name), 'Ученик'].forEach(name => { const option = element('option', speakerLabel(name)); option.value = name; select.append(option); });
    select.value = line?.speaker || (answer ? 'Ученик' : characters[0]?.name || 'Ученик');
    el('line-text').value = line?.text || '';
    const legacy = comic() && turn?.kind === 'free';
    el('line-kind-label').hidden = comic();
    el('line-kind').disabled = comic();
    el('line-kind').value = comic() ? 'choice' : turn?.kind || 'choice';
    el('line-options').open = !comic();
    choiceAnswers = turn?.kind === 'choice' ? [...turn.options] : ['', ''];
    freeAnswers = turn?.kind === 'free' ? [...turn.references] : [''];
    correct = choiceAnswers.findIndex(value => turn?.references[0] !== undefined && answerKey(value) === answerKey(turn.references[0]));
    if (!comic() && correct < 0) correct = 0;
    const old = el('previous-answers');
    old.hidden = !legacy; old.replaceChildren();
    if (legacy) {
      // Never reinterpret another accepted answer as a distractor. Keep the original
      // answers here until the author deliberately saves the replacement options.
      if (freeAnswers.length === 1) {
        choiceAnswers[0] = freeAnswers[0]; correct = 0;
        old.append(element('p', 'Прежний ответ уже отмечен верным. Добавьте другой вариант.'));
      } else {
        old.append(element('p', 'Раньше принимались все эти ответы. Выберите один верный и добавьте неверный. Сохранение заменит прежний набор в черновике.'));
        for (const reference of freeAnswers) old.append(button(reference, () => {
          choiceAnswers[0] = reference; correct = 0; renderAnswers();
          el('line-answers').querySelectorAll('label input')[1].focus();
        }, 'Взять за верный: ' + reference));
      }
      if (freeAnswers.some(text => text.length > 200))
        old.append(element('p', 'Для кнопки сократите длинную реплику до 200 символов. Исходный текст не обрезан.'));
    }
    el('line-threshold').value = turn?.threshold || '2'; el('line-skippable').checked = turn?.skippable || false;
    el('line-error').textContent = '';
    el('line-dialog-title').textContent = index < 0 ? 'Добавить реплику' : `Реплика ${index + 1}`;
    el('save-line').textContent = index < 0 ? 'Добавить реплику' : 'Сохранить изменения';
    updateSpeaker(); renderAnswers(); open(el('line-dialog'), trigger);
    if (comic() && !legacy) {
      const control = student(select.value) ? el('line-answers').querySelector('label input') : el('line-text');
      control.focus({ preventScroll: true });
    } else select.focus({ preventScroll: true });
    el('line-dialog').scrollTop = 0;
  };
  el('add-turn').addEventListener('click', event => editLine(-1, event.currentTarget, true));
  el('add-line').addEventListener('click', event => editLine(-1, event.currentTarget));
  el('line-speaker').addEventListener('change', updateSpeaker);
  el('line-kind').addEventListener('change', renderAnswers);
  el('add-answer').addEventListener('click', () => { (choice() ? choiceAnswers : freeAnswers).push(''); renderAnswers();
    el('line-answers').lastElementChild.querySelector('label input').focus(); });
  el('save-line').addEventListener('click', () => {
    const speaker = el('line-speaker').value, text = el('line-text').value.trim(), isStudent = student(speaker);
    const answers = (choice() ? choiceAnswers : freeAnswers).map(x => x.trim());
    const threshold = Number(el('line-threshold').value);
    let errorField = el('line-text');
    let error = !text && !isStudent ? 'Введите текст реплики.' : invalidText(text) ? 'Реплика должна быть на одной строке, без латинских букв и разделителя |.' : '';
    if (isStudent && !error) {
      const invalidAnswer = answers.findIndex(x => !x || invalidText(x) || x.includes(';'));
      const duplicateAnswer = answers.findIndex((x, i) => answers.slice(0, i).some(previous => answerKey(previous) === answerKey(x)));
      if (invalidAnswer >= 0) {
        error = 'Заполните ответы без латинских букв и разделителей.';
        errorField = el('line-answers').querySelectorAll('label input')[invalidAnswer];
      } else if (duplicateAnswer >= 0) {
        error = 'Варианты ответа должны различаться.';
        errorField = el('line-answers').querySelectorAll('label input')[duplicateAnswer];
      } else if (comic() && answers.some(answer => answer.length > 200)) {
        error = 'Сократите вариант до 200 символов.';
        errorField = el('line-answers').querySelectorAll('label input')[answers.findIndex(answer => answer.length > 200)];
      } else if (comic() && correct < 0) {
        error = missingCorrect;
        errorField = el('line-answers').querySelector('input[type=radio]');
      } else if (!Number.isInteger(threshold) || threshold < 1 || threshold > 2147483647) {
        error = 'Укажите номер попытки от 1.'; errorField = el('line-threshold');
      }
    }
    el('line-error').textContent = error;
    if (error) {
      if (errorField === el('line-threshold')) el('line-options').open = true;
      errorField.focus();
      el('line-error').scrollIntoView({ block: 'nearest' });
      return;
    }
    if (comic() && !isStudent && lines[lineIndex]?.turn &&
        !window.confirm('Заменить ответ ученика репликой собеседника? Варианты этого кадра будут удалены.')) return;
    const line = { speaker, text, turn: isStudent ? { kind: choice() ? 'choice' : 'free',
      references: choice() ? [answers[correct]] : answers, options: choice() ? answers : [], threshold: String(threshold), skippable: el('line-skippable').checked } : null };
    if (lineIndex < 0) lines.splice(insertAt ?? lines.length, 0, line); else lines[lineIndex] = line;
    render(); el('line-dialog').close();
    if (comic() && (lineIndex >= 0 || insertAt !== null)) focusFrame(lineIndex >= 0 ? lineIndex : insertAt);
    else (comic() && !isStudent ? el('add-turn') : el('add-line')).focus();
  });
  root.closest('form').addEventListener('submit', event => {
    if (el('character-dialog').open || el('line-dialog').open) { event.preventDefault(); return; }
    sync();
    if (comic() && lines.some(line => line.turn?.kind === 'free')) {
      event.preventDefault();
      el('comic-upgrade').querySelector('button').focus();
      return;
    }
    if (!event.defaultPrevented) submitting = true;
  });
  render();
  const form = root.closest('form');
  const signature = () => JSON.stringify([...new FormData(form)]);
  const initial = signature();
  let submitting = false;
  window.addEventListener('pageshow', () => { submitting = false; });
  window.addEventListener('beforeunload', event => {
    if (!submitting && comic() && (signature() !== initial || el('line-dialog').open || el('character-dialog').open)) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
})();
