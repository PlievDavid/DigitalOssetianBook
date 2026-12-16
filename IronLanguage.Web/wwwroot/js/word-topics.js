(() => {
  const ui = window.AdamText ?? String;
  const el = id => document.getElementById(id);
  const status = el('words-status');
  const art = ['family', 'home', 'nature', 'weather', 'table', 'garden', 'pets', 'wildlife', 'person', 'clothing'];
  const signedIn = window.AdamAuthenticated;
  const flip = el('topic-flip');
  const front = flip.querySelector('.topic-card-front');
  const back = flip.querySelector('.topic-card-back');
  const reveal = el('topic-reveal');
  const known = el('topic-known');
  const unknown = el('topic-unknown');
  const next = el('topic-next');
  let topic, cards = [], position = 0, busy = false;

  function showCard(focus = false) {
    const card = cards[position];
    el('topic-detail').hidden = !card;
    document.querySelector('#word-topics .topics-heading').hidden = !!card;
    el('topic-complete').hidden = !!card;
    if (!card) {
      el('topic-complete-title').textContent = cards.length ? ui('Тема пройдена!') : ui('Все слова темы уже в словаре');
      el('topic-complete-copy').textContent = signedIn ? 'Продолжай с другой темой или открой занятие.' : 'Войди, чтобы сохранить слова и свой прогресс.';
      if (focus) el('topic-complete-title').focus();
      return;
    }
    el('topic-position').textContent = `${position + 1} из ${cards.length}`;
    el('topic-progress').max = cards.length;
    el('topic-progress').value = position + 1;
    el('topic-prompt').textContent = el('topic-original').textContent = AdamWordText(card.ossetian);
    el('topic-translation').textContent = '';
    flip.classList.add('is-resetting');
    setFace(false);
    void flip.offsetWidth;
    flip.classList.remove('is-resetting');
    reveal.hidden = false;
    known.hidden = unknown.hidden = next.hidden = true;
    if (focus) flip.focus();
  }

  function setFace(translated) {
    flip.classList.toggle('is-flipped', translated);
    front.setAttribute('aria-hidden', String(translated));
    back.setAttribute('aria-hidden', String(!translated));
    flip.setAttribute('aria-pressed', String(translated));
    flip.setAttribute('aria-describedby', translated ? 'topic-original topic-translation' : 'topic-prompt');
  }

  function showTranslation(moveFocus) {
    if (busy) return;
    el('topic-translation').textContent = AdamWordText(cards[position].russian);
    setFace(true);
    reveal.hidden = true;
    known.hidden = unknown.hidden = !signedIn;
    next.hidden = signedIn;
    if (moveFocus) (signedIn ? unknown : next).focus();
  }

  reveal.onclick = () => showTranslation(true);
  flip.onclick = () => {
    if (busy) return;
    if (flip.classList.contains('is-flipped')) {
      setFace(false);
      reveal.hidden = false;
      known.hidden = unknown.hidden = next.hidden = true;
    } else showTranslation(false);
  };

  async function rate(isKnown) {
    if (busy) return;
    busy = known.disabled = unknown.disabled = true;
    status.textContent = '';
    try {
      const card = cards[position];
      await AdamApi(`/word-review/topics/${topic.id}/words/${card.senseId}/rating`, {
        method: 'POST', body: JSON.stringify({ known: isKnown })
      });
      position++;
      showCard(true);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = known.disabled = unknown.disabled = false;
    }
  }
  known.onclick = () => rate(true);
  unknown.onclick = () => rate(false);
  next.onclick = () => { position++; showCard(true); };

  function setTopicArt(image, item) {
    const name = art[item.id - 1];
    if (!name) { image.hidden = true; return; }
    image.onerror = () => { image.hidden = true; };
    image.src = '/images/crosswords/' + name + '-v1.webp';
  }

  function tile(item) {
    const link = document.createElement('a');
    link.className = 'words-topic-card';
    link.href = `/vocabulary/available?topic=${item.id}`;
    const image = document.createElement('img');
    image.className = 'words-topic-art';
    image.alt = '';
    image.width = image.height = 96;
    setTopicArt(image, item);
    const title = document.createElement('strong');
    title.textContent = item.title;
    const action = document.createElement('span');
    action.className = 'words-topic-action';
    action.textContent = item.words.every(word => word.saved) ? ui('Пройдено') : ui('Карточки →');
    link.append(image, title, action);
    return link;
  }

  async function load() {
    const data = await AdamApi('/word-review/topics');
    const selected = new URLSearchParams(location.search).get('topic');
    topic = data.find(item => String(item.id) === selected);
    if (!topic) {
      el('words-topics').replaceChildren(...data.map(tile));
      if (!data.length) status.textContent = ui('Темы ещё готовятся.');
      return;
    }
    cards = topic.words.filter(word => !word.saved);
    el('topics-back').href = '/vocabulary/available';
    window.AdamExerciseUx.label('← Все темы', el('topics-back'));
    el('topics-title').textContent = el('topic-name').textContent = topic.title;
    delete el('topics-title').dataset.uiKey;
    setTopicArt(el('topic-art'), topic);
    el('topics-subtitle').hidden = true;
    el('topic-login-note').hidden = signedIn;
    el('topic-login').href = `/account/login?returnUrl=${encodeURIComponent(location.pathname + location.search)}`;
    showCard();
  }
  load().catch(error => { status.textContent = error.message; });
})();
