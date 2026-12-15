import { Module } from '@nestjs/common'

import { PrismaModule } from '@infrastructure/database/prisma.module'
import { MailModule } from '@infrastructure/mail/mail.module'

import { CodeQuotaService } from './code-quota.service'
import { EmailCodeService } from './email-code.service'
import { GoogleAccountService } from './google-account.service'
import { GoogleIdentityService } from './google-identity.service'
import { GoogleSignInUseCase } from './google-sign-in.use-case'
import { GoogleSignUpTicketService } from './google-sign-up-ticket.service'
import { GoogleSignUpUseCase } from './google-sign-up.use-case'
import { PasswordPauseService } from './password-pause.service'
import { PasswordResetTokenService } from './password-reset-token.service'
import { RenewSessionUseCase } from './renew-session.use-case'
import { RequestPasswordRecoveryUseCase } from './request-password-recovery.use-case'
import { ResendVerificationCodeUseCase } from './resend-verification-code.use-case'
import { ResetPasswordUseCase } from './reset-password.use-case'
import { SessionService } from './session.service'
import { SignInUseCase } from './sign-in.use-case'
import { SignOutUseCase } from './sign-out.use-case'
import { SignUpUseCase } from './sign-up.use-case'
import { VerificationEmailService } from './verification-email.service'
import { VerifyEmailUseCase } from './verify-email.use-case'
import { VerifyRecoveryCodeUseCase } from './verify-recovery-code.use-case'

@Module({
  imports: [PrismaModule, MailModule],
  providers: [
    CodeQuotaService,
    EmailCodeService,
    PasswordPauseService,
    PasswordResetTokenService,
    SessionService,
    VerificationEmailService,
    RenewSessionUseCase,
    SignInUseCase,
    SignOutUseCase,
    SignUpUseCase,
    VerifyEmailUseCase,
    ResendVerificationCodeUseCase,
    RequestPasswordRecoveryUseCase,
    VerifyRecoveryCodeUseCase,
    ResetPasswordUseCase,
    GoogleAccountService,
    GoogleIdentityService,
    GoogleSignUpTicketService,
    GoogleSignInUseCase,
    GoogleSignUpUseCase,
  ],
  exports: [
    PasswordPauseService,
    RenewSessionUseCase,
    SignInUseCase,
    SignOutUseCase,
    SignUpUseCase,
    VerifyEmailUseCase,
    ResendVerificationCodeUseCase,
    RequestPasswordRecoveryUseCase,
    VerifyRecoveryCodeUseCase,
    ResetPasswordUseCase,
    GoogleSignInUseCase,
    GoogleSignUpUseCase,
  ],
})
export class AuthModule {}
