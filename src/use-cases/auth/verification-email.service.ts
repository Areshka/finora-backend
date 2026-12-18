import { Injectable } from '@nestjs/common'

import type { EmailCodePurpose, User } from '~/generated/prisma/client'

import { LoggerService } from '@infrastructure/logger/logger-service'
import { MailLocale } from '@infrastructure/mail/locale'
import { MailService } from '@infrastructure/mail/mail.service'

import { CodeQuotaService } from './code-quota.service'
import { EmailCodeService } from './email-code.service'

/** `paced`: the last code is too recent; `spent`: no more codes today. */
export type SendResult = 'sent' | 'paced' | 'spent' | 'failed'

@Injectable()
export class VerificationEmailService {
  private readonly logger = new LoggerService(VerificationEmailService.name)

  constructor(
    private readonly emailCodes: EmailCodeService,
    private readonly mail: MailService,
    private readonly quota: CodeQuotaService,
  ) {}

  async send(user: User, purpose: EmailCodePurpose, locale: MailLocale): Promise<SendResult> {
    if (await this.quota.isSpent(user.id)) return 'spent'

    const code = await this.emailCodes.issue(user.id, purpose)

    if (!code) return 'paced'

    try {
      await this.mail.sendCode(user.email, purpose, code, locale)
    } catch (error) {
      this.logger.error('Could not send the code email', {
        userId: user.id,
        purpose,
        // Not the message: an SMTP error quotes the address of the recipient
        reason: error instanceof Error ? error.name : 'unknown',
        code: (error as { code?: string } | null)?.code,
      })
      await this.emailCodes.release(user.id, purpose)
      return 'failed'
    }

    await this.quota.spend(user.id)

    return 'sent'
  }
}
