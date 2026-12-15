import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

export const CategorySchema = z.object({
  id: z.string(),
  name: z.string().describe('As stored; not translated'),
})

export class CategoriesResponse extends createZodDto(z.object({ data: z.array(CategorySchema) })) {}
