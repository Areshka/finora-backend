import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  NotImplementedException,
  Post,
  UseGuards,
} from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger'

import { ResendVerificationCodeUseCase } from '~/use-cases/auth/resend-verification-code.use-case'
import { SignUpUseCase } from '~/use-cases/auth/sign-up.use-case'
import { VerifyEmailUseCase } from '~/use-cases/auth/verify-email.use-case'

import type { MailLocale } from '@infrastructure/mail/locale'
import type { AccessTokenPayload } from '@infrastructure/security/access-token'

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

import { CurrentUser } from '@common/decorators/current-user.decorator'
import { ScreenLocale } from '@common/decorators/screen-locale.decorator'
import { AccessTokenGuard } from '@common/guards/access-token.guard'

const ApiScreenLanguage = (): MethodDecorator =>
  ApiHeader({
    name: 'Accept-Language',
    required: false,
    description: 'Language of the email: `en`, otherwise Ukrainian',
  })

/**
 * Sign-up and email confirmation work; the other routes are a contract only and answer `501`.
 */
@Controller('api/v1/auth')
@ApiTags('Auth')
@ApiUnprocessableEntityResponse({ type: ErrorResponse })
export class AuthController {
  constructor(
    private readonly signUpUseCase: SignUpUseCase,
    private readonly verifyEmailUseCase: VerifyEmailUseCase,
    private readonly resendVerificationCodeUseCase: ResendVerificationCodeUseCase,
  ) {}

  @Post('sign-in')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: TokensResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  signIn(@Body() _body: SignInRequest): Promise<TokensResponse> {
    throw new NotImplementedException()
  }

  @Post('sign-up')
  @ApiScreenLanguage()
  @ApiCreatedResponse({ type: TokensResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  signUp(@Body() body: SignUpRequest, @ScreenLocale() locale: MailLocale): Promise<TokensResponse> {
    return this.signUpUseCase.execute({
      email: body.email,
      password: body.password,
      phoneNumber: body.phoneNumber,
      locale,
    })
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AccessTokenGuard)
  @ApiBearerAuth()
  @ApiOkResponse({ type: TokensResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  verifyEmail(
    @Body() body: VerifyEmailRequest,
    @CurrentUser() user: AccessTokenPayload,
  ): Promise<TokensResponse> {
    return this.verifyEmailUseCase.execute({
      userId: user.id,
      sessionId: user.sid,
      code: body.code,
    })
  }

  @Post('resend-verification-code')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AccessTokenGuard)
  @ApiBearerAuth()
  @ApiScreenLanguage()
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  resendVerificationCode(
    @CurrentUser() user: AccessTokenPayload,
    @ScreenLocale() locale: MailLocale,
  ): Promise<void> {
    return this.resendVerificationCodeUseCase.execute({
      userId: user.id,
      locale,
    })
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
