import { createHash } from 'crypto'

import { Injectable } from '@nestjs/common'

import { RedisService } from '@infrastructure/redis/redis.service'

const MAX_WRONG_PASSWORDS = 5
const PAUSE_SECONDS = 15 * 60

/**
 * Pauses sign-in for an email after wrong passwords, whether or not the email has an
 * account. Every try is counted before the password is checked, so parallel requests
 * cannot get past the limit.
 */
@Injectable()
export class PasswordPauseService {
  constructor(private readonly redis: RedisService) {}

  /** False while the email is paused. */
  async registerTry(email: string): Promise<boolean> {
    const key = this.key(email)
    const tries = await this.redis.increment(key, PAUSE_SECONDS)

    if (tries > MAX_WRONG_PASSWORDS) return false

    // The pause runs from the last counted try; refused ones do not extend it
    await this.redis.expire(key, PAUSE_SECONDS)

    return true
  }

  async clear(email: string): Promise<void> {
    await this.redis.del(this.key(email))
  }

  private key(email: string): string {
    return `sign-in:tries:${createHash('sha256').update(email).digest('hex')}`
  }
}
