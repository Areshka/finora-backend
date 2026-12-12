# Local development

## First run

```bash
cp .env.example .env
pnpm install
pnpm docker:deps
pnpm db:generate
pnpm start:dev
```

`pnpm start:dev` sets `PRETTY_LOGGING=true` and runs `nest start --watch`. The app listens on `HTTP_PORT` (3000).

## Dependencies in Docker

`pnpm docker:deps` runs `docker compose up -d`:

| Service | Image | Port | Container |
| --- | --- | --- | --- |
| postgres | `postgres:17-alpine` | 5432 | `finora_db` |
| redis | `redis:latest` | 6379 | `finora_redis` |
| mailpit | `axllent/mailpit:latest` | 1025 (SMTP), 8025 (inbox) | `finora_mail` |

Data volumes: `finora_postgres_data`, `finora_redis_data`; Mailpit forgets its emails on restart. The services join the `finora_network` bridge.

`pnpm docker:down` stops the containers and keeps the volumes.

Compose does not start the Nest process. The `Dockerfile` is a separate production image.

## Prisma

Schema files live in `prisma/schema/`. `base.prisma` has the generator and datasource; each model has its own file.

```bash
pnpm db:generate       # write src/generated/prisma
pnpm db:migrate        # prisma migrate dev (needs DATABASE_URL and a model change)
pnpm db:migrate:prod   # prisma migrate deploy
```

`pnpm build` generates the client before `nest build`. `src/generated/` is gitignored. Import the client from `~/generated/prisma/client`.

Add the next model as another file in `prisma/schema/` (for example `prisma/schema/user.prisma`). Prisma loads every `.prisma` file in that directory.

`PrismaService` logs Prisma warnings and errors only. Query logging is not enabled.

## Quality checks

```bash
pnpm lint
pnpm typecheck
pnpm test
```

Prettier (`pnpm format`) uses no semicolons, single quotes, a print width of 100, and trailing commas.

ESLint flags `any` as an error and warns when an exported function has no return type. Generated code, `dist`, and `coverage` are ignored.

Jest matches `*.spec.ts` anywhere in the repo. The `moduleNameMapper` matches the TypeScript path aliases.

`test/` holds API tests that start the built app and drive it over HTTP. Before `pnpm test`, run `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`. They use `DATABASE_URL`, `REDIS_URL` and Mailpit (`MAILPIT_URL`, default `http://localhost:8025`).

## Production image

`Dockerfile` is a three-stage build on `node:22.13-slim`:

1. `deps` — `pnpm install` as the `nodejs` user (uid 1001)
2. `builder` — `prisma generate` and `pnpm build`
3. `runner` — `dist`, `prisma`, and the `node_modules` produced by the install stage (that install runs with `NODE_ENV=development`, so devDependencies are included). The command is `pnpm start:prod`.

The image does not include Compose. Pass `DATABASE_URL`, `REDIS_URL`, and the other variables from [Configuration](CONFIGURATION.md) at runtime. In production, Sentry initializes only when `NODE_ENV=production` (see [Request pipeline](REQUEST_PIPELINE.md)).

## Rate limiter during tests

The limiter allows 5000 requests per 15 minutes. It is skipped entirely when any of these is set:

- `NODE_ENV=test`
- `DISABLE_RATE_LIMITING=true`
- `PERFORMANCE_TESTING=true`
