# Потік: ingest

Читай, коли змінюєш прийом батчів, валідацію, групування або обрізку полів.

Точка входу: `POST /v1/ingest`. Код: `ProjectAuthGuard` (`src/projects/project-auth.guard.ts`), `IngestController`, `decodeBatch` (`src/ingest/ingest.codec.ts`), `IngestService` (`src/ingest/ingest.service.ts`).

Guard пропускає запит, контролер приводить protobuf або JSON до однієї форми й валідує її вручну. Сервіс групує батч у пам'яті за fingerprint, потім в одній транзакції робить один bulk-upsert груп і один insert випадків. Нові групи йдуть у Jira-чергу після коміту, якщо проєкт це ввімкнув.

```mermaid
flowchart TD
  REQ["POST /v1/ingest"] --> G["ProjectAuthGuard<br/>(project-cache.md)"]
  G -- "401 / 429" --> STOP["відмова"]
  G --> C{"req.body — Buffer?"}
  C -- "так (express.raw)" --> D["decodeBatch(INGEST_PROTO)"]
  C -- "ні (JSON)" --> V
  D --> V["plainToInstance(IngestDto) + validate, whitelist"]
  V -- "помилки" --> BAD["400 Invalid ingest payload"]
  V --> L["IngestService.process: для кожної помилки в пам'яті"]
  L --> E{"message.trim() порожній?"}
  E -- "так" --> SKIP["пропустити"]
  E -- "ні" --> FP["computeFingerprint → groups[fingerprint]<br/>count++, level = останній"]
  FP --> TR["обрізка: device ≤ 2048, breadcrumbs ≤ 32 KB<br/>→ occurrences[] (поля помилки перекривають meta)"]
  TR --> TX{"groups порожні?"}
  TX -- "так" --> RES
  TX -- "ні" --> T["транзакція"]
  T --> UP["один INSERT errors (сортування за fingerprint)<br/>ON CONFLICT MERGE last_seen, level = excluded,<br/>occurrences_count + excluded<br/>RETURNING id, fingerprint, (xmax = 0) AS is_new"]
  UP --> OCC["один INSERT error_occurrences<br/>error_id за fingerprint"]
  OCC --> COMMIT["коміт (будь-яка помилка → відкат усього батча)"]
  COMMIT --> J{"нові групи і ai_jira_enabled?"}
  J -- "так" --> Q["jira-tasks.add(jobId: jira-error-ID)<br/>fire-and-forget, збій лише логується"]
  J -- "ні" --> RES
  Q --> RES["201 { ok, accepted, new }"]
```

## Нотатки

- Кількість запитів до БД на батч стала O(1), а не O(n). Дублі fingerprint усередині батча зливаються в одну групу з `count`.
- Групи вставляються відсортованими за fingerprint, щоб паралельні батчі брали блокування в одному порядку.
- `is_new` визначається трюком Postgres `xmax = 0`. На іншій БД це не працює.
- Група зберігає `stack` першого випадку. `level` береться з останнього.
- `accepted` у відповіді — розмір батча, разом із пропущеними порожніми повідомленнями.
- Збій постановки в Jira-чергу не валить ingest: випадки вже збережено, помилка лише логується.
- Telegram тут не викликається. Нова група вставляється з `is_sended = false`, далі її забирає [telegram.md](telegram.md).
- Глобальний `ValidationPipe` не працює на `@Req()`, тому валідація в контролері ручна. JSON-шлях лишається для скриптів і skill `send-test-error`.
- Protobuf — це обфускація, не захист: схема публічна.

## Пов'язане

- Контракт: [../api.md](../api.md#post-v1ingest)
- Схема в двох місцях: [../api.md](../api.md#зміна-контракту)
