import { Injectable } from '@nestjs/common'

import type { User } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { SessionService, Tokens } from './session.service'

/** Lets the owner of an email that Google has verified into the account with that email. */
@Injectable()
export class GoogleAccountService {
  constructor(
    private readonly db: PrismaService,
    private readonly sessions: SessionService,
  ) {}

  async open(user: User): Promise<Tokens> {
    return this.sessions.start(user.emailConfirmedAt ? user : await this.takeOver(user.id))
  }

  /**
   * Whoever registered an unconfirmed account has not proved that the email is theirs, so
   * nothing they typed or opened may stay.
   */
  private takeOver(userId: string): Promise<User> {
    return this.db.$transaction(async (tx) => {
      // First, so that the row is locked against a sign-in with the old password
      const { count } = await tx.user.updateMany({
        where: { id: userId, emailConfirmedAt: null },
        data: { emailConfirmedAt: new Date(), passwordHash: null, phoneNumber: null },
      })

      // Nothing to remove when the email was confirmed in the meantime
      if (count > 0) {
        await tx.session.deleteMany({ where: { userId } })
        await tx.emailCode.deleteMany({ where: { userId } })
      }

      return tx.user.findUniqueOrThrow({ where: { id: userId } })
    })
  }
}
