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

/** How far apart, in calendar days, a manual operation and a statement row may be to match. */
export const MATCH_DAYS = 2

const DAY = 24 * 60 * 60 * 1000

/** The calendar day of a wall-clock time, as a number of days; the time of day is left out. */
export const dayOf = (occurredAt: string | Date): number => {
  const value =
    typeof occurredAt === 'string' ? new Date(`${occurredAt.slice(0, 10)}Z`) : occurredAt

  return Math.floor(value.getTime() / DAY)
}

export interface MatchRow {
  type: OperationTypeName
  amount: string
  occurredAt: string
}

export interface MatchCandidate {
  id: string
  type: OperationTypeName
  amount: string
  occurredAt: string
}

/**
 * Pairs rows with free manual operations of the same type and amount at most two calendar days
 * away. Closest dates are paired first, and an operation answers one row only.
 * Returns the index of the operation for each row, or `undefined`.
 */
export const matchManual = (
  rows: (MatchRow | null)[],
  candidates: MatchCandidate[],
): (MatchCandidate | undefined)[] => {
  const pairs = rows.flatMap((row, index) =>
    row
      ? candidates.flatMap((candidate) => {
          const distance = Math.abs(dayOf(row.occurredAt) - dayOf(candidate.occurredAt))

          return candidate.type === row.type &&
            new Prisma.Decimal(candidate.amount).equals(row.amount) &&
            distance <= MATCH_DAYS
            ? [{ index, candidate, distance }]
            : []
        })
      : [],
  )

  pairs.sort(
    (a, b) =>
      a.distance - b.distance ||
      a.index - b.index ||
      a.candidate.occurredAt.localeCompare(b.candidate.occurredAt) ||
      a.candidate.id.localeCompare(b.candidate.id),
  )

  const matched: (MatchCandidate | undefined)[] = rows.map(() => undefined)
  const taken = new Set<string>()

  for (const { index, candidate } of pairs) {
    if (!matched[index] && !taken.has(candidate.id)) {
      matched[index] = candidate
      taken.add(candidate.id)
    }
  }

  return matched
}
