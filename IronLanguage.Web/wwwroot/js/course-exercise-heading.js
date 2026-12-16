(() => {
  const ui = window.AdamText ?? String;
  const names = {
    audio: ['Собери фразу на слух', 'Аудиопазл'],
    video: ['Собери фразу по видео', 'Видеопазл'],
    choice: ['Прочитай и выбери ответ', 'Выбор варианта ответа'],
    listening: ['Ответь по записи', 'Аудирование'],
    dialogue: ['Диалоги', 'Диалог'],
    comic: ['Комикс', 'Диалог', 'Диалоги'],
    translation: ['Переведи и собери фразу', 'Собери фразу'],
    grammar: ['Вставь форму слова', 'Форма слова'],
    matching: ['Найди соответствия', 'Соотнесение'],
    picture: ['Назови картинку', 'Картинка и слово'],
    grouping: ['Разложи слова по группам', 'Группировка слов'],
    word: ['Слово']
  };

  const glyphs = { word: 'Ӕ', audio: '♫', video: '▶', translation: '↔', listening: '◉', choice: '✓', dialogue: '⇄' };
  const shapes = {
    theory: '<path d="M5 5h14M12 5v14M8 19h8"/>',
    matching: '<rect x="1.5" y="3.5" width="6" height="5" rx="1.5"/><rect x="1.5" y="15.5" width="6" height="5" rx="1.5"/><rect x="16.5" y="3.5" width="6" height="5" rx="1.5"/><rect x="16.5" y="15.5" width="6" height="5" rx="1.5"/><path d="M7.5 6c4.5 0 4.5 12 9 12M7.5 18c4.5 0 4.5-12 9-12"/>',
    picture: '<rect x="2" y="4" width="20" height="14" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M2 15.5 8 10l5 5 3-3 6 6"/>',
    grammar: '<path d="M4 5h16M4 19h16M8 9l4 6 4-6"/>',
    grouping: '<rect x="2" y="3" width="8" height="7" rx="2"/><rect x="14" y="3" width="8" height="7" rx="2"/><rect x="2" y="14" width="8" height="7" rx="2"/><path d="M14 17.5h8m-3-3 3 3-3 3"/>'
  };

  function blockIcon(kind) {
    if (glyphs[kind]) {
      const span = document.createElement('span');
      span.className = 'block-glyph';
      span.setAttribute('aria-hidden', 'true');
      span.textContent = glyphs[kind];
      return span;
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = shapes[kind]
      || '<path d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z"/>';
    return svg;
  }

  window.AdamBlockIcon = blockIcon;

  function heading(block, level = 'h2', material) {
    // Authors see material summaries, learners see the version frozen in their attempt.
    const comic = block.kind === 'dialogue' && (material?.comic || block.practice?.board?.comicCast?.length);
    const labels = names[comic ? 'comic' : block.kind];
    const element = document.createElement('div');
    element.className = 'course-exercise-heading';
    const title = document.createElement(level);
    // The studio already labels the type in its toolbar. Lead with the actual comic title.
    if (comic && material?.title) title.textContent = material.title;
    else title.append(blockIcon(block.kind), document.createTextNode(labels ? ui(labels[0]) : block.kind));
    element.append(title);
    const authorTitle = (block.title || '').trim();
    if (authorTitle && !labels?.includes(authorTitle) && (!comic || authorTitle !== material?.title)) {
      const line = document.createElement('p');
      line.className = 'course-exercise-author-title';
      line.textContent = block.title;
      element.append(line);
    }
    if ((block.text || '').trim()) {
      const description = document.createElement('p');
      description.className = 'course-exercise-description';
      description.textContent = block.text;
      element.append(description);
    }
    return element;
  }

  window.AdamCourseExerciseHeading = heading;
})();
