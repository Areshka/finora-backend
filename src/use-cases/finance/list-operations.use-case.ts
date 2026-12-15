import { Injectable } from '@nestjs/common'

import { OperationType, Prisma } from '~/generated/prisma/client'

import type { OperationTypeName, StatementOperation } from '@core/schemas/operation.schema'

import { PrismaService } from '@infrastructure/database/prisma.service'

export interface ListedOperation extends StatementOperation {
  id: string
  type: OperationTypeName
  categoryId: string | null
}

export const OPERATIONS_PAGE_SIZE = 25

export interface OperationMonth {
  data: ListedOperation[]
  page: number
  pageSize: number
  /** Operations in the whole month. */
  total: number
  /** Over the whole month, both without a sign; transfers are in neither. */
  totals: { income: string; expenses: string }
}

/** One page of the operations of a calendar month, newest first. */
@Injectable()
export class ListOperationsUseCase {
  constructor(private readonly db: PrismaService) {}

  async execute(userId: string, month: string, page = 1): Promise<OperationMonth> {
    const [year, number] = month.split('-').map(Number)
    const where = {
      userId,
      occurredAt: {
        gte: new Date(Date.UTC(year, number - 1, 1)),
        lt: new Date(Date.UTC(year, number, 1)),
      },
    }

    const [operations, total, sums] = await Promise.all([
      this.db.operation.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * OPERATIONS_PAGE_SIZE,
        take: OPERATIONS_PAGE_SIZE,
      }),
      this.db.operation.count({ where }),
      this.db.operation.groupBy({ by: ['type'], where, _sum: { amount: true } }),
    ])

    const sum = (type: OperationType): string =>
      (sums.find((group) => group.type === type)?._sum.amount ?? new Prisma.Decimal(0))
        .abs()
        .toFixed(2)

    return {
      page,
      pageSize: OPERATIONS_PAGE_SIZE,
      total,
      totals: { income: sum(OperationType.INCOME), expenses: sum(OperationType.EXPENSE) },
      data: operations.map((operation) => ({
        id: operation.id,
        type: operation.type.toLowerCase() as OperationTypeName,
        occurredAt: operation.occurredAt.toISOString().slice(0, 19),
        cardLast4: operation.cardLast4,
        description: operation.description,
        bankCategory: operation.bankCategory,
        amount: operation.amount.toFixed(2),
        categoryId: operation.categoryId,
      })),
    }
  }
}
