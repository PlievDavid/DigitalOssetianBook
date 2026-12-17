# Замечания Давида: до и после

Снимки сделаны в работающем приложении на исходной и исправленной версиях. Использованы демонстрационные аккаунты и материалы, Chromium с эмуляцией размеров окна; это не съёмка с физического телефона. Нажмите на изображение, чтобы открыть его в оригинальном размере.

## Содержание

- [#164: Перевод вместо надписи](#задача-164)
- [#165: Карточки «Новые слова»](#задача-165)
- [#166: Расписание повторений](#задача-166)
- [#167: Мои результаты](#задача-167)
- [#169: Эмоции в конструкторе аватара](#задача-169)
- [#170: Компактная навигация урока](#задача-170)
- [#171: Слова из «Словесного круга»](#задача-171)
- [#172: Похожие слова в словаре](#задача-172)
- [#173: Выбор персонажа и ответа](#задача-173)
- [#174: Один вход для чата и комикса](#задача-174)
- [#175: Загрузка видео в видеопазл](#задача-175)
- [#176: Доступность упражнений](#задача-176)
- [#177: Фокус поиска упражнений](#задача-177)
- [#178: Заголовок комикса в уроке](#задача-178)

## Задача 164

[#164: Перевод вместо надписи](https://github.com/PlievDavid/DigitalOssetianBook/issues/164)

В настройках языка появился отдельный режим. При наведении или фокусе надпись меняется на перевод, при уходе мыши возвращается; на телефоне используется явный режим перевода. Подсказки остаются отдельным вариантом.

| Сценарий | До | После |
| --- | --- | --- |
| `desktop-button` (1440×900) | [![До, desktop-button](164-desktop-button-before.webp)](164-desktop-button-before.webp) | [![После, desktop-button](164-desktop-button-after.webp)](164-desktop-button-after.webp) |
| `desktop-exercise` (1440×900) | [![До, desktop-exercise](164-desktop-exercise-before.webp)](164-desktop-exercise-before.webp) | [![После, desktop-exercise](164-desktop-exercise-after.webp)](164-desktop-exercise-after.webp) |
| `desktop-nav` (1440×900) | [![До, desktop-nav](164-desktop-nav-before.webp)](164-desktop-nav-before.webp) | [![После, desktop-nav](164-desktop-nav-after.webp)](164-desktop-nav-after.webp) |
| `desktop-settings` (1440×958 → 1440×1010) | [![До, desktop-settings](164-desktop-settings-before.webp)](164-desktop-settings-before.webp) | [![После, desktop-settings](164-desktop-settings-after.webp)](164-desktop-settings-after.webp) |
| `mobile-button` (390×844) | [![До, mobile-button](164-mobile-button-before.webp)](164-mobile-button-before.webp) | [![После, mobile-button](164-mobile-button-after.webp)](164-mobile-button-after.webp) |
| `mobile-settings` (390×844) | [![До, mobile-settings](164-mobile-settings-before.webp)](164-mobile-settings-before.webp) | [![После, mobile-settings](164-mobile-settings-after.webp)](164-mobile-settings-after.webp) |

## Задача 165

[#165: Карточки «Новые слова»](https://github.com/PlievDavid/DigitalOssetianBook/issues/165)

Карточка остаётся в своих границах во время переворота: не перекрывает шапку или кнопки на телефоне и компьютере.

| Сценарий | До | После |
| --- | --- | --- |
| `flip-desktop` (449×450) | [![До, flip-desktop](165-flip-desktop-before.webp)](165-flip-desktop-before.webp) | [![После, flip-desktop](165-flip-desktop-after.webp)](165-flip-desktop-after.webp) |
| `flip-mobile` (343×429) | [![До, flip-mobile](165-flip-mobile-before.webp)](165-flip-mobile-before.webp) | [![После, flip-mobile](165-flip-mobile-after.webp)](165-flip-mobile-after.webp) |

## Задача 166

[#166: Расписание повторений](https://github.com/PlievDavid/DigitalOssetianBook/issues/166)

Подсказка на экране объясняет, откуда берётся дата следующего повторения и где сохраняется. Алгоритм не менялся.

| Сценарий | До | После |
| --- | --- | --- |
| `delay-desktop` (1297×420 → 1297×671) | [![До, delay-desktop](166-delay-desktop-before.webp)](166-delay-desktop-before.webp) | [![После, delay-desktop](166-delay-desktop-after.webp)](166-delay-desktop-after.webp) |
| `delay-mobile` (343×409 → 343×723) | [![До, delay-mobile](166-delay-mobile-before.webp)](166-delay-mobile-before.webp) | [![После, delay-mobile](166-delay-mobile-after.webp)](166-delay-mobile-after.webp) |

## Задача 167

[#167: Мои результаты](https://github.com/PlievDavid/DigitalOssetianBook/issues/167)

Раздел выровнен по стилю достижений; результаты занятий и коллекция наград не смешиваются.

| Сценарий | До | После |
| --- | --- | --- |
| `collection-dark` (390×844) | [![До, collection-dark](167-collection-dark-before.webp)](167-collection-dark-before.webp) | [![После, collection-dark](167-collection-dark-after.webp)](167-collection-dark-after.webp) |
| `results-dark` (390×844) | [![До, results-dark](167-results-dark-before.webp)](167-results-dark-before.webp) | [![После, results-dark](167-results-dark-after.webp)](167-results-dark-after.webp) |
| `results-desktop` (1440×910) | [![До, results-desktop](167-results-desktop-before.webp)](167-results-desktop-before.webp) | [![После, results-desktop](167-results-desktop-after.webp)](167-results-desktop-after.webp) |
| `results-mobile` (390×844) | [![До, results-mobile](167-results-mobile-before.webp)](167-results-mobile-before.webp) | [![После, results-mobile](167-results-mobile-after.webp)](167-results-mobile-after.webp) |

## Задача 169

[#169: Эмоции в конструкторе аватара](https://github.com/PlievDavid/DigitalOssetianBook/issues/169)

Кнопки рядом с персонажем, поэтому можно сразу оценить движение и переключать эмоции без прокрутки.

| Сценарий | До | После |
| --- | --- | --- |
| `desktop` (1630×830) | [![До, desktop](169-desktop-before.webp)](169-desktop-before.webp) | [![После, desktop](169-desktop-after.webp)](169-desktop-after.webp) |
| `desktop-choose` (1630×830) | [![До, desktop-choose](169-desktop-choose-before.webp)](169-desktop-choose-before.webp) | [![После, desktop-choose](169-desktop-choose-after.webp)](169-desktop-choose-after.webp) |
| `mobile` (390×844) | [![До, mobile](169-mobile-before.webp)](169-mobile-before.webp) | [![После, mobile](169-mobile-after.webp)](169-mobile-after.webp) |
| `mobile-choose` (390×844) | [![До, mobile-choose](169-mobile-choose-before.webp)](169-mobile-choose-before.webp) | [![После, mobile-choose](169-mobile-choose-after.webp)](169-mobile-choose-after.webp) |
| `small` (320×568) | [![До, small](169-small-before.webp)](169-small-before.webp) | [![После, small](169-small-after.webp)](169-small-after.webp) |

## Задача 170

[#170: Компактная навигация урока](https://github.com/PlievDavid/DigitalOssetianBook/issues/170)

Много шагов больше не выталкивают материал вниз: на узком экране доступен список «Все шаги», на широком компактный ряд.

| Сценарий | До | После |
| --- | --- | --- |
| `steps-desktop` (1440×910) | [![До, steps-desktop](170-steps-desktop-before.webp)](170-steps-desktop-before.webp) | [![После, steps-desktop](170-steps-desktop-after.webp)](170-steps-desktop-after.webp) |
| `steps-mobile` (390×844) | [![До, steps-mobile](170-steps-mobile-before.webp)](170-steps-mobile-before.webp) | [![После, steps-mobile](170-steps-mobile-after.webp)](170-steps-mobile-after.webp) |

## Задача 171

[#171: Слова из «Словесного круга»](https://github.com/PlievDavid/DigitalOssetianBook/issues/171)

Разгаданное слово можно сохранить в личный словарь. Гости видят перевод; сохранение доступно после входа.

| Сценарий | До | После |
| --- | --- | --- |
| `complete-1366` (1366×900) | [![До, complete-1366](171-complete-1366-before.webp)](171-complete-1366-before.webp) | [![После, complete-1366](171-complete-1366-after.webp)](171-complete-1366-after.webp) |
| `complete-390` (390×844) | [![До, complete-390](171-complete-390-before.webp)](171-complete-390-before.webp) | [![После, complete-390](171-complete-390-after.webp)](171-complete-390-after.webp) |
| `guest-390` (390×844) | [![До, guest-390](171-guest-390-before.webp)](171-guest-390-before.webp) | [![После, guest-390](171-guest-390-after.webp)](171-guest-390-after.webp) |
| `meaning-390` (390×844) | [![До, meaning-390](171-meaning-390-before.webp)](171-meaning-390-before.webp) | [![После, meaning-390](171-meaning-390-after.webp)](171-meaning-390-after.webp) |

Дополнительные состояния после исправления: [171-dark-320](171-dark-320-after.webp), [171-dictionary-390](171-dictionary-390-after.webp), [171-saved-390](171-saved-390-after.webp).

## Задача 172

[#172: Похожие слова в словаре](https://github.com/PlievDavid/DigitalOssetianBook/issues/172)

Показываются два наиболее близких слова; остальные разворачиваются отдельно. Точные значения не сокращаются.

| Сценарий | До | После |
| --- | --- | --- |
| `reader-1366` (1366×900) | [![До, reader-1366](172-reader-1366-before.webp)](172-reader-1366-before.webp) | [![После, reader-1366](172-reader-1366-after.webp)](172-reader-1366-after.webp) |
| `reader-390` (390×844) | [![До, reader-390](172-reader-390-before.webp)](172-reader-390-before.webp) | [![После, reader-390](172-reader-390-after.webp)](172-reader-390-after.webp) |

Дополнительные состояния после исправления: [172-expanded-390](172-expanded-390-after.webp).

## Задача 173

[#173: Выбор персонажа и ответа](https://github.com/PlievDavid/DigitalOssetianBook/issues/173)

Вместо синего квадрата тематический индикатор; видимый клавиатурный фокус сохранён.

| Сценарий | До | После |
| --- | --- | --- |
| `answer` (561×538 → 561×506) | [![До, answer](173-answer-before.webp)](173-answer-before.webp) | [![После, answer](173-answer-after.webp)](173-answer-after.webp) |
| `answer-mobile` (337×548 → 337×516) | [![До, answer-mobile](173-answer-mobile-before.webp)](173-answer-mobile-before.webp) | [![После, answer-mobile](173-answer-mobile-after.webp)](173-answer-mobile-after.webp) |
| `answer-mobile-dark` (337×548 → 337×516) | [![До, answer-mobile-dark](173-answer-mobile-dark-before.webp)](173-answer-mobile-dark-before.webp) | [![После, answer-mobile-dark](173-answer-mobile-dark-after.webp)](173-answer-mobile-dark-after.webp) |
| `character` (561×442) | [![До, character](173-character-before.webp)](173-character-before.webp) | [![После, character](173-character-after.webp)](173-character-after.webp) |
| `character-dark` (561×442) | [![До, character-dark](173-character-dark-before.webp)](173-character-dark-before.webp) | [![После, character-dark](173-character-dark-after.webp)](173-character-dark-after.webp) |

## Задача 174

[#174: Один вход для чата и комикса](https://github.com/PlievDavid/DigitalOssetianBook/issues/174)

И в редакторе, и в конструкторе курса используется один пункт «Диалог». Формат выбирается внутри, старые работы продолжают открываться.

| Сценарий | До | После |
| --- | --- | --- |
| `blocks` (521×794 → 521×738) | [![До, blocks](174-blocks-before.webp)](174-blocks-before.webp) | [![После, blocks](174-blocks-after.webp)](174-blocks-after.webp) |
| `editor` (1223×639 → 1223×509) | [![До, editor](174-editor-before.webp)](174-editor-before.webp) | [![После, editor](174-editor-after.webp)](174-editor-after.webp) |

## Задача 175

[#175: Загрузка видео в видеопазл](https://github.com/PlievDavid/DigitalOssetianBook/issues/175)

Сервер ищет ffprobe по явно указанному или системному пути. Редактор предупреждает об отсутствии инструмента до загрузки. Проверка аудио не ослаблена.

| Сценарий | До | После |
| --- | --- | --- |
| `desktop` (1440×960) | [![До, desktop](175-desktop-before.webp)](175-desktop-before.webp) | [![После, desktop](175-desktop-after.webp)](175-desktop-after.webp) |
| `mobile` (390×844) | [![До, mobile](175-mobile-before.webp)](175-mobile-before.webp) | [![После, mobile](175-mobile-after.webp)](175-mobile-after.webp) |

Дополнительные состояния после исправления: [175-desktop](175-desktop-missing.webp), [175-mobile](175-mobile-missing.webp), [175-mobile](175-mobile-replacement.webp).

## Задача 176

[#176: Доступность упражнений](https://github.com/PlievDavid/DigitalOssetianBook/issues/176)

Разделы объясняют, где опубликованные работы автора, а где материалы, которыми поделились другие. Поиск по номеру проверяет оба.

| Сценарий | До | После |
| --- | --- | --- |
| `number` (367×612 → 367×598) | [![До, number](176-number-before.webp)](176-number-before.webp) | [![После, number](176-number-after.webp)](176-number-after.webp) |
| `own` (521×568 → 521×598) | [![До, own](176-own-before.webp)](176-own-before.webp) | [![После, own](176-own-after.webp)](176-own-after.webp) |
| `shared` (521×442 → 521×474) | [![До, shared](176-shared-before.webp)](176-shared-before.webp) | [![После, shared](176-shared-after.webp)](176-shared-after.webp) |

## Задача 177

[#177: Фокус поиска упражнений](https://github.com/PlievDavid/DigitalOssetianBook/issues/177)

Убрано синее свечение; фокус виден, но не перекрывает текст и соседние элементы.

| Сценарий | До | После |
| --- | --- | --- |
| `mobile` (367×568 → 367×618) | [![До, mobile](177-mobile-before.webp)](177-mobile-before.webp) | [![После, mobile](177-mobile-after.webp)](177-mobile-after.webp) |
| `mobile-dark` (367×568 → 367×618) | [![До, mobile-dark](177-mobile-dark-before.webp)](177-mobile-dark-before.webp) | [![После, mobile-dark](177-mobile-dark-after.webp)](177-mobile-dark-after.webp) |
| `search` (521×568 → 521×598) | [![До, search](177-search-before.webp)](177-search-before.webp) | [![После, search](177-search-after.webp)](177-search-after.webp) |

## Задача 178

[#178: Заголовок комикса в уроке](https://github.com/PlievDavid/DigitalOssetianBook/issues/178)

В редакторе показано название комикса, в уроке один тип «Комикс», без конфликтующего «Диалог». Авторские заголовок и пояснение сохраняются.

| Сценарий | До | После |
| --- | --- | --- |
| `module` (963×980 → 963×871) | [![До, module](178-module-before.webp)](178-module-before.webp) | [![После, module](178-module-after.webp)](178-module-after.webp) |
| `player` (761×527) | [![До, player](178-player-before.webp)](178-player-before.webp) | [![После, player](178-player-after.webp)](178-player-after.webp) |

## Проверки

Загрузка видео требует установленного FFmpeg (`ffprobe`). Инструкция установки и проверки обоих форматов: [разработка](../../DEVELOPMENT.md).

Режим замены надписи совместим с отдельным PR [#168](https://github.com/PlievDavid/DigitalOssetianBook/pull/168), но не включает его изменения.

[Повторная проверка «Моих слов»: до и после ревью](vocabulary-followup/README.md).
