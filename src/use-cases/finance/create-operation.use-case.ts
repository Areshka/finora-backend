import { Injectable } from '@nestjs/common'

import { OperationType } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { type ListedOperation, toListedOperation } from './listed-operation'
import { type OperationInput, checkOwnCategory, fieldError, signed } from './manual-operation'

/** Saves an operation a person typed: no statement, so no key and no import. */
@Injectable()
export class CreateOperationUseCase {
  constructor(private readonly db: PrismaService) {}

  async execute(userId: string, input: OperationInput): Promise<ListedOperation> {
    if (input.type === 'transfer') {
      throw fieldError('type', 'A transfer comes only from a statement')
    }

    if (input.type === 'expense' && !input.categoryId) {
      throw fieldError('categoryId', 'Choose a category')
    }

    const categoryId = input.type === 'expense' ? input.categoryId! : null

    return this.db.$transaction(async (tx) => {
      if (categoryId) {
        await checkOwnCategory(tx, userId, categoryId)
      }

      const operation = await tx.operation.create({
        data: {
          userId,
          type: input.type === 'expense' ? OperationType.EXPENSE : OperationType.INCOME,
          amount: signed(input.type, input.amount),
          occurredAt: new Date(`${input.date}T00:00:00Z`),
          description: input.description ?? '',
          bankCategory: '',
          categoryId,
        },
      })

      return toListedOperation(operation)
    })
  }
}
