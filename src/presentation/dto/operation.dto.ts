import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

import { OPERATION_TYPES, StatementOperationSchema } from '@core/schemas/operation.schema'

export const OperationSchema = StatementOperationSchema.extend({
  id: z.string(),
  type: z.enum(OPERATION_TYPES),
  categoryId: z.string().nullable(),
})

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
