import { Injectable, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common'

import type { User } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { verifyPassword } from '@infrastructure/security/password'

import { PasswordPauseService } from '@use-cases/auth/password-pause.service'

import { TooManyRequestsException } from '@common/exceptions/too-many-requests.exception'

/** What the password change and the deletion share: a live session and the current password. */
@Injectable()
export class CurrentPasswordService {
  constructor(
    private readonly db: PrismaService,
    private readonly pause: PasswordPauseService,
  ) {}

  /**
   * The user of a token whose session is still open. The access token outlives its session by
   * up to 15 minutes, which is fine for reading but not for changes.
   */
  async liveUser(userId: string, sessionId: string): Promise<User> {
    const session = await this.db.session.findFirst({
      where: { id: sessionId, userId },
      include: { user: true },
    })

    if (!session) throw new UnauthorizedException()

    return session.user
  }

  /**
   * An account without a password needs none. A wrong one counts in the sign-in counter, so
   * that a stolen token cannot be used to guess the password; the counter is cleared by the
   * caller once the change is made.
   */
  async check(user: User, currentPassword: string | undefined): Promise<void> {
    if (user.passwordHash === null) return

    if (!currentPassword) {
      throw new UnprocessableEntityException({
        errors: { currentPassword: ['Enter your current password'] },
      })
    }

    if (!(await this.pause.registerTry(user.email))) {
      throw new TooManyRequestsException('Too many wrong passwords. Try again in 15 minutes')
    }

    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new UnprocessableEntityException({
        errors: { currentPassword: ['The current password is wrong'] },
      })
    }
  }

  clearTries(user: User): Promise<void> {
    return this.pause.clear(user.email)
  }
}
