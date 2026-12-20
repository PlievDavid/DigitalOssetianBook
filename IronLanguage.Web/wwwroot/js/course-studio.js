window.AdamCourseStudio = async function (ui) {
  'use strict';
  const { root, api, post, node, append, link, button, actions, field, confirm, run, showError, notice, message, setDirty } = ui;
  const { withHelp } = await import('/js/course-field-help.js');
  const { cropCoursePhoto } = await import('/js/course-cover-crop.js');
  await import('/js/course-rich-text.js'); await window.AdamCourseRichText.load();
  const { authorTheoryMedia, editTheoryMedia } = await import('/js/course-theory-media.js');
  await import('/js/letter-keys.js');
  const theoryAttachments = block => block.theoryImages ?? (block.theoryMedia ? [block.theoryMedia] : []);
  const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = '/css/course-studio.css'; document.head.append(style);
  const id = location.pathname.split('/').pop();
  const course = await api(`/author/courses/${id}`);
  const materials = new Map((course.materials ?? []).map(material => [material.id, material]));
  const exerciseTypes = { word: 'Слово', translation: 'Собери фразу', listening: 'Аудирование', choice: 'Выбор варианта ответа', audio: 'Аудиопазл', video: 'Видеопазл',
    matching: 'Соотнесение', picture: 'Картинка и слово', grammar: 'Форма слова', grouping: 'Группировка слов', dialogue: 'Диалог' };
  const libraryTypes = { ...exerciseTypes, dialogue: 'Диалоги и комиксы', comic: 'Комикс' };
  const typeLabel = item => item.comic ? libraryTypes.comic : exerciseTypes[item.kind];
  let draft = JSON.parse(course.draftJson), stamp = course.draftStamp, changed = 0, saved = 0, saving, timer, conflict = false;
  const firstLessonId = () => draft.modules.find(m => m.lessons.length)?.lessons[0].id;
  const returnUrl = new URL(location.href);
  const requestedLesson = returnUrl.searchParams.get('lesson');
  let tab = 'program', selectedLesson = requestedLesson ?? firstLessonId(), selectedBlock = null, showProgram = false;
  const icon = name => {
    const paths = { plus: 'M12 5v14M5 12h14', dots: 'M5 12h.01M12 12h.01M19 12h.01', text: 'M5 5h14M12 5v14M8 19h8', tiles: 'M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', book: 'M4 4h7a3 3 0 0 1 3 3v14a4 4 0 0 0-4-2H4zM14 7h6v12h-6', check: 'M5 12l4 4L19 6', arrow: 'M14 6l-6 6 6 6', chevron: 'M8 10l4 4 4-4', next: 'M5 12h14M13 6l6 6-6 6', alert: 'M12 4l9 16H3zM12 10v4M12 17h.01', spinner: 'M21 12a9 9 0 1 1-6.2-8.6', up: 'M12 19V5m-6 6 6-6 6 6', down: 'M12 5v14m-6-6 6 6 6-6', close: 'M6 6l12 12M18 6 6 18' };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(svg.namespaceURI, 'path'); p.setAttribute('d', paths[name] || paths.book); svg.append(p); return svg;
  };
  const blockIcon = kind => window.AdamBlockIcon ? window.AdamBlockIcon(kind) : icon(kind === 'theory' ? 'text' : 'tiles');
  const action = (label, handler, glyph, cls = 'cs-action') => { const b = button('', handler, cls); if (glyph) b.append(icon(glyph)); b.append(node('span', label)); return b; };
  const iconButton = (label, handler, glyph = 'dots') => { const b = button('', handler, 'cs-icon'); b.setAttribute('aria-label', label); b.title = label; b.append(icon(glyph)); return b; };
  function markRequired(label, control) {
    const marker = node('span', ' *', 'cs-required');
    marker.setAttribute('aria-hidden', 'true');
    label.append(marker);
    control.setAttribute('aria-required', 'true');
  }
  function requiredField(...args) {
    const wrapper = field(...args);
    markRequired(wrapper.querySelector('span'), wrapper.querySelector('input,textarea'));
    return wrapper;
  }
  const uuid = () => crypto.randomUUID();
  const saveStates = [];
  const saveGlyph = state => icon(state === 'pending' ? 'spinner' : state === 'error' ? 'alert' : 'check');
  const saveStatus = (text = 'Все изменения сохранены', state = 'saved') => {
    const el = node('span', null, 'cs-save-state'), glyph = node('span', null, 'cs-save-state-icon'), label = node('span');
    label.textContent = text;
    if (state) el.dataset.state = state;
    glyph.append(saveGlyph(state));
    el.append(glyph, label);
    saveStates.push({ el, glyph, label });
    return el;
  };
  const setSaveState = (text, state) => {
    for (const { el, glyph, label } of saveStates) {
      label.textContent = text;
      if (state) el.dataset.state = state; else delete el.dataset.state;
      glyph.replaceChildren(saveGlyph(state));
    }
  };
  const status = saveStatus(); status.setAttribute('role', 'status');
  const canvas = node('div', null, 'cs-canvas'), sidebar = node('aside', null, 'cs-program'), content = node('div', null, 'cs-workspace');
  const title = node('h1', draft.title, 'cs-course-title');
  const recovery = node('div', null, 'cv-notice error'); recovery.hidden = true;
  const publish = action('Опубликовать', openPublication, null, 'cs-primary');
  let uploadingTheory = false;
  let abortTheoryUpload;
  const accessBadge = node('span', null, 'cs-badge');
  const accessNotice = node('div', null, 'cv-notice error');
  accessNotice.setAttribute('role', 'alert');
  function renderAccess() {
    publish.disabled = uploadingTheory || course.archived || Boolean(course.blockReason);
    accessBadge.textContent = course.blockReason ? 'Заблокирован' : course.archived ? 'В архиве' : course.publishedVersionId ? 'Есть опубликованная версия' : 'Черновик';
    accessBadge.classList.toggle('cv-blocked-status', Boolean(course.blockReason));
    const warning = course.blockReason ? 'Администратор заблокировал курс. Причина: ' + course.blockReason : '';
    if (accessNotice.textContent !== warning) accessNotice.textContent = warning;
  }
  let accessRequest;
  function refreshAccess() {
    return accessRequest ??= api(`/author/courses/${id}/access`).then(result => {
      course.archived = result.archived;
      course.blockReason = result.blockReason;
      renderAccess();
    }).catch(() => { /* A temporary failure leaves the last confirmed status visible. */ }).finally(() => { accessRequest = null; });
  }
  const dirty = () => {
    changed++; setDirty(true); setSaveState('Сохраняем изменения…', 'pending');
    clearTimeout(timer); timer = setTimeout(() => save().catch(showError), 900);
  };
  async function save() {
    clearTimeout(timer);
    if (conflict) throw new Error('Курс изменён в другой вкладке. Сначала сохраните копию своих правок.');
    if (saving) { await saving; if (changed !== saved) return save(); return; }
    if (changed === saved) return;
    const revision = changed;
    saving = api(`/author/courses/${id}/draft`, { method: 'PATCH', body: JSON.stringify({ stamp, draft }) }).then(result => {
      stamp = result.draftStamp; saved = revision; setDirty(saved !== changed);
      setSaveState(saved === changed ? 'Все изменения сохранены' : 'Сохраняем изменения…', saved === changed ? 'saved' : 'pending');
    }).catch(e => { setSaveState('Не удалось сохранить', 'error'); conflict = e.status === 409; if (conflict) recovery.hidden = false; throw e; }).finally(() => saving = null);
    await saving; if (saved !== changed) return save();
  }
  function modal(titleText, build) {
    const before = document.activeElement, d = node('dialog', null, 'cs-dialog');
    const close = () => {
      if (d.getAttribute('aria-busy') === 'true') return;
      d.close(); d.remove(); before?.isConnected && before.focus();
    };
    const head = append(node('div', null, 'cs-dialog-head'), node('h2', titleText), action('Закрыть', close));
    d.setAttribute('aria-label', titleText);
    d.append(head); build(d, close); document.body.append(d); d.showModal();
    d.addEventListener('cancel', e => { e.preventDefault(); close(); });
    return d;
  }
  function current() {
    for (const module of draft.modules) { const lesson = module.lessons.find(l => l.id === selectedLesson); if (lesson) return { module, lesson }; }
    return {};
  }
  const mutate = fn => { fn(); dirty(); draw(); };
  const ordered = (array, item, delta) => { const i = array.indexOf(item), j = i + delta; if (j >= 0 && j < array.length) [array[i], array[j]] = [array[j], array[i]]; };
  function newLesson(module) {
    mutate(() => { const lesson = { id: uuid(), title: 'Новый урок', blocks: [] }; module.lessons.push(lesson); selectedLesson = lesson.id; selectedBlock = null; showProgram = false; });
    canvas.querySelector('[aria-label="Название урока"]')?.focus();
  }
  async function saveToLibrary(lesson) {
    try { await save(); await post(`/author/courses/${id}/lessons/${lesson.id}/library`, { stamp }); notice('Версия урока сохранена. Обновления можно применить в библиотеке преподавания.'); }
    catch (e) { showError(e); }
  }
  async function fromLibrary(module) {
    try {
      const lessons = await api('/author/lesson-library');
      modal('Добавить урок из библиотеки', (d, close) => {
        d.append(node('p', 'Связанный урок можно обновлять из библиотеки. Независимую копию можно редактировать в курсе.', 'cs-help'));
        const list = node('div');
        const draw = query => { list.replaceChildren(); const found = lessons.filter(x => x.lesson.title.toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru')));
          if (!found.length) list.append(node('p', lessons.length ? 'Уроки не найдены.' : 'Сначала сохраните урок в библиотеку через меню урока.', 'cs-help'));
          const add = lesson => { mutate(() => { module.lessons.push(lesson); selectedLesson = lesson.id; selectedBlock = null; showProgram = false; }); close(); };
          found.forEach(x => list.append(append(node('article', null, 'cs-material-item'), node('strong', x.lesson.title),
            node('p', `${x.lesson.blocks.length} блоков · ${new Date(x.createdAt).toLocaleString('ru-RU')}`, 'cs-help'),
            actions(action('Независимая копия', () => {
              const copy = structuredClone(x.lesson); copy.id = uuid(); copy.blocks.forEach(b => b.id = uuid()); add(copy);
            }, 'plus', 'cs-library-choice'), action('Связанный урок', e => run(e.currentTarget, async () => {
              add(await api(`/author/lesson-library/${x.id}/inclusion`));
            }), 'book')))));
        };
        d.append(field('Найти урок', '', draw), list); draw('');
      });
    } catch (e) { showError(e); }
  }
  function focusLesson() {
    const heading = canvas.querySelector('.cs-lesson-heading, h2');
    if (!heading) return;
    if (heading.classList.contains('cs-lesson-heading')) {
      heading.setAttribute('role', 'group');
      heading.setAttribute('aria-label', 'Урок «' + current().lesson.title + '»');
    }
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'nearest' });
    canvas.querySelector('.cs-lesson-empty + .cs-add-block')?.scrollIntoView({ block: 'nearest' });
  }
  function newModule() {
    let name = 'Новый модуль';
    const dialog = modal('Добавить модуль', (d, close) => {
      d.append(withHelp(requiredField('Название модуля', name, v => name = v, { max: 150 }), 'module'), action('Продолжить', () => {
        if (!name.trim()) return;
        mutate(() => {
          const lesson = { id: uuid(), title: 'Первый урок', blocks: [] };
          draft.modules.push({ id: uuid(), title: name.trim(), lessons: [lesson] });
          tab = 'program'; selectedLesson = lesson.id; selectedBlock = null; showProgram = false;
        });
        close();
        focusLesson();
      }, 'next', 'cs-primary'));
    });
    const input = dialog.querySelector('input');
    input.focus();
    input.select();
  }
  function moduleSettings(module) {
    let name = module.title;
    modal('Настройки модуля', (d, close) => {
      const commitName = () => { if (!name.trim()) return; mutate(() => module.title = name.trim()); close(); };
      d.append(withHelp(requiredField('Название модуля', name, v => name = v, { max: 150 }), 'module'), action('Сохранить название', commitName, null, 'cs-primary'));
      d.append(node('hr'), actions(action('Переместить выше', () => { mutate(() => ordered(draft.modules, module, -1)); close(); }), action('Переместить ниже', () => { mutate(() => ordered(draft.modules, module, 1)); close(); })));
      d.append(action('Удалить модуль', async () => {
        close(); if (await confirm('Удалить модуль?', 'Все его уроки будут удалены из черновика. Опубликованная версия сохранится.', 'Удалить')) mutate(() => {
          draft.modules = draft.modules.filter(m => m.id !== module.id);
          if (!current().lesson) { selectedLesson = firstLessonId(); selectedBlock = null; }
        });
      }, null, 'cs-action cs-danger'));
    });
  }
  function duplicateLesson(module, lesson) {
    mutate(() => { const copy = structuredClone(lesson); copy.id = uuid(); copy.title = `${copy.title.slice(0, 138)} — копия`; copy.blocks.forEach(b => b.id = uuid()); module.lessons.splice(module.lessons.indexOf(lesson) + 1, 0, copy); selectedLesson = copy.id; selectedBlock = null; });
  }
  async function deleteLesson(module, lesson) {
    if (await confirm('Удалить урок?', `«${lesson.title}» будет удалён только из черновика курса. Опубликованная версия сохранится.`, 'Удалить')) {
      mutate(() => { const index = module.lessons.indexOf(lesson); module.lessons.splice(index, 1); if (selectedLesson === lesson.id) { selectedLesson = module.lessons[Math.min(index, module.lessons.length - 1)]?.id ?? draft.modules.flatMap(m => m.lessons)[0]?.id; selectedBlock = null; } });
      sidebar.querySelector('.cs-lesson[aria-current="true"]')?.focus();
    }
  }
  function lessonMenu(module, lesson, anchor, point) {
    document.querySelector('.cs-lesson-menu')?.remove();
    const menu = node('div', null, 'cs-lesson-menu'); menu.popover = 'auto';
    menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Действия с уроком ' + lesson.title);
    anchor.setAttribute('aria-expanded', 'true');
    const close = () => { menu.hidePopover(); if (anchor.isConnected) anchor.focus(); };
    const item = (label, handler, danger = false) => {
      const b = action(label, () => { close(); return handler(); }, null, 'cs-action' + (danger ? ' cs-danger' : ''));
      b.setAttribute('role', 'menuitem'); b.tabIndex = -1; menu.append(b);
    };
    item('Переименовать / настройки', () => lessonSettings(module, lesson));
    item('Дублировать', () => duplicateLesson(module, lesson));
    item('Сохранить в библиотеку', () => saveToLibrary(lesson));
    item('Переместить выше', () => mutate(() => ordered(module.lessons, lesson, -1)));
    menu.lastChild.disabled = module.lessons.indexOf(lesson) === 0;
    item('Переместить ниже', () => mutate(() => ordered(module.lessons, lesson, 1)));
    menu.lastChild.disabled = module.lessons.indexOf(lesson) === module.lessons.length - 1;
    item('Удалить урок', () => deleteLesson(module, lesson), true);
    menu.addEventListener('keydown', e => {
      const items = [...menu.querySelectorAll('button:not(:disabled)')], index = items.indexOf(document.activeElement);
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        e.preventDefault(); items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length].focus();
      } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); }
    });
    menu.addEventListener('toggle', e => { if (e.newState === 'closed') { anchor.setAttribute('aria-expanded', 'false'); menu.remove(); } });
    document.body.append(menu); menu.showPopover();
    const rect = anchor.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(point?.x ?? rect.left, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(point?.y ?? rect.bottom, innerHeight - menu.offsetHeight - 8)) + 'px';
    menu.querySelector('button:not(:disabled)').focus();
  }
  function lessonSettings(module, lesson) {
    modal('Настройки урока', (d, close) => {
      let name = lesson.title;
      d.append(action('Сохранить в библиотеку', async () => { close(); await saveToLibrary(lesson); }));
      d.append(withHelp(requiredField('Название урока', name, v => name = v, { max: 150 }), 'lesson'), action('Сохранить название', () => { if (!name.trim()) return; mutate(() => lesson.title = name.trim()); close(); }, null, 'cs-primary'));
      if (draft.modules.length > 1) d.append(withHelp(field('Модуль', module.id, value => { const destination = draft.modules.find(m => m.id === value); mutate(() => { module.lessons = module.lessons.filter(l => l.id !== lesson.id); destination.lessons.push(lesson); }); close(); }, { values: draft.modules.map(m => ({ label: m.title, value: m.id })) }), 'move'));
      d.append(node('hr'), actions(action('Выше', () => { mutate(() => ordered(module.lessons, lesson, -1)); close(); }), action('Ниже', () => { mutate(() => ordered(module.lessons, lesson, 1)); close(); }), action('Дублировать', () => {
        duplicateLesson(module, lesson); close();
      })));
      d.append(action('Удалить урок', async () => { close(); await deleteLesson(module, lesson); }, null, 'cs-action cs-danger'));
    });
  }
  // Фокус на заголовке не вызывает экранную клавиатуру и оставляет выбор за автором.
  function preparePicker(dialog, className) {
    dialog.classList.add('cs-picker', className);
    const heading = dialog.querySelector('h2');
    heading.tabIndex = -1;
    heading.autofocus = true;
    const close = dialog.querySelector('.cs-dialog-head button');
    close.setAttribute('aria-label', 'Закрыть');
    close.replaceChildren(icon('close'));
  }
  const exerciseActions = {
    word: 'Узнать перевод слова', translation: 'Расставить слова по порядку',
    listening: 'Послушать запись и ответить', choice: 'Отметить подходящие ответы',
    audio: 'Собрать фразу по записи', video: 'Собрать фразу по видео',
    matching: 'Соединить слова в пары',
    picture: 'Подобрать подпись к картинке', grammar: 'Вставить слово в нужной форме',
    grouping: 'Распределить слова по группам', dialogue: 'Чат или комикс с персонажами'
  };
  function blockMenu(lesson, block) {
    modal('Действия с блоком', (d, close) => {
      d.append(actions(action('Переместить выше', () => { mutate(() => ordered(lesson.blocks, block, -1)); close(); }), action('Переместить ниже', () => { mutate(() => ordered(lesson.blocks, block, 1)); close(); }), action('Дублировать', () => {
        mutate(() => { const copy = { ...structuredClone(block), id: uuid() }; lesson.blocks.splice(lesson.blocks.indexOf(block) + 1, 0, copy); selectedBlock = copy.id; }); close();
      })));
      d.append(action('Удалить блок', async () => { close(); if (await confirm('Удалить блок?', 'Опубликованные версии курса останутся прежними.', 'Удалить')) mutate(() => { lesson.blocks = lesson.blocks.filter(b => b.id !== block.id); selectedBlock = null; }); }, null, 'cs-action cs-danger'));
    });
  }
  function addExerciseBlock(lesson, material) {
    mutate(() => {
      const block = { id: uuid(), kind: material.kind, title: typeLabel(material), text: '', materialId: material.id };
      lesson.blocks.push(block);
      selectedBlock = block.id;
    });
    canvas.querySelector('.cs-block-edit input')?.focus();
  }
  function addPhraseBatch(lesson) {
    const dialog = modal('Список фраз', (d, close) => {
      d.classList.add('cs-phrase-batch');
      const endpoint = '/author/courses/' + id + '/lessons/' + lesson.id + '/phrase-batch';
      const status = node('p', '', 'cs-batch-status');
      status.id = 'cs-batch-status';
      status.setAttribute('role', 'status');
      status.tabIndex = -1;
      const list = node('ol', null, 'cs-batch-preview');
      let reviewed;
      const label = requiredField('Фразы и переводы', '', reset, { multiline: true });
      const input = label.querySelector('textarea');
      input.dataset.ossetian = '';
      input.rows = 4;
      input.placeholder = 'Ӕз дзурын иронау | Я говорю по-осетински';
      const preview = action('Проверить список', () => submit(false), 'check');
      const apply = action('Добавить в урок', () => submit(true), 'plus', 'cs-primary');
      apply.disabled = true;

      function reset() {
        reviewed = null;
        list.replaceChildren();
        status.textContent = '';
        status.classList.remove('cs-form-error');
        input.removeAttribute('aria-describedby');
        input.removeAttribute('aria-invalid');
        apply.disabled = true;
      }
      function busy(value) {
        d.setAttribute('aria-busy', String(value));
        input.disabled = preview.disabled = d.querySelector('.cs-dialog-head button').disabled = value;
        apply.disabled = value || !reviewed;
      }
      async function submit(confirm) {
        if (confirm && (!reviewed || reviewed.text !== input.value)) return;
        if (!confirm) reset();
        const text = input.value;
        busy(true);
        status.textContent = confirm ? 'Добавляем задания…' : 'Проверяем список…';
        try {
          const result = await post(endpoint, { stamp, text, confirm });
          if (!confirm) {
            reviewed = { text, rows: result };
            list.append(...result.map(item => append(node('li'), node('strong', item.ossetianAnswer), node('span', item.russianPrompt))));
            status.textContent = 'Заданий к добавлению: ' + result.length + '.';
            return;
          }
          result.blocks.forEach((block, index) => materials.set(block.materialId, {
            id: block.materialId, title: reviewed.rows[index].russianPrompt, kind: block.kind, author: 'Ваш материал', own: true
          }));
          const first = lesson.blocks.length;
          lesson.blocks.push(...result.blocks);
          stamp = result.draftStamp;
          selectedBlock = null;
          busy(false);
          close();
          draw();
          canvas.querySelectorAll('.cs-block')[first]?.querySelector('button')?.focus();
          notice('Задания добавлены в черновик урока: ' + result.blocks.length + '.');
        } catch (error) {
          reset();
          status.classList.add('cs-form-error');
          status.textContent = error.message;
          input.setAttribute('aria-describedby', status.id);
          if (error.status === 400) input.setAttribute('aria-invalid', 'true');
        } finally {
          if (d.open) { busy(false); status.focus({ preventScroll: !!reviewed }); }
        }
      }

      d.append(node('p', 'Каждая строка станет заданием «Собери фразу». Вставьте до 30 строк «осетинская фраза | русский перевод» или два столбца из таблицы.', 'cs-help'),
        label, status, list,
        node('p', 'Задания сохранятся в черновике урока и не попадут в общий каталог.', 'cs-help'),
        actions(preview, apply));
    });
    queueMicrotask(() => dialog.querySelector('textarea').focus());
  }

  function addBlock(lesson) {
    modal('Добавить блок', (d, close) => {
      preparePicker(d, 'cs-block-picker');
      const choice = (label, description, kind) => {
        const add = material => {
          if (material) return addExerciseBlock(lesson, material);
          const type = material?.kind ?? kind;
          mutate(() => { const block = { id: uuid(), kind: type, title: exerciseTypes[type] ?? label, text: '', materialId: material?.id ?? null }; lesson.blocks.push(block); selectedBlock = block.id; });
          canvas.querySelector('.cs-block-edit input')?.focus();
        };
        const b = button('', () => { close(); if (kind === 'theory') add(); else chooseMaterial(kind, add, true); }, 'cs-block-choice');
        b.append(blockIcon(kind), append(node('span'), node('strong', label), node('small', exerciseActions[kind] ?? description))); return b;
      };
      d.append(choice('Объяснение', 'Правило, пример или короткая инструкция', 'theory'));
      Object.entries(exerciseTypes).forEach(([kind, label]) => {
        d.append(choice(label, 'Упражнение из библиотеки', kind));
        if (kind !== 'translation' || course.archived || course.blockReason) return;
        const batch = button('', e => run(e.currentTarget, async () => {
          try { await save(); } catch (error) { close(); throw error; }
          if (d.open) { close(); addPhraseBatch(lesson); }
        }), 'cs-block-choice');
        batch.append(icon('plus'), append(node('span'), node('strong', 'Добавить список фраз'), node('small', 'Сразу несколько заданий с переводом')));
        d.append(batch);
      });
    });
  }
  function chooseMaterial(kind, select, canChangeType = false, block = null) {
    modal('Библиотека упражнений', (dialog, close) => {
      preparePicker(dialog, 'cs-material-picker');
      let own = true, query = '', dialect = '', page = 1, request = 0, timer;
      const { dialects, dialectOptions, shortNumber } = window.AdamExerciseUx;
      const variety = field('Вариант осетинского', '', value => {
        dialect = value; page = 1; clearTimeout(timer); load();
      }, { values: dialectOptions });
      const list = node('div', null, 'cs-material-results');
      const feedback = node('p', 'Загружаем упражнения…', 'cs-help');
      feedback.setAttribute('role', 'status');
      const ownButton = action('Мои материалы', () => changeScope(true));
      const sharedButton = action('Другие авторы', () => changeScope(false));
      const scopeHint = node('p', null, 'cs-help cs-scope-hint');
      scopeHint.id = 'cs-scope-hint';
      const search = field('Найти упражнение', '', value => {
        query = value; clear.hidden = !value; page = 1; request++;
        clearTimeout(timer); timer = setTimeout(load, 300);
      });
      const input = search.querySelector('input');
      input.placeholder = 'Название, автор или номер';
      input.setAttribute('aria-describedby', scopeHint.id);
      input.maxLength = 150;
      function changeScope(value) { own = value; page = 1; clearTimeout(timer); load(); }
      const clear = iconButton('Очистить поиск', () => {
        input.value = ''; clear.hidden = true; query = ''; page = 1;
        clearTimeout(timer); load(); input.focus();
      }, 'close');
      clear.hidden = true;
      const createButton = (label, format) => action(label, e => run(e.currentTarget, async () => {
        const query = new URLSearchParams({ courseId: id, lessonId: selectedLesson });
        if (block) query.set('blockId', block.id);
        if (format === 'comic') query.set('format', 'comic');
        const path = format === 'comic' ? 'dialogue' : format;
        try { await save(); }
        catch (error) { feedback.textContent = error.message; return; }
        if (dialog.open) location.href = '/editor/new/' + path + '?' + query;
      }), null, 'cs-primary');
      const create = node('div', null, 'cs-material-create');
      const setCreateLabel = () => {
        create.hidden = !kind;
        // A single dialogue library contains both formats; preserve the comic quick start.
        if (kind === 'dialogue') {
          create.replaceChildren(createButton('Создать чат', 'dialogue'), createButton('Создать комикс', 'comic'));
        } else {
          create.replaceChildren(createButton(kind === 'comic' ? 'Создать комикс' : 'Создать упражнение', kind));
        }
      };
      setCreateLabel();
      const type = canChangeType ? field('Тип упражнения', kind, value => {
        kind = value;
        page = 1;
        setCreateLabel();
        clearTimeout(timer);
        load();
      }, { values: [{ value: '', label: 'Все типы' }, ...Object.entries(libraryTypes).map(([value, label]) => ({ value, label: value === 'comic' ? 'Только комиксы' : label }))] })
        : node('p', libraryTypes[kind], 'cs-help');
      const scopes = actions(ownButton, sharedButton);
      scopes.classList.add('cs-material-scopes');
      dialog.append(type, create, scopes, scopeHint, append(node('div', null, 'cs-material-search'), search, clear), variety, feedback, list);
      async function load() {
        const currentRequest = ++request;
        ownButton.setAttribute('aria-pressed', String(own));
        sharedButton.setAttribute('aria-pressed', String(!own));
        const byNumber = /^[№#]?\s*[\da-f]{8}(?:(?:-[\da-f]{4}){3}-[\da-f]{12})?$/i.test(query.trim());
        scopeHint.textContent = byNumber ? 'По номеру ищем сразу в обоих разделах.'
          : own ? 'Ваши опубликованные упражнения. Черновики видны только в редакторе.'
          : 'Упражнения, которые другие авторы разрешили добавлять в курсы.';
        list.replaceChildren();
        feedback.textContent = 'Загружаем упражнения…';
        try {
          const result = await api('/author/course-materials?' + new URLSearchParams({ kind, own, q: query, page, dialect }));
          if (!dialog.open || request !== currentRequest) return;
          feedback.textContent = result.items.length
            ? (page > 1 || result.hasMore ? `Страница ${page}` : '')
            : 'Нет подходящих опубликованных упражнений.';
          result.items.forEach(item => {
            const entry = append(node('article', null, 'cs-material-item'), node('strong', item.title), node('p', [typeLabel(item), dialects[item.dialect], item.author, shortNumber(item.id)].filter(Boolean).join(' · '), 'cs-help'));
            const hasDetail = item.kind !== 'word' && item.fragment && item.fragment !== item.title;
            if (hasDetail) entry.append(node('p', item.fragment, 'cs-material-detail'));
            const preview = node('details');
            preview.append(node('summary', 'Предпросмотр'), node('p', `Тип задания: ${typeLabel(item)}`));
            if (!hasDetail) preview.append(node('p', item.fragment));
            if (item.answers.length) preview.append(node('strong', 'Правильные ответы'), append(node('ul'), ...item.answers.map(answer => node('li', answer))));
            if (item.audioPath) {
              const media = node(item.kind === 'video' ? 'video' : 'audio');
              media.controls = true;
              media.preload = 'none';
              if (item.kind === 'video') {
                media.playsInline = true;
                media.className = 'puzzle-video';
                media.setAttribute('aria-label', 'Видео к заданию');
              }
              media.src = item.audioPath;
              preview.append(media);
            }
            if (item.imagePath) { const img = node('img'); img.src = item.imagePath; img.alt = 'Изображение из упражнения'; preview.append(img); }
            entry.append(preview, action('Добавить', () => { materials.set(item.id, item); close(); select(item); }));
            list.append(entry);
          });
          if (page > 1 || result.hasMore) list.append(actions(
            page > 1 ? action('Назад', () => { page--; load(); }) : null,
            result.hasMore ? action('Дальше', () => { page++; load(); }) : null));
        } catch {
          if (!dialog.open || request !== currentRequest) return;
          feedback.textContent = 'Не удалось загрузить упражнения.';
          list.append(action('Повторить загрузку', load));
        }
      }
      queueMicrotask(() => { if (kind === 'comic' && dialog.open) create.focus(); load(); });
    });
  }
  // Адресуем элементы по постоянным ID, а не по названиям или тексту ошибки.
  function correctionTarget(key, control) {
    control.id = 'cs-fix-' + key;
    return control;
  }
  const settingNames = new Map([
    ['title', 'Название курса'], ['description', 'Описание'], ['outcomes', 'Результаты обучения'],
    ['authorName', 'Имя автора'], ['level', 'Уровень'], ['theme', 'Оформление страницы'], ['cover', 'Главное фото']
  ]);
  function issuePath(issue) {
    if (!issue.lessonId && !issue.moduleId && issue.target !== 'program') {
      const field = settingNames.get(issue.target);
      return field ? 'О курсе · ' + field : 'О курсе';
    }
    const mi = draft.modules.findIndex(m => m.id === issue.moduleId || m.lessons.some(l => l.id === issue.lessonId));
    if (mi < 0) return 'Программа';
    const path = [`Модуль ${mi + 1}`];
    const lessons = draft.modules[mi].lessons;
    const li = lessons.findIndex(l => l.id === issue.lessonId);
    if (li >= 0) {
      const lesson = lessons[li];
      path.push(`Урок ${li + 1}` + (issue.blockId ? ` «${lesson.title}»` : ''));
      const bi = lesson.blocks.findIndex(b => b.id === issue.blockId);
      if (bi >= 0) path.push(`Блок ${bi + 1}`);
    }
    return path.join(' · ');
  }
  function correctIssue({ target, moduleId, lessonId, blockId }) {
    tab = lessonId || moduleId || target === 'program' ? 'program' : 'settings';
    showProgram = tab === 'program' && !lessonId;
    if (lessonId) { selectedLesson = lessonId; selectedBlock = blockId ?? null; }
    draw();
    // Связанный урок редактируют в библиотеке, его блоки здесь доступны только для чтения.
    const key = lessonId && current().lesson?.libraryVersionId ? lessonId : blockId ?? lessonId ?? moduleId ?? target;
    const control = document.getElementById('cs-fix-' + key) ?? tabList.querySelector('[aria-selected="true"]');
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  async function openPublication() {
    await refreshAccess();
    if (publish.disabled) return;
    let issues;
    try {
      await save();
      issues = await api(`/author/courses/${id}/publication-issues`);
    } catch (e) { showError(e); return; }
    if (issues.length) {
      modal('Проверьте курс перед публикацией', (dialog, close) => {
        const list = node('ul', null, 'cs-issues');
        for (const issue of issues) {
          const fix = button('', () => { close(); correctIssue(issue); }, 'cs-issue');
          fix.append(node('span', issuePath(issue), 'cs-issue-path'), node('span', issue.message),
            append(node('span', 'Исправить', 'cs-issue-action'), icon('next')));
          list.append(append(node('li'), fix));
        }
        dialog.append(list);
      });
      return;
    }
    modal(course.publishedVersionId ? 'Опубликовать изменения' : 'Курс готов к публикации?', (d, close) => {
      const lessons = draft.modules.flatMap(m => m.lessons);
      d.append(append(node('div', null, 'cs-publish-summary'), icon('book'), append(node('div'), node('strong', draft.title), node('p', `${draft.modules.length} модулей · ${lessons.length} уроков · ${lessons.reduce((n, l) => n + l.blocks.length, 0)} блоков`))));
      d.append(node('p', 'После публикации ученики получат новую программу. Зачёт неизменённых блоков сохранится.', 'cs-help'));
      const check = document.createElement('input'); check.type = 'checkbox';
      d.append(append(node('label', null, 'cv-check'), check, node('span', 'Я проверил учебные тексты, переводы и права на материалы.')));
      const error = node('p', null, 'cs-form-error'); error.setAttribute('role', 'alert'); d.append(error);
      const commit = action('Опубликовать курс', async e => {
        if (!check.checked) { error.textContent = 'Подтвердите проверку содержания и прав.'; check.focus(); return; }
        e.currentTarget.disabled = true;
        try {
          const version = await post(`/author/courses/${id}/publish`, { stamp, reviewed: true });
          course.publishedVersionId = version.id; renderAccess(); close(); notice(`Версия ${version.number} опубликована.`);
          modal('Курс опубликован', (success, done) => { success.append(node('p', 'Теперь ученики могут открыть вашу программу и начать обучение.', 'cs-help'), actions(link('Посмотреть курс', `/courses/${id}`, 'cs-primary'), action('Продолжить редактирование', done))); });
        } catch (e) { error.textContent = e.message; await refreshAccess(); commit.disabled = publish.disabled; }
      }, null, 'cs-primary'); d.append(commit);
    });
  }
  function settingEditor(key, onEdit) {
    const rich = key + 'RichText';
    const editor = window.AdamCourseRichText.editor({ text: draft[key], richText: draft[rich] },
      (text, richText) => { draft[key] = text; draft[rich] = richText; dirty(); onEdit?.(); }, settingNames.get(key));
    const input = correctionTarget(key, editor.querySelector('[role="textbox"]'));
    if (key === 'description') markRequired(editor.querySelector('.cr-label'), input);
    return withHelp(editor, key);
  }
  function preview(e) {
    const { lesson } = current();
    if (!lesson) return;
    const open = async () => {
      const session = await post(`/author/courses/${id}/preview/${lesson.id}`);
      location.href = `/courses/sessions/${session.id}`;
    };
    const valid = () => draft.description?.trim() && draft.description.length <= 10000;
    if (valid()) return run(e.currentTarget, async () => { await save(); await open(); });
    const instruction = 'Заполните описание курса до 10 000 символов.';
    if (tab === 'settings') {
      notice(instruction);
      correctIssue({ target: 'description' });
      return;
    }
    const dialog = modal('Добавьте описание', (d, close) => {
      preparePicker(d, 'cs-preview-description');
      const error = node('p', null, 'cs-form-error');
      error.setAttribute('role', 'alert');
      error.id = 'cs-preview-error';
      const editor = settingEditor('description', () => {
        error.textContent = '';
        input.removeAttribute('aria-invalid');
      });
      const input = editor.querySelector('[role="textbox"]');
      input.setAttribute('aria-describedby', [error.id, input.getAttribute('aria-describedby')].filter(Boolean).join(' '));
      const next = action('Сохранить и посмотреть', event => {
        if (!valid()) {
          error.textContent = instruction;
          input.setAttribute('aria-invalid', 'true');
          input.focus();
          return;
        }
        run(event.currentTarget, async () => {
          editor.inert = true;
          try { await save(); }
          catch (problem) {
            if (!d.open || conflict) { if (d.open) close(); throw problem; }
            editor.inert = false; error.textContent = problem.message; input.focus();
            return;
          }
          if (!d.open) return;
          close();
          await open();
        });
      }, null, 'cs-primary');
      d.append(node('p', `Чтобы посмотреть урок «${lesson.title}», заполните описание курса.`),
        editor, node('p', 'Изменения сохраняются в черновике.', 'cs-help'), error, next);
    });
    dialog.querySelector('[role="textbox"]').focus();
  }
  async function showVersions() {
    try {
      const result = await api(`/author/courses/${id}/versions`);
      modal('История публикаций', (dialog, close) => {
        if (!result.versions.length) dialog.append(node('p', 'У курса пока нет публикаций.', 'cs-help'));
        result.versions.forEach(version => {
          const row = append(node('section', null, 'cs-material-item'),
            node('h3', `Версия ${version.number}. ${version.title}`),
            node('p', `${new Date(version.publishedAt).toLocaleString('ru-RU')} · ${result.author}`, 'cs-help'),
            node('p', `Добавлено: ${version.added}. Изменено: ${version.changed}. Удалено: ${version.removed}.`, 'cs-help'));
          const lessons = node('details');
          lessons.append(node('summary', 'Предпросмотр уроков'));
          version.lessons.forEach(lesson => lessons.append(action(lesson.title, e => run(e.currentTarget, async () => {
            await save();
            const session = await post(`/author/courses/${id}/preview/${lesson.id}?version=${version.id}`);
            location.href = `/courses/sessions/${session.id}`;
          }), 'eye')));
          row.append(lessons, action('Восстановить в черновик', async () => {
            close();
            if (!await confirm('Восстановить версию?', 'Текущий черновик будет заменён. Опубликованный курс останется доступен ученикам.', 'Восстановить')) return;
            try {
              await save();
              await post(`/author/courses/${id}/versions/${version.id}/restore`, { stamp });
              location.reload();
            } catch (error) { showError(error); }
          }));
          dialog.append(row);
        });
      });
    } catch (error) { showError(error); }
  }
  function drawTree() {
    sidebar.replaceChildren(); sidebar.append(append(node('div', null, 'cs-program-head'), node('h2', 'Программа'), iconButton('Добавить модуль', newModule, 'plus')));
    draft.modules.forEach((m, mi) => {
      const section = node('section', null, 'cs-module');
      section.append(append(node('div', null, 'cs-module-head'), append(node('div'), node('small', `Модуль ${mi + 1}`), node('strong', m.title)), iconButton('Настройки модуля ' + m.title, () => moduleSettings(m))));
      m.lessons.forEach((l, li) => {
        const b = button('', () => { selectedLesson = l.id; selectedBlock = null; showProgram = false; draw(); }, 'cs-lesson');
        b.setAttribute('aria-current', String(l.id === selectedLesson)); b.append(node('span', String(li + 1), 'cs-lesson-number'), node('span', l.title));
        const more = iconButton('Действия с уроком ' + l.title, () => lessonMenu(m, l, more)); more.classList.add('cs-touch-menu'); more.setAttribute('aria-haspopup', 'menu'); more.setAttribute('aria-expanded', 'false');
        const row = append(node('div', null, 'cs-lesson-row'), b, more);
        b.setAttribute('aria-haspopup', 'menu');
        row.addEventListener('contextmenu', e => { e.preventDefault(); lessonMenu(m, l, b, { x: e.clientX, y: e.clientY }); });
        row.addEventListener('keydown', e => { if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); lessonMenu(m, l, b); } });
        section.append(row);
      });
      section.append(correctionTarget(m.id, action('Добавить урок', () => newLesson(m), 'plus', 'cs-add-lesson')),
        action('Из библиотеки', () => fromLibrary(m), 'book', 'cs-add-lesson'));
      sidebar.append(section);
    });
    sidebar.append(correctionTarget('program', action('Добавить модуль', newModule, 'plus', 'cs-add-module')));
  }
  function drawLesson() {
    abortTheoryUpload?.(); abortTheoryUpload = null;
    canvas.replaceChildren(); const { module, lesson } = current();
    if (!lesson) {
      if (firstLessonId()) {
        canvas.append(node('h2', 'Выберите урок в программе'));
        return;
      }
      const empty = append(node('div', null, 'cs-start'), icon('book'), node('h2', 'Начните с первого урока'), node('p', 'Объедините уроки одной темы в модуль. Внутри урока можно добавить объяснение и практику.'), action('Добавить модуль', newModule, 'plus', 'cs-primary'));
      canvas.append(empty); return;
    }
    if (lesson.libraryVersionId) {
      canvas.append(node('h2', lesson.title), node('p', 'Связанный урок · ' + lesson.blocks.length + ' блоков', 'cs-help'),
        actions(action('Открыть оригинал', e => run(e.currentTarget, async () => {
          await save();
          const source = (await api('/author/lesson-library')).find(x => x.id === lesson.libraryVersionId);
          if (!source) throw new Error('Версия урока недоступна.');
          if (!source.sourceAvailable) throw new Error('Исходный курс удалён. Сохранённая версия урока доступна в библиотеке.');
          location.href = `/author/courses/${source.sourceCourseId}?lesson=${source.sourceLessonId}`;
        })), correctionTarget(lesson.id, link('Обновить из библиотеки', '/courses/teaching?library=1', 'cs-action')),
        action('Сделать независимой копией', () => mutate(() => { lesson.libraryVersionId = null; }))));
      lesson.blocks.forEach(block => canvas.append(append(node('article', null, 'cs-block'),
        block.kind === 'theory' ? node('h3', block.title) : window.AdamCourseExerciseHeading(block, 'h3', materials.get(block.materialId)),
        block.kind === 'theory' ? theoryContent(block) : null)));
      return;
    }
    const lessonTitle = document.createElement('input'); lessonTitle.value = lesson.title; lessonTitle.maxLength = 150; lessonTitle.className = 'cs-lesson-title'; lessonTitle.setAttribute('aria-label', 'Название урока'); lessonTitle.spellcheck = false;
    lessonTitle.addEventListener('input', () => { lesson.title = lessonTitle.value; dirty(); const active = sidebar.querySelector('.cs-lesson[aria-current="true"] span:last-child'); if (active) active.textContent = lesson.title; });
    const lessonLabel = node('span', 'Название урока');
    markRequired(lessonLabel, lessonTitle);
    const lessonName = withHelp(append(node('label', null, 'cv-field cs-lesson-name'), lessonLabel, lessonTitle), 'lesson', { inputFirst: true });
    canvas.append(append(node('header', null, 'cs-lesson-heading'), append(node('div'), node('p', `${module.title} / Урок ${module.lessons.indexOf(lesson) + 1} из ${module.lessons.length}`, 'cs-breadcrumb'), lessonName, node('p', lesson.blocks.length ? `Блоков: ${lesson.blocks.length} · Изменения сохраняются автоматически` : 'Автосохранение включено', 'cs-help')), iconButton('Настройки урока', () => lessonSettings(module, lesson))));
    if (!lesson.blocks.length) canvas.append(append(node('div', null, 'cs-lesson-empty'),
      node('h2', 'Первый блок урока'), node('p', 'Начните с объяснения или сразу дайте задание.')));
    lesson.blocks.forEach((b, bi) => {
      const editing = selectedBlock === b.id;
      const material = materials.get(b.materialId);
      const card = node('article', null, `cs-block${editing ? ' cs-block-edit' : ''}`);
      card.append(append(node('div', null, 'cs-block-head'), append(node('span', null, 'cs-block-type'), blockIcon(b.kind), node('span', b.kind === 'theory' ? 'Объяснение' : typeLabel(material ?? b)), node('small', editing ? `Блок ${bi + 1}` : String(bi + 1))), actions(editing ? null : action('Редактировать', () => { selectedBlock = b.id; drawLesson(); canvas.querySelector('.cs-block-edit input')?.focus(); }), iconButton('Действия с блоком ' + (bi + 1), () => blockMenu(lesson, b)))));
      if (editing) {
        const done = action('Готово', () => { selectedBlock = null; drawLesson(); save().catch(showError); }, 'check', 'cs-done');
        card.append(withHelp(requiredField('Заголовок блока', b.title, v => { b.title = v; dirty(); }, { max: 150 }), 'block'));
        if (b.kind === 'theory') {
          card.append(withHelp(field('Выравнивание содержимого блока', b.alignment || '', value => {
            b.alignment = value || null;
            dirty();
          }, { values: [{ value: '', label: 'По левому краю' }, { value: 'center', label: 'По центру' }, { value: 'right', label: 'По правому краю' }] }), 'alignment'));
          const attachment = editTheoryMedia(id, theoryAttachments(b), items => {
            b.theoryMedia = items.length === 1 ? items[0] : null;
            b.theoryImages = items.length > 1 ? items : null;
            dirty();
          }, {
            node, action, iconButton, field, actions, busy: value => {
              uploadingTheory = value;
              done.disabled = value;
              previewButton.disabled = value || !current().lesson;
              renderAccess();
            }
          });
          abortTheoryUpload = attachment.abort;
          const editor = window.AdamCourseRichText.editor(b, (text, richText) => { b.text = text; b.richText = richText; dirty(); });
          if (theoryAttachments(b).length) {
            const heading = attachment.section.querySelector('h3') ?? attachment.section;
            correctionTarget(b.id, heading).tabIndex = -1;
          } else correctionTarget(b.id, editor.querySelector('[role="textbox"]'));
          card.append(editor, attachment.section);
        } else {
          card.append(withHelp(field('Описание задания (необязательно)', b.text, value => { b.text = value; dirty(); }, { multiline: true, max: 20000 }), 'task'));
          card.append(node('p', material?.title ?? (b.materialId ? 'Сведения об упражнении недоступны' : 'Выберите упражнение'), 'cs-block-body'),
            material ? node('p', [window.AdamExerciseUx.dialects[material.dialect], material.author, window.AdamExerciseUx.shortNumber(b.materialId)].filter(Boolean).join(' · '), 'cs-help') : null,
            actions(correctionTarget(b.id, action(b.materialId ? 'Заменить' : 'Выбрать упражнение',
              () => chooseMaterial(material?.comic ? 'comic' : b.kind, item => mutate(() => { b.materialId = item.id; }), false, b))),
              material?.own ? action(material.comic ? 'Изменить комикс' : 'Открыть оригинал', e => run(e.currentTarget, async () => {
                const query = new URLSearchParams({ courseId: id, lessonId: lesson.id, blockId: b.id });
                const original = b.materialId;
                await save();
                if (current().lesson !== lesson || !lesson.blocks.includes(b) || b.materialId !== original) return;
                if (!material.comic) { location.href = '/editor/' + b.kind + '/' + original + '/preview?' + query; return; }
                // Reuse the existing authenticated revision flow, including an unfinished draft.
                const form = node('form');
                form.method = 'post';
                form.action = '/editor/published/dialogue/' + original + '/revise?' + query;
                form.append(document.querySelector('#api-antiforgery input[name="__RequestVerificationToken"]').cloneNode(true));
                document.body.append(form);
                form.submit();
              }), null, 'cs-action') : null));
          if (material?.comic && material.own) card.append(node('p',
            'Правки откроются в черновике. Чтобы обновить урок для учеников, опубликуйте комикс и курс.', 'cs-help'));
        }
        if (b.kind === 'theory') withHelp(card.querySelector('.cr-editor'), 'theory');
        card.append(done);
      } else {
        append(card, b.kind === 'theory' ? node('h3', b.title) : window.AdamCourseExerciseHeading(b, 'h3', material),
          b.kind === 'theory' ? theoryContent(b) : material?.comic ? null : node('p', material?.title ?? (b.materialId ? 'Упражнение выбрано' : 'Выберите упражнение'), 'cs-block-body'));
      }
      canvas.append(card);
    });
    canvas.append(correctionTarget(lesson.id, action('Добавить блок', event => {
      event.currentTarget.focus({ preventScroll: true });
      addBlock(lesson);
    }, 'plus', 'cs-add-block')));
  }
  function theoryContent(block) {
    const body = append(node('div', null, 'cr-block-content'), window.AdamCourseRichText.render(block), authorTheoryMedia(theoryAttachments(block), node));
    body.dataset.alignment = block.alignment || '';
    return body;
  }
  let photoEdit;
  function drawSettings() {
    photoEdit?.abort();
    abortTheoryUpload?.(); abortTheoryUpload = null;
    canvas.replaceChildren();
    const heading = append(node('header', null, 'cs-settings-heading'), node('h2', 'О курсе'));
    if (!draft.modules.length) heading.append(action('Добавить модуль', newModule, 'plus'));
    const form = node('div', null, 'cs-settings-form');
    function settingField(key, value, update, options) {
      const create = key === 'title' ? requiredField : field;
      const wrapper = create(settingNames.get(key), value, update, options);
      const input = correctionTarget(key, wrapper.querySelector('input, select'));
      if (input.selectedIndex === -1) {
        // Устаревший вариант не должен выглядеть как уже выбранный допустимый.
        const prompt = node('option', key === 'level' ? 'Выберите уровень' : 'Выберите оформление');
        prompt.value = ''; prompt.disabled = true;
        input.prepend(prompt); prompt.selected = true;
      }
      const helpKey = key === 'title' ? 'course' : key === 'authorName' ? 'author' : key;
      return withHelp(wrapper, helpKey);
    }
    form.append(settingField('title', draft.title, v => { draft.title = v; title.textContent = v || 'Новый курс'; dirty(); }, { max: 150 }),
      settingEditor('description'), settingEditor('outcomes'),
      settingField('authorName', draft.authorName || '', v => { draft.authorName = v; dirty(); }, { max: 150 }));
    form.append(node('p', 'Если поле пустое, показывается имя из профиля.', 'cs-help'));
    heading.append(node('p', '* Для предпросмотра и публикации. Черновик можно сохранить без описания.', 'cs-required-note'));
    const { level = 'Начальный', theme = 'sage' } = draft;
    const options = node('div', null, 'cs-settings-options');
    options.append(settingField('level', level, v => { draft.level = v; dirty(); }, { values: ['Начальный', 'Средний', 'Продвинутый'] }),
      withHelp(field('Порядок уроков', draft.sequential ? 'sequential' : 'free', v => { draft.sequential = v === 'sequential'; dirty(); },
        { values: [{ value: 'free', label: 'Любой урок' }, { value: 'sequential', label: 'Строго по порядку' }] }), 'order'));
    form.append(options);
    canvas.dataset.theme = theme || 'sage';
    const cover = node('section', null, 'cs-cover-settings'); cover.append(node('h3', 'Главное фото курса'));
    const crop = node('div', null, 'cs-crop-editor');
    if (draft.coverPath) { const img = node('img', null, 'cs-course-photo'); img.src = draft.coverPath; img.alt = 'Главное фото курса'; cover.append(img); }
    const upload = node('input'); upload.type = 'file'; upload.accept = 'image/png,image/jpeg,image/webp'; upload.setAttribute('aria-label', 'Загрузить главное фото курса');
    const choose = correctionTarget('cover', action(draft.coverPath ? 'Заменить фото' : 'Выбрать фото', () => upload.click(), 'plus', 'button primary'));
    const remove = draft.coverPath ? action('Убрать фото', () => { draft.coverPath = null; dirty(); drawSettings(); }) : null;
    const photoActions = actions(choose, remove);
    upload.addEventListener('change', async () => {
      const file = upload.files[0]; if (!file) return;
      upload.value = '';
      if (file.size > 5000000) { showError(new Error('Фото должно быть не больше 5 МБ.')); return; }
      const editing = photoEdit = new AbortController();
      upload.disabled = true;
      photoActions.hidden = true;
      cover.classList.add('is-cropping');
      try {
        const cropped = await cropCoursePhoto(file, crop, editing.signal); if (!cropped || editing.signal.aborted) return;
        const data = new FormData(); data.append('file', cropped, 'photo.jpg');
        const token = document.querySelector('#api-antiforgery input').value;
        const response = await fetch(`/api/v1/author/courses/${id}/cover`, { method: 'POST', body: data, signal: editing.signal, headers: { RequestVerificationToken: token } });
        const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Не удалось загрузить фото.');
        draft.coverPath = result.path; dirty(); drawSettings();
        canvas.querySelector('.cs-cover-settings button')?.focus();
      } catch (e) {
        if (!editing.signal.aborted) showError(e);
      } finally {
        upload.disabled = false;
        photoActions.hidden = false;
        cover.classList.remove('is-cropping');
        if (!editing.signal.aborted) choose.focus();
      }
    });
    upload.hidden = true;
    cover.append(photoActions, upload, crop, node('p', 'PNG, JPEG или WebP до 5 МБ. Главное фото сохраняется квадратным.', 'cs-help'));
    cover.append(settingField('theme', theme, v => { draft.theme = v; dirty(); canvas.dataset.theme = v; }, { values: [{ value: 'sage', label: 'Шалфей' }, { value: 'sky', label: 'Небо' }, { value: 'sand', label: 'Песок' }] }));
    form.insertBefore(cover, options);
    canvas.append(heading, form);
  }
  function draw() {
    content.dataset.tab = tab; content.dataset.program = String(tab === 'program' && showProgram);
    programButton.setAttribute('aria-expanded', content.dataset.program);
    tabList.querySelectorAll('[role="tab"]').forEach(button => {
      const selected = button.dataset.tab === tab;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    content.setAttribute('aria-labelledby', 'cs-tab-' + tab);
    const { lesson } = current();
    previewButton.disabled = uploadingTheory || !lesson;
    if (lesson && message.textContent === missingLesson) notice('');
    if (tab === 'settings') drawSettings(); else { photoEdit?.abort(); drawTree(); drawLesson(); }
  }
  root.classList.add('course-studio'); root.replaceChildren();
  const context = append(node('div', null, 'cs-context'), link('← Преподавание', '/courses/teaching', 'cs-back'), status);
  const previewButton = action('Предпросмотр', preview, 'eye');
  previewButton.setAttribute('aria-label', 'Предпросмотр'); previewButton.title = 'Предпросмотр';
  const saveButton = action('Сохранить', e => run(e.currentTarget, save), null, 'cs-save-button');
  const bottomStatus = saveStatus();
  // Визуальный дубль статуса: единственная live-область остаётся в шапке.
  bottomStatus.setAttribute('aria-hidden', 'true');
  const bottomSaveButton = action('Сохранить', e => run(e.currentTarget, save), 'check', 'cs-save-button cs-save-bar-button');
  // Отличимое доступное имя, чтобы верхняя и нижняя кнопки не путались в тестах и скринридерах.
  bottomSaveButton.setAttribute('aria-label', 'Сохранить изменения');
  const saveBar = append(node('footer', null, 'cs-save-bar'),
    append(node('div', null, 'cs-save-bar-state'), bottomStatus),
    actions(bottomSaveButton));
  saveBar.setAttribute('aria-label', 'Сохранение курса');
  function confirmCourseDeletion() {
    modal('Удалить курс навсегда?', (dialog, close) => {
      dialog.classList.add('cs-delete-dialog');
      const feedback = node('p', null, 'cs-form-error');
      feedback.setAttribute('role', 'alert');
      const cancel = action('Отмена', close);
      const remove = action('Удалить навсегда', e => run(e.currentTarget, async () => {
        feedback.textContent = '';
        cancel.disabled = true;
        clearTimeout(timer);
        try {
          await saving?.catch(() => {});
          await api(`/author/courses/${id}`, { method: 'DELETE', body: JSON.stringify({ stamp }) });
          clearTimeout(timer);
          abortTheoryUpload?.();
          setDirty(false);
          location.href = '/courses/teaching';
        } catch (error) {
          feedback.textContent = error.status === 404 ? 'Курс уже удалён или недоступен.' : error.message;
          if (changed !== saved && !conflict) timer = setTimeout(() => save().catch(showError), 900);
          cancel.disabled = false;
        }
      }), null, 'cs-primary cs-delete-course');
      dialog.querySelector('.cs-dialog-head button').remove();
      cancel.autofocus = true;
      dialog.addEventListener('cancel', event => {
        if (!remove.disabled) return;
        event.stopImmediatePropagation();
        event.preventDefault();
      }, { capture: true });
      dialog.append(node('p', `«${draft.title}» будет удалён вместе с черновиком, всеми публикациями, обсуждениями и прогрессом учеников по этому курсу.`),
        node('p', 'Восстановить курс не получится. Уроки из библиотеки и самостоятельные упражнения останутся.', 'cs-help'),
        feedback, actions(cancel, remove));
    });
  }
  const courseMenu = iconButton('Действия с курсом', () => modal('Действия с курсом', (d, close) => {
    d.append(action('Сохранить изменения', async e => { await run(e.currentTarget, save); close(); }));
    if (course.publishedVersionId) d.append(link('Открыть опубликованный курс', `/courses/${id}`, 'cs-action'));
    if (course.publishedVersionId) d.append(action('История публикаций', () => { close(); showVersions(); }));
    d.append(action('Архивировать курс', async () => {
      close(); if (await confirm('Архивировать курс?', 'Курс исчезнет из каталога. Записанные ученики смогут продолжить обучение.', 'Архивировать')) {
        try { await save(); await post(`/author/courses/${id}/archive`); location.href = '/author/courses'; } catch (e) { showError(e); }
      }
    }), action('Удалить курс', () => { close(); confirmCourseDeletion(); }, null, 'cs-action cs-danger'));
  }));
  const head = append(node('header', null, 'cs-header'), append(node('div'), title, accessBadge), actions(saveButton, previewButton, publish, courseMenu));
  const tabs = node('div', null, 'cs-tabs');
  const tabList = node('div', null, 'cs-tab-list');
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', 'Редактирование курса');
  content.id = 'cs-author-panel';
  content.setAttribute('role', 'tabpanel');
  [['program', 'Программа'], ['settings', 'О курсе']].forEach(([key, label]) => {
    const control = action(label, () => { tab = key; draw(); });
    control.dataset.tab = key;
    control.id = 'cs-tab-' + key;
    control.setAttribute('role', 'tab');
    control.setAttribute('aria-controls', content.id);
    tabList.append(control);
  });
  tabList.addEventListener('keydown', event => {
    const active = event.target.closest('[role="tab"]');
    if (!active) return;
    const controls = [...tabList.children];
    const index = controls.indexOf(active);
    const direction = getComputedStyle(tabList).direction === 'rtl' ? -1 : 1;
    const next = {
      Home: 0,
      End: controls.length - 1,
      ArrowLeft: (index + controls.length - direction) % controls.length,
      ArrowRight: (index + direction + controls.length) % controls.length
    }[event.key];
    if (typeof next !== 'number') return;
    event.preventDefault();
    controls[next].click();
    controls[next].focus();
  });
  tabs.append(tabList);
  const programButton = action('Модули и уроки', () => {
    showProgram = tab !== 'program' || !showProgram;
    tab = 'program';
    draw();
  }, 'book', 'cs-program-toggle');
  sidebar.id = 'cs-program';
  programButton.setAttribute('aria-controls', sidebar.id);
  tabs.append(programButton);
  notice(''); root.append(context, head, accessNotice, tabs, message);
  renderAccess();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAccess(); });
  window.addEventListener('focus', refreshAccess);
  setInterval(() => { if (!document.hidden) refreshAccess(); }, 30_000);
  recovery.append(node('p', 'Этот курс изменён в другой вкладке. Скачайте свои правки перед загрузкой актуальной версии.'), actions(action('Скачать правки', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' })); const a = link('Скачать', url); a.download = 'course-draft.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }), action('Загрузить сохранённое', async () => { if (await confirm('Загрузить сохранённый курс?', 'Локальные изменения будут заменены. Убедитесь, что скачали нужные правки.', 'Загрузить')) { setDirty(false); location.reload(); } })));
  append(content, sidebar, canvas); root.append(recovery, content, saveBar);
  // Из исторического предпросмотра можно вернуться к уже удалённому уроку.
  const missingLesson = 'Этого урока больше нет в черновике. Выберите другой урок или добавьте новый.';
  const unavailable = requestedLesson !== null && !current().lesson;
  if (unavailable) {
    showProgram = true;
    notice(missingLesson);
    returnUrl.searchParams.delete('lesson');
    history.replaceState(null, '', returnUrl);
  } else if (!draft.modules.length) tab = 'settings';
  const blockId = returnUrl.searchParams.get('blockId');
  const comicId = returnUrl.searchParams.get('comicId');
  const target = current().lesson;
  const returnedBlock = target?.blocks.find(b => b.id === blockId);
  if (returnedBlock && !target.libraryVersionId) selectedBlock = returnedBlock.id;
  draw();
  if (selectedBlock) {
    const card = canvas.querySelector('.cs-block-edit');
    if (card) { card.tabIndex = -1; card.focus({ preventScroll: true }); card.scrollIntoView({ block: 'center' }); }
  }
  // A URL alone never edits the course. Offer only the exact published material,
  // and require confirmation before inserting or replacing it in this lesson.
  if (comicId) {
    returnUrl.searchParams.delete('comicId');
    history.replaceState(null, '', returnUrl);
    if (!target || target.libraryVersionId || (blockId && returnedBlock?.kind !== 'dialogue')) {
      showError(new Error('Урок или блок недоступен. Комикс сохранён в библиотеке.'));
      return;
    }
    if (returnedBlock?.materialId === comicId) return;
    let comic;
    try {
      const result = await api('/author/course-materials?' + new URLSearchParams({ kind: 'comic', own: true, q: comicId }));
      comic = result.items.find(x => x.id === comicId && x.comic && x.own);
    } catch { showError(new Error('Не удалось загрузить комикс. Он сохранён в библиотеке.')); return; }
    if (!comic || current().lesson !== target || (returnedBlock && !target.blocks.includes(returnedBlock))) {
      showError(new Error('Не удалось добавить комикс. Откройте его из библиотеки в нужном уроке.'));
      return;
    }
    modal(returnedBlock ? 'Заменить комикс?' : 'Добавить комикс в урок?', (dialog, close) => {
      dialog.append(node('strong', comic.title), node('p', 'Урок: ' + target.title),
        actions(action(returnedBlock ? 'Заменить в блоке' : 'Добавить в урок', () => {
          close();
          materials.set(comic.id, comic);
          if (returnedBlock) mutate(() => { returnedBlock.materialId = comic.id; });
          else addExerciseBlock(target, comic);
          returnUrl.searchParams.set('blockId', selectedBlock);
          history.replaceState(null, '', returnUrl);
          canvas.querySelector('.cs-block-edit')?.scrollIntoView({ block: 'center' });
          save().catch(showError);
        }, 'plus', 'button primary'), action('Отмена', close)));
    });
    return;
  }
  const materialKind = returnUrl.searchParams.get('materialKind');
  if (unavailable) {
    message.tabIndex = -1;
    message.focus();
  } else if (requestedLesson && !materialKind && !selectedBlock) focusLesson();
  if (materialKind) {
    returnUrl.searchParams.delete('materialKind');
    history.replaceState(null, '', returnUrl);
    if (!target || target.libraryVersionId || !Object.hasOwn(libraryTypes, materialKind)) return;
    if (!blockId) chooseMaterial(materialKind, material => addExerciseBlock(target, material), true);
    else if (returnedBlock && (materials.get(returnedBlock.materialId)?.comic ? 'comic' : returnedBlock.kind) === materialKind)
      chooseMaterial(materialKind, material => mutate(() => { returnedBlock.materialId = material.id; }), false, returnedBlock);
  }
};
