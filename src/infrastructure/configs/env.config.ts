import { z } from 'zod'

export const GOOGLE_ISSUER = 'https://accounts.google.com'
const LOCAL_ADDRESS = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+$/
export const BREVO_API_URL = 'https://api.brevo.com'

export const envSchema = z
  .object({
    // Environment
    ENV_NAME: z.string().default('development'),
    VERSION: z.string().default('latest'),
    HTTP_PORT: z.string().default('3000').transform(Number),
    // The header in which the hosting proxy puts the address of the client, such as `x-real-ip`.
    // Empty when the API is reached directly: a client could write the header itself
    CLIENT_IP_HEADER: z
      .string()
      .optional()
      .transform((val) => val?.toLowerCase() || undefined),
    NODE_ENV: z.string().default('development'),
    // Logging
    LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
    PRETTY_LOGGING: z
      .string()
      .default('false')
      .transform((val) => val === 'true'),
    // Admin user and password for API docs (/reference)
    API_ADMIN_USER: z.string().default('admin'),
    API_ADMIN_PASSWORD: z.string().default('password'),
    // CORS
    CORS_ORIGIN: z.string().default('http://localhost:3001'),
    // Database
    DATABASE_URL: z.string(),
    // Redis
    REDIS_URL: z.string(),
    // Signs access tokens and keys the hashes of emailed codes
    AUTH_SECRET: z.string().min(32),
    // Email (SMTP); the defaults match the local mail catcher
    SMTP_HOST: z.string().default('localhost'),
    SMTP_PORT: z.string().default('1025').transform(Number),
    SMTP_SECURE: z
      .string()
      .default('false')
      .transform((val) => val === 'true'),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    MAIL_FROM: z.string().default('Finora <no-reply@finora.local>'),
    // How emails leave: SMTP, or Brevo over HTTPS where the host closes outgoing SMTP
    MAIL_PROVIDER: z.enum(['smtp', 'brevo']).default('smtp'),
    BREVO_API_KEY: z
      .string()
      .optional()
      .transform((val) => val || undefined),
    // Another address only on this machine, for the fake Brevo of the tests
    BREVO_API_URL: z
      .string()
      .optional()
      .transform((val) => val || BREVO_API_URL)
      .refine(
        (val) => val === BREVO_API_URL || LOCAL_ADDRESS.test(val),
        `BREVO_API_URL must be ${BREVO_API_URL} or a localhost address`,
      ),
    // Google sign-in: off while the client ID is empty
    GOOGLE_CLIENT_ID: z
      .string()
      .optional()
      .transform((val) => val || undefined),
    // Another issuer only on this machine, for the fake Google of the tests
    GOOGLE_ISSUER: z
      .string()
      .optional()
      .transform((val) => val || GOOGLE_ISSUER)
      .refine(
        (val) => val === GOOGLE_ISSUER || LOCAL_ADDRESS.test(val),
        `GOOGLE_ISSUER must be ${GOOGLE_ISSUER} or a localhost address`,
      ),
    // Rate limiting
    DISABLE_RATE_LIMITING: z
      .string()
      .transform((val) => val === 'true')
      .optional(),
    PERFORMANCE_TESTING: z
      .string()
      .transform((val) => val === 'true')
      .optional(),
    // Sentry (optional)
    SENTRY_DSN: z.string().optional(),
    SENTRY_TRACES_SAMPLE_RATE: z
      .string()
      .default(process.env.NODE_ENV === 'production' ? '0.01' : '0')
      .transform(Number),
    SENTRY_PROFILES_SAMPLE_RATE: z
      .string()
      .default(process.env.NODE_ENV === 'production' ? '0.005' : '0')
      .transform(Number),
  })
  .refine((config) => config.MAIL_PROVIDER !== 'brevo' || config.BREVO_API_KEY, {
    message: 'BREVO_API_KEY is required when MAIL_PROVIDER is brevo',
    path: ['BREVO_API_KEY'],
  })
  .refine(
    (config) =>
      config.NODE_ENV !== 'production' || !['', 'password'].includes(config.API_ADMIN_PASSWORD),
    {
      message: 'Set your own API_ADMIN_PASSWORD in production',
      path: ['API_ADMIN_PASSWORD'],
    },
  )

export type EnvConfig = z.infer<typeof envSchema>

export const env = envSchema.parse(process.env)
