# finora-backend

API of Finora, a personal finance application (NestJS, Prisma, PostgreSQL, Redis). The frontend lives in `../finora-frontend`.

Health checks, sign-up, email confirmation, sign-in, session renewal, sign-out, password recovery and Google sign-in work. The current-user routes are a contract only: they validate the request and answer `501`.

```bash
pnpm install
cp .env.example .env   # then set AUTH_SECRET, at least 32 characters
pnpm docker:deps
pnpm db:generate
pnpm db:migrate
pnpm start:dev
```

The API listens on http://localhost:3000, its reference is at `/reference`.

## Emails (Mailpit)

`pnpm docker:deps` also starts Mailpit, which catches every email the API sends: nothing leaves your machine. Open the inbox at http://localhost:8025, no login needed. Its emails are lost on restart.

The defaults already point at it. To deliver real emails, set the `SMTP_*` variables and `MAIL_FROM` (see [docs/CONFIGURATION.md](docs/CONFIGURATION.md)).

## Database (Prisma Studio)

Browse and edit the local database, with the containers running:

```bash
pnpm exec prisma studio --port 5555
```

It opens http://localhost:5555 and connects with `DATABASE_URL` from `.env`.

## API contract

The DTOs in `src/presentation/dto` are the source of truth. After changing them:

```bash
pnpm generate:openapi                                     # here, writes openapi.json
cd ../finora-frontend && pnpm generate:api-types          # updates api-types.ts
```
