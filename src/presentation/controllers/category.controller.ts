import { Controller, Get, UseGuards } from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger'

import type { AccessTokenPayload } from '@infrastructure/security/access-token'

import { CategoriesResponse } from '@presentation/dto/category.dto'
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
@UseGuards(AccessTokenGuard, ConfirmedEmailGuard)
@SensitiveData()
export class CategoryController {
  constructor(private readonly categories: CategoryService) {}

  @Get()
  @ApiOkResponse({ type: CategoriesResponse })
  async list(@CurrentUser() user: AccessTokenPayload): Promise<CategoriesResponse> {
    return { data: await this.categories.list(user.id) }
  }
}
