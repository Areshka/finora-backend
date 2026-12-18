import 'dotenv/config'

import { writeFileSync } from 'fs'
import { join } from 'path'

/**
 * Writes `openapi.json` without starting the app. Preview mode creates no providers,
 * so Postgres and Redis do not have to be running.
 */
async function generate(): Promise<void> {
  // The env schema requires these, although nothing connects to them here
  process.env.DATABASE_URL ??= 'postgresql://localhost:5432/finora'
  process.env.REDIS_URL ??= 'redis://localhost:6379/0'
  process.env.AUTH_SECRET ??= 'placeholder-used-only-to-generate-the-contract'

  const { NestFactory } = await import('@nestjs/core')
  const { SwaggerModule } = await import('@nestjs/swagger')
  const { cleanupOpenApiDoc } = await import('nestjs-zod')
  const { AppModule } = await import('../app.module')
  const { openApiDocument } = await import('../infrastructure/configs/swagger.config')

  const app = await NestFactory.create(AppModule, { preview: true, logger: ['error'] })
  const document = cleanupOpenApiDoc(SwaggerModule.createDocument(app, openApiDocument))

  writeFileSync(join(process.cwd(), 'openapi.json'), `${JSON.stringify(document, null, 2)}\n`)

  await app.close()
}

generate().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error)
    process.exit(1)
  },
)
