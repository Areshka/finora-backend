import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { MailLocale } from '@infrastructure/mail/locale'

import { TooManyRequestsException } from '@common/exceptions/too-many-requests.exception'

import { VerificationEmailService } from './verification-email.service'

@Injectable()
export class ResendVerificationCodeUseCase {
  constructor(
    private readonly db: PrismaService,
    private readonly verificationEmail: VerificationEmailService,
  ) {}

  async execute({ userId, locale }: { userId: string; locale: MailLocale }): Promise<void> {
    const user = await this.db.user.findUnique({ where: { id: userId } })

    if (!user) {
      throw new UnauthorizedException()
    }

    if (user.emailConfirmedAt) return

    const result = await this.verificationEmail.send(user, 'EMAIL_VERIFICATION', locale)

    if (result === 'failed') {
      throw new ServiceUnavailableException('Email could not be sent. Please try again later')
    }

    if (result === 'spent') {
      throw new TooManyRequestsException('Too many codes today. Try again tomorrow')
    }
  }
}
