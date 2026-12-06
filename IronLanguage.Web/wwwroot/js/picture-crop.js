(() => {
  const byId = id => document.getElementById('picture-' + id);
  const dialog = byId('crop-dialog');
  if (!dialog) return;
  const input = document.getElementById(dialog.dataset.inputId);
  const open = byId('crop-open');
  const stage = byId('crop-stage');
  const image = byId('crop-source');
  const frame = byId('crop-frame');
  const status = byId('crop-status');
  const apply = byId('crop-apply');
  const reset = byId('crop-reset');
  const originalPath = document.getElementById(dialog.dataset.previewId).getAttribute('src');
  let originalFile = input.files[0];
  let sourceUrl = null;
  let session = 0;
  let bounds = null;
  let appliedFrame = null;
  let updatingFile = false;
  let drag = null;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const updateAvailability = () => { open.hidden = !originalFile && !originalPath; };
  input.addEventListener('change', () => {
    if (!updatingFile) {
      originalFile = input.files[0];
      appliedFrame = null;
    }
    updateAvailability();
  });
  updateAvailability();

  function draw() {
    const { naturalWidth: width, naturalHeight: height } = image;
    Object.assign(frame.style, {
      left: (100 * bounds.left / width) + '%',
      top: (100 * bounds.top / height) + '%',
      width: (100 * (bounds.right - bounds.left) / width) + '%',
      height: (100 * (bounds.bottom - bounds.top) / height) + '%'
    });
    status.textContent = (bounds.right - bounds.left) + ' × ' + (bounds.bottom - bounds.top) + ' пикселей';
  }

  function fullFrame() {
    return { left: 0, top: 0, right: image.naturalWidth, bottom: image.naturalHeight };
  }

  function adjust(from, edge, dx, dy) {
    const { naturalWidth: width, naturalHeight: height } = image;
    const minWidth = Math.min(16, width);
    const minHeight = Math.min(16, height);
    const next = { ...from };
    dx = Math.round(dx);
    dy = Math.round(dy);
    if (edge) {
      if (edge.includes('w')) next.left = clamp(from.left + dx, 0, from.right - minWidth);
      if (edge.includes('e')) next.right = clamp(from.right + dx, from.left + minWidth, width);
      if (edge.includes('n')) next.top = clamp(from.top + dy, 0, from.bottom - minHeight);
      if (edge.includes('s')) next.bottom = clamp(from.bottom + dy, from.top + minHeight, height);
    } else {
      const moveX = clamp(dx, -from.left, width - from.right);
      const moveY = clamp(dy, -from.top, height - from.bottom);
      next.left += moveX;
      next.right += moveX;
      next.top += moveY;
      next.bottom += moveY;
    }
    bounds = next;
    draw();
  }

  open.addEventListener('click', async () => {
    const request = ++session;
    sourceUrl = originalFile ? URL.createObjectURL(originalFile) : null;
    image.src = sourceUrl || originalPath;
    stage.hidden = true;
    apply.disabled = reset.disabled = true;
    status.textContent = 'Открываем картинку…';
    dialog.showModal();
    try {
      await image.decode();
      if (request !== session || !dialog.open) return;
      stage.style.maxWidth = (52 * image.naturalWidth / image.naturalHeight) + 'dvh';
      bounds = appliedFrame ? { ...appliedFrame } : fullFrame();
      stage.hidden = false;
      apply.disabled = reset.disabled = false;
      draw();
    } catch {
      if (request === session && dialog.open)
        status.textContent = 'Не удалось открыть картинку. Выберите другой файл.';
    }
  });
  dialog.addEventListener('close', () => {
    session++;
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    sourceUrl = null;
    image.removeAttribute('src');
    bounds = drag = null;
  });
  byId('crop-close').addEventListener('click', () => dialog.close());
  reset.addEventListener('click', () => {
    bounds = fullFrame();
    draw();
    frame.focus();
  });

  frame.addEventListener('pointerdown', event => {
    if (!bounds || drag || event.button !== 0) return;
    frame.focus({ preventScroll: true });
    frame.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      edge: event.target.dataset.edge || '', bounds: { ...bounds }
    };
  });
  frame.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const rect = stage.getBoundingClientRect();
    adjust(drag.bounds, drag.edge, (event.clientX - drag.x) * image.naturalWidth / rect.width,
      (event.clientY - drag.y) * image.naturalHeight / rect.height);
  });
  frame.addEventListener('lostpointercapture', () => { drag = null; });
  frame.addEventListener('keydown', event => {
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!direction || !bounds) return;
    event.preventDefault();
    const [dx, dy] = direction;
    const step = Math.max(1, Math.round(Math.min(image.naturalWidth, image.naturalHeight) / 50));
    adjust(bounds, event.shiftKey ? (dx ? 'e' : 's') : '', dx * step, dy * step);
  });

  apply.addEventListener('click', () => {
    if (!bounds) return;
    const request = session;
    const crop = { ...bounds };
    const fail = message => { status.textContent = message; apply.disabled = false; };
    apply.disabled = true;
    try {
      const output = document.createElement('canvas');
      output.width = crop.right - crop.left;
      output.height = crop.bottom - crop.top;
      output.getContext('2d').drawImage(image, crop.left, crop.top, output.width, output.height, 0, 0, output.width, output.height);
      output.toBlob(blob => {
        if (request !== session || !dialog.open) return;
        if (!blob || blob.size > 5_000_000) {
          fail('Фрагмент не удалось сохранить в пределах 5 МБ. Выберите меньшую область.');
          return;
        }
        const name = originalFile?.name.replace(/\.[^.]+$/, '') || 'картинка';
        const extension = blob.type === 'image/webp' ? 'webp' : 'png';
        const transfer = new DataTransfer();
        transfer.items.add(new File([blob], name + '-обрезка.' + extension, { type: blob.type }));
        input.files = transfer.files;
        appliedFrame = crop;
        updatingFile = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        updatingFile = false;
        dialog.close();
      }, 'image/webp', 0.94);
    } catch {
      fail('Не удалось сохранить обрезку. Попробуйте выделить меньшую область.');
    }
  });
})();
