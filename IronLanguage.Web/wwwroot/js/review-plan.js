(() => {
  const plurals = new Intl.PluralRules('ru');
  const words = n => `${n} ${{one:'слово', few:'слова', many:'слов', other:'слов'}[plurals.select(n)]}`;
  const time = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
  let offset = 0, timer;
  const now = () => Date.now() + offset;

  // Use the server's clock, but the learner's calendar and time zone. Do not send
  // someone back a few seconds too early or call 00:01 "today" before midnight.
  function when(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms) || ms <= now()) return '';
    const due = new Date(Math.ceil(ms / 60000) * 60000);
    const today = new Date(now()), tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const date = due.toDateString() === today.toDateString() ? 'сегодня'
      : due.toDateString() === tomorrow.toDateString() ? 'завтра'
      : due.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: due.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
    return `${date} в ${time.format(due)}`;
  }

  function describe(data) {
    if (!data.total) return 'Выбери тему и добавь первые слова.';
    const next = when(data.nextDue);
    const due = data.due ? `Пора повторить ${words(data.due)}.` : next ? `Ближайший повтор — ${next}.` : '';
    const fresh = data.new ? `Для знакомства — ${words(data.new)}.` : '';
    return [due, fresh].filter(Boolean).join(' ') || 'Сейчас нет слов для повторения.';
  }

  // Refresh when a word becomes due or "tomorrow" becomes "today".
  // A sleeping tab is also rechecked on return to the page.
  function watch(data, refresh) {
    const server = Date.parse(data.serverNow);
    offset = Number.isFinite(server) ? server - Date.now() : 0;
    clearTimeout(timer);
    const wait = Date.parse(data.nextDue) - now();
    const midnight = new Date(now()).setHours(24, 0, 0, 0);
    if (wait > 0) timer = setTimeout(refresh, Math.min(wait, midnight - now()) + 250);
  }

  window.AdamReviewPlan = { words, when, describe, watch };
  const plan = document.getElementById('words-plan');
  if (!plan) return;
  const link = document.getElementById('words-plan-link');
  let revision = 0;
  function show(data) {
    revision++;
    watch(data, refresh);
    plan.textContent = describe(data);
    link.href = data.total ? '/word-practice' : '/vocabulary/available';
    link.textContent = data.total ? 'К занятию' : 'Выбрать тему';
    const summary = document.getElementById('words-summary');
    if (summary) summary.textContent = data.total ? words(data.total) + ' в словаре' : 'Добавь первое слово';
    plan.dataset.loaded = 'true';
  }
  async function refresh() {
    const id = ++revision;
    try {
      const data = await AdamApi('/word-review/summary');
      if (id === revision) show(data);
    } catch {
      // The dictionary and its normal link to practice must still be usable.
      if (id !== revision) return;
      plan.textContent = 'Открывай новые слова и закрепляй знакомые.';
      link.href = '/word-practice';
      link.textContent = 'К занятию';
    }
  }
  window.AdamReviewPlan.show = show;
  if (plan.closest('.words-home')) refresh();
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
