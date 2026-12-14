(() => {
  const input = document.getElementById('editor-video');
  const field = document.getElementById('VideoFile');
  const preview = document.getElementById('editor-video-preview');
  const status = document.getElementById('editor-video-status');
  const progress = document.getElementById('editor-video-progress');
  const cancel = document.getElementById('editor-video-cancel');
  const save = input.form.querySelector('button[type="submit"]');
  let request;
  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle('form-error', error);
    if (error) status.scrollIntoView({ block: 'nearest' });
  }
  function failed(text) {
    message(text + (field.value ? ' Прежний ролик остался на месте.' : ''), true);
  }
  cancel.addEventListener('click', () => request?.abort());
  input.form.addEventListener('submit', event => {
    if (request || !field.value || preview.error || (preview.readyState >= 1 && !preview.videoWidth)) {
      event.preventDefault();
      message(request ? 'Подождите, пока видео загрузится.' : 'Выберите видео, которое открывается в браузере.', true);
      input.focus();
    }
  });
  preview.addEventListener('loadedmetadata', () => {
    if (!preview.videoWidth) message('В файле нет изображения. Выберите другую видеозапись.', true);
  });
  preview.addEventListener('error', () => message('Видео не открылось. Попробуйте MP4 с кодеком H.264 или WebM.', true));
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    if (!file || request) return;
    if (!/\.(mp4|webm)$/i.test(file.name) || !file.size || file.size > 80 * 1024 * 1024) {
      failed('Выберите непустое видео MP4 или WebM до 80 МБ.');
      return;
    }
    const body = new FormData();
    body.append('file', file);
    const upload = request = new XMLHttpRequest();
    upload.open('POST', '/api/v1/author/video-puzzles');
    upload.setRequestHeader('RequestVerificationToken', input.form.elements.__RequestVerificationToken.value);
    upload.responseType = 'json';
    input.disabled = save.disabled = true;
    progress.hidden = cancel.hidden = false;
    progress.removeAttribute('value');
    message('Загружаем видео…');
    upload.upload.onprogress = event => {
      if (event.lengthComputable) progress.value = 100 * event.loaded / event.total;
    };
    upload.onload = () => {
      if (upload.status !== 200 || !upload.response?.file) {
        failed(upload.response?.error || 'Не удалось загрузить видео. Попробуйте ещё раз.');
        return;
      }
      field.value = upload.response.file;
      preview.src = '/api/v1/author/theory-media/' + encodeURIComponent(field.value);
      preview.hidden = false;
      message('Видео загружено. Проверьте изображение и звук.');
    };
    upload.onerror = () => failed('Связь прервалась. Попробуйте ещё раз.');
    upload.onabort = () => failed('Загрузка отменена.');
    upload.onloadend = () => {
      request = null;
      input.disabled = save.disabled = false;
      progress.hidden = cancel.hidden = true;
    };
    upload.send(body);
  });
})();
