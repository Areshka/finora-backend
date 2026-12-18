import { Injectable } from '@nestjs/common'

import { EmailCodePurpose, Prisma } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { equalHashes, hashEmailCode } from '@infrastructure/security/hashing'

import { generateNumericCode } from '@common/utils/code-generator'

const LIFETIME_MS = 15 * 60 * 1000
const RESEND_PACE_MS = 60 * 1000
const MAX_ATTEMPTS = 5

/**
 * Emailed codes. Every limit is part of a conditional write, so parallel requests
 * cannot get around it.
 */
@Injectable()
export class EmailCodeService {
  constructor(private readonly db: PrismaService) {}

  /** A new code that replaces the previous one, or `null` if that one was sent too recently. */
  async issue(userId: string, purpose: EmailCodePurpose): Promise<string | null> {
    const code = generateNumericCode()
    const sentAt = new Date()
    const data = { codeHash: hashEmailCode(userId, purpose, code), attempts: 0, sentAt }

    const { count } = await this.db.emailCode.updateMany({
      where: { userId, purpose, sentAt: { lte: new Date(sentAt.getTime() - RESEND_PACE_MS) } },
      data,
    })

    if (count > 0) return code

    try {
      await this.db.emailCode.create({ data: { userId, purpose, ...data } })
    } catch (error) {
      // The row exists and is too recent to be replaced
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return null
      }
      throw error
    }

    return code
  }

  /**
   * For a code that never left: the person can ask again at once. The code is void,
   * so that a mail outage does not hand out fresh guesses without the pace.
   */
  async release(userId: string, purpose: EmailCodePurpose): Promise<void> {
    await this.db.emailCode.updateMany({
      where: { userId, purpose },
      data: { sentAt: new Date(Date.now() - RESEND_PACE_MS), attempts: MAX_ATTEMPTS },
    })
  }

  /** True once for the current code. Every call counts as an attempt. */
  async consume(userId: string, purpose: EmailCodePurpose, code: string): Promise<boolean> {
    const { count } = await this.db.emailCode.updateMany({
      where: {
        userId,
        purpose,
        attempts: { lt: MAX_ATTEMPTS },
        sentAt: { gt: new Date(Date.now() - LIFETIME_MS) },
      },
      data: { attempts: { increment: 1 } },
    })

    if (count === 0) return false

    const stored = await this.db.emailCode.findUnique({
      where: { userId_purpose: { userId, purpose } },
    })
    const codeHash = hashEmailCode(userId, purpose, code)

    if (!stored || !equalHashes(stored.codeHash, codeHash)) return false

    const deleted = await this.db.emailCode.deleteMany({ where: { id: stored.id, codeHash } })

    return deleted.count === 1
  }
}
