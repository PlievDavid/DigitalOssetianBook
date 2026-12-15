# Аудит «Адӕма»: UX, интерфейс и код

Проверена [dev @ 4b4f52d](https://github.com/PlievDavid/DigitalOssetianBook/commit/4b4f52d02d1a0f731683f6419c7b21312a0f5831). Четыре прохода Astra 6.3 Max: ученический интерфейс, редактор и админка, чтение/словарь/игры/профиль, сервер и данные. Скриншоты из Chromium с эмуляцией 320/390 px и настольного окна, на изолированном PostgreSQL и синтетических данных. Это не тест на физических телефонах и не проверка всей платформы.

**100 новых находок: 97 подтверждены запуском или однозначно по коду, 3 — риски, требующие отдельной проверки.** P0: 0 · P1: 20 · P2: 71 · P3: 9.

P0 — блокирует релиз или грозит серьёзной потерей данных; P1 — ломает основной путь; P2 — мешает работе или даёт неверную обратную связь; P3 — частный случай, качество, сопровождение. Внутри приоритета подтверждённые раньше гипотез. Среди подтверждённых отдельно отмечено, где есть воспроизведение в браузере или на сервере, а где вывод основан на коде. Сетевые сбои и задержки смоделированы локально; ответы приложения и переходы реальные. Более мелкие симптомы и дубли не вынесены в отдельные пункты.

Ранее известные пункты [#146](https://github.com/PlievDavid/DigitalOssetianBook/issues/146) и дефекты с уже подготовленным исправлением в PR не повторены как новые. В частности, фикс положения чтения в #153, каталог в #154, интервальная очередь в #156, UX редактора в #139, каталог заданий в #129 остаются отдельными работами. Статус открытого PR не означает, что исправление уже в dev.

### 001. P1 · В «Группировке слов» после сохранения меняется правильная группа

**Подтверждена · Редактор заданий.** В редакторе созданы «Природа», пустая вторая группа и «Люди». Для «вода» и «земля» выбрана вторая. Сохранение прошло; при повторном открытии эти слова уже в «Люди». Сервер удалил пустую строку, оставив номера прежними.

**Последствие:** Ученик получает неверный ключ к заданию, автор не видит предупреждения.

**Следующий шаг:** Не пропускать пустые названия при разборе; подсветить группу до сохранения. Вместо позиций использовать стабильные идентификаторы.

[`grouping-builder.js:71`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/grouping-builder.js#L71-L75), [`GroupingScript.cs:49`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/GroupingScript.cs#L49-L52), [`GroupingScript.cs:125`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/GroupingScript.cs#L125-L126)

### 002. P1 · Пустой импорт отключает действующий словарь

**Подтверждена · Словарь.** На тестовой PostgreSQL импорт пустой выгрузки завершился без ошибки: активных значений и форм было по одному, стало по нулю.

**Последствие:** Существующие книги теряют автоматические подсказки до восстановления словаря.

**Следующий шаг:** Проверять состав выгрузки до замены, при нуле отменять транзакцию и сохранять прежний индекс.

[`DictionaryService.cs:155`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/DictionaryService.cs#L155-L165), [`DictionaryService.cs:202`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/DictionaryService.cs#L202-L205), [`DictionaryService.cs:244`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/DictionaryService.cs#L244-L246)

### 003. P1 · Курс объявляет финиш на 1 из 3 и предлагает продолжать после 3 из 3

**Подтверждена · Ученик · итог урока.** В опубликованном курсе со свободным порядком пройти «Погоду» (урок 3) первой. Экран: «Вы завершили все уроки курса». В программе реальный 1/3 (33%), первые два не начаты. Затем пройти 1 и 2: при 3/3 «Продолжить курс» снова открывает третий. Повторено у гостя и ученика.

**Последствие:** Ученик может уйти, считая курс пройденным, либо зря проходить уроки повторно.

**Следующий шаг:** Сверять итог со всем курсом; предлагать доступный незачтённый урок, в том числе до текущего, а на 3/3 показывать итог.

[`courses-v2.js:894`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L894-L899)

### 004. P1 · После уже принятого ответа экран оценивает старый выбор рядом с новыми отметками

**Подтверждена · Ученик · проверка ответа.** На 390 px в уроке отметить только «Второй», POST /answers → 200; у следующего GET имитировать 503. По подсказке «Выберите вариант ещё раз» добавить «Третий». Сервер отвечает alreadySubmitted:true, на экране отмечены оба верных пункта и написано «Неверно. Правильные ответы: Второй; Третий». После перезагрузки видна одна исходная отметка.

**Последствие:** Кажется, будто проверка не признаёт правильный ответ. Сервер сохраняет первую попытку, а интерфейс показывает с ней другой выбор.

**Следующий шаг:** После 200 зафиксировать отправленный набор и повторять только чтение результата; при alreadySubmitted восстановить принятый выбор из сессии. Новый ответ принимать только в новой попытке.

[`courses-v2.js:790`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L790-L803), [`listening.js:120`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/listening.js#L120-L145), [`listening.js:64`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/listening.js#L64-L69)

### 005. P1 · Одно нажатие безвозвратно убирает заполненную главу из формы

**Подтверждена · Редактор книг.** В редакторе новой книги добавлены две главы, в первой заголовок и 630 символов. «Удалить главу» сразу оставило одну пустую главу, без подтверждения или отмены. Обработчик также удаляет прикреплённые иллюстрации.

**Последствие:** До сохранения автор может потерять целый фрагмент книги из-за случайного касания.

**Следующий шаг:** Показывать «Отменить удаление» с возвратом главы и рисунков либо запрашивать подтверждение для непустых глав.

[`editor.js:446`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/editor.js#L446-L453)

### 006. P1 · После сбоя ответ засчитан в задании, но шаг урока не пройден

**Подтверждена · Курсы.** В тесте прервали запись события после сохранения практики. Повторный ответ вернул stale, урок остался на шаге 0, событий 0.

**Последствие:** После восстановления связи состояние задания расходится с прогрессом.

**Следующий шаг:** Фиксировать результат, событие и переход атомарно либо при повторе достраивать недостающие записи.

[`CourseLearningService.cs:433`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L433-L440), [`CourseLearningRepository.cs:185`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/CourseLearningRepository.cs#L185-L188)

### 007. P1 · Сохранение слова сообщает об успехе даже при ошибке БД

**Подтверждена · Словарь.** В тесте имитировали ошибку записи, не связанную с дублем. Метод вернул успех, в списке сохранённых слова нет.

**Последствие:** Ученик полагается на подтверждение и теряет слово для повторения.

**Следующий шаг:** Считать успехом только фактическую вставку или существующую запись. Для остальных ошибок вернуть ошибку и дать повторить.

[`Repositories.cs:237`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/Repositories.cs#L237-L242), [`LearningApiController.cs:97`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/LearningApiController.cs#L97-L104)

### 008. P1 · Копия связанного урока блокирует сохранение всего черновика

**Подтверждена · Редактор курса.** Добавить связанный урок из библиотеки, открыть его меню в программе и выбрать «Дублировать». Копия получает новые идентификаторы, но сохраняет ссылку на исходную версию. Автосохранение отвечает «Связанный урок … изменён».

**Последствие:** До отделения копии или отката не сохраняются и следующие изменения курса.

**Следующий шаг:** Создавать независимую копию без ссылки на библиотеку или заново создавать корректное связанное включение. Проверять повторным открытием обоих уроков.

[`course-studio.js:163`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L163-L165), [`CourseAuthoringService.cs:180`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseAuthoringService.cs#L180-L190)

### 009. P1 · Игра не засчитывает правильно соединённые личные слова

**Подтверждена · Подбор пар.** В «Моих словах» вручную добавить «дон — вода» и «фынг — стол». На /game обе пары видны, но за «дон → вода» POST …/review возвращает 404. Контроль: 5 пар из темы «Семья» решились.

**Последствие:** Раунд с собственной лексикой нельзя закончить.

**Следующий шаг:** Для проверки брать сохранённое слово текущего ученика, включая его личные записи, а не только опубликованные. Не публиковать личные слова.

[`LearningApiController.cs:110`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/LearningApiController.cs#L110-L116), [`Repositories.cs:108`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/Repositories.cs#L108-L109), [`Repositories.cs:234`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/Repositories.cs#L234-L236)

### 010. P1 · Диалог остаётся незавершённым без следующей реплики

**Подтверждена · Диалоги.** На тестовой БД прервали запись после последней реплики, до фиксации завершения. При повторном входе реплики нет, завершение не отмечено, история пуста.

**Последствие:** Ученик не может закончить начатый диалог обычным ответом.

**Следующий шаг:** Записывать финальную реплику и итог одной транзакцией. Восстанавливать уже зависшие сессии без повторного начисления.

[`DialogueService.cs:443`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/DialogueService.cs#L443-L453), [`Repositories.cs:272`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/Repositories.cs#L272-L292)

### 011. P1 · Гостя не пускает в третий урок после двух пройденных

**Подтверждена · Курсы.** В тесте с управляемыми часами гость закончил первый урок, работал со вторым и на 32-й минуте открыл третий. Зачтён 1 из 2, сервер просит закончить предыдущий.

**Последствие:** Последовательный курс заставляет повторить пройденное во время активного визита.

**Следующий шаг:** Хранить зачтённые блоки в состоянии всего гостевого визита с учётом версии, отдельно от временных сеансов уроков.

[`CourseLearningService.cs:25`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L25-L32), [`CourseLearningService.cs:139`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L139-L143), [`CourseLearningService.cs:486`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L486-L493)

### 012. P1 · Поздний ответ сервера возвращает ученика на предыдущий шаг

**Подтверждена · Ученик · навигация урока.** Шаг 5 → 2 → через 80 мс 3. Ответ шага 2 задержан на 700 мс, данные реальные. Сначала активен 3, затем самопроизвольно 2; повторено на 320, 390 и 1440 px.

**Последствие:** Меняются задание и адрес уже после выбора, набранный ответ рискует исчезнуть.

**Следующий шаг:** Отменять старое чтение или проверять идентификатор перехода до изменения состояния, адреса и DOM.

[`courses-v2.js:658`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L658-L685), [`courses-v2.js:888`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L888-L893)

### 013. P1 · Повторная попытка гостя истекает раньше самого урока

**Подтверждена · Курсы.** Тест с управляемыми часами: после ошибки и повтора гость возвращался к теории. Через 32 минуты повторное открытие вернуло тот же урок и снова ошибку «Занятие истекло».

**Последствие:** Указанный в сообщении способ восстановления не помогает вернуться к заданию.

**Следующий шаг:** Помещать замену в общую группу урока. При пропаже попытки восстанавливать её, не выдавая сломанную сессию.

[`CourseLearningService.cs:412`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L412-L419), [`CourseLearningService.cs:178`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L178-L179), [`GuestLearningStore.cs:64`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/GuestLearningStore.cs#L64-L82)

### 014. P1 · Завершение карточки слова перелистывает уже другое задание

**Подтверждена · Ученик · карточка слова.** На 390 px перевернуть слово на шаге 4 и нажать «Продолжить». Задержать успешный ответ /practice на 950 мс и перейти к шагу 2. Сначала виден шаг 2; после ответа без нажатия открывается шаг 3.

**Последствие:** Ученик прерывается посреди выбранного задания. Обработчик слова помечает текущий, а не исходный шаг в состоянии страницы. Изменение чужого зачёта в БД не подтверждено.

**Следующий шаг:** Перед обновлением интерфейса сверять текущий блок и подключённость его карточки, как в allowNext. Отдельно учесть переход при смене шага во время POST.

[`courses-v2.js:715`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L715-L721), [`courses-v2.js:744`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L744-L747), [`courses-v2.js:903`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L903-L906)

### 015. P1 · Зачёт теории приходит до первого показа материала

**Подтверждена · Ученик · учёт прогресса.** На 390 px открыть новый теоретический урок. У второго GET сессии после /next смоделировать 503. Виден только экран «Не удалось открыть курсы», текста не было. При возврате в программу урок уже завершён: 1/1, общий прогресс 1/3.

**Последствие:** Непрочитанный урок засчитывается и может быть пропущен при продолжении курса.

**Следующий шаг:** Сначала отобразить блок, затем отдельно зафиксировать просмотр или подтверждение. Сбой до отображения не должен давать зачёт.

[`courses-v2.js:676`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L676-L681)

### 016. P1 · Запоздалый ответ стирает следующее слово

**Подтверждена · Мои слова.** 390 px, замедленный ответ на добавление «дон — вода». Нажать «Отмена», снова открыть форму, ввести «фынг — стол». Первый ответ обнуляет поля и закрывает новую форму.

**Последствие:** Набранный второй черновик исчезает без предупреждения.

**Следующий шаг:** Различать открытия формы и версии черновика. После ответа сбрасывать только отправленную и с тех пор не изменённую форму.

[`my-words.js:108`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/my-words.js#L108-L132)

### 017. P1 · В ответ на сохранение может прийти версия из другой вкладки

**Подтверждена · Курсы.** В тесте между обновлением и чтением прошла вторая запись. Первое сохранение вернуло номер 2 вместо 1 и содержимое второй правки.

**Последствие:** Редактор принимает новый номер, не принимая чужие правки. Следующая автозапись может их затереть.

**Следующий шаг:** Вернуть именно записанную строку одной операцией UPDATE RETURNING. Проверить конфликт двух вкладок.

[`CourseRepository.cs:99`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/CourseRepository.cs#L99-L104), [`course-studio.js:84`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L84-L93)

### 018. P1 · После ошибки в причине форма возвращается с другим выбранным действием

**Подтверждена · Администрирование.** На тестовой карточке после отклонения слишком короткой причины выбор сбросился на первый вариант. Поле с причиной исчезло, хотя сообщение требовало её исправить.

**Последствие:** Вместо исправления текста администратор рискует подтвердить другое действие.

**Следующий шаг:** Проверять причину до подтверждения. При возврате сохранять выбор и причину, при отсутствии выбора оставлять нейтральное «Выберите действие».

[`Details.cshtml:9`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Areas/Admin/Views/Panel/Details.cshtml#L9-L22), [`admin.js:32`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/admin.js#L32-L52)

### 019. P1 · Редактор даёт добавить 51-й урок и перестаёт сохранять модуль

**Подтверждена · Редактор курса.** Создан корректный модуль из 50 уроков. Команда «Добавить урок» создала 51-й и перевела фокус в него. Только затем появилась ошибка «В модуле должно быть от 1 до 50 уроков».

**Последствие:** До удаления лишнего урока редактор не сохраняет весь черновик.

**Следующий шаг:** До изменения проверить лимиты в добавлении, копировании, импорте и переносе. На границе предложить новый модуль.

[`course-studio.js:111`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L111-L114), [`CourseAuthoringService.cs:89`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseAuthoringService.cs#L89-L110)

### 020. P1 · В карточке управления доступом вместо названия курса виден только автор

**Подтверждена · Администрирование.** Из списка курсов открыт черновик «Практика». Над кнопкой «Заблокировать курс» в карточке есть лишь имя автора «Проверка курсов». У черновика нет истории, где можно было бы проверить название.

**Последствие:** При нескольких курсах одного автора легко перепутать объект модерации.

**Следующий шаг:** Над формой показать название, автора, статус и версию; повторять название в подтверждении действия.

[`CourseHistory.cshtml:8`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Areas/Admin/Views/Panel/CourseHistory.cshtml#L8-L24)

### 021. P2 · Точный поиск не находит слово, сохранённое из «Пяти букв»

**Подтверждена · Мои слова.** В словаре видна пара «рувас — лиса». Ввести «рувас» или даже исходное «ру́вас» — в обоих случаях «Ничего не найдено». Контроль: по «лиса» и по «вас» карточка находится. Клиент и запрос убирают ударение, но ILIKE сравнивает с исходной строкой в БД.

**Последствие:** По отображаемому написанию невозможно найти часть осетинских слов.

**Следующий шаг:** Сопоставлять нормализованные поисковые значения обеих сторон, сохраняя исходную орфографию. Добавить проверку ввода с ударением и без.

[`word-display.js:1`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/word-display.js#L1-L2), [`WordReviewService.cs:23`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/WordReviewService.cs#L23-L25), [`WordReviewController.cs:61`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/WordReviewController.cs#L61-L65), [`WordReviewRepository.cs:117`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/WordReviewRepository.cs#L117-L125)

### 022. P2 · Смена модуля выбрасывает новое название урока

**Подтверждена · Редактор курса.** В «Настройках урока» введено «Приветствие и знакомство», затем выбран «Модуль 2». Диалог сам закрылся; урок переехал как «Урок 1», рядом написано «Все изменения сохранены».

**Последствие:** Автор теряет правку незаметно. В целевом модуле образовались два урока с одинаковым названием.

**Следующий шаг:** Применять название и модуль одной кнопкой «Сохранить». До этого не менять курс и не закрывать диалог.

[`course-studio.js:203`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L203-L211)

### 023. P2 · После конфликта версий статус обещает сохранение, которое уже не начнётся

**Подтверждена · Редактор курса.** После изменения версии черновика другая вкладка получает отказ. При следующей правке плашка меняется с «Не удалось сохранить» на «Сохраняем изменения…» и остаётся такой, хотя операция сразу прерывается.

**Последствие:** Автор может ждать впустую или принять локальные правки за сохраняемые.

**Следующий шаг:** До разрешения конфликта оставлять «Не сохранено: другая версия», не ставить таймер и держать доступной выгрузку правок.

[`course-studio.js:80`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L80-L94)

### 024. P2 · Зелёный `dotnet test` не запускает проверок платформы

**Подтверждена · Сборка и проверки.** На зафиксированной dev `dotnet test IronLanguage.slnx --no-restore -m:1` завершился кодом 0 без счётчика тестов: проверки — приложения `OutputType=Exe`; в solution только 4 из 10 серверных наборов. На commit также нет push-запусков GitHub Actions; в дереве нет workflow.

**Последствие:** Обычная проверка перед PR может выглядеть зелёной, хотя логика, БД и браузер не проверялись.

**Следующий шаг:** Один явно полный runner с чистой БД, обязательными стадиями браузера и отчётом по выполненным/пропущенным наборам; запускать его в CI.

[`IronLanguage.slnx:4`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.slnx#L4-L10), [`CourseVersionChecks.csproj:1`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/tests/CourseVersionChecks/CourseVersionChecks.csproj#L1-L8), [`package.json:1`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/package.json#L1-L34)

### 025. P2 · Сбой личного списка блокирует работающий общий каталог

**Подтверждена · Курсы · каталог.** У вошедшего ученика /courses: GET курсов 200, следом имитация 503 на /me/courses. Вместо полученных карточек весь экран сообщает, что курсы открыть нельзя.

**Последствие:** Достаточно сбоя необязательных меток записи, чтобы закрыть ученику доступ ко всем курсам.

**Следующий шаг:** Выводить уже полученный каталог, отдельно догружать статусы. При сбое оставить их неизвестными и дать локальный повтор.

[`courses-v2.js:195`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L195-L198), [`courses-v2.js:965`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L965)

### 026. P2 · При недоступном хранилище браузера не открываются три типа заданий

**Подтверждена · Задания · начало занятия.** В Chromium 320 px имитировать недоступный sessionStorage. В «Соотнесении», «Картинке и слове» и «Грамматике» создание сессии возвращает 200, но вместо упражнения остаётся карточка с текстом исключения. Контрольный «Выбор варианта» открывается.

**Последствие:** При запрете хранилища работоспособные задания недоступны, запуск повторяет запрос.

**Следующий шаг:** Не прерывать показ задания из-за необязательной записи: использовать память страницы, ограничить try/catch только хранилищем или убрать неиспользуемую запись.

[`matching.js:104`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/matching.js#L104-L119), [`picture.js:61`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/picture.js#L61-L75), [`grammar.js:53`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/grammar.js#L53-L71)

### 027. P2 · «Картинка и слово» принимает ответ без загрузившейся картинки

**Подтверждена · Задания · картинка.** На 320 и 390 px при ошибке изображения тестового задания видна надпись «Не удалось загрузить картинку». Ввод и «Проверить ответ» активны, сервер принял попытку и вернул оценку. Локального повтора загрузки нет.

**Последствие:** Можно потратить попытку на угадывание без самого условия.

**Следующий шаг:** До события load не оценивать ответ. При ошибке дать «Загрузить ещё раз» без новой попытки, сохранить ввод.

[`picture.js:28`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/picture.js#L28-L44), [`picture.js:96`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/picture.js#L96-L116), [`picture.js:124`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/picture.js#L124-L133)

### 028. P2 · «К списку курсов» не сохраняет поиск и позицию модератора

**Подтверждена · Администрирование.** Из поиска по «Практика» открыта карточка, затем выполнен возврат по ссылке. В ней нет поискового запроса, статуса и страницы. Переход вернул общий список.

**Последствие:** При обработке подборки курсов приходится заново вводить запрос и листать результаты.

**Следующий шаг:** Передавать состояние фильтров и страницу в карточку и восстанавливать выбранную строку при возврате.

[`Courses.cshtml:27`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Areas/Admin/Views/Panel/Courses.cshtml#L27-L29), [`CourseHistory.cshtml:8`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Areas/Admin/Views/Panel/CourseHistory.cshtml#L8)

### 029. P2 · Из журнала действий нельзя вернуться к изменённому курсу

**Подтверждена · Администрирование.** В двух тестовых записях изменения доступа к курсу клик по цели открывает не курс, а карточку пользователя. Оба перехода дали 404.

**Последствие:** Проверяющему приходится заново искать курс, вместо того чтобы сверить результат действия.

**Следующий шаг:** Выбирать ссылку и подпись по типу объекта: курс, пользователь, упражнение. При удалённой цели показать некликабельную подпись.

[`Audit.cshtml:5`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Areas/Admin/Views/Panel/Audit.cshtml#L5), [`CourseAdministrationRepository.cs:38`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/CourseAdministrationRepository.cs#L38)

### 030. P2 · На узком экране не видно показателей гостевого обучения

**Подтверждена · Администрирование.** В сводке администратора при 320 px таблица шириной 520 px помещена в область около 220 px. Видны только раздел, просмотры и край следующего заголовка; для ключевых показателей нужна боковая прокрутка без подсказки.

**Последствие:** Сопоставить гостевые старты и завершения с разделом на телефоне трудно.

**Следующий шаг:** Показывать показатели под названием раздела либо закреплять первую колонку и явно обозначать боковую прокрутку.

[`Index.cshtml:36`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Areas/Admin/Views/Panel/Index.cshtml#L36-L39), [`admin.css:77`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/css/admin.css#L77-L79)

### 031. P2 · По опубликованному названию нельзя найти курс, если автор переименовал черновик

**Подтверждена · Администрирование.** В изолированной базе опубликован курс «Крылатые выражения». Название только в черновике заменено на «Мудрые слова». В фильтре «Опубликованные» поиск по первому названию пуст, второе найдено со статусом «Опубликован».

**Последствие:** Администратор не находит курс по обращению ученика и видит не ту версию названия.

**Следующий шаг:** Искать по обеим версиям. Для опубликованных курсов указывать видимое ученику название и рядом отмечать новое название черновика.

[`PanelController.cs:59`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Areas/Admin/Controllers/PanelController.cs#L59-L70), [`Courses.cshtml:25`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Areas/Admin/Views/Panel/Courses.cshtml#L25-L29)

### 032. P2 · Упражнения без названия нельзя открыть из списка модерации мышью или касанием

**Подтверждена · Администрирование.** На синтетических записях аудиопазла, соотнесения и диалога ссылка строится только из пустого названия: у трёх ссылок ширина 0, нет и доступного имени.

**Последствие:** Нельзя выбрать старый материал для назначения владельца или просмотра доступа.

**Следующий шаг:** Давать резервное название из типа и короткого номера, сделать видимой ссылку «Открыть» для каждой строки.

[`CourseMaterials.cshtml:10`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Areas/Admin/Views/Panel/CourseMaterials.cshtml#L10-L16), [`CourseAdministrationRepository.cs:44`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/CourseAdministrationRepository.cs#L44-L57)

### 033. P2 · В счётчике материалов отсутствуют грамматика и группировка

**Подтверждена · Админка.** Добавили по одному опубликованному материалу обоих типов. Запрос сводки не вернул ни одной строки этих типов.

**Последствие:** Администратор не видит фактический состав каталога.

**Следующий шаг:** Учесть обе коллекции во всех статусах и проверить подписи в сводке.

[`AdminRepository.cs:89`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/AdminRepository.cs#L89-L102)

### 034. P2 · Сводка и карточка ученика не видят новые пройденные уроки

**Подтверждена · Админка.** В тестовой БД есть 1 завершённый урок текущего формата. В сводке за неделю и профиле администратора по 0: оба запроса читают только прежние LessonRuns.

**Последствие:** Администратор недооценивает использование курсов.

**Следующий шаг:** Включить завершённые CourseLessonSessions, отдельно сверить старый формат и исключить двойной учёт.

[`AdminRepository.cs:65`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/AdminRepository.cs#L65-L69), [`AdminRepository.cs:82`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/AdminRepository.cs#L82-L87), [`CourseLearningRepository.cs:170`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/CourseLearningRepository.cs#L170-L176)

### 035. P2 · Просмотр карточки слова оценивается как правильный ответ

**Подтверждена · Аналитика.** На тестовом уроке с единственной карточкой «Слово» переход дальше без вопроса дал 1 попытку и 100% верных первых ответов.

**Последствие:** Показатель знаний завышается простым просмотром.

**Следующий шаг:** Отмечать ознакомление как пройденный шаг без оценки правильности и исключать из точности.

[`CoursePractice.cs:109`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CoursePractice.cs#L109-L112), [`CourseLearningService.cs:434`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L434-L439), [`CourseAnalytics.cs:87`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseAnalytics.cs#L87-L91)

### 036. P2 · У гостевого урока учитывается старт, но не завершение

**Подтверждена · Аналитика.** После полного прохождения двух блоков гостем в тесте в очереди аналитики только lessons.start, без lessons.complete.

**Последствие:** Даже полностью пройденное занятие выглядит брошенным.

**Следующий шаг:** Отправлять событие один раз при первом завершении гостевого урока, не учитывая предпросмотр автора.

[`GuestLearningStore.cs:98`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/GuestLearningStore.cs#L98-L105), [`CourseLearningService.cs:486`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L486-L495), [`AnalyticsService.cs:10`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/AnalyticsService.cs#L10-L16)

### 037. P2 · «Открыть оригинал» ведёт к удалённому уроку и показывает ложное пустое состояние

**Подтверждена · Библиотека уроков.** Сохранить «Культура Осетии» в библиотеку, затем удалить только этот урок из курса с двумя уроками. При переходе библиотека всё ещё обещает оригинал. В дереве есть «Урок 2», в центре «Начните с первого урока». Проверяется только наличие курса.

**Последствие:** Автор видит противоречивое состояние и может начать восстанавливать не тот урок.

**Следующий шаг:** Проверять существование пары курс–урок. Подписывать недоступный источник, а по старой ссылке открывать первый существующий урок с пояснением.

[`CoursesController.cs:29`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/CoursesController.cs#L29-L36), [`course-studio.js:15`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L15-L16), [`course-studio.js:458`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L458-L463)

### 038. P2 · При сетевом сбое библиотека одновременно показывает ошибку и «Загружаем уроки…»

**Подтверждена · Библиотека уроков.** В «Преподавании» один раз прерван запрос списка уроков. После ответа об ошибке осталась надпись загрузки, а после успешного повторного выбора вкладки поверх загруженного результата по-прежнему написано «Failed to fetch».

**Последствие:** Нет понятного состояния и действия «Повторить».

**Следующий шаг:** Управлять загрузкой, ошибкой и результатом из одного места внутри вкладки. Добавить «Повторить» и очищать ошибку после успешной загрузки.

[`courses-v2.js:355`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L355-L369), [`courses-v2.js:22`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L22-L24)

### 039. P2 · Вход из уже открытого задания не возвращает к этому вопросу

**Подтверждена · Вход · возврат к заданию.** Главная → «Начать заниматься» → «Выбор варианта ответа» → открыть вопрос, отметить вариант и войти в существующую учётную запись. На 320/390 px через «Войти, чтобы сохранять» открывается лишь список /choice, без выбора. На 1440 px через «Войти» в шапке открывается /.

**Последствие:** Прямо во время работы теряется контекст, приходится заново искать материал.

**Следующий шаг:** Формировать одинаковую безопасную ссылку возврата с идентификатором материала; после входа открыть нужное задание. Если перенос гостевого ответа не поддержан, предупредить заранее.

[`_Layout.cshtml:83`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Views/Shared/_Layout.cshtml#L83-L92), [`listening.js:38`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/listening.js#L38-L50), [`AccountController.cs:33`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/AccountController.cs#L33-L40)

### 040. P2 · Номер шага сбрасывает клавиатурный фокус

**Подтверждена · Доступность · урок.** На кнопке шага 3 нажать Enter. Вопрос становится текущим, но document.activeElement после перерисовки — BODY на всех трёх ширинах.

**Последствие:** Ученик с клавиатурой теряет место, новый вопрос не получает фокус.

**Следующий шаг:** После прямого перехода по номеру переводить фокус на видимый заголовок нового задания или выбранный шаг.

[`courses-v2.js:824`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L824-L828), [`courses-v2.js:888`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L888-L893)

### 041. P2 · Декоративная акварель на главной и в каталоге использует слишком крупные PNG

**Подтверждена · Загрузка страниц.** Псевдоэлемент ниже первого экрана на десктопной главной использует `book.png` 1 501 399 байт (1254×1254 в рамке 180×200). Декоративный фон заголовка каталога на dev — 3 117 094 байта. Это размер статических файлов, не замер LCP; каталог также затрагивает PR #154.

**Последствие:** Эти рисунки не нужны, чтобы начать основной сценарий, но занимают трафик первого визита.

**Следующий шаг:** Сохранить акварель, раздать несколько размеров с WebP и лениво загружать нижнюю иллюстрацию. Контролировать бюджет на слабой сети отдельно от PR #154.

[`home-reading.css:6`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/css/home-reading.css#L6-L19), [`sections-green.css:317`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/css/sections-green.css#L317)

### 042. P2 · Общие страницы загружают редакторские стили даже без редактора

**Подтверждена · Загрузка страниц.** В общей Razor-оболочке 10 безусловных тегов stylesheet: 152 293 байта исходников, из них 27 062 — `editor.css`; правила нужны не всем маршрутам. Это размер файлов, не замер сети.

**Последствие:** Гостевая главная и другие простые страницы ждут лишние CSS-запросы на холодном кэше.

**Следующий шаг:** Выделить небольшой общий CSS и подключать редакторские/аватарные стили по экрану; снять сравнительный холодный прогон без визуальных регрессий.

[`_Layout.cshtml:8`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Views/Shared/_Layout.cshtml#L8-L20)

### 043. P2 · Запоздавшее автосохранение откатывает ответ

**Подтверждена · Задания.** В тесте более старый набор из одного слова пришёл после более нового из двух. В БД остался вариант из одного слова, оба сохранения приняты.

**Последствие:** После перезагрузки на нестабильной связи часть ответа может исчезнуть.

**Следующий шаг:** Передавать и проверять номер редакции попытки, а не длину ответа: осознанное удаление должно работать.

[`Repositories.cs:210`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/Repositories.cs#L210-L212), [`LearningService.cs:170`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/LearningService.cs#L170-L178)

### 044. P2 · Одновременный запуск создаёт две активные попытки

**Подтверждена · Задания.** На PostgreSQL два параллельных старта одного упражнения оставили 2 активные попытки. После ответа снова нашлась незаконченная.

**Последствие:** После завершения упражнения ученик может увидеть старый черновик как текущий.

**Следующий шаг:** Гарантировать одну активную самостоятельную попытку на ученика и упражнение. При конфликте загружать уже созданную.

[`LearningService.cs:47`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/LearningService.cs#L47-L54), [`Repositories.cs:205`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/Repositories.cs#L205-L209), [`AdamDbContext.cs:123`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/AdamDbContext.cs#L123)

### 045. P2 · Видеопазл после «Сбросить» предлагает отправить пустую фразу

**Подтверждена · Задания · видеопазлы.** На 390 px собрать обе части фразы и имитировать 503 при автопроверке. Нажать «Сбросить». При «Слово 1 из 2» всё ещё активна «Отправить ответ», по ней уходит POST c tokenIndices:[]. Зачёт на сервере не проверялся.

**Последствие:** Пользователь отправляет пустой ответ вместо повтора проверки исходной фразы.

**Следующий шаг:** После сброса скрыть ручной повтор, очистить прошлую ошибку и проверять полноту пазла непосредственно перед POST.

[`practice.js:220`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/practice.js#L220-L224), [`practice.js:238`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/practice.js#L238-L244), [`practice.js:300`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/practice.js#L300-L304)

### 046. P2 · Множественный выбор теряет черновик при переключении шага

**Подтверждена · Задания · выбор варианта.** В уроке на шаге 3 отметить «Второй», перейти на шаг 4 и обратно. Было [нет, да, нет], стало [нет, нет, нет] без предупреждения. Три ширины, без сбоя сети.

**Последствие:** Ученик не может заглянуть в объяснение, не начиная свой ответ заново.

**Следующий шаг:** Хранить непроверенный выбор по блоку и попытке на время сессии, сбрасывать после отправки или смены задания.

[`listening.js:46`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/listening.js#L46), [`listening.js:64`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/listening.js#L64-L69), [`listening.js:97`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/listening.js#L97-L101), [`courses-v2.js:824`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L824-L827)

### 047. P2 · В «Форме слова» можно потратить обе попытки на один и тот же уже отклонённый ответ

**Подтверждена · Задания · грамматика.** В уроке на 390 px выбрать неверный вариант «Б». Он отмечен и заблокирован. Перейти с шага 8 на 7 и обратно: подсказка осталась, но «Б» снова доступен без отметки ошибки. Повторный выбор того же «Б» завершает задание как вторую ошибку.

**Последствие:** Вернувшись к заданию, ученик теряет единственную оставшуюся попытку на уже исключённый ответ.

**Следующий шаг:** Вместе с подсказкой восстанавливать отмеченный неверный вариант и блокировать его до новой попытки. Проверить и повторную отрисовку, и сбой сети.

[`grammar.js:201`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/grammar.js#L201-L210), [`grammar.js:253`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/grammar.js#L253-L267), [`grammar.js:271`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/grammar.js#L271-L277)

### 048. P2 · Во время проверки можно подменить отображаемый ответ новым вводом

**Подтверждена · Задания · картинка.** Отправить «слово». Пока ответ сервера задержан на 850 мс, исправить ввод на «Ӕ». В ответе сервера оценено «слово», а поле блокируется на «Ӕ» рядом с сообщением «Пока неверно. Правильное слово: „Ӕ“». 320/390 px.

**Последствие:** Ученик видит собственный правильный вариант как ошибочный.

**Следующий шаг:** Сразу после отправки фиксировать введённое значение, блокировать поле и дополнительные клавиши до ответа. При ошибке сети восстанавливать редактирование.

[`picture.js:137`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/picture.js#L137-L157), [`picture.js:188`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/picture.js#L188-L195)

### 049. P2 · Истёкшая попытка «Соотнесения» открывает общий каталог внутри урока

**Подтверждена · Задания · соотнесение.** В уроке на 390 px соединить пару и смоделировать 404 на /practice. Исчезает игровое поле, в этом же блоке показывается список из /matching c карточкой и значком копирования. Нажатие на карточку не запрашивает новую сессию.

**Последствие:** Непонятно, куда пропали пары. Выбор из каталога снова открывает старое упражнение вместо восстановления урока.

**Следующий шаг:** Для embedded не вызывать back() автономного задания, предложить перечитать блок или перейти к программе курса.

[`matching.js:201`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/matching.js#L201-L210), [`matching.js:295`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/matching.js#L295-L302), [`courses-v2.js:775`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L775-L785)

### 050. P2 · Кнопка «Ӕ» помнит клетку от другого кроссворда

**Подтверждена · Кроссворды.** 320 px: в №2 нажать на 3-ю строку, 5-й столбец. «Все кроссворды» → №1 → «Ӕ», не выбирая клетку. Буква попадает третьей в «Сын». При чистом открытии она первая.

**Последствие:** Ученик видит букву не там, где начинает слово.

**Следующий шаг:** Сбрасывать activeKey при смене уровня или хранить его только в черновике конкретного кроссворда.

[`crosswords.js:229`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/crosswords.js#L229-L246)

### 051. P2 · Системное «Назад» теряет введённые буквы

**Подтверждена · Кроссворды.** Из «Игр» открыть кроссворд №1 и ввести букву. «Все кроссворды» → №1 сохраняет ввод. Системное «Назад» возвращает в «Игры»; после перехода вперёд и повторного выбора №1 буквы нет.

**Последствие:** Вместо списка игрок выходит из кроссвордов и теряет непроверенную работу.

**Следующий шаг:** Добавить запись истории при открытии уровня и сохранять черновик по пользователю, номеру и версии до выхода.

[`crosswords.js:6`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/crosswords.js#L6-L11), [`crosswords.js:229`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/crosswords.js#L229-L238), [`crosswords.js:264`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/crosswords.js#L264-L268)

### 052. P2 · У широкой сетки обрезаны правые столбцы без видимой подсказки

**Подтверждена · Кроссворды.** 320 px, №8 «Дикие животные»: ширина сетки 379 px при окне 266 px. Видна часть крайней клетки. Прокрутка возможна, подсказка о ней дана только в aria-label.

**Последствие:** Не сразу понятно, где продолжить ответ, с какого края есть ещё клетки.

**Следующий шаг:** Явно показывать доступную прокрутку по краям и сдвигать сетку к выбранному слову, не уменьшая цели до нечитаемых.

[`crosswords.css:31`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/css/crosswords.css#L31-L32), [`Index.cshtml:16`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Views/Crosswords/Index.cshtml#L16)

### 053. P2 · Каталог загружает со всеми карточками полное содержание курсов на сервер

**Подтверждена · Курсы.** Статика: Published извлекает все версии со снимками без разбивки на страницы. Для карточки разбирается полный текст снимка.

**Последствие:** Память и время ответа зависят от объёма всех опубликованных уроков, даже если на экране один курс.

**Следующий шаг:** Сохранять краткую сводку при публикации. Выбирать карточки страницами, рассчитывать прогресс для нужной страницы.

[`CourseLearningRepository.cs:78`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/CourseLearningRepository.cs#L78-L79), [`CoursesController.cs:137`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/CoursesController.cs#L137-L143), [`CoursesController.cs:154`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/CoursesController.cs#L154-L159)

### 054. P2 · Сервис версии курса и само занятие показывают разные публикации

**Подтверждена · Курсы.** После обновления курса на тестовой БД метод версии ученика вернул v1, а источник уроков и личного списка выбрал v2.

**Последствие:** Клиент, сверяющий версию перед продолжением, получает устаревшие сведения о программе.

**Следующий шаг:** Явно развести версию при записи и текущую версию курса. Для продолжения использовать одну и ту же текущую.

[`CourseEnrollmentsApiController.cs:18`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/CourseEnrollmentsApiController.cs#L18-L23), [`CourseRepository.cs:166`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/CourseRepository.cs#L166-L170), [`CourseLearningRepository.cs:80`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/CourseLearningRepository.cs#L80-L92)

### 055. P2 · Сокращённый курс получает 100% без даты завершения

**Подтверждена · Курсы.** В тесте сделали из 1/2 блоков 1/1, удалив непройденный. Прогресс стал 100%, даты окончания нет. После расширения статус «В процессе», а не «Есть новые блоки».

**Последствие:** Ученику и автору трудно отличить доработанный курс от никогда не законченного.

**Следующий шаг:** Согласовать правило зачёта при смене программы и сохранять первую дату достижения 100%, в том числе при публикации.

[`CourseLearningService.cs:92`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L92-L109), [`CourseAnalytics.cs:34`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseAnalytics.cs#L34-L40), [`CourseAnalytics.cs:79`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseAnalytics.cs#L79-L82)

### 056. P2 · «Мои курсы» с завершающим слешем открывают противоположную вкладку

**Подтверждена · Курсы · адреса.** Ученик на 320 px: /my-courses показывает «Мои курсы», а /my-courses/ и /MY-COURSES доходят до приложения, но выводят «Каталог курсов».

**Последствие:** Закладка или ссылка выглядит рабочей, но вместо личного списка открывает общий.

**Следующий шаг:** Согласовать маршрутизацию сервера и клиента: нормализовать завершающий слеш и регистр статических сегментов либо перенаправить на канонический URL.

[`courses-v2.js:957`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L957-L964)

### 057. P2 · Поиск курса различает одинаково выглядящие Æ и Ӕ

**Подтверждена · Курсы · осетинский поиск.** Ввести «Первые слова Æ» с латинской U+00C6 — 0 карточек, заменить на кириллическую U+04D4 — одна. 320/390/1440 px.

**Последствие:** Раскладка и копирование из внешних материалов скрывают существующий курс.

**Следующий шаг:** Одинаково нормализовать Æ/æ → Ӕ/ӕ в запросе и названии до сравнения, не меняя оригинал.

[`courses-v2.js:386`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L386-L388)

### 058. P2 · Одна пара появляется в словаре дважды

**Подтверждена · Мои слова.** В теме «Семья» выбрать «Не знаю» для «фырт — сын», затем добавить вручную ровно эту же пару. Видны две записи «Изучаю», счётчик = 2.

**Последствие:** Один материал занимает две карточки с независимым прогрессом.

**Следующий шаг:** Перед ручным добавлением искать нормализованную пару среди всех сохранённых слов ученика; значения с разным переводом не объединять.

[`WordReviewRepository.cs:156`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/WordReviewRepository.cs#L156-L168)

### 059. P2 · Ошибка удаления не видна у удаляемого слова

**Подтверждена · Мои слова.** 390 px, 76 слов: у последней строки страницы подтвердить удаление при сетевом сбое. Окно закрылось, строка осталась, сообщение появилось на 1565 px выше экрана. В чтении при сбое «В мой словарь» статус оказался на y=888 при высоте 844.

**Последствие:** Нельзя понять, сохранилось ли изменение, не прокручивая другой участок страницы.

**Следующий шаг:** Оставлять сообщение и повтор рядом с действием: в диалоге удаления или в панели слова.

[`my-words.js:135`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/my-words.js#L135-L139), [`reading.js:49`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/reading.js#L49-L55), [`Reading.cshtml:38`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Views/Practice/Reading.cshtml#L38-L42)

### 060. P2 · После сбоя на второй странице остаётся указатель первой

**Подтверждена · Мои слова.** При 76 словах нажать «Далее» и прервать загрузку списка. URL уже ?page=2, а под ошибкой остались «1 / 3» и «Далее» на ту же вторую страницу.

**Последствие:** Навигация указывает не ту страницу и не позволяет вернуться кнопкой «Назад» списка.

**Следующий шаг:** При сбое очищать старую разбивку или атомарно возвращать URL и список к последнему успешному состоянию.

[`my-words.js:50`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/my-words.js#L50-L56), [`my-words.js:78`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/my-words.js#L78-L85)

### 061. P2 · Системное «Назад» пропускает список текущего типа заданий

**Подтверждена · Навигация · отдельные задания.** На 390 px открыть /exercises → «Выбор варианта ответа» → конкретную карточку, отметить ответ и нажать браузерное «Назад». Возврат на /exercises, не к списку вопросов. На 320 px аналогично воспроизведено на восьми типах занятий.

**Последствие:** Поведение отличается от «К списку»: пользователь теряет место в выбранном разделе.

**Следующий шаг:** Создавать запись истории при переходе из списка к карточке, восстанавливать список и место карточки на popstate. Проверить и прямые ссылки.

[`listening.js:38`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/listening.js#L38-L50), [`listening.js:167`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/listening.js#L167-L177), [`practice.js:73`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/practice.js#L73-L89), [`practice.js:289`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/practice.js#L289-L299)

### 062. P2 · Пустая игра ведёт обратно в «Игры», а не за словами

**Подтверждена · Подбор пар.** У вошедшего новичка /game требует два слова. В карточке и над ней одинаковое «К играм».

**Последствие:** Чтобы запустить первую партию, приходится самостоятельно искать, где взять слова.

**Следующий шаг:** Из пустой карточки вести в выбор темы и предлагать вернуться после двух разных переводов.

[`Game.cshtml:3`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Views/Practice/Game.cshtml#L3-L7), [`Game.cshtml:19`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Views/Practice/Game.cshtml#L19), [`game.js:149`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/game.js#L149-L156)

### 063. P2 · Для слов одной карточки выполняются отдельные запросы

**Подтверждена · Производительность.** Перехватчик запросов EF зафиксировал 10 чтений при открытии существующей попытки с 8 словами, из них 8 обращений к таблице слов.

**Последствие:** Время открытия растёт с каждым связанным словом.

**Следующий шаг:** Вызвать существующий WordsByIds один раз и сохранить порядок, включая повторяющиеся слова.

[`LearningService.cs:61`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/LearningService.cs#L61-L69), [`Repositories.cs:111`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/Repositories.cs#L111-L121)

### 064. P2 · Подсчёт прогресса заново разбирает весь курс для каждого урока

**Подтверждена · Производительность.** Тест .NET на одном снимке 217 КБ, 50 уроков: за один расчёт выделено 0,38 МБ для одного сеанса и 9,57 МБ для 50. Это объём выделений, не пиковая память.

**Последствие:** На длинных курсах расчёт для всего класса создаёт много временных объектов.

**Следующий шаг:** Один раз разобрать каждую версию и индексировать уроки и отпечатки блоков на время расчёта.

[`CourseLearningService.cs:17`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L17-L18), [`CourseLearningService.cs:51`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseLearningService.cs#L51-L64), [`CourseAnalytics.cs:32`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseAnalytics.cs#L32-L37)

### 065. P2 · Проверка материалов повторяет запрос для каждого блока

**Подтверждена · Производительность.** Тестовый черновик со ссылкой на одно задание в 12 блоках вызвал 13 запросов чтения. Проверка доступности выполняется внутри цикла.

**Последствие:** Чем больше черновик, тем дольше каждое автосохранение.

**Следующий шаг:** Загрузить доступность уникальных пар «тип + ID» одним запросом в пределах сохранения.

[`CourseAuthoringService.cs:152`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseAuthoringService.cs#L152-L160), [`CourseAuthoringService.cs:203`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseAuthoringService.cs#L203-L211)

### 066. P2 · «Отмена» не возвращает сохранённое имя после ошибки

**Подтверждена · Профиль.** Очистить имя «Ученик», нажать «Сохранить», дождаться «Введите имя», нажать «Отмена» и заново открыть редактор. В профиле «Ученик», в форме по-прежнему пусто и красная ошибка.

**Последствие:** При следующем открытии человек видит отвергнутый ввод вместо сохранённых данных.

**Следующий шаг:** При отмене восстанавливать последнее сохранённое имя, очищать ошибку и aria-invalid, а не только form.reset() до ошибочного значения.

[`profile.js:18`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/profile.js#L18-L24), [`Profile.cshtml:63`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Views/Account/Profile.cshtml#L63-L68)

### 067. P2 · Предпросмотр аватара предлагает неработающий повтор

**Подтверждена · Профиль.** При выборе «Круглое» прервать загрузку изображения. После восстановления сети следовать совету «Выберите деталь ещё раз»: повторный выбор этой же детали даёт 0 запросов, изображение остаётся пустым.

**Последствие:** Пользователю приходится менять внешность на другую и обратно или перезагружать страницу.

**Следующий шаг:** Добавить явное «Повторить» с повторной загрузкой текущей конфигурации, не полагаясь на change выбранной радиокнопки.

[`avatar-editor.js:14`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/avatar-editor.js#L14-L18), [`avatar-editor.js:36`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/avatar-editor.js#L36-L39)

### 068. P2 · На десктопе вся осетинская клавиатура ниже первого экрана

**Подтверждена · Пять букв.** При 1440×900 клавиатура занимает y=893–1011, верхний отступ 8 px, поэтому даже первый ряд клавиш не виден.

**Последствие:** Трудно обнаружить, как набрать Ӕ без подходящей раскладки компьютера.

**Следующий шаг:** Вычитать высоту шапки и заголовка из высоты игрового поля; для 900 px проверить сетку и все ряды без прокрутки.

[`wordle.css:96`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/css/wordle.css#L96-L100), [`wordle.js:34`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/wordle.js#L34-L43)

### 069. P2 · После закрытия итога дня нельзя открыть его снова из игры

**Подтверждена · Пять букв.** Завершить 6 попыток и закрыть результат. Из доступных действий вне клавиатуры остаётся «Статистика», без самого ответа, перевода, сохранения и отправки. Перезагрузка возвращает итог.

**Последствие:** Закрыв панель, ученик лишается перевода и возможности сохранить слово до перезагрузки.

**Следующий шаг:** В завершённом состоянии оставить кнопку «Результат дня», открывающую ту же панель.

[`wordle.js:145`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/wordle.js#L145-L153), [`wordle.js:217`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/wordle.js#L217-L223), [`wordle.js:236`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/wordle.js#L236-L241)

### 070. P2 · Статус букв обозначен только цветом

**Подтверждена · Пять букв.** После «СӔКӔР» статусы ячеек и экранных клавиш различаются заливками. Расшифровка есть в aria-label, но не видна в поле.

**Последствие:** Новичку либо человеку с нарушением цветоразличения трудно понять, какую букву переставить, а какую исключить.

**Следующий шаг:** Сопроводить цвет разными маркерами и дать короткую легенду при первом ходе.

[`wordle.js:90`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/wordle.js#L90-L106), [`wordle.css:21`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/css/wordle.css#L21-L23)

### 071. P2 · Enter на экранной букве проверяет слово вместо ввода буквы

**Подтверждена · Пять букв.** На 1440 px дать фокус кнопке «А» и нажать Enter: поле пустое, появляется «Нужно пять букв».

**Последствие:** Клавиатурный выбор отдельной буквы не соответствует нажатию той же кнопки мышью.

**Следующий шаг:** Не перехватывать Enter на кнопках букв. Отправлять попытку из поля или через кнопку «Ввод».

[`wordle.js:184`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/wordle.js#L184-L196)

### 072. P2 · Инструкция к импорту диалогов ссылается на удалённый флаг редактора

**Подтверждена · Развёртывание.** Документация советует `Users.IsEditor`, но миграция Identity переносит роль и удаляет этот столбец. Статически подтверждено; не выполнялась запись в БД.

**Последствие:** При настройке свежей базы по документации назначение роли для публикации учебных диалогов не сработает.

**Следующий шаг:** Использовать существующий путь через `admin-grant` и выдачу роли Editor в админке. Проверить инструкцию с чистой схемой.

[`DEVELOPMENT.md:44`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/docs/DEVELOPMENT.md#L44-L65), [`20261107193635_AdminIdentityAndAnalytics.cs:282`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/Migrations/20261107193635_AdminIdentityAndAnalytics.cs#L282-L291)

### 073. P2 · В «Соотнесении» доступно больше пар, чем можно сохранить

**Подтверждена · Редактор заданий.** В редакторе при явном ограничении 2–10 пар появилась 11-я строка. «Добавить пару» и «Добавить слово» не учитывают границы; сервер отклоняет больше 10 пар и больше 5 отвлекающих слов.

**Последствие:** Лишняя работа становится заметна лишь при сохранении; автор вынужден убирать введённое.

**Следующий шаг:** Показывать число оставшихся мест и отключать добавление на лимите, как в «Группировке».

[`matching-builder.js:100`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/matching-builder.js#L100-L107), [`MatchingScript.cs:95`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/MatchingScript.cs#L95), [`MatchingScript.cs:121`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/MatchingScript.cs#L121)

### 074. P2 · Когда книга превышает лимит, сообщение советует добавить ещё одну главу

**Подтверждена · Редактор книг.** В браузере удалось добавить 101 заполненную главу. При сохранении получено «Добавьте хотя бы одну главу». В другом тесте длинная глава с названием и текстом, превышающим 10 000 токенов, вызвала «У каждой главы должны быть название и текст».

**Последствие:** Автор не понимает, что следует разделить текст или сократить число глав, и остаётся без сохранённого черновика.

**Следующий шаг:** Разделить проверки пустоты и превышения лимита, указать проблемную главу и сколько нужно сократить. Не предлагать 101-ю главу.

[`EditorWorkflowController.cs:502`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/EditorWorkflowController.cs#L502-L508), [`editor.js:465`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/editor.js#L465-L470), [`editor.js:486`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/editor.js#L486)

### 075. P2 · Новую главу на телефоне приходится искать вручную

**Подтверждена · Редактор книг.** На 320×568 после «Добавить главу» начало новой секции оказалось на 1296 px от верха видимой области. Фокус остался на прежней кнопке, сообщения о создании нет.

**Последствие:** Можно добавить несколько лишних глав, пока непонятно, сработала ли команда.

**Следующий шаг:** После вставки прокручивать к новой главе, фокусировать название и сообщать номер главы.

[`editor.js:446`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/editor.js#L446-L452), [`editor.js:486`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/editor.js#L486)

### 076. P2 · Диалог модуля молча игнорирует пустое название

**Подтверждена · Редактор курса.** Открыть добавление модуля, стереть текст или оставить пробелы, нажать «Продолжить». Не появилось ни ошибки, ни выделения поля; фокус остался на кнопке. У переименования та же ранняя проверка.

**Последствие:** Особенно на телефоне кнопка выглядит сломанной.

**Следующий шаг:** Под полем показать «Укажите название модуля», обозначить ошибку для экранного диктора и вернуть фокус в поле.

[`course-studio.js:140`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L140-L153), [`course-studio.js:25`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L25-L34)

### 077. P2 · Пока отправляется обложка, можно опубликовать курс без неё

**Подтверждена · Редактор курса.** В тесте задержана загрузка на 3 секунды. После «Применить кадр» интерфейс показал «Все изменения сохранены» и разрешил публикацию. В опубликованной версии нет обложки, а после загрузки в черновике она есть. Переход на «Программу» во время загрузки и вовсе молча отменяет её.

**Последствие:** Автор считает курс готовым, а ученики видят другую карточку.

**Следующий шаг:** Показывать состояние отправки, ждать сохранения обложки перед публикацией. Не прерывать загрузку при смене вкладки без согласия.

[`course-studio.js:65`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L65-L66), [`course-studio.js:589`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L589-L610), [`course-studio.js:629`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L629-L630), [`course-studio.js:390`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L390-L396)

### 078. P2 · После переименования меню урока продолжает называться по-старому

**Подтверждена · Редактор курса.** Сменить «Урок 1» на «Введение» в основном поле и дождаться сохранения. Текст в списке уже новый, но кнопка в том же ряду хранит доступное имя «Действия с уроком Урок 1» и старую подсказку.

**Последствие:** Пользователь экранного диктора может открыть действия не с тем уроком.

**Следующий шаг:** Одновременно с текстом строки обновлять aria-label и title меню. Проверять изменённое имя без перезагрузки.

[`course-studio.js:441`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L441-L445), [`course-studio.js:479`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L479-L480)

### 079. P2 · При ошибке сохранения кнопка «Создать упражнение» будто не срабатывает

**Подтверждена · Редактор курса.** Ввести только пробелы в названии урока, открыть «Добавить блок» → «Собери фразу» → «Создать упражнение». Сохранение отклонено, ошибка показана на затемнённой странице за диалогом. В самом диалоге нет пояснения или выхода к ошибочному полю.

**Последствие:** Автор не видит, почему не переходит к созданию задания; при открытом диалоге форма под ним недоступна.

**Следующий шаг:** Показать сообщение внутри диалога и кнопку «Исправить название урока», возвращающую фокус к полю.

[`course-studio.js:264`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L264-L268), [`courses-v2.js:22`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L22-L23), [`courses-v2.js:45`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L45)

### 080. P2 · Уже архивированный курс можно только архивировать повторно

**Подтверждена · Редактор курса.** В курсе со статусом «В архиве» в меню снова есть «Архивировать курс», команды возврата нет, «Опубликовать» выключено. При первом архивировании не сказано, можно ли отменить действие.

**Последствие:** Автор не может сам вернуть курс в каталог после случайного выбора.

**Следующий шаг:** Убрать повторную команду и добавить «Вернуть из архива». Если архив окончательный, прямо предупредить об этом до подтверждения.

[`course-studio.js:65`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L65-L67), [`course-studio.js:685`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/course-studio.js#L685-L690), [`CourseLearningRepository.cs:179`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/CourseLearningRepository.cs#L179-L180)

### 081. P2 · При пересборке каждой книги заново загружаются все словоформы

**Подтверждена · Словарь.** Статика: цикл по книгам и черновикам вызывает Prepare отдельно, каждый вызов Matches читает весь активный индекс.

**Последствие:** Время импорта растёт вместе с числом книг, а длинная транзакция удерживает ресурсы.

**Следующий шаг:** Построить индекс один раз на импорт, повторно использовать его для глав и черновиков.

[`DictionaryService.cs:104`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/DictionaryService.cs#L104-L110), [`DictionaryService.cs:223`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/DictionaryService.cs#L223-L242)

### 082. P2 · Сохранённое архивное слово отсутствует в тренировке

**Подтверждена · Словарь.** На PostgreSQL архивное опубликованное слово успешно добавилось в сохранённые, но источник повторения его исключил.

**Последствие:** Слово числится сохранённым, а повторить его нельзя.

**Следующий шаг:** Не принимать новое сохранение архивного слова. Для ранее сохранённого явно показать статус и исключить из доступного количества.

[`Repositories.cs:234`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/Repositories.cs#L234-L242), [`WordReviewRepository.cs:141`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/WordReviewRepository.cs#L141-L145), [`EditorRepository.cs:633`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/EditorRepository.cs#L633-L637)

### 083. P2 · Сбой загрузки тем оставляет пустой экран с Failed to fetch

**Подтверждена · Темы слов.** Сымитировать обрыв запроса /word-review/topics при открытии /vocabulary/available. Ни тем, ни кнопки повтора, только английская техническая ошибка.

**Последствие:** На слабой сети ученик не знает, как продолжить.

**Следующий шаг:** Показывать понятное объяснение и действие «Повторить» без перезагрузки; техническое сообщение оставить в журнале.

[`word-topics.js:104`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/word-topics.js#L104-L110), [`word-topics.js:122`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/word-topics.js#L122), [`api.js:14`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/api.js#L14-L20)

### 084. P2 · Пустые флажки мешают проверять новую версию курса

**Подтверждена · Ученик · обновление курса.** При имитации возврата к вкладке на открытом вопросе все флажки сняты, но value у каждого равно "on". На трёх ширинах за событием visibilitychange следовало 0 запросов сессии, на соседнем блоке «Слово» — 1.

**Последствие:** Даже без начатого ответа проверка актуальности не выполняется; можно остаться на старой версии.

**Следующий шаг:** Проверять изменение ответа по типу поля: для флажков checked, для текста содержимое; вынести проверку в общий метод.

[`courses-v2.js:940`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L940-L947), [`listening.js:93`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/listening.js#L93-L96)

### 085. P2 · Готовые книги ждут ответа общего словаря

**Подтверждена · Чтение.** В /reading задержан только /words. /books уже вернул 200, но карточек ноль и видна загрузка; после ответа /words сразу все 4 книги.

**Последствие:** Медленный словарь блокирует даже просмотр каталога.

**Следующий шаг:** Показывать список по готовности /books и независимо догружать подсказки для чтения.

[`reading.js:182`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/reading.js#L182-L189)

### 086. P2 · Клавиатура пропускает открытую подсказку

**Подтверждена · Чтение.** В «Завещании» Enter на «мӕ» открывает подсказку, но Tab идёт к «зарӕг», а не к кнопкам подсказки. В тексте 37 фокусируемых слов, панель стоит после них.

**Последствие:** Чтобы сохранить найденное слово, приходится пройти остаток текста.

**Следующий шаг:** При открытии с клавиатуры переводить фокус в подсказку, на Escape возвращать на исходное слово.

[`reading.js:86`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/reading.js#L86-L88), [`reading.js:97`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/reading.js#L97-L104), [`Reading.cshtml:36`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Views/Practice/Reading.cshtml#L36-L41)

### 087. P2 · Книга считает удалённое в другой вкладке слово сохранённым

**Подтверждена · Чтение.** Сохранить «мӕ» в книге, удалить через «Мои слова» в другой вкладке того же профиля. API возвращает 0 записей, но открытая панель по-прежнему показывает неактивное «Сохранено».

**Последствие:** Нельзя заново добавить слово из этой панели, а в словаре его уже нет.

**Следующий шаг:** По возвращении к вкладке заново сверять видимые кнопки с saved-ids; синхронизировать удаления между вкладками.

[`api.js:11`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/api.js#L11-L13), [`api.js:48`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/api.js#L48-L77), [`reading.js:47`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/reading.js#L47-L55)

### 088. P2 · Операция с закладкой загружает книгу целиком

**Подтверждена · Чтение.** Статика: получение и сохранение позиции вызывают Book с Include всех глав. Для записи нужна длина только одной главы.

**Последствие:** При автосохранении длинной книги передаются и разбираются лишние данные между БД и сервером.

**Следующий шаг:** Для чтения проверять наличие книги, для записи выбирать только нужную главу и число токенов.

[`LearningApiController.cs:152`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/LearningApiController.cs#L152-L168), [`Repositories.cs:125`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/Repositories.cs#L125-L126)

### 089. P2 · Слушатели удалённых подсказок остаются на странице

**Подтверждена · Чтение.** Открывать подсказку «мӕ» без сохранения: сначала 1 обработчик adam-word-saved, после 20 повторов 21 при одной видимой кнопке. Замер через Chromium DevTools.

**Последствие:** При чтении накапливаются ссылки на снятые с экрана кнопки, следующее сохранение вызывает лишние обработчики.

**Следующий шаг:** Использовать один обработчик на панель либо отписываться при замене содержимого и закрытии.

[`api.js:56`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/api.js#L56-L68), [`reading.js:41`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/reading.js#L41-L51)

### 090. P2 · Массовое обновление связанных уроков не предупреждает о пределе 100 курсов

**Возможна · Библиотека уроков.** В форме можно выбрать все вхождения в разные курсы. Сервер отклоняет весь запрос при более чем 100 курсах без предметного сообщения. Сценарий с такой библиотекой не прогонялся.

**Последствие:** У крупной библиотеки преподаватель не понимает, почему не обновилось ничего.

**Следующий шаг:** Показывать число выбранных и предел либо отправлять отдельными пакетами с отчётом по курсам.

[`courses-v2.js:448`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L448-L463), [`CoursesController.cs:59`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Controllers/CoursesController.cs#L59-L65)

### 091. P2 · Запуск браузерных сценариев на iOS не входит в набор приёмки

**Возможна · Сборка и проверки.** Самостоятельные браузерные проверки ориентированы на Chromium/Edge; в скриптах нет запуска WebKit. Это пробел покрытия, а не утверждение, что Safari сейчас сломан.

**Последствие:** Потенциально пропускаются отличия мобильного Safari там, где они особенно важны: запись звука, ввод, нижние панели и прокрутка.

**Следующий шаг:** Добавить короткий smoke WebKit, затем проверить те же критические пути на одном физическом iPhone.

[`editor-audio-recorder-browser.cjs:1`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/tests/editor-audio-recorder-browser.cjs#L1-L15), [`navigation-browser.cjs:1`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/tests/navigation-browser.cjs#L1-L15), [`DEVELOPMENT.md:13`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/docs/DEVELOPMENT.md#L13-L28)

### 092. P3 · В русском списке заданий отображаются служебные имена типов

**Подтверждена · Администрирование.** В «Доступе к упражнениям» три задания отображены с типом grouping, ещё одно с grammar. Для соседних типов показаны нормальные русские названия.

**Последствие:** Модератору приходится сопоставлять техническое имя с названием из редактора.

**Следующий шаг:** Использовать общий словарь видимых типов заданий. Проверить, что каждому типу задано русское название.

[`AdminLabels.cs:4`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/AdminLabels.cs#L4), [`CourseMaterials.cshtml:14`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Areas/Admin/Views/Panel/CourseMaterials.cshtml#L14-L15)

### 093. P3 · Одинаковые видеопазлы повторно декодируются при проверке курса

**Подтверждена · Медиа.** Статика: проверка проходит все блоки. Каждый корректный видеопазл запускает отдельные проверки звука и изображения даже для повторного вхождения того же файла.

**Последствие:** При нескольких заданиях на один ролик повторяется дорогая работа, автор дольше ждёт проверки.

**Следующий шаг:** Запоминать результат проверки файла на время одной операции; при изменении файла проверять заново.

[`CourseAuthoringService.cs:244`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseAuthoringService.cs#L244-L252), [`CourseAuthoringService.cs:311`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseAuthoringService.cs#L311-L318), [`CourseTheoryMediaStore.Video.cs:21`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/CourseTheoryMediaStore.Video.cs#L21-L31)

### 094. P3 · Панель содержания закрывается от движения мыши без щелчка

**Подтверждена · Навигация · урок.** На 1440 px открыть «Содержание», через 450 мс провести мышью по панели и вывести за правую границу. Диалог закрывается без клика или Escape.

**Последствие:** При чтении или промахе мимо полосы прокрутки приходится заново открывать содержание.

**Следующий шаг:** Сохранять панель открытой до явного закрытия, клика по затемнению или Escape.

[`courses-v2.js:836`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L836-L840), [`courses-v2.js:852`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/courses-v2.js#L852-L859)

### 095. P3 · В карточке профиля не повторить загрузку результатов

**Подтверждена · Профиль.** Прервать /api/v1/progress на 390 px. На /progress есть «Повторить», а в «Моих результатах» на /profile только ошибка и прочерки.

**Последствие:** После восстановления соединения приходится обновлять профиль или уходить на другую страницу.

**Следующий шаг:** Добавить в карточку тот же progress-retry и возвращать фокус в заголовок блока после успеха.

[`Profile.cshtml:25`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Views/Account/Profile.cshtml#L25-L33), [`progress.js:42`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/progress.js#L42-L48)

### 096. P3 · Профиль и результаты по два раза запрашивают один прогресс

**Подтверждена · Профиль · загрузка.** У вошедшего ученика при каждом открытии /profile и /progress два GET /api/v1/progress; на /my-courses из шапки уходит один. Бейдж и блок статистики загружаются независимо. При отдельном сбое загрузки статистики /progress даёт «Повторить», /profile — только прочерки.

**Последствие:** На каждый визит лишний запрос; при частичном сетевом сбое шапка и статистика могут показывать разное.

**Следующий шаг:** Разделить один запрос прогресса между шапкой и страницей, обновлять его после фактического изменения или явного повтора. Оставить повтор в обоих представлениях.

[`streak.js:4`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/streak.js#L4-L15), [`progress.js:35`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/progress.js#L35-L39), [`Profile.cshtml:25`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Views/Account/Profile.cshtml#L25-L32)

### 097. P3 · Итог дня повторно предлагает добавить уже сохранённое слово

**Подтверждена · Пять букв.** Сохранить ответ дня «РУВАС», дождаться «В словаре», обновить страницу. Кнопка снова активна с «В мой словарь», хотя слово на сервере осталось. Повторный клик дубликата не создал.

**Последствие:** Состояние кнопки не подтверждает, сработало ли сохранение.

**Следующий шаг:** Получать признак сохранения вместе с результатом дня или сверять со словарём при открытии.

[`wordle.js:12`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/wordle.js#L12-L13), [`wordle.js:112`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/wordle.js#L112-L114), [`wordle.js:207`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/wordle.js#L207-L216)

### 098. P3 · При обновлении сохранённых слов каждое значение ищется перебором

**Подтверждена · Словарь.** Статика: импорт загружает связанные слова и для каждого вызывает SingleOrDefault по списку всех активных значений.

**Последствие:** Число сравнений растёт как произведение количества слов и размера словаря.

**Следующий шаг:** Построить индекс активных значений по ID и обновлять сохранённые слова порциями через TryGetValue.

[`DictionaryService.cs:204`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/DictionaryService.cs#L204-L205), [`DictionaryService.cs:214`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/DictionaryService.cs#L214-L222)

### 099. P3 · Читалка забывает выбранный размер букв

**Подтверждена · Чтение.** В «Завещании» три нажатия «А+» увеличили текст с 20 до 26 px. После обновления той же книги вернулись 20 px.

**Последствие:** Параметр доступности приходится настраивать при каждом визите.

**Следующий шаг:** Локально запоминать выбранный размер и применять до отрисовки главы в границах 16–28 px.

[`reading.js:9`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/reading.js#L9-L10), [`reading.js:206`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/wwwroot/js/reading.js#L206-L211)

### 100. P3 · При переполнении очереди нельзя оценить потери статистики

**Возможна · Аналитика.** Статика: очередь на 4096 событий отбрасывает новые записи без счётчика; единственный обработчик делает две команды на событие. Нагрузочный тест не проводился.

**Последствие:** При пике посещений занижение метрик трудно отличить от реального спада активности.

**Следующий шаг:** Вести агрегированный счётчик пропусков и объединять одинаковые события в короткие пакеты без блокировки страниц.

[`AnalyticsService.cs:7`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/AnalyticsService.cs#L7-L9), [`AnalyticsService.cs:39`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Web/Services/AnalyticsService.cs#L39-L44), [`AnalyticsRepository.cs:10`](https://github.com/PlievDavid/DigitalOssetianBook/blob/4b4f52d02d1a0f731683f6419c7b21312a0f5831/IronLanguage.Db/AnalyticsRepository.cs#L10-L14)

## Визуальные доказательства

- [Курс сообщает «все уроки», хотя пройден 1 из 3 · 390 px](./course-actual-vs-reported-390.webp)
- [Два верных варианта отмечены, но ответ назван неверным · 390 px](./course-answer-after-retry-390.webp)
- [После сохранения «вода» и «земля» перешли в группу «Люди» · компьютер](./grouping-changed-desktop.webp)
- [При переносе остаётся старое название урока · компьютер](./course-rename-on-move-desktop.webp)
- [Верная пара с личным словом не засчитывается · 390 px](./pairs-error-390.webp)
- [Осетинское слово не находится, его русский перевод находится · 390 px](./ossetian-search-390.webp)
- [Одинаковая пара дважды в «Моих словах» · 390 px](./duplicate-vocabulary-390.webp)
- [Личный список недоступен: заблокирован весь каталог · 390 px](./catalog-signed-in-390.webp)
- [Картинка не загрузилась, но ввод ответа открыт · 320 px](./exercise-image-error-320.webp)
- [Enter на букве вызывает проверку пустой строки · компьютер](./wordle-enter-desktop.webp)
