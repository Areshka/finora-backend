# finora-backend

API of Finora, a personal finance application (NestJS, Prisma, PostgreSQL, Redis). The frontend lives in `../finora-frontend`.

Health checks, sign-up and email confirmation work. The other auth routes and the current-user routes are a contract only: they validate the request and answer `501`.

```bash
pnpm install
cp .env.example .env
pnpm docker:deps
pnpm db:generate
pnpm start:dev
```

The API listens on http://localhost:3000, its reference is at `/reference`.

## API contract

The DTOs in `src/presentation/dto` are the source of truth. After changing them:

```bash
pnpm generate:openapi                                     # here, writes openapi.json
cd ../finora-frontend && pnpm generate:api-types          # updates api-types.ts
```
