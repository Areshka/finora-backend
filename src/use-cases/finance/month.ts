import { Prisma } from '~/generated/prisma/client'

/** The zone the current month and today are told in: the accounts are in hryvnias. */
const TIME_ZONE = 'Europe/Kyiv'

const DATE_IN_ZONE = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** `YYYY-MM-DD` of a moment, in Kyiv. */
export const kyivDate = (moment: Date): string => DATE_IN_ZONE.format(moment)

const parts = (month: string): [number, number] => {
  const [year, number] = month.split('-').map(Number)

  return [year, number]
}

export const firstDayOf = (month: string): Date => {
  const [year, number] = parts(month)

  return new Date(Date.UTC(year, number - 1, 1))
}

export const previousMonth = (month: string): string => {
  const [year, number] = parts(month)

  return new Date(Date.UTC(year, number - 2, 1)).toISOString().slice(0, 7)
}

/**
 * The operations counted in a calendar month: those of its dates, except incomes moved to
 * another month, and the incomes moved into it.
 */
export const inMonth = (month: string): Prisma.OperationWhereInput => {
  const [year, number] = parts(month)

  return {
    OR: [
      {
        incomeMonth: null,
        occurredAt: { gte: firstDayOf(month), lt: new Date(Date.UTC(year, number, 1)) },
      },
      { incomeMonth: firstDayOf(month) },
    ],
  }
}

/** What a month is summed by. */
export const TOTALS_BY = ['type', 'isRefund', 'categoryId'] as const

export interface MonthGroup {
  type: 'EXPENSE' | 'INCOME' | 'TRANSFER'
  isRefund: boolean
  categoryId: string | null
  _sum: { amount: Prisma.Decimal | null }
}

export interface MonthTotals {
  income: Prisma.Decimal
  /** Expenses less refunds; below zero when more came back than was spent. */
  expenses: Prisma.Decimal
  /** The same by category; `null` holds the refunds that name none. */
  categories: Map<string | null, Prisma.Decimal>
}

/** Transfers are in neither total. */
export const monthTotals = (groups: MonthGroup[]): MonthTotals => {
  let income = new Prisma.Decimal(0)
  let expenses = new Prisma.Decimal(0)
  const categories = new Map<string | null, Prisma.Decimal>()

  for (const { type, isRefund, categoryId, _sum } of groups) {
    const amount = _sum.amount ?? new Prisma.Decimal(0)

    if (type === 'INCOME' && !isRefund) {
      income = income.plus(amount)
    } else if (type !== 'TRANSFER') {
      // An expense is stored below zero and a refund above it: both are taken off
      expenses = expenses.minus(amount)
      categories.set(
        categoryId,
        (categories.get(categoryId) ?? new Prisma.Decimal(0)).minus(amount),
      )
    }
  }

  return { income, expenses, categories }
}

/** Expenses as a whole percentage of income, never below zero; nothing without an income. */
export const incomeUsedPercent = (
  income: Prisma.Decimal,
  expenses: Prisma.Decimal,
): number | null =>
  income.greaterThan(0)
    ? Math.max(0, expenses.times(100).dividedBy(income).toDecimalPlaces(0).toNumber())
    : null

/**
 * The free balance shared over the days left of the current month, today included, rounded down
 * to a kopiyka; nothing for another month.
 */
export const dailyLimit = (
  balance: Prisma.Decimal,
  month: string,
  today: string,
): Prisma.Decimal | null => {
  if (!today.startsWith(`${month}-`)) return null
  if (!balance.greaterThan(0)) return new Prisma.Decimal(0)

  const [year, number] = parts(month)
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate()

  return balance
    .dividedBy(days - Number(today.slice(8, 10)) + 1)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN)
}
