const imageLimit = 5 * 1024 * 1024;
const videoLimit = 80 * 1024 * 1024;
const imagePattern = /\.(?:jpe?g|png|webp)$/i;
const videoPattern = /\.(?:mp4|webm)$/i;

export function renderTheoryMedia(media, node, framed = false) {
  if (!media) return null;
  const figure = node('figure', null, 'cv-theory-media');
  const asset = node(media.video ? 'video' : 'img');
  const error = node('p', null, 'cv-theory-media-error');
  error.setAttribute('role', 'status');
  error.hidden = true;
  if (media.video) {
    asset.controls = true;
    asset.playsInline = true;
    asset.preload = 'metadata';
    asset.setAttribute('aria-label', media.caption || 'Видео к объяснению');
  } else {
    asset.alt = media.alt || '';
    asset.decoding = 'async';
  }
  asset.addEventListener('error', () => {
    asset.hidden = true;
    error.textContent = media.video ? 'Видео не удалось открыть. Попробуйте MP4 с кодеком H.264 или WebM.' : 'Изображение не удалось открыть.';
    error.hidden = false;
  });
  asset.src = media.url;
  const frame = framed ? node('div', null, 'cv-theory-gallery-frame') : figure;
  frame.append(asset, error);
  if (framed) figure.append(frame);
  if (media.caption) figure.append(node('figcaption', media.caption));
  return figure;
}

export function renderTheoryGallery(items, node) {
  if (!items.length) return null;
  if (items.length === 1) return renderTheoryMedia(items[0], node);
  const gallery = node('section', null, 'cv-theory-gallery');
  gallery.setAttribute('aria-label', 'Изображения к объяснению');
  gallery.setAttribute('aria-roledescription', 'карусель');

  const slide = node('div', null, 'cv-theory-gallery-slide');
  const indicators = node('div', null, 'cv-theory-gallery-indicators');
  indicators.setAttribute('aria-hidden', 'true');
  const dots = items.map(() => node('span'));
  indicators.append(...dots);
  const position = node('span', null, 'cv-theory-gallery-count');
  position.setAttribute('role', 'status');
  position.setAttribute('aria-atomic', 'true');

  const previous = node('button', null, 'cv-theory-gallery-arrow');
  const next = node('button', null, 'cv-theory-gallery-arrow is-next');
  previous.type = next.type = 'button';
  previous.setAttribute('aria-label', 'Предыдущее изображение');
  next.setAttribute('aria-label', 'Следующее изображение');
  const controls = node('div', null, 'cv-theory-gallery-controls');
  const progress = node('div', null, 'cv-theory-gallery-progress');
  progress.append(indicators, position);
  controls.append(previous, progress, next);
  gallery.append(slide, controls);

  let index = 0;
  function show(offset) {
    index = (index + offset + items.length) % items.length;
    slide.replaceChildren(renderTheoryMedia(items[index], node, true));
    dots.forEach((dot, itemIndex) => dot.classList.toggle('is-current', itemIndex === index));
    position.textContent = `${index + 1} из ${items.length}`;
  }

  previous.addEventListener('click', () => show(-1));
  next.addEventListener('click', () => show(1));
  gallery.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    show(event.key === 'ArrowLeft' ? -1 : 1);
  });

  let touchStart;
  slide.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' && event.isPrimary) touchStart = event;
  });
  slide.addEventListener('pointercancel', () => { touchStart = null; });
  slide.addEventListener('pointerup', event => {
    if (event.pointerId !== touchStart?.pointerId) return;
    const dx = event.clientX - touchStart.clientX;
    const dy = event.clientY - touchStart.clientY;
    touchStart = null;
    if (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(dy) * 1.5) show(dx < 0 ? 1 : -1);
  });

  show(0);
  return gallery;
}

export function authorTheoryMedia(items, node) {
  return renderTheoryGallery(items.map(media => ({ ...media, video: videoPattern.test(media.file),
    url: '/api/v1/author/theory-media/' + encodeURIComponent(media.file) })), node);
}

