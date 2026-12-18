(() => {
    // На сенсорном экране :active может сработать только в момент отпускания.
    const controls = 'a[href], button, summary, select, input, label, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="radio"], [role="switch"], [role="option"], [data-admin-linked-row]';
    let pressed;
    function release() {
        pressed?.removeAttribute('data-touch-pressed');
        pressed = null;
    }
    const options = { capture: true, passive: true };
    document.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch' || !event.isPrimary) return;
        release();
        const target = event.target.closest(controls);
        if (!target || target.matches('[aria-disabled="true"], .menu-backdrop')) return;
        const field = target instanceof HTMLLabelElement ? target.control : target;
        if (!field || field.matches(':disabled')) return;
        if (field instanceof HTMLInputElement && !['button', 'submit', 'reset', 'image', 'checkbox', 'radio', 'file'].includes(field.type)) return;
        if (field.matches('textarea, [contenteditable="true"]')) return;
        pressed = target;
        pressed.setAttribute('data-touch-pressed', '');
    }, options);

    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        document.addEventListener(type, event => {
            if (event.pointerType === 'touch' && event.isPrimary) release();
        }, options);
    }
    window.addEventListener('blur', release);
    window.addEventListener('pagehide', release);
})();
