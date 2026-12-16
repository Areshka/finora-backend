import { Injectable, NotFoundException } from '@nestjs/common'

import { type Operation, OperationType } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { type ListedOperation, toListedOperation } from './listed-operation'
import { lockAccount } from './lock-account'
import {
  MANUAL_DESCRIPTION_LENGTH,
  type OperationInput,
  checkOwnCategory,
  classify,
  fieldError,
  signed,
} from './manual-operation'

/**
 * A form that does not know of refunds or of moved incomes sends neither field, and must not
 * erase them: what was not sent stays as saved, as far as the new values still allow it. An
 * explicit `false` or `null` removes it.
 */
const keepUnsent = (input: OperationInput, current: Operation): OperationInput => {
  const incoming = input.type === 'income'
  const isRefund = input.isRefund ?? (incoming && current.isRefund)
  const month = current.incomeMonth?.toISOString().slice(0, 7)

  return {
    ...input,
    isRefund,
    incomeMonth:
      input.incomeMonth === undefined && incoming && !isRefund ? month : input.incomeMonth,
    // The category of a refund goes with its mark
    categoryId:
      input.isRefund === undefined && isRefund
        ? (input.categoryId ?? current.categoryId)
        : input.categoryId,
  }
}

/**
 * Replaces the values of an operation. A transfer stays a transfer, with no category; the time
 * of day of an imported operation is kept, and its key never changes. A description longer than
 * a person may type is accepted only as the statement left it.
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

      const description = input.description ?? ''

      if (description.length > MANUAL_DESCRIPTION_LENGTH && description !== current.description) {
        throw fieldError('description', `Use ${MANUAL_DESCRIPTION_LENGTH} characters or fewer`)
      }

      const { categoryId, isRefund, incomeMonth } = classify(keepUnsent(input, current))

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
          description,
          categoryId,
          isRefund,
          incomeMonth,
        },
      })

      if (!count) {
        throw new NotFoundException('Operation not found')
      }

      return toListedOperation(await tx.operation.findUniqueOrThrow({ where: { id } }))
    })
  }
}
