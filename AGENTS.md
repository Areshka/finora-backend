# Finora Backend — Agent Guide

Single source of instructions for coding agents. `CLAUDE.md` imports this file. Details live in `docs/`; read the relevant one before editing that area.

## What this repo is

The API of Finora, a personal finance web app: NestJS, Prisma, PostgreSQL, Redis. The frontend is a separate repository in `../finora-frontend`; its default UI language is Ukrainian.

Health checks, the auth routes and the finance routes (categories, statement import, operations by month) work. The current-user routes are a contract only: they validate the request and answer `501`.

## Layout

```
src/
  presentation/    controllers, DTOs (Zod + createZodDto)
  use-cases/       one folder per feature
  infrastructure/  bootstrap, configs, database, redis, logger, common (filters, pipes, ...)
  scripts/         generate-openapi
prisma/schema/     one .prisma file per model
docs/              structure, configuration, naming, request pipeline
openapi.json       generated API contract
```

## Commands

Node 22+, pnpm. Copy `.env.example` to `.env` first.

```bash
pnpm install
pnpm docker:deps          # Postgres, Redis and Mailpit
pnpm db:generate
pnpm start:dev            # http://localhost:3000, API reference at /reference
pnpm typecheck
pnpm lint                 # applies fixes
pnpm build
pnpm test                 # API tests; needs docker:deps, db:migrate and build
pnpm db:migrate
pnpm generate:openapi     # writes openapi.json
```

## Rules agents get wrong

1. **Contract.** DTOs in `presentation/dto` are the source of truth. After changing a DTO or a route run `pnpm generate:openapi` here, then `pnpm generate:api-types` in the frontend. Never edit `openapi.json` or the frontend `api-types.ts` by hand.
2. **Errors.** A response carries either `error` (a message the user sees) or `errors` (`{ field: string[] }`, field names as in the request), never both. Throw Nest `HttpException`s; do not build error bodies in controllers. Internal details never go into `error`.
3. **Secrets in logs.** A new request field holding a password, token or code goes into the `redact` list in `infrastructure/configs/logger.config.ts`. A controller that receives financial data carries `@SensitiveData()`.
4. **Layers.** Controllers only call use cases; use cases do not read `Request` or set status codes; `infrastructure` does not import from `use-cases`.
5. **Env.** A new variable goes into `env.config.ts`, `.env.example` and `docs/CONFIGURATION.md`. Read it through `env`, not `process.env`.
6. **Migrations.** Change `prisma/schema/` and run `pnpm db:migrate`. Never edit a migration that is already committed. `src/generated/` is off limits.
7. **Passwords.** The password rules in `presentation/dto/common.dto.ts` mirror the frontend ones; change both together.

## Git

- Conventional Commits, in English: `feat:`, `fix:`, `docs:`, `chore:`, `ci:`.
- As in the frontend: branch from `develop`, open the pull request into `develop`, release from `develop` into `main`.
- Commit and push only when asked.

## Specs and planning

Product description, specs and plans live in `../finora-specs` (BMad Method). Read the spec of a story before implementing it; a pull request names the spec it implements. Code is written only after the spec is approved; small fixes that change no behaviour need no spec.

## Before you finish

Run `pnpm typecheck`, `pnpm lint` and `pnpm build`. CI (`.github/workflows/ci.yml`) also fails when `openapi.json` is out of date.

## Where to read more

| Area                          | Document                    |
| ----------------------------- | --------------------------- |
| Layers, folders, path aliases | `docs/PROJECT_STRUCTURE.md` |
| New feature, step by step     | `docs/ADDING_A_FEATURE.md`  |
| File and class names          | `docs/NAMING_CONVENTIONS.md` |
| Validation, errors, logging   | `docs/REQUEST_PIPELINE.md`  |
| Environment variables, CORS   | `docs/CONFIGURATION.md`     |
| Local run, Docker, Prisma     | `docs/DEVELOPMENT.md`       |
