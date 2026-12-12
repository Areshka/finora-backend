/// <reference types="jest" />

/**
 * API tests of sign-up and email confirmation against the built app.
 * Needs `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`.
 */

import { ChildProcess, spawn } from 'child_process'
import { createServer } from 'net'
import { join } from 'path'

import { config } from 'dotenv'
import { Client } from 'pg'

config({ quiet: true })

const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025'
const PASSWORD = 'Sup3rSecretPass'
const RUN_ID = Date.now().toString(36)

interface Tokens {
  accessToken: string
  refreshToken: string
}

interface ApiResult {
  status: number
  body: Partial<Tokens> & { error?: string; errors?: Record<string, string[]> }
}

interface App {
  url: string
  logs: () => string
  stop: () => void
}

const freePort = (): Promise<number> =>
  new Promise((resolve) => {
    const server = createServer()
    server.listen(0, () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

const startApp = async (extraEnv: Record<string, string> = {}): Promise<App> => {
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

const post = async (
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

const signUpBody = (email: string): Record<string, unknown> => ({
  email,
  password: PASSWORD,
  confirmPassword: PASSWORD,
  terms: true,
})

const newEmail = (name: string): string => `${name}-${RUN_ID}@example.com`

interface Mail {
  subject: string
  code: string
}

/** Emails sent to the address, newest first. */
const mailsTo = async (email: string): Promise<Mail[]> => {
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

const latestCode = async (email: string): Promise<string> => (await mailsTo(email))[0].code

const wrongCode = (code: string): string => (code === '111111' ? '222222' : '111111')

const claims = (token: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())

const INVALID_CODE = { code: ['The code is wrong or no longer valid'] }

describe('Sign-up and email confirmation', () => {
  let app: App
  let db: Client

  beforeAll(async () => {
    db = new Client({ connectionString: process.env.DATABASE_URL })
    await db.connect()
    app = await startApp()
  }, 30_000)

  afterAll(async () => {
    app?.stop()
    await db.query('DELETE FROM users WHERE email LIKE $1', [`%-${RUN_ID}@example.com`])
    await db.end()
  })

  const signUp = async (name: string, language?: string): Promise<Tokens & { email: string }> => {
    const email = newEmail(name)
    const { status, body } = await post(app, 'sign-up', signUpBody(email), { language })
    expect(status).toBe(201)

    return { email, ...(body as Tokens) }
  }

  /** Makes the last code look older, instead of waiting. */
  const ageCode = (email: string, seconds: number): Promise<unknown> =>
    db.query(
      `UPDATE email_codes SET "sentAt" = "sentAt" - make_interval(secs => $2)
       WHERE "userId" = (SELECT id FROM users WHERE email = $1)`,
      [email, seconds],
    )

  it('creates an unconfirmed account without a phone and emails a code (REQ-01, REQ-02)', async () => {
    const { email, accessToken, refreshToken } = await signUp('new')

    expect(claims(accessToken)).toMatchObject({ email, confirmed: false, type: 'user' })
    expect(await latestCode(email)).toMatch(/^\d{6}$/)

    const { rows } = await db.query('SELECT * FROM users WHERE email = $1', [email])
    expect(rows[0]).toMatchObject({ phoneNumber: null, emailConfirmedAt: null })
    expect(rows[0].termsAcceptedAt).toBeInstanceOf(Date)

    // Neither the password nor the code or refresh token is stored as is
    expect(rows[0].passwordHash).toMatch(/^scrypt\$131072\$8\$1\$/)
    expect(rows[0].passwordHash).not.toContain(PASSWORD)
    const { rows: codes } = await db.query('SELECT * FROM email_codes WHERE "userId" = $1', [
      rows[0].id,
    ])
    expect(codes[0].codeHash).toMatch(/^[0-9a-f]{64}$/)
    const { rows: sessions } = await db.query('SELECT * FROM sessions WHERE "userId" = $1', [
      rows[0].id,
    ])
    expect(sessions[0].refreshTokenHash).not.toBe(refreshToken)
  })

  it('creates nothing without consent (REQ-01)', async () => {
    const email = newEmail('no-consent')
    const { status, body } = await post(app, 'sign-up', { ...signUpBody(email), terms: false })

    expect(status).toBe(422)
    expect(body.errors).toHaveProperty('terms')
    expect((await db.query('SELECT 1 FROM users WHERE email = $1', [email])).rowCount).toBe(0)
  })

  it('refuses a registered email in any letter case (REQ-03)', async () => {
    const { email } = await signUp('taken')
    const { status, body } = await post(app, 'sign-up', signUpBody(email.toUpperCase()))

    expect(status).toBe(409)
    expect(body.errors).toEqual({ email: ['This email is already registered'] })
    const { rowCount } = await db.query('SELECT 1 FROM users WHERE lower(email) = $1', [email])
    expect(rowCount).toBe(1)
  })

  it('creates one account when the same sign-up arrives twice at once (REQ-03)', async () => {
    const email = newEmail('race')
    const results = await Promise.all([
      post(app, 'sign-up', signUpBody(email)),
      post(app, 'sign-up', signUpBody(email)),
    ])

    expect(results.map((result) => result.status).sort()).toEqual([201, 409])
  })

  it('confirms the email with the code, once (REQ-04)', async () => {
    const { email, accessToken } = await signUp('confirm')
    const code = await latestCode(email)
    const { status, body } = await post(app, 'verify-email', { code }, { token: accessToken })

    expect(status).toBe(200)
    expect(claims(body.accessToken!)).toMatchObject({ confirmed: true })
    expect(claims(body.accessToken!).sid).toBe(claims(accessToken).sid)

    const again = await post(app, 'verify-email', { code }, { token: accessToken })
    expect(again.status).toBe(422)
  })

  it('needs a valid access token (REQ-04)', async () => {
    for (const token of [undefined, 'not-a-token']) {
      expect((await post(app, 'verify-email', { code: '123456' }, { token })).status).toBe(401)
      expect((await post(app, 'resend-verification-code', undefined, { token })).status).toBe(401)
    }
  })

  it('rejects a code older than 15 minutes (REQ-07)', async () => {
    const { email, accessToken } = await signUp('expired')
    const code = await latestCode(email)
    await ageCode(email, 15 * 60 + 1)

    const { status, body } = await post(app, 'verify-email', { code }, { token: accessToken })

    expect(status).toBe(422)
    expect(body.errors).toEqual(INVALID_CODE)
  })

  it('rejects the code that a resend replaced (REQ-08)', async () => {
    const { email, accessToken } = await signUp('replaced')
    const first = await latestCode(email)
    await ageCode(email, 61)

    await post(app, 'resend-verification-code', undefined, { token: accessToken })
    const second = await latestCode(email)
    expect((await mailsTo(email)).length).toBe(2)

    // The two random codes can be equal; then there is nothing to reject
    if (first !== second) {
      const old = await post(app, 'verify-email', { code: first }, { token: accessToken })
      expect(old.body.errors).toEqual(INVALID_CODE)
    }
    const fresh = await post(app, 'verify-email', { code: second }, { token: accessToken })
    expect(fresh.status).toBe(200)
  })

  it('sends nothing within 60 seconds of the previous code (REQ-09)', async () => {
    const { email, accessToken } = await signUp('pace')
    await ageCode(email, 61)

    const resend = (): Promise<ApiResult> =>
      post(app, 'resend-verification-code', undefined, { token: accessToken })

    expect((await resend()).status).toBe(204)
    expect((await resend()).status).toBe(204)
    expect((await Promise.all([resend(), resend()])).map((r) => r.status)).toEqual([204, 204])
    expect((await mailsTo(email)).length).toBe(2)
  })

  it('voids the code after 5 wrong values, until a new one is sent (REQ-10)', async () => {
    const { email, accessToken } = await signUp('guess')
    const code = await latestCode(email)
    const verify = (value: string): Promise<ApiResult> =>
      post(app, 'verify-email', { code: value }, { token: accessToken })

    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await verify(wrongCode(code))).status).toBe(422)
    }
    expect((await verify(code)).body.errors).toEqual(INVALID_CODE)

    await ageCode(email, 61)
    await post(app, 'resend-verification-code', undefined, { token: accessToken })
    expect((await verify(await latestCode(email))).status).toBe(200)
  })

  it('writes the email in the language of the screen (INV-2)', async () => {
    const uk = await signUp('lang-uk', 'uk')
    const en = await signUp('lang-en', 'en')
    expect((await mailsTo(uk.email))[0].subject).toBe('Код підтвердження Finora')
    expect((await mailsTo(en.email))[0].subject).toBe('Your Finora confirmation code')

    await ageCode(uk.email, 61)
    await post(app, 'resend-verification-code', undefined, {
      token: uk.accessToken,
      language: 'en-US,en;q=0.9',
    })
    expect((await mailsTo(uk.email))[0].subject).toBe('Your Finora confirmation code')
  })

  it('keeps the account when the email cannot be sent, and reports a failed resend (REQ-09)', async () => {
    const offline = await startApp({ SMTP_PORT: String(await freePort()) })

    try {
      const email = newEmail('smtp-down')
      const signedUp = await post(offline, 'sign-up', signUpBody(email))
      expect(signedUp.status).toBe(201)

      // Nothing was sent, so there is no pace to wait for, and a retry says so again
      for (let attempt = 0; attempt < 2; attempt++) {
        const resent = await post(offline, 'resend-verification-code', undefined, {
          token: signedUp.body.accessToken,
        })
        expect(resent.status).toBe(503)
        expect(resent.body.error).toBe('Email could not be sent. Please try again later')

        // A code that never left takes no guesses
        const { rows } = await db.query(
          `SELECT attempts FROM email_codes
           WHERE "userId" = (SELECT id FROM users WHERE email = $1)`,
          [email],
        )
        expect(rows[0].attempts).toBe(5)
      }
      expect(offline.logs()).not.toContain(PASSWORD)
    } finally {
      offline.stop()
    }
  }, 30_000)

  it('keeps passwords, codes and tokens out of the logs (INV-1)', async () => {
    const { email, accessToken, refreshToken } = await signUp('secrets')
    const code = await latestCode(email)
    await post(app, 'verify-email', { code: wrongCode(code) }, { token: accessToken })
    const verified = await post(app, 'verify-email', { code }, { token: accessToken })
    // Rejected requests are logged too
    await post(app, 'sign-up', signUpBody(email))
    await post(app, 'sign-up', { ...signUpBody(newEmail('mismatch')), confirmPassword: 'x' })
    await post(app, 'sign-up', `{"password":${PASSWORD}}`)
    await new Promise((resolve) => setTimeout(resolve, 500))

    const logs = app.logs()
    expect(logs).toContain('Request started')
    expect(logs).not.toContain(PASSWORD)
    // The parser quotes only the first characters of a broken body
    expect(logs).not.toContain(PASSWORD.slice(0, 6))
    expect(logs).not.toMatch(new RegExp(`(?<![0-9a-f])${code}(?![0-9a-f])`))
    for (const token of [accessToken, refreshToken, verified.body.accessToken!]) {
      expect(logs).not.toContain(token)
    }
  })
})
