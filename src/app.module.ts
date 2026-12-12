import { Module } from '@nestjs/common'
import { APP_PIPE } from '@nestjs/core'
import { SentryModule } from '@sentry/nestjs/setup'

import { PrismaModule } from '@infrastructure/database/prisma.module'
import { LoggerModule } from '@infrastructure/logger/logger.module'
import { RedisModule } from '@infrastructure/redis/redis.module'

import { AuthController } from '@presentation/controllers/auth.controller'
import { HealthCheckController } from '@presentation/controllers/health-check.controller'
import { UserController } from '@presentation/controllers/user.controller'

import { HealthCheckModule } from '@use-cases/health-check/health-check.module'

import { ZodValidationPipe } from '@common/pipe/zod-validation.pipe'

@Module({
  imports: [
    SentryModule.forRoot(),
    LoggerModule.forRoot(),
    PrismaModule,
    RedisModule,
    HealthCheckModule,
  ],
  controllers: [HealthCheckController, AuthController, UserController],
  providers: [
    {
      provide: APP_PIPE,
      useClass: ZodValidationPipe,
    },
  ],
})
export class AppModule {}
