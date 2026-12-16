import { ApiProperty } from '@nestjs/swagger'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

import { OPERATION_TYPES, StatementOperationSchema } from '@core/schemas/operation.schema'

export const OperationSchema = StatementOperationSchema.extend({
  id: z.string(),
  type: z.enum(OPERATION_TYPES),
  categoryId: z.string().nullable(),
  isRefund: z.boolean().describe('Money given back: taken off expenses, not an income'),
  incomeMonth: z
    .string()
    .nullable()
    .describe('`YYYY-MM` an income is counted in; null is the month of its date'),
})

export class OperationResponse extends createZodDto(OperationSchema) {}

// The generated schema reads a nullable string as an array of strings
ApiProperty({ type: String, nullable: true })(OperationResponse.prototype, 'categoryId')
ApiProperty({ type: String, nullable: true })(OperationResponse.prototype, 'incomeMonth')

export const MonthSchema = z
  .string()
  .regex(/^((19|20)\d{2}|2100)-(0[1-9]|1[0-2])$/)
  .describe('Calendar month, `YYYY-MM`')

const amountBound = z
  .string()
  .regex(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/)
  .optional()

export class OperationMonthQuery extends createZodDto(
  z
    .object({
      month: MonthSchema,
      page: z.coerce.number().int().min(1).max(1_000_000).default(1).describe('Page, from 1'),
      categoryId: z.uuid().optional().describe('Only this category'),
      amountFrom: amountBound.describe('Least amount without its sign, included'),
      amountTo: amountBound.describe('Greatest amount without its sign, included'),
      search: z
        .string()
        .max(100)
        .regex(/^[^\0]*$/)
        .optional()
        .describe('A part of the description, in any case'),
    })
    .refine(
      ({ amountFrom, amountTo }) =>
        !amountFrom || !amountTo || Number(amountFrom) <= Number(amountTo),
      { path: ['amountTo'], message: 'Must not be below the least amount' },
    ),
) {}

export class OperationMonthResponse extends createZodDto(
  z.object({
    data: z.array(OperationSchema).describe('One page, newest first'),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0).describe('Operations of the month that fit the filters'),
    totals: z
      .object({ income: z.string(), expenses: z.string() })
      .describe(
        'Over the whole month, whatever the filters; refunds are taken off expenses, which can ' +
          'be below zero; transfers are in neither',
      ),
  }),
) {}

const isRealDate = (value: string): boolean => {
  const date = new Date(`${value}T00:00:00Z`)

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

const ManualOperationFields = {
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(isRealDate, 'Invalid date')
    .refine((value) => value >= '2000-01-01' && value <= '2100-12-31', 'Date out of range')
    .describe('Calendar date, `YYYY-MM-DD`, from 2000 to 2100'),
  amount: z
    .string()
    .regex(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/)
    .refine((value) => Number(value) > 0, 'Must be above zero')
    .describe('Above zero, up to two decimals, in hryvnias; the sign comes from the type'),
  categoryId: z
    .uuid()
    .nullish()
    .describe('Required for an expense, optional for a refund; anything else has none'),
  description: z
    .string()
    .max(500)
    .regex(/^[^\0]*$/)
    .optional()
    .describe('Up to 500 characters'),
  isRefund: z.boolean().optional().describe('An income that is money given back'),
  incomeMonth: z
    .string()
    .regex(/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/)
    .nullish()
    .describe('`YYYY-MM` from 2000 to 2100, for an income that is not a refund'),
}

export class CreateOperationRequest extends createZodDto(
  z.object({ ...ManualOperationFields, type: z.enum(['expense', 'income']) }),
) {}

export class UpdateOperationRequest extends createZodDto(
  z.object({
    ...ManualOperationFields,
    isRefund: ManualOperationFields.isRefund.describe(
      'An income that is money given back; left out, the saved mark stays',
    ),
    incomeMonth: ManualOperationFields.incomeMonth.describe(
      '`YYYY-MM` for an income that is not a refund; left out, the saved month stays',
    ),
    description: z
      .string()
      .max(5000)
      .regex(/^[^\0]*$/)
      .optional()
      .describe(
        'Up to 500 characters; only one left unchanged from a statement may be longer, up to 5000',
      ),
    type: z
      .enum(OPERATION_TYPES)
      .describe('A transfer stays `transfer`; any other can be `expense` or `income`'),
  }),
) {}

export class OperationIdParam extends createZodDto(z.object({ id: z.uuid() })) {}
