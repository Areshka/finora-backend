import { Body, Controller, Delete, Get, NotImplementedException, Patch, Put } from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger'

import { ErrorResponse, SuccessResponse } from '@presentation/dto/common.dto'
import { ChangePasswordRequest, UpdateUserRequest, UserResponse } from '@presentation/dto/user.dto'

/**
 * API contract only: requests are validated, the logic is not written yet.
 * There is no auth guard yet either.
 */
@Controller('api/v1/users/me')
@ApiTags('Current user')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErrorResponse })
export class UserController {
  @Get()
  @ApiOkResponse({ type: UserResponse })
  getProfile(): Promise<UserResponse> {
    throw new NotImplementedException()
  }

  @Patch()
  @ApiOkResponse({ type: UserResponse })
  @ApiUnprocessableEntityResponse({ type: ErrorResponse })
  updateProfile(@Body() _body: UpdateUserRequest): Promise<UserResponse> {
    throw new NotImplementedException()
  }

  @Put('password')
  @ApiOkResponse({ type: SuccessResponse })
  @ApiUnprocessableEntityResponse({ type: ErrorResponse })
  changePassword(@Body() _body: ChangePasswordRequest): Promise<SuccessResponse> {
    throw new NotImplementedException()
  }

  @Delete()
  @ApiOkResponse({ type: SuccessResponse })
  deleteAccount(): Promise<SuccessResponse> {
    throw new NotImplementedException()
  }
}
