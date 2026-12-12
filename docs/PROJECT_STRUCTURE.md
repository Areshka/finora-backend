# Project Structure

Clean Architecture layers. This repository ships infrastructure, a health check, and the API contract for auth and the current user (routes that answer 501). Domain code is added per feature; nothing in `infrastructure` should import from `use-cases`.

## Layers

```
src/
├── main.ts                          # loads dotenv, starts ApplicationBootstrap
├── app.module.ts                    # root module
├── generated/prisma/                # Prisma client (gitignored, created by prisma generate)
├── use-cases/
│   └── health-check/
│       ├── health-check.module.ts
│       └── health-check.use-case.ts
├── presentation/
│   ├── controllers/
│   │   └── health-check.controller.ts
│   └── dto/
│       └── health-check.dto.ts
└── infrastructure/
    ├── bootstrap/
    │   └── application.bootstrap.ts
    ├── configs/
    ├── database/
    │   ├── prisma.module.ts
    │   └── prisma.service.ts
    ├── redis/
    │   ├── redis.module.ts
    │   └── redis.service.ts
    ├── logger/
    └── common/
        ├── filters/
        ├── interceptors/
        ├── middlewares/
        ├── pipe/
        ├── decorators/
        ├── schemas/
        └── utils/
```

`src/core/` is not in the tree yet. The `@core/*` alias is already configured for domain contracts that must stay free of NestJS: Zod schemas, interfaces, and types. Create the folder with the first feature that needs them. The health check keeps its schema next to the DTO in `presentation/dto`.

## What each layer owns

| Layer | Owns | Must not own |
| --- | --- | --- |
| `core` | Schemas, interfaces, pure types | Nest decorators, Prisma, HTTP |
| `use-cases` | Orchestration for one feature (`*UseCase`) | HTTP status codes, request objects |
| `presentation` | Controllers, `createZodDto` classes, Swagger metadata | SQL, Redis commands |
| `infrastructure` | Process startup, env, Prisma, Redis, logging, filters, pipes | Feature rules |

Adapters that do not exist yet (repositories, mail, object storage) belong in `infrastructure` and are called from use cases.

## Data flow

The only vertical slice today:

```
GET /health/db
  → HealthCheckController
  → HealthCheckUseCase
  → PrismaService.$queryRaw / RedisService.ping
```

`HealthCheckController` is registered on `AppModule`. `HealthCheckModule` provides and exports `HealthCheckUseCase` and imports `PrismaModule` and `RedisModule`.

A feature with persistence should grow into:

```
Controller → Use case → Repository (infrastructure) → PrismaService
```

## Path aliases

Defined in `tsconfig.json` and mirrored in the Jest `moduleNameMapper`.

| Alias | Path |
| --- | --- |
| `@core/*` | `src/core/*` |
| `@use-cases/*` | `src/use-cases/*` |
| `@presentation/*` | `src/presentation/*` |
| `@infrastructure/*` | `src/infrastructure/*` |
| `@common/*` | `src/infrastructure/common/*` |
| `~/*` | `src/*` |

ESLint (`import-x/order`) enforces blank lines between groups and this order: external packages, then `~/`, `@core`, `@infrastructure`, `@presentation`, `@use-cases`, other `@*`, then relative imports. Each group is alphabetical.

## Prisma

`prisma/schema/` is a multi-file schema. `prisma/schema/base.prisma` sets the PostgreSQL datasource and generates the client to `src/generated/prisma`. `prisma.config.ts` points Prisma at that folder and at `prisma/migrations`.

`PrismaService` extends the generated `PrismaClient` and connects through `PrismaPg` using `DATABASE_URL`. It connects on module init and disconnects on destroy.

## Shared helpers

These live under `infrastructure/common` and are not wired into a feature yet:

| File | Export |
| --- | --- |
| `schemas/id.schema.ts` | `IdSchema` — UUID string |
| `utils/getPage.ts` | `getPage(page, limit = 10)` — Prisma `skip` offset |
| `utils/code-generator.ts` | `generateNumericCode()` — 6-digit code |
| `decorators/api-responses.decorator.ts` | `StandardApiResponses`, `ApiResponses` |
