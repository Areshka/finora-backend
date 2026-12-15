import { createHash } from 'crypto'

import { Prisma } from '~/generated/prisma/client'

import type { OperationTypeName, StatementOperation } from '@core/schemas/operation.schema'

const OWN_CARD_TRANSFERS = new Set(['Переказ на свою картку', 'Зарахування зі своєї картки'])

const COMMENT = '. коментар:'

// The payee is part of a primary key, and an index entry has a size limit
const PAYEE_LENGTH = 500

export const operationType = ({
  amount,
  bankCategory,
}: Pick<StatementOperation, 'amount' | 'bankCategory'>): OperationTypeName => {
  if (OWN_CARD_TRANSFERS.has(bankCategory)) return 'transfer'

  return new Prisma.Decimal(amount).lessThan(0) ? 'expense' : 'income'
}

/** Who was paid: the description without the comment, which holds personal data and changes. */
export const payeeOf = (description: string): string => {
  const lowered = description.toLowerCase()
  const comment = lowered.indexOf(COMMENT)

  const payee = comment < 0 ? lowered : lowered.slice(0, comment)

  // By code points, so that no character is cut in half
  return Array.from(payee.trim()).slice(0, PAYEE_LENGTH).join('').trim()
}

/** What makes two rows the same operation, in one statement or in two. */
export const sourceKeyOf = ({
  cardLast4,
  occurredAt,
  amount,
  description,
}: StatementOperation): string =>
  createHash('sha256')
    .update(JSON.stringify([cardLast4, occurredAt, amount, description]))
    .digest('hex')

/**
 * Which rows are saved already. Equal rows are matched by count: of N equal rows against M
 * saved ones, the first M are saved and the other N−M are new.
 */
export const markSaved = (keys: string[], savedCounts: Map<string, number>): boolean[] => {
  const left = new Map(savedCounts)

  return keys.map((key) => {
    const count = left.get(key) ?? 0

    if (count === 0) return false

    left.set(key, count - 1)
    return true
  })
}
