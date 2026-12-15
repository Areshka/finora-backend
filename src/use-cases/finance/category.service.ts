import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common'

import { Prisma } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { type CategoryIcon } from './category-icons'
import { STARTING_CATEGORIES } from './starting-categories'

export interface CategoryItem {
  id: string
  name: string
  icon: CategoryIcon | null
}

/** The column holds text; only keys of the set are ever written to it. */
const toItem = ({
  id,
  name,
  icon,
}: {
  id: string
  name: string
  icon: string | null
}): CategoryItem => ({
  id,
  name,
  icon: icon as CategoryIcon | null,
})

@Injectable()
export class CategoryService {
  constructor(private readonly db: PrismaService) {}

  /** The account's categories, after making the starting ones on the first use. */
  async list(userId: string): Promise<CategoryItem[]> {
    await this.db.$transaction(async (tx) => {
      // Parallel requests wait here for the first one and then find the mark set
      const { count } = await tx.user.updateMany({
        where: { id: userId, categoriesSeededAt: null },
        data: { categoriesSeededAt: new Date() },
      })

      if (count) {
        await tx.category.createMany({
          data: STARTING_CATEGORIES.map((name, position) => ({ userId, name, position })),
        })
      }
    })

    const rows = await this.db.category.findMany({
      where: { userId },
      orderBy: { position: 'asc' },
      select: { id: true, name: true, icon: true },
    })

    return rows.map(toItem)
  }

  /** Adds a category at the end of the list; the name is unique without regard to case. */
  async create(userId: string, name: string, icon?: CategoryIcon): Promise<CategoryItem> {
    // The starting categories first, or they would later collide with this name
    await this.list(userId)

    try {
      const created = await this.db.$transaction(async (tx) => {
        const last = await tx.category.aggregate({ where: { userId }, _max: { position: true } })

        return tx.category.create({
          data: {
            userId,
            name: name.trim(),
            icon: icon ?? null,
            position: (last._max.position ?? -1) + 1,
          },
          select: { id: true, name: true, icon: true },
        })
      })

      return toItem(created)
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ errors: { name: ['This category already exists'] } })
      }

      throw error
    }
  }

  /**
   * Removes a category. One that holds operations needs `moveTo`, another own category, which
   * takes the operations and the remembered payees.
   */
  async remove(userId: string, id: string, moveTo?: string): Promise<void> {
    if (moveTo === id) {
      throw new UnprocessableEntityException({
        errors: { moveTo: ['Choose another category'] },
      })
    }

    await this.db.$transaction(async (tx) => {
      // Taken first, so that an operation being written into either one is waited for
      const ids = moveTo ? [id, moveTo] : [id]
      const own = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM categories
          WHERE "userId" = ${userId}::uuid AND id::text = ANY(${ids}::text[])
          ORDER BY id FOR UPDATE`

      if (!own.some((category) => category.id === id) || (moveTo && own.length < 2)) {
        throw new NotFoundException('Category not found')
      }

      const operations = await tx.operation.count({ where: { userId, categoryId: id } })

      if (operations && !moveTo) {
        throw new ConflictException(`The category holds ${operations} operations`)
      }

      if (moveTo) {
        await tx.operation.updateMany({
          where: { userId, categoryId: id },
          data: { categoryId: moveTo },
        })
        await tx.payeeCategory.updateMany({
          where: { userId, categoryId: id },
          data: { categoryId: moveTo },
        })
      }

      // Remembered payees of a category with none to take them go with it
      await tx.category.delete({ where: { id } })
    })
  }
}
