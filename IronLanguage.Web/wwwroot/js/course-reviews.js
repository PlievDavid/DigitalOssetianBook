'use strict';
window.AdamCourseReviews = ({ root, id, api, node, append, button, link }) => {
  const base = '/courses/' + id + '/reviews';
  const labels = ['Выберите оценку', 'Очень плохо', 'Плохо', 'Нормально', 'Хорошо', 'Отлично'];
  const plurals = new Intl.PluralRules('ru');
  const plural = (n, one, few, many) => n + ' ' + ({ one, few, many }[plurals.select(n)] || many);
  const number = new Intl.NumberFormat('ru', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const date = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });
  const el = (tag, cls, text) => node(tag, text, 'rv-' + cls);
  const action = (text, fn, cls = 'action') => button(text, fn, 'rv-' + cls);
  const actions = (...items) => append(el('div', 'actions'), ...items);
  const note = text => el('p', 'note', text);
  const star = (filled = true) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    shape.setAttribute('d', 'M12 2.5 15 8.6 21.8 9.6 16.9 14.4 18 21 12 17.85 6 21 7.1 14.4 2.2 9.6 9 8.6Z');
    shape.setAttribute('fill', filled ? 'currentColor' : 'none');
    svg.append(shape);
    return svg;
  };
  const rating = score => {
    const row = el('div', 'stars');
    row.setAttribute('role', 'img');
    row.setAttribute('aria-label', score + ' из 5');
    for (let i = 1; i <= 5; i++) row.append(star(i <= score));
    return row;
  };

  const back = root.querySelector('.back-link');
  const top = el('div', 'bar');
  const launch = action('Отзывы', open, 'launch');
  launch.setAttribute('aria-haspopup', 'dialog');
  back.before(top);
  top.append(back, launch);
  const dialog = el('dialog', 'dialog');
  const title = el('h2', 'title', 'Отзывы о курсе');
  title.id = 'rv-title';
  dialog.setAttribute('aria-labelledby', title.id);
  const close = action('×', () => dialog.close(), 'close');
  close.setAttribute('aria-label', 'Закрыть отзывы');
  const body = el('div', 'body');
  const status = el('p', 'status');
  status.setAttribute('role', 'status');
  const content = el('div', 'content');
  dialog.append(append(el('header', 'header'), title, close), append(body, status, content));
  root.append(dialog);
  dialog.addEventListener('close', () => launch.focus({ preventScroll: true }));
  let feed, busy = false, hidden = false;
  function open() {
    dialog.showModal();
    if (!feed && !busy) load();
  }
  function message(text, error = false) {
    status.classList.toggle('is-error', error);
    status.textContent = text;
    if (text) body.scrollTop = 0;
  }
  function start() {
    busy = true;
    content.inert = true;
    content.setAttribute('aria-busy', 'true');
  }
  function end() {
    busy = false;
    content.inert = false;
    content.removeAttribute('aria-busy');
  }

  async function load(page = 1, moderated = false, success = '') {
    if (busy) return;
    start();
    message('Загружаем отзывы…');
    try {
      feed = await api(base + '?page=' + page + '&hidden=' + moderated);
      hidden = moderated;
      if (hidden && !feed.hiddenCount) {
        feed = await api(base);
        hidden = false;
      }
      const total = plural(feed.count, 'оценка', 'оценки', 'оценок');
      launch.replaceChildren(star(!!feed.count));
      if (feed.count) {
        const avg = number.format(feed.average);
        launch.append(el('strong', 'avg', avg), el('span', 'count', total));
        launch.setAttribute('aria-label', 'Отзывы о курсе: ' + avg + ' из 5, ' + total);
      } else {
        launch.append('Отзывы');
        launch.setAttribute('aria-label', 'Отзывы о курсе: пока нет оценок');
      }
      message(success);
      draw();
    } catch (e) {
      feed = null;
      if (e.status === 404) {
        launch.hidden = true;
        message('Для этого курса отзывы недоступны.');
        content.replaceChildren();
      } else {
        message((success ? success + ' ' : '') + 'Не удалось загрузить отзывы.', true);
        content.replaceChildren(action('Повторить', () => load()));
      }
    } finally { end(); }
  }

  async function change(url, method, data, success, restore, moderated = false) {
    if (busy) return;
    start();
    try {
      await api(base + url, { method, body: data ? JSON.stringify(data) : undefined });
    } catch (error) {
      message(error.message, true);
      end();
      restore?.focus({ preventScroll: true });
      return;
    }
    end();
    await load(1, moderated, success);
    if (dialog.open) close.focus({ preventScroll: true });
  }
  function formTitle(text) {
    const heading = el('h3', 'form-title', text);
    heading.tabIndex = -1;
    return heading;
  }
  function replace(...children) {
    content.replaceChildren(...children);
    body.scrollTop = 0;
  }
  function cancel() {
    message('');
    draw();
    content.querySelector('button')?.focus({ preventScroll: true });
  }
  function edit() {
    const mine = feed.mine;
    message('');
    const form = el('form', 'form');
    const group = el('fieldset', 'rating');
    group.append(el('legend', 'form-title', 'Ваша оценка'));
    const row = el('div', 'choices');
    const hint = note('');
    hint.setAttribute('aria-live', 'polite');
    let score = mine?.score || 0;
    function select(value) {
      score = value;
      [...row.children].forEach((choice, i) => choice.classList.toggle('is-on', i < score));
      hint.textContent = labels[score];
    }
    for (let i = 1; i <= 5; i++) {
      const radio = node('input');
      radio.type = 'radio';
      radio.name = 'score';
      radio.value = String(i);
      radio.checked = score === i;
      radio.required = true;
      radio.setAttribute('aria-label', i + ' из 5. ' + labels[i]);
      radio.onchange = () => select(i);
      row.append(append(el('label', 'choice'), radio, star()));
    }
    select(score);
    group.append(row, hint);
    const input = el('textarea', 'text');
    input.maxLength = 1000;
    input.rows = 4;
    input.value = mine?.text || '';
    input.placeholder = 'Что помогло в учёбе? Что улучшить?';
    const counter = el('span', 'counter');
    input.oninput = () => { counter.textContent = input.value.length + ' / ' + input.maxLength; };
    input.oninput();
    const label = el('label', 'field', 'Отзыв (необязательно)');
    label.htmlFor = input.id = 'rv-text';
    const submit = el('button', 'primary', mine ? 'Сохранить' : 'Опубликовать');
    submit.type = 'submit';
    form.append(group, label, input, counter,
      note(mine?.hidden ? 'После правки отзыв останется скрытым до решения администратора.'
        : 'Текст будет виден всем под вашим публичным именем. Не указывайте личные данные.'),
      actions(submit, action('Отмена', cancel)));
    form.onsubmit = e => {
      e.preventDefault();
      change('/mine', 'PUT', { score, text: input.value }, mine ? 'Изменения сохранены.' : 'Спасибо за оценку!', input);
    };
    replace(form);
    (row.querySelector('input:checked') || row.querySelector('input')).focus();
  }

  function remove() {
    message('');
    const heading = formTitle('Удалить оценку и отзыв?');
    replace(heading, note('Восстановить их не получится.'),
      actions(action('Удалить', e => change('/mine', 'DELETE', null, 'Оценка удалена.', e.currentTarget), 'danger'),
        action('Отмена', cancel)));
    heading.focus();
  }

  function moderate(item) {
    message('');
    const form = el('form', 'form');
    const reason = el('textarea', 'text');
    reason.rows = 3;
    reason.minLength = 3;
    reason.maxLength = 500;
    reason.required = true;
    const label = el('label', 'field', 'Причина для журнала модерации');
    label.htmlFor = reason.id = 'rv-reason';
    const submit = el('button', 'primary', hidden ? 'Вернуть' : 'Скрыть');
    submit.type = 'submit';
    form.append(formTitle(hidden ? 'Вернуть отзыв и оценку?' : 'Скрыть отзыв и оценку?'), label, reason,
      actions(submit, action('Отмена', cancel)));
    form.onsubmit = e => {
      e.preventDefault();
      change('/' + item.reviewId + '/visibility', 'PUT', { hidden: !hidden, reason: reason.value },
        hidden ? 'Отзыв снова виден.' : 'Отзыв скрыт.', reason, hidden);
    };
    replace(form);
    reason.focus();
  }

  function card(item, own = false) {
    const article = el('article', own ? 'card rv-mine' : 'card');
    const header = append(el('div', 'byline'), el('h3', 'name', own ? 'Ваша оценка' : item.name), rating(item.score));
    article.append(header);
    if (item.updatedAt) article.append(el('time', 'date', date.format(new Date(item.updatedAt))));
    if (item.text) article.append(el('p', 'comment', item.text));
    if (own) {
      if (item.hidden) article.append(note('Скрыто администратором. Не учитывается в рейтинге.'));
      article.append(actions(feed.access === 'ready' && action('Изменить', edit), action('Удалить', remove, 'danger')));
    } else if (feed.canModerate) {
      article.append(action(item.hidden ? 'Вернуть' : 'Скрыть', () => moderate(item), 'moderate'));
    }
    return article;
  }

  function draw() {
    const summary = el('div', 'summary');
    if (feed.count) {
      summary.append(el('strong', 'large', number.format(feed.average)),
        append(el('div', 'totals'), rating(Math.round(feed.average)), note(
          plural(feed.count, 'оценка', 'оценки', 'оценок') + ' · ' + plural(feed.textCount, 'отзыв', 'отзыва', 'отзывов'))));
    } else {
      summary.append(star(false), el('strong', 'empty', 'Пока нет оценок'));
    }
    replace(summary);
    if (!hidden) {
      if (feed.mine) content.append(card(feed.mine, true));
      else if (feed.access === 'ready') content.append(action('Оценить курс', edit, 'primary'));
      else if (feed.access === 'guest') content.append(actions(
        link('Войти', '/account/login?ReturnUrl=' + encodeURIComponent('/courses/' + id + '?reviews=1'), 'rv-action'),
        note('Оценить курс можно после первого пройденного урока.')));
      else if (feed.access === 'study') content.append(note('Завершите первый урок, чтобы оценить курс.'));
    }
    if (feed.canModerate && (feed.hiddenCount || hidden)) {
      content.append(action(hidden ? 'К опубликованным' : 'Скрытые отзывы (' + feed.hiddenCount + ')', () => load(1, !hidden)));
    }
    feed.items.forEach(item => content.append(card(item)));
    if (feed.pages > 1) {
      const pager = actions();
      const navigate = async n => {
        await load(n, hidden);
        if (dialog.open) close.focus({ preventScroll: true });
      };
      if (feed.page > 1) pager.append(action('Назад', () => navigate(feed.page - 1)));
      pager.append(note(feed.page + ' из ' + feed.pages));
      if (feed.page < feed.pages) pager.append(action('Далее', () => navigate(feed.page + 1)));
      content.append(pager);
    }
  }

  const url = new URL(location.href);
  if (url.searchParams.get('reviews') === '1') {
    url.searchParams.delete('reviews');
    history.replaceState(null, '', url);
    dialog.showModal();
  }
  load();
};
