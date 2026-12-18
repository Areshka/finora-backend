import { Injectable } from '@nestjs/common'

import { OperationType } from '~/generated/prisma/client'

import type { OperationTypeName, StatementOperation } from '@core/schemas/operation.schema'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { CategoryService } from './category.service'
import {
  MATCH_DAYS,
  markSaved,
  matchManual,
  operationType,
  payeeOf,
  sourceKeyOf,
} from './operation-rules'
import { countSaved } from './saved-operations'
import { BANK_CATEGORIES } from './starting-categories'
import { StatementParserService } from './statement-parser.service'

export interface PossibleMatch {
  id: string
  occurredAt: string
  amount: string
  description: string
  categoryId: string | null
}

export interface PreviewedOperation extends StatementOperation {
  type: OperationTypeName
  /** The suggestion, for an expense that has one. */
  categoryId: string | null
  imported: boolean
  /** A manual operation the row may be the same as; the person is asked. */
  possibleMatch?: PossibleMatch
}

export interface ImportPreview {
  operations: PreviewedOperation[]
  skippedForeignCurrency: number
}

/** Reads a statement and says what saving it would do. Nothing of the file is kept. */
@Injectable()
export class PreviewImportUseCase {
  constructor(
    private readonly db: PrismaService,
    private readonly parser: StatementParserService,
    private readonly categories: CategoryService,
  ) {}

  async execute(userId: string, file: Buffer): Promise<ImportPreview> {
    const { operations, skippedForeignCurrency } = await this.parser.parse(file)
    const keys = operations.map(sourceKeyOf)
    const categories = await this.categories.listWithKeys(userId)
    const saved = markSaved(keys, await countSaved(this.db, userId, keys))

    const remembered = await this.db.payeeCategory.findMany({
      where: {
        userId,
        payee: { in: operations.map(({ description }) => payeeOf(description)) },
      },
    })
    const byPayee = new Map(remembered.map((item) => [item.payee, item.categoryId]))
    const byName = new Map(categories.map((category) => [category.name, category.id]))
    // A starting category is found by its key, whatever it is called now
    const byKey = new Map(categories.map((category) => [category.key, category.id]))
    const types = operations.map(operationType)
    const matches = await this.findMatches(userId, operations, types, saved)

    return {
      skippedForeignCurrency,
      operations: operations.map((operation, index) => {
        const type = types[index]
        const mapped = BANK_CATEGORIES.get(operation.bankCategory)

        return {
          ...operation,
          type,
          categoryId:
            type === 'expense'
              ? (byPayee.get(payeeOf(operation.description)) ??
                (mapped && (byKey.get(mapped) ?? byName.get(mapped))) ??
                null)
              : null,
          imported: saved[index],
          possibleMatch: matches[index],
        }
      }),
    }
  }

  /** For each new row, the free manual operation it may be the same as. */
  private async findMatches(
    userId: string,
    operations: StatementOperation[],
    types: OperationTypeName[],
    saved: boolean[],
  ): Promise<(PossibleMatch | undefined)[]> {
    const rows = operations.map((operation, index) =>
      saved[index] || types[index] === 'transfer'
        ? null
        : { type: types[index], amount: operation.amount, occurredAt: operation.occurredAt },
    )
    const days = rows.flatMap((row) => (row ? [row.occurredAt.slice(0, 10)] : [])).sort()

    if (!days.length) {
      return []
    }

    const margin = MATCH_DAYS * 24 * 60 * 60 * 1000
    const first = new Date(`${days[0]}T00:00:00Z`).getTime() - margin
    const last = new Date(`${days[days.length - 1]}T00:00:00Z`).getTime() + margin + 86_400_000
    const manual = await this.db.operation.findMany({
      where: {
        userId,
        importId: null,
        type: { in: [OperationType.EXPENSE, OperationType.INCOME] },
        occurredAt: { gte: new Date(first), lt: new Date(last) },
      },
      select: {
        id: true,
        type: true,
        amount: true,
        occurredAt: true,
        description: true,
        categoryId: true,
      },
    })
    const byId = new Map(manual.map((operation) => [operation.id, operation]))
    const matched = matchManual(
      rows,
      manual.map((operation) => ({
        id: operation.id,
        type: operation.type.toLowerCase() as OperationTypeName,
        amount: operation.amount.toFixed(2),
        occurredAt: operation.occurredAt.toISOString().slice(0, 19),
      })),
    )

    return matched.map((candidate) => {
      const operation = candidate && byId.get(candidate.id)

      return operation
        ? {
            id: operation.id,
            occurredAt: candidate.occurredAt,
            amount: candidate.amount,
            description: operation.description,
            categoryId: operation.categoryId,
          }
        : undefined
    })
  }
}
