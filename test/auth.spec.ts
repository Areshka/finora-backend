/// <reference types="jest" />

/**
 * API tests of accounts and sessions against the built app.
 * Needs `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`.
 */

import { ChildProcess, spawn } from 'child_process'
import { createHash, createHmac } from 'crypto'
import { createServer } from 'net'
import { join } from 'path'

import { config } from 'dotenv'
import Redis from 'ioredis'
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
  body: Partial<Tokens> & { token?: string; error?: string; errors?: Record<string, string[]> }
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

/** An access token signed as the API signs them, for claims the API would not issue now. */
const signToken = (payload: Record<string, unknown>): string => {
  const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url')
  const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part(payload)}`
  const signature = createHmac('sha256', process.env.AUTH_SECRET!).update(body).digest('base64url')

  return `${body}.${signature}`
}

const claims = (token: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())

const INVALID_CODE = { code: ['The code is wrong or no longer valid'] }

describe('Accounts and sessions', () => {
  let app: App
  let db: Client
  let redis: Redis

  beforeAll(async () => {
    db = new Client({ connectionString: process.env.DATABASE_URL })
    await db.connect()
    redis = new Redis(process.env.REDIS_URL!)
    app = await startApp()
  }, 30_000)

  afterAll(async () => {
    app?.stop()
    await db.query('DELETE FROM users WHERE email LIKE $1', [`%-${RUN_ID}@example.com`])
    await db.end()
    await redis.quit()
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

  const userId = async (email: string): Promise<string> =>
    (await db.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id

  const confirmed = async (name: string): Promise<Tokens & { email: string }> => {
    const { email, accessToken } = await signUp(name)
    const { body } = await post(
      app,
      'verify-email',
      { code: await latestCode(email) },
      {
        token: accessToken,
      },
    )

    return { email, ...(body as Tokens) }
  }

  const signIn = (email: string, password = PASSWORD): Promise<ApiResult> =>
    post(app, 'sign-in', { email, password })

  const renew = (refreshToken: string): Promise<ApiResult> => post(app, 'refresh', { refreshToken })

  const pauseKey = (email: string): string =>
    `sign-in:tries:${createHash('sha256').update(email).digest('hex')}`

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
      // A code that could not be sent is not counted against the daily limit (D-2)
      const id = await userId(email)
      expect(await redis.zcard(`email-codes:${id}`)).toBe(0)

      // Sign-in of an unconfirmed account works without the mail (D-1)
      expect((await post(offline, 'sign-in', { email, password: PASSWORD })).status).toBe(200)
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

  it('signs a confirmed person in, whatever the case of the email (REQ-11)', async () => {
    const { email } = await confirmed('returning')
    const { status, body } = await signIn(email.toUpperCase())

    expect(status).toBe(200)
    expect(claims(body.accessToken!)).toMatchObject({ email, confirmed: true })
    expect((await renew(body.refreshToken!)).status).toBe(200)
  })

  it('answers a wrong password and an unknown email the same way (REQ-12)', async () => {
    const { email } = await confirmed('wrong-password')
    const wrong = await signIn(email, 'Wr0ngPassword')
    const unknown = await signIn(newEmail('nobody'))

    for (const answer of [wrong, unknown]) {
      expect(answer.status).toBe(401)
      expect(answer.body.error).toBe('Wrong email or password')
    }
  })

  it('pauses sign-in after 5 wrong passwords, for 15 minutes (REQ-13)', async () => {
    const { email } = await confirmed('paused')
    const unknown = newEmail('paused-nobody')

    for (const address of [email, unknown]) {
      for (let attempt = 0; attempt < 5; attempt++) {
        expect((await signIn(address, 'Wr0ngPassword')).status).toBe(401)
      }
      const refused = await signIn(address.toUpperCase())
      expect(refused.status).toBe(429)
      expect(refused.body.error).toBe('Too many wrong passwords. Try again in 15 minutes')
    }

    const left = await redis.pttl(pauseKey(email))
    expect(left).toBeGreaterThan(14 * 60 * 1000)
    // A refused try does not extend the pause
    await redis.pexpire(pauseKey(email), 5000)
    expect((await signIn(email)).status).toBe(429)
    expect(await redis.pttl(pauseKey(email))).toBeLessThanOrEqual(5000)

    await redis.pexpire(pauseKey(email), 50)
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect((await signIn(email)).status).toBe(200)
  })

  it('counts wrong passwords again after a right one (REQ-13)', async () => {
    const { email } = await confirmed('recounted')

    for (let round = 0; round < 2; round++) {
      for (let attempt = 0; attempt < 4; attempt++) {
        await signIn(email, 'Wr0ngPassword')
      }
      expect((await signIn(email)).status).toBe(200)
    }
  }, 30_000)

  it('gives a new access token once the old one has expired (REQ-14)', async () => {
    const session = await confirmed('renewed')
    const { id, email, sid } = claims(session.accessToken) as Record<string, string>
    const expired = signToken({ id, email, sid, exp: Math.floor(Date.now() / 1000) - 60 })
    expect(
      (await post(app, 'resend-verification-code', undefined, { token: expired })).status,
    ).toBe(401)

    const renewed = await renew(session.refreshToken)

    expect(renewed.status).toBe(200)
    expect(renewed.body.refreshToken).toBe(session.refreshToken)
    expect(claims(renewed.body.accessToken!)).toMatchObject({ sid, confirmed: true })
    expect(
      (
        await post(app, 'resend-verification-code', undefined, {
          token: renewed.body.accessToken,
        })
      ).status,
    ).toBe(204)
  })

  it('requires a new sign-in after 30 days without activity (REQ-15)', async () => {
    const { email, refreshToken } = await confirmed('idle')
    const idleFor = async (days: number): Promise<unknown> =>
      db.query(
        `UPDATE sessions SET "lastUsedAt" = now() AT TIME ZONE 'utc' - make_interval(days => $2)
         WHERE "userId" = $1`,
        [await userId(email), days],
      )

    // Renewal is activity: two idle stretches of 29 days do not add up
    for (let stretch = 0; stretch < 2; stretch++) {
      await idleFor(29)
      expect((await renew(refreshToken)).status).toBe(200)
    }

    await idleFor(31)
    expect((await renew(refreshToken)).status).toBe(401)
    expect((await renew(refreshToken)).status).toBe(401)
  })

  it('ends the session on sign-out, and only that one (REQ-16)', async () => {
    const { email, refreshToken } = await confirmed('leaving')
    const other = (await signIn(email)).body.refreshToken!

    expect((await post(app, 'sign-out', { refreshToken })).status).toBe(204)
    expect((await renew(refreshToken)).status).toBe(401)
    expect((await post(app, 'sign-out', { refreshToken })).status).toBe(204)
    expect((await renew(other)).status).toBe(200)
  })

  it('emails a new code when an unconfirmed person signs in (D-1)', async () => {
    const { email } = await signUp('unconfirmed')
    await ageCode(email, 61)

    const { status, body } = await post(
      app,
      'sign-in',
      { email, password: PASSWORD },
      {
        language: 'en',
      },
    )

    expect(status).toBe(200)
    expect(claims(body.accessToken!)).toMatchObject({ confirmed: false })
    expect(await mailsTo(email)).toHaveLength(2)
    expect((await mailsTo(email))[0].subject).toBe('Your Finora confirmation code')
  })

  it('sends no more than 10 codes a day (D-2)', async () => {
    const { email, accessToken } = await signUp('greedy')
    const resend = async (): Promise<ApiResult> => {
      await ageCode(email, 61)
      return post(app, 'resend-verification-code', undefined, { token: accessToken })
    }

    for (let code = 2; code <= 10; code++) {
      expect((await resend()).status).toBe(204)
    }

    const refused = await resend()
    expect(refused.status).toBe(429)
    expect(refused.body.error).toBe('Too many codes today. Try again tomorrow')
    await ageCode(email, 61)
    expect((await signIn(email)).status).toBe(200)
    expect(await mailsTo(email)).toHaveLength(10)
  }, 30_000)

  it('keeps sign-in passwords and session tokens out of the logs (INV-1)', async () => {
    const { email, refreshToken } = await confirmed('quiet')
    const signedIn = await signIn(email)
    await signIn(email, 'Wr0ngPassword')
    const renewed = await renew(refreshToken)
    await post(app, 'sign-out', { refreshToken })
    await renew(refreshToken)
    await new Promise((resolve) => setTimeout(resolve, 500))

    const logs = app.logs()
    expect(logs).not.toContain(PASSWORD)
    expect(logs).not.toContain('Wr0ngPassword')
    for (const token of [
      refreshToken,
      signedIn.body.refreshToken!,
      signedIn.body.accessToken!,
      renewed.body.accessToken!,
    ]) {
      expect(logs).not.toContain(token)
    }
  })

  describe('Password recovery', () => {
    const NEW_PASSWORD = 'An0therSecretPass'
    const RECOVERY_SUBJECT = 'Відновлення пароля Finora'

    const forgot = (email: string, language?: string): Promise<ApiResult> =>
      post(app, 'forgot-password', { email }, { language })

    const verifyCode = (email: string, code: string): Promise<ApiResult> =>
      post(app, 'forgot-password/verify', { email, code })

    const reset = (email: string, token: string, password = NEW_PASSWORD): Promise<ApiResult> =>
      post(app, 'reset-password', {
        email,
        token,
        newPassword: password,
        confirmPassword: password,
      })

    const pause = (ms: number): Promise<unknown> =>
      new Promise((resolve) => setTimeout(resolve, ms))

    const recoveryMails = async (email: string): Promise<Mail[]> =>
      (await mailsTo(email)).filter((mail) => /пароля|password/.test(mail.subject))

    /** The request answers before the email is sent, so wait for it. */
    const recoveryCode = async (email: string, count = 1): Promise<string> => {
      for (let attempt = 0; attempt < 50; attempt++) {
        const mails = await recoveryMails(email)
        if (mails.length >= count) return mails[0].code
        await pause(100)
      }
      throw new Error(`No recovery email number ${count} for ${email}`)
    }

    const resetToken = async (email: string): Promise<string> => {
      await forgot(email)
      const { status, body } = await verifyCode(email, await recoveryCode(email))
      expect(status).toBe(200)

      return body.token!
    }

    const sessionsOf = async (email: string): Promise<number> =>
      (await db.query('SELECT 1 FROM sessions WHERE "userId" = $1', [await userId(email)]))
        .rowCount!

    it('answers the same for a registered and an unknown email (REQ-17, REQ-18)', async () => {
      const { email } = await confirmed('forgetful')
      const unknown = newEmail('forgetful-nobody')

      const answers = [await forgot(email.toUpperCase()), await forgot(unknown)]

      for (const answer of answers) {
        expect(answer).toEqual({ status: 204, body: {} })
      }
      expect(await recoveryCode(email)).toMatch(/^\d{6}$/)
      expect((await recoveryMails(email))[0].subject).toBe(RECOVERY_SUBJECT)
      expect(await mailsTo(unknown)).toHaveLength(0)
    })

    it('writes the recovery email in the language of the screen (INV-2)', async () => {
      const { email } = await confirmed('recovery-english')
      await forgot(email, 'en')
      await recoveryCode(email)

      expect((await recoveryMails(email))[0].subject).toBe('Reset your Finora password')
    })

    it('replaces the password, and the old one fails (REQ-19)', async () => {
      const { email } = await confirmed('replacing')
      const token = await resetToken(email)

      expect(await reset(email.toUpperCase(), token)).toEqual({ status: 204, body: {} })

      expect((await signIn(email)).status).toBe(401)
      expect((await signIn(email, NEW_PASSWORD)).status).toBe(200)
    })

    it('keeps the reset for a corrected password, and allows it once (REQ-19)', async () => {
      const { email } = await confirmed('correcting')
      const token = await resetToken(email)

      const weak = await reset(email, token, 'weak')
      expect(weak.status).toBe(422)
      expect(weak.body.errors).toHaveProperty('newPassword')

      expect((await reset(email, token)).status).toBe(204)

      const again = await reset(email, token, 'Th1rdSecretPass')
      expect(again.status).toBe(422)
      expect(again.body.error).toBe('This password reset has expired. Request a new code')
      expect((await signIn(email, NEW_PASSWORD)).status).toBe(200)
    })

    it('refuses a reset for another email, or older than 15 minutes (REQ-19)', async () => {
      const { email } = await confirmed('stale')
      const other = await confirmed('stale-other')
      const token = await resetToken(email)
      const key = `password-reset:${await userId(email)}`

      expect((await reset(other.email, token)).status).toBe(422)
      expect((await reset(newEmail('stale-nobody'), token)).status).toBe(422)
      const left = await redis.ttl(key)
      expect(left).toBeGreaterThan(14 * 60)
      expect(left).toBeLessThanOrEqual(15 * 60)
      // The token itself is not stored
      expect(await redis.get(key)).not.toBe(token)

      await redis.pexpire(key, 50)
      await pause(150)
      expect((await reset(email, token)).status).toBe(422)
      expect((await signIn(email)).status).toBe(200)
    })

    it('ends every session of the account, and no other (REQ-20)', async () => {
      const { email, refreshToken } = await confirmed('many-devices')
      const second = (await signIn(email)).body.refreshToken!
      const bystander = await confirmed('bystander')

      await reset(email, await resetToken(email))

      expect((await renew(refreshToken)).status).toBe(401)
      expect((await renew(second)).status).toBe(401)
      expect(await sessionsOf(email)).toBe(0)
      expect((await renew(bystander.refreshToken)).status).toBe(200)
    })

    it('leaves no session to a sign-in that runs beside the reset (REQ-20)', async () => {
      const { email } = await confirmed('overlapping')
      const writer = new Client({ connectionString: process.env.DATABASE_URL })
      await writer.connect()

      try {
        // A reset that has written the new password and not committed yet
        await writer.query('BEGIN')
        await writer.query(`UPDATE users SET "passwordHash" = 'replaced' WHERE email = $1`, [email])

        let answered = false
        const signingIn = signIn(email).finally(() => (answered = true))
        await pause(1500)
        expect(answered).toBe(false)
        await writer.query('COMMIT')

        expect((await signingIn).status).toBe(401)
        // Only the session of the sign-up
        expect(await sessionsOf(email)).toBe(1)
      } finally {
        await writer.end()
      }
    })

    it('confirms an unconfirmed email, and ends the session that registered it (REQ-19)', async () => {
      const { email, accessToken, refreshToken } = await signUp('claimed')
      const verificationCode = await latestCode(email)

      await reset(email, await resetToken(email))

      expect((await renew(refreshToken)).status).toBe(401)
      expect(
        (await post(app, 'verify-email', { code: verificationCode }, { token: accessToken }))
          .status,
      ).toBe(422)
      const signedIn = await signIn(email, NEW_PASSWORD)
      expect(claims(signedIn.body.accessToken!)).toMatchObject({ confirmed: true })
    })

    it('lifts the pause of sign-in (REQ-19)', async () => {
      const { email } = await confirmed('locked-out')
      for (let attempt = 0; attempt < 5; attempt++) {
        await signIn(email, 'Wr0ngPassword')
      }
      expect((await signIn(email)).status).toBe(429)

      await reset(email, await resetToken(email))

      expect((await signIn(email, NEW_PASSWORD)).status).toBe(200)
    })

    it('rejects an old or replaced recovery code (REQ-07, REQ-08)', async () => {
      const { email } = await confirmed('late')
      await forgot(email)
      const first = await recoveryCode(email)
      await ageCode(email, 15 * 60 + 1)
      expect((await verifyCode(email, first)).body.errors).toEqual(INVALID_CODE)

      await forgot(email)
      const second = await recoveryCode(email, 2)
      // The two random codes can be equal; then there is nothing to reject
      if (first !== second) {
        expect((await verifyCode(email, first)).body.errors).toEqual(INVALID_CODE)
      }
      expect((await verifyCode(email, second)).status).toBe(200)
      // A code works once
      expect((await verifyCode(email, second)).body.errors).toEqual(INVALID_CODE)
    })

    it('sends no second recovery code within 60 seconds (REQ-09)', async () => {
      const { email } = await confirmed('impatient')
      await forgot(email)
      await recoveryCode(email)

      expect((await forgot(email)).status).toBe(204)
      await pause(500)

      expect(await recoveryMails(email)).toHaveLength(1)
    })

    it('voids the recovery code after 5 wrong values (REQ-10)', async () => {
      const { email } = await confirmed('guessed')
      await forgot(email)
      const code = await recoveryCode(email)

      for (let attempt = 0; attempt < 5; attempt++) {
        expect((await verifyCode(email, wrongCode(code))).body.errors).toEqual(INVALID_CODE)
      }
      expect((await verifyCode(email, code)).body.errors).toEqual(INVALID_CODE)
      // An unknown email is answered as a wrong code is
      const unknown = await verifyCode(newEmail('guessed-nobody'), code)
      expect(unknown.status).toBe(422)
      expect(unknown.body.errors).toEqual(INVALID_CODE)
    })

    it('counts recovery codes in the daily limit, without saying so (D-2)', async () => {
      const { email } = await confirmed('spent')
      const id = await userId(email)
      const now = Date.now()
      for (let code = 0; code < 9; code++) {
        await redis.zadd(`email-codes:${id}`, now, `earlier-${code}`)
      }

      expect((await forgot(email)).status).toBe(204)
      await pause(500)

      expect(await recoveryMails(email)).toHaveLength(0)
    })

    it('answers the same when the email cannot be sent, and voids that code', async () => {
      const { email } = await confirmed('unreachable')
      const offline = await startApp({ SMTP_PORT: String(await freePort()) })

      try {
        expect(await post(offline, 'forgot-password', { email })).toEqual({ status: 204, body: {} })
        await pause(1000)

        const { rows } = await db.query(
          `SELECT attempts FROM email_codes WHERE purpose = 'PASSWORD_RECOVERY'
           AND "userId" = (SELECT id FROM users WHERE email = $1)`,
          [email],
        )
        expect(rows[0].attempts).toBe(5)
        // Nothing left, so there is no pace to wait for
        await forgot(email)
        expect(await recoveryCode(email)).toMatch(/^\d{6}$/)
      } finally {
        offline.stop()
      }
    }, 30_000)

    it('keeps passwords, codes and reset tokens out of the logs (INV-1)', async () => {
      const { email } = await confirmed('discreet')
      await forgot(email)
      const code = await recoveryCode(email)
      await verifyCode(email, wrongCode(code))
      const { body } = await verifyCode(email, code)
      const token = body.token!
      // Rejected requests are logged too
      await reset(email, token, 'N0tStrong')
      await post(app, 'reset-password', {
        email,
        token,
        newPassword: NEW_PASSWORD,
        confirmPassword: 'Mism4tchedPass',
      })
      await reset(email, token)
      await reset(email, token)
      await pause(500)

      const logs = app.logs()
      for (const secret of [NEW_PASSWORD, 'N0tStrong', 'Mism4tchedPass', token]) {
        expect(logs).not.toContain(secret)
      }
      expect(logs).not.toMatch(new RegExp(`(?<![0-9a-f])${code}(?![0-9a-f])`))
    })
  })
})
