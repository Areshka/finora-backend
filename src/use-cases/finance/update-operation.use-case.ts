import { Injectable, NotFoundException } from '@nestjs/common'

import { OperationType } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { type ListedOperation, toListedOperation } from './listed-operation'
import { lockAccount } from './lock-account'
import { type OperationInput, checkOwnCategory, fieldError, signed } from './manual-operation'

/**
 * Replaces the values of an operation. A transfer stays a transfer, with no category; the time
 * of day of an imported operation is kept, and its key never changes.
 */
@Injectable()
export class UpdateOperationUseCase {
  constructor(private readonly db: PrismaService) {}

  execute(userId: string, id: string, input: OperationInput): Promise<ListedOperation> {
    return this.db.$transaction(async (tx) => {
      // A manual operation may be what a statement row was just called the same as
      await lockAccount(tx, userId)

      const current = await tx.operation.findFirst({ where: { id, userId } })

      if (!current) {
        throw new NotFoundException('Operation not found')
      }

      const transfer = current.type === OperationType.TRANSFER

      if (transfer !== (input.type === 'transfer')) {
        throw fieldError('type', 'The type of this operation cannot be changed')
      }

      if (input.type === 'expense' && !input.categoryId) {
        throw fieldError('categoryId', 'Choose a category')
      }

      const categoryId = input.type === 'expense' ? input.categoryId! : null

      if (categoryId) {
        await checkOwnCategory(tx, userId, categoryId)
      }

      // The sign of a transfer stays: it says which way the money went
      const amount = transfer
        ? current.amount.isNegative()
          ? `-${input.amount}`
          : input.amount
        : signed(input.type, input.amount)
      const time = current.occurredAt.toISOString().slice(10, 19)

      const { count } = await tx.operation.updateMany({
        where: { id, userId },
        data: {
          type: transfer
            ? OperationType.TRANSFER
            : input.type === 'expense'
              ? OperationType.EXPENSE
              : OperationType.INCOME,
          amount,
          occurredAt: new Date(`${input.date}${time}Z`),
          description: input.description ?? '',
          categoryId,
        },
      })

      if (!count) {
        throw new NotFoundException('Operation not found')
      }

      return toListedOperation(await tx.operation.findUniqueOrThrow({ where: { id } }))
    })
  }
}
