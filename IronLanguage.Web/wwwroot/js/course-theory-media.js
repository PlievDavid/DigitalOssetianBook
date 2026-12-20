import { cropCoursePhoto } from './course-cover-crop.js';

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
    figure.dataset.alignment = media.alignment || 'left';
    asset.alt = media.alt?.trim() || (media.caption?.trim() ? '' : media.defaultAlt || 'Изображение к объяснению');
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

export function renderTheoryGallery(items, node, label = 'Изображения к объяснению') {
  if (!items.length) return null;
  if (items.length === 1) return renderTheoryMedia(items[0], node);
  const gallery = node('section', null, 'cv-theory-gallery');
  gallery.setAttribute('aria-label', label);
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

export function illustrationGallery(items, node, base) {
  if (!items?.length) return null;
  return renderTheoryGallery(items.map(media => ({ ...media, defaultAlt: 'Иллюстрация к заданию', url: base + encodeURIComponent(media.file) })),
    node, 'Иллюстрации к заданию');
}

function helpersWithDefaults(helpers) {
  const node = (tag, text, cls) => {
    const element = document.createElement(tag);
    if (text != null && text !== '') element.textContent = text;
    if (cls) element.className = cls;
    return element;
  };
  const iconPaths = {
    plus: 'M12 5v14M5 12h14', up: 'M12 19V5m-6 6 6-6 6 6', down: 'M12 5v14m-6-6 6 6 6-6',
    close: 'M6 6l12 12M18 6 6 18', dots: 'M5 12h.01M12 12h.01M19 12h.01'
  };
  const icon = name => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', iconPaths[name] || iconPaths.dots);
    svg.append(path);
    return svg;
  };
  const button = (text, handler, cls = '') => {
    const element = node('button', text, cls);
    element.type = 'button';
    if (handler) element.addEventListener('click', handler);
    return element;
  };
  const action = (label, handler, glyph, cls = 'cs-action') => {
    const element = button('', handler, cls);
    if (glyph) element.append(icon(glyph));
    element.append(node('span', label));
    return element;
  };
  const iconButton = (label, handler, glyph = 'dots') => {
    const element = button('', handler, 'cs-icon');
    element.setAttribute('aria-label', label);
    element.title = label;
    element.append(icon(glyph));
    return element;
  };
  const actions = (...items) => {
    const wrapper = node('div', null, 'cv-actions');
    wrapper.append(...items.filter(Boolean));
    return wrapper;
  };
  const field = (label, value, oninput, options = {}) => {
    const wrapper = node('label', null, 'cv-field');
    wrapper.append(node('span', label));
    const input = document.createElement(options.multiline ? 'textarea' : options.values ? 'select' : 'input');
    input.setAttribute('aria-label', label);
    if (!options.values) input.spellcheck = false;
    if (options.values) options.values.forEach(option => {
      const item = node('option', option.label ?? option);
      item.value = option.value ?? option;
      input.append(item);
    });
    input.value = value ?? '';
    if (options.max) input.maxLength = options.max;
    input.addEventListener(options.values ? 'change' : 'input', () => oninput(input.value));
    wrapper.append(input);
    return wrapper;
  };
  return { node, action, iconButton, field, actions, busy: () => {}, ...helpers };
}

