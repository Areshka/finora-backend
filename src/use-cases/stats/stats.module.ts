import { Module } from '@nestjs/common'

import { PrismaModule } from '@infrastructure/database/prisma.module'

import { PublicStatsUseCase } from './public-stats.use-case'

@Module({
  imports: [PrismaModule],
  providers: [PublicStatsUseCase],
  exports: [PublicStatsUseCase],
})
export class StatsModule {}
