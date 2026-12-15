import { Injectable } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'

export const IMPORTS_LIMIT = 100

export interface ListedImport {
  id: string
  createdAt: string
  operations: number
}

/** The imports of an account that still hold operations, newest first. */
@Injectable()
export class ListImportsUseCase {
  constructor(private readonly db: PrismaService) {}

  async execute(userId: string): Promise<ListedImport[]> {
    const groups = await this.db.operation.groupBy({
      by: ['importId'],
      where: { userId, importId: { not: null } },
      _min: { createdAt: true },
      _count: { _all: true },
      orderBy: [{ _min: { createdAt: 'desc' } }, { importId: 'asc' }],
      take: IMPORTS_LIMIT,
    })

    return groups.map((group) => ({
      id: group.importId!,
      createdAt: group._min.createdAt!.toISOString(),
      operations: group._count._all,
    }))
  }
}
