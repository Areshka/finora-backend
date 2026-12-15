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
import { OperationMonthQuery, OperationMonthResponse } from '@presentation/dto/operation.dto'

import { ListOperationsUseCase } from '@use-cases/finance/list-operations.use-case'

import { CurrentUser } from '@common/decorators/current-user.decorator'
import { SensitiveData } from '@common/decorators/sensitive-data.decorator'
import { AccessTokenGuard } from '@common/guards/access-token.guard'
import { ConfirmedEmailGuard } from '@common/guards/confirmed-email.guard'

@Controller('api/v1/operations')
@ApiTags('Operations')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiUnprocessableEntityResponse({ type: ErrorResponse })
@UseGuards(AccessTokenGuard, ConfirmedEmailGuard)
@SensitiveData()
export class OperationController {
  constructor(private readonly listOperations: ListOperationsUseCase) {}

  @Get()
  @ApiOkResponse({ type: OperationMonthResponse })
  list(
    @CurrentUser() user: AccessTokenPayload,
    @Query() query: OperationMonthQuery,
  ): Promise<OperationMonthResponse> {
    return this.listOperations.execute(user.id, query.month, query.page)
  }
}
