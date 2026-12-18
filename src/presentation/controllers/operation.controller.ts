import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger'

import type { AccessTokenPayload } from '@infrastructure/security/access-token'

import { ErrorResponse } from '@presentation/dto/common.dto'
import {
  CreateOperationRequest,
  OperationIdParam,
  OperationMonthQuery,
  OperationMonthResponse,
  OperationResponse,
  UpdateOperationRequest,
} from '@presentation/dto/operation.dto'

import { CreateOperationUseCase } from '@use-cases/finance/create-operation.use-case'
import { DeleteOperationUseCase } from '@use-cases/finance/delete-operation.use-case'
import { ListOperationsUseCase } from '@use-cases/finance/list-operations.use-case'
import { UpdateOperationUseCase } from '@use-cases/finance/update-operation.use-case'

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
  constructor(
    private readonly listOperations: ListOperationsUseCase,
    private readonly createOperation: CreateOperationUseCase,
    private readonly updateOperation: UpdateOperationUseCase,
    private readonly deleteOperation: DeleteOperationUseCase,
  ) {}

  @Get()
  @ApiOkResponse({ type: OperationMonthResponse })
  list(
    @CurrentUser() user: AccessTokenPayload,
    @Query() query: OperationMonthQuery,
  ): Promise<OperationMonthResponse> {
    const { month, page, ...filters } = query

    return this.listOperations.execute(user.id, month, page, filters)
  }

  @Post()
  @ApiCreatedResponse({ type: OperationResponse })
  create(
    @CurrentUser() user: AccessTokenPayload,
    @Body() body: CreateOperationRequest,
  ): Promise<OperationResponse> {
    return this.createOperation.execute(user.id, body)
  }

  @Put(':id')
  @ApiOkResponse({ type: OperationResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  update(
    @CurrentUser() user: AccessTokenPayload,
    @Param() { id }: OperationIdParam,
    @Body() body: UpdateOperationRequest,
  ): Promise<OperationResponse> {
    return this.updateOperation.execute(user.id, id, body)
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ErrorResponse })
  remove(
    @CurrentUser() user: AccessTokenPayload,
    @Param() { id }: OperationIdParam,
  ): Promise<void> {
    return this.deleteOperation.execute(user.id, id)
  }
}
