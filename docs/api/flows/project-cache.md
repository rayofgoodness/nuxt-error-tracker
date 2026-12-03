# Потік: кеш проєкту й авторизація ingest

Читай, коли змінюєш `ProjectAuthGuard`, кеш проєктів або редагування проєкту.

Точка входу: кожен `POST /v1/ingest`. Код: `ProjectAuthGuard` (`src/projects/project-auth.guard.ts`), `ProjectsService.findByPublicKey` / `update` / `invalidate` (`src/projects/projects.service.ts`).

Guard знаходить проєкт за публічним ключем через Redis-кеш, перевіряє Origin і рахує rate limit у Redis.

```mermaid
flowchart TD
  K["X-Public-Key або ?key="] -- "немає" --> U1["401 Missing public key"]
  K --> F["findByPublicKey"]
  F --> RG["Redis GET project:&lt;pk&gt;"]
  RG -- "рядок" --> P["JSON.parse: Project або null"]
  RG -- "null (немає в кеші)" --> DB
  RG -- "помилка Redis" --> DB["SELECT projects WHERE public_key, is_active"]
  DB --> SET["Redis SET project:&lt;pk&gt; EX 60<br/>(промах кешується як 'null')"]
  SET --> P
  P -- "null" --> U2["401 Invalid public key"]
  P --> O{"allowed_origins порожній?"}
  O -- "ні, Origin не в списку" --> U3["401 Origin not allowed"]
  O --> RL["Redis INCR rl:&lt;projectId&gt;:&lt;хвилина&gt;<br/>EXPIRE 90 на першому"]
  O -- "так" --> RL
  RL -- "> rate_limit_per_minute" --> T["429 Rate limit exceeded"]
  RL -- "помилка Redis: fail-open" --> OK
  RL --> OK["req.project = project"]

  ED["ProjectsService.update"] --> W["UPDATE projects"]
  W --> INV["Redis DEL project:&lt;pk&gt;"]
```

## Нотатки

- Кеш спільний для всіх інстансів. Редагування через `update` застосовується одразу. Прямі зміни в БД — не пізніше ніж за 60 с (TTL).
- Промахи теж кешуються (рядок `'null'`), тож щойно створений проєкт може до 60 с вважатися невідомим, якщо його ключ раніше вже пробували.
- Без Redis guard не падає: проєкт береться з БД, а rate limit пропускає все (fail-open). Клієнт Redis відмовляє одразу, без черги — [../operations.md](../operations.md#деградація-без-redis).
- Rate limit — фіксоване вікно в одну хвилину, ключ живе 90 с.
- `UploadTokenGuard` (source maps) кеш не використовує: він ходить у БД напряму.

## Пов'язане

- [ingest.md](ingest.md)
- Автентифікація — [../architecture.md](../architecture.md#автентифікація)
