import { Injectable } from '@nestjs/common'

import { Prisma } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { type ListedOperation, toListedOperation } from './listed-operation'
import { TOTALS_BY, inMonth, monthTotals } from './month'

export const OPERATIONS_PAGE_SIZE = 25

export interface OperationFilters {
  categoryId?: string
  /** Bounds of the amount without its sign, both included. */
  amountFrom?: string
  amountTo?: string
  /** A part of the description, in any case. */
  search?: string
}

export interface OperationMonth {
  data: ListedOperation[]
  page: number
  pageSize: number
  /** Operations of the month that fit the filters. */
  total: number
  /** Over the whole month, whatever the filters; transfers are in neither. */
  totals: { income: string; expenses: string }
}

/** `%`, `_` and `\` are ordinary characters of a search, not a pattern. */
const literally = (value: string): string => value.replace(/[\\%_]/g, '\\$&')

/** The amount is stored with its sign, so both sides of zero are looked at. */
const amountBetween = (from?: string, to?: string): Prisma.OperationWhereInput => {
  const low = new Prisma.Decimal(from ?? 0)

  return {
    OR: [
      { amount: { gte: low, lte: to } },
      { amount: { lte: low.negated(), gte: to && new Prisma.Decimal(to).negated() } },
    ],
  }
}

const matching = ({
  categoryId,
  amountFrom,
  amountTo,
  search,
}: OperationFilters): Prisma.OperationWhereInput[] => [
  ...(categoryId ? [{ categoryId }] : []),
  ...(amountFrom || amountTo ? [amountBetween(amountFrom, amountTo)] : []),
  ...(search
    ? [{ description: { contains: literally(search), mode: 'insensitive' as const } }]
    : []),
]

/** One page of the operations of a calendar month, newest first. */
@Injectable()
export class ListOperationsUseCase {
  constructor(private readonly db: PrismaService) {}

  async execute(
    userId: string,
    month: string,
    page = 1,
    filters: OperationFilters = {},
  ): Promise<OperationMonth> {
    const whole = { userId, ...inMonth(month) }
    const where = { ...whole, AND: matching(filters) }

    const [operations, total, groups] = await Promise.all([
      this.db.operation.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * OPERATIONS_PAGE_SIZE,
        take: OPERATIONS_PAGE_SIZE,
      }),
      this.db.operation.count({ where }),
      this.db.operation.groupBy({ by: [...TOTALS_BY], where: whole, _sum: { amount: true } }),
    ])
    const { income, expenses } = monthTotals(groups)

    return {
      page,
      pageSize: OPERATIONS_PAGE_SIZE,
      total,
      totals: { income: income.toFixed(2), expenses: expenses.toFixed(2) },
      data: operations.map(toListedOperation),
    }
  }
}
