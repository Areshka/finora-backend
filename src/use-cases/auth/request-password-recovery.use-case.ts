import { Injectable } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { LoggerService } from '@infrastructure/logger/logger-service'
import { MailLocale } from '@infrastructure/mail/locale'

import { VerificationEmailService } from './verification-email.service'

@Injectable()
export class RequestPasswordRecoveryUseCase {
  private readonly logger = new LoggerService(RequestPasswordRecoveryUseCase.name)

  constructor(
    private readonly db: PrismaService,
    private readonly verificationEmail: VerificationEmailService,
  ) {}

  /**
   * Returns before anything is looked up or sent: neither the time of the answer nor a
   * mail failure or a spent limit may tell whether the email has an account.
   */
  execute({ email, locale }: { email: string; locale: MailLocale }): void {
    this.send(email.toLowerCase(), locale).catch((error: unknown) => {
      this.logger.error('Could not send the recovery code', {
        // Not the message: an SMTP error quotes the address of the recipient
        reason: error instanceof Error ? error.name : 'unknown',
      })
    })
  }

  private async send(email: string, locale: MailLocale): Promise<void> {
    const user = await this.db.user.findUnique({ where: { email } })

    if (user) {
      await this.verificationEmail.send(user, 'PASSWORD_RECOVERY', locale)
    }
  }
}
