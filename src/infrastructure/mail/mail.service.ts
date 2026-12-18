import { Injectable, OnModuleDestroy } from '@nestjs/common'

import type { EmailCodePurpose } from '~/generated/prisma/client'

import { env } from '@infrastructure/configs/env.config'

import { MailLocale } from './locale'
import { MailTransport } from './mail-transport'
import { verificationCodeEmail } from './verification-code.template'

@Injectable()
export class MailService implements OnModuleDestroy {
  constructor(private readonly transport: MailTransport) {}

  async sendCode(
    to: string,
    purpose: EmailCodePurpose,
    code: string,
    locale: MailLocale,
  ): Promise<void> {
    await this.transport.send({
      from: env.MAIL_FROM,
      to,
      ...verificationCodeEmail(purpose, locale, code),
    })
  }

  onModuleDestroy(): void {
    this.transport.close()
  }
}
