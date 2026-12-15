import { Injectable } from '@nestjs/common'

import type { OperationTypeName, StatementOperation } from '@core/schemas/operation.schema'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { CategoryService } from './category.service'
import { markSaved, operationType, payeeOf, sourceKeyOf } from './operation-rules'
import { countSaved } from './saved-operations'
import { BANK_CATEGORIES } from './starting-categories'
import { StatementParserService } from './statement-parser.service'

export interface PreviewedOperation extends StatementOperation {
  type: OperationTypeName
  /** The suggestion, for an expense that has one. */
  categoryId: string | null
  imported: boolean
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
    const categories = await this.categories.list(userId)
    const saved = markSaved(keys, await countSaved(this.db, userId, keys))

    const remembered = await this.db.payeeCategory.findMany({
      where: {
        userId,
        payee: { in: operations.map(({ description }) => payeeOf(description)) },
      },
    })
    const byPayee = new Map(remembered.map((item) => [item.payee, item.categoryId]))
    const byName = new Map(categories.map((category) => [category.name, category.id]))

    return {
      skippedForeignCurrency,
      operations: operations.map((operation, index) => {
        const type = operationType(operation)
        const mapped = BANK_CATEGORIES.get(operation.bankCategory)

        return {
          ...operation,
          type,
          categoryId:
            type === 'expense'
              ? (byPayee.get(payeeOf(operation.description)) ??
                (mapped && byName.get(mapped)) ??
                null)
              : null,
          imported: saved[index],
        }
      }),
    }
  }
}
