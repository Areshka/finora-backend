# Logger

Pino logger used by the Nest process. Configuration lives in `src/infrastructure/configs/logger.config.ts`. Request trace ids are described in [Request pipeline](../../../docs/REQUEST_PIPELINE.md).

## Inject it

`LoggerModule.forRoot()` is global from `AppModule`, so `LoggerService` can be constructed directly:

```ts
private readonly logger = new LoggerService(MyService.name)
```

`LoggerService.withContext('MyService')` is the same thing outside a class field.

`LoggerModule.forContext('Billing')` registers a module-scoped `LoggerService` whose context is `Billing`. `LoggerModule.createLoggerProvider('Billing')` registers a provider token `LoggerService_Billing`.

## Methods

`log`, `info`, `warn`, `debug`, and `verbose` (`verbose` writes Pino `trace`) take a message and either a string context or a structured object:

```ts
this.logger.info('Note created', { noteId })
this.logger.warn('Cache miss', 'NoteUseCase')
```

`error` accepts an `Error`, a string, or a structured object. A second object argument is merged into the log record; a second string is stored as the stack.

Empty messages are dropped. `traceId` is added automatically when the call happens inside a request.

## Output

| Destination | Levels |
| --- | --- |
| stdout | `trace`, `debug`, `info`, `warn` |
| stderr | `error`, `fatal` |

Pretty logging is on when `PRETTY_LOGGING=true`, or `NODE_ENV=development`, or stdout is a TTY and the process is not in production. Otherwise each line is JSON.

Redacted fields (removed, not masked): `pid`, `hostname`, `body.password`, `password`, `token`, `authorization`.

`LOG_LEVEL` sets the minimum level. `pnpm start:dev` forces pretty logging. Production (`pnpm start:prod` with `NODE_ENV=production`) stays on JSON.
