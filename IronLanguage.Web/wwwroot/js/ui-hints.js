(() => {
  'use strict';
  const ui = window.AdamText;
  if (!ui?.hint) return;
  const tip = document.getElementById('ui-hint');
  const phone = matchMedia('(max-width: 599px)');
  const prompt = document.querySelector('.ui-hint-prompt');
  const keySelector = '[data-ui-key]';
  const action = 'a, button, summary, label, input, select, textarea, [role=button]';
  let described, leaveTimer, hoverTarget, inlineHoverArea;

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

  function cancelHide() {
    clearTimeout(leaveTimer);
    leaveTimer = undefined;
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
    cancelHide();
    hoverTarget = null;
    inlineHoverArea = null;
    tip.hidden = true;
    if (!described) return;
    const remaining = (described.getAttribute('aria-describedby') || '').split(/\s+/)
      .filter(id => id && id !== tip.id);
    if (remaining.length) described.setAttribute('aria-describedby', remaining.join(' '));
    else described.removeAttribute('aria-describedby');
    described = null;
  }

  // ui-text is often on a full-width heading or a flex link. Its element
  // box can be hundreds of pixels wider than the caption itself.
  function position(anchor, control) {
    const range = document.createRange();
    range.selectNodeContents(anchor);
    const text = range.getBoundingClientRect();
    const center = text.left + text.width / 2;
    const nav = document.querySelector('.mobile-bottom-nav')?.getBoundingClientRect();
    const inBar = anchor.closest('.mobile-bottom-nav');
    const inMenu = anchor.closest('.nav-menu');
    const menuLink = anchor.matches('.nav-menu-panel a');
    // Keep the arrow below a padded button, not on its background. A heading
    // inside a whole clickable card still belongs to the heading, not the card.
    const isButton = control?.matches('button, summary, .theme-button');
    const nested = control && anchor !== control && !isButton;
    let box = control ? text : anchor.getBoundingClientRect();
    if (inBar) box = nav;
    else if (control && !inMenu && !nested) box = control.getBoundingClientRect();
    tip.classList.toggle('is-inline', menuLink || !!nested);
    const view = window.visualViewport;
    const x = view?.offsetLeft ?? 0, y = view?.offsetTop ?? 0;
    const right = Math.min(document.documentElement.clientWidth, x + (view?.width ?? innerWidth));
    const bottom = Math.min(y + (view?.height ?? innerHeight), nav?.height && !inBar ? nav.top : innerHeight);
    const margin = 12, gap = inMenu ? 1 : 8;
    tip.style.maxWidth = Math.min(320, right - x - margin * 2) + 'px';
    const { width, height } = tip.getBoundingClientRect();
    const start = center - width / 2;
    const aligned = menuLink ? Math.max(anchor.getBoundingClientRect().left, start) : start;
    const left = Math.max(x + margin, Math.min(aligned, right - width - margin));
    const under = bottom - box.bottom - gap;
    const above = box.top - y - gap;
    const flip = under < height && above > under;
    const top = flip ? box.top - gap - height : box.bottom + gap;
    tip.classList.toggle('is-above', flip);
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.max(y, Math.min(Math.round(top), bottom - height)) + 'px';
    tip.style.setProperty('--tip-x', Math.min(width - 13, Math.max(13, center - left)) + 'px');
    return text;
  }

  function show(target, hover = false) {
    hide();
    if (phone.matches) return;
    const items = labels(target);
    // On a card, hover translates the chosen line. Do not combine unrelated
    // captions when the pointer crosses the space between them.
    if (!items.length || (hover && items.length > 1)) return;
    const anchor = items[0];
    const control = target.closest(action);
    // Keep a dropdown open while the pointer crosses its translation.
    const container = anchor.closest('dialog[open], .nav-menu') ?? document.body;
    if (tip.parentNode !== container) container.append(tip);
    if (tip.dataset.inline) return replaceLabels([anchor]);
    tip.textContent = ui.hint(anchor.dataset.uiKey);
    tip.hidden = false;
    const caption = position(anchor, control);
    if (hover && tip.classList.contains('is-inline')) {
      // The inline bubble is pointer-transparent so links underneath still
      // work. Keep its visual area and the gap from the caption hoverable.
      const bubble = tip.getBoundingClientRect();
      inlineHoverArea = {
        left: bubble.left, right: bubble.right,
        top: Math.min(bubble.top, caption.bottom),
        bottom: Math.max(bubble.bottom, caption.top)
      };
    }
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
  document.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || !prompt.hidden) return;
    if (phone.matches || (replacements.length && event.target === hoverTarget)) return;
    const area = inlineHoverArea;
    if (tip.contains(event.target) || (area &&
        event.clientX >= area.left && event.clientX <= area.right &&
        event.clientY >= area.top && event.clientY <= area.bottom)) {
      cancelHide();
      return;
    }
    if (event.target === hoverTarget && !tip.hidden) { cancelHide(); return; }
    if (event.target.closest(keySelector + ', ' + action)) {
      show(event.target, true);
      hoverTarget = event.target;
    } else if (!tip.hidden && area) {
      // Leaving a transparent bubble need not cause a DOM pointerout.
      scheduleHide();
    }
  });
  function scheduleHide() {
    leaveTimer ??= setTimeout(hide, 180);
  }
  document.addEventListener('pointerout', event => {
    if (event.pointerType !== 'mouse') return;
    if (replacements.length) return hide();
    if (tip.hidden) return;
    scheduleHide(); // Allow moving across the gap onto the hint.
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
  window.visualViewport?.addEventListener('resize', hide);
  window.visualViewport?.addEventListener('scroll', hide);
  window.addEventListener('pagehide', () => pick(false));
})();
