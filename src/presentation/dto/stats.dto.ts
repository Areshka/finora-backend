import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

export class PublicStatsResponse extends createZodDto(
  z.object({
    recorded: z.number().int().min(0).describe('Operations of all accounts'),
    imported: z.number().int().min(0).describe('Those of them that came from a statement'),
  }),
) {}
