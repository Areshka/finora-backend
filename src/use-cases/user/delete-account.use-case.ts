import { ConflictException, Injectable } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { CurrentPasswordService } from './current-password.service'

export interface DeleteAccountInput {
  userId: string
  sessionId: string
  currentPassword?: string
}

@Injectable()
export class DeleteAccountUseCase {
  constructor(
    private readonly db: PrismaService,
    private readonly current: CurrentPasswordService,
  ) {}

  /**
   * One statement: the database removes the account and, through `ON DELETE CASCADE`, all that
   * is tied to it, in one transaction. An import running meanwhile holds the account row, so
   * the delete waits for it, and one that starts later finds no account.
   */
  async execute({ userId, sessionId, currentPassword }: DeleteAccountInput): Promise<void> {
    const user = await this.current.liveUser(userId, sessionId)

    await this.current.check(user, currentPassword)

    const { count } = await this.db.user.deleteMany({
      where: { id: user.id, passwordHash: user.passwordHash },
    })

    // The password changed meanwhile, so the one that was checked is no longer the password
    if (count === 0) {
      throw new ConflictException('The account changed meanwhile. Try again')
    }

    await this.current.clearTries(user)
  }
}
