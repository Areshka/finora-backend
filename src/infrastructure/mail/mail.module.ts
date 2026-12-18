import { Module } from '@nestjs/common'

import { env } from '@infrastructure/configs/env.config'

import { BrevoMailTransport } from './brevo-mail.transport'
import { MailTransport } from './mail-transport'
import { MailService } from './mail.service'
import { SmtpMailTransport } from './smtp-mail.transport'

@Module({
  providers: [
    {
      provide: MailTransport,
      useFactory: (): MailTransport =>
        env.MAIL_PROVIDER === 'brevo' ? new BrevoMailTransport() : new SmtpMailTransport(),
    },
    MailService,
  ],
  exports: [MailService],
})
export class MailModule {}
