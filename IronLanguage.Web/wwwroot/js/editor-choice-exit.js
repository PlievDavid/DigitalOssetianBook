(() => {
  const form = document.querySelector('#editor-form-app[data-kind="choice"] form.editor-form');
  const dialog = document.getElementById('choice-exit');
  if (!form || !dialog) return;

  // A snapshot includes row order and all checked answers, but never leaves this page.
  function snapshot() {
    const fields = new FormData(form);
    fields.delete('__RequestVerificationToken');
    return new URLSearchParams(fields).toString();
  }
  // A server-side validation error means the displayed changes were NOT saved.
  const initial = form.querySelector('.validation-summary-errors') ? null : snapshot();
  const changed = () => snapshot() !== initial;

  function warn(event) {
    event.preventDefault();
    event.returnValue = '';
  }
  const disarm = () => window.removeEventListener('beforeunload', warn);
  function syncGuard() {
    if (changed()) window.addEventListener('beforeunload', warn);
    else disarm();
  }
  form.addEventListener('input', syncGuard);
  form.addEventListener('change', syncGuard);
  new MutationObserver(syncGuard).observe(form.querySelector('#listening-option-rows'), { childList: true });
  window.addEventListener('pageshow', syncGuard);
  syncGuard();

  // Native validation happens before submit. Invalid drafts remain protected.
  window.addEventListener('submit', event => {
    if (event.target === form && !event.defaultPrevented) disarm();
  });

  if (typeof dialog.showModal !== 'function') return;
  let destination;
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey ||
        event.shiftKey || event.altKey) return;

    const link = event.target.closest('a[href]');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self') ||
        link.getAttribute('href').startsWith('#') || !changed()) return;

    event.preventDefault();
    destination = link.href;
    link.focus({ preventScroll: true });
    dialog.showModal();
  });
  dialog.querySelector('[data-stay]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-leave]').addEventListener('click', () => {
    disarm();
    dialog.close();
    location.assign(destination);
  });
})();
