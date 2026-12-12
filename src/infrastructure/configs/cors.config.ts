import { env } from './env.config'

const allowedOrigins = env.CORS_ORIGIN.split(',').map((origin) => origin.trim())

export const corsConfig = {
  origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    // A rejected origin gets no CORS headers, so the browser blocks the response itself
    callback(null, !origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin))
  },
} as const
