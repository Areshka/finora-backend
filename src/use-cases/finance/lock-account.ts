import { UnauthorizedException } from '@nestjs/common'

import { Prisma } from '~/generated/prisma/client'

/**
 * Takes the account row, so that what touches the keys of an account (confirming an import,
 * deleting an imported operation, cancelling an import) runs one at a time.
 */
export const lockAccount = async (tx: Prisma.TransactionClient, userId: string): Promise<void> => {
  const locked = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`

  if (!locked.length) {
    throw new UnauthorizedException()
  }
}
