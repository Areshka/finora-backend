import { Injectable, NotFoundException } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { lockAccount } from './lock-account'

/**
 * Removes every operation of an import, those changed since included, and no manual one. No key
 * is set aside, so the same statement can be uploaded again.
 */
@Injectable()
export class CancelImportUseCase {
  constructor(private readonly db: PrismaService) {}

  execute(userId: string, importId: string): Promise<void> {
    return this.db.$transaction(async (tx) => {
      await lockAccount(tx, userId)

      const { count } = await tx.operation.deleteMany({ where: { userId, importId } })

      if (!count) {
        throw new NotFoundException('Import not found')
      }
    })
  }
}