export function editTheoryMedia(courseId, initial, update, { node, action, field, actions, busy }) {
  const items = [...initial];
  const section = node('section', null, 'cs-theory-media');
  const metadata = node('div', null, 'cs-theory-media-fields');
  const feedback = node('p', null, 'cs-theory-media-feedback');
  feedback.setAttribute('role', 'status');
  const input = node('input');
  input.type = 'file';
  input.hidden = true;
  const progress = node('progress');
  progress.max = 100;
  progress.setAttribute('aria-label', 'Загрузка вложения');
  progress.hidden = true;
  let request;
  const choose = action('', () => input.click(), 'plus', 'cs-save-button');
  const cancel = action('Отменить загрузку', () => request?.abort());
  cancel.hidden = true;
  section.append(node('h3', 'Изображения или видео'),
    node('p', 'До 10 изображений JPEG, PNG или WebP по 5 МБ. Можно выбрать одно видео MP4 или WebM до 80 МБ.', 'cs-help'),
    input, actions(choose, cancel), progress, feedback, metadata);

  function sync() { update(items.map(media => ({ ...media }))); }

  function draw(focusIndex) {
    metadata.replaceChildren();
    const hasVideo = videoPattern.test(items[0]?.file);
    input.accept = items.length ? '.jpg,.jpeg,.png,.webp' : '.jpg,.jpeg,.png,.webp,.mp4,.webm';
    choose.querySelector('span').textContent = items.length ? 'Добавить изображение' : 'Выбрать файл';
    choose.disabled = hasVideo || items.length >= 10 || Boolean(request);
    choose.hidden = hasVideo || items.length >= 10;
    items.forEach((media, index) => {
      const video = videoPattern.test(media.file);
      const group = node('fieldset', null, 'cs-theory-media-item');
      group.tabIndex = -1;
      group.append(node('legend', video ? 'Видео' : `Изображение ${index + 1}`));
      const figure = authorTheoryMedia([media], node);
      const caption = field('Подпись к вложению', media.caption, value => {
        media.caption = value;
        sync();
        let label = figure.querySelector('figcaption');
        if (!label && value) { label = node('figcaption'); figure.append(label); }
        if (label) label.textContent = value;
        figure.querySelector('video')?.setAttribute('aria-label', value || 'Видео к объяснению');
      }, { max: 300 });
      group.append(figure, caption);
      if (!video) {
        const alt = field('Описание изображения', media.alt, value => {
          media.alt = value;
          sync();
          figure.querySelector('img').alt = value;
        }, { max: 300 });
        alt.querySelector('input').setAttribute('aria-required', 'true');
        group.append(alt);
      }
      const move = offset => {
        const target = index + offset;
        [items[index], items[target]] = [items[target], items[index]];
        sync();
        draw(target);
        status(`Изображение перемещено на позицию ${target + 1}.`);
      };
      const up = action('Выше', () => move(-1));
      const down = action('Ниже', () => move(1));
      up.disabled = index === 0;
      down.disabled = index === items.length - 1;
      const remove = action('Убрать вложение', () => {
        items.splice(index, 1);
        sync();
        draw(Math.min(index, items.length - 1));
        status('Вложение убрано из черновика.');
      });
      group.append(actions(items.length > 1 ? up : null, items.length > 1 ? down : null, remove));
      metadata.append(group);
    });
    if (focusIndex != null) (metadata.children[focusIndex] || choose).focus();
  }

  function status(message, failed = false) {
    feedback.textContent = message;
    feedback.classList.toggle('cv-theory-media-error', failed);
  }

  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    if (!file || request) return;
    const video = videoPattern.test(file.name);
    if (!video && !imagePattern.test(file.name)) { status('Выберите JPEG, PNG, WebP, MP4 или WebM.', true); return; }
    if (items.length >= 10 || (items.length && (video || videoPattern.test(items[0].file)))) {
      status('Добавьте изображения или оставьте одно видео.', true);
      return;
    }
    if (file.size === 0 || file.size > (video ? videoLimit : imageLimit)) {
      status(video ? 'Выберите непустое видео размером до 80 МБ.' : 'Выберите непустое фото размером до 5 МБ.', true);
      return;
    }
    const payload = new FormData();
    payload.append('file', file);
    const upload = new XMLHttpRequest();
    request = upload;
    busy(true);
    upload.open('POST', `/api/v1/author/courses/${courseId}/theory-media`);
    const token = document.querySelector('#api-antiforgery input[name="__RequestVerificationToken"]')?.value;
    if (token) upload.setRequestHeader('RequestVerificationToken', token);
    choose.disabled = true;
    metadata.inert = true;
    cancel.hidden = false;
    progress.hidden = false;
    progress.removeAttribute('value');
    status('Загружаем ' + file.name + '…');
    upload.upload.addEventListener('progress', e => { if (e.lengthComputable) progress.value = e.loaded / e.total * 100; });
    upload.addEventListener('load', () => {
      let response;
      try { response = JSON.parse(upload.responseText); } catch { /* A transport error may return an empty response. */ }
      if (upload.status !== 200 || !response?.file) {
        status(response?.error ?? 'Не удалось загрузить файл. Выберите его ещё раз.', true);
        return;
      }
      items.push({ file: response.file, caption: '', alt: '' });
      sync();
      status(video ? 'Видео добавлено.' : 'Фото добавлено.');
    });
    upload.addEventListener('error', () => status('Связь прервалась. Попробуйте загрузить файл ещё раз.', true));
    upload.addEventListener('abort', () => status('Загрузка отменена.'));
    upload.addEventListener('loadend', () => {
      request = null;
      busy(false);
      metadata.inert = false;
      draw(items.length - 1);
      cancel.hidden = true;
      progress.hidden = true;
      if (section.isConnected && document.activeElement === document.body) choose.focus();
    });
    upload.send(payload);
  });

  draw();
  return { section, abort: () => request?.abort() };
}
