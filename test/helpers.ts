import { ChildProcess, spawn } from 'child_process'
import { createHmac } from 'crypto'
import { createServer } from 'net'
import { join } from 'path'

import { config } from 'dotenv'

config({ quiet: true })

export const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025'
export const PASSWORD = 'Sup3rSecretPass'
export const RUN_ID = Date.now().toString(36)

export interface Tokens {
  accessToken: string
  refreshToken: string
}

export interface ApiResult {
  status: number
  body: Partial<Tokens> & { token?: string; error?: string; errors?: Record<string, string[]> }
}

export interface App {
  url: string
  logs: () => string
  stop: () => void
}

export const freePort = (): Promise<number> =>
  new Promise((resolve) => {
    const server = createServer()
    server.listen(0, () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

export const startApp = async (extraEnv: Record<string, string> = {}): Promise<App> => {
  const port = await freePort()
  let output = ''
  const child: ChildProcess = spawn('node', [join(__dirname, '../dist/main.js')], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      // The most talkative level: INV-1 reads these logs
      LOG_LEVEL: 'debug',
      PRETTY_LOGGING: 'false',
      DISABLE_RATE_LIMITING: 'true',
      HTTP_PORT: String(port),
      ...extraEnv,
    },
  })
  child.stdout?.on('data', (chunk) => (output += chunk))
  child.stderr?.on('data', (chunk) => (output += chunk))

  const url = `http://localhost:${port}`

  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(`${url}/health/http`)).ok) {
        return { url, logs: () => output, stop: () => child.kill() }
      }
    } catch {
      // Not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }

  child.kill()
  throw new Error(`The API did not start:\n${output}`)
}

export const post = async (
  app: App,
  path: string,
  body?: unknown,
  { token, language }: { token?: string; language?: string } = {},
): Promise<ApiResult> => {
  const response = await fetch(`${app.url}/api/v1/auth/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(language && { 'Accept-Language': language }),
    },
    // A string is sent as is, to test a broken body
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
  const text = await response.text()

  return { status: response.status, body: text ? JSON.parse(text) : {} }
}

export const signUpBody = (email: string): Record<string, unknown> => ({
  email,
  password: PASSWORD,
  confirmPassword: PASSWORD,
  terms: true,
})

export const newEmail = (name: string): string => `${name}-${RUN_ID}@example.com`

export interface Mail {
  subject: string
  code: string
}

/** Emails sent to the address, newest first. */
export const mailsTo = async (email: string): Promise<Mail[]> => {
  const query = encodeURIComponent(`to:"${email}"`)
  const list = (await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`)).json()) as {
    messages: { ID: string }[]
  }

  return Promise.all(
    list.messages.map(async ({ ID }) => {
      const message = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${ID}`)).json()) as {
        Subject: string
        Text: string
      }

      return { subject: message.Subject, code: /\b\d{6}\b/.exec(message.Text)?.[0] ?? '' }
    }),
  )
}

export const latestCode = async (email: string): Promise<string> => (await mailsTo(email))[0].code

export const wrongCode = (code: string): string => (code === '111111' ? '222222' : '111111')

/** An access token signed as the API signs them, for claims the API would not issue now. */
export const signToken = (payload: Record<string, unknown>): string => {
  const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url')
  const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part(payload)}`
  const signature = createHmac('sha256', process.env.AUTH_SECRET!).update(body).digest('base64url')

  return `${body}.${signature}`
}

export const claims = (token: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
