import { Prisma } from '~/generated/prisma/client'

/** How many operations of the account were saved under each of the keys. */
export const countSaved = async (
  db: Prisma.TransactionClient,
  userId: string,
  keys: string[],
): Promise<Map<string, number>> => {
  const groups = await db.operation.groupBy({
    by: ['sourceKey'],
    where: { userId, sourceKey: { in: keys } },
    _count: { _all: true },
  })

  return new Map(groups.map((group) => [group.sourceKey, group._count._all]))
}
