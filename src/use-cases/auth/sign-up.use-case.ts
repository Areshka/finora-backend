import { ConflictException, Injectable } from '@nestjs/common'

import { Prisma, User } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { MailLocale } from '@infrastructure/mail/locale'
import { hashPassword } from '@infrastructure/security/password'

import { SessionService, Tokens } from './session.service'
import { VerificationEmailService } from './verification-email.service'

export interface SignUpInput {
  email: string
  password: string
  phoneNumber?: string
  locale: MailLocale
}

const emailTaken = (): ConflictException =>
  new ConflictException({ errors: { email: ['This email is already registered'] } })

@Injectable()
export class SignUpUseCase {
  constructor(
    private readonly db: PrismaService,
    private readonly sessions: SessionService,
    private readonly verificationEmail: VerificationEmailService,
  ) {}

  async execute({ email, password, phoneNumber, locale }: SignUpInput): Promise<Tokens> {
    const user = await this.createUser(email.toLowerCase(), password, phoneNumber)

    // The account stays when the email fails: the person can ask for the code again
    await this.verificationEmail.send(user, 'EMAIL_VERIFICATION', locale)

    return this.sessions.start(user)
  }

  private async createUser(email: string, password: string, phoneNumber?: string): Promise<User> {
    if (await this.db.user.findUnique({ where: { email } })) {
      throw emailTaken()
    }

    const passwordHash = await hashPassword(password)

    try {
      return await this.db.user.create({
        data: { email, passwordHash, phoneNumber, termsAcceptedAt: new Date() },
      })
    } catch (error) {
      // Another request registered the same email in the meantime
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw emailTaken()
      }
      throw error
    }
  }
}
