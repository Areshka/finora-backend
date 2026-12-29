import { isIP } from 'net'

import { Request } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'

import { env } from '@infrastructure/configs/env.config'

const isPerformanceTesting =
  process.env.NODE_ENV === 'test' ||
  process.env.DISABLE_RATE_LIMITING === 'true' ||
  process.env.PERFORMANCE_TESTING === 'true'

/**
 * Behind a proxy every request comes from the proxy's address, so one client would use up the
 * limit of all. The address the proxy names is taken instead.
 */
const clientKey = (request: Request): string => {
  const named = env.CLIENT_IP_HEADER && request.get(env.CLIENT_IP_HEADER)

  return ipKeyGenerator(named && isIP(named) ? named : (request.ip ?? ''))
}

export const rateLimiterMiddleware = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5000,
  keyGenerator: clientKey,
  standardHeaders: true,
  legacyHeaders: false,
  skip: isPerformanceTesting ? (): boolean => true : undefined, // Skip all requests during testing
  handler: function (_req, res) {
    return res.status(429).json({
      error: 'You sent too many requests. Please wait a while then try again',
    })
  },
})

// Export for debugging
export const isRateLimitingDisabled = isPerformanceTesting
