# Потік: source maps

Читай, коли змінюєш upload map, розшифровку стеку або її показ у консолі.

Точки входу: `POST /v1/sourcemaps` (CI), `GET /account/errors/:id` і `GET /admin/errors/:id` (розшифровка). Код: `UploadTokenGuard`, `SourcemapsController`, `SourcemapsService`, `parseFrame`/`cleanSource` (`src/sourcemaps/`). Бібліотека — `source-map-js`.

CI завантажує map під релізом, що дорівнює `appVersion` клієнта. Розшифровка йде під час читання деталі помилки, тому працює й для помилок, які прийшли раніше за map.

## Upload

```mermaid
flowchart TD
  CI["CI: curl --data-binary @file.map"] --> RAW["express.raw на /v1/sourcemaps, 20 MB, будь-який Content-Type"]
  RAW --> G{"Bearer ut_… або X-Upload-Token"}
  G -- "немає / не ut_" --> U1["401 Missing upload token"]
  G --> FIND["SELECT projects WHERE upload_token, is_active"]
  FIND -- "немає" --> U2["401 Invalid upload token"]
  FIND --> VAL{"release і file валідні, тіло непорожнє?"}
  VAL -- "ні" --> B1["400"]
  VAL --> JS{"JSON, version 3, mappings — рядок?"}
  JS -- "ні" --> B2["400 Not a v3 source map"]
  JS --> TX["транзакція: DELETE (project, release, file) → INSERT"]
  TX --> PR["prune: видалити релізи за межами 10 останніх<br/>(за max(created_at))"]
  PR --> OK["201 { release, file, size }"]
```

## Розшифровка

```mermaid
flowchart TD
  D["GET …/errors/:id → getErrorDetail"] --> FE["SourcemapsService.forError"]
  FE --> REL["distinct app_version випадків групи<br/>ORDER BY min(occurred_at) ASC, LIMIT 20"]
  REL --> PF["parseFrame для кожного рядка стеку<br/>V8 'at fn (url:l:c)' · Firefox 'fn@url:l:c'"]
  PF --> Q["SELECT id, release, file FROM sourcemaps<br/>WHERE project_id, release IN кандидати, file IN basename-и"]
  Q -- "нічого" --> NULL["symbolicated: null"]
  Q --> PICK["перший кандидат-реліз, у якого є хоч одна map"]
  PICK --> C{"SourceMapConsumer у LRU-кеші (за row id)?"}
  C -- "ні" --> LOAD["SELECT content → new SourceMapConsumer (до 50 у пам'яті)"]
  C -- "так" --> MAP
  LOAD --> MAP["originalPositionFor(line, column − 1)"]
  MAP -- "знайдено" --> RW["at &lt;name або fn&gt; (cleanSource(src):line:col+1)"]
  MAP -- "ні / немає map для файлу" --> KEEP["рядок без змін"]
  RW --> OUT["{ stack, release, resolved, total }"]
  KEEP --> OUT
  FE -- "будь-який виняток" --> NULL
```

## Нотатки

- `upload_token` — секрет. `pk_` для upload не годиться: він у браузерному бандлі, тож будь-хто міг би підмінити map.
- Повторний upload робить DELETE + INSERT, а не upsert. Новий row id означає, що жоден інстанс не візьме з кешу консьюмер старого вмісту.
- Релізи пробуються від найстарішого, бо група зберігає стек свого першого випадку.
- Map шукаються за basename файлу з URL кадру, без query і hash. Хешовані імена Vite роблять його унікальним.
- `forError` ніколи не кидає виняток: зламана map не повинна валити деталь помилки.
- Fingerprint рахується з мінімізованих кадрів, тож новий реліз зазвичай дає нову групу.
- Консоль: `LogsModal.vue` показує розшифрований стек із перемикачем «Show minified», `ProjectCard.vue` — токен, ротацію, CI-крок і релізи.

## Пов'язане

- Контракт — [../api.md](../api.md#post-v1sourcemapsreleaseверсіяfilebasename)
- Як підключити в клієнті — [README](../../../README.md#використання)
