(() => {
  const panel = document.querySelector('.mcp-connection');
  if (!panel) return;
  const status = panel.querySelector('.mcp-copy-status');
  for (const button of panel.querySelectorAll('[data-copy]')) {
    button.hidden = false;
    button.addEventListener('click', async () => {
      const field = document.getElementById(button.dataset.copy);
      try {
        await navigator.clipboard.writeText(field.value);
        status.textContent = field.type === 'password' ? 'Ключ скопирован.' : 'Адрес скопирован.';
      } catch {
        if (field.type === 'password') field.type = 'text';
        field.select();
        status.textContent = 'Скопируйте выделенный текст вручную.';
      }
    });
  }
  // Also clear a secret when the browser keeps this page in its back/forward cache.
  const key = document.getElementById('mcp-key');
  if (key) window.addEventListener('pagehide', () => {
    key.removeAttribute('value');
    key.value = '';
  });
})();
