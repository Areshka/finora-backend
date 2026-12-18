/// <reference types="jest" />

/**
 * API tests of Google sign-in against the built app, with a fake Google on this machine.
 * Needs `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`.
 */

import { createHash, generateKeyPairSync, type KeyObject, sign } from 'crypto'
import { createServer, type Server } from 'http'
import { type AddressInfo } from 'net'

import { config } from 'dotenv'
import Redis from 'ioredis'
import { Client } from 'pg'

import {
  type ApiResult,
  type App,
  claims,
  latestCode,
  mailsTo,
  newEmail,
  PASSWORD,
  post,
  RUN_ID,
  signUpBody,
  startApp,
  type Tokens,
} from './helpers'

config({ quiet: true })

const CLIENT_ID = 'finora-tests.apps.googleusercontent.com'
const EXPIRED_SIGN_UP = 'This sign-up has expired. Continue with Google again'
const REFUSED = 'Google sign-in failed. Try again'

interface GoogleResult extends ApiResult {
  body: ApiResult['body'] & { tokens?: Tokens; signUp?: { ticket: string; email: string } }
}

describe('Google sign-in', () => {
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const foreign = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const sent: string[] = []
  let google: Server
  let issuer: string
  let app: App
  let db: Client
  let redis: Redis

  beforeAll(async () => {
    google = createServer((request, response) => {
      const body =
        request.url === '/.well-known/openid-configuration'
          ? { issuer, jwks_uri: `${issuer}/jwks` }
          : { keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256' }] }
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify(body))
    })
    await new Promise<void>((resolve) => google.listen(0, resolve))
    issuer = `http://localhost:${(google.address() as AddressInfo).port}`

    db = new Client({ connectionString: process.env.DATABASE_URL })
    await db.connect()
    redis = new Redis(process.env.REDIS_URL!)
    app = await startApp({ GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_ISSUER: issuer })
  }, 30_000)

  afterAll(async () => {
    app?.stop()
    google?.close()
    await db.query('DELETE FROM users WHERE email LIKE $1', [`%-${RUN_ID}@example.com`])
    await db.end()
    await redis.quit()
  })

  /** An ID token as Google would sign it, with claims or the key replaced. */
  const idToken = (
    email: string,
    overrides: Record<string, unknown> = {},
    key: KeyObject = keys.privateKey,
  ): string => {
    const now = Math.floor(Date.now() / 1000)
    const part = (value: unknown): string =>
      Buffer.from(JSON.stringify(value)).toString('base64url')
    const data = `${part({ alg: 'RS256', typ: 'JWT', kid: 'test' })}.${part({
      iss: issuer,
      aud: CLIENT_ID,
      sub: email,
      email,
      email_verified: true,
      iat: now,
      exp: now + 3600,
      ...overrides,
    })}`
    const token = `${data}.${sign('RSA-SHA256', Buffer.from(data), key).toString('base64url')}`
    sent.push(token)

    return token
  }

  const withGoogle = async (email: string): Promise<GoogleResult> =>
    (await post(app, 'google', { idToken: idToken(email) })) as GoogleResult

  const acceptTerms = (ticket: string, terms: unknown = true): Promise<ApiResult> =>
    post(app, 'google/sign-up', { ticket, terms })

  const ticketFor = async (email: string): Promise<string> => {
    const { status, body } = await withGoogle(email)
    expect(status).toBe(200)
    sent.push(body.signUp!.ticket)

    return body.signUp!.ticket
  }

  const profile = async (accessToken: string): Promise<Record<string, unknown>> => {
    const response = await fetch(`${app.url}/api/v1/users/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })

    return ((await response.json()) as { data: Record<string, unknown> }).data
  }

  const accounts = async (email: string): Promise<Record<string, unknown>[]> =>
    (await db.query('SELECT * FROM users WHERE email = $1', [email])).rows

  const signIn = (email: string): Promise<ApiResult> =>
    post(app, 'sign-in', { email, password: PASSWORD })

  const renew = (refreshToken: string): Promise<ApiResult> => post(app, 'refresh', { refreshToken })

  const signUp = async (name: string): Promise<Tokens & { email: string }> => {
    const email = newEmail(name)
    const { status, body } = await post(app, 'sign-up', {
      ...signUpBody(email),
      phoneNumber: '+380501112233',
    })
    expect(status).toBe(201)

    return { email, ...(body as Tokens) }
  }

  const confirmed = async (name: string): Promise<Tokens & { email: string }> => {
    const { email, accessToken } = await signUp(name)
    const { body } = await post(
      app,
      'verify-email',
      { code: await latestCode(email) },
      { token: accessToken },
    )

    return { email, ...(body as Tokens) }
  }

  it('opens a confirmed account, keeping its password and sessions (REQ-22)', async () => {
    const { email, refreshToken } = await confirmed('google-known')

    const { status, body } = await withGoogle(email.toUpperCase())

    expect(status).toBe(200)
    expect(body.signUp).toBeUndefined()
    expect(claims(body.tokens!.accessToken)).toMatchObject({ email, confirmed: true })
    expect(await accounts(email)).toHaveLength(1)
    expect((await accounts(email))[0].phoneNumber).toBe('+380501112233')
    expect((await signIn(email)).status).toBe(200)
    expect((await renew(refreshToken)).status).toBe(200)
    expect((await renew(body.tokens!.refreshToken)).status).toBe(200)
  })

  it('takes an unconfirmed account away from whoever registered it (REQ-23, REQ-24)', async () => {
    const { email, accessToken, refreshToken } = await signUp('google-claimed')
    const code = await latestCode(email)

    const { status, body } = await withGoogle(email)

    expect(status).toBe(200)
    expect(claims(body.tokens!.accessToken)).toMatchObject({ confirmed: true })
    const [user] = await accounts(email)
    expect(user).toMatchObject({ passwordHash: null, phoneNumber: null })
    expect(user.emailConfirmedAt).not.toBeNull()

    expect((await signIn(email)).body.error).toBe('Wrong email or password')
    expect((await renew(refreshToken)).status).toBe(401)
    // The access token lives on for minutes, and can do nothing with the old code
    expect((await post(app, 'verify-email', { code }, { token: accessToken })).status).toBe(422)
    expect((await renew(body.tokens!.refreshToken)).status).toBe(200)
  })

  it('leaves no session to a password sign-in that runs beside the takeover (REQ-23)', async () => {
    const { email } = await signUp('google-racing')
    const writer = new Client({ connectionString: process.env.DATABASE_URL })
    await writer.connect()

    try {
      // A takeover that has written the account and not committed yet
      await writer.query('BEGIN')
      await writer.query('UPDATE users SET "passwordHash" = NULL WHERE email = $1', [email])

      let answered = false
      const signingIn = signIn(email).finally(() => (answered = true))
      await new Promise((resolve) => setTimeout(resolve, 1500))
      expect(answered).toBe(false)
      await writer.query('COMMIT')

      expect((await signingIn).status).toBe(401)
    } finally {
      await writer.end()
    }
  })

  it('creates the account only when the terms are accepted (REQ-25, REQ-26)', async () => {
    const email = newEmail('google-new')

    const { body } = await withGoogle(email.toUpperCase())

    expect(body.tokens).toBeUndefined()
    expect(body.signUp!.email).toBe(email)
    expect(await accounts(email)).toHaveLength(0)
    const { ticket } = body.signUp!
    const lifetime = await redis.ttl(
      `google-sign-up:${createHash('sha256').update(ticket).digest('hex')}`,
    )
    expect(lifetime).toBeGreaterThan(14 * 60)
    expect(lifetime).toBeLessThanOrEqual(15 * 60)

    sent.push(ticket)
    const refused = await acceptTerms(ticket, false)
    expect(refused.status).toBe(422)
    expect(refused.body.errors).toHaveProperty('terms')
    expect(await accounts(email)).toHaveLength(0)

    const created = await acceptTerms(ticket)
    expect(created.status).toBe(201)
    expect(claims(created.body.accessToken!)).toMatchObject({ email, confirmed: true })
    const [user] = await accounts(email)
    expect(user.passwordHash).toBeNull()
    expect(user.termsAcceptedAt).not.toBeNull()
    expect(await mailsTo(email)).toHaveLength(0)
    expect((await signIn(email)).status).toBe(401)

    const again = await acceptTerms(ticket)
    expect(again.status).toBe(422)
    expect(again.body.error).toBe(EXPIRED_SIGN_UP)

    // The next time Google opens the account without asking again
    expect((await withGoogle(email)).body.tokens).toBeDefined()
    expect(await accounts(email)).toHaveLength(1)
  })

  it('marks the account as made with Google and keeps the names of the token', async () => {
    const email = newEmail('google-named')
    const { body } = (await post(app, 'google', {
      idToken: idToken(email, { given_name: '  Олег ', family_name: 'Москаленко' }),
    })) as GoogleResult
    sent.push(body.signUp!.ticket)

    const created = await acceptTerms(body.signUp!.ticket)

    expect(created.status).toBe(201)
    expect(await profile(created.body.accessToken!)).toMatchObject({
      createdWithGoogle: true,
      firstName: 'Олег',
      lastName: 'Москаленко',
      hasPassword: false,
    })
  })

  it('leaves the names empty when Google gives none, and cuts long ones to 100', async () => {
    const bare = newEmail('google-nameless')
    const bareTicket = (await post(app, 'google', { idToken: idToken(bare) })) as GoogleResult
    sent.push(bareTicket.body.signUp!.ticket)
    const nameless = await acceptTerms(bareTicket.body.signUp!.ticket)
    expect(await profile(nameless.body.accessToken!)).toMatchObject({
      createdWithGoogle: true,
      firstName: null,
      lastName: null,
    })

    const long = newEmail('google-long')
    const longTicket = (await post(app, 'google', {
      idToken: idToken(long, { given_name: 'a'.repeat(300), family_name: '   ' }),
    })) as GoogleResult
    sent.push(longTicket.body.signUp!.ticket)
    const created = await acceptTerms(longTicket.body.signUp!.ticket)
    expect(await profile(created.body.accessToken!)).toMatchObject({
      firstName: 'a'.repeat(100),
      lastName: null,
    })
  })

  it('never overwrites the names on a later sign-in, nor flags a password account', async () => {
    const email = newEmail('google-kept')
    const { body } = (await post(app, 'google', {
      idToken: idToken(email, { given_name: 'First' }),
    })) as GoogleResult
    sent.push(body.signUp!.ticket)
    await acceptTerms(body.signUp!.ticket)
    await db.query('UPDATE users SET "firstName" = $1 WHERE email = $2', ['Chosen', email])

    const again = await post(app, 'google', {
      idToken: idToken(email, { given_name: 'Changed', family_name: 'Other' }),
    })

    expect(again.status).toBe(200)
    expect(await accounts(email)).toMatchObject([{ firstName: 'Chosen', lastName: null }])

    const password = await confirmed('google-password-account')
    await withGoogle(password.email)
    expect((await accounts(password.email))[0]).toMatchObject({ createdWithGoogle: false })
  })

  it('refuses an unknown or expired ticket (REQ-25)', async () => {
    const email = newEmail('google-slow')
    const ticket = await ticketFor(email)
    for (const key of await redis.keys('google-sign-up:*')) {
      if (((await redis.get(key)) ?? '').includes(email)) await redis.pexpire(key, 1)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))

    for (const value of [ticket, 'made-up']) {
      expect((await acceptTerms(value)).body.error).toBe(EXPIRED_SIGN_UP)
    }
    expect(await accounts(email)).toHaveLength(0)
  })

  it('applies the same rules to an email registered in the meantime (REQ-25, REQ-23)', async () => {
    const name = 'google-overtaken'
    const ticket = await ticketFor(newEmail(name))
    const squatter = await signUp(name)

    const created = await acceptTerms(ticket)

    expect(created.status).toBe(201)
    expect(await accounts(squatter.email)).toHaveLength(1)
    expect((await signIn(squatter.email)).status).toBe(401)
    expect((await renew(squatter.refreshToken)).status).toBe(401)
  })

  it('lets a Google account set a password through recovery (REQ-27)', async () => {
    const email = newEmail('google-password')
    await acceptTerms(await ticketFor(email))

    await post(app, 'forgot-password', { email })
    // The request answers before the email is sent
    for (let attempt = 0; (await mailsTo(email)).length === 0 && attempt < 50; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const { body } = await post(app, 'forgot-password/verify', {
      email,
      code: await latestCode(email),
    })
    const reset = await post(app, 'reset-password', {
      email,
      token: body.token,
      newPassword: PASSWORD,
      confirmPassword: PASSWORD,
    })

    expect(reset.status).toBe(204)
    expect((await signIn(email)).status).toBe(200)
    expect((await withGoogle(email)).body.tokens).toBeDefined()
  })

  it('signs nobody in for an unverified email, and changes nothing (REQ-28)', async () => {
    const { email, refreshToken } = await signUp('google-unverified')
    const unknown = newEmail('google-unverified-new')

    for (const address of [email, unknown]) {
      for (const email_verified of [false, 'true', undefined]) {
        const { status, body } = await post(app, 'google', {
          idToken: idToken(address, { email_verified }),
        })
        expect({ status, error: body.error }).toEqual({ status: 401, error: REFUSED })
      }
    }
    const [user] = await accounts(email)
    expect(user.emailConfirmedAt).toBeNull()
    expect(user.passwordHash).not.toBeNull()
    expect(await accounts(unknown)).toHaveLength(0)
    expect((await renew(refreshToken)).status).toBe(200)
  })

  it('refuses a forged, foreign or old token (REQ-28)', async () => {
    const { email } = await confirmed('google-forged')
    const past = Math.floor(Date.now() / 1000) - 7200
    const valid = idToken(email)
    const tokens = [
      idToken(email, {}, foreign.privateKey),
      idToken(email, { iss: 'https://accounts.google.com' }),
      idToken(email, { aud: 'another-app.apps.googleusercontent.com' }),
      idToken(email, { exp: past }),
      idToken(email, { iat: past }),
      `${Buffer.from('{"alg":"none"}').toString('base64url')}.${valid.split('.')[1]}.`,
      'not-a-token',
    ]

    for (const token of tokens) {
      const { status, body } = await post(app, 'google', { idToken: token })
      expect({ status, error: body.error }).toEqual({ status: 401, error: REFUSED })
    }
  })

  it('accepts a token from a clock a little ahead', async () => {
    const soon = Math.floor(Date.now() / 1000) + 30
    const { status } = await post(app, 'google', {
      idToken: idToken(newEmail('google-skewed'), { iat: soon }),
    })

    expect(status).toBe(200)
  })

  it('is off without a client ID', async () => {
    const off = await startApp({ GOOGLE_CLIENT_ID: '' })

    try {
      expect((await post(off, 'google', { idToken: 'any' })).status).toBe(503)
      expect((await post(off, 'google/sign-up', { ticket: 'any', terms: true })).status).toBe(503)
    } finally {
      off.stop()
    }
  }, 30_000)

  it('does not start with an issuer that is neither Google nor this machine', async () => {
    await expect(startApp({ GOOGLE_ISSUER: 'https://evil.example.com' })).rejects.toThrow(
      'did not start',
    )
  }, 30_000)

  // Last: it reads the logs of everything above
  it('keeps ID tokens and tickets out of the logs (INV-1)', () => {
    const logs = app.logs()

    expect(logs).toContain('/api/v1/auth/google')
    expect(sent.length).toBeGreaterThan(10)
    for (const secret of sent) {
      expect(logs).not.toContain(secret)
    }
  })
})
