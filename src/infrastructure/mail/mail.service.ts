import { Injectable, OnModuleDestroy } from '@nestjs/common'
import { createTransport } from 'nodemailer'

import type { EmailCodePurpose } from '~/generated/prisma/client'

import { env } from '@infrastructure/configs/env.config'

import { MailLocale } from './locale'
import { verificationCodeEmail } from './verification-code.template'

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly transport = createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    // A person is waiting for the response, so do not keep the default minutes
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
  })

  async sendCode(
    to: string,
    purpose: EmailCodePurpose,
    code: string,
    locale: MailLocale,
  ): Promise<void> {
    await this.transport.sendMail({
      from: env.MAIL_FROM,
      to,
      ...verificationCodeEmail(purpose, locale, code),
    })
  }

  onModuleDestroy(): void {
    this.transport.close()
  }
}
