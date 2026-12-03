# Архітектура консолі

Читай, коли змінюєш консоль: маршрути, панелі, роботу з API.

Шляхи — відносно `admin-ui/`. Збірка, dev-сервер і стиль — у [../api/development.md](../api/development.md#локальний-стек).

## Що це

Одна Vue 3 + Vite SPA для двох ролей. API віддає її HTML на `/` і `/auth`, а ассети — з `/ui` ([../api/architecture.md](../api/architecture.md#консоль)).

| Маршрут | Компонент | Хто |
|---|---|---|
| `/auth` | `src/views/AuthView.vue` | гість: логін і реєстрація |
| `/` | `src/views/HomeView.vue` → `AdminPanel` або `UserPanel` | вирішує `role` з `/auth/me` |
| інше | редірект на `/` | — |

`src/router.ts`: перед кожним переходом викликає `fetchMe()` один раз. Без сесії — на `/auth`, з сесією на `/auth` — на `/`.

## Компоненти

| Компонент | Що робить | API |
|---|---|---|
| `UserPanel.vue` | мої проєкти, створення | `/account/projects` |
| `ProjectCard.vue` | ключ, nuxt-сніпет, source maps (токен, ротація, CI-крок, релізи), Telegram | `/account/projects/:publicKey/*` |
| `AdminPanel.vue` | адмін-консоль: `AdminProjects` + `AdminSchedules` | `/admin/*` |
| `LogsModal.vue` | список груп, деталь, розшифрований стек, випадки, видалення; `advanced` — статуси й пагінація для адміна | `<apiBase>/projects/:publicKey/errors`, `<apiBase>/errors/:id` |
| `BreadcrumbTrail.vue` | breadcrumbs випадку; `data-*` з повідомлення стають бейджами (`src/utils/breadcrumbs.ts`) | — |
| `AppToast.vue` | тости (`src/composables/useToast.ts`) | — |

`LogsModal` спільний для обох ролей: `apiBase` дорівнює `/account` або `/admin`, форма відповіді однакова ([../api/api.md](../api/api.md#деталь-помилки)).

## Робота з API

`src/api.ts` — обгортка над `fetch` з `credentials: 'same-origin'`. Адмін теж ходить сесійною cookie: `AdminGuard` приймає сесію з роллю `admin`, тож токен вставляти не треба. Відповідь `401` кидає помилку з `.unauth`, і користувач повертається на `/auth`.

## Збірка

- `base`: `/ui/` для build, `/` для dev (`vite.config.ts`).
- Dev-проксі на `:3040`: `^/auth/` (лише API, не SPA-маршрут `/auth`), `/account`, `/admin`, `/v1`.
- `bun run build` = `vue-tsc -b && vite build` → `dist/`.
