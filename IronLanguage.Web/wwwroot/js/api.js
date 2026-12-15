window.AdamAuthenticated = document.body.dataset.authenticated === 'true';
const apiText = window.AdamText ?? String;
const savedIds = { words: null, senses: null };
let savedIdsRequest = null;
const forgetSavedIds = () => { savedIds.words = savedIds.senses = null; };
const rememberSavedId = (path, saved) => {
  const ids = path.includes('/dictionary/') ? savedIds.senses : savedIds.words;
  if (!ids) return;
  const id = path.split('/').pop();
  if (saved) ids.add(id); else ids.delete(id);
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') forgetSavedIds();
});
window.AdamApi = async (path, options = {}) => {
  const token = document.querySelector('#api-antiforgery input[name="__RequestVerificationToken"]')?.value;
  const response = await fetch(`/api/v1${path}`, {
    credentials: "same-origin",
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(token ? { RequestVerificationToken: token } : {}), ...options.headers }
  });
  if (response.status === 401) throw Object.assign(new Error(apiText('Войдите в аккаунт, чтобы сохранить результат.')), { status: 401 });
  if (!response.ok) {
    let detail = "Не удалось выполнить действие.";
    try { detail = (await response.json()).error || detail; } catch { /* empty response */ }
    throw Object.assign(new Error(detail), { status: response.status });
  }
  if (response.headers?.get?.('X-Adam-Inbox-Changed') === '1')
    document.dispatchEvent(new CustomEvent('adam-inbox-changed'));
  if (options.method === 'POST' && /^\/vocabulary\/(dictionary\/)?[0-9a-f-]+$/i.test(path)) {
    rememberSavedId(path, true);
    document.dispatchEvent(new CustomEvent('adam-word-saved', { detail: path }));
  }
  if (options.method === 'DELETE' && /^\/vocabulary\/[0-9a-f-]+$/i.test(path)) forgetSavedIds();
  const body = await response.text();
  return body.trim() ? JSON.parse(body) : null;
};

window.AdamSavedIds = () => {
  if (savedIds.words && savedIds.senses) return Promise.resolve(savedIds);
  if (!savedIdsRequest) {
    savedIdsRequest = window.AdamApi('/vocabulary/saved-ids').then(ids => {
      savedIds.words = new Set(ids?.words || []);
      savedIds.senses = new Set(ids?.senses || []);
      return savedIds;
    }).finally(() => { savedIdsRequest = null; });
  }
  return savedIdsRequest;
};

window.AdamSavedWordButton = (button, path) => {
  if (!AdamAuthenticated) return;
  const label = button.dataset.savedLabel || button.textContent;
  button.dataset.savedLabel = label;
  let checking = false;
  const saved = () => {
    button.textContent = apiText('Сохранено');
    button.disabled = true;
  };
  const onSaved = event => {
    if (!button.isConnected) { document.removeEventListener('adam-word-saved', onSaved); return; }
    if (event.detail !== path) return;
    document.removeEventListener('adam-word-saved', onSaved);
    saved();
  };
  const check = () => {
    if (checking) return;
    checking = true;
    button.disabled = true;
    button.textContent = apiText('Проверяем…');
    document.removeEventListener('adam-word-saved', onSaved);
    document.addEventListener('adam-word-saved', onSaved);
    window.AdamSavedIds().then(ids => {
      checking = false;
      if (!button.isConnected) return;
      const dictionary = path.includes('/dictionary/');
      const id = path.split('/').pop();
      if ((dictionary ? ids.senses : ids.words).has(id)) saved();
      else { button.textContent = label; button.disabled = false; }
    }).catch(() => {
      checking = false;
      if (!button.isConnected) return;
      button.textContent = apiText('Повторить проверку');
      button.disabled = false;
      button.addEventListener('click', event => {
        event.preventDefault(); event.stopImmediatePropagation();
        check();
      }, { once: true, capture: true });
    });
  };
  check();
};
