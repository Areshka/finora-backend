import { Injectable, NotFoundException } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { lockAccount } from './lock-account'

/**
 * Removes an operation. An imported one leaves its key behind, so that the same statement
 * uploaded again does not bring it back.
 */
@Injectable()
export class DeleteOperationUseCase {
  constructor(private readonly db: PrismaService) {}

  execute(userId: string, id: string): Promise<void> {
    return this.db.$transaction(async (tx) => {
      await lockAccount(tx, userId)

      const operation = await tx.operation.findFirst({
        where: { id, userId },
        select: { sourceKey: true, importId: true },
      })

      if (!operation) {
        throw new NotFoundException('Operation not found')
      }

      await tx.operation.delete({ where: { id } })

      if (operation.importId && operation.sourceKey) {
        await tx.ignoredSourceKey.create({ data: { userId, sourceKey: operation.sourceKey } })
      }
    })
  }
}
