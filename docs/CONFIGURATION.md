# Configuration

Environment is parsed once in `src/infrastructure/configs/env.config.ts` with Zod. `DATABASE_URL`, `REDIS_URL` and `AUTH_SECRET` have no default: a missing value throws at startup, before Nest boots. Other keys fall back to the defaults below.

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
| `AUTH_SECRET` | required, 32+ characters | Signs access tokens, keys the hashes of emailed codes |
| `SMTP_HOST` | `localhost` | Mail server |
| `SMTP_PORT` | `1025` | Mail server port |
| `SMTP_SECURE` | `false` | `true` for TLS from the start (port 465); otherwise STARTTLS is used when offered |
| `SMTP_USER`, `SMTP_PASSWORD` | unset | Mail account; without a user no authentication is sent |
| `MAIL_FROM` | `Finora <no-reply@finora.local>` | Sender of every email; with Brevo its address must be a confirmed sender |
| `MAIL_PROVIDER` | `smtp` | `smtp` or `brevo` |
| `BREVO_API_KEY` | unset | API key of Brevo; required when `MAIL_PROVIDER=brevo`, otherwise the API does not start |
| `BREVO_API_URL` | `https://api.brevo.com` | Only a localhost address is accepted instead, for the fake Brevo of the tests |
| `GOOGLE_CLIENT_ID` | unset | OAuth client that Google ID tokens must be issued for; without it Google sign-in answers `503` |
| `GOOGLE_ISSUER` | `https://accounts.google.com` | Only a `localhost` address may replace it, for tests |
| `DISABLE_RATE_LIMITING` | unset | `true` skips the rate limiter |
| `PERFORMANCE_TESTING` | unset | `true` skips the rate limiter |
| `SENTRY_DSN` | unset | Sentry, production only |
| `SENTRY_TRACES_SAMPLE_RATE` | `0.01` in production, else `0` | Tracing sample rate |
| `SENTRY_PROFILES_SAMPLE_RATE` | `0.005` in production, else `0` | Profiling sample rate |

`.env.example` also sets `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB`. Those are for Docker Compose, not for the Nest process. Compose interpolates them into the Postgres container; the app reads only `DATABASE_URL`.

## Email

Locally `pnpm docker:deps` starts Mailpit, which keeps every email: http://localhost:8025. In a deployment point the `SMTP_*` variables at a real server, for example a Gmail mailbox with an app password (`smtp.gmail.com`, port 465, `SMTP_SECURE=true`).

Some hosts close outgoing SMTP (Railway Hobby). There set `MAIL_PROVIDER=brevo` and `BREVO_API_KEY`: the codes go to Brevo over HTTPS, from the address of `MAIL_FROM`, which must be a sender confirmed in Brevo. A failed request is logged with its status or network code only, never the key, the recipient or the response body.

If every send fails with `401` in the logs, check the key in Brevo (the log keeps no reason):

- It must be an API key (`xkeysib-…`) from "SMTP & API", not an SMTP key (`xsmtpsib-…`) and not an MCP token.
- Its permissions all start as "None"; set "Transactional email" to "All". Do not test such a key against `/v3/account`, which needs other permissions.
- "Security → Authorized IPs" must not block API keys: the addresses of the host change.
- `MAIL_FROM` must be a sender confirmed in Brevo; without a domain of its own, emails from a free mailbox may land in spam.

## Google sign-in

In Google Cloud Console, under Google Auth Platform, create an OAuth client of type "Web application". Its authorized redirect URI is the web app address plus `/api/auth/callback/google`, for example `http://localhost:3001/api/auth/callback/google`. The web app runs the flow and needs the client ID and secret; the API only checks the ID token and needs the client ID.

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

`swagger.config.ts` builds an OpenAPI 3 document titled `Finora API` with a bearer (JWT) security scheme. The scheme documents the API; a route is protected only where it uses `AccessTokenGuard`. `/reference` checks `API_ADMIN_USER` and `API_ADMIN_PASSWORD`.

`api-reference.config.ts` sets the Scalar UI: `bluePlanet` theme, dark mode, classic layout, download button hidden.
