import { UnprocessableEntityException } from '@nestjs/common'

import { Prisma } from '~/generated/prisma/client'

import { firstDayOf } from './month'

/** The longest description a person may type. */
export const MANUAL_DESCRIPTION_LENGTH = 500

/** The values a person types for an operation. */
export interface OperationInput {
  /** `YYYY-MM-DD`. */
  date: string
  type: 'expense' | 'income' | 'transfer'
  /** Positive; the sign is taken from the type. */
  amount: string
  categoryId?: string | null
  description?: string
  /** For an income: money given back. */
  isRefund?: boolean
  /** `YYYY-MM`, for an income that is not a refund. */
  incomeMonth?: string | null
}

export const fieldError = (field: string, message: string): UnprocessableEntityException =>
  new UnprocessableEntityException({ errors: { [field]: [message] } })

/**
 * What the type allows: an expense needs a category, a refund may name one, and only an income
 * that is not a refund can be moved. A month equal to that of the date is no move.
 */
export const classify = ({
  type,
  date,
  categoryId,
  isRefund = false,
  incomeMonth,
}: OperationInput): { categoryId: string | null; isRefund: boolean; incomeMonth: Date | null } => {
  if (isRefund && type !== 'income') {
    throw fieldError('isRefund', 'Only incoming money can be a refund')
  }

  if (incomeMonth && (type !== 'income' || isRefund)) {
    throw fieldError('incomeMonth', 'Only an income can be moved to another month')
  }

  if (type === 'expense' && !categoryId) {
    throw fieldError('categoryId', 'Choose a category')
  }

  return {
    categoryId: type === 'expense' || isRefund ? (categoryId ?? null) : null,
    isRefund,
    incomeMonth: incomeMonth && incomeMonth !== date.slice(0, 7) ? firstDayOf(incomeMonth) : null,
  }
}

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
