import { ApiProperty } from '@nestjs/swagger'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

import { MonthSchema } from './operation.dto'

export class DashboardQuery extends createZodDto(z.object({ month: MonthSchema })) {}

export class DashboardResponse extends createZodDto(
  z.object({
    operationCount: z.number().int().min(0).describe('Operations of the month, transfers too'),
    income: z.string(),
    expenses: z.string().describe('Less refunds; can be below zero'),
    balance: z.string().describe('Income less expenses'),
    incomeUsedPercent: z.number().int().min(0).nullable().describe('Null without an income'),
    dailyLimit: z.string().nullable().describe('Null unless the month is the current one in Kyiv'),
    previous: z.object({
      expenses: z.string(),
      difference: z.string().describe("This month's expenses less the previous month's"),
    }),
    categories: z
      .array(z.object({ categoryId: z.string().nullable(), amount: z.string() }))
      .describe('Expenses less refunds, largest first; a null id holds refunds with no category'),
  }),
) {}

// The generated schema reads a nullable value as an array
ApiProperty({ type: String, nullable: true })(DashboardResponse.prototype, 'dailyLimit')
