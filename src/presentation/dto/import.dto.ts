import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

import {
  MAX_OPERATIONS,
  OPERATION_TYPES,
  StatementOperationSchema,
} from '@core/schemas/operation.schema'

export const PreviewedOperationSchema = StatementOperationSchema.extend({
  type: z.enum(OPERATION_TYPES),
  categoryId: z.string().nullable().describe('Suggested category of an expense'),
  imported: z.boolean().describe('Saved by an earlier import, so it will not be saved again'),
})

export class ImportPreviewResponse extends createZodDto(
  z.object({
    operations: z.array(PreviewedOperationSchema),
    skippedForeignCurrency: z
      .number()
      .int()
      .describe('Rows of a card that is not in hryvnias, left out'),
  }),
) {}

export class ConfirmImportRequest extends createZodDto(
  z.object({
    // The whole previewed list, operations imported before included
    operations: z
      .array(StatementOperationSchema.extend({ categoryId: z.uuid().nullable() }))
      .min(1)
      .max(MAX_OPERATIONS),
  }),
) {}

export class ImportResultResponse extends createZodDto(
  z.object({ saved: z.number().int(), alreadyImported: z.number().int() }),
) {}
