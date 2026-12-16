import { Injectable } from '@nestjs/common'

import { RedisService } from '@infrastructure/redis/redis.service'
import { generateRefreshToken, hashRefreshToken } from '@infrastructure/security/hashing'

import type { GoogleIdentity } from './google-identity.service'

const LIFETIME_SECONDS = 15 * 60

/**
 * Holds a verified identity (email and the names Google gave) while a new person reads the terms, so that no account exists
 * before they accept them. Used once.
 */
@Injectable()
export class GoogleSignUpTicketService {
  constructor(private readonly redis: RedisService) {}

  async issue(identity: GoogleIdentity): Promise<string> {
    const ticket = generateRefreshToken()
    await this.redis.set(this.key(ticket), JSON.stringify(identity), LIFETIME_SECONDS)

    return ticket
  }

  /** The identity of the ticket, once; nothing for a used or expired one. */
  async consume(ticket: string): Promise<GoogleIdentity | null> {
    const key = this.key(ticket)
    const value = await this.redis.get(key)

    // Of two requests at once, only one deletes the key
    if (!value || (await this.redis.del(key)) !== 1) return null

    // A ticket issued before the names were kept holds the bare email
    if (!value.startsWith('{')) return { email: value, firstName: null, lastName: null }

    return JSON.parse(value) as GoogleIdentity
  }

  private key(ticket: string): string {
    return `google-sign-up:${hashRefreshToken(ticket)}`
  }
}
