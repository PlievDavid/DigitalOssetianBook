window.AdamAuthenticated = document.body.dataset.authenticated === 'true';
window.AdamApi = async (path, options = {}) => {
  const token = document.querySelector('#api-antiforgery input[name="__RequestVerificationToken"]')?.value;
  const response = await fetch(`/api/v1${path}`, {
    credentials: "same-origin",
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(token ? { RequestVerificationToken: token } : {}), ...options.headers }
  });
  if (response.status === 401) throw Object.assign(new Error("Войдите в аккаунт, чтобы сохранить результат."), { status: 401 });
  if (!response.ok) {
    let detail = "Не удалось выполнить действие.";
    try { detail = (await response.json()).error || detail; } catch { /* empty response */ }
    throw Object.assign(new Error(detail), { status: response.status });
  }
  if (options.method === 'POST' && /^\/vocabulary\/(dictionary\/)?[0-9a-f-]+$/i.test(path)) {
    document.dispatchEvent(new CustomEvent('adam-word-saved', { detail: path }));
  }
  const body = await response.text();
  return body.trim() ? JSON.parse(body) : null;
};

window.AdamSavedWordButton = (button, path) => {
  if (!AdamAuthenticated) return;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Проверяем…';
  const saved = () => { button.textContent = 'Сохранено'; button.disabled = true; };
  const onSaved = event => {
    if (!button.isConnected) { document.removeEventListener('adam-word-saved', onSaved); return; }
    if (event.detail === path) saved();
  };
  document.addEventListener('adam-word-saved', onSaved);
  AdamApi('/vocabulary/saved-ids').then(ids => {
    const dictionary = path.includes('/dictionary/');
    const id = path.split('/').pop();
    if ((dictionary ? ids.senses : ids.words).includes(id) || button.textContent === 'Сохранено') saved();
    else { button.textContent = label; button.disabled = false; }
  }).catch(() => {
    button.textContent = 'Повторить проверку';
    button.disabled = false;
    button.addEventListener('click', event => {
      event.preventDefault(); event.stopImmediatePropagation();
      window.AdamSavedWordButton(button, path);
    }, { once: true, capture: true });
  });
};
