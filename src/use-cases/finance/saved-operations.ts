import { Prisma } from '~/generated/prisma/client'

/**
 * How many operations of the account were saved under each of the keys, and how many keys were
 * set aside (a deleted operation, a row said to be the same as a manual one). Both stop a row
 * of a statement from being added again.
 */
export const countSaved = async (
  db: Prisma.TransactionClient,
  userId: string,
  keys: string[],
): Promise<Map<string, number>> => {
  const [operations, ignored] = await Promise.all([
    db.operation.groupBy({
      by: ['sourceKey'],
      where: { userId, sourceKey: { in: keys } },
      _count: { _all: true },
    }),
    db.ignoredSourceKey.groupBy({
      by: ['sourceKey'],
      where: { userId, sourceKey: { in: keys } },
      _count: { _all: true },
    }),
  ])
  const counts = new Map<string, number>()

  for (const group of [...operations, ...ignored]) {
    if (group.sourceKey) {
      counts.set(group.sourceKey, (counts.get(group.sourceKey) ?? 0) + group._count._all)
    }
  }

  return counts
}
