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
  possibleMatch: z
    .object({
      id: z.string(),
      occurredAt: z.string(),
      amount: z.string().describe('Signed, with two decimals'),
      description: z.string(),
      categoryId: z.string().nullable(),
    })
    .optional()
    .describe('Only when a manual operation this row may be the same as; the person is asked'),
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
      .array(
        StatementOperationSchema.extend({
          categoryId: z.uuid().nullable(),
          sameAsOperationId: z
            .uuid()
            .nullish()
            .describe('The manual operation this row is the same as; the row is not saved'),
        }),
      )
      .min(1)
      .max(MAX_OPERATIONS),
  }),
) {}

export class ImportResultResponse extends createZodDto(
  z.object({ saved: z.number().int(), alreadyImported: z.number().int() }),
) {}

export class ImportIdParam extends createZodDto(z.object({ id: z.uuid() })) {}

export class ImportsResponse extends createZodDto(
  z.object({
    data: z
      .array(
        z.object({
          id: z.string(),
          createdAt: z.string().describe('When the import was saved, ISO 8601'),
          operations: z.number().int().describe('Operations it still holds'),
        }),
      )
      .describe('Newest first, up to 100'),
  }),
) {}
