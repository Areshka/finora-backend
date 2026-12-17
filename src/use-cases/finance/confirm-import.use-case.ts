import { randomUUID } from 'crypto'

import { ConflictException, Injectable, UnprocessableEntityException } from '@nestjs/common'

import { OperationType, Prisma } from '~/generated/prisma/client'

import type { StatementOperation } from '@core/schemas/operation.schema'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { lockAccount } from './lock-account'
import {
  MATCH_DAYS,
  dayOf,
  markSaved,
  operationType,
  payeeOf,
  sourceKeyOf,
} from './operation-rules'
import { countSaved } from './saved-operations'

export interface ConfirmedOperation extends StatementOperation {
  categoryId: string | null
  /** The manual operation this row is the same as; the row is not saved. */
  sameAsOperationId?: string | null
}

const NOT_THE_SAME = 'This row is not the same as that operation'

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
    await lockAccount(tx, userId)

    // Held until the end, so that deleting a category waits for this import
    const wanted = [
      ...new Set(operations.flatMap(({ categoryId }) => (categoryId ? [categoryId] : []))),
    ]
    const own = new Set(
      (
        await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM categories
          WHERE "userId" = ${userId}::uuid AND id::text = ANY(${wanted}::text[])
          ORDER BY id FOR SHARE`
      ).map(({ id }) => id),
    )
    const foreign = operations.flatMap(({ categoryId }, row) =>
      categoryId && !own.has(categoryId) ? [row] : [],
    )

    if (foreign.length) {
      throw categoryError(foreign, 'Unknown category')
    }

    const keys = operations.map(sourceKeyOf)
    const saved = markSaved(keys, await countSaved(tx, userId, keys))
    const sameRows = await this.checkSame(tx, userId, operations, saved)
    const added = operations.flatMap((operation, row) =>
      saved[row] || sameRows.has(row)
        ? []
        : [{ ...operation, row, key: keys[row], type: operationType(operation) }],
    )
    const missing = added.filter(({ type, categoryId }) => type === 'expense' && !categoryId)

    if (missing.length) {
      throw categoryError(
        missing.map(({ row }) => row),
        'Choose a category',
      )
    }

    const importId = randomUUID()

    // The statement does not add these rows again: the manual operation stands for them
    await tx.ignoredSourceKey.createMany({
      data: [...sameRows].map((row) => ({
        userId,
        sourceKey: keys[row],
        manualOperationId: operations[row].sameAsOperationId,
      })),
    })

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

    return {
      saved: added.length,
      alreadyImported: operations.length - added.length - sameRows.size,
    }
  }

  /**
   * The rows said to be the same as a manual operation, checked again: the operation is the
   * account's own and manual, of the row's type and amount, at most two days away, and answers
   * one row. Anything else refuses the whole request.
   */
  private async checkSame(
    tx: Prisma.TransactionClient,
    userId: string,
    operations: ConfirmedOperation[],
    saved: boolean[],
  ): Promise<Set<number>> {
    const rows = operations.flatMap(({ sameAsOperationId }, row) =>
      sameAsOperationId ? [{ row, id: sameAsOperationId }] : [],
    )

    if (!rows.length) {
      return new Set()
    }

    if (new Set(rows.map(({ id }) => id)).size < rows.length) {
      throw new ConflictException(NOT_THE_SAME)
    }

    const manual = new Map(
      (
        await tx.operation.findMany({
          where: { userId, importId: null, id: { in: rows.map(({ id }) => id) } },
        })
      ).map((operation) => [operation.id, operation]),
    )

    for (const { row, id } of rows) {
      const operation = manual.get(id)
      const { amount, occurredAt } = operations[row]
      const type = operationType(operations[row])

      if (
        !operation ||
        saved[row] ||
        type === 'transfer' ||
        operation.type !== TYPES[type] ||
        !operation.amount.equals(amount) ||
        Math.abs(dayOf(occurredAt) - dayOf(operation.occurredAt)) > MATCH_DAYS
      ) {
        throw new ConflictException(NOT_THE_SAME)
      }
    }

    return new Set(rows.map(({ row }) => row))
  }
}
