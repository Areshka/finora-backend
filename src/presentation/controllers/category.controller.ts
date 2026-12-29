import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiConflictResponse,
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

import {
  CategoriesResponse,
  CategoryIdParam,
  CategoryResponse,
  CreateCategoryRequest,
  DeleteCategoryConflictResponse,
  DeleteCategoryQuery,
  UpdateCategoryRequest,
} from '@presentation/dto/category.dto'
import { ErrorResponse } from '@presentation/dto/common.dto'

import { CategoryService } from '@use-cases/finance/category.service'

import { CurrentUser } from '@common/decorators/current-user.decorator'
import { SensitiveData } from '@common/decorators/sensitive-data.decorator'
import { AccessTokenGuard } from '@common/guards/access-token.guard'
import { ConfirmedEmailGuard } from '@common/guards/confirmed-email.guard'

@Controller('api/v1/categories')
@ApiTags('Categories')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiUnprocessableEntityResponse({ type: ErrorResponse })
@UseGuards(AccessTokenGuard, ConfirmedEmailGuard)
@SensitiveData()
export class CategoryController {
  constructor(private readonly categories: CategoryService) {}

  @Get()
  @ApiOkResponse({ type: CategoriesResponse })
  async list(@CurrentUser() user: AccessTokenPayload): Promise<CategoriesResponse> {
    return { data: await this.categories.list(user.id) }
  }

  @Post()
  @ApiCreatedResponse({ type: CategoryResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'The name is taken' })
  create(
    @CurrentUser() user: AccessTokenPayload,
    @Body() body: CreateCategoryRequest,
  ): Promise<CategoryResponse> {
    return this.categories.create(user.id, body.name, body.icon, body.color)
  }

  @Patch(':id')
  @ApiOkResponse({ type: CategoryResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'The name is taken' })
  update(
    @CurrentUser() user: AccessTokenPayload,
    @Param() { id }: CategoryIdParam,
    @Body() body: UpdateCategoryRequest,
  ): Promise<CategoryResponse> {
    return this.categories.update(user.id, id, body)
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({
    type: DeleteCategoryConflictResponse,
    description: 'It holds operations and no `moveTo` is given, or it changed meanwhile',
  })
  remove(
    @CurrentUser() user: AccessTokenPayload,
    @Param() { id }: CategoryIdParam,
    @Query() { moveTo }: DeleteCategoryQuery,
  ): Promise<void> {
    return this.categories.remove(user.id, id, moveTo)
  }
}
