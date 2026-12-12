import { Injectable } from '@nestjs/common'

import type { User } from '~/generated/prisma/client'

import { LoggerService } from '@infrastructure/logger/logger-service'
import { MailLocale } from '@infrastructure/mail/locale'
import { MailService } from '@infrastructure/mail/mail.service'

import { EmailCodeService } from './email-code.service'

@Injectable()
export class VerificationEmailService {
  private readonly logger = new LoggerService(VerificationEmailService.name)

  constructor(
    private readonly emailCodes: EmailCodeService,
    private readonly mail: MailService,
  ) {}

  /** False when the email could not be delivered; sending nothing because of the pace is fine. */
  async send(user: User, locale: MailLocale): Promise<boolean> {
    const code = await this.emailCodes.issue(user.id, 'EMAIL_VERIFICATION')

    if (!code) return true

    try {
      await this.mail.sendVerificationCode(user.email, code, locale)
    } catch (error) {
      this.logger.error('Could not send the verification email', {
        userId: user.id,
        reason: error instanceof Error ? error.message : String(error),
      })
      await this.emailCodes.release(user.id, 'EMAIL_VERIFICATION')
      return false
    }

    return true
  }
}
