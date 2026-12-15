(() => {
  'use strict';
  // No AudioContext, rendering or playback until a switch or game gesture.
  const Live = window.AudioContext || window.webkitAudioContext;
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const key = name => 'adem:word-connect:audio:' + name;
  const buttons = {}, enabled = {};
  let context, melody, player, effects, idleTimer, hidden = document.hidden;
  const group = document.createElement('div');
  group.className = 'wc-audio';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Настройки звука');
  const message = document.createElement('div');
  message.className = 'wc-audio-info';
  message.setAttribute('role', 'status');

  function update(name, on) {
    enabled[name] = on;
    buttons[name].setAttribute('aria-checked', String(on));
    try { localStorage.setItem(key(name), on ? '1' : '0'); }
    catch { message.textContent = 'Настройки действуют до закрытия страницы.'; }
  }
  function unavailable(name) {
    update(name, false);
    message.textContent = name === 'music' ? 'Музыка сейчас недоступна.' : 'Звуки сейчас недоступны.';
  }

  // Slightly sharp attack, a soft fundamental and two faster-decaying string partials.
  function pluck(bus, time, pitch, duration, level) {
    const ctx = bus.context, hz = 440 * 2 ** ((pitch - 69) / 12);
    for (const [ratio, amplitude, ring] of [[1, 1, 1], [2.002, .26, .48], [3.007, .10, .22]]) {
      const voice = ctx.createOscillator(), envelope = ctx.createGain();
      const end = time + duration * ring;
      voice.frequency.setValueAtTime(hz * ratio * 1.007, time);
      voice.frequency.exponentialRampToValueAtTime(hz * ratio, time + .032);
      envelope.gain.setValueAtTime(0, time);
      envelope.gain.linearRampToValueAtTime(level * amplitude, time + .007);
      envelope.gain.exponentialRampToValueAtTime(.00002, end - .006);
      envelope.gain.linearRampToValueAtTime(0, end);
      voice.connect(envelope).connect(bus);
      voice.start(time);
      voice.stop(end);
    }
  }

  // Original 16-bar 6/8 miniature: bass, open fifth, then a sparse upper voice.
  // Render once off the game thread. A single looping source needs no beat timer.
  async function compose() {
    const bars = [
      [50, 57, 66, 69, 71, 0], [47, 54, 69, 0, 66, 64],
      [43, 50, 62, 64, 66, 0], [45, 52, 64, 0, 0, 0],
      [50, 57, 66, 69, 74, 0], [47, 54, 71, 69, 66, 0],
      [43, 50, 64, 66, 64, 62], [45, 52, 57, 0, 64, 0],
      [47, 54, 59, 62, 66, 0], [43, 50, 64, 62, 59, 0],
      [50, 57, 62, 0, 69, 66], [45, 52, 64, 0, 0, 0],
      [43, 50, 59, 62, 69, 0], [47, 54, 71, 69, 66, 0],
      [45, 52, 64, 66, 64, 0], [50, 57, 62, 0, 0, 0]
    ];
    const step = .375, rate = 24000;
    const ctx = new Offline(1, bars.length * 6 * step * rate, rate);
    const out = ctx.destination;
    bars.forEach(([bass, fifth, ...line], i) => {
      const t = i * 6 * step;
      pluck(out, t, bass, 1.96, .049);
      pluck(out, t + step, fifth, 1.27, .025);
      line.forEach((note, j) => {
        if (!note) return;
        pluck(out, t + [0.028, .74, 1.14, 1.86][j], note, j === 3 ? .77 : 1.36, [.047, .029, .041, .024][j]);
      });
    });
    return ctx.startRendering();
  }

  function silenceMusic() {
    if (!player) return;
    const { source, volume } = player, t = context.currentTime;
    player = null;
    const level = volume.gain.value;
    volume.gain.cancelScheduledValues(t);
    volume.gain.setValueAtTime(level, t);
    volume.gain.setTargetAtTime(0, t, .008);
    source.stop(t + .05);
  }
  async function playMusic() {
    if (player || hidden || !enabled.music || !context) return;
    try {
      const buffer = await (melody ??= compose());
      if (player || hidden || !enabled.music || !context) return;
      const source = context.createBufferSource(), volume = context.createGain(), t = context.currentTime;
      source.buffer = buffer;
      source.loop = true;
      volume.gain.setValueAtTime(0, t);
      volume.gain.linearRampToValueAtTime(1, t + .12);
      source.connect(volume).connect(context.destination);
      source.start();
      player = { source, volume };
    } catch { melody = null; unavailable('music'); }
  }
  const signals = {
    test: [[0, 62, .40, .12]],
    miss: [[0, 54, .19, .085], [.095, 52, .22, .075]],
    word: [[0, 62, .32, .115], [.096, 69, .44, .096]],
    win: [[0, 66, .4, .1], [.11, 69, .42, .1], [.24, 71, .45, .095],
      [.425, 62, .66, .085], [.44, 74, .72, .092]]
  };
  function silenceEffects() {
    if (!effects) return;
    effects.gain.setTargetAtTime(0, context.currentTime, .006);
    effects = null;
  }
  function cue(name) {
    if (!enabled.effects || hidden || !context || !Object.hasOwn(signals, name)) return;
    try {
      silenceEffects();
      effects = context.createGain();
      effects.connect(context.destination);
      const start = context.currentTime + .01;
      for (const [offset, pitch, length, level] of signals[name])
        pluck(effects, start + offset, pitch, length, level);
    } catch { unavailable('effects'); }
  }

  function activate() {
    if (hidden || !(enabled.effects || enabled.music)) return;
    clearTimeout(idleTimer);
    try {
      context ??= new Live();
      if (context.state !== 'running') context.resume().catch(fail);
      if (enabled.music && !player) playMusic();
    } catch { fail(); }
  }
  function fail() {
    silenceMusic();
    silenceEffects();
    if (enabled.effects) unavailable('effects');
    if (enabled.music) unavailable('music');
  }
  function visibility(pause) {
    hidden = pause;
    if (!context) return;
    if (pause) {
      // Don't finish old feedback on return. The musical playhead stays put.
      effects?.disconnect();
      effects = null;
      context.suspend().catch(() => {});
    } else activate();
  }
  document.addEventListener('visibilitychange', () => visibility(document.hidden));
  window.addEventListener('pagehide', () => visibility(true));
  window.addEventListener('pageshow', () => visibility(document.hidden));

  for (const [name, label] of [['effects', 'Звуки'], ['music', 'Музыка']]) {
    const b = buttons[name] = document.createElement('button');
    b.id = 'wc-' + name;
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('role', 'switch');
    b.disabled = !Live || (name === 'music' && !Offline);
    enabled[name] = false;
    try { enabled[name] = !b.disabled && localStorage.getItem(key(name)) === '1'; } catch { /* Optional. */ }
    b.setAttribute('aria-checked', String(enabled[name]));
    b.onclick = event => {
      if (!event.isTrusted) return;
      message.textContent = '';
      update(name, !enabled[name]);
      if (enabled[name]) {
        activate();
        if (name === 'effects') cue('test');
      } else {
        if (name === 'music') silenceMusic(); else silenceEffects();
        if (context && !enabled.music && !enabled.effects)
          idleTimer = setTimeout(() => context.suspend().catch(() => {}), 70);
      }
    };
    group.append(b);
  }
  if (!Live || !Offline) message.textContent = !Live ? 'В этом браузере звук недоступен.' : 'В этом браузере музыка недоступна.';

  // A saved preference isn't permission to autoplay on refresh. Arm only on play.
  const stage = document.getElementById('wc-stage');
  const gesture = e => {
    if (!e.isTrusted || document.getElementById('wc-dialog').open) return;
    if (e.type === 'keydown') {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || (e.target !== document.body && !stage.contains(e.target))) return;
      if (!/^[а-яёӕæ]$/iu.test(e.key) && !['Enter', ' '].includes(e.key)) return;
    } else if (!e.target.closest('button,#wc-wheel')) return;
    activate();
  };
  stage.addEventListener('pointerup', gesture, true);
  stage.addEventListener('click', gesture, true);
  document.addEventListener('keydown', gesture, true);

  window.WordAudio = {
    cue,
    settings(list) {
      const panel = document.createDocumentFragment();
      panel.append(group, message, list);
      return panel;
    }
  };
})();
