import { randomUUID } from 'crypto'

import { Injectable, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common'

import { OperationType, Prisma } from '~/generated/prisma/client'

import type { StatementOperation } from '@core/schemas/operation.schema'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { markSaved, operationType, payeeOf, sourceKeyOf } from './operation-rules'
import { countSaved } from './saved-operations'

export interface ConfirmedOperation extends StatementOperation {
  categoryId: string | null
}

export interface ImportResult {
  saved: number
  alreadyImported: number
}

const TYPES = {
  expense: OperationType.EXPENSE,
  income: OperationType.INCOME,
  transfer: OperationType.TRANSFER,
}

/** An error on the category of some rows of the request. */
const categoryError = (rows: number[], message: string): UnprocessableEntityException =>
  new UnprocessableEntityException({
    errors: Object.fromEntries(rows.map((row) => [`operations.${row}.categoryId`, [message]])),
  })

/**
 * Saves the reviewed list: every operation not saved before, or none. The type and the key are
 * derived here again, so the list sent back cannot choose them.
 */
@Injectable()
export class ConfirmImportUseCase {
  constructor(private readonly db: PrismaService) {}

  execute(userId: string, operations: ConfirmedOperation[]): Promise<ImportResult> {
    return this.db.$transaction((tx) => this.save(tx, userId, operations), {
      maxWait: 10_000,
      timeout: 30_000,
    })
  }

  private async save(
    tx: Prisma.TransactionClient,
    userId: string,
    operations: ConfirmedOperation[],
  ): Promise<ImportResult> {
    // One confirmation of an account at a time, so that two cannot both find a row new
    const locked = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`

    if (!locked.length) {
      throw new UnauthorizedException()
    }

    const own = new Set(
      (await tx.category.findMany({ where: { userId }, select: { id: true } })).map(({ id }) => id),
    )
    const foreign = operations.flatMap(({ categoryId }, row) =>
      categoryId && !own.has(categoryId) ? [row] : [],
    )

    if (foreign.length) {
      throw categoryError(foreign, 'Unknown category')
    }

    const keys = operations.map(sourceKeyOf)
    const saved = markSaved(keys, await countSaved(tx, userId, keys))
    const added = operations.flatMap((operation, row) =>
      saved[row] ? [] : [{ ...operation, row, key: keys[row], type: operationType(operation) }],
    )
    const missing = added.filter(({ type, categoryId }) => type === 'expense' && !categoryId)

    if (missing.length) {
      throw categoryError(
        missing.map(({ row }) => row),
        'Choose a category',
      )
    }

    const importId = randomUUID()

    await tx.operation.createMany({
      data: added.map((operation) => ({
        userId,
        type: TYPES[operation.type],
        amount: operation.amount,
        occurredAt: new Date(`${operation.occurredAt}Z`),
        cardLast4: operation.cardLast4,
        description: operation.description,
        bankCategory: operation.bankCategory,
        categoryId: operation.type === 'expense' ? operation.categoryId : null,
        sourceKey: operation.key,
        importId,
      })),
    })

    // Oldest first, so that the newest choice for a payee is the one remembered
    const choices = new Map(
      [...added]
        .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
        .flatMap(({ type, description, categoryId }) => {
          const payee = payeeOf(description)

          return type === 'expense' && categoryId && payee ? [[payee, categoryId] as const] : []
        }),
    )

    await tx.payeeCategory.deleteMany({ where: { userId, payee: { in: [...choices.keys()] } } })
    await tx.payeeCategory.createMany({
      data: [...choices].map(([payee, categoryId]) => ({ userId, payee, categoryId })),
    })

    return { saved: added.length, alreadyImported: operations.length - added.length }
  }
}
