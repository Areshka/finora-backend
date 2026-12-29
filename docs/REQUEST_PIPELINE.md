# Request pipeline

`src/main.ts` loads `.env`, then `ApplicationBootstrap.start()` builds the Nest app.

## Startup order

1. If `NODE_ENV=production`, initialize Sentry with the profiling integration.
2. `NestFactory.create(AppModule)` with `rawBody: true` and `LoggerService` as the Nest logger.
3. CORS from `config.cors`.
4. The rate limiter (by the address in `CLIENT_IP_HEADER`, else that of the connection), then the JSON body parsers: 10mb for `/api/v1/imports`, 100kb for everything else.
5. `GET /reference` — HTTP basic auth, then Scalar rendered from the OpenAPI document (`cleanupOpenApiDoc` from `nestjs-zod`).
6. Global filters: `HttpExceptionFilter`, `PrismaExceptionFilter`.
7. Global interceptor: `RestLoggingInterceptor`.
8. `enableShutdownHooks()`, and a `SIGTERM` handler that closes the app.
9. Listen on `HTTP_PORT`.

`ZodValidationPipe` is registered in `AppModule` via `APP_PIPE`, so it runs for every route.

## Health endpoints

All return `200` with `{ "status": "up" }` or `{ "status": "down", "reason": "..." }`. A down dependency does not change the HTTP status; the body reports it. `http` never calls a dependency.

| Method | Path | Check |
| --- | --- | --- |
| `GET` | `/health/http` | Always `up` |
| `GET` | `/health/db` | `SELECT 1` |
| `GET` | `/health/redis` | `PING` |

## Validation

`ZodValidationPipe` turns a `ZodError` into `UnprocessableEntityException` (422). `errors` maps dotted field paths to lists of messages. A problem with the body as a whole is sent as `error`.

## Error body

`HttpExceptionFilter` handles `HttpException` (including the 422 above). `PrismaExceptionFilter` handles `PrismaClientKnownRequestError`. Anything else is not caught by these filters; `RestLoggingInterceptor` wraps an unknown error in `InternalServerErrorException`, which then hits the HTTP filter.

The body carries either `error` (a message the frontend shows) or `errors` (messages per form field), never both.

```json
{
  "timestamp": "2026-01-01T00:00:00.000Z",
  "path": "/resource",
  "statusCode": 409,
  "errors": { "email": ["email already exists"] },
  "requestId": "trace id of the request"
}
```

A refusal to delete a category that holds operations also carries `operations`, their number, beside `error`. The filter passes no other field of an exception on.

The filter also sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `X-XSS-Protection: 1; mode=block`.

Prisma codes mapped to HTTP:

| Code | Status | Meaning |
| --- | --- | --- |
| `P2002` | 409 | Unique constraint. `errors` is `{ [field]: ["<field> already exists"] }` |
| `P2003` | 409 | Foreign key failure |
| `P2014` | 409 | Invalid id |
| `P2025` | 404 | Record not found |
| other | 500 | Unmapped Prisma error |

## Rate limit

`express-rate-limit`: 5000 requests per 15 minutes per client. Over the limit, the response is HTTP 429:

```json
{ "error": "You sent too many requests. Please wait a while then try again" }
```

Standard `RateLimit-*` headers are enabled. See [Local development](DEVELOPMENT.md) for the skip flags.

## Request logging

`RestLoggingInterceptor` assigns a trace id for the request:

- Uses the incoming `X-Request-Id` when present.
- Otherwise generates 16 random bytes as hex.
- Stores it in `AsyncLocalStorage` and echoes it on the response as `X-Request-Id`.

Every log line emitted through `LoggerService` or the Pino wrapper during that request includes `traceId`. The interceptor logs request start and finish at `debug`, including method, URL, body, client IP, user agent, duration, and status. Passwords, tokens, and `authorization` are removed by the Pino redact list. A controller that receives financial data carries `@SensitiveData()`: its request bodies are not logged, and a failure is logged without the error message, which could quote the data. `body.operations` is on the redact list too.

Client IP is taken from `X-Forwarded-For` (first hop), then `X-Real-IP`, `X-Client-IP`, `CF-Connecting-IP`, then the socket address.

HTTP 5xx and Prisma errors are logged at `error`. HTTP 4xx is logged at `debug`. There is no authenticated user yet; `userId` and `userEmail` are `anonymous`.

Responses are the raw controller return value.

## Sentry

Initialized only when `NODE_ENV=production`.

Transactions are dropped for URLs or names containing `health`, and for common static paths (`favicon.ico`, `robots.txt`, stylesheets, scripts, images).

Events drop `authorization` and `cookie` headers. Client exceptions (4xx Nest exceptions) are discarded. Events tagged with `status_code` are sent only when that code is 5xx.

`HttpExceptionFilter` calls `Sentry.captureException` before building the response. The `beforeSend` hook still drops 4xx, so those captures are not stored.

## Logging setup

Pretty, single-line logs when `PRETTY_LOGGING=true`, or `NODE_ENV=development`, or stdout is a TTY and `NODE_ENV` is not `production`. Otherwise logs are JSON. `error` and `fatal` go to stderr; other levels go to stdout.

Service metadata on each record: `serviceContext.service` = `finora-backend`, `serviceContext.version` = `VERSION`.

Details and the injection API: [Logger](../src/infrastructure/logger/README.md).
