import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger'

import { GoogleSignInUseCase } from '~/use-cases/auth/google-sign-in.use-case'
import { GoogleSignUpUseCase } from '~/use-cases/auth/google-sign-up.use-case'
import { RenewSessionUseCase } from '~/use-cases/auth/renew-session.use-case'
import { RequestPasswordRecoveryUseCase } from '~/use-cases/auth/request-password-recovery.use-case'
import { ResendVerificationCodeUseCase } from '~/use-cases/auth/resend-verification-code.use-case'
import { ResetPasswordUseCase } from '~/use-cases/auth/reset-password.use-case'
import { SignInUseCase } from '~/use-cases/auth/sign-in.use-case'
import { SignOutUseCase } from '~/use-cases/auth/sign-out.use-case'
import { SignUpUseCase } from '~/use-cases/auth/sign-up.use-case'
import { VerifyEmailUseCase } from '~/use-cases/auth/verify-email.use-case'
import { VerifyRecoveryCodeUseCase } from '~/use-cases/auth/verify-recovery-code.use-case'

import type { MailLocale } from '@infrastructure/mail/locale'
import type { AccessTokenPayload } from '@infrastructure/security/access-token'

import {
  ForgotPasswordRequest,
  GoogleSignInRequest,
  GoogleSignInResponse,
  GoogleSignUpRequest,
  RefreshTokenRequest,
  ResetPasswordRequest,
  ResetTokenResponse,
  SignInRequest,
  SignOutRequest,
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

@Controller('api/v1/auth')
@ApiTags('Auth')
@ApiUnprocessableEntityResponse({ type: ErrorResponse })
export class AuthController {
  constructor(
    private readonly signInUseCase: SignInUseCase,
    private readonly renewSessionUseCase: RenewSessionUseCase,
    private readonly signOutUseCase: SignOutUseCase,
    private readonly signUpUseCase: SignUpUseCase,
    private readonly verifyEmailUseCase: VerifyEmailUseCase,
    private readonly resendVerificationCodeUseCase: ResendVerificationCodeUseCase,
    private readonly requestPasswordRecoveryUseCase: RequestPasswordRecoveryUseCase,
    private readonly verifyRecoveryCodeUseCase: VerifyRecoveryCodeUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    private readonly googleSignInUseCase: GoogleSignInUseCase,
    private readonly googleSignUpUseCase: GoogleSignUpUseCase,
  ) {}

  @Post('sign-in')
  @HttpCode(HttpStatus.OK)
  @ApiScreenLanguage()
  @ApiOkResponse({ type: TokensResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  @ApiTooManyRequestsResponse({ type: ErrorResponse })
  signIn(@Body() body: SignInRequest, @ScreenLocale() locale: MailLocale): Promise<TokensResponse> {
    return this.signInUseCase.execute({ email: body.email, password: body.password, locale })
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

  // Called by the web app's server with the ID token it got from Google
  @Post('google')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: GoogleSignInResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  google(@Body() body: GoogleSignInRequest): Promise<GoogleSignInResponse> {
    return this.googleSignInUseCase.execute(body.idToken)
  }

  @Post('google/sign-up')
  @ApiCreatedResponse({ type: TokensResponse })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  googleSignUp(@Body() body: GoogleSignUpRequest): Promise<TokensResponse> {
    return this.googleSignUpUseCase.execute(body.ticket)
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
  @ApiTooManyRequestsResponse({ type: ErrorResponse })
  resendVerificationCode(
    @CurrentUser() user: AccessTokenPayload,
    @ScreenLocale() locale: MailLocale,
  ): Promise<void> {
    return this.resendVerificationCodeUseCase.execute({
      userId: user.id,
      locale,
    })
  }

  // The same answer whether or not the email has an account
  @Post('forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiScreenLanguage()
  @ApiNoContentResponse()
  forgotPassword(@Body() body: ForgotPasswordRequest, @ScreenLocale() locale: MailLocale): void {
    this.requestPasswordRecoveryUseCase.execute({ email: body.email, locale })
  }

  @Post('forgot-password/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ResetTokenResponse })
  verifyResetCode(@Body() body: VerifyResetCodeRequest): Promise<ResetTokenResponse> {
    return this.verifyRecoveryCodeUseCase.execute({ email: body.email, code: body.code })
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  resetPassword(@Body() body: ResetPasswordRequest): Promise<void> {
    return this.resetPasswordUseCase.execute({
      email: body.email,
      token: body.token,
      newPassword: body.newPassword,
    })
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: TokensResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  refresh(@Body() body: RefreshTokenRequest): Promise<TokensResponse> {
    return this.renewSessionUseCase.execute(body.refreshToken)
  }

  // Takes the refresh token, not the access one, which may have expired by now
  @Post('sign-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  signOut(@Body() body: SignOutRequest): Promise<void> {
    return this.signOutUseCase.execute(body.refreshToken)
  }
}
