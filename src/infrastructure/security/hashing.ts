import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'

import { env } from '@infrastructure/configs/env.config'

/**
 * A 6-digit code has too few values for a plain hash: whoever reads the database
 * could try them all. The server secret prevents that.
 */
export const hashEmailCode = (userId: string, purpose: string, code: string): string =>
  createHmac('sha256', env.AUTH_SECRET)
    .update(`email-code:${purpose}:${userId}:${code}`)
    .digest('hex')

export const equalHashes = (left: string, right: string): boolean => {
  const a = Buffer.from(left)
  const b = Buffer.from(right)

  return a.length === b.length && timingSafeEqual(a, b)
}

export const generateRefreshToken = (): string => randomBytes(32).toString('base64url')

// The token is random and long, so it needs no salt or secret
export const hashRefreshToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex')
