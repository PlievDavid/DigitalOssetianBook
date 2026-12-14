// Общие подсказки для создания курса и редактирования черновика.
const hints = {
  course: 'Это название ученики увидят в каталоге. Укажите тему и уровень, например «Осетинский с нуля».',
  description: 'Расскажите, кому подойдёт курс и какие темы вы разберёте. Описание нужно для публикации, но не для сохранения черновика.',
  outcomes: 'Что ученик сможет сделать после курса? Например: «Представиться и задать собеседнику два вопроса».',
  author: 'Это имя увидят ученики. Если оставить поле пустым, на странице курса появится имя из профиля.',
  level: 'Выберите уровень, с которым ученик может начать курс. По нему можно отфильтровать курсы в каталоге.',
  order: '«Любой урок» позволяет начать с любой темы. В режиме «Строго по порядку» следующий урок откроется после завершения предыдущего.',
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
function position(tip) {
  const rect = tip.previousElementSibling.getBoundingClientRect();
  if (rect.bottom <= 0 || rect.top >= innerHeight) { tip.hidePopover(); return; }
  const left = rect.left + (rect.width - tip.offsetWidth) / 2;
  const above = rect.top - tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(left, document.documentElement.clientWidth - tip.offsetWidth - 8)) + 'px';
  tip.style.top = Math.max(8, above >= 8 ? above : Math.min(rect.bottom, innerHeight - tip.offsetHeight - 8)) + 'px';
}
function reposition() {
  const tip = document.querySelector('.cv-help-tip:popover-open');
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
  tip.popover = 'auto';
  tip.setAttribute('role', 'tooltip');
  tip.textContent = text;
  trigger.popoverTargetElement = tip;
  trigger.setAttribute('aria-controls', tip.id);
  trigger.setAttribute('aria-describedby', tip.id);
  control.setAttribute('aria-describedby', tip.id);
  group.append(trigger, tip);

  let pinned = false;
  function show() {
    if (!tip.matches(':popover-open')) tip.showPopover();
    position(tip);
  }
  function hide() { if (tip.matches(':popover-open')) tip.hidePopover(); }
  tip.addEventListener('beforetoggle', e => { if (e.newState === 'closed') pinned = false; });
  group.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(); });
  group.addEventListener('pointerleave', () => { if (!pinned && !trigger.matches(':focus-visible')) hide(); });
  trigger.addEventListener('focus', () => { if (trigger.matches(':focus-visible')) show(); });
  trigger.addEventListener('blur', hide);
  trigger.addEventListener('click', e => {
    e.preventDefault();
    if (pinned) hide();
    else { show(); pinned = true; }
  });
  return group;
}

// В обычном поле кнопка должна быть рядом с label, а не интерактивным элементом внутри него.
export function withHelp(field, key) {
  const control = field.querySelector('input, select, textarea, [role="textbox"]');
  const id = 'cv-help-' + ++sequence;
  const help = helpButton(control, hints[key], id);
  if (field.matches('label')) {
    const wrapper = document.createElement('div');
    wrapper.className = field.className;
    field.className = '';
    control.id ||= id;
    field.htmlFor = control.id;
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
