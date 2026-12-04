# Конфігурація API

Читай, коли додаєш змінну середовища або налаштовуєш інстанс.

Шляхи до коду — відносно `api/`. Шаблон — `api/.env.example`; скопіювати в `api/.env`.

## Змінні середовища

| Змінна | Обов'язкова | Дефолт | Що робить |
|---|---|---|---|
| `PORT` | ні | `3040` | HTTP-порт. `start:dev`/`start:prod` спершу вбивають процес на ньому |
| `DATABASE_URL` | так | — | Postgres. Локально `postgres://user:pass@localhost:5434/error_tracker` |
| `REDIS_URL` | так | `redis://localhost:6379` у коді | Redis: кеш проєктів, сесії, rate limit, BullMQ. Локально `redis://localhost:6381` |
| `APP_ENCRYPTION_KEY` | так | — | Ключ AES-256-GCM для Jira-токенів у БД. Зміна ключа робить збережені токени нечитабельними |
| `ADMIN_TOKEN` | ні | — | Токен для `X-Admin-Token` на `/admin/*`. Порожній — доступ лише сесії з роллю `admin` |
| `ANTHROPIC_API_KEY` | для Jira-тріажу | — | AI-генерація Jira-задач (`src/jira/ai.service.ts`) |
| `TELEGRAM_BOT_TOKEN` | ні | — | Платформний бот. Порожній — Telegram вимкнено повністю |
| `TELEGRAM_FLUSH_CRON` | ні | `* * * * *` | Розклад flush-а нових груп у Telegram |
| `ERROR_RETENTION_DAYS` | ні | `7` | Скільки днів тримати випадки й мертві групи |
| `ERROR_RETENTION_CRON` | ні | `0 3 * * *` | Розклад дефолтного purge |
| `SSO_HEADER` | ні | — | Ім'я заголовка з email користувача від SSO-шлюзу (напр. `x-auth-user`). Порожній — SSO вимкнено. Див. [architecture.md](architecture.md#автентифікація) |
| `NODE_ENV` | ні | — | `production` вмикає `Secure` на cookie сесії |

## Налаштування проєкту (у БД)

| Поле | Дефолт | Де змінюється |
|---|---|---|
| `allowed_origins` | `[]` = будь-який origin | дашборд власника, `/admin/projects/:publicKey` |
| `rate_limit_per_minute` | `600` | лише адмін |
| `is_active` | `true` | лише адмін. Неактивний проєкт не приймає ingest і upload |
| `ai_jira_enabled` + Jira-поля | вимкнено | лише адмін при створенні |
| `telegram_chat_id`, `telegram_enabled` | порожньо | дашборд власника |
| `upload_token` | генерується | ротація в дашборді власника |

Зміни через `ProjectsService.update` скидають Redis-кеш проєкту одразу. Прямі зміни в БД підхоплюються максимум за 60 с.

## Жорсткі ліміти в коді

| Ліміт | Значення | Де |
|---|---|---|
| Помилок у батчі | 20 | `src/ingest/dto/ingest.dto.ts` |
| `message` / `stack` / `url` | 1000 / 8000 / 2000 символів | там само |
| Breadcrumbs у DTO | 50 шт. | там само |
| Breadcrumbs у БД | 32 KB (старіші відкидаються) | `src/ingest/ingest.service.ts` |
| `device` у БД | 2048 символів JSON, інакше `{ "truncated": true }` | там само |
| Тіло protobuf | 1 MB | `src/main.ts` |
| Source map | 20 MB на файл, 10 релізів на проєкт | `src/main.ts`, `src/sourcemaps/sourcemaps.service.ts` |
| Telegram flush | 50 груп за прогін | `src/telegram/telegram.processor.ts` |
