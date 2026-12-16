(() => {
  const ui = window.AdamText ?? String;
  const badge = document.getElementById('header-streak');
  if (!badge) return;
  const refresh = () => AdamApi('/progress').then(progress => {
    if (!Number.isInteger(progress.streak) || progress.streak < 1) return;
    document.getElementById('header-streak-value').textContent = progress.streak;
    const plural = new Intl.PluralRules(document.documentElement.dataset.formatLocale || 'ru-RU').select(progress.streak);
    const day = plural === 'one' ? 'день' : plural === 'few' ? 'дня' : 'дней';
    document.getElementById('header-streak-label').textContent = ui(`${day} подряд`);
    badge.setAttribute('aria-label', `${ui('Серия занятий')}: ${progress.streak} ${ui(day + ' подряд')}`);
    badge.hidden = false;
  }).catch(() => {});
  refresh();
  document.addEventListener('adam-progress-changed', refresh);
})();
