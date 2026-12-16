/// <reference types="jest" />

/**
 * API tests of the public totals, against the built app.
 * Needs `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`.
 */

import { config } from 'dotenv'
import { Client } from 'pg'

import { type App, latestCode, newEmail, post, signUpBody, startApp } from './helpers'
import { type FixtureRow, statement } from './statement-fixture'

config({ quiet: true })

interface Stats {
  recorded: number
  imported: number
}

interface Previewed {
  occurredAt: string
  cardLast4: string | null
  description: string
  bankCategory: string
  amount: string
  type: string
}

describe('The public totals', () => {
  let app: App
  let db: Client
  let accounts = 0

  beforeAll(async () => {
    db = new Client({ connectionString: process.env.DATABASE_URL })
    await db.connect()
    app = await startApp()
  }, 30_000)

  afterAll(async () => {
    app?.stop()
    await db.query('DELETE FROM users WHERE email LIKE $1', ['stats%@example.com'])
    await db.end()
  })

  const account = async (): Promise<string> => {
    const email = newEmail(`stats${++accounts}`)
    const { body } = await post(app, 'sign-up', signUpBody(email))
    const verified = await post(
      app,
      'verify-email',
      { code: await latestCode(email) },
      { token: body.accessToken },
    )

    return verified.body.accessToken!
  }

  const stats = async (): Promise<Stats> => {
    const response = await fetch(`${app.url}/api/v1/stats/public`)

    expect(response.status).toBe(200)

    return (await response.json()) as Stats
  }

  const call = <T>(method: string, path: string, token: string, body?: unknown): Promise<T> =>
    fetch(`${app.url}/api/v1/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (response) => {
      expect(response.ok).toBe(true)
      const text = await response.text()

      return (text ? JSON.parse(text) : {}) as T
    })

  const addByHand = (token: string): Promise<{ id: string }> =>
    call('POST', 'operations', token, { date: '2026-11-07', type: 'income', amount: '10' })

  const importStatement = async (
    token: string,
    rows: FixtureRow[],
  ): Promise<{ importId: string }> => {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(statement(rows))]), 'statement.xlsx')
    const preview = await fetch(`${app.url}/api/v1/imports/preview`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    })
    const { operations } = (await preview.json()) as { operations: Previewed[] }
    const { data } = await call<{ data: { id: string }[] }>('GET', 'categories', token)

    return call('POST', 'imports', token, {
      operations: operations.map(({ type, ...operation }) => ({
        occurredAt: operation.occurredAt,
        cardLast4: operation.cardLast4,
        description: operation.description,
        bankCategory: operation.bankCategory,
        amount: operation.amount,
        categoryId: type === 'expense' ? data[0].id : null,
      })),
    })
  }

  it('needs no token and holds two numbers only (HOME-2, INV-1)', async () => {
    const body = await stats()

    expect(Object.keys(body).sort()).toEqual(['imported', 'recorded'])
    expect(Number.isInteger(body.recorded)).toBe(true)
    expect(Number.isInteger(body.imported)).toBe(true)
  })

  it('counts every account, and a manual operation as recorded only (HOME-2, INV-1)', async () => {
    const before = await stats()
    const first = await account()
    const { id } = await addByHand(first)
    await addByHand(await account())

    expect(await stats()).toEqual({ recorded: before.recorded + 2, imported: before.imported })

    await call('DELETE', `operations/${id}`, first)

    expect(await stats()).toEqual({ recorded: before.recorded + 1, imported: before.imported })
  })

  it('counts imported rows in both, until the import is cancelled (HOME-2)', async () => {
    const token = await account()
    const before = await stats()
    const row = { date: '10.11.2026 09:00:00', category: 'Продукти', description: 'Сільпо' }
    await importStatement(token, [
      { ...row, amount: '-100.00' },
      { ...row, date: '11.11.2026 09:00:00', amount: '-200.00' },
    ])

    expect(await stats()).toEqual({
      recorded: before.recorded + 2,
      imported: before.imported + 2,
    })

    const { data } = await call<{ data: { id: string }[] }>('GET', 'imports', token)
    await call('DELETE', `imports/${data[0].id}`, token)

    expect(await stats()).toEqual(before)
  })
})
