(() => {
  'use strict';
  const ui = window.AdamText;
  if (!ui?.hint) return;
  const tip = document.getElementById('ui-hint');
  const phone = matchMedia('(max-width: 599px)');
  const prompt = document.querySelector('.ui-hint-prompt');
  const keySelector = '[data-ui-key]';
  const action = 'a, button, summary, label, input, select, textarea, [role=button]';
  let described, leaveTimer;

  // A hint belongs to a renderer-supplied key, not to any text that happens
  // to look like it. A player can replace a label with an answer in place.
  function labels(target) {
    const direct = target.closest(keySelector);
    const control = target.closest(action);
    if (!direct && control !== target && !target.closest('svg')) return [];
    const scope = control?.labels?.[0] ?? control;
    const items = direct ? [direct] : scope?.matches(keySelector) ? [scope] :
      [...(scope?.querySelectorAll(keySelector) ?? [])];
    return items.filter(item => {
      const key = item.dataset.uiKey;
      return ui.hint(key) && item.textContent === ui(key) && item.offsetWidth > 1 &&
        !item.closest('[aria-hidden=true], [hidden], [inert]');
    });
  }

  // Reuse the same verified labels and interaction rules as the tooltip.
  // Change a text node only, never the control (focus, events) or its siblings.
  let replacements = [];
  function replaceLabels(items) {
    for (const el of items) {
      const node = el.firstChild;
      if (node?.nodeType !== Node.TEXT_NODE || node.nextSibling) continue;
      const key = el.dataset.uiKey;
      const translation = ui.hint(key);
      const { width, height } = el.getBoundingClientRect();
      const inline = getComputedStyle(el).display === 'inline';
      replacements.push({ el, node, key, translation, lang: el.lang });
      el.style.setProperty('--ui-original-width', width + 'px');
      if (!inline) el.style.setProperty('--ui-original-height', height + 'px');
      el.classList.add(inline ? 'ui-swapped-inline' : 'ui-swapped');
      el.lang = tip.lang;
      node.data = translation;
      if (el.matches('.nav-inner > a, .nav-menu-trigger') && el.scrollWidth > el.clientWidth)
        el.classList.add('ui-swapped-tight');
    }
  }

  function hide() {
    for (const { el, node, key, translation, lang } of replacements) {
      el.classList.remove('ui-swapped', 'ui-swapped-inline', 'ui-swapped-tight');
      el.style.removeProperty('--ui-original-width');
      el.style.removeProperty('--ui-original-height');
      // A player may already have rendered another label or a learner's answer.
      if (el.firstChild !== node || el.dataset.uiKey !== key || node.data !== translation) continue;
      if (lang) el.lang = lang;
      else el.removeAttribute('lang');
      node.data = ui(key);
    }
    replacements = [];
    clearTimeout(leaveTimer);
    tip.hidden = true;
    if (!described) return;
    const remaining = (described.getAttribute('aria-describedby') || '').split(/\s+/)
      .filter(id => id && id !== tip.id);
    if (remaining.length) described.setAttribute('aria-describedby', remaining.join(' '));
    else described.removeAttribute('aria-describedby');
    described = null;
  }

  function show(target) {
    hide();
    if (phone.matches) return;
    const items = labels(target);
    if (!items.length) return;
    const anchor = items[0];
    const container = target.closest('dialog[open]') ?? document.body;
    if (tip.parentNode !== container) container.append(tip);
    if (tip.dataset.inline) return replaceLabels(items);
    // A card can have a title and a description. Translate the hovered label
    // or just its first visible label when the whole control receives focus.
    tip.textContent = ui.hint(anchor.dataset.uiKey);
    const range = document.createRange();
    range.selectNodeContents(anchor);
    const text = range.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    const trigger = anchor.matches('.nav-menu-trigger');
    tip.classList.toggle('is-trigger', trigger);
    const bounds = text.width ? text : rect;
    const center = bounds.left + bounds.width / 2;
    const viewport = document.documentElement.clientWidth;
    // Wrap near the edge before shifting the bubble away from its phrase.
    tip.style.setProperty('--tip-space', (2 * Math.min(center, viewport - center) - 24) + 'px');
    tip.hidden = false;
    const { width, height } = tip.getBoundingClientRect();
    const left = Math.max(12, Math.min(center - width / 2, viewport - width - 12));
    // A desktop menu opens immediately below its trigger. Leave its links free.
    const gap = trigger ? 7 : 10;
    const spaceBelow = innerHeight - rect.bottom;
    const below = trigger ? rect.top < height + gap :
      spaceBelow >= height + gap + 4 || spaceBelow > rect.top;
    tip.classList.toggle('is-below', below);
    tip.style.left = Math.round(left) + 'px';
    const top = below ? rect.bottom + gap : rect.top - height - gap;
    tip.style.top = Math.max(0, Math.min(Math.round(top), innerHeight - height)) + 'px';
    tip.style.setProperty('--tip-x', Math.min(width - 13, Math.max(13, center - left)) + 'px');
    const control = target.closest(action);
    described = control?.control ?? control ?? anchor;
    const ids = described.getAttribute('aria-describedby');
    described.setAttribute('aria-describedby', ids ? ids + ' ' + tip.id : tip.id);
  }

  // Keep the native tab stop for controls, including links containing several
  // translated labels. Only otherwise unreachable, static copy needs its own.
  const staticLabels = [...document.querySelectorAll(keySelector)].filter(item =>
    !item.hasAttribute('tabindex') && !item.closest(action + ', [aria-hidden=true], [role=status], .words-sr'));
  function syncWidth() {
    pick(false);
    for (const item of staticLabels) {
      if (phone.matches) item.removeAttribute('tabindex');
      else item.tabIndex = 0;
    }
    for (const button of document.querySelectorAll('[data-pick-translation]')) {
      button.hidden = phone.matches || !button.closest('details').open;
    }
  }
  syncWidth();
  phone.addEventListener('change', syncWidth);
  document.addEventListener('focusin', event => {
    if (prompt.hidden && event.target.matches(':focus-visible')) show(event.target);
  });
  document.addEventListener('focusout', hide);
  // A dismissed bubble may uncover a different label directly under a stationary
  // cursor. Wait for actual movement instead of reopening it on pointerover.
  let hoverTarget;
  document.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || !prompt.hidden) return;
    if (replacements.length && event.target === hoverTarget) return;
    if (event.target === hoverTarget && !tip.hidden) { clearTimeout(leaveTimer); return; }
    if (event.target.closest(keySelector + ', ' + action)) {
      hoverTarget = event.target;
      return show(event.target);
    }
    // Let the pointer cross the bubble onto another label or control beneath it.
    if (!tip.hidden) {
      const box = tip.getBoundingClientRect();
      if (event.clientX >= box.left && event.clientX <= box.right &&
          event.clientY >= box.top && event.clientY <= box.bottom) {
        clearTimeout(leaveTimer);
        leaveTimer = null;
      } else if (!leaveTimer) leaveTimer = setTimeout(hide, 180);
    }
  });
  document.addEventListener('pointerout', event => {
    if (event.pointerType !== 'mouse') return;
    if (replacements.length) return hide();
    if (tip.hidden) return;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(hide, 180); // Allow moving across the gap onto the hint.
  });
  document.addEventListener('pointerdown', event => {
    if (!tip.contains(event.target)) hide();
  }, true);

  // The next tap is reserved for translation only after an explicit request.
  // Never hijack normal link activation, text selection or the book dictionary.
  function pick(on) {
    hide();
    prompt.hidden = !on;
    document.body.classList.toggle('ui-hint-picking', on);
  }
  for (const button of document.querySelectorAll('[data-pick-translation]')) {
    const menu = button.closest('details');
    menu.addEventListener('toggle', () => {
      if (menu.open) button.hidden = phone.matches || ![...document.querySelectorAll(keySelector)].some(el => labels(el).length);
    });
    button.addEventListener('click', () => {
      menu.open = false;
      pick(true);
      prompt.querySelector('button').focus({ preventScroll: true });
    });
  }
  document.addEventListener('click', event => {
    if (phone.matches) return;
    const target = event.target;
    if (replacements.length) hide();
    if (!prompt.hidden) {
      pick(false);
      if (prompt.contains(target) || labels(target).length) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!prompt.contains(target)) show(target);
      }
    } else if (event.pointerType === 'touch' && !target.closest(action)) show(target);
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || (tip.hidden && prompt.hidden && !replacements.length)) return;
    event.preventDefault();
    event.stopPropagation();
    pick(false);
  }, true);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
  window.addEventListener('pagehide', () => pick(false));
})();
