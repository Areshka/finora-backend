import { Injectable } from '@nestjs/common'

import { RedisService } from '@infrastructure/redis/redis.service'
import { generateRefreshToken, hashRefreshToken } from '@infrastructure/security/hashing'

const LIFETIME_SECONDS = 15 * 60

/**
 * Holds a verified email while a new person reads the terms, so that no account exists
 * before they accept them. Used once.
 */
@Injectable()
export class GoogleSignUpTicketService {
  constructor(private readonly redis: RedisService) {}

  async issue(email: string): Promise<string> {
    const ticket = generateRefreshToken()
    await this.redis.set(this.key(ticket), email, LIFETIME_SECONDS)

    return ticket
  }

  /** The email of the ticket, once; nothing for a used or expired one. */
  async consume(ticket: string): Promise<string | null> {
    const key = this.key(ticket)
    const email = await this.redis.get(key)

    // Of two requests at once, only one deletes the key
    return email && (await this.redis.del(key)) === 1 ? email : null
  }

  private key(ticket: string): string {
    return `google-sign-up:${hashRefreshToken(ticket)}`
  }
}
