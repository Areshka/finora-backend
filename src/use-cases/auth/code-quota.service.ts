import { randomUUID } from 'crypto'

import { Injectable } from '@nestjs/common'

import { RedisService } from '@infrastructure/redis/redis.service'

const MAX_CODES = 10
const WINDOW_SECONDS = 24 * 60 * 60

/** Each code allows a few guesses, so the number of codes per day is what bounds guessing. */
@Injectable()
export class CodeQuotaService {
  constructor(private readonly redis: RedisService) {}

  async isSpent(userId: string): Promise<boolean> {
    return (await this.redis.countRecent(this.key(userId), WINDOW_SECONDS)) >= MAX_CODES
  }

  /** Called for a code that was delivered. */
  async spend(userId: string): Promise<void> {
    await this.redis.addRecent(this.key(userId), randomUUID(), WINDOW_SECONDS)
  }

  private key(userId: string): string {
    return `email-codes:${userId}`
  }
}
