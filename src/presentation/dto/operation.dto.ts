import { ApiProperty } from '@nestjs/swagger'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

import { OPERATION_TYPES, StatementOperationSchema } from '@core/schemas/operation.schema'

export const OperationSchema = StatementOperationSchema.extend({
  id: z.string(),
  type: z.enum(OPERATION_TYPES),
  categoryId: z.string().nullable(),
})

export class OperationResponse extends createZodDto(OperationSchema) {}

// The generated schema reads a nullable string as an array of strings
ApiProperty({ type: String, nullable: true })(OperationResponse.prototype, 'categoryId')

export class OperationMonthQuery extends createZodDto(
  z.object({
    month: z
      .string()
      .regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/)
      .describe('Calendar month, `YYYY-MM`'),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1).describe('Page, from 1'),
  }),
) {}

export class OperationMonthResponse extends createZodDto(
  z.object({
    data: z.array(OperationSchema).describe('One page, newest first'),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0).describe('Operations in the whole month'),
    totals: z
      .object({ income: z.string(), expenses: z.string() })
      .describe('Over the whole month, without a sign; transfers are in neither'),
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
    .describe('Required for an expense; an income and a transfer have none'),
  description: z
    .string()
    .max(500)
    .regex(/^[^\0]*$/)
    .optional()
    .describe('Up to 500 characters'),
}

export class CreateOperationRequest extends createZodDto(
  z.object({ ...ManualOperationFields, type: z.enum(['expense', 'income']) }),
) {}

export class UpdateOperationRequest extends createZodDto(
  z.object({
    ...ManualOperationFields,
    type: z
      .enum(OPERATION_TYPES)
      .describe('A transfer stays `transfer`; any other can be `expense` or `income`'),
  }),
) {}

export class OperationIdParam extends createZodDto(z.object({ id: z.uuid() })) {}
