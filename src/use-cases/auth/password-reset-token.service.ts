import { Injectable } from '@nestjs/common'

import { RedisService } from '@infrastructure/redis/redis.service'
import {
  equalHashes,
  generateRefreshToken,
  hashRefreshToken,
} from '@infrastructure/security/hashing'

const LIFETIME_SECONDS = 15 * 60

/**
 * Proof that the recovery code was right, for the request that sets the new password.
 * One per account, used once.
 */
@Injectable()
export class PasswordResetTokenService {
  constructor(private readonly redis: RedisService) {}

  async issue(userId: string): Promise<string> {
    // The same kind of token as a refresh token: random, long and stored as a hash
    const token = generateRefreshToken()
    await this.redis.set(this.key(userId), hashRefreshToken(token), LIFETIME_SECONDS)

    return token
  }

  /** True once for the current token. */
  async consume(userId: string, token: string): Promise<boolean> {
    const stored = await this.redis.get(this.key(userId))

    if (!stored || !equalHashes(stored, hashRefreshToken(token))) return false

    // Of two requests at once, only one deletes the key
    return (await this.redis.del(this.key(userId))) === 1
  }

  private key(userId: string): string {
    return `password-reset:${userId}`
  }
}
