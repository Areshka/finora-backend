import { Injectable } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { STARTING_CATEGORIES } from './starting-categories'

export interface CategoryItem {
  id: string
  name: string
}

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

    return this.db.category.findMany({
      where: { userId },
      orderBy: { position: 'asc' },
      select: { id: true, name: true },
    })
  }
}
