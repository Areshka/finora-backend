import { Module } from '@nestjs/common'
import { APP_PIPE } from '@nestjs/core'
import { SentryModule } from '@sentry/nestjs/setup'

import { PrismaModule } from '@infrastructure/database/prisma.module'
import { LoggerModule } from '@infrastructure/logger/logger.module'
import { RedisModule } from '@infrastructure/redis/redis.module'
import { SecurityModule } from '@infrastructure/security/security.module'

import { AuthController } from '@presentation/controllers/auth.controller'
import { CategoryController } from '@presentation/controllers/category.controller'
import { DashboardController } from '@presentation/controllers/dashboard.controller'
import { HealthCheckController } from '@presentation/controllers/health-check.controller'
import { ImportController } from '@presentation/controllers/import.controller'
import { OperationController } from '@presentation/controllers/operation.controller'
import { StatsController } from '@presentation/controllers/stats.controller'
import { UserController } from '@presentation/controllers/user.controller'

import { AuthModule } from '@use-cases/auth/auth.module'
import { FinanceModule } from '@use-cases/finance/finance.module'
import { HealthCheckModule } from '@use-cases/health-check/health-check.module'
import { StatsModule } from '@use-cases/stats/stats.module'
import { UserModule } from '@use-cases/user/user.module'

import { ZodValidationPipe } from '@common/pipe/zod-validation.pipe'

@Module({
  imports: [
    SentryModule.forRoot(),
    LoggerModule.forRoot(),
    PrismaModule,
    RedisModule,
    SecurityModule,
    HealthCheckModule,
    AuthModule,
    FinanceModule,
    StatsModule,
    UserModule,
  ],
  controllers: [
    HealthCheckController,
    AuthController,
    UserController,
    CategoryController,
    ImportController,
    OperationController,
    DashboardController,
    StatsController,
  ],
  providers: [
    {
      provide: APP_PIPE,
      useClass: ZodValidationPipe,
    },
  ],
})
export class AppModule {}
