import { Body, Controller, Delete, Get, Patch, Put, UseGuards } from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger'

import type { AccessTokenPayload } from '@infrastructure/security/access-token'

import { ErrorResponse, SuccessResponse } from '@presentation/dto/common.dto'
import {
  ChangePasswordRequest,
  DeleteAccountRequest,
  UpdateUserRequest,
  UserResponse,
} from '@presentation/dto/user.dto'

import { ChangePasswordUseCase } from '@use-cases/user/change-password.use-case'
import { DeleteAccountUseCase } from '@use-cases/user/delete-account.use-case'
import { GetProfileUseCase } from '@use-cases/user/get-profile.use-case'
import { UpdateProfileUseCase } from '@use-cases/user/update-profile.use-case'

import { CurrentUser } from '@common/decorators/current-user.decorator'
import { SensitiveData } from '@common/decorators/sensitive-data.decorator'
import { AccessTokenGuard } from '@common/guards/access-token.guard'
import { ConfirmedEmailGuard } from '@common/guards/confirmed-email.guard'

/** The profile is always the one whose token it is: there is no identifier in the path. */
@Controller('api/v1/users/me')
@ApiTags('Current user')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@UseGuards(AccessTokenGuard, ConfirmedEmailGuard)
@SensitiveData()
export class UserController {
  constructor(
    private readonly readProfile: GetProfileUseCase,
    private readonly saveProfile: UpdateProfileUseCase,
    private readonly passwordChange: ChangePasswordUseCase,
    private readonly accountDeletion: DeleteAccountUseCase,
  ) {}

  @Get()
  @ApiOkResponse({ type: UserResponse })
  getProfile(@CurrentUser() user: AccessTokenPayload): Promise<UserResponse> {
    return this.readProfile.execute(user.id)
  }

  @Patch()
  @ApiOkResponse({ type: UserResponse })
  @ApiUnprocessableEntityResponse({ type: ErrorResponse })
  updateProfile(
    @CurrentUser() user: AccessTokenPayload,
    @Body() body: UpdateUserRequest,
  ): Promise<UserResponse> {
    return this.saveProfile.execute(user.id, body)
  }

  @Put('password')
  @ApiOkResponse({ type: SuccessResponse })
  @ApiUnprocessableEntityResponse({
    type: ErrorResponse,
    description: 'A wrong or missing current password, or a new one equal to it',
  })
  @ApiTooManyRequestsResponse({
    type: ErrorResponse,
    description: 'Five wrong passwords in a row; sign-in is paused too',
  })
  @ApiConflictResponse({ type: ErrorResponse, description: 'The password changed meanwhile' })
  async changePassword(
    @CurrentUser() user: AccessTokenPayload,
    @Body() body: ChangePasswordRequest,
  ): Promise<SuccessResponse> {
    await this.passwordChange.execute({
      userId: user.id,
      sessionId: user.sid,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
    })

    return { success: true, timestamp: new Date().toISOString() }
  }

  @Delete()
  @ApiOkResponse({ type: SuccessResponse })
  @ApiUnprocessableEntityResponse({
    type: ErrorResponse,
    description: 'A wrong or missing current password',
  })
  @ApiTooManyRequestsResponse({ type: ErrorResponse, description: 'Too many wrong passwords' })
  @ApiConflictResponse({ type: ErrorResponse, description: 'The account changed meanwhile' })
  async deleteAccount(
    @CurrentUser() user: AccessTokenPayload,
    @Body() body: DeleteAccountRequest,
  ): Promise<SuccessResponse> {
    await this.accountDeletion.execute({
      userId: user.id,
      sessionId: user.sid,
      currentPassword: body.currentPassword,
    })

    return { success: true, timestamp: new Date().toISOString() }
  }
}
