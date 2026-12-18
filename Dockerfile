# syntax = docker/dockerfile:1

FROM node:22-slim AS base
WORKDIR /app

RUN apt-get update && apt-get install -y \
    openssl \
    postgresql-client \
    && rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm@latest-10

# -m creates /home/nodejs: pnpm keeps its store and tool downloads there
RUN useradd -r -m -u 1001 -g node nodejs && \
    chown -R nodejs:node /app

FROM base AS deps
ENV NODE_ENV=development
USER nodejs:node
COPY --chown=nodejs:node package.json pnpm-lock.yaml* ./
RUN pnpm install

FROM base AS builder
ENV NODE_ENV=production
# prisma.config.ts needs DATABASE_URL to load, though generate never connects.
# A placeholder keeps the build independent of any real database; this stage is not shipped.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
USER nodejs:node
COPY --chown=nodejs:node . .
COPY --chown=nodejs:node --from=deps /app/package.json package.json
COPY --chown=nodejs:node --from=deps /app/node_modules node_modules
RUN npx prisma generate && pnpm build

FROM base AS runner
ENV NODE_ENV=production
COPY --chown=nodejs:node --from=builder /app/dist/ ./dist/
COPY --chown=nodejs:node --from=builder /app/prisma ./prisma
COPY --chown=nodejs:node --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --chown=nodejs:node --from=builder /app/package.json ./package.json
COPY --chown=nodejs:node --from=builder /app/node_modules/ ./node_modules/
USER nodejs:node
CMD ["pnpm", "start:prod"]
