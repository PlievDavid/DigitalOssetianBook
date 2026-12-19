// Keep the URL bound to this block even when the learner switches steps during a request.
export function blockDiscussion(sessionId, blockId, { api, post, node, append, link, button, confirm, discussionDrafts, focusReply }) {
  const url = '/course-sessions/' + sessionId + '/blocks/' + blockId + '/comments';
  // A session belongs to one account and one course snapshot (including the block's material).
  const draft = discussionDrafts.get(url) ?? { parentId: null, texts: new Map() };
  discussionDrafts.set(url, draft);
  const parents = new Map();
  const panel = node('details', null, 'cv-discussion');
  const summary = append(node('summary'), symbol('chat'), node('span', 'Обсуждение блока'), symbol('expand_more'));
  const controls = node('div');
  const status = node('p', '', 'cv-meta');
  status.setAttribute('role', 'status');
  const threads = feed();
  append(panel, summary, controls, status, threads.body);

  const destination = '/courses/sessions/' + sessionId + '?block=' + blockId + '&discussion=1';
  const signIn = window.AdamAuthenticated
    ? link('Открыть обсуждение из своего аккаунта', destination)
    : link('Войдите, чтобы написать сообщение', '/account/login?returnUrl=' + encodeURIComponent(destination));

  const form = node('form');
  const input = node('textarea');
  input.rows = 2;
  input.autocomplete = 'off';
  input.maxLength = 2000;
  input.required = true;
  input.dataset.ossetian = '';
  const send = append(node('button', null, 'button primary'), node('span', 'Отправить'), symbol('send'));
  send.type = 'submit';
  const hint = node('small', '', 'cv-meta');
  hint.id = 'cv-discussion-warning';
  hint.setAttribute('role', 'status');
  input.setAttribute('aria-describedby', hint.id);
  const cancel = action('Отмена', 'close', () => compose(null));
  const recipient = node('strong');
  const context = append(node('div', null, 'cv-reply-context'), recipient, cancel);
  context.hidden = true;
  append(form, context, input, send, hint);

  let busy = false, canPost = false, active = threads;
  const missingParent = () => draft.parentId !== null && active === threads;
  const sync = () => { send.disabled = busy || missingParent() || !input.value.trim(); };
  input.addEventListener('input', () => {
    if (input.value) draft.texts.set(draft.parentId, input.value);
    else draft.texts.delete(draft.parentId);
    sync();
  });
  input.addEventListener('focus', () => {
    // When the on-screen keyboard opens, the visual viewport can be smaller than the layout.
    const viewport = window.visualViewport;
    const reveal = () => {
      if (document.activeElement !== input) return;
      const rect = input.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? innerHeight;
      if (rect.top < top + 12 || rect.bottom > top + height - 90)
        window.scrollBy(0, rect.top - top - Math.max(12, (height - rect.height - 70) / 2));
    };
    requestAnimationFrame(reveal);
    input.addEventListener('input', reveal);
    viewport?.addEventListener('resize', reveal);
    input.addEventListener('blur', () => {
      input.removeEventListener('input', reveal);
      viewport?.removeEventListener('resize', reveal);
    }, { once: true });
  });
  form.addEventListener('keydown', event => {
    if (event.key === 'Escape' && draft.parentId !== null) { event.preventDefault(); compose(null); }
  });

  function action(label, glyph, click) {
    return append(button(null, click, 'cv-discussion-action'), symbol(glyph), node('span', label));
  }

  // Rebind to the freshly rendered row by ID, never by position or public name.
  function restoreComposer() {
    if (active.parent) active.reply.hidden = false;
    active = parents.get(draft.parentId) ?? threads;
    if (active.parent) active.reply.hidden = true;
    const replying = draft.parentId !== null;
    context.hidden = !replying;
    recipient.textContent = active.parent ? 'Ответ: ' + active.parent.author : 'Комментарий недоступен';
    input.setAttribute('aria-label', replying ? 'Ответ на комментарий' : 'Ваше сообщение');
    input.placeholder = replying ? 'Напишите ответ…' : 'Напишите сообщение…';
    input.value = draft.texts.get(draft.parentId) ?? '';
    hint.hidden = !missingParent();
    hint.textContent = missingParent() ? 'Ответ не отправлен. Скопируйте текст перед отменой.' : '';
    hint.classList.toggle('cv-draft-warning', missingParent());
    for (const group of parents.values()) group.reply.disabled = missingParent();
    (active.slot ?? controls).append(form);
    sync();
  }

  function compose(target, sent = false) {
    if (busy && !sent) return;
    const previous = active;
    if (!target) draft.texts.delete(draft.parentId); // Only a successful send or explicit cancellation.
    draft.parentId = target?.parent.id ?? null;
    restoreComposer();
    if (target || (!sent && !previous.parent)) input.focus();
    else previous.reply?.focus({ preventScroll: sent });
  }

  async function request(task) {
    if (busy) return;
    busy = true;
    sync();
    panel.setAttribute('aria-busy', 'true');
    status.className = 'cv-meta';
    status.textContent = '';
    try { await task(); }
    catch (error) {
      status.className = 'cv-blocked-status';
      status.textContent = error.status === 404 ? 'Обсуждение или комментарий недоступны. Откройте урок заново.'
        : error.status === 401 ? 'Войдите в аккаунт, чтобы написать сообщение.'
        : error.status === 400 ? error.message : 'Не удалось обновить обсуждение. Попробуйте ещё раз.';
      status.scrollIntoView({ block: 'nearest' });
    } finally {
      busy = false;
      sync();
      panel.removeAttribute('aria-busy');
    }
  }

  function feed(parent = null) {
    const list = node('ol');
    list.setAttribute('aria-label', parent ? 'Ответы на комментарий' : 'Сообщения к блоку');
    const more = button('Показать ещё', () => request(() => load(group, true)));
    more.hidden = true;
    const body = append(node('div', null, parent ? 'cv-replies' : 'cv-comments'), list, more);
    const group = { parent, list, more, body, before: null };
    if (parent) {
      body.prepend(more);
      group.slot = node('div', null, 'cv-reply-slot');
      group.reply = action('Ответить', 'reply', () => compose(group));
      group.toggle = action('', 'expand_more', () => request(async () => {
        if (body.hidden) await load(group);
        showReplies(group, body.hidden);
      }));
      showReplies(group, false);
    }
    return group;
  }

  function showReplies(group, open) {
    const count = group.parent.replyCount;
    group.body.hidden = !open || !count;
    group.toggle.hidden = !count;
    group.toggle.setAttribute('aria-expanded', String(!group.body.hidden));
    group.toggle.querySelector('span').textContent = group.body.hidden ? 'Ответы · ' + count : 'Свернуть';
  }

  function entry(message, group) {
    const row = node('li');
    if (group.parent?.id === focusReply?.question && message.id === focusReply?.reply) {
      row.classList.add('notice-target');
      row.tabIndex = -1;
    }
    const time = node('time', new Date(message.createdAt).toLocaleString('ru-RU', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
    }));
    time.dateTime = message.createdAt;
    const identity = append(node('div'), node('strong', message.author),
      message.courseAuthor ? node('span', 'Автор курса', 'cv-discussion-author') : null, time);
    const header = append(node('div', null, 'cv-discussion-meta'), identity);
    if (message.mine) {
      const remove = button(null, async () => {
        const warning = message.replyCount ? 'Ответы останутся отдельными сообщениями.' : 'Оно исчезнет из обсуждения для всех.';
        if (busy || !await confirm('Удалить сообщение?', warning, 'Удалить')) return;
        await request(async () => {
          await api(url + '/' + message.id, { method: 'DELETE' });
          if (group.parent) {
            row.remove();
            group.parent.replyCount--;
            showReplies(group, true);
            group.reply.focus({ preventScroll: true });
          } else {
            await load(threads);
            if (draft.parentId !== null) form.scrollIntoView({ block: 'center' });
            else summary.focus({ preventScroll: true });
          }
          status.textContent = 'Сообщение удалено.';
        });
      }, 'cv-discussion-remove');
      remove.setAttribute('aria-label', 'Удалить своё сообщение');
      remove.title = 'Удалить своё сообщение';
      remove.append(symbol('delete'));
      header.append(remove);
    }
    append(row, header, node('p', message.text));
    if (!group.parent && (canPost || message.replyCount)) {
      const children = feed(message);
      children.reply.disabled = missingParent();
      parents.set(message.id, children);
      const tools = append(node('div', null, 'cv-comment-actions'), canPost ? children.reply : null, children.toggle);
      append(row, tools, children.slot, children.body);
    }
    return row;
  }

  function render(group, page, older = false) {
    if (!older) {
      if (group === threads) parents.clear();
      group.list.replaceChildren();
    }
    // Keep the API's descending cursor. Replies read oldest first, including a pinned notification.
    if (group.parent) {
      const rows = page.comments.map(item => {
        const row = entry(item, group);
        row.dataset.replyId = item.id;
        return row;
      });
      group.list.append(...[...group.list.children, ...rows].sort((a, b) => a.dataset.replyId - b.dataset.replyId));
    } else group.list.append(...page.comments.map(item => entry(item, group)));
    group.before = page.comments.at(-1)?.id;
    group.more.hidden = !page.hasMore;
  }

  async function load(group, older = false) {
    const query = new URLSearchParams();
    if (older) query.set('before', group.before);
    if (group.parent) query.set('parentId', group.parent.id);
    // Keep the focus ID on older pages only while this list still contains the pinned row.
    if (!older) group.pinned = !group.parent ? focusReply?.question
      : group.parent.id === focusReply?.question ? focusReply.reply : null;
    if (group.pinned) query.set('focusId', group.pinned);
    const page = await api(query.size ? url + '?' + query : url);
    if (!group.parent && !older) {
      canPost = page.canPost;
      controls.replaceChildren();
      if (!canPost) controls.append(signIn);
    }
    render(group, page, older);
    if (group === threads && !older && canPost) {
      // The selected comment may be on an older page. Stop once its ID has been passed.
      try {
        while (draft.parentId !== null && !group.more.hidden && group.before > draft.parentId)
          await load(group, true);
      } finally { restoreComposer(); }
    }
    status.textContent = threads.list.childElementCount ? '' : 'Здесь пока нет сообщений.';
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (send.disabled) return;
    draft.sending = request(async () => {
      input.disabled = true;
      try {
        const page = await post(url, { text, parentId: draft.parentId });
        active.pinned = null;
        render(active, page);
        if (active.parent) {
          const replies = active;
          replies.parent.replyCount++;
          showReplies(replies, true);
          compose(null, true);
          replies.list.lastElementChild?.scrollIntoView({ block: 'nearest' });
          status.textContent = 'Ответ отправлен.';
        } else {
          compose(null, true);
          status.textContent = 'Сообщение отправлено.';
        }
      } catch (error) {
        if (error.status !== 404 || !active.parent) throw error;
        // The parent may have been deleted in another tab. Never retry as a top-level post.
        await load(threads);
        if (!missingParent()) throw error;
        form.scrollIntoView({ block: 'center' });
      } finally { input.disabled = false; }
    });
  });
  panel.addEventListener('toggle', () => {
    if (!panel.open || active.parent) return;
    request(async () => {
      status.textContent = 'Загружаем сообщения…';
      await draft.sending;
      await load(threads);
      if (focusReply && panel.open && panel.isConnected) {
        const replies = parents.get(focusReply.question);
        if (replies) {
          await load(replies);
          showReplies(replies, true);
        }
        focusReply = null;
        if (!panel.open || !panel.isConnected) return;
        const target = replies?.list.querySelector('.notice-target');
        if (target) {
          target.focus({ preventScroll: true });
          target.scrollIntoView({ block: 'center' });
          return;
        }
        status.textContent = 'Ответ уже недоступен.';
      }
      if (panel.open && draft.parentId !== null) {
        form.scrollIntoView({ block: 'center' });
        return;
      }
      // A low summary can fit before the messages arrive while the actual composer is offscreen.
      const bounds = panel.getBoundingClientRect();
      if (panel.open && bounds.top >= 0 && bounds.bottom > innerHeight - 80)
        panel.scrollIntoView({ block: 'start' });
    });
  });
  return panel;
}

function symbol(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '/images/material-icons/discussion-rounded.svg#' + name);
  svg.append(use);
  return svg;
}
