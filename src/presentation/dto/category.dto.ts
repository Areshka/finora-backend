import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

import { CATEGORY_ICONS } from '@use-cases/finance/category-icons'

import { ErrorResponseSchema } from './common.dto'

export const CategorySchema = z.object({
  id: z.string(),
  name: z.string().describe('As stored; not translated'),
  icon: z
    .enum(CATEGORY_ICONS)
    .nullable()
    .describe('A key of the icon set; null means the icon follows the name'),
  color: z.number().int().min(1).max(18).describe('A number in the palette of the web app'),
})

export class CategoryResponse extends createZodDto(CategorySchema) {}

export class CategoriesResponse extends createZodDto(z.object({ data: z.array(CategorySchema) })) {}

export class CreateCategoryRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(100).describe('Unique in the account, any case'),
    icon: z.enum(CATEGORY_ICONS).optional().describe('Left out, the icon follows the name'),
    color: z
      .number()
      .int()
      .min(1)
      .max(18)
      .optional()
      .describe('A number in the palette; left out, the least used one'),
  }),
) {}

export class UpdateCategoryRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(100).describe('Unique in the account, any case'),
    icon: z.enum(CATEGORY_ICONS).nullable().describe('null: the icon follows the name'),
    color: z.number().int().min(1).max(18).describe('A number in the palette of the web app'),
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

export class DeleteCategoryConflictResponse extends createZodDto(
  ErrorResponseSchema.extend({
    operations: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('How many operations it holds; left out when it changed meanwhile'),
  }),
) {}
