import { createTransport } from 'nodemailer'

import { env } from '@infrastructure/configs/env.config'

import { MailMessage, MailTransport } from './mail-transport'

/** SMTP through nodemailer: Mailpit locally, any mail server elsewhere. */
export class SmtpMailTransport extends MailTransport {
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

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail(message)
  }

  close(): void {
    this.transport.close()
  }
}
