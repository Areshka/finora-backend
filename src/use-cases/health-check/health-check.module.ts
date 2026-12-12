import { Module } from '@nestjs/common'

import { PrismaModule } from '@infrastructure/database/prisma.module'
import { RedisModule } from '@infrastructure/redis/redis.module'

import { HealthCheckUseCase } from './health-check.use-case'

@Module({
  imports: [PrismaModule, RedisModule],
  providers: [HealthCheckUseCase],
  exports: [HealthCheckUseCase],
})
export class HealthCheckModule {}
