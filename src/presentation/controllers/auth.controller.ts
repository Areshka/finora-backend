import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  NotImplementedException,
  Post,
} from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger'

import {
  ForgotPasswordRequest,
  RefreshTokenRequest,
  ResetPasswordRequest,
  ResetTokenResponse,
  SignInRequest,
  SignUpRequest,
  TokensResponse,
  VerifyEmailRequest,
  VerifyResetCodeRequest,
} from '@presentation/dto/auth.dto'
import { ErrorResponse } from '@presentation/dto/common.dto'

/**
 * API contract only: requests are validated, the logic is not written yet.
 */
@Controller('api/v1/auth')
@ApiTags('Auth')
@ApiUnprocessableEntityResponse({ type: ErrorResponse })
export class AuthController {
  @Post('sign-in')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: TokensResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  signIn(@Body() _body: SignInRequest): Promise<TokensResponse> {
    throw new NotImplementedException()
  }

  @Post('sign-up')
  @ApiCreatedResponse({ type: TokensResponse })
  signUp(@Body() _body: SignUpRequest): Promise<TokensResponse> {
    throw new NotImplementedException()
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOkResponse({ type: TokensResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  verifyEmail(@Body() _body: VerifyEmailRequest): Promise<TokensResponse> {
    throw new NotImplementedException()
  }

  @Post('resend-verification-code')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  resendVerificationCode(): Promise<void> {
    throw new NotImplementedException()
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  forgotPassword(@Body() _body: ForgotPasswordRequest): Promise<void> {
    throw new NotImplementedException()
  }

  @Post('forgot-password/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ResetTokenResponse })
  verifyResetCode(@Body() _body: VerifyResetCodeRequest): Promise<ResetTokenResponse> {
    throw new NotImplementedException()
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: TokensResponse })
  resetPassword(@Body() _body: ResetPasswordRequest): Promise<TokensResponse> {
    throw new NotImplementedException()
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: TokensResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  refresh(@Body() _body: RefreshTokenRequest): Promise<TokensResponse> {
    throw new NotImplementedException()
  }
}
