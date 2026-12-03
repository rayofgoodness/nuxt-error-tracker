# Деплой

Читай, коли змінюєш процес деплою, міграції або прод-середовище.

Шляхи — відносно кореня репозиторію.

## Де живе прод

Власний Linux-сервер із self-hosted GitHub Actions runner. Прод-тека — `$HOME/Projects/observer-app` користувача runner'а (перевизначається `APP_DIR`), звичайний git-клон. Сервіс systemd `observer-api` (`node dist/main.js` через `/usr/bin/node`).

Логи Actions у публічному репозиторії відкриті всім. Тому шляхи й імена хостів у workflow не задаються, а при провалі health-check скрипт друкує в лог останні 40 рядків `journalctl`.

## Автодеплой

Пуш у `main` → `.github/workflows/deploy.yml` → self-hosted runner з міткою `observer` → `scripts/deploy.sh`. Деплої не паралеляться (`concurrency: deploy-main`) і не скасовуються посеред прогону.

```mermaid
flowchart TD
  A["push у main"] --> B["deploy.yml на runner [self-hosted, observer]"]
  B --> C["deploy.sh: flock /tmp/observer-deploy.lock"]
  C --> D{"git status чистий?"}
  D -- ні --> X["стоп: незакомічені зміни в прод-теці"]
  D -- так --> E["git fetch + merge --ff-only origin/main"]
  E --> F["build: bun install (api, admin-ui) → build admin-ui → test api → build api → migrate"]
  F -- падіння --> Y["стоп до рестарту: старий dist живий"]
  F --> G["systemctl restart observer-api"]
  G --> H{"curl -f /dashboard за 60 с"}
  H -- так --> OK["успіх"]
  H -- ні --> I["git reset --hard на попередній коміт → build → restart"]
  I --> J{"health-check"}
  J -- так --> Z["стоп: деплой провалено, прод відкочено"]
  J -- ні --> ZZ["стоп: потрібне ручне втручання"]
```

- Білд консолі йде першим, бо `vue-tsc -b` заодно перевіряє типи.
- Тести API ганяються на кожному деплої.
- Міграції проганяються **після** білду і **до** рестарту. Відкат коду міграцію не відкочує — нові міграції мусять бути сумісні зі старим кодом.
- Health-check — `GET /dashboard` (302 для `curl -f` — успіх). Окремого `/health` немає.

## Ручний деплой

На сервері в прод-теці:

```bash
./scripts/deploy.sh
```

Змінні скрипта: `APP_DIR`, `SERVICE`, `HEALTH_URL`, `HEALTH_TIMEOUT`, `LOCK_FILE`.

## Міграції

Knex, `.ts`-файли в `api/migrations/`, конфіг `api/knexfile.ts`.

```bash
cd api && bun run migrate
```

Ім'я файлу — `YYYYMMDDHHMMSS_<що>.ts`. Кожна міграція має `down`.

## Перед першим запуском

- `api/.env` з прод-значеннями ([configuration.md](configuration.md)).
- Postgres і Redis доступні з сервера.
- Адміна призначити вручну в БД: `users.role_id` → роль `admin`.
