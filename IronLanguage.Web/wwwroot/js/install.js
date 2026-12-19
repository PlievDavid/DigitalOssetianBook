(() => {
  const button = document.getElementById('install-app');
  if (!button) return;
  const help = document.getElementById('install-help');
  const standalone = matchMedia('(display-mode: standalone)');
  let pending;
  function refresh() {
    button.hidden = standalone.matches || navigator.standalone === true;
    if (button.hidden && help.open) help.close();
  }
  refresh();
  standalone.addEventListener('change', refresh);
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    pending = event;
  });
  window.addEventListener('appinstalled', () => {
    pending = null;
    button.hidden = true;
    if (help.open) help.close();
  });
  button.addEventListener('click', async () => {
    const offer = pending;
    if (offer) {
      pending = null;
      try {
        await offer.prompt();
        return;
      } catch {
        // Embedded browsers can reject a native installation request.
      }
    }
    help.showModal();
  });
})();
