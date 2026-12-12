# Adding a feature

Follow the health-check slice. Names below use a `Note` resource as the example; replace them with the feature you are adding.

## 1. Schema

If the shape is an HTTP contract only, colocate it with the DTO:

`src/presentation/dto/note.dto.ts`

```ts
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

export const CreateNoteSchema = z.object({
  title: z.string().min(1),
})

export class CreateNoteRequest extends createZodDto(CreateNoteSchema) {}
```

If use cases and other features share the contract, put the Zod object in `src/core/schemas` and re-export the DTO from `presentation/dto`. Create `src/core` on first use; the `@core/*` alias already exists. Run `pnpm generate:openapi` after changing a DTO or a route.

## 2. Persistence

Add a model file under `prisma/schema/`, then:

```bash
pnpm db:migrate
```

A repository in `src/infrastructure` is the place that calls `PrismaService`. Inject `PrismaService` into the use case only when the feature is still a thin query, the way health check does.

`PrismaModule` is not global. Import it from the feature module.

## 3. Use case

`src/use-cases/note/note.use-case.ts` — an `@Injectable()` class named `NoteUseCase` (or `CreateNoteUseCase` when the file is one operation).

`src/use-cases/note/note.module.ts`:

```ts
@Module({
  imports: [PrismaModule],
  providers: [NoteUseCase],
  exports: [NoteUseCase],
})
export class NoteModule {}
```

The use case returns data or throws a Nest `HttpException`. It does not read `Request` or set status codes.

## 4. Controller

`src/presentation/controllers/note.controller.ts`

- `@Controller('notes')` and `@ApiTags`
- Constructor-inject the use case
- Type the body parameter as `CreateNoteRequest` so the global Zod pipe runs
- Document success with `@ApiOkResponse` / `@ApiCreatedResponse`

Register `NoteModule` in `AppModule` `imports` and `NoteController` in `controllers`, matching `HealthCheckModule` and `HealthCheckController`.

## 5. Cross-cutting pieces you get for free

You do not register these again:

- Zod validation and the 422 field map
- HTTP and Prisma exception JSON
- Request logging and `X-Request-Id`
- Rate limiting and CORS
- `/reference`, which picks up new controllers from the OpenAPI document on the next boot

Optional helpers: `StandardApiResponses()` for a fixed set of status descriptions, `IdSchema` for UUID params, `getPage` for offset pagination.

## 6. Redis

`RedisModule` is global. Inject `RedisService` and call `get`, `set(key, value, ttlSeconds?)`, `del`, or `ping`. Values are strings; serialize in the caller.

## Checklist

- [ ] Zod schema and `createZodDto` class
- [ ] Prisma model and `pnpm db:migrate`, if the feature stores data
- [ ] `*UseCase` and feature module
- [ ] Controller registered on `AppModule`
- [ ] Feature module imported from `AppModule`
- [ ] `pnpm lint` and `pnpm typecheck`
