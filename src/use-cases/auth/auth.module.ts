import { Module } from '@nestjs/common'

import { PrismaModule } from '@infrastructure/database/prisma.module'
import { MailModule } from '@infrastructure/mail/mail.module'

import { CodeQuotaService } from './code-quota.service'
import { EmailCodeService } from './email-code.service'
import { PasswordPauseService } from './password-pause.service'
import { RenewSessionUseCase } from './renew-session.use-case'
import { ResendVerificationCodeUseCase } from './resend-verification-code.use-case'
import { SessionService } from './session.service'
import { SignInUseCase } from './sign-in.use-case'
import { SignOutUseCase } from './sign-out.use-case'
import { SignUpUseCase } from './sign-up.use-case'
import { VerificationEmailService } from './verification-email.service'
import { VerifyEmailUseCase } from './verify-email.use-case'

@Module({
  imports: [PrismaModule, MailModule],
  providers: [
    CodeQuotaService,
    EmailCodeService,
    PasswordPauseService,
    SessionService,
    VerificationEmailService,
    RenewSessionUseCase,
    SignInUseCase,
    SignOutUseCase,
    SignUpUseCase,
    VerifyEmailUseCase,
    ResendVerificationCodeUseCase,
  ],
  exports: [
    RenewSessionUseCase,
    SignInUseCase,
    SignOutUseCase,
    SignUpUseCase,
    VerifyEmailUseCase,
    ResendVerificationCodeUseCase,
  ],
})
export class AuthModule {}
