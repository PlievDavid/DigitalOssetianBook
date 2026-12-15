// Loaded synchronously before styles: the very first paint uses the saved colours.
(() => {
  const root = document.documentElement;
  const key = 'adam.appearance';
  const palettes = ['green', 'blue', 'terracotta'];
  const modes = ['light', 'dark'];
  let controls;
  const apply = (palette, mode) => {
    root.dataset.palette = palettes.includes(palette) ? palette : 'green';
    root.dataset.mode = modes.includes(mode) ? mode : 'light';
    if (controls) {
      controls.elements.palette.value = root.dataset.palette;
      controls.elements.mode.value = root.dataset.mode;
    }
  };

  function restore() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(key)); }
    catch { /* Blocked storage or invalid data: stay with the default theme. */ }
    apply(saved?.palette, saved?.mode);
  }

  restore();
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) restore();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
  document.addEventListener('DOMContentLoaded', () => {
    controls = document.getElementById('appearance-settings');
    if (!controls) return;
    apply(root.dataset.palette, root.dataset.mode);
    controls.addEventListener('change', () => {
      const { palette, mode } = controls.elements;
      apply(palette.value, mode.value);
      const status = document.getElementById('appearance-status');
      try {
        localStorage.setItem(key, JSON.stringify({ palette: palette.value, mode: mode.value }));
        status.textContent = 'Сохранено в этом браузере.';
      } catch {
        status.textContent = 'Браузер запретил сохранение. Выбор действует до ухода со страницы.';
      }
    });
  });
})();
