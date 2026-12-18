/// <reference types="jest" />

/**
 * API tests of sending the codes through Brevo, against the built app with a fake Brevo on this machine.
 * Needs `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`.
 */

import { spawnSync } from 'child_process'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { type AddressInfo } from 'net'
import { join } from 'path'

import { config } from 'dotenv'
import { Client } from 'pg'

import { type App, newEmail, post, RUN_ID, signUpBody, startApp } from './helpers'

config({ quiet: true })

const API_KEY = 'xkeysib-test-key-0123456789'
const SENDER = 'Finora <sender@example.com>'
const RESEND_FAILED = 'Email could not be sent. Please try again later'

interface BrevoRequest {
  key: string | undefined
  body: {
    sender: { email: string; name?: string }
    to: { email: string }[]
    subject: string
    textContent: string
  }
}

describe('Codes through Brevo', () => {
  const requests: BrevoRequest[] = []
  let reply: (response: ServerResponse) => void
  let fake: Server
  let app: App
  let db: Client

  const accept = (response: ServerResponse): void => {
    response.statusCode = 201
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify({ messageId: '<test@brevo>' }))
  }

  const startBrevo = async (): Promise<string> => {
    fake = createServer((request: IncomingMessage, response: ServerResponse) => {
      let raw = ''
      request.on('data', (chunk) => (raw += chunk))
      request.on('end', () => {
        if (request.method === 'POST' && request.url === '/v3/smtp/email') {
          requests.push({ key: request.headers['api-key'] as string, body: JSON.parse(raw) })
        }
        reply(response)
      })
    })
    await new Promise<void>((resolve) => fake.listen(0, resolve))

    return `http://localhost:${(fake.address() as AddressInfo).port}`
  }

  beforeAll(async () => {
    reply = accept
    const url = await startBrevo()
    db = new Client({ connectionString: process.env.DATABASE_URL })
    await db.connect()
    app = await startApp({
      MAIL_PROVIDER: 'brevo',
      BREVO_API_KEY: API_KEY,
      BREVO_API_URL: url,
      MAIL_FROM: SENDER,
    })
  }, 30_000)

  afterAll(async () => {
    app?.stop()
    fake?.close()
    await db.query('DELETE FROM users WHERE email LIKE $1', [`%-${RUN_ID}@example.com`])
    await db.end()
  })

  beforeEach(() => {
    requests.length = 0
    reply = accept
  })

  const lastRequest = (): BrevoRequest => requests[requests.length - 1]
  const codeIn = (request: BrevoRequest): string =>
    /\b\d{6}\b/.exec(request.body.textContent)?.[0] ?? ''

  it('sends the confirmation code in Ukrainian and the code confirms the account (MAIL-1)', async () => {
    const email = newEmail('brevo-uk')
    const signedUp = await post(app, 'sign-up', signUpBody(email))
    expect(signedUp.status).toBe(201)

    expect(requests).toHaveLength(1)
    expect(lastRequest().key).toBe(API_KEY)
    expect(lastRequest().body.sender).toEqual({ email: 'sender@example.com', name: 'Finora' })
    expect(lastRequest().body.to).toEqual([{ email }])
    expect(lastRequest().body.subject).toBe('Код підтвердження Finora')

    const confirmed = await post(
      app,
      'verify-email',
      { code: codeIn(lastRequest()) },
      { token: signedUp.body.accessToken },
    )
    expect(confirmed.status).toBeLessThan(300)
  })

  it('sends the confirmation code in English (MAIL-2)', async () => {
    await post(app, 'sign-up', signUpBody(newEmail('brevo-en')), { language: 'en-US,en;q=0.9' })

    expect(lastRequest().body.subject).toBe('Your Finora confirmation code')
  })

  it('sends the password recovery code (MAIL-3)', async () => {
    const email = newEmail('brevo-recovery')
    await post(app, 'sign-up', signUpBody(email))
    requests.length = 0

    expect((await post(app, 'forgot-password', { email }, { language: 'en' })).status).toBe(204)
    // The answer does not wait for the email
    await new Promise((resolve) => setTimeout(resolve, 1000))

    expect(requests).toHaveLength(1)
    expect(lastRequest().body.subject).toBe('Reset your Finora password')
    expect(lastRequest().body.to).toEqual([{ email }])
  })

  describe.each([
    ['a wrong key', 401, '401', 'MAIL-4'],
    ['a sender that is not confirmed', 400, '400', 'MAIL-5'],
    ['a spent daily limit', 429, '429', 'MAIL-6'],
    ['a broken service', 500, '500', 'MAIL-7'],
  ])('when Brevo refuses with %s', (_name, status, logged, id) => {
    it(`reports the failed resend and keeps secrets out of the logs (${id}, MAIL-10)`, async () => {
      const email = newEmail(`brevo-${status}`)

      // Brevo's answer quotes the recipient, like a real one may
      reply = (response): void => {
        response.statusCode = status
        response.end(JSON.stringify({ message: `Cannot send to ${email}` }))
      }

      // The sign-up keeps the account when the email fails, and nothing was sent, so no pace to wait for
      const signedUp = await post(app, 'sign-up', signUpBody(email))
      expect(signedUp.status).toBe(201)

      const resent = await post(app, 'resend-verification-code', undefined, {
        token: signedUp.body.accessToken,
      })
      expect(resent.status).toBe(503)
      expect(resent.body.error).toBe(RESEND_FAILED)
      expect(requests).toHaveLength(2)

      const logs = app.logs()
      expect(logs).toContain('Could not send the code email')
      expect(logs).toContain(`"code":"${logged}"`)
      expect(logs).not.toContain(API_KEY)
      expect(logs).not.toContain(email)
      expect(logs).not.toContain(codeIn(requests[1]))

      // A code that never left is not left valid
      const { rows } = await db.query(
        `SELECT attempts FROM email_codes
         WHERE "userId" = (SELECT id FROM users WHERE email = $1)`,
        [email],
      )
      expect(rows[0].attempts).toBe(5)
    })
  })

  it('gives up on a service that does not answer within 10 seconds (MAIL-7)', async () => {
    reply = (): void => {
      // Never answers
    }

    const signedUp = await post(app, 'sign-up', signUpBody(newEmail('brevo-silent')))

    const started = Date.now()
    const resent = await post(app, 'resend-verification-code', undefined, {
      token: signedUp.body.accessToken,
    })

    expect(resent.status).toBe(503)
    expect(Date.now() - started).toBeLessThan(13_000)
    expect(app.logs()).toContain('"code":"ETIMEDOUT"')
  }, 30_000)

  it('reports a failed resend when Brevo cannot be reached (MAIL-7)', async () => {
    const closed = createServer()
    await new Promise<void>((resolve) => closed.listen(0, resolve))
    const url = `http://localhost:${(closed.address() as AddressInfo).port}`
    await new Promise((resolve) => closed.close(resolve))
    const offline = await startApp({
      MAIL_PROVIDER: 'brevo',
      BREVO_API_KEY: API_KEY,
      BREVO_API_URL: url,
    })

    try {
      const signedUp = await post(offline, 'sign-up', signUpBody(newEmail('brevo-offline')))
      const resent = await post(offline, 'resend-verification-code', undefined, {
        token: signedUp.body.accessToken,
      })

      expect(resent.status).toBe(503)
      expect(offline.logs()).toContain('"code":"ECONNREFUSED"')
    } finally {
      offline.stop()
    }
  }, 30_000)

  it('does not start with Brevo and no key (MAIL-8)', () => {
    const { status, stderr, stdout } = spawnSync('node', [join(__dirname, '../dist/main.js')], {
      env: { ...process.env, MAIL_PROVIDER: 'brevo', BREVO_API_KEY: '', HTTP_PORT: '0' },
      encoding: 'utf8',
      timeout: 15_000,
    })

    expect(status).not.toBe(0)
    expect(`${stderr}${stdout}`).toContain('BREVO_API_KEY')
  })
})
