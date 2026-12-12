# Configuration

Environment is parsed once in `src/infrastructure/configs/env.config.ts` with Zod. `DATABASE_URL` and `REDIS_URL` have no default: a missing value throws at startup, before Nest boots. Other keys fall back to the defaults below.

Copy `.env.example` to `.env`. Do not commit `.env`.

## Variables

| Variable | Default | Used by |
| --- | --- | --- |
| `ENV_NAME` | `development` | `config.env` label |
| `VERSION` | `latest` | Logger `serviceContext.version` |
| `NODE_ENV` | `development` | Pretty logs, Sentry, CORS test bypass |
| `HTTP_PORT` | `3000` | Port `ApplicationBootstrap` listens on |
| `LOG_LEVEL` | `info` | Pino level: `trace`, `debug`, `info`, `warn`, `error`, `fatal` |
| `PRETTY_LOGGING` | `false` | Colorized logs when `true`. Also on when `NODE_ENV=development` |
| `API_ADMIN_USER` | `admin` | Basic auth for `/reference` |
| `API_ADMIN_PASSWORD` | `password` | Basic auth for `/reference` |
| `CORS_ORIGIN` | `http://localhost:3001` | Allowed browser origins |
| `DATABASE_URL` | required | Prisma adapter |
| `REDIS_URL` | required | `ioredis` |
| `DISABLE_RATE_LIMITING` | unset | `true` skips the rate limiter |
| `PERFORMANCE_TESTING` | unset | `true` skips the rate limiter |
| `SENTRY_DSN` | unset | Sentry, production only |
| `SENTRY_TRACES_SAMPLE_RATE` | `0.01` in production, else `0` | Tracing sample rate |
| `SENTRY_PROFILES_SAMPLE_RATE` | `0.005` in production, else `0` | Profiling sample rate |

`.env.example` also sets `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB`. Those are for Docker Compose, not for the Nest process. Compose interpolates them into the Postgres container; the app reads only `DATABASE_URL`.

## CORS

`CORS_ORIGIN` is a comma-separated list of exact origins, or `*` for any. A request from another origin gets no CORS headers, so the browser blocks the response. Requests with no `Origin` header are allowed.

Credentials, methods, and allowed headers are not customized.

## Redis client options

`src/infrastructure/configs/redis.config.ts` (not env-driven, except the URL):

| Option | Value |
| --- | --- |
| `retryAttempts` | 3 |
| `retryDelay` | 1000 ms, capped at 2000 ms per attempt |
| `ttl` | 300 seconds. Stored for callers; `RedisService.set` uses the `ttlSeconds` argument you pass, not this default |

If `REDIS_URL` were empty the config would fall back to `redis://:your_strong_password@localhost:6379/0`. The env schema rejects an empty `REDIS_URL` first, so that fallback is not used in practice.

## App config

`src/infrastructure/configs/app.config.ts` is the object the rest of the process should read: HTTP port, CORS, logger options, Swagger document, and API-doc credentials. `applicationName` is `Finora`.

## OpenAPI

`swagger.config.ts` builds an OpenAPI 3 document titled `Finora API` with a bearer (JWT) security scheme. The scheme documents the API; it does not protect routes, and there is no auth guard yet. `/reference` checks `API_ADMIN_USER` and `API_ADMIN_PASSWORD`.

`api-reference.config.ts` sets the Scalar UI: `bluePlanet` theme, dark mode, classic layout, download button hidden.
