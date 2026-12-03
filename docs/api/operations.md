# Експлуатація

Читай, коли розбираєшся з інцидентом, retention, фоновими задачами або доступами.

Шляхи до коду — відносно `api/`.

## Здоров'я

- Окремого `/health` немає. Перевірка живості — `GET /dashboard` → 302.
- Логи сервісу:

```bash
journalctl -u observer-api -n 200 --no-pager
```

- Кожен батч ingest логується рядком `[ingest] project=<name> (id=<id>) errors=<n>`.

## Деградація без Redis

ioredis створено з `maxRetriesPerRequest: null` (`src/database/database.module.ts`): поки з'єднання немає, команди чекають у черзі й не падають.

| Що | Поведінка |
|---|---|
| Ingest, логін, `/account/*` | запити **зависають**, доки Redis не повернеться (кеш проєкту, rate limit, сесії) |
| Кеш проєкту | падає на БД лише тоді, коли Redis **повертає помилку**, а не коли він недоступний |
| Старт застосунку | сідінг BullMQ-розкладів не await-иться, тож порт відкривається й без Redis. Розклади створяться, коли Redis повернеться |

## Фонові задачі (BullMQ)

| Черга | Job | Тригер | Ідемпотентність |
|---|---|---|---|
| `jira-tasks` | `create-jira-task` | нова група при `ai_jira_enabled` | `jobId: jira-error-<id>` + перевірка `jira_key` у процесорі |
| `notifications` | `flush-unsent` | repeatable, `TELEGRAM_FLUSH_CRON` (щохвилини) | `is_sended` на групі |
| `maintenance` | `purge-occurrences` | repeatable, `ERROR_RETENTION_CRON` | — |

Розклади живуть у Redis як repeatable jobs, не в БД. Очищення Redis = втрата кастомних розкладів. Дефолтні (`retention-default`, `tg-flush-unsent`) пересідяться на старті.

## Retention

Purge видаляє `error_occurrences` з `occurred_at` старше N днів і `errors` з `last_seen` старше N днів. Дефолт — 7 днів, щодня о 03:00. Можна обмежити одним проєктом.

Адмін керує розкладами через API ([api.md](api.md#адмін-admin)): переглянути, створити, видалити, запустити purge негайно.

Source maps retention не чистить. Їх обмежує обрізка до 10 останніх релізів на проєкт при кожному upload ([flows/sourcemaps.md](flows/sourcemaps.md)).

## Доступи

| Задача | Як |
|---|---|
| Зробити користувача адміном | у БД: `users.role_id` = id ролі `admin` |
| Скинути кеш проєкту | `POST /admin/projects/:publicKey/flush-cache` |
| Відкликати upload token | ротація в дашборді або `POST /account/projects/:publicKey/upload-token/rotate` |
| Вимкнути прийом для проєкту | `PATCH /admin/projects/:publicKey` з `{ "isActive": false }` |

## Видалення даних

Видалення групи каскадом прибирає її випадки. Видалення проєкту прибирає помилки, випадки й source maps. Бекап-процедури в репозиторії не описано.
