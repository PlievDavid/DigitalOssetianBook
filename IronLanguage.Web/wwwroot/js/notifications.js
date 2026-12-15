(() => {
  const links = document.querySelectorAll('.notice-bell');
  if (!links.length) return;
  const format = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  for (const time of document.querySelectorAll('.notice-meta time')) {
    const date = new Date(time.dateTime);
    if (!Number.isNaN(date.valueOf())) {
      time.textContent = format.format(date);
      time.title = date.toLocaleString('ru-RU');
    }
  }

  let pending = false, changed = false;
  function show(count) {
    const label = count > 99 ? '99+' : String(count);
    for (const link of links) {
      const badge = link.querySelector('b');
      badge.hidden = count < 1;
      badge.textContent = count ? label : '';
      const name = 'Уведомления';
      link.setAttribute('aria-label', count ? name + ', непрочитанных: ' + label : name);
    }
  }

  async function refresh() {
    if (pending || document.hidden) return;
    changed = false;
    pending = true;
    try {
      const response = await fetch('/api/v1/notifications/unread', { cache: 'no-store' });
      if (response.status === 401) { show(0); return; }
      if (!response.ok) return;
      const { count } = await response.json();
      if (Number.isSafeInteger(count) && count >= 0) show(count);
    } catch { /* Keep the last known count when offline. */ }
    finally {
      pending = false;
      if (changed) refresh();
    }
  }

  if (!document.querySelector('.notifications-heading')) refresh();
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    if (document.querySelector('.notifications-shell')) location.reload();
    else refresh();
  });
  document.addEventListener('adam-inbox-changed', () => {
    changed = true;
    refresh();
  });
  document.addEventListener('visibilitychange', refresh);
  window.setInterval(refresh, 60000);
})();