function mediaEditor(options) {
  const {
    initial, uploadUrl, previewUrl, allowVideo = false, limit = 10, heading, help,
    defaultAlignment = 'left', update, busy: busyCallback,
    addedImageText = allowVideo ? 'Фото добавлено.' : 'Изображение добавлено.',
    removedText = allowVideo ? 'Вложение убрано из черновика.' : 'Изображение убрано.',
    removeLabel = allowVideo ? 'Убрать вложение' : 'Убрать изображение',
    imageNoun = allowVideo ? 'фото' : 'изображение'
  } = options;
  const helpers = helpersWithDefaults(options.helpers);
  const { node, action, iconButton, field, actions } = helpers;
  const busy = busyCallback ?? helpers.busy;
  const items = initial.map(item => ({ ...item }));
  const section = node('section', null, 'cs-theory-media');
  const cropEditor = node('div', null, 'cs-crop-editor');
  const metadata = node('div', null, 'cs-theory-media-fields');
  const feedback = node('p', null, 'cs-theory-media-feedback');
  feedback.setAttribute('role', 'status');
  const input = node('input');
  input.type = 'file';
  input.hidden = true;
  const progress = node('progress');
  progress.max = 100;
  progress.setAttribute('aria-label', 'Загрузка изображения');
  progress.hidden = true;
  let request, cropping;
  const choose = action('', () => input.click(), 'plus', 'cs-save-button');
  const cancel = action('Отменить загрузку', () => request?.abort());
  cancel.hidden = true;
  section.append(node('h3', heading), node('p', help, 'cs-help'),
    input, actions(choose, cancel), cropEditor, progress, feedback, metadata);

  function sync() { update(items.map(media => ({ ...media }))); }

  function draw(focusIndex) {
    metadata.replaceChildren();
    const hasVideo = allowVideo && videoPattern.test(items[0]?.file);
    input.accept = allowVideo && !items.length ? '.jpg,.jpeg,.png,.webp,.mp4,.webm' : '.jpg,.jpeg,.png,.webp';
    choose.querySelector('span').textContent = items.length ? 'Добавить изображение' : allowVideo ? 'Выбрать файл' : 'Выбрать изображение';
    choose.disabled = hasVideo || items.length >= limit || Boolean(request);
    choose.hidden = hasVideo || items.length >= limit;
    items.forEach((media, index) => {
      const video = allowVideo && videoPattern.test(media.file);
      const group = node('div', null, 'cs-theory-media-item');
      const name = video ? 'Видео' : 'Изображение ' + (index + 1);
      group.tabIndex = -1;
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', name);
      const figure = renderTheoryMedia({ ...media, video, defaultAlt: allowVideo ? null : 'Иллюстрация к заданию', caption: '', url: previewUrl(media.file) }, node);
      const fields = node('div', null, 'cs-theory-media-item-fields');
      const caption = field('Подпись (необязательно)', media.caption, value => {
        media.caption = value;
        sync();
      }, { max: 300 });
      fields.append(caption);
      if (!video) {
        const alignment = field('Положение изображения', media.alignment || defaultAlignment, value => {
          media.alignment = value;
          sync();
          figure.dataset.alignment = value;
        }, { values: [{ value: 'left', label: 'Слева' }, { value: 'center', label: 'По центру' }, { value: 'right', label: 'Справа' }] });
        const alt = field('Описание изображения', media.alt, value => {
          media.alt = value;
          sync();
          const image = figure.querySelector('img');
          if (image) image.alt = value;
        }, { max: 300 });
        fields.append(alignment, alt, node('p', 'Необязательно. Кратко опишите, что на изображении — это поможет тем, кто пользуется озвучиванием страницы.', 'cs-help'));
      }
      group.append(figure, node('strong', name, 'cs-theory-media-name'), fields);
      const move = offset => {
        const target = index + offset;
        [items[index], items[target]] = [items[target], items[index]];
        sync();
        draw(target);
        status(`Изображение перемещено на позицию ${target + 1}.`);
      };
      const up = iconButton('Выше', () => move(-1), 'up');
      const down = iconButton('Ниже', () => move(1), 'down');
      up.disabled = index === 0;
      down.disabled = index === items.length - 1;
      const crop = video ? null : action(allowVideo ? 'Обрезать изображение' : 'Обрезать', () => editCrop(index));
      if (crop) crop.setAttribute('aria-label', 'Обрезать изображение');
      const remove = iconButton(removeLabel, () => {
        items.splice(index, 1);
        sync();
        draw(Math.min(index, items.length - 1));
        status(removedText);
      }, 'close');
      group.append(actions(items.length > 1 ? up : null, items.length > 1 ? down : null, crop, remove));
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
    if (!file || request || cropping) return;
    const video = allowVideo && videoPattern.test(file.name);
    if (!video && !imagePattern.test(file.name)) {
      status(allowVideo ? 'Выберите JPEG, PNG, WebP, MP4 или WebM.' : 'Выберите JPEG, PNG или WebP.', true);
      return;
    }
    if (items.length >= limit || (items.length && video)) {
      status(allowVideo ? 'Добавьте изображения или оставьте одно видео.' : 'Добавьте не больше ' + limit + ' изображений.', true);
      return;
    }
    if (file.size === 0 || file.size > (video ? videoLimit : imageLimit)) {
      status(video ? 'Выберите непустое видео размером до 80 МБ.' : 'Выберите непустое ' + imageNoun + ' размером до 5 МБ.', true);
      return;
    }
    uploadFile(file, video);
  });

  async function editCrop(index) {
    const media = items[index];
    if (!media || cropping || request || (allowVideo && videoPattern.test(media.file))) return;
    const controller = new AbortController();
    cropping = controller;
    setBusy(true);
    try {
      status('Открываем изображение…');
      const response = await fetch(previewUrl(media.file), { signal: controller.signal });
      if (!response.ok) throw new Error('Не удалось открыть изображение для обрезки.');
      const image = await response.blob();
      if (controller.signal.aborted) return;
      status('');
      const result = await cropCoursePhoto(image, cropEditor, controller.signal);
      if (result && !controller.signal.aborted) {
        uploadFile(new File([result], 'Кадр.jpg', { type: result.type }), false, index, true);
      }
    } catch (error) {
      if (!controller.signal.aborted) status(error.message, true);
    } finally {
      cropping = null;
      if (!request) {
        setBusy(false);
        if (section.isConnected) choose.focus();
      }
    }
  }

  function setBusy(value) {
    busy(value);
    choose.disabled = value;
    metadata.inert = value;
  }

  function uploadFile(file, video, targetIndex = null, cropped = false) {
    const payload = new FormData();
    payload.append('file', file);
    const upload = new XMLHttpRequest();
    request = upload;
    setBusy(true);
    upload.open('POST', uploadUrl);
    const token = document.querySelector('#api-antiforgery input[name="__RequestVerificationToken"]')?.value;
    if (token) upload.setRequestHeader('RequestVerificationToken', token);
    cancel.hidden = false;
    progress.setAttribute('aria-label', video ? 'Загрузка видео' : 'Загрузка изображения');
    progress.hidden = false;
    progress.removeAttribute('value');
    status('Загружаем ' + file.name + '…');
    upload.upload.addEventListener('progress', event => { if (event.lengthComputable) progress.value = event.loaded / event.total * 100; });
    upload.addEventListener('load', () => {
      let response;
      try { response = JSON.parse(upload.responseText); } catch { /* Транспортная ошибка может вернуть пустой ответ. */ }
      if (upload.status !== 200 || !response?.file) {
        status(response?.error ?? 'Не удалось загрузить файл. Выберите его ещё раз.', true);
        return;
      }
      if (targetIndex == null) {
        items.push({ file: response.file, caption: '', alt: '', alignment: defaultAlignment });
        sync();
        status(video ? 'Видео добавлено.' : addedImageText);
      } else {
        const media = items[targetIndex] ?? {};
        items[targetIndex] = { file: response.file, caption: media.caption ?? '', alt: cropped ? media.alt ?? '' : '',
          alignment: video ? null : media.alignment ?? defaultAlignment };
        sync();
        status(cropped ? 'Кадр применён.' : video ? 'Видео добавлено.' : addedImageText);
      }
    });
    upload.addEventListener('error', () => status('Связь прервалась. Попробуйте загрузить файл ещё раз.', true));
    upload.addEventListener('abort', () => status('Загрузка отменена.'));
    upload.addEventListener('loadend', () => {
      request = null;
      setBusy(false);
      cancel.hidden = true;
      progress.hidden = true;
      draw(targetIndex ?? items.length - 1);
      if (section.isConnected && document.activeElement === document.body) choose.focus();
    });
    upload.send(payload);
  }

  draw();
  return { section, abort: () => { cropping?.abort(); request?.abort(); } };
}

export function editTheoryMedia(courseId, initial, update, helpers) {
  return mediaEditor({
    initial, update, helpers, allowVideo: true, limit: 10,
    uploadUrl: `/api/v1/author/courses/${courseId}/theory-media`,
    previewUrl: file => '/api/v1/author/theory-media/' + encodeURIComponent(file),
    heading: 'Изображения или видео',
    help: 'До 10 изображений по 5 МБ или одно видео до 80 МБ. Для публикации блока нужен текст или вложение.',
    defaultAlignment: null
  });
}

export function editExerciseMedia(initial, update, busy = () => {}) {
  return mediaEditor({
    initial, update, busy, allowVideo: false, limit: 10,
    uploadUrl: '/editor/illustration-media',
    previewUrl: file => '/api/v1/author/theory-media/' + encodeURIComponent(file),
    heading: 'Изображения',
    help: 'До 10 изображений по 5 МБ. Показываются перед выполнением и не влияют на проверку ответа.',
    defaultAlignment: 'left'
  });
}
