# Словарь осетинской орфографии для «Адӕм»

- Пакет: **Ossetic spellchecking 0.1** (иронский диалект), ID `os-spellchecker-v-0.1@ironau`.
- Автор/издатель по карточке Mozilla: **V. Ivanov**. [Сайт поддержки Ironau](https://www.ironau.ru/orfo/) ссылается на этот пакет.
- Источник: [история версий Mozilla Add-ons](https://addons.mozilla.org/en-US/firefox/addon/ossetic-spellchecking/versions/).
- [Неизменяемый URL версии 0.1](https://addons.mozilla.org/firefox/downloads/file/4207117/ossetic_spellchecking-0.1.xpi).
- Лицензия пакета по Mozilla Add-ons: **MPL 2.0**. [Текст лицензии](MPL-2.0.txt). Содержимое `dictionaries/os.aff` и `dictionaries/os.dic`, включая имеющиеся уведомления и комментарии, переносится побайтно. Другие версии словаря эта запись не описывает.

| Файл | SHA-256 |
|---|---|
| `ossetic_spellchecking-0.1.xpi` | `bce6463a65882d9fc16a80ae5437e6987213ad3452c6703be92e18f9482e3e91` |
| `os.aff` | `526b0f345fb65923fb9900b64e0247be10a2126508bbc53d5b991e8ee8828923` |
| `os.dic` | `6b42654ff85231be9b51910e776c72255075908caceb13ad28e342e9fd3087ec` |

## Установка

`dotnet build` и `dotnet publish` веб-проекта автоматически получают зафиксированный пакет по HTTPS, проверяют SHA-256 архива и обоих файлов и помещают оригинальные файлы в `Data/spelling/` сборки вместе с этим описанием, лицензией и `project-words.txt`. При последующей сборке уже проверенная пара берётся из `obj/spellcheck-dictionary/`; доступ в Интернет нужен только для первого получения или восстановления кэша. Веб-приложение само ничего не скачивает. Не кладите словарь в Git и не добавляйте его руками в папку исходников.

В сборке без сетевого доступа передайте заранее скачанный **целый XPI**:

```text
dotnet publish IronLanguage.Web/IronLanguage.Web.csproj -c Release -p:SpellcheckDictionaryXpi=/absolute/path/ossetic_spellchecking-0.1.xpi
```

Эта опция использует те же проверки SHA-256. Если файл недоступен или его хеш неверен, сборка завершится ошибкой. Развёртывайте полный каталог publish. При запуске веб-приложение до миграций проверяет наличие и SHA-256 обоих файлов в каталоге приложения и загружает Hunspell. При ошибке проверьте сообщения в журнале и разверните свежий publish: сервер не стартует с незаметно отключённой проверкой.

## Обновление и проверка

Для новой официальной версии проверяйте условия лицензии и обновляйте одновременно версию, точный URL, три SHA-256 и размеры двух словарных файлов в `tools/SpellcheckDictionary/PinnedSpellcheckDictionary.cs` и этот документ. Прогоните сборку с чистым кэшем, `dotnet test IronLanguage.Tests/IronLanguage.Tests.csproj` и `dotnet run --project tests/SpellcheckChecks -- --published <publish-directory>`. Последняя команда сверяет файлы и проверяет известные слова, опечатки, `ӕ`/латинскую `æ` и тексты проекта.

Для браузерной проверки используйте отдельно запущенный тестовый экземпляр и отдельную учётную запись Editor. С установленным Playwright выполните `node tests/spellcheck-deployed-browser.cjs`, передав тестовый URL и логин/пароль через `ADAM_TEST_URL`, `ADAM_SPELLCHECK_EDITOR_EMAIL` и `ADAM_SPELLCHECK_EDITOR_PASSWORD`. Команда принимает только loopback-адрес. Не добавляйте учётные данные в Git.

`project-words.txt` — дополнение к словарю, не его замена. Добавляйте туда только подтверждённые слова из опубликованных материалов проекта.
