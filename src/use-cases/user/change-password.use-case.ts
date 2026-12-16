import {
  ConflictException,
  Injectable,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { hashPassword, verifyPassword } from '@infrastructure/security/password'

import { CurrentPasswordService } from './current-password.service'

export interface ChangePasswordInput {
  userId: string
  sessionId: string
  currentPassword?: string
  newPassword: string
}

@Injectable()
export class ChangePasswordUseCase {
  constructor(
    private readonly db: PrismaService,
    private readonly current: CurrentPasswordService,
  ) {}

  /** Ends every other session of the account; the one that asked stays. */
  async execute({
    userId,
    sessionId,
    currentPassword,
    newPassword,
  }: ChangePasswordInput): Promise<void> {
    const user = await this.current.liveUser(userId, sessionId)

    // The hashes take hundreds of milliseconds and 128 MB: never under a row lock
    await this.current.check(user, currentPassword)

    if (user.passwordHash && (await verifyPassword(newPassword, user.passwordHash))) {
      throw new UnprocessableEntityException({
        errors: { newPassword: ['The new password must differ from the current one'] },
      })
    }

    const passwordHash = await hashPassword(newPassword)

    await this.db.$transaction(async (tx) => {
      // Locks the row against a sign-in with the old password; zero rows: it changed meanwhile
      const { count } = await tx.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash },
        data: { passwordHash },
      })

      if (count === 0) {
        throw new ConflictException('The password changed meanwhile. Try again')
      }

      await tx.session.deleteMany({ where: { userId: user.id, id: { not: sessionId } } })

      // This session ended meanwhile: nothing changes
      if ((await tx.session.count({ where: { id: sessionId, userId: user.id } })) === 0) {
        throw new UnauthorizedException()
      }
    })

    await this.current.clearTries(user)
  }
}
