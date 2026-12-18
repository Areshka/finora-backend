import { Controller, Get } from '@nestjs/common'
import { ApiOkResponse, ApiTags } from '@nestjs/swagger'

import { PublicStatsResponse } from '@presentation/dto/stats.dto'

import { PublicStatsUseCase } from '@use-cases/stats/public-stats.use-case'

@Controller('api/v1/stats')
@ApiTags('Stats')
export class StatsController {
  constructor(private readonly publicStats: PublicStatsUseCase) {}

  @Get('public')
  @ApiOkResponse({ type: PublicStatsResponse })
  read(): Promise<PublicStatsResponse> {
    return this.publicStats.execute()
  }
}
