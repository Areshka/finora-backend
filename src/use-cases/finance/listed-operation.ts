import type { Operation } from '~/generated/prisma/client'

import type { OperationTypeName, StatementOperation } from '@core/schemas/operation.schema'

export interface ListedOperation extends StatementOperation {
  id: string
  type: OperationTypeName
  categoryId: string | null
}

export const toListedOperation = (operation: Operation): ListedOperation => ({
  id: operation.id,
  type: operation.type.toLowerCase() as OperationTypeName,
  occurredAt: operation.occurredAt.toISOString().slice(0, 19),
  cardLast4: operation.cardLast4,
  description: operation.description,
  bankCategory: operation.bankCategory,
  amount: operation.amount.toFixed(2),
  categoryId: operation.categoryId,
})
