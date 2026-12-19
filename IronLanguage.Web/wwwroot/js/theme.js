// Loaded synchronously before styles: the very first paint uses the saved colours.
(() => {
  const root = document.documentElement;
  const key = 'adam.appearance';
  const palettes = ['green', 'blue', 'terracotta'];
  const modes = ['light', 'dark'];
  const month = new Date().getMonth();
  const winter = month === 11 || month <= 1;
  let controls;

  function updateArt(image) {
    const scene = `${root.dataset.palette}-${root.dataset.mode}`;
    const path = '/images/home-hero/' + (winter && scene !== 'blue-light' ? 'winter-' : '') + scene;
    image.srcset = `${path}-440.webp 440w, ${path}-880.webp 880w`;
  }

  const apply = (palette, mode) => {
    root.dataset.palette = palettes.includes(palette) ? palette : 'green';
    root.dataset.mode = modes.includes(mode) ? mode : 'light';
    const art = document.querySelector('adam-home-art > img');
    if (art) updateArt(art);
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

  // Start loading as soon as the parser reaches the banner, without
  // speculatively fetching the default picture in a different theme.
  customElements.define('adam-home-art', class extends HTMLElement {
    connectedCallback() {
      this.closest('.home-hero')?.classList.toggle('home-hero-winter', winter);
      if (this.querySelector('img')) return;
      const art = new Image(880, 1173);
      art.className = 'home-hero-art';
      art.alt = '';
      art.fetchPriority = 'high';
      art.decoding = 'async';
      art.sizes = this.dataset.sizes;
      updateArt(art);
      this.prepend(art);
    }
  });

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
