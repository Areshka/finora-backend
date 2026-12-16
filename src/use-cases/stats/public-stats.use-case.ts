import { Injectable } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'

export interface PublicStats {
  recorded: number
  imported: number
}

/** Totals over all accounts, shown to guests. Counts only: no operation is loaded. */
@Injectable()
export class PublicStatsUseCase {
  constructor(private readonly db: PrismaService) {}

  async execute(): Promise<PublicStats> {
    const [recorded, imported] = await Promise.all([
      this.db.operation.count(),
      this.db.operation.count({ where: { importId: { not: null } } }),
    ])

    return { recorded, imported }
  }
}
