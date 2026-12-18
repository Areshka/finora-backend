/// <reference types="jest" />

/**
 * API tests of the profile, password change and account deletion against the built app.
 * Needs `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`.
 */

import { createHash } from 'crypto'

import { config } from 'dotenv'
import Redis from 'ioredis'
import { Client } from 'pg'

import {
  type App,
  type Tokens,
  PASSWORD,
  RUN_ID,
  freePort,
  latestCode,
  newEmail,
  post,
  signUpBody,
  startApp,
} from './helpers'
import { type FixtureRow, statement } from './statement-fixture'

config({ quiet: true })

const NEW_PASSWORD = 'An0therSecretPass'

interface Profile {
  id: string
  email: string
  firstName: string | null
  lastName: string | null
  phoneNumber: string | null
  avatar: string | null
  hasPassword: boolean
  createdWithGoogle: boolean
}

interface Result {
  status: number
  body: {
    data?: Profile
    success?: boolean
    error?: string
    errors?: Record<string, string[]>
    operations?: unknown[]
  }
}

const SHOP: FixtureRow = {
  date: '05.11.2026 12:30:00',
  category: 'Супермаркети та продукти',
  description: 'Vyhadanyi Market',
  amount: '-1234.56',
}

describe('Profile and account', () => {
  let app: App
  let db: Client
  let redis: Redis
  let accounts = 0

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

  const call = async (
    method: string,
    path: string,
    token?: string,
    body?: unknown,
  ): Promise<Result> => {
    const response = await fetch(`${app.url}/api/v1/${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()

    return { status: response.status, body: text ? JSON.parse(text) : {} }
  }

  const me = (token?: string): Promise<Result> => call('GET', 'users/me', token)
  const patch = (token: string | undefined, body: unknown): Promise<Result> =>
    call('PATCH', 'users/me', token, body)
  const changePassword = (token: string | undefined, body: unknown): Promise<Result> =>
    call('PUT', 'users/me/password', token, body)
  const remove = (token: string | undefined, body?: unknown): Promise<Result> =>
    call('DELETE', 'users/me', token, body)

  const passwords = (
    current: string | undefined,
    next = NEW_PASSWORD,
  ): Record<string, unknown> => ({
    ...(current !== undefined && { currentPassword: current }),
    newPassword: next,
    confirmPassword: next,
  })

  const signUp = async (name: string): Promise<Tokens & { email: string }> => {
    const email = newEmail(`profile-${name}${++accounts}`)
    const { status, body } = await post(app, 'sign-up', signUpBody(email))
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

  const signIn = (email: string, password = PASSWORD): ReturnType<typeof post> =>
    post(app, 'sign-in', { email, password })

  const refresh = (refreshToken: string): ReturnType<typeof post> =>
    post(app, 'refresh', { refreshToken })

  const pauseKey = (email: string): string =>
    `sign-in:tries:${createHash('sha256').update(email).digest('hex')}`

  const count = async (table: string, id: string): Promise<number> =>
    Number(
      (await db.query(`SELECT count(*) FROM ${table} WHERE "userId" = $1`, [id])).rows[0].count,
    )

  const userId = async (email: string): Promise<string | undefined> =>
    (await db.query('SELECT id FROM users WHERE email = $1', [email])).rows[0]?.id

  const row = async (email: string): Promise<Record<string, unknown>> =>
    (await db.query('SELECT * FROM users WHERE email = $1', [email])).rows[0]

  describe('Reading (REQ-01)', () => {
    it('shows the profile of the token, with a flag for a password', async () => {
      const { email, accessToken } = await confirmed('read')
      const { status, body } = await me(accessToken)

      expect(status).toBe(200)
      expect(body.data).toMatchObject({
        email,
        firstName: null,
        lastName: null,
        phoneNumber: null,
        avatar: null,
        hasPassword: true,
        createdWithGoogle: false,
      })
    })

    it('says when the account was made with Google', async () => {
      const { email, accessToken } = await confirmed('read-google')
      await db.query('UPDATE users SET "createdWithGoogle" = true WHERE email = $1', [email])

      expect((await me(accessToken)).body.data!.createdWithGoogle).toBe(true)
    })

    it('refuses a request without a token and an unconfirmed email', async () => {
      expect((await me()).status).toBe(401)
      expect((await me('not.a.token')).status).toBe(401)

      const { accessToken } = await signUp('unconfirmed')
      for (const result of [
        await me(accessToken),
        await patch(accessToken, { firstName: 'Anna' }),
        await changePassword(accessToken, passwords(PASSWORD)),
        await remove(accessToken, { currentPassword: PASSWORD }),
      ]) {
        expect(result.status).toBe(403)
      }
    })

    it('refuses the other routes without a token too', async () => {
      expect((await patch(undefined, { firstName: 'Anna' })).status).toBe(401)
      expect((await changePassword(undefined, passwords(PASSWORD))).status).toBe(401)
      expect((await remove(undefined, { currentPassword: PASSWORD })).status).toBe(401)
    })
  })

  describe('Changing data (REQ-02, REQ-03)', () => {
    it('saves a name and a phone, and a partial request leaves the rest alone', async () => {
      const { email, accessToken } = await confirmed('patch')

      const saved = await patch(accessToken, {
        firstName: '  Anna ',
        lastName: 'Kovalenko',
        phoneNumber: '+380501234567',
      })
      expect(saved.status).toBe(200)
      expect(saved.body.data).toMatchObject({
        firstName: 'Anna',
        lastName: 'Kovalenko',
        phoneNumber: '+380501234567',
      })

      const partial = await patch(accessToken, { firstName: 'Olena' })
      expect(partial.body.data).toMatchObject({
        firstName: 'Olena',
        lastName: 'Kovalenko',
        phoneNumber: '+380501234567',
      })
      expect((await patch(accessToken, {})).body.data).toMatchObject({ firstName: 'Olena' })
      expect(await row(email)).toMatchObject({ firstName: 'Olena', lastName: 'Kovalenko' })
      expect((await me(accessToken)).body.data!.phoneNumber).toBe('+380501234567')
    })

    it('refuses a bad phone and a long name next to the field, and saves nothing', async () => {
      const { email, accessToken } = await confirmed('invalid')
      await patch(accessToken, { firstName: 'Anna', phoneNumber: '+380501234567' })

      for (const [field, value] of [
        ['phoneNumber', '0501234567'],
        ['firstName', 'a'.repeat(101)],
        ['lastName', 'b'.repeat(101)],
      ]) {
        const { status, body } = await patch(accessToken, { firstName: 'Changed', [field]: value })

        expect(status).toBe(422)
        expect(Object.keys(body.errors!)).toEqual([field])
      }
      expect(await row(email)).toMatchObject({ firstName: 'Anna', phoneNumber: '+380501234567' })
      expect((await patch(accessToken, { firstName: 'a'.repeat(100) })).status).toBe(200)
    })

    it('clears a field that is null, empty or only spaces', async () => {
      const { email, accessToken } = await confirmed('clear')
      await patch(accessToken, { firstName: 'Anna', lastName: 'K', phoneNumber: '+380501234567' })

      await patch(accessToken, { phoneNumber: null })
      await patch(accessToken, { firstName: '   ' })
      const { body } = await patch(accessToken, { lastName: '' })
      expect(body.data).toMatchObject({ firstName: null, lastName: null, phoneNumber: null })

      await patch(accessToken, { phoneNumber: '+380501234567' })
      expect((await patch(accessToken, { phoneNumber: '' })).body.data!.phoneNumber).toBeNull()
      expect(await row(email)).toMatchObject({ firstName: null, lastName: null, phoneNumber: null })
    })

    it('refuses the email, the avatar and any other unknown field, and keeps the email', async () => {
      const { email, accessToken } = await confirmed('email')

      for (const extra of [
        { email: 'other@example.com' },
        { avatar: 'https://example.com/a.png' },
        { id: '00000000-0000-4000-8000-000000000000' },
      ]) {
        const { status } = await patch(accessToken, { firstName: 'Anna', ...extra })

        expect(status).toBe(422)
      }
      expect(await row(email)).toMatchObject({ email, firstName: null })
      expect((await me(accessToken)).body.data!.email).toBe(email)
    })
  })

  describe('Changing the password (REQ-04)', () => {
    it('replaces the password and ends every other session, not the current one', async () => {
      const { email, accessToken, refreshToken } = await confirmed('password')
      const other = (await signIn(email)).body as Tokens
      const third = (await signIn(email)).body as Tokens

      const { status, body } = await changePassword(accessToken, passwords(PASSWORD))

      expect(status).toBe(200)
      expect(body.success).toBe(true)
      expect((await refresh(refreshToken)).status).toBe(200)
      expect((await refresh(other.refreshToken)).status).toBe(401)
      expect((await refresh(third.refreshToken)).status).toBe(401)
      expect((await signIn(email, PASSWORD)).status).toBe(401)
      expect((await signIn(email, NEW_PASSWORD)).status).toBe(200)
    })

    it('answers 422 next to the field and changes nothing for a wrong request', async () => {
      const { email, accessToken } = await confirmed('rejected')
      const other = (await signIn(email)).body as Tokens
      const hash = (await row(email)).passwordHash

      const cases: [string, Record<string, unknown>][] = [
        ['currentPassword', passwords('Wr0ngPassword')],
        ['currentPassword', passwords(undefined)],
        ['newPassword', passwords(PASSWORD, PASSWORD)],
        ['confirmPassword', { ...passwords(PASSWORD), confirmPassword: 'Different1Pass' }],
        ['newPassword', passwords(PASSWORD, 'weak')],
      ]

      for (const [field, body] of cases) {
        const result = await changePassword(accessToken, body)

        expect(result.status).toBe(422)
        expect(Object.keys(result.body.errors!)).toEqual([field])
      }
      expect((await row(email)).passwordHash).toBe(hash)
      expect((await refresh(other.refreshToken)).status).toBe(200)
      expect((await signIn(email, PASSWORD)).status).toBe(200)
    })

    it('counts wrong current passwords with the sign-in ones, and a success resets them', async () => {
      const { email, accessToken } = await confirmed('counter')

      for (let attempt = 0; attempt < 4; attempt++) {
        expect((await changePassword(accessToken, passwords('Wr0ngPassword'))).status).toBe(422)
      }
      expect(await redis.get(pauseKey(email))).toBe('4')
      expect((await changePassword(accessToken, passwords(PASSWORD))).status).toBe(200)
      expect(await redis.get(pauseKey(email))).toBeNull()

      for (let attempt = 0; attempt < 5; attempt++) {
        expect((await changePassword(accessToken, passwords('Wr0ngPassword'))).status).toBe(422)
      }
      const paused = await changePassword(accessToken, passwords(NEW_PASSWORD, 'Th1rdSecretPass'))

      expect(paused.status).toBe(429)
      expect((await signIn(email, NEW_PASSWORD)).status).toBe(429)
      expect((await remove(accessToken, { currentPassword: NEW_PASSWORD })).status).toBe(429)
      expect(await userId(email)).toBeDefined()
    })

    it('lets wrong sign-in passwords pause the password change too', async () => {
      const { email, accessToken } = await confirmed('shared')

      for (let attempt = 0; attempt < 5; attempt++) await signIn(email, 'Wr0ngPassword')

      expect((await changePassword(accessToken, passwords(PASSWORD))).status).toBe(429)
    })

    it('refuses the token of an ended session to change or delete (a read still works)', async () => {
      const { email, accessToken, refreshToken } = await confirmed('ended')
      await post(app, 'sign-out', { refreshToken })
      const hash = (await row(email)).passwordHash

      expect((await changePassword(accessToken, passwords(PASSWORD))).status).toBe(401)
      expect((await remove(accessToken, { currentPassword: PASSWORD })).status).toBe(401)
      expect((await row(email)).passwordHash).toBe(hash)
      // The accepted gap: a token reads for up to 15 minutes after its session ended
      expect((await me(accessToken)).status).toBe(200)
    })

    it('ends nothing when two changes race: one wins, the other is told to try again', async () => {
      const { email, accessToken } = await confirmed('race')
      const results = await Promise.all([
        changePassword(accessToken, passwords(PASSWORD, 'Fir5tSecretPass')),
        changePassword(accessToken, passwords(PASSWORD, 'Sec0ndSecretPass')),
      ])
      const statuses = results.map(({ status }) => status).sort()

      expect(statuses[0]).toBe(200)
      expect([200, 409]).toContain(statuses[1])
      expect(await userId(email)).toBeDefined()
    })
  })

  describe('An account without a password (REQ-05)', () => {
    const withoutPassword = async (name: string): Promise<Tokens & { email: string }> => {
      const account = await confirmed(name)
      await db.query('UPDATE users SET "passwordHash" = NULL WHERE email = $1', [account.email])

      return account
    }

    it('sets one with only the new password, and then signs in with it', async () => {
      const { email, accessToken, refreshToken } = await withoutPassword('google')
      expect((await me(accessToken)).body.data!.hasPassword).toBe(false)

      const { status } = await changePassword(accessToken, passwords(undefined))

      expect(status).toBe(200)
      expect((await me(accessToken)).body.data!.hasPassword).toBe(true)
      expect((await signIn(email, NEW_PASSWORD)).status).toBe(200)
      expect((await refresh(refreshToken)).status).toBe(200)
    })

    it('ignores a current password that is sent', async () => {
      const { accessToken } = await withoutPassword('ignored')

      expect((await changePassword(accessToken, passwords('Anyth1ngAtAll'))).status).toBe(200)
    })

    it('asks for the current password once there is one', async () => {
      const { accessToken } = await withoutPassword('asks')
      await changePassword(accessToken, passwords(undefined))

      const { status, body } = await changePassword(
        accessToken,
        passwords(undefined, 'Th1rdSecretPass'),
      )

      expect(status).toBe(422)
      expect(Object.keys(body.errors!)).toEqual(['currentPassword'])
    })

    it('deletes without a password, with no body at all', async () => {
      const { email, accessToken } = await withoutPassword('google-delete')

      expect((await remove(accessToken)).status).toBe(200)
      expect(await userId(email)).toBeUndefined()
    })
  })

  describe('Deleting the account (REQ-06)', () => {
    /** One row of every kind that belongs to an account. */
    const fill = async (id: string): Promise<void> => {
      await db.query(
        `INSERT INTO email_codes (id, "userId", purpose, "codeHash", "sentAt")
         VALUES (gen_random_uuid(), $1, 'PASSWORD_RECOVERY', 'hash', now())
         ON CONFLICT DO NOTHING`,
        [id],
      )
      const category = (
        await db.query(
          `INSERT INTO categories (id, "userId", name, position) VALUES (gen_random_uuid(), $1, 'Own', 99)
           RETURNING id`,
          [id],
        )
      ).rows[0].id
      await db.query(
        `INSERT INTO operations (id, "userId", type, amount, "occurredAt", description, "bankCategory",
           "categoryId", "sourceKey", "importId")
         VALUES (gen_random_uuid(), $1, 'EXPENSE', -10, now(), 'Own', 'Own', $2, 'key', gen_random_uuid())`,
        [id, category],
      )
      await db.query(
        `INSERT INTO ignored_source_keys (id, "userId", "sourceKey") VALUES (gen_random_uuid(), $1, 'k')`,
        [id],
      )
      await db.query(
        `INSERT INTO payee_categories ("userId", payee, "categoryId") VALUES ($1, 'payee', $2)`,
        [id, category],
      )
    }

    const TABLES = [
      'sessions',
      'email_codes',
      'operations',
      'categories',
      'ignored_source_keys',
      'payee_categories',
    ]

    it('removes the account with everything tied to it and leaves foreign data', async () => {
      const mine = await signUp('mine')
      const confirmedMine = await post(
        app,
        'verify-email',
        { code: await latestCode(mine.email) },
        { token: mine.accessToken },
      )
      const token = confirmedMine.body.accessToken!
      const theirs = await confirmed('theirs')
      const id = (await userId(mine.email))!
      const theirId = (await userId(theirs.email))!
      await signIn(mine.email)
      await fill(id)
      await fill(theirId)
      for (const table of TABLES) expect(await count(table, id)).toBeGreaterThan(0)
      const theirCounts = await Promise.all(TABLES.map((table) => count(table, theirId)))

      const { status, body } = await remove(token, { currentPassword: PASSWORD })

      expect(status).toBe(200)
      expect(body.success).toBe(true)
      expect(await userId(mine.email)).toBeUndefined()
      for (const table of TABLES) expect(await count(table, id)).toBe(0)
      expect(await Promise.all(TABLES.map((table) => count(table, theirId)))).toEqual(theirCounts)
      expect((await me(theirs.accessToken)).status).toBe(200)
    })

    it('refuses a wrong or missing password and deletes nothing', async () => {
      const { email, accessToken } = await confirmed('keep')
      const id = (await userId(email))!
      await fill(id)

      for (const body of [
        undefined,
        {},
        { currentPassword: '' },
        { currentPassword: 'Wr0ngPass1' },
      ]) {
        const result = await remove(accessToken, body)

        expect(result.status).toBe(422)
        expect(Object.keys(result.body.errors!)).toEqual(['currentPassword'])
      }
      for (const table of TABLES) expect(await count(table, id)).toBeGreaterThan(0)
      expect((await me(accessToken)).status).toBe(200)

      // The wrong one above was the first of five
      for (let attempt = 0; attempt < 4; attempt++) {
        await remove(accessToken, { currentPassword: 'Wr0ngPass1' })
      }
      const paused = await remove(accessToken, { currentPassword: PASSWORD })
      expect(paused.status).toBe(429)
      expect(await userId(email)).toBe(id)
    })

    it('answers 401 to the token of a deleted account, and signs up again as a new account', async () => {
      const { email, accessToken } = await confirmed('again')
      const id = (await userId(email))!
      await fill(id)
      await remove(accessToken, { currentPassword: PASSWORD })

      expect((await me(accessToken)).status).toBe(401)
      expect((await patch(accessToken, { firstName: 'Anna' })).status).toBe(401)
      expect((await signIn(email)).status).toBe(401)

      const again = await post(app, 'sign-up', signUpBody(email))
      expect(again.status).toBe(201)
      const newId = (await userId(email))!
      expect(newId).not.toBe(id)
      for (const table of ['operations', 'ignored_source_keys', 'payee_categories']) {
        expect(await count(table, newId)).toBe(0)
      }
    })

    it('leaves no orphans when it meets an import', async () => {
      const { email, accessToken } = await confirmed('import')
      const id = (await userId(email))!
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(statement([SHOP]))]), 'statement.xlsx')
      const previewed = await fetch(`${app.url}/api/v1/imports/preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      })
      const { operations } = (await previewed.json()) as Result['body']
      expect(operations).toHaveLength(1)

      const [imported, deleted] = await Promise.all([
        call('POST', 'imports', accessToken, { operations }),
        remove(accessToken, { currentPassword: PASSWORD }),
      ])

      expect(deleted.status).toBe(200)
      // Either the import finished and went with the account, or it found no account
      expect([200, 201, 401]).toContain(imported.status)
      expect(await userId(email)).toBeUndefined()
      expect(await count('operations', id)).toBe(0)
      expect(await count('categories', id)).toBe(0)
    })

    it('has ON DELETE CASCADE on every foreign key that points at users', async () => {
      const { rows } = await db.query<{ table_name: string; delete_rule: string }>(
        `SELECT kcu.table_name, rc.delete_rule
         FROM information_schema.referential_constraints rc
         JOIN information_schema.table_constraints tc
           ON tc.constraint_name = rc.constraint_name AND tc.constraint_schema = rc.constraint_schema
         JOIN information_schema.key_column_usage kcu
           ON kcu.constraint_name = rc.constraint_name AND kcu.constraint_schema = rc.constraint_schema
         JOIN information_schema.table_constraints target
           ON target.constraint_name = rc.unique_constraint_name
           AND target.constraint_schema = rc.unique_constraint_schema
         WHERE target.table_name = 'users' AND tc.constraint_type = 'FOREIGN KEY'
           AND target.table_schema = 'public'`,
      )

      expect(rows.map((row) => row.table_name).sort()).toEqual(
        expect.arrayContaining([...TABLES.filter((table) => table !== 'payee_categories')]),
      )
      expect(rows.map((row) => row.table_name)).toContain('payee_categories')
      expect(rows.filter((row) => row.delete_rule !== 'CASCADE')).toEqual([])
    })
  })

  it('touches only the profile of the token (INV-1)', async () => {
    const first = await confirmed('first')
    const second = await confirmed('second')
    await patch(second.accessToken, { firstName: 'Second', phoneNumber: '+380507654321' })

    await patch(first.accessToken, { firstName: 'First', id: await userId(second.email) })
    await patch(first.accessToken, { firstName: 'First' })
    await changePassword(first.accessToken, passwords(PASSWORD))
    expect((await me(first.accessToken)).body.data!.email).toBe(first.email)
    expect((await me(second.accessToken)).body.data).toMatchObject({
      email: second.email,
      firstName: 'Second',
      phoneNumber: '+380507654321',
    })
    expect((await signIn(second.email, PASSWORD)).status).toBe(200)

    // A foreign identifier has nowhere to go: the body is ignored or refused
    const secondId = await userId(second.email)
    expect(
      (await remove(first.accessToken, { currentPassword: PASSWORD, id: secondId })).status,
    ).toBe(422)
    expect(await userId(second.email)).toBe(secondId)
    expect((await remove(first.accessToken, { currentPassword: NEW_PASSWORD })).status).toBe(200)
    expect(await userId(first.email)).toBeUndefined()
    expect((await me(second.accessToken)).status).toBe(200)
  })

  // Last: it reads the logs of everything above
  it('keeps passwords, codes, emails, phones and names out of the logs (INV-4)', async () => {
    const SECRETS = ['Qwertyname', 'Zxcvsurname', '+380509998877', 'Q1w2e3r4T5', 'Y6u7i8o9P0']
    const account = await confirmed('logs')
    const { email, accessToken, refreshToken } = account
    const code = await latestCode(email)

    await patch(accessToken, {
      firstName: SECRETS[0],
      lastName: SECRETS[1],
      phoneNumber: SECRETS[2],
    })
    await patch(accessToken, { firstName: 'a'.repeat(101), email })
    await changePassword(accessToken, passwords('Wr0ngPassword', SECRETS[3]))
    await changePassword(accessToken, passwords(PASSWORD, SECRETS[3]))
    await changePassword(accessToken, {
      ...passwords(SECRETS[3], SECRETS[4]),
      confirmPassword: 'x',
    })
    await signIn(email, SECRETS[3])
    await post(app, 'forgot-password', { email })
    await remove(accessToken, { currentPassword: 'Wr0ngPassword' })
    await remove(accessToken, { currentPassword: SECRETS[3] })
    await me(accessToken)
    await signIn(email, SECRETS[3])
    await post(app, 'sign-up', signUpBody(email))
    // A broken body is logged by the parser
    await fetch(`${app.url}/api/v1/users/me`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: `{"firstName": ${SECRETS[0]}`,
    })

    // The mail server is down: its error would quote the address
    const offline = await startApp({ SMTP_PORT: String(await freePort()) })
    const offlineEmail = newEmail('profile-smtp-down')
    try {
      await post(offline, 'sign-up', signUpBody(offlineEmail))
      await post(offline, 'forgot-password', { email: offlineEmail })
      await new Promise((resolve) => setTimeout(resolve, 500))
    } finally {
      offline.stop()
    }

    await new Promise((resolve) => setTimeout(resolve, 500))
    const logs = app.logs()
    expect(logs).toContain('/api/v1/users/me')
    expect(logs).toContain('/api/v1/auth/sign-in')

    const forbidden = [
      ...SECRETS,
      PASSWORD,
      'Wr0ngPassword',
      NEW_PASSWORD,
      email,
      email.split('@')[0],
      accessToken,
      refreshToken,
    ]
    for (const value of forbidden) expect(logs).not.toContain(value)
    expect(logs).not.toMatch(new RegExp(`(?<![0-9a-f])${code}(?![0-9a-f])`))
    expect(logs).not.toContain('userEmail')

    expect(offline.logs()).toContain('Could not send')
    for (const value of [offlineEmail, offlineEmail.split('@')[0], PASSWORD]) {
      expect(offline.logs()).not.toContain(value)
    }
  }, 60_000)
})
