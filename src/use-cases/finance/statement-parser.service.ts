import { Injectable, PayloadTooLargeException, UnprocessableEntityException } from '@nestjs/common'

import { Prisma } from '~/generated/prisma/client'

import {
  MAX_OPERATIONS,
  StatementOperation,
  StatementOperationSchema,
} from '@core/schemas/operation.schema'

import { readStatementRows, StatementTooLargeError } from './read-statement-rows'

const SHEET = 'Виписки'
const CURRENCY = 'UAH'

const COLUMNS = {
  date: 'Дата',
  bankCategory: 'Категорія',
  card: 'Картка',
  description: 'Опис операції',
  amount: 'Сума в валюті картки',
  currency: 'Валюта картки',
} as const

export interface Statement {
  operations: StatementOperation[]
  /** Rows of a card that is not in hryvnias. */
  skippedForeignCurrency: number
}

export const NOT_A_STATEMENT = 'This file is not a PrivatBank statement'
const UNREADABLE_ROW = 'A row of the statement could not be read'

const cellText = (cell: unknown): string =>
  cell === null || cell === undefined ? '' : String(cell).trim()

/** `DD.MM.YYYY HH:MM:SS` as the statement writes it. */
const toDateTime = (value: string): string => {
  const [, day, month, year, time] =
    /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(value) ?? []

  return `${year}-${month}-${day}T${time}`
}

const toAmount = (value: string): string => {
  const plain = value.replace(/\s/g, '').replace(',', '.')

  return /^[-+]?\d+(\.\d{1,2})?$/.test(plain) ? new Prisma.Decimal(plain).toFixed(2) : ''
}

/** `null` for a row without a card, `''` for a card that cannot be read. */
const toLast4 = (value: string): string | null => (value ? (/\d{4}$/.exec(value)?.[0] ?? '') : null)

/**
 * Reads a PrivatBank `.xlsx` statement: a title, the headers and the operations. Errors never
 * quote the file: it holds financial data.
 */
@Injectable()
export class StatementParserService {
  async parse(file: Buffer): Promise<Statement> {
    const rows = await this.readRows(file)
    const headers = (rows[1] ?? []).map(cellText)
    const column = Object.fromEntries(
      Object.entries(COLUMNS).map(([name, title]) => [name, headers.indexOf(title)]),
    ) as Record<keyof typeof COLUMNS, number>

    if (Object.values(column).includes(-1)) {
      throw new UnprocessableEntityException(NOT_A_STATEMENT)
    }

    const operations: StatementOperation[] = []
    let skippedForeignCurrency = 0

    for (const row of rows.slice(2)) {
      const cell = (name: keyof typeof COLUMNS): string => cellText(row[column[name]])

      if (row.every((value) => !cellText(value))) continue

      const currency = cell('currency')

      if (currency && currency !== CURRENCY) {
        skippedForeignCurrency++
        continue
      }

      const operation = StatementOperationSchema.safeParse({
        occurredAt: toDateTime(cell('date')),
        cardLast4: toLast4(cell('card')),
        description: cell('description'),
        bankCategory: cell('bankCategory'),
        amount: toAmount(cell('amount')),
      })

      if (!currency || !operation.success) {
        throw new UnprocessableEntityException(UNREADABLE_ROW)
      }

      operations.push(operation.data)

      if (operations.length > MAX_OPERATIONS) {
        throw new PayloadTooLargeException('File too large')
      }
    }

    return { operations, skippedForeignCurrency }
  }

  private async readRows(file: Buffer): Promise<unknown[][]> {
    try {
      return await readStatementRows(file, SHEET)
    } catch (error) {
      if (error instanceof StatementTooLargeError) {
        throw new PayloadTooLargeException('File too large')
      }

      throw new UnprocessableEntityException(NOT_A_STATEMENT)
    }
  }
}
