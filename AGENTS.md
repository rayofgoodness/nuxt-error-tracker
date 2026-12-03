# AGENTS.md

Binding guidance for agents working in this repository. Read it before any change; follow the links for area detail.

## What this is

Multi-tenant frontend error-tracking SaaS (Sentry-like). Three independent packages, **no workspace tooling**, each with its own `bun.lock`:

- `api/` — NestJS 11 (Express), Knex + Postgres, ioredis, BullMQ, protobufjs. Also serves the console.
- `admin-ui/` — Vue 3 + Vite SPA console (repo root, NOT under `packages/`).
- `packages/nuxt-error-tracker/` — publishable Nuxt 3 client SDK (ESM-only).

## Where to look

| Task | Read |
|---|---|
| Module boundaries, data model, auth, how the console is served | `docs/api/architecture.md` |
| Ingest, project cache, Jira, Telegram, source maps behaviour | `docs/api/flows/README.md`, then the one flow file |
| Endpoint shapes, contract changes | `docs/api/api.md` |
| Env vars, per-project settings, hard limits | `docs/api/configuration.md` |
| Local stack, tests, code style, git | `docs/api/development.md` |
| Deploy pipeline, migrations | `docs/api/deployment.md` |
| Background jobs, retention, access, Redis outage | `docs/api/operations.md` |
| Console routes and components | `docs/admin-ui/architecture.md` |
| SDK options and wire format | `packages/nuxt-error-tracker/README.md` |

## Commands

- Package manager is **bun** (not npm). Local infra: `docker compose up -d` — Postgres on **5434**, Redis on **6381** (non-default on purpose; other containers hold 5432/6379, and 6381 may already belong to another project's Redis — don't stop it).
- API: `cd api && bun run start:dev` (frees `:3040` first). Migrations: `cd api && bun run migrate`.
- Console: `cd admin-ui && bun run build` (typechecks via `vue-tsc -b`); `bun run dev` for HMR on `:5173`.
- SDK: `cd packages/nuxt-error-tracker && bun run build`.
- Tests: `cd api && bun run test` — **Vitest, not Jest**. Specs sit next to source (`*.spec.ts`).
- Format/lint: `bun run format` from the repo root (Biome; a hook also formats edited files).

## Invariants for any change

- **Never `import type` a class Nest injects or a DTO used in `@Body()`.** It strips the class from decorator metadata and boot fails with `UnknownDependenciesException`. Biome's `useImportType` is disabled for this reason — keep it off.
- **Ingest schema lives in two files**: `api/src/ingest/ingest.codec.ts` (`INGEST_PROTO`) and the hand-rolled encoder in `packages/nuxt-error-tracker/src/runtime/ingest.codec.ts` (no protobufjs dependency, on purpose). Field numbers must match.
- **`/account/*` routes always check ownership** (`findOwned`, `errorBelongsToUser`, `filterErrorsOwnedBy`) — never trust a public key alone.
- **`pk_` is public; `ut_` is secret.** Ingest takes `pk_` via `X-Public-Key` **or** `?key=` — the query param serves `sendBeacon`, don't remove it. Source-map upload takes only `ut_`.
- **CORS stays wide open** in `main.ts`; origin allowlisting happens in `ProjectAuthGuard`.
- **Jira dedup is double**: BullMQ `jobId: jira-error-<id>` plus the `jira_key` check in the processor. Keep both.
- **Ingest upsert relies on Postgres `xmax = 0`** to detect new groups — Postgres-only.
- **Edit projects through `ProjectsService.update`**: it invalidates the Redis cache; direct DB writes stay stale up to 60 s.
- **Body parser order in `main.ts` matters**: the `/v1/sourcemaps` raw parser must stay before the global ones.
- **SDK must never break the host app**: plugin skipped when config is missing or under `nuxt dev` (unless `captureInDev`), all capture wrapped in try/catch.
- **Migrations run after build and before restart, and a rollback doesn't revert them** — keep each migration compatible with the previous code.
- DTO validation uses class-validator decorators. `noExplicitAny` is off.

## Do not "fix"

- `packages/nuxt-error-tracker/` has both `bun.lock` and `pnpm-lock.yaml`; pnpm's exists only for `nuxt-module-build`. Keep both.
- `api/src/config/` is an empty placeholder for env validation, not dead code.
- Biome's `noUnused*` warnings in `.vue` files are false positives (template usage is invisible to it).

## Finishing a change

1. `cd api && bun run test`; if the console changed, `cd admin-ui && bun run build`.
2. `bun run format` from the root.
3. Update the doc that owns the fact you changed (one fact, one home — link, don't restate); update a flow diagram in the same change as the flow.
4. Commit and push **only when explicitly asked**. Conventional Commits with the description **in Ukrainian**, e.g. `fix(api): звільняти :3040 перед стартом`. Work directly on `main`; a push to `main` auto-deploys to production.
