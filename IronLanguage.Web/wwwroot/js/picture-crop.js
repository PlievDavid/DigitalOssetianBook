(() => {
  const byId = id => document.getElementById('picture-' + id);
  const input = byId('image');
  const preview = byId('image-preview');
  const open = byId('crop-open');
  const dialog = byId('crop-dialog');
  const canvas = byId('crop-canvas');
  const context = canvas.getContext('2d');
  const status = byId('crop-status');
  const ratio = byId('crop-ratio');
  const zoom = byId('crop-zoom');
  const x = byId('crop-x');
  const y = byId('crop-y');
  const apply = byId('crop-apply');
  let source = null;
  let sourceUrl = null;
  let originalFile = input.files[0];
  let originalPath = preview.getAttribute('src');
  let applying = false;
  let drag = null;

  const updateAvailability = () => { open.hidden = !originalFile && !originalPath; };
  input.addEventListener('change', () => {
    if (!applying) originalFile = input.files[0];
    updateAvailability();
  });
  updateAvailability();

  const crop = () => {
    const width = source.naturalWidth;
    const height = source.naturalHeight;
    const aspect = ratio.value === 'original' ? width / height : Number(ratio.value);
    const cropWidth = Math.max(1, Math.round(Math.min(width, height * aspect) / Number(zoom.value)));
    const cropHeight = Math.max(1, Math.round(Math.min(height, width / aspect) / Number(zoom.value)));
    return {
      left: Math.round((width - cropWidth) * Number(x.value)),
      top: Math.round((height - cropHeight) * Number(y.value)),
      width: cropWidth,
      height: cropHeight
    };
  };

  const scale = () => Math.min(canvas.width / source.naturalWidth, canvas.height / source.naturalHeight);
  const draw = () => {
    if (!source) return;
    const factor = scale();
    const width = source.naturalWidth * factor;
    const height = source.naturalHeight * factor;
    const left = (canvas.width - width) / 2;
    const top = (canvas.height - height) / 2;
    const frame = crop();
    const frameLeft = left + frame.left * factor;
    const frameTop = top + frame.top * factor;
    const frameWidth = frame.width * factor;
    const frameHeight = frame.height * factor;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, left, top, width, height);
    context.fillStyle = 'rgba(17, 27, 23, .58)';
    context.beginPath();
    context.rect(left, top, width, height);
    context.rect(frameLeft, frameTop, frameWidth, frameHeight);
    context.fill('evenodd');
    context.lineWidth = 2;
    context.strokeStyle = '#fff';
    context.strokeRect(frameLeft, frameTop, frameWidth, frameHeight);
    x.disabled = frame.width === source.naturalWidth;
    y.disabled = frame.height === source.naturalHeight;
    status.textContent = frame.width + ' × ' + frame.height + ' пикселей';
  };

  const reset = () => {
    ratio.value = 'original';
    zoom.value = '1';
    x.value = '0.5';
    y.value = '0.5';
    draw();
  };

  open.addEventListener('click', async () => {
    const image = new Image();
    sourceUrl = originalFile ? URL.createObjectURL(originalFile) : null;
    image.src = sourceUrl || originalPath;
    apply.disabled = true;
    status.textContent = 'Открываем картинку…';
    dialog.showModal();
    try {
      await image.decode();
      if (!dialog.open || image.src !== (sourceUrl || new URL(originalPath, location.href).href)) return;
      source = image;
      reset();
      apply.disabled = false;
    } catch {
      if (dialog.open) status.textContent = 'Не удалось открыть картинку. Выберите другой файл.';
    }
  });
  dialog.addEventListener('close', () => {
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    sourceUrl = null;
    source = null;
    drag = null;
    context.clearRect(0, 0, canvas.width, canvas.height);
  });
  byId('crop-close').addEventListener('click', () => dialog.close());
  byId('crop-reset').addEventListener('click', reset);
  [ratio, zoom, x, y].forEach(control => control.addEventListener('input', draw));

  canvas.addEventListener('pointerdown', event => {
    if (!source || !event.isPrimary) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, y: event.clientY, left: Number(x.value), top: Number(y.value) };
  });
  canvas.addEventListener('pointermove', event => {
    if (!source || !drag || !canvas.hasPointerCapture(event.pointerId)) return;
    const frame = crop();
    const bounds = canvas.getBoundingClientRect();
    const factor = scale() * bounds.width / canvas.width;
    if (!x.disabled) x.value = drag.left + (event.clientX - drag.x) / (factor * (source.naturalWidth - frame.width));
    if (!y.disabled) y.value = drag.top + (event.clientY - drag.y) / (factor * (source.naturalHeight - frame.height));
    draw();
  });
  canvas.addEventListener('lostpointercapture', () => { drag = null; });

  apply.addEventListener('click', () => {
    const frame = crop();
    const image = source;
    const output = document.createElement('canvas');
    const reduction = Math.min(1, 1600 / Math.max(frame.width, frame.height));
    output.width = Math.max(1, Math.round(frame.width * reduction));
    output.height = Math.max(1, Math.round(frame.height * reduction));
    output.getContext('2d').drawImage(image, frame.left, frame.top, frame.width, frame.height, 0, 0, output.width, output.height);
    apply.disabled = true;
    try {
      output.toBlob(blob => {
        if (source !== image || !dialog.open) return;
        if (!blob || blob.size > 5 * 1024 * 1024) {
          status.textContent = 'Не удалось сохранить фрагмент. Попробуйте выделить меньшую область.';
          apply.disabled = false;
          return;
        }
        const name = originalFile?.name.replace(/\.[^.]+$/, '') || 'картинка';
        const extension = blob.type === 'image/webp' ? 'webp' : 'png';
        const transfer = new DataTransfer();
        transfer.items.add(new File([blob], name + '-обрезка.' + extension, { type: blob.type }));
        input.files = transfer.files;
        applying = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        applying = false;
        dialog.close();
      }, 'image/webp', 0.94);
    } catch {
      status.textContent = 'Не удалось сохранить обрезку. Загрузите исходную картинку в редактор.';
      apply.disabled = false;
    }
  });
})();
