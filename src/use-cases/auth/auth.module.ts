import { Module } from '@nestjs/common'

import { PrismaModule } from '@infrastructure/database/prisma.module'
import { MailModule } from '@infrastructure/mail/mail.module'

import { EmailCodeService } from './email-code.service'
import { ResendVerificationCodeUseCase } from './resend-verification-code.use-case'
import { SessionService } from './session.service'
import { SignUpUseCase } from './sign-up.use-case'
import { VerificationEmailService } from './verification-email.service'
import { VerifyEmailUseCase } from './verify-email.use-case'

@Module({
  imports: [PrismaModule, MailModule],
  providers: [
    EmailCodeService,
    SessionService,
    VerificationEmailService,
    SignUpUseCase,
    VerifyEmailUseCase,
    ResendVerificationCodeUseCase,
  ],
  exports: [SignUpUseCase, VerifyEmailUseCase, ResendVerificationCodeUseCase],
})
export class AuthModule {}
