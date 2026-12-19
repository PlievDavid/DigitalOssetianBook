(() => {
  const tabs = document.querySelectorAll('[data-editor-tab]');
  const filter = document.getElementById('editor-kind-filter');
  if (tabs.length && filter) {
    let active = location.hash === '#editor-archived' ? 'archived' : 'drafts';
    const search = document.getElementById('editor-search');
    const sort = document.getElementById('editor-sort');
    const dialect = document.getElementById('editor-dialect-filter');
    const panels = ['drafts', 'published', 'archived'].map(group => document.getElementById(`editor-${group}`));
    panels.forEach(panel => panel.querySelectorAll('.editor-item').forEach((item, index) => {
      item.dataset.originalOrder = index;
      const title = item.querySelector('h3');
      item.dataset.search = window.AdamExerciseUx.normalize([title.textContent, title.dataset.materialId,
        item.querySelector('.editor-task-details')?.textContent].join(' '));
    }));
    const refresh = () => {
      const query = window.AdamExerciseUx.normalize(search.value).replace(/^[№#]\s*/, '');
      tabs.forEach(tab => { const selected = tab.dataset.editorTab === active; tab.classList.toggle('is-active', selected); tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1; });
      panels.forEach(panel => {
        panel.hidden = panel.id !== `editor-${active}`;
        const items = Array.from(panel.querySelectorAll('.editor-item'));
        items.sort((a, b) => {
          const titleA = a.querySelector('h3').textContent.trim(), titleB = b.querySelector('h3').textContent.trim();
          if (sort.value === 'title-asc') return titleA.localeCompare(titleB, 'ru');
          if (sort.value === 'title-desc') return titleB.localeCompare(titleA, 'ru');
          if (sort.value === 'kind') return a.querySelector('.editor-item-type').textContent.localeCompare(b.querySelector('.editor-item-type').textContent, 'ru') || titleA.localeCompare(titleB, 'ru');
          return Number(a.dataset.originalOrder) - Number(b.dataset.originalOrder);
        });
        let visible = 0;
        items.forEach(item => {
          item.hidden = (filter.value !== 'all' && item.dataset.kind !== filter.value)
            || (dialect?.value && item.dataset.dialect !== dialect.value)
            || !item.dataset.search.includes(query);
          if (!item.hidden) visible++;
          panel.insertBefore(item, panel.querySelector('.editor-empty'));
        });
        panel.querySelector('.editor-empty').hidden = visible > 0;
      });
    };
    tabs.forEach(tab => tab.addEventListener('click', () => { active = tab.dataset.editorTab; refresh(); }));
    tabs.forEach((tab, index) => tab.addEventListener('keydown', event => {
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else return;
      event.preventDefault(); active = tabs[next].dataset.editorTab; refresh(); tabs[next].focus();
    }));
    dialect?.addEventListener('change', refresh);
    filter.addEventListener('change', refresh); search.addEventListener('input', refresh); sort.addEventListener('change', refresh); refresh();
    document.querySelectorAll('form[data-confirm]').forEach(form => form.addEventListener('submit', event => {
      if (!window.confirm(form.dataset.confirm)) event.preventDefault();
    }));
  }

  const formRoot = document.getElementById('editor-form-app');
  if (!formRoot) return;
  const kind = formRoot.dataset.kind;
  const words = JSON.parse(document.getElementById('editor-words-data').textContent);
  const byId = new Map(words.map(word => [word.id, word]));
  const fixAe = text => text.replaceAll('æ', 'ӕ').replaceAll('Æ', 'Ӕ');
  const wordKey = text => fixAe(text.trim()).toLocaleLowerCase('ru').replace(/\u0301/g, '').normalize('NFC');

  // Preview only. Never write to the author's input, even when changing the cast
  // or reordering rows. The server computes the title again at save time.
  const titleHint = document.getElementById('exercise-title-hint');
  if (titleHint) {
    const value = id => document.getElementById(id)?.value?.trim() ?? '';
    const names = (id, firstColumn) => value(id).split(/\r?\n/).map(row =>
      (firstColumn ? row.split('|', 1)[0] : row).trim()).filter(Boolean);
    const list = (prefix, values) => values.length ? prefix + ': ' + values.slice(0, 3).join(', ') +
      (values.length > 3 ? '…' : '') : '';
    function suggestion() {
      if (kind === 'grouping') return list('Группы', names('GroupingGroupsText'));
      if (kind === 'matching') return list('Найдите пары', names('PairsText', true));
      if (kind === 'picture') return value('picture-mode') === 'free'
        ? 'Напишите слово по картинке' : 'Выберите слово по картинке';
      if (kind === 'dialogue') {
        const comic = value('DialogueFormat') === 'comic';
        const cast = names('CharactersText', true);
        if (comic) cast.push(...names('ComicPlayerText', true));
        return list(comic ? 'Комикс' : 'Диалог', cast);
      }
      const marker = value('GrammarBlank'), parts = value('GrammarPrompt').split(marker);
      return marker && parts.length === 2 && parts.some(Boolean) ? parts.join('…') : '';
    }
    function previewTitle() {
      let text = fixAe(suggestion()).replace(/\s+/g, ' ').trim();
      if (text.length > 80) text = text.slice(0, 79).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…';
      titleHint.textContent = text ? 'Если оставить пустым: «' + text + '»' : 'Можно оставить пустым. Подберём название по заданию.';
    }
    // Builders synchronously update the hidden question fields on these events.
    for (const event of ['input', 'change', 'click']) formRoot.addEventListener(event, previewTitle);
    document.addEventListener('DOMContentLoaded', previewTitle);
  }

  const markRequired = () => {
    formRoot.querySelectorAll('label').forEach(label => {
      const field = label.control;
      const required = field?.required && field.type !== 'radio' && !field.disabled;
      const marker = label.querySelector(':scope > .editor-field-title > .editor-required');
      if (marker) { marker.hidden = !required; return; }
      if (!required) return;
      const title = [...label.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      if (!title) return;
      const heading = document.createElement('span');
      heading.className = 'editor-field-title';
      heading.textContent = title.textContent.trim();
      const mark = document.createElement('span');
      mark.className = 'editor-required';
      mark.textContent = ' *';
      mark.setAttribute('aria-hidden', 'true');
      heading.append(mark);
      title.replaceWith(heading);
    });
  };

  if (kind === 'listening' || kind === 'choice') {
    const section = document.getElementById('listening-options-editor');
    const rows = document.getElementById('listening-option-rows');
    const template = document.getElementById('listening-option-template');
    const add = document.getElementById('listening-add-option');
    const minimum = Number(section.dataset.min);
    const maximum = Number(section.dataset.max);
    const syncOptions = () => {
      [...rows.children].forEach((row, index) => {
        const position = index + 1;
        const input = row.querySelector('[data-ossetian]');
        const label = row.firstElementChild;
        const radio = row.querySelector('input[type=radio], input[type=checkbox]');
        const remove = row.querySelector('.listening-remove');
        input.id = `listening-option-${position}`;
        input.name = `ListeningOptions[${index}]`;
        label.htmlFor = input.id;
        const caption = label.querySelector('.editor-field-title')?.firstChild || label.firstChild;
        if (caption) caption.textContent = `Вариант ${position}`;
        else label.textContent = `Вариант ${position}`;
        radio.value = String(position);
        radio.setAttribute('aria-label', `Вариант ${position} — правильный`);
        remove.setAttribute('aria-label', `Удалить вариант ${position}`);
        remove.disabled = rows.children.length <= minimum;
      });
      add.disabled = rows.children.length >= maximum;
      markRequired();
    };
    add.addEventListener('click', () => {
      if (rows.children.length >= maximum) return;
      const row = template.content.firstElementChild.cloneNode(true);
      rows.append(row);
      syncOptions();
      row.querySelector('[data-ossetian]').focus();
    });
    rows.addEventListener('click', event => {
      const button = event.target.closest('.listening-remove');
      if (!button || rows.children.length <= minimum) return;
      const row = button.closest('.editor-listening-option');
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      syncOptions();
      next?.querySelector('[data-ossetian]')?.focus();
    });
    syncOptions();
  }

  if (kind === 'grammar') {
    const prompt = document.getElementById('GrammarPrompt');
    const blank = document.getElementById('GrammarBlank');
    const correct = document.getElementById('GrammarCorrect');
    const sentence = document.getElementById('grammar-sentence');
    const preview = document.getElementById('grammar-word-preview');
    const status = document.getElementById('grammar-selection-status');
    const apply = document.getElementById('grammar-insert-blank');
    blank.value ||= '___';
    const marker = prompt.value.indexOf(blank.value);
    let answer = correct.value;
    // В старых черновиках рядом с пользовательской меткой могла храниться полная форма.
    if (marker >= 0 && blank.value !== '___') {
      const prefix = prompt.value.slice(0, marker).match(/[\p{L}\p{M}]+$/u)?.[0];
      if (prefix && answer.toLowerCase().startsWith(prefix.toLowerCase()) && answer.length > prefix.length)
        answer = answer.slice(prefix.length);
    }
    let range = marker >= 0 && answer ? { start: marker, end: marker + answer.length } : null;
    sentence.value = range ? prompt.value.slice(0, marker) + answer + prompt.value.slice(marker + blank.value.length) : prompt.value;

    function renderPreview() {
      preview.hidden = !range;
      preview.replaceChildren();
      if (!range) return;
      const placeholder = document.createElement('span');
      placeholder.className = 'editor-grammar-blank';
      placeholder.textContent = '…';
      placeholder.setAttribute('aria-label', 'Пропуск');
      preview.append(sentence.value.slice(0, range.start), placeholder, sentence.value.slice(range.end));
    }

    function selection() {
      const value = sentence.value.slice(sentence.selectionStart, sentence.selectionEnd);
      if (!value.trim() || value.trim() !== value || value.length > 200 || value.includes(blank.value)) return null;
      return { start: sentence.selectionStart, end: sentence.selectionEnd, value };
    }

    function syncSelection() {
      apply.disabled = !selection();
    }

    sentence.addEventListener('input', () => {
      if (range) status.textContent = 'Предложение изменилось. Выделите пропуск заново.';
      range = null;
      prompt.value = sentence.value;
      correct.value = '';
      syncSelection();
      renderPreview();
    });
    for (const event of ['select', 'pointerup', 'keyup', 'touchend']) sentence.addEventListener(event, syncSelection);
    apply.addEventListener('click', () => {
      const chosen = selection();
      if (!chosen) return;
      const remaining = sentence.value.slice(0, chosen.start) + sentence.value.slice(chosen.end);
      if (remaining.includes(blank.value)) {
        status.textContent = 'Уберите старый пропуск из текста и выделите нужные буквы заново.';
        return;
      }
      range = chosen;
      prompt.value = sentence.value.slice(0, chosen.start) + blank.value + sentence.value.slice(chosen.end);
      correct.value = chosen.value;
      status.textContent = 'Скрыто: «' + chosen.value + '»';
      renderPreview();
    });
    renderPreview();
  }
  markRequired();

  if (kind === 'picture') {
    const section = document.getElementById('picture-editor');
    const mode = document.getElementById('picture-mode');
    const updateMode = () => {
      const free = mode.value === 'free';
      document.getElementById('picture-distractors-block').hidden = free;
      document.getElementById('picture-mode-hint').hidden = !free;
      section.dataset.mode = mode.value;
      section.querySelectorAll('#picture-distractors-block input').forEach(input => { input.disabled = free; input.required = !free; });
      markRequired();
    };
    mode.addEventListener('change', updateMode); updateMode();
    const imageInput = document.getElementById('picture-image');
    const imagePreview = document.getElementById('picture-image-preview');
    const existingImage = imagePreview.getAttribute('src');
    let imageUrl = null;
    imageInput.addEventListener('change', () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      const image = imageInput.files[0];
      imageUrl = image ? URL.createObjectURL(image) : null;
      document.getElementById('picture-file-name').textContent = image
        ? `${image.name} · ${(image.size / 1024 / 1024).toFixed(1)} МБ`
        : existingImage ? 'Текущая картинка сохранена' : 'Файл не выбран';
      if (imageUrl || existingImage) imagePreview.src = imageUrl || existingImage;
      else imagePreview.removeAttribute('src');
      imagePreview.hidden = !imageUrl && !existingImage;
    });
  }

  const coverInput = document.getElementById('editor-cover');
  if (coverInput) {
    const coverLabel = document.getElementById('editor-cover-name');
    const coverPreview = document.getElementById('editor-cover-preview');
    const existingCover = coverPreview.getAttribute('src');
    let coverUrl = null;
    coverInput.addEventListener('change', () => {
      if (coverUrl) URL.revokeObjectURL(coverUrl);
      const cover = coverInput.files[0];
      coverUrl = cover ? URL.createObjectURL(cover) : null;
      coverLabel.textContent = cover
        ? `${cover.name} · ${(cover.size / 1024 / 1024).toFixed(1)} МБ`
        : existingCover ? 'Текущая обложка сохранена' : 'Файл не выбран';
      if (coverUrl || existingCover) coverPreview.src = coverUrl || existingCover;
      else coverPreview.removeAttribute('src');
      coverPreview.hidden = !coverUrl && !existingCover;
    });
  }

  const splitWords = text => text.trim().split(/\s+/).filter(Boolean);
  if (kind === 'translation') {
    const answer = document.getElementById('OssetianAnswer');
    const pieces = document.getElementById('TranslationDistractorsText');
    const preview = document.getElementById('editor-piece-preview');
    const showPieces = () => {
      const separator = pieces.value.includes('\n') ? '\n' : ',';
      const tokens = [...splitWords(answer.value), ...pieces.value.split(separator).map(value => value.trim()).filter(Boolean)];
      preview.replaceChildren(...tokens.map(token => {
        const tile = document.createElement('span');
        tile.className = 'word-tile';
        tile.textContent = token;
        return tile;
      }));
      preview.hidden = tokens.length === 0;
    };
    answer.addEventListener('input', showPieces);
    pieces.addEventListener('input', showPieces);
    showPieces();
  }
  const dictionaryKey = text => wordKey(text).replace(/^[.,!?;:«»"()…]+|[.,!?;:«»"()…]+$/g, '');
  const search = document.getElementById('word-search');
  if (search) {
    const results = document.getElementById('word-results');
    const searchStatus = document.getElementById('word-search-status');
    const selectedEl = document.getElementById('selected-words'), hidden = document.getElementById('WordIdsCsv');
    const selected = new Set((hidden.value || '').split(',').filter(Boolean));
    const autoLink = document.getElementById('AutoLinkWords');
    const phrase = autoLink && document.getElementById(kind === 'audio' || kind === 'video' ? 'TokensText' : 'OssetianAnswer');
    const render = () => {
      const effective = new Set(selected);
      if (autoLink?.checked) {
        const keys = new Set(splitWords(phrase.value).map(dictionaryKey).filter(Boolean));
        words.filter(word => keys.has(dictionaryKey(word.ossetian))).forEach(word => effective.add(word.id));
      }
      hidden.value = [...selected].join(','); selectedEl.replaceChildren(); results.replaceChildren();
      for (const id of effective) {
        const word = byId.get(id); if (!word) continue;
        const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'editor-word-chip';
        const wordLabel = fixAe(word.ossetian);
        chip.textContent = `${wordLabel} ×`; chip.setAttribute('aria-label', `Убрать ${wordLabel}`);
        chip.addEventListener('click', () => {
          if (autoLink?.checked) {
            autoLink.checked = false;
            effective.forEach(wordId => selected.add(wordId));
          }
          selected.delete(id);
          render();
        });
        selectedEl.append(chip);
      }
      const query = search.value.trim().toLocaleLowerCase();
      const matches = query ? words.filter(word => !effective.has(word.id) &&
        wordKey(word.ossetian + ' ' + word.russian).includes(wordKey(query))).slice(0, 8) : [];
      searchStatus.textContent = !words.length ? 'Для ручного выбора пока нет опубликованных слов.' :
        query && !matches.length ? 'Подходящих слов для добавления нет.' : '';
      searchStatus.hidden = !searchStatus.textContent;
      matches.forEach(word => {
        const item = document.createElement('button'); item.type = 'button'; item.textContent = `${fixAe(word.ossetian)} — ${word.russian}`;
        item.addEventListener('click', () => { selected.add(word.id); search.value = ''; render(); search.focus(); }); results.append(item);
      });
    };
    search.addEventListener('input', render);
    autoLink?.addEventListener('change', render);
    phrase?.addEventListener('input', render);
    render();
  }

  if (kind === 'audio' || kind === 'video') {
    const tokensArea = document.getElementById('TokensText');
    const hidden = document.getElementById('DistractorsText');
    const container = document.getElementById('editor-steps');
    const saved = hidden.value.split('\n').map(line => line.split('|').map(part => fixAe(part.trim())));
    const pairs = new Map();
    const dictionary = [...new Map(words.map(word => [dictionaryKey(word.ossetian), fixAe(word.ossetian.trim())])).entries()]
      .filter(([key, word]) => key && word.length <= 80 && splitWords(word).length === 1);

    const items = () => {
      const counts = new Map();
      return splitWords(fixAe(tokensArea.value)).map(word => {
        const normalized = dictionaryKey(word);
        const occurrence = (counts.get(normalized) || 0) + 1;
        counts.set(normalized, occurrence);
        return { word, normalized, key: `${normalized}:${occurrence}` };
      });
    };
    items().forEach((item, index) => {
      if (saved[index]?.some(Boolean)) pairs.set(item.key, saved[index]);
    });

    const sync = () => {
      hidden.value = items().map(({ key }) => pairs.get(key)?.join(' | ') || '').join('\n');
    };
    const similarity = (word, candidate) => {
      let score = -Math.abs(word.length - candidate.length);
      for (let i = 1; i <= Math.min(word.length, candidate.length); i++) {
        if (word.slice(-i) === candidate.slice(-i)) score += 3;
        if (word.slice(0, i) === candidate.slice(0, i)) score += 2;
      }
      return score;
    };
    const render = () => {
      container.replaceChildren();
      const tokens = items();
      const correctWords = new Set(tokens.map(item => item.normalized));
      tokens.forEach(({ word, normalized, key }, i) => {
        if (!pairs.has(key)) {
          const candidates = dictionary.filter(([candidate]) => !correctWords.has(candidate))
            .map(([candidate, text]) => ({ text, score: similarity(normalized, candidate) }))
            .sort((left, right) => right.score - left.score);
          pairs.set(key, [candidates[0]?.text || '', candidates[1]?.text || '']);
        }
        const row = document.createElement('div');
        row.className = 'editor-step-row';
        const correct = document.createElement('strong');
        correct.className = 'editor-step-word';
        correct.textContent = `${i + 1}. ${word}`;
        row.append(correct);
        for (let variant = 0; variant < 2; variant++) {
          const input = document.createElement('input');
          input.type = 'text';
          input.required = true;
          input.maxLength = 80;
          input.autocomplete = 'off';
          input.dataset.ossetian = '';
          input.placeholder = `Вариант ${variant + 1}`;
          input.value = pairs.get(key)[variant] || '';
          input.setAttribute('aria-label', `${word}: отвлекающий вариант ${variant + 1}`);
          input.addEventListener('input', event => {
            if (event.isComposing) return;
            pairs.get(key)[variant] = input.value;
            sync();
          });
          row.append(input);
        }
        container.append(row);
      });
      if (!tokens.length) {
        const empty = document.createElement('p');
        empty.className = 'field-help';
        empty.textContent = 'Варианты появятся, когда вы введёте предложение.';
        container.append(empty);
      }
      sync();
    };
    tokensArea.addEventListener('input', event => {
      if (event.isComposing) return;
      render();
    });
    render();
  }

  if (kind === 'book') {
    document.getElementById('clear-legacy-translation')?.addEventListener('click', event => {
      document.getElementById('LiteraryTranslation').value = '';
      event.currentTarget.closest('details').hidden = true;
    });
    const hidden = document.getElementById('ChaptersJson'), container = document.getElementById('editor-chapters');
    let chapters; try { chapters = JSON.parse(hidden.value || '[]'); } catch { chapters = []; }
    if (!Array.isArray(chapters)) chapters = [];
    const tokenize = text => Array.from(text.matchAll(/\s+|[\p{L}\p{M}\p{N}]+(?:-[\p{L}\p{M}\p{N}]+)*|[^\s\p{L}\p{M}\p{N}]+/gu), match => ({ text: match[0], wordId: null }));
    const blank = () => ({ id: crypto.randomUUID(), number: chapters.length + 1, title: '', tokens: [] });
    if (chapters.length === 0) chapters.push(blank());
    const illustrationInput = document.getElementById('IllustrationsJson');
    const illustrationChapter = document.getElementById('IllustrationChapterId');
    let illustrations; try { illustrations = JSON.parse(illustrationInput.value || '[]'); } catch { illustrations = []; }
    const sync = () => {
      chapters.forEach((chapter, index) => { chapter.number = index + 1; }); hidden.value = JSON.stringify(chapters);
      illustrationInput.value = JSON.stringify(illustrations);
      const selected = illustrationChapter.value;
      illustrationChapter.replaceChildren();
      chapters.forEach((chapter, index) => {
        const option = document.createElement('option'); option.value = chapter.id; option.textContent = chapter.title || `Часть ${index + 1}`;
        illustrationChapter.append(option);
      });
      if (chapters.some(chapter => chapter.id === selected)) illustrationChapter.value = selected;
    };
    const renderIllustrations = () => {
      const list = document.getElementById('editor-illustrations'); list.replaceChildren();
      illustrations.forEach((illustration, index) => {
        const entry = document.createElement('section'); entry.className = 'editor-reading-illustration';
        const image = document.createElement('img'); image.src = illustration.imagePath; image.alt = illustration.description || ''; entry.append(image);
        const chapterLabel = document.createElement('label'); chapterLabel.textContent = 'Часть произведения';
        const select = document.createElement('select');
        chapters.forEach(chapter => { const option = document.createElement('option'); option.value = chapter.id; option.textContent = chapter.title; select.append(option); });
        select.value = illustration.chapterId; select.onchange = () => { illustration.chapterId = select.value; sync(); }; chapterLabel.append(select);
        const lineLabel = document.createElement('label'); lineLabel.textContent = 'После строки';
        const line = document.createElement('input'); line.type = 'number'; line.min = '0'; line.value = illustration.afterLine;
        line.oninput = () => { illustration.afterLine = Number(line.value); sync(); }; lineLabel.append(line);
        const descriptionLabel = document.createElement('label'); descriptionLabel.textContent = 'Описание рисунка (необязательно)';
        const description = document.createElement('input'); description.maxLength = 400; description.value = illustration.description;
        description.oninput = () => { illustration.description = description.value; sync(); }; descriptionLabel.append(description);
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'button secondary'; remove.textContent = 'Убрать рисунок';
        remove.onclick = () => { illustrations.splice(index, 1); sync(); renderIllustrations(); };
        entry.append(chapterLabel, lineLabel, descriptionLabel, remove); list.append(entry);
      });
    };
    let interiorUrl;
    document.getElementById('InteriorImage').onchange = event => {
      if (interiorUrl) URL.revokeObjectURL(interiorUrl);
      const file = event.target.files[0], preview = document.getElementById('interior-image-preview');
      document.getElementById('interior-image-file-name').textContent = file ? `${file.name} · ${(file.size / 1024 / 1024).toLocaleString('ru', { maximumFractionDigits: 1 })} МБ` : 'Файл не выбран';
      interiorUrl = file ? URL.createObjectURL(file) : null;
      preview.hidden = !file;
      if (interiorUrl) preview.src = interiorUrl; else preview.removeAttribute('src');
    };
    const render = () => {
      sync(); container.replaceChildren();
      chapters.forEach((chapter, index) => {
        const section = document.createElement('section'); section.className = 'editor-chapter';
        const header = document.createElement('div'); header.className = 'editor-chapter-header';
        const h = document.createElement('h3'); h.textContent = `Глава ${index + 1}`;
        const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Удалить главу'; remove.disabled = chapters.length === 1;
        remove.addEventListener('click', () => { illustrations = illustrations.filter(illustration => illustration.chapterId !== chapter.id); chapters.splice(index, 1); render(); }); header.append(h, remove);
        const titleLabel = document.createElement('label'); titleLabel.textContent = 'Название главы';
        const required = document.createElement('span');
        required.className = 'editor-required';
        required.textContent = ' *';
        required.setAttribute('aria-hidden', 'true');
        const titleHeading = document.createElement('span');
        titleHeading.append(titleLabel.textContent, required);
        titleLabel.replaceChildren(titleHeading);
        const title = document.createElement('input'); title.value = chapter.title || ''; title.required = true; title.dataset.ossetian = ''; title.dataset.spellcheck = 'off';
        title.addEventListener('input', () => { chapter.title = title.value; sync(); }); titleLabel.append(title);
        const textLabel = document.createElement('label'); textLabel.textContent = 'Текст главы';
        const textarea = document.createElement('textarea'); textarea.rows = 8; textarea.required = true; textarea.dataset.ossetian = '';
        textarea.value = (chapter.tokens || []).map(token => token.text).join('');
        textarea.addEventListener('input', () => {
          const next = tokenize(textarea.value);
          next.forEach((token, i) => { if (chapter.tokens[i]?.text === token.text) token.wordId = chapter.tokens[i].wordId || null; });
          chapter.tokens = next; sync();
        });
        const textHeading = document.createElement('span');
        textHeading.append(textLabel.textContent, required.cloneNode(true));
        textLabel.replaceChildren(textHeading, textarea);
        const translationLabel = document.createElement('label'); translationLabel.textContent = 'Перевод главы';
        const translationHelp = document.createElement('span'); translationHelp.className = 'field-help';
        translationHelp.textContent = 'Необязательно. Проверяется вместе с текстом перед публикацией.';
        const translation = document.createElement('textarea'); translation.rows = 6; translation.maxLength = 50000; translation.lang = 'ru';
        translation.value = chapter.translation || '';
        translation.addEventListener('input', () => { chapter.translation = translation.value; sync(); });
        translationLabel.append(translationHelp, translation);
        section.append(header, titleLabel, textLabel, translationLabel); container.append(section);
      });
      renderIllustrations();
    };
    document.getElementById('add-chapter').addEventListener('click', () => { chapters.push(blank()); render(); });
    formRoot.querySelector('form').addEventListener('submit', sync);
    render();
  }

  const illustrationRoot = document.getElementById('editor-illustration-media');
  if (illustrationRoot) {
    const form = formRoot.querySelector('form');
    const hidden = document.getElementById('ExerciseIllustrationsJson');
    if (!form || !hidden) return;
    let initial = [];
    try {
      const parsed = JSON.parse(hidden.value || '[]');
      if (Array.isArray(parsed)) initial = parsed.filter(item => item?.file);
    } catch { /* Leave server validation messages visible; the editor can replace the invalid value. */ }
    let uploading = false;
    form.addEventListener('submit', event => {
      if (!uploading) return;
      event.preventDefault();
      form.setAttribute('aria-busy', 'true');
    });
    import('/js/course-theory-media.js').then(({ editExerciseMedia }) => {
      const editor = editExerciseMedia(initial, items => {
        hidden.value = JSON.stringify(items);
      }, busy => {
        uploading = busy;
        form.toggleAttribute('data-busy', busy);
        const save = form.querySelector('.editor-form-actions button[type=submit]');
        if (save) save.disabled = busy;
        if (busy) form.setAttribute('aria-busy', 'true');
        else form.removeAttribute('aria-busy');
      });
      illustrationRoot.append(editor.section);
    }).catch(() => {
      illustrationRoot.textContent = 'Не удалось открыть редактор изображений. Обновите страницу.';
    });
  }
})();
