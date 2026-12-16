// Общие подсказки для создания курса и редактирования черновика.
const hints = {
  course: 'Это название ученики увидят в каталоге. Укажите тему и уровень, например «Осетинский с нуля».',
  description: 'Расскажите, кому подойдёт курс и какие темы вы разберёте. Описание нужно для публикации, но не для сохранения черновика.',
  outcomes: 'Что ученик сможет сделать после курса? Например: «Представиться и задать собеседнику два вопроса».',
  author: 'Это имя увидят ученики. Если оставить поле пустым, на странице курса появится имя из профиля.',
  level: 'Выберите уровень, с которым ученик может начать курс. По нему можно отфильтровать курсы в каталоге.',
  order: '«Строго по порядку»: сначала нужно пройти предыдущий урок.',
  theme: 'Цветовая тема меняет оформление страницы курса. Содержание уроков останется прежним.',
  module: 'Модуль объединяет уроки по теме. Например, в модуль «Знакомство» можно включить уроки «Приветствие» и «Как представиться».',
  lesson: 'Ученики увидят это название в программе курса. Назовите урок по его цели, например «Как спросить дорогу».',
  move: 'При выборе другого модуля урок сразу переместится в конец его списка. Все блоки урока сохранятся.',
  block: 'Этот заголовок увидит ученик. Коротко назовите тему объяснения или действие, которое нужно выполнить.',
  alignment: 'Выберите выравнивание для всего объяснения. Отдельный абзац можно выровнять иначе на панели форматирования.',
  theory: 'Добавьте правило или пример. Для публикации достаточно текста, изображения или видео.',
  task: 'Здесь можно уточнить, что делать ученику. Описание относится только к этому блоку и не меняет упражнение в библиотеке.'
};

let sequence = 0;
const nativePopover = typeof HTMLElement.prototype.showPopover === 'function'
  && typeof HTMLElement.prototype.hidePopover === 'function' && CSS.supports('selector(:popover-open)');
const openSelector = nativePopover ? '.cv-help-tip:popover-open' : '.cv-help-tip:not([hidden])';

function closeTip(tip) {
  if (nativePopover) tip.hidePopover();
  else {
    tip.hidden = true;
    tip.previousElementSibling.setAttribute('aria-expanded', 'false');
  }
}

// Без Popover API браузер сам не закрывает подсказку по Escape или нажатию снаружи.
if (!nativePopover) {
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const tip = document.querySelector(openSelector);
    if (!tip) return;
    e.preventDefault(); // Не закрываем окно редактирования под подсказкой.
    closeTip(tip);
  }, true);
  document.addEventListener('pointerdown', e => {
    const tip = document.querySelector(openSelector);
    if (tip && !tip.parentElement.contains(e.target)) closeTip(tip);
  }, true);
}

function position(tip) {
  const rect = tip.previousElementSibling.getBoundingClientRect();
  if (rect.bottom <= 0 || rect.top >= innerHeight) { closeTip(tip); return; }
  const left = rect.left + (rect.width - tip.offsetWidth) / 2;
  const above = rect.top - tip.offsetHeight;
  const field = tip.closest('.cv-field, .cr-editor');
  const below = field.getBoundingClientRect().bottom + 4;
  // Используем свободное место под полем, не перекрывая следующую кнопку или панель сохранения.
  let row = field;
  while (!row.nextElementSibling && row.parentElement) row = row.parentElement;
  const limit = Math.min(innerHeight - 8, row.nextElementSibling?.getBoundingClientRect().top ?? innerHeight);
  const placeBelow = below + tip.offsetHeight <= limit || above < 8;
  tip.style.left = Math.max(8, Math.min(left, document.documentElement.clientWidth - tip.offsetWidth - 8)) + 'px';
  tip.style.top = Math.max(8, placeBelow ? Math.min(below, innerHeight - tip.offsetHeight - 8) : above) + 'px';
}
function reposition() {
  const tip = document.querySelector(openSelector);
  if (tip) position(tip);
}
window.addEventListener('resize', reposition);
window.addEventListener('scroll', reposition, true);

function helpButton(control, text, id) {
  const group = document.createElement('span');
  group.className = 'cv-help-group';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'cv-help-button';
  trigger.textContent = '?';
  trigger.setAttribute('aria-label', 'Подсказка: ' + control.getAttribute('aria-label'));
  const tip = document.createElement('span');
  tip.id = id + '-tip';
  tip.className = 'cv-help-tip';
  if (nativePopover) {
    tip.popover = 'auto';
    trigger.popoverTargetElement = tip;
  } else {
    tip.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }
  tip.setAttribute('role', 'tooltip');
  tip.textContent = text;
  trigger.setAttribute('aria-controls', tip.id);
  trigger.setAttribute('aria-describedby', tip.id);
  control.setAttribute('aria-describedby', tip.id);
  group.append(trigger, tip);

  let pinned = false;
  function show() {
    if (!tip.matches(openSelector)) {
      pinned = false;
      if (nativePopover) tip.showPopover();
      else {
        const previous = document.querySelector(openSelector);
        if (previous) closeTip(previous);
        tip.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
      }
    }
    position(tip);
  }
  function hide() { if (tip.matches(openSelector)) closeTip(tip); }
  group.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(); });
  group.addEventListener('pointerleave', () => { if (!pinned && !trigger.matches(':focus-visible')) hide(); });
  trigger.addEventListener('focus', () => { if (trigger.matches(':focus-visible')) show(); });
  trigger.addEventListener('blur', hide);
  trigger.addEventListener('click', e => {
    e.preventDefault();
    if (pinned && tip.matches(openSelector)) hide();
    else { show(); pinned = true; }
  });
  return group;
}

// В обычном поле кнопка должна быть рядом с label, а не интерактивным элементом внутри него.
export function withHelp(field, key, { inputFirst = false } = {}) {
  const control = field.querySelector('input, select, textarea, [role="textbox"]');
  const id = 'cv-help-' + ++sequence;
  const help = helpButton(control, hints[key], id);
  if (field.matches('label')) {
    const wrapper = document.createElement('div');
    wrapper.className = field.className;
    field.className = '';
    control.id ||= id;
    field.htmlFor = control.id;
    if (inputFirst) {
      // После возврата в урок первый Tab должен вести в название, а не на кнопку подсказки.
      wrapper.classList.add('cv-help-input-first');
      wrapper.append(field, control, help);
      return wrapper;
    }
    const caption = document.createElement('div');
    caption.className = 'cv-help-caption';
    caption.append(field, help);
    wrapper.append(caption, control);
    return wrapper;
  }
  const caption = field.querySelector('.cr-label');
  caption.classList.add('cv-help-caption');
  caption.append(help);
  return field;
}
