# Розробка

Читай, коли піднімаєш стек локально, пишеш тести або готуєш коміт.

Шляхи — відносно кореня репозиторію.

## Пакети

Три незалежні пакети, без workspace-тулінгу. Менеджер — **bun**, у кожного свій `bun.lock`.

| Пакет | Що | Документація |
|---|---|---|
| `api/` | NestJS 11 API | цей каталог |
| `admin-ui/` | Vue 3 + Vite SPA консолі | [../admin-ui/architecture.md](../admin-ui/architecture.md) |
| `packages/nuxt-error-tracker/` | Nuxt 3 SDK, публікується в npm | [README](../../packages/nuxt-error-tracker/README.md) |

У `packages/nuxt-error-tracker/` закомічені і `bun.lock`, і `pnpm-lock.yaml`. Другий потрібен лише для `nuxt-module-build`. Не видаляти жоден.

## Локальний стек

```bash
docker compose up -d
```

Postgres на **5434**, Redis на **6381**. Порти нестандартні, бо 5432/6379 на цій машині зайняті іншими контейнерами.

```bash
cp api/.env.example api/.env
```

```bash
cd api && bun install && bun run migrate
```

```bash
cd api && bun run start:dev
```

API на `:3040`. Консоль з HMR — окремо:

```bash
cd admin-ui && bun install && bun run dev
```

Vite на `:5173` проксює API на `:3040`. Для консолі, яку віддає сам API, — `cd admin-ui && bun run build`.

Тестовий батч помилок — skill `send-test-error` (`.claude/skills/send-test-error/`), весь стек одним кроком — skill `dev-up`.

## Тести

Vitest, лише в `api/`. Spec-файли лежать поруч із кодом (`*.spec.ts`) і виключені з `nest build`.

```bash
cd api && bun run test
```

Один файл:

```bash
cd api && bun run test src/sourcemaps/sourcemaps.service.spec.ts
```

Перевірка типів консолі — частина її білду (`vue-tsc -b`).

## Стиль коду

Biome з кореня: без крапок з комою, одинарні лапки, відступ 2. Hook після редагування форматує файл сам.

```bash
bun run format
```

- `noExplicitAny` вимкнено.
- `import type` — для type-only імпортів, **але ніколи** для класів, які Nest інжектить у конструктор, і для DTO в `@Body()`. Type-only імпорт прибирає клас із `emitDecoratorMetadata`, і застосунок падає на старті з `UnknownDependenciesException`. Через це правило Biome `useImportType` вимкнене — не вмикати.
- Валідація DTO — декоратори class-validator.
- Biome показує хибні `noUnusedVariables`/`noUnusedImports` у `.vue`: він не бачить використання в `<template>`.

## Git

- Conventional Commits, опис **українською**: `fix(api): звільняти :3040 перед стартом`.
- Робота прямо в `main`. Пуш у `main` запускає автодеплой ([deployment.md](deployment.md)).
- Комітити й пушити лише на явне прохання.

## Відомі проблеми середовища

Під Node 26 `nest build` падає з `MODULE_NOT_FOUND` на `glob`. Тоді для локальної перевірки збірки — `npx tsc -p tsconfig.json --outDir <тимчасова тека>`.
