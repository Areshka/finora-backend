import { UnprocessableEntityException } from '@nestjs/common'

import { Prisma } from '~/generated/prisma/client'

/** The values a person types for an operation. */
export interface OperationInput {
  /** `YYYY-MM-DD`. */
  date: string
  type: 'expense' | 'income' | 'transfer'
  /** Positive; the sign is taken from the type. */
  amount: string
  categoryId?: string | null
  description?: string
}

export const fieldError = (field: string, message: string): UnprocessableEntityException =>
  new UnprocessableEntityException({ errors: { [field]: [message] } })

/**
 * A category must be the account's own. It is held until the end of the transaction, so that
 * deleting it waits for this write: the foreign key would otherwise clear the category quietly.
 */
export const checkOwnCategory = async (
  tx: Prisma.TransactionClient,
  userId: string,
  categoryId: string,
): Promise<void> => {
  const found = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM categories WHERE id = ${categoryId}::uuid AND "userId" = ${userId}::uuid FOR SHARE`

  if (!found.length) {
    throw fieldError('categoryId', 'Unknown category')
  }
}

/** Money out is stored negative. */
export const signed = (type: OperationInput['type'], amount: string): string =>
  type === 'expense' ? `-${amount}` : amount
