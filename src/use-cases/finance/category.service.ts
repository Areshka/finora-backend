import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common'

import { Prisma } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { CATEGORY_COLORS, freeColor } from './category-color'
import { type CategoryIcon } from './category-icons'
import { STARTING_CATEGORIES } from './starting-categories'

export interface CategoryItem {
  id: string
  name: string
  icon: CategoryIcon | null
  color: number
}

interface Row {
  id: string
  name: string
  icon: string | null
  color: number
}

/** The column holds text; only keys of the set are ever written to it. */
const toItem = ({
  id,
  name,
  icon,
  color,
}: {
  id: string
  name: string
  icon: string | null
  color: number
}): CategoryItem => ({
  id,
  name,
  icon: icon as CategoryIcon | null,
  color,
})

@Injectable()
export class CategoryService {
  constructor(private readonly db: PrismaService) {}

  /** The account's categories, after making the starting ones on the first use. */
  async list(userId: string): Promise<CategoryItem[]> {
    return (await this.listWithKeys(userId)).map(toItem)
  }

  /** The list with the keys of the starting categories, which the API does not show. */
  async listWithKeys(userId: string): Promise<(Row & { key: string | null })[]> {
    await this.db.$transaction(async (tx) => {
      // Parallel requests wait here for the first one and then find the mark set
      const { count } = await tx.user.updateMany({
        where: { id: userId, categoriesSeededAt: null },
        data: { categoriesSeededAt: new Date() },
      })

      if (count) {
        await tx.category.createMany({
          data: STARTING_CATEGORIES.map((name, position) => ({
            userId,
            name,
            key: name,
            position,
            color: (position % CATEGORY_COLORS) + 1,
          })),
        })
      }
    })

    return this.db.category.findMany({
      where: { userId },
      orderBy: { position: 'asc' },
      select: { id: true, name: true, icon: true, color: true, key: true },
    })
  }

  /** Adds a category at the end of the list; the name is unique without regard to case. */
  async create(
    userId: string,
    name: string,
    icon?: CategoryIcon,
    color?: number,
  ): Promise<CategoryItem> {
    // The starting categories first, or they would later collide with this name
    await this.list(userId)

    try {
      const created = await this.db.$transaction(async (tx) => {
        const existing = await tx.category.findMany({
          where: { userId },
          select: { position: true, color: true },
        })
        const last = Math.max(-1, ...existing.map(({ position }) => position))

        return tx.category.create({
          data: {
            userId,
            name: name.trim(),
            icon: icon ?? null,
            position: last + 1,
            color: color ?? freeColor(existing.map(({ color }) => color)),
          },
          select: { id: true, name: true, icon: true, color: true },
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

  /** Replaces the name, icon and colour of a category; `null` leaves the icon to the name. */
  async update(
    userId: string,
    id: string,
    { name, icon, color }: { name: string; icon: CategoryIcon | null; color: number },
  ): Promise<CategoryItem> {
    try {
      const updated = await this.db.category.update({
        where: { id, userId },
        data: { name: name.trim(), icon, color },
        select: { id: true, name: true, icon: true, color: true },
      })

      return toItem(updated)
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2025') throw new NotFoundException('Category not found')
        if (error.code === 'P2002') {
          throw new ConflictException({ errors: { name: ['This category already exists'] } })
        }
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

      if (!own.some((category) => category.id === id)) {
        throw new NotFoundException('Category not found')
      }

      // Missing and foreign answer the same
      if (moveTo && own.length < 2) {
        throw new UnprocessableEntityException({
          errors: { moveTo: ['Choose another category'] },
        })
      }

      const operations = await tx.operation.count({ where: { userId, categoryId: id } })

      if (operations && !moveTo) {
        throw new ConflictException({
          message: `The category holds ${operations} operations`,
          operations,
        })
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
