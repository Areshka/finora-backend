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

  async del(key: string): Promise<void> {
    await this.redis.del(key)
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit()
    this.logger.info('Redis connection closed')
  }
}
