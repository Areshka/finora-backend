import { randomUUID } from 'crypto'

import { Injectable, UnauthorizedException } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { MailLocale } from '@infrastructure/mail/locale'
import { hashPassword, verifyPassword } from '@infrastructure/security/password'

import { TooManyRequestsException } from '@common/exceptions/too-many-requests.exception'

import { PasswordPauseService } from './password-pause.service'
import { SessionService, Tokens } from './session.service'
import { VerificationEmailService } from './verification-email.service'

export interface SignInInput {
  email: string
  password: string
  locale: MailLocale
}

@Injectable()
export class SignInUseCase {
  // Checked for an unknown email, so that it answers no faster than a wrong password
  private unusedHash?: Promise<string>

  constructor(
    private readonly db: PrismaService,
    private readonly sessions: SessionService,
    private readonly pause: PasswordPauseService,
    private readonly verificationEmail: VerificationEmailService,
  ) {}

  async execute({ email, password, locale }: SignInInput): Promise<Tokens> {
    const address = email.toLowerCase()

    if (!(await this.pause.registerTry(address))) {
      throw new TooManyRequestsException('Too many wrong passwords. Try again in 15 minutes')
    }

    const user = await this.db.user.findUnique({ where: { email: address } })
    this.unusedHash ??= hashPassword(randomUUID())
    const matches = await verifyPassword(password, user?.passwordHash ?? (await this.unusedHash))

    if (!user || !matches) {
      throw new UnauthorizedException('Wrong email or password')
    }

    await this.pause.clear(address)

    // The confirmation screen says a code is on its way; a mail failure must not stop sign-in
    if (!user.emailConfirmedAt) {
      await this.verificationEmail.send(user, 'EMAIL_VERIFICATION', locale)
    }

    return this.sessions.start(user)
  }
}
