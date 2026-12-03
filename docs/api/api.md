# HTTP API

Читай, коли викликаєш або змінюєш ендпоінт. Як працює автентифікація — в [architecture.md](architecture.md#автентифікація).

Шляхи до коду — відносно `api/`. Base URL локально: `http://localhost:3040`. Відповіді — JSON. Помилки мають стандартну форму Nest:

```json
{ "message": "Invalid public key", "error": "Unauthorized", "statusCode": 401 }
```

Приклади нижче описують один і той самий проєкт: `CRM`, id `12`, ключ `pk_3f9c1a7e5b2d4c8a9e0f1b2c3d4e5f6a7b8c9d0e1f2a3b4c`.

## Публічні: `/v1`

### `POST /v1/ingest`

Батч помилок від SDK. Код: `src/ingest/`. Потік — [flows/ingest.md](flows/ingest.md).

- Auth: `X-Public-Key: pk_…` або `?key=pk_…`; Origin з allowlist проєкту; rate limit на проєкт.
- Тіло: `application/x-protobuf` (схема `INGEST_PROTO` у `src/ingest/ingest.codec.ts`) або JSON такої форми:

```json
{
  "meta": { "appVersion": "2.14.0", "userId": "u_1842", "device": { "browser": "Chrome 131", "os": "macOS 15.2" } },
  "errors": [
    {
      "message": "TypeError: Cannot read properties of undefined (reading 'total')",
      "stack": "TypeError: Cannot read properties of undefined (reading 'total')\n    at Ht (https://crm.example.com/assets/index-B4kQ9x.js:1:48211)",
      "source": "vue",
      "level": "error",
      "url": "https://crm.example.com/orders/5531",
      "route": "/orders/:id",
      "occurredAt": "2026-12-03T09:41:27.512Z",
      "breadcrumbs": [
        { "type": "click", "category": "ui", "message": "button.save-order", "timestamp": "2026-12-03T09:41:26.980Z" }
      ]
    }
  ]
}
```

`level`: `fatal`, `error`, `warning`, `info`, `debug`. Поля `meta` застосовуються до кожної помилки, якщо в неї немає свого значення. Ліміти — [configuration.md](configuration.md#жорсткі-ліміти-в-коді).

Відповідь `201`:

```json
{ "ok": true, "accepted": 1, "new": 1 }
```

### `POST /v1/sourcemaps?release=<версія>&file=<basename>`

Завантаження однієї map з CI. Код: `src/sourcemaps/`. Потік — [flows/sourcemaps.md](flows/sourcemaps.md).

- Auth: `Authorization: Bearer ut_…` або `X-Upload-Token`. `pk_` не приймається.
- Тіло: вміст `.map` як є, будь-який Content-Type, до 20 MB.
- `release` — `[\w.+-]{1,50}`, має збігатися з `appVersion` клієнта. `file` — basename мінімізованого файлу, `.map` в кінці відкидається.

```bash
curl -fsS -X POST "http://localhost:3040/v1/sourcemaps?release=2.14.0&file=index-B4kQ9x.js.map" \
  -H "Authorization: Bearer $OBSERVER_UPLOAD_TOKEN" --data-binary @dist/assets/index-B4kQ9x.js.map
```

Відповідь `201`:

```json
{ "release": "2.14.0", "file": "index-B4kQ9x.js", "size": 482113 }
```

`400` — не JSON, не map v3, порожнє тіло або невалідні `release`/`file`. `401` — немає токена або токен невалідний.

## Сесія: `/auth`

Код: `src/auth/auth.controller.ts`. Логін і реєстрація ставлять httpOnly cookie `sid` (SameSite=Lax, 30 днів).

| Метод | Шлях | Тіло | Відповідь |
|---|---|---|---|
| POST | `/auth/register` | `{ "email", "password" }` (пароль ≥ 8) | `{ "ok": true }` |
| POST | `/auth/login` | те саме | `{ "ok": true }` |
| POST | `/auth/logout` | — | `{ "ok": true }` |
| GET | `/auth/me` | — | `{ "id": 7, "email": "olena@example.com", "role": "user" }` |

## Власник проєкту: `/account`

Код: `src/auth/account.controller.ts`. Auth: сесія. Кожен маршрут перевіряє, що проєкт належить користувачу: чужий проєкт — `403`, чужа помилка — `404`.

| Метод | Шлях | Що робить |
|---|---|---|
| GET | `/account/projects` | мої проєкти |
| POST | `/account/projects` | створити: `{ "name", "allowedOrigins"? }` |
| PATCH | `/account/projects/:publicKey` | `name`, `allowedOrigins`, `telegramChatId`, `telegramEnabled` |
| POST | `/account/projects/:publicKey/telegram/test` | тестове повідомлення в чат |
| GET | `/account/projects/:publicKey/errors` | групи: `?limit=` (≤ 200, дефолт 25), `?offset=`, `?status=` |
| DELETE | `/account/projects/:publicKey/errors` | видалити всі групи, `?status=` обмежує |
| GET | `/account/errors/:id` | деталь групи ([нижче](#деталь-помилки)) |
| DELETE | `/account/errors/:id` | видалити групу |
| POST | `/account/errors/bulk-delete` | `{ "ids": [4821, 4822] }` (≤ 500) → `{ "deleted", "skipped" }` |
| GET | `/account/projects/:publicKey/sourcemaps` | релізи з map |
| DELETE | `/account/projects/:publicKey/sourcemaps/:release` | видалити map релізу |
| POST | `/account/projects/:publicKey/upload-token/rotate` | новий `ut_…`, старий одразу перестає діяти |

Елемент `GET /account/projects`:

```json
{
  "id": 12,
  "name": "CRM",
  "publicKey": "pk_3f9c1a7e5b2d4c8a9e0f1b2c3d4e5f6a7b8c9d0e1f2a3b4c",
  "isActive": true,
  "rateLimitPerMinute": 600,
  "allowedOrigins": ["https://crm.example.com"],
  "telegramChatId": "-1002231847561",
  "telegramEnabled": true,
  "telegramConfigured": true,
  "uploadToken": "ut_9a7b1c3d5e7f9a1b3c5d7e9f1a3b5c7d9e1f3a5b7c9d1e3f"
}
```

Елемент `GET /account/projects/:publicKey/sourcemaps`:

```json
{ "release": "2.14.0", "files": 6, "size": 2841907, "uploaded_at": "2026-12-03T08:12:44.201Z" }
```

### Деталь помилки

`GET /account/errors/:id` і `GET /admin/errors/:id` повертають одну форму. `occurrences` — до 20 останніх. `symbolicated` — розшифрований стек або `null`, якщо підхожої map немає.

```json
{
  "error": {
    "id": 4821,
    "project_id": 12,
    "fingerprint": "9c1e4b7a2d8f3e6a1b5c9d2e7f4a8b3c6d1e5f9a2b7c4d8e3f6a1b5c9d2e7f4a",
    "message": "TypeError: Cannot read properties of undefined (reading 'total')",
    "stack": "TypeError: Cannot read properties of undefined (reading 'total')\n    at Ht (https://crm.example.com/assets/index-B4kQ9x.js:1:48211)",
    "source": "vue",
    "level": "error",
    "status": "new",
    "jira_key": null,
    "occurrences_count": 37,
    "first_seen": "2026-12-01T14:02:11.004Z",
    "last_seen": "2026-12-03T09:41:27.512Z"
  },
  "occurrences": [
    {
      "id": 99104,
      "user_id": "u_1842",
      "url": "https://crm.example.com/orders/5531",
      "route": "/orders/:id",
      "device": { "browser": "Chrome 131", "os": "macOS 15.2" },
      "breadcrumbs": [{ "type": "click", "category": "ui", "message": "button.save-order", "timestamp": "2026-12-03T09:41:26.980Z" }],
      "app_version": "2.14.0",
      "occurred_at": "2026-12-03T09:41:27.512Z"
    }
  ],
  "symbolicated": {
    "stack": "TypeError: Cannot read properties of undefined (reading 'total')\n    at submitOrder (src/views/OrderEdit.vue:88:7)",
    "release": "2.14.0",
    "resolved": 1,
    "total": 1
  }
}
```

## Адмін: `/admin`

Код: `src/admin/admin.controller.ts`. Auth: `X-Admin-Token` або сесія з роллю `admin`. Без перевірки власника — бачить усі проєкти.

| Метод | Шлях | Що робить |
|---|---|---|
| GET | `/admin/projects` | усі проєкти (з `aiJiraEnabled`, `uploadToken`) |
| POST | `/admin/projects` | створити: `name`, `allowedOrigins`, `aiJiraEnabled`, `jiraBaseUrl`, `jiraEmail`, `jiraApiToken`, `jiraProjectKey` → `{ "id", "name", "publicKey" }` |
| PATCH | `/admin/projects/:publicKey` | `name`, `allowedOrigins`, `isActive`, `rateLimitPerMinute` |
| POST | `/admin/projects/:publicKey/flush-cache` | скинути Redis-кеш проєкту |
| GET | `/admin/projects/:publicKey/errors` | як в `/account` |
| DELETE | `/admin/projects/:publicKey/errors` | як в `/account` |
| GET | `/admin/errors/:id` | [деталь](#деталь-помилки) |
| PATCH | `/admin/errors/:id` | `{ "status": "resolved" }` — `new`, `resolved`, `ignored` |
| DELETE | `/admin/errors/:id` | видалити групу |
| POST | `/admin/errors/bulk-delete` | `{ "ids": [...] }` |
| GET | `/admin/schedules` | розклади retention |
| POST | `/admin/schedules` | `{ "cron": "0 4 * * *", "olderThanDays": 14, "projectId": 12 }` |
| DELETE | `/admin/schedules?key=<repeat key>` | видалити розклад |
| POST | `/admin/schedules/run` | purge негайно: `{ "olderThanDays": 14, "projectId": 12 }` |

`POST /admin/projects` не повертає `uploadToken` — його видно в `GET /admin/projects`.

## Зміна контракту

- Схема ingest змінюється у **двох** місцях: `INGEST_PROTO` в `api/src/ingest/ingest.codec.ts` і ручний енкодер у `packages/nuxt-error-tracker/src/runtime/ingest.codec.ts`. Номери полів мусять збігатися: Breadcrumb 1–6, Error 1–10, Meta 1–3, Batch meta=1/errors=2.
- Новий ліміт поля — у DTO (`src/ingest/dto/ingest.dto.ts`) і в обрізці SDK.
- Форма деталі помилки — у `LogsModal.vue` консолі.
- Оновити цей файл.
