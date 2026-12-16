import { Injectable } from '@nestjs/common'

import { Prisma } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'

import {
  type MonthGroup,
  TOTALS_BY,
  dailyLimit,
  inMonth,
  incomeUsedPercent,
  kyivDate,
  monthTotals,
  previousMonth,
} from './month'

export interface Dashboard {
  /** Operations counted in the month, transfers too. */
  operationCount: number
  income: string
  expenses: string
  balance: string
  incomeUsedPercent: number | null
  dailyLimit: string | null
  previous: { expenses: string; difference: string }
  categories: { categoryId: string | null; amount: string }[]
}

/** The sums of one month, against the month before it. Sums only: no operation is loaded. */
@Injectable()
export class DashboardUseCase {
  constructor(private readonly db: PrismaService) {}

  async execute(userId: string, month: string, now = new Date()): Promise<Dashboard> {
    const [current, previous] = await Promise.all([
      this.sums(userId, month),
      this.sums(userId, previousMonth(month)),
    ])
    const { income, expenses, categories } = monthTotals(current)
    const before = monthTotals(previous).expenses
    const balance = income.minus(expenses)

    return {
      operationCount: current.reduce((count, group) => count + group._count._all, 0),
      income: income.toFixed(2),
      expenses: expenses.toFixed(2),
      balance: balance.toFixed(2),
      incomeUsedPercent: incomeUsedPercent(income, expenses),
      dailyLimit: dailyLimit(balance, month, kyivDate(now))?.toFixed(2) ?? null,
      previous: { expenses: before.toFixed(2), difference: expenses.minus(before).toFixed(2) },
      categories: [...categories]
        .sort(
          ([a, first], [b, second]) => second.comparedTo(first) || (a ?? '').localeCompare(b ?? ''),
        )
        .map(([categoryId, amount]: [string | null, Prisma.Decimal]) => ({
          categoryId,
          amount: amount.toFixed(2),
        })),
    }
  }

  private async sums(
    userId: string,
    month: string,
  ): Promise<(MonthGroup & { _count: { _all: number } })[]> {
    const groups = await this.db.operation.groupBy({
      by: [...TOTALS_BY],
      where: { userId, ...inMonth(month) },
      _sum: { amount: true },
      _count: { _all: true },
    })

    return groups
  }
}
