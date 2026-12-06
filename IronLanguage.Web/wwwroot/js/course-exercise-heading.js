(() => {
  const names = {
    audio: ['Собери фразу на слух', 'Аудиопазл'],
    listening: ['Ответь по записи', 'Аудирование'],
    dialogue: ['Диалоги', 'Диалог'],
    translation: ['Переведи и собери фразу', 'Собери фразу'],
    grammar: ['Вставь форму слова', 'Форма слова'],
    matching: ['Найди соответствия', 'Соотнесение'],
    picture: ['Назови картинку', 'Картинка и слово'],
    grouping: ['Разложи слова по группам', 'Группировка слов'],
    word: ['Слово']
  };

  function heading(block, level = 'h2') {
    const element = document.createElement('div');
    element.className = 'course-exercise-heading';
    const title = document.createElement(level);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', 'M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z');
    svg.append(path);
    title.append(svg, document.createTextNode(names[block.kind]?.[0] || block.kind));
    element.append(title);
    const authorTitle = (block.title || '').trim();
    if (authorTitle && !names[block.kind]?.includes(authorTitle)) {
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
