import { Controller, Get, Query, UseGuards } from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger'

import type { AccessTokenPayload } from '@infrastructure/security/access-token'

import { ErrorResponse } from '@presentation/dto/common.dto'
import { DashboardQuery, DashboardResponse } from '@presentation/dto/dashboard.dto'

import { DashboardUseCase } from '@use-cases/finance/dashboard.use-case'

import { CurrentUser } from '@common/decorators/current-user.decorator'
import { SensitiveData } from '@common/decorators/sensitive-data.decorator'
import { AccessTokenGuard } from '@common/guards/access-token.guard'
import { ConfirmedEmailGuard } from '@common/guards/confirmed-email.guard'

@Controller('api/v1/dashboard')
@ApiTags('Dashboard')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiUnprocessableEntityResponse({ type: ErrorResponse })
@UseGuards(AccessTokenGuard, ConfirmedEmailGuard)
@SensitiveData()
export class DashboardController {
  constructor(private readonly dashboard: DashboardUseCase) {}

  @Get()
  @ApiOkResponse({ type: DashboardResponse })
  read(
    @CurrentUser() user: AccessTokenPayload,
    @Query() { month }: DashboardQuery,
  ): Promise<DashboardResponse> {
    return this.dashboard.execute(user.id, month)
  }
}
