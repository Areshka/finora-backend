import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { MailLocale } from '@infrastructure/mail/locale'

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

    if (!(await this.verificationEmail.send(user, locale))) {
      throw new ServiceUnavailableException('Email could not be sent. Please try again later')
    }
  }
}
