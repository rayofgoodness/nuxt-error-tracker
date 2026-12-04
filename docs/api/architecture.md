# Архітектура API

Читай, коли змінюєш модулі, схему БД, авторизацію або те, як API віддає консоль.

Шляхи до коду — відносно `api/`.

## Контекст

```mermaid
flowchart LR
  SDK["Nuxt SDK / свій репортер<br/>(браузер, SSR)"] -->|"POST /v1/ingest<br/>protobuf або JSON"| API
  CI["CI клієнта"] -->|"POST /v1/sourcemaps<br/>Bearer ut_..."| API
  Console["Консоль (admin-ui SPA)"] -->|"/auth/* /account/* /admin/*"| API
  API["NestJS API"] --> PG[("Postgres")]
  API --> R[("Redis<br/>кеш · сесії · rate limit · BullMQ")]
  API -->|"Jira REST"| Jira["Jira"]
  API -->|"Anthropic API"| Claude["Claude"]
  API -->|"Bot API"| TG["Telegram"]
```

Один процес: HTTP + BullMQ-воркери (`jira-tasks`, `notifications`, `maintenance`) разом.

## Модулі

| Модуль | Шлях | Відповідає за |
|---|---|---|
| `IngestModule` | `src/ingest/` | прийом батчів, protobuf-декодер, upsert груп і випадків |
| `ProjectsModule` | `src/projects/` | проєкти, кеш за `public_key`, `ProjectAuthGuard`, вибірки помилок |
| `SourcemapsModule` | `src/sourcemaps/` | upload map, `UploadTokenGuard`, розшифровка стеків |
| `AuthModule` | `src/auth/` | реєстрація/логін, сесії, `/account/*` (власник проєкту), SPA-оболонка |
| `AdminModule` | `src/admin/` | `/admin/*`: усі проєкти, помилки, розклади retention |
| `JiraModule` | `src/jira/` | AI-тріаж + створення задачі в Jira |
| `TelegramModule` | `src/telegram/` | хвилинний flush нових груп у Telegram |
| `MaintenanceModule` | `src/maintenance/` | retention-purge за розкладом |
| `DatabaseModule` | `src/database/` | провайдери `KNEX`, `REDIS` |
| — | `src/config/` | порожній плейсхолдер під env-валідацію, не видаляти |

## Дані

```mermaid
erDiagram
  users ||--o{ projects : "user_id (nullable)"
  roles ||--o{ users : role_id
  projects ||--o{ errors : project_id
  errors ||--o{ error_occurrences : error_id
  projects ||--o{ sourcemaps : project_id
```

- **`projects`** — `public_key` (`pk_…`, публічний), `upload_token` (`ut_…`, секрет для CI), `allowed_origins`, `rate_limit_per_minute`, Jira-креденшели (токен зашифрований AES-256-GCM), `telegram_chat_id`/`telegram_enabled`. `user_id` nullable: проєкти, створені адміном, нічиї.
- **`errors`** — група. Унікальна за `(project_id, fingerprint)`. Тримає `stack` першого випадку, `level` останнього, `occurrences_count`, `status`, `jira_key`, `is_sended`.
- **`error_occurrences`** — кожен випадок: `user_id`, `url`, `route`, `device`, `breadcrumbs` (jsonb), `app_version`, `occurred_at`.
- **`sourcemaps`** — map на мінімізований файл релізу, унікальна за `(project_id, release, file)`.
- **`users`/`roles`** — пароль scrypt (`salt:hash`, hex), роль `admin` або `user`.

Усі FK на проєкт — `ON DELETE CASCADE`.

### Fingerprint

SHA-256 від нормалізованого повідомлення (UUID і цифри замасковані, обрізка 300 символів) плюс кадри стеку 2–4 — `src/common/fingerprint.util.ts`. Кадри мінімізовані, тож новий реліз зазвичай дає нову групу.

## Автентифікація

| Поверхня | Механізм | Код |
|---|---|---|
| `/v1/ingest` | `pk_` у `X-Public-Key` або `?key=` + origin allowlist + rate limit | `src/projects/project-auth.guard.ts` |
| `/v1/sourcemaps` | `Authorization: Bearer ut_…` або `X-Upload-Token` | `src/sourcemaps/upload-token.guard.ts` |
| `/account/*` | SSO-заголовок (якщо ввімкнено) **або** httpOnly cookie `sid` → сесія в Redis (`session:<token>`, 30 днів) | `src/auth/auth.guard.ts`, `AuthService.userFromRequest` |
| `/admin/*` | `X-Admin-Token` = `ADMIN_TOKEN` **або** користувач з роллю `admin` (SSO чи сесія) | `src/admin/admin.guard.ts` |

**SSO через шлюз.** Коли задано `SSO_HEADER`, `userFromRequest` спершу бере email із цього заголовка, а вже потім cookie. Заголовку довіряють лише на з'єднаннях з loopback (`127.0.0.1`, `::1`): шлюз проксює локально й перезаписує заголовок email-ом своєї сесії. SSO не створює акаунтів — email має вже бути в `users`.

Увага: для API «loopback» — це будь-який локальний процес, зокрема тунель. Вмикати `SSO_HEADER` можна лише тоді, коли весь трафік, крім `/v1/*`, іде через шлюз. Якщо тунель пустить `/account` чи `/admin` напряму, будь-хто зможе підставити заголовок і увійти під будь-яким email.

`pk_` не секрет — він у кожному бандлі. Від зловживань захищають origin allowlist і rate limit, а не ключ. `?key=` існує для `sendBeacon`, який не вміє ставити заголовки. CORS навмисно відкритий у `main.ts`, origin перевіряє guard.

Кожен маршрут `/account/*` перевіряє, що проєкт належить користувачу (`findOwned`, `errorBelongsToUser`, `filterErrorsOwnedBy`), і ніколи не довіряє самому `public_key`.

## Консоль

Одна Vue SPA з `admin-ui/` (див. [../admin-ui/architecture.md](../admin-ui/architecture.md)). API віддає:

- `GET /` і `GET /auth` → `index.html` (`src/common/spa-ui.controller.ts`, `spaIndexHtml()`);
- `GET /dashboard`, `GET /admin` → 302 на `/` (старі URL);
- статику з `admin-ui/dist` під `/ui` (`ServeStaticModule`, `index:false`, `fallthrough:false` — без fallback на `index.html`).

Без зібраного `dist` замість консолі — сторінка «Console not built». Що бачить користувач (свої проєкти чи адмін-консоль), вирішує клієнт за `/auth/me`. Доступ до даних забезпечують guard-и API.

## Тіло запиту

`main.ts` монтує парсери в такому порядку:

1. `/v1/sourcemaps` — `express.raw` на будь-який Content-Type, 20 MB;
2. `application/x-protobuf`, `application/octet-stream` — `express.raw`, 1 MB;
3. стандартний JSON-парсер Nest.

Перший парсер, що прочитав тіло, виграє. Тому шлях source maps стоїть першим.

## Потоки

Діаграми й деталі — в [flows/README.md](flows/README.md).
