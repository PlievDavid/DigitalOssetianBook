'use strict';

window.AdamReadingLibrary = (openBook) => {
  const panel = document.getElementById('reading-recent');
  const list = document.getElementById('reading-recent-list');
  const index = document.getElementById('reading-index');
  const current = document.getElementById('reading-current');
  const next = document.getElementById('reading-next');
  const total = document.getElementById('reading-count');
  const plural = new Intl.PluralRules('ru');
  const count = (n, one, few, many) => n + ' ' + ({ one, few, many }[plural.select(n)] || many);
  const recent = new Map();
  const storageKey = 'adam.reading.guest.v1';
  const limit = 3;
  let catalog;
  function text(tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  }

  // The actual title and author appear once, outside the decorative miniature.
  function cover(item) {
    const page = AdamBookCover.create(item);
    const initial = item.title.match(/[\p{L}\p{N}]/u)?.[0] || 'Ӕ';
    page.replaceChildren(text('span', initial));
    if (item.artwork) {
      const image = new Image();
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.onerror = () => image.remove();
      image.src = item.artwork;
      page.append(image);
    }
    return page;
  }

  function details(item) {
    const n = item.chapterIds.length;
    const translation = !item.translationCount ? 'Оригинал' : item.translationCount === n ? 'С переводом' : 'Частичный перевод';
    const meta = text('span', [n > 1 ? count(n, 'глава', 'главы', 'глав') : item.difficulty, translation]
      .filter(Boolean).join(' · '));
    meta.className = 'reading-meta';
    return meta;
  }

  function renderRecent() {
    list.replaceChildren();
    for (const [id, chapterId] of recent) {
      const item = catalog.get(id);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'reading-continue';
      button.dataset.bookId = id;
      const number = item.chapterIds.indexOf(chapterId) + 1;
      const label = number && item.chapterIds.length > 1 ? 'Продолжить · Глава ' + number : 'Продолжить';
      button.setAttribute('aria-label', [item.title, item.authors, label].filter(Boolean).join('. '));
      button.append(cover(item), text('strong', item.title), text('span', label));
      button.onclick = () => openBook(item, button);
      list.append(button);
    }
    panel.hidden = !list.childElementCount;
    total.textContent = !catalog.size ? '' : panel.hidden
      ? count(catalog.size, 'книга', 'книги', 'книг') : '(' + catalog.size + ')';
    list.scrollLeft = 0;
  }

  function load(items) {
    catalog = new Map(items.map(item => [item.id, item]));
    let entries = [];
    if (AdamAuthenticated) {
      entries = items.filter(item => item.recent)
        .sort((a, b) => Date.parse(b.recent.updatedAt) - Date.parse(a.recent.updatedAt))
        .map(item => [item.id, item.recent.chapterId]);
    } else {
      try { entries = JSON.parse(sessionStorage.getItem(storageKey)) || []; }
      catch { /* Private browsing can disable storage. Keep this page usable. */ }
    }
    // Never use stored URLs or titles. Only current, published book/chapter pairs qualify.
    if (Array.isArray(entries)) for (const visit of entries) {
      if (!Array.isArray(visit)) continue;
      const [id, chapterId] = visit;
      if (catalog.get(id)?.chapterIds.includes(chapterId)) recent.set(id, chapterId);
      if (recent.size === limit) break;
    }
    renderRecent();
  }

  function remember(book, chapter) {
    const item = catalog.get(book.id);
    item.chapterIds = book.chapters.map(part => part.id);
    const previous = [...recent];
    recent.clear();
    recent.set(book.id, chapter.id);
    for (const [id, part] of previous) {
      if (id !== book.id && recent.size < limit) recent.set(id, part);
    }
    if (!AdamAuthenticated) {
      try { sessionStorage.setItem(storageKey, JSON.stringify([...recent])); }
      catch { /* In-memory recents still work for this visit. */ }
    }
    renderRecent();
    const refocus = index.open;
    index.open = false;
    index.hidden = book.chapters.length < 2;
    const chapterNumber = book.chapters.indexOf(chapter) + 1;
    current.textContent = 'Глава ' + chapterNumber + ' · ' + chapter.title;
    next.hidden = chapterNumber === book.chapters.length;
    next.onclick = () => {
      document.getElementById('reading-chapters').children[chapterNumber]?.click();
      current.focus({ preventScroll: true });
    };
    if (refocus && !index.hidden) current.focus({ preventScroll: true });
  }
  index.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      index.open = false;
      current.focus();
    }
  });
  return { cover, details, load, remember, resume: id => recent.get(id) };
};
