import { Injectable, OnModuleDestroy } from '@nestjs/common'
import Redis from 'ioredis'

import { redisConfig } from '@infrastructure/configs/redis.config'
import { LoggerService } from '@infrastructure/logger/logger-service'

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly redis: Redis
  private readonly logger = new LoggerService(RedisService.name)

  constructor() {
    this.redis = new Redis(redisConfig.url, {
      maxRetriesPerRequest: redisConfig.retryAttempts,
      retryStrategy: (times: number): number | null => {
        if (times > redisConfig.retryAttempts) {
          return null
        }
        return Math.min(times * redisConfig.retryDelay, 2000)
      },
      enableReadyCheck: true,
    })

    this.setupEventHandlers()
  }

  private setupEventHandlers(): void {
    this.redis.on('connect', () => {
      this.logger.info('Redis client connected')
    })

    this.redis.on('error', (error) => {
      this.logger.error('Redis client error:', error)
    })

    this.redis.on('ready', () => {
      this.logger.info('Redis client ready')
    })
  }

  async ping(): Promise<string> {
    return await this.redis.ping()
  }

  async get(key: string): Promise<string | null> {
    return await this.redis.get(key)
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) {
      await this.redis.set(key, value, 'EX', ttlSeconds)
      return
    }
    await this.redis.set(key, value)
  }

  /** How many keys there were to delete. */
  async del(key: string): Promise<number> {
    return await this.redis.del(key)
  }

  /** Adds one to a counter; a new counter expires after `ttlSeconds`. */
  async increment(key: string, ttlSeconds: number): Promise<number> {
    const replies = await this.redis.multi().incr(key).expire(key, ttlSeconds, 'NX').exec()

    return Number(replies?.[0]?.[1])
  }

  async expire(key: string, ttlSeconds: number): Promise<void> {
    await this.redis.expire(key, ttlSeconds)
  }

  /** Records `member` as happening now, for `countRecent`. */
  async addRecent(key: string, member: string, windowSeconds: number): Promise<void> {
    await this.redis.multi().zadd(key, Date.now(), member).expire(key, windowSeconds).exec()
  }

  /** How many members were added in the last `windowSeconds`. */
  async countRecent(key: string, windowSeconds: number): Promise<number> {
    return await this.redis.zcount(key, Date.now() - windowSeconds * 1000, '+inf')
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit()
    this.logger.info('Redis connection closed')
  }
}
