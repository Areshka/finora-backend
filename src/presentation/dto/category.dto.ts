import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

import { CATEGORY_ICONS } from '@use-cases/finance/category-icons'

export const CategorySchema = z.object({
  id: z.string(),
  name: z.string().describe('As stored; not translated'),
  icon: z
    .enum(CATEGORY_ICONS)
    .nullable()
    .describe('A key of the icon set; null means the icon follows the name'),
})

export class CategoryResponse extends createZodDto(CategorySchema) {}

export class CategoriesResponse extends createZodDto(z.object({ data: z.array(CategorySchema) })) {}

export class CreateCategoryRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(100).describe('Unique in the account, any case'),
    icon: z.enum(CATEGORY_ICONS).optional().describe('Left out, the icon follows the name'),
  }),
) {}

export class CategoryIdParam extends createZodDto(z.object({ id: z.uuid() })) {}

export class DeleteCategoryQuery extends createZodDto(
  z.object({
    moveTo: z
      .uuid()
      .optional()
      .describe('Another category of the account that takes the operations; needed if it has any'),
  }),
) {}
