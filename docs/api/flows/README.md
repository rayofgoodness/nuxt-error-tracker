# Потоки

Читай, коли змінюєш поведінку, що зачіпає кілька шарів: ingest, кеш, фонові задачі, source maps.

Шляхи до коду — відносно `api/`.

| Файл | Читай, коли | Шари |
|---|---|---|
| [ingest.md](ingest.md) | змінюєш прийом, валідацію, групування, обрізку полів | guard → контролер → сервіс → транзакція Postgres → черга |
| [project-cache.md](project-cache.md) | змінюєш авторизацію ingest, кеш або редагування проєкту | guard → `ProjectsService` → Redis/Postgres |
| [jira.md](jira.md) | змінюєш AI-тріаж або створення Jira-задач | черга → процесор → Anthropic → Jira → Postgres |
| [telegram.md](telegram.md) | змінюєш сповіщення | cron → процесор → Telegram → Postgres |
| [sourcemaps.md](sourcemaps.md) | змінюєш upload map або розшифровку стеку | CI → guard → сервіс → Postgres; консоль → деталь помилки |

Усі потоки починаються з [ingest.md](ingest.md): він створює групи, на які реагують Jira, Telegram і розшифровка. Авторизація ingest проходить через [project-cache.md](project-cache.md), тож проблеми з кешем чи Redis видно саме там.

```mermaid
flowchart LR
  PC["project-cache<br/>авторизація ingest"] --> ING["ingest<br/>групи + випадки"]
  ING -->|"нова група, ai_jira_enabled"| JIRA["jira"]
  ING -->|"is_sended = false"| TG["telegram<br/>щохвилини"]
  ING -->|"stack + app_version"| SM["sourcemaps<br/>розшифровка при читанні"]
  CI["CI клієнта"] -->|"upload"| SM
  RET["retention purge<br/>(operations.md)"] -.->|"видаляє старі"| ING
```

Retention — одна проста операція, вона описана в [../operations.md](../operations.md#retention).
