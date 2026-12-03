# Observer

Мультитенантний сервіс збору фронтенд-помилок, схожий на Sentry. Складається з NestJS API, веб-консолі та Nuxt-модуля для клієнтських застосунків. Розрахований на команди, які хочуть тримати помилки своїх фронтендів на власному сервері.

## Можливості

- Проєкти з власними ключами `pk_…`, origin allowlist і rate limit на проєкт.
- Прийом помилок батчами (protobuf або JSON) з breadcrumbs, device, userId, appVersion.
- Групування за fingerprint, лічильник випадків, статуси `new`/`resolved`/`ignored`.
- Source maps: завантаження з CI, розшифровка продакшн-стеків у консолі.
- Сповіщення в Telegram про нові групи помилок.
- Jira-задачі з AI-тріажем через Claude — вмикаються окремо для кожного проєкту.
- Retention: випадки зберігаються 7 днів (налаштовується), очищення за розкладом.
- Консоль: самореєстрація користувачів, їхні проєкти, адмін-панель.

## Вимоги

- [Bun](https://bun.sh) — менеджер пакетів і рантайм скриптів.
- Node.js для `nest build` і прод-процесу. Під Node 26 `nest build` наразі зламаний — див. [development.md](docs/api/development.md#відомі-проблеми-середовища).
- PostgreSQL 16 і Redis 7 (локально — через Docker Compose).

## Встановлення

Локально: інфраструктура в Docker, API та консоль — на хості.

```bash
docker compose up -d
```

```bash
cp api/.env.example api/.env && cd api && bun install && bun run migrate && bun run start:dev
```

Консоль з HMR — `cd admin-ui && bun install && bun run dev` (`:5173`). Порти, змінні й деталі — у [development.md](docs/api/development.md#локальний-стек).

Прод розгортається автоматично після пушу в `main` — див. [deployment.md](docs/api/deployment.md).

## Тести

Vitest, лише в `api/`:

```bash
cd api && bun run test
```

Типи консолі перевіряє її збірка (`cd admin-ui && bun run build`). Формат і лінт — `bun run format` з кореня.

## Моніторинг

Окремого health-ендпоінта немає. Деплой перевіряє живість через `GET /dashboard` (302), логи — `journalctl -u observer-api`. Деталі — [operations.md](docs/api/operations.md#здоровя).

## Використання

Створити проєкт (адмін; власник може зробити те саме в консолі):

```bash
curl -X POST http://localhost:3040/admin/projects \
  -H "X-Admin-Token: $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{ "name": "CRM", "allowedOrigins": ["https://crm.example.com"] }'
```

Підключити в Nuxt-застосунку з отриманим `publicKey`:

```ts
export default defineNuxtConfig({
  modules: ['nuxt-error-tracker'],
  errorTracker: {
    endpoint: 'https://observer.example.com/v1/ingest',
    publicKey: 'pk_…',
    appVersion: process.env.APP_VERSION,
  },
})
```

Source maps: Vite з `build.sourcemap: 'hidden'`, після збірки CI шле кожну `.map`. Готовий крок — кнопка «Copy CI step» у картці проєкту.

```bash
curl -fsS -X POST "$OBSERVER_URL/v1/sourcemaps?release=$APP_VERSION&file=index-B4kQ9x.js.map" \
  -H "Authorization: Bearer $OBSERVER_UPLOAD_TOKEN" --data-binary @dist/assets/index-B4kQ9x.js.map
```

## Документація

| Документ | Про що |
|---|---|
| [AGENTS.md](AGENTS.md) | обов'язкові правила для агентів (CLAUDE.md посилається на нього) |
| [docs/api/architecture.md](docs/api/architecture.md) | модулі, дані, автентифікація, роздача консолі |
| [docs/api/flows/README.md](docs/api/flows/README.md) | потоки з діаграмами: ingest, кеш, Jira, Telegram, source maps |
| [docs/api/api.md](docs/api/api.md) | HTTP-ендпоінти й приклади |
| [docs/api/configuration.md](docs/api/configuration.md) | змінні середовища, налаштування проєкту, ліміти |
| [docs/api/development.md](docs/api/development.md) | локальний стек, тести, стиль, git |
| [docs/api/deployment.md](docs/api/deployment.md) | автодеплой на RPi, міграції |
| [docs/api/operations.md](docs/api/operations.md) | фонові задачі, retention, доступи, деградація |
| [docs/admin-ui/architecture.md](docs/admin-ui/architecture.md) | консоль: маршрути, компоненти |
| [packages/nuxt-error-tracker/README.md](packages/nuxt-error-tracker/README.md) | Nuxt SDK: опції, формат даних ([укр.](packages/nuxt-error-tracker/README.uk.md)) |

## Roadmap

- Алерт на сплеск кількості випадків старої групи.
- Прийом помилок з бекенду (NestJS exception filter → JSON ingest).
- Групування за розшифрованими кадрами, щоб реліз не розбивав групи.
- Квоти/білінг: лічильник випадків на проєкт за місяць.
- Окремий процес для BullMQ-воркерів при горизонтальному масштабуванні.
