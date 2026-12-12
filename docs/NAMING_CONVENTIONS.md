# Naming Conventions

## Files

kebab-case, with a role suffix:

| Suffix | Role |
| --- | --- |
| `.module.ts` | Nest module |
| `.controller.ts` | HTTP controller |
| `.use-case.ts` | Application service |
| `.service.ts` | Infrastructure service |
| `.repository.ts` | Persistence adapter (not in the starter yet) |
| `.dto.ts` | Zod schema and `createZodDto` class |
| `.schema.ts` | Zod schema without an HTTP DTO |
| `.filter.ts` | Exception filter |
| `.interceptor.ts` | Interceptor |
| `.guard.ts` | Guard (not in the starter yet) |
| `.config.ts` | Config object |

Examples: `health-check.use-case.ts`, `prisma.exception.filter.ts`, `env.config.ts`.

## Classes and functions

| Role | Pattern | Example |
| --- | --- | --- |
| Use case | `*UseCase` | `HealthCheckUseCase` |
| Module | `*Module` | `HealthCheckModule` |
| Controller | `*Controller` | `HealthCheckController` |
| Repository | `*Repository` | `UserRepository` |
| Zod schema | `*Schema` | `HealthCheckStatusSchema` |
| Request DTO | `*Request` | `CreateUserRequest` |
| Response DTO | `*Response` | `HealthCheckStatusResponse` |

ESLint requires `PascalCase` for types, classes, and enums. Variables may be `camelCase`, `PascalCase`, `UPPER_CASE`, or `snake_case`. A leading `_` marks an unused binding.

## Zod, types, DTOs

1. Define the Zod schema.
2. Infer a type with `z.infer<typeof Schema>` when a TypeScript type is needed outside Nest.
3. Expose the HTTP contract with `createZodDto(Schema)` from `nestjs-zod`.

Domain schemas that several layers share belong in `src/core/schemas`. Schemas that exist only as an HTTP contract can stay in `src/presentation/dto`, which is what `health-check.dto.ts` does.

`ZodValidationPipe` is global (`APP_PIPE`). A controller method validates automatically when a parameter uses a `createZodDto` class. Failures become HTTP 422 with a map of field path to message. See [Request pipeline](REQUEST_PIPELINE.md).

## Modules

One Nest module per feature under `src/use-cases/<feature>/`.

- The feature module provides and exports the use case.
- It imports the infrastructure modules that use case needs (`PrismaModule`, `RedisModule`).
- Controllers stay in `src/presentation/controllers` and are registered on `AppModule` (current pattern) or on the feature module.

`LoggerModule` and `RedisModule` are global. `PrismaModule` is not; import it where `PrismaService` is injected.

## Logger context

Pass the class name so log lines can be filtered:

```ts
private readonly logger = new LoggerService(HealthCheckUseCase.name)
```

Outside injection, `LoggerService.withContext('Name')` or `LoggerModule.forContext('Name')` sets the same label.
