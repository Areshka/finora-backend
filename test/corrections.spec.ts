/// <reference types="jest" />

/**
 * API tests of manual operations, categories, matches with manual operations and cancelling an
 * import, against the built app. Needs `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`.
 */

import { config } from 'dotenv'
import { Client } from 'pg'

import {
  type App,
  type Tokens,
  claims,
  latestCode,
  newEmail,
  post,
  signUpBody,
  startApp,
} from './helpers'
import { type FixtureRow, statement } from './statement-fixture'

config({ quiet: true })

interface Op {
  id: string
  occurredAt: string
  amount: string
  description: string
  type: string
  categoryId: string | null
  cardLast4: string | null
  bankCategory: string
  imported?: boolean
  possibleMatch?: { id: string; description: string } | null
}

interface Body {
  id?: string
  name?: string
  icon?: string | null
  data?: (Op & { name: string; icon?: string | null; createdAt: string; operations: number })[]
  operations?: Op[]
  totals?: { income: string; expenses: string }
  total?: number
  saved?: number
  alreadyImported?: number
  error?: string
  errors?: Record<string, string[]>
}

interface Result {
  status: number
  body: Body
}

const SHOP: FixtureRow = {
  date: '05.11.2026 12:30:00',
  category: 'Супермаркети та продукти',
  description: 'Vyhadanyi Market',
  amount: '-1234.56',
}
const SALARY: FixtureRow = {
  date: '10.11.2026 09:00:00',
  category: 'Зарахування',
  description: 'Vyhadana Zarplata',
  amount: '40000.00',
}
const OUT: FixtureRow = {
  date: '15.11.2026 10:00:00',
  category: 'Переказ на свою картку',
  description: 'На свою картку *2222',
  amount: '-3000.00',
}
const CAFE: FixtureRow = {
  date: '06.11.2026 08:00:00',
  category: 'Кафе та ресторани',
  description: 'Vyhadana Kavarnia',
  amount: '-90.00',
}

describe('Corrections of operations and categories', () => {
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
    await db.query('DELETE FROM users WHERE email LIKE $1', ['correct%@example.com'])
    await db.end()
  })

  const account = async (): Promise<string> => {
    const email = newEmail(`correct${++accounts}`)
    const { body } = await post(app, 'sign-up', signUpBody(email))
    const verified = await post(
      app,
      'verify-email',
      { code: await latestCode(email) },
      { token: (body as Tokens).accessToken },
    )

    return verified.body.accessToken!
  }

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

    return { status: response.status, body: text ? (JSON.parse(text) as Body) : {} }
  }

  const categories = async (token: string): Promise<Map<string, string>> => {
    const { body } = await call('GET', 'categories', token)

    return new Map(body.data!.map(({ name, id }) => [name, id]))
  }

  const add = (token: string, body: Record<string, unknown>): Promise<Result> =>
    call('POST', 'operations', token, body)

  const expense = (
    category: string,
    extra: Record<string, unknown> = {},
  ): Record<string, unknown> => ({
    date: '2026-11-07',
    type: 'expense',
    amount: '1234.56',
    categoryId: category,
    ...extra,
  })

  const month = (token: string, value = '2026-11'): Promise<Result> =>
    call('GET', `operations?month=${value}`, token)

  const preview = async (token: string, rows: FixtureRow[]): Promise<Op[]> => {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(statement(rows))]), 'statement.xlsx')
    const response = await fetch(`${app.url}/api/v1/imports/preview`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    })

    const { operations } = (await response.json()) as Body

    return operations!.map((operation) => ({
      ...operation,
      possibleMatch: operation.possibleMatch ?? null,
    }))
  }

  /** The previewed rows as the web app sends them back; `same` maps a row to a manual operation. */
  const send = (
    token: string,
    operations: Op[],
    fallback: string,
    same: Record<number, string> = {},
  ): Promise<Result> =>
    call('POST', 'imports', token, {
      operations: operations.map((operation, row) => ({
        occurredAt: operation.occurredAt,
        cardLast4: operation.cardLast4,
        description: operation.description,
        bankCategory: operation.bankCategory,
        amount: operation.amount,
        categoryId: operation.type === 'expense' ? (operation.categoryId ?? fallback) : null,
        ...(same[row] && { sameAsOperationId: same[row] }),
      })),
    })

  const importRows = async (token: string, rows: FixtureRow[]): Promise<Result> =>
    send(token, await preview(token, rows), (await categories(token)).get('Накопичення')!)

  const userId = (token: string): string => claims(token).id as string

  const rowCount = async (token: string, table = 'operations'): Promise<number> =>
    (await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE "userId" = $1`, [userId(token)]))
      .rows[0].n

  describe('manual operations', () => {
    it('saves a cash expense and an income in the month of the date (REQ-03)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!

      const spent = await add(token, expense(food, { description: 'Gotivka' }))
      expect(spent.status).toBe(201)
      expect(spent.body).toMatchObject({
        type: 'expense',
        amount: '-1234.56',
        occurredAt: '2026-11-07T00:00:00',
        categoryId: food,
        description: 'Gotivka',
      })

      const earned = await add(token, { date: '2026-12-01', type: 'income', amount: '10' })
      expect(earned.status).toBe(201)
      expect(earned.body).toMatchObject({ type: 'income', amount: '10.00', categoryId: null })

      const november = await month(token)
      expect(november.body.total).toBe(1)
      expect(november.body.totals).toEqual({ income: '0.00', expenses: '1234.56' })
      expect((await month(token, '2026-12')).body.total).toBe(1)
    })

    it('refuses an invalid operation and saves nothing (REQ-03)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      const other = await account()
      const foreign = (await categories(other)).get('Продукти')!

      const cases: [Record<string, unknown>, string][] = [
        [{ ...expense(food), categoryId: undefined }, 'categoryId'],
        [{ ...expense(food), categoryId: null }, 'categoryId'],
        [{ ...expense(food), categoryId: foreign }, 'categoryId'],
        [{ ...expense(food), amount: '0' }, 'amount'],
        [{ ...expense(food), amount: '0.00' }, 'amount'],
        [{ ...expense(food), amount: '-5' }, 'amount'],
        [{ ...expense(food), amount: '1000000000000.00' }, 'amount'],
        [{ ...expense(food), amount: '1.234' }, 'amount'],
        [{ ...expense(food), date: '1999-12-31' }, 'date'],
        [{ ...expense(food), date: '2101-01-01' }, 'date'],
        [{ ...expense(food), date: '2026-02-30' }, 'date'],
        [{ ...expense(food), description: 'x'.repeat(501) }, 'description'],
        [{ ...expense(food), type: 'transfer' }, 'type'],
      ]

      for (const [body, field] of cases) {
        const result = await add(token, body)

        expect([result.status, Object.keys(result.body.errors ?? {})]).toEqual([422, [field]])
      }
      expect(await rowCount(token)).toBe(0)

      // The limits themselves are fine
      expect(
        (
          await add(
            token,
            expense(food, {
              amount: '999999999999.99',
              date: '2000-01-01',
              description: 'x'.repeat(500),
            }),
          )
        ).status,
      ).toBe(201)
      expect(
        (await add(token, { date: '2100-12-31', type: 'income', amount: '0.01' })).status,
      ).toBe(201)
    })

    it('replaces the values of a manual and of an imported operation (REQ-04)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      const car = (await categories(token)).get('Автомобіль')!
      const manual = (await add(token, expense(food))).body

      const changed = await call('PUT', `operations/${manual.id}`, token, {
        date: '2026-12-02',
        type: 'expense',
        amount: '10.5',
        categoryId: car,
        description: 'New',
      })
      expect(changed.status).toBe(200)
      expect(changed.body).toMatchObject({
        amount: '-10.50',
        occurredAt: '2026-12-02T00:00:00',
        categoryId: car,
        description: 'New',
      })
      expect((await month(token)).body.total).toBe(0)
      expect((await month(token, '2026-12')).body.total).toBe(1)

      // An imported one: the time of day stays and the same statement does not duplicate it
      await importRows(token, [SHOP])
      const imported = (await month(token)).body.data![0]
      const edited = await call('PUT', `operations/${imported.id}`, token, {
        date: '2026-10-31',
        type: 'expense',
        amount: '99',
        categoryId: car,
      })
      expect(edited.body).toMatchObject({ occurredAt: '2026-10-31T12:30:00', amount: '-99.00' })
      expect((await month(token, '2026-10')).body.total).toBe(1)

      const again = await importRows(token, [SHOP])
      expect(again.body).toEqual({ saved: 0, alreadyImported: 1 })
      const { rows } = await db.query('SELECT "sourceKey" FROM operations WHERE id = $1', [
        imported.id,
      ])
      expect(rows[0].sourceKey).toHaveLength(64)
    })

    it('clears the category on income and requires one on expense (REQ-04)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      const { id } = (await add(token, expense(food))).body

      const income = await call('PUT', `operations/${id}`, token, {
        date: '2026-11-07',
        type: 'income',
        amount: '1234.56',
        categoryId: food,
      })
      expect(income.body).toMatchObject({ type: 'income', amount: '1234.56', categoryId: null })

      const back = await call('PUT', `operations/${id}`, token, {
        date: '2026-11-07',
        type: 'expense',
        amount: '1234.56',
      })
      expect(back.status).toBe(422)
      expect(back.body.errors).toHaveProperty('categoryId')
      expect((await month(token)).body.data![0]).toMatchObject({ type: 'income' })
    })

    it('keeps a transfer a transfer but lets its date, amount and description change (REQ-04)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      await importRows(token, [OUT])
      const { id } = (await month(token)).body.data![0]

      for (const type of ['expense', 'income']) {
        const refused = await call('PUT', `operations/${id}`, token, {
          date: '2026-11-15',
          type,
          amount: '3000',
          categoryId: food,
        })
        expect([refused.status, Object.keys(refused.body.errors!)]).toEqual([422, ['type']])
      }

      const changed = await call('PUT', `operations/${id}`, token, {
        date: '2026-11-16',
        type: 'transfer',
        amount: '2500',
        description: 'Mine',
      })
      expect(changed.body).toMatchObject({
        type: 'transfer',
        amount: '-2500.00',
        occurredAt: '2026-11-16T10:00:00',
        categoryId: null,
        description: 'Mine',
      })

      // And a manual operation cannot become one
      const manual = (await add(token, expense(food))).body
      const toTransfer = await call('PUT', `operations/${manual.id}`, token, {
        date: '2026-11-07',
        type: 'transfer',
        amount: '1',
      })
      expect(toTransfer.status).toBe(422)
    })

    it('deletes an operation, and a deleted imported one does not return (REQ-05)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      const { id } = (await add(token, expense(food))).body

      expect((await call('DELETE', `operations/${id}`, token)).status).toBe(204)
      expect((await month(token)).body.total).toBe(0)
      expect((await call('DELETE', `operations/${id}`, token)).status).toBe(404)
      // A manual one leaves no key
      expect(await rowCount(token, 'ignored_source_keys')).toBe(0)

      await importRows(token, [SHOP, SALARY])
      const shop = (await month(token)).body.data!.find((item) => item.type === 'expense')!

      expect((await call('DELETE', `operations/${shop.id}`, token)).status).toBe(204)
      expect(await rowCount(token, 'ignored_source_keys')).toBe(1)
      expect((await importRows(token, [SHOP, SALARY])).body).toEqual({
        saved: 0,
        alreadyImported: 2,
      })
      expect((await month(token)).body.total).toBe(1)
      const rows = await preview(token, [SHOP])
      expect(rows[0].imported).toBe(true)
    })

    it('counts a row of two equal ones as new again only past the deleted ones (REQ-05)', async () => {
      const token = await account()
      await importRows(token, [SHOP, SHOP])
      const first = (await month(token)).body.data![0]
      await call('DELETE', `operations/${first.id}`, token)

      // Two equal rows: one stored, one ignored
      expect((await importRows(token, [SHOP, SHOP])).body).toEqual({ saved: 0, alreadyImported: 2 })
      // A third equal row is new
      expect((await importRows(token, [SHOP, SHOP, SHOP])).body).toEqual({
        saved: 1,
        alreadyImported: 2,
      })
    })
  })

  describe('categories', () => {
    it('changes a category, and keeps a renamed starting one for the import', async () => {
      const token = await account()
      const first = async (): Promise<{ id: string; name: string }> =>
        ((await call('GET', 'categories', token)).body.data as never[])[0] as {
          id: string
          name: string
        }
      const { id } = await first()
      const change = { name: '  Yizha  ', icon: 'gift', color: 7 }

      const changed = await call('PATCH', `categories/${id}`, token, change)
      expect(changed.status).toBe(200)
      expect(changed.body).toEqual({ id, name: 'Yizha', icon: 'gift', color: 7 })
      expect(await first()).toEqual(changed.body)

      const same = await call('PATCH', `categories/${id}`, token, {
        name: 'YIZHA',
        icon: null,
        color: 7,
      })
      expect(same.body).toMatchObject({ name: 'YIZHA', icon: null })

      const taken = { name: 'комунальні', icon: null, color: 1 }
      expect((await call('PATCH', `categories/${id}`, token, taken)).status).toBe(409)
      for (const wrong of [{ name: ' ' }, { color: 19 }, { icon: 'rocket' }]) {
        const body = { ...change, ...wrong }
        expect((await call('PATCH', `categories/${id}`, token, body)).status).toBe(422)
      }

      const stranger = await account()
      expect((await call('PATCH', `categories/${id}`, stranger, change)).status).toBe(404)
      expect((await first()).name).toBe('YIZHA')
    })

    it('keeps the colour of a category, and gives a new one the least used', async () => {
      const token = await account()
      const list = async (): Promise<{ id: string; name: string; color: number }[]> =>
        (await call('GET', 'categories', token)).body.data as never
      const add = async (name: string): Promise<number> =>
        ((await call('POST', 'categories', token, { name })).body as { color: number }).color

      const starting = await list()
      expect(starting.map(({ color }) => color)).toEqual(starting.map((_, place) => place + 1))
      expect(await add('Vyhadana 18')).toBe(18)

      const [first, second] = starting
      await call('DELETE', `categories/${first.id}`, token)
      expect((await list())[0]).toMatchObject({ id: second.id, color: second.color })
      expect(await add('Vyhadana nova')).toBe(first.color)

      const chosen = await call('POST', 'categories', token, { name: 'Obrana', color: 5 })
      expect(chosen.body).toMatchObject({ color: 5 })
      for (const color of [0, 19, 1.5, '5']) {
        const refused = await call('POST', 'categories', token, { name: 'Zaiva', color })
        expect(refused.status).toBe(422)
      }
    })

    it('adds a category, trimmed and at the end of the list (REQ-07)', async () => {
      const token = await account()
      const created = await call('POST', 'categories', token, { name: '  Vyhadana  ' })

      expect(created.status).toBe(201)
      expect(created.body.name).toBe('Vyhadana')
      const names = [...(await categories(token)).keys()]
      expect(names[names.length - 1]).toBe('Vyhadana')
    })

    it('keeps the chosen icon, and none means by name (REQ-07)', async () => {
      const token = await account()
      const withIcon = await call('POST', 'categories', token, {
        name: 'Vyhadana',
        icon: 'paw-print',
      })
      const without = await call('POST', 'categories', token, { name: 'Vyhadana Druha' })

      expect(withIcon.status).toBe(201)
      expect(withIcon.body.icon).toBe('paw-print')
      expect(without.body.icon).toBeNull()

      const listed = await call('GET', 'categories', token)
      const icons = Object.fromEntries(
        (listed.body.data ?? []).map(({ name, icon }) => [name, icon]),
      )
      expect(icons).toMatchObject({ Vyhadana: 'paw-print', 'Vyhadana Druha': null, Продукти: null })
    })

    it('refuses an icon outside the set, and saves nothing (REQ-07)', async () => {
      const token = await account()
      const refused = await call('POST', 'categories', token, { name: 'Vyhadana', icon: 'rocket' })

      expect(refused.status).toBe(422)
      expect((await categories(token)).has('Vyhadana')).toBe(false)
    })

    it('seeds the starting categories before the first one a person adds (REQ-07)', async () => {
      const token = await account()

      expect((await call('POST', 'categories', token, { name: 'Продукти' })).status).toBe(409)
      expect((await categories(token)).size).toBe(17)
    })

    it('refuses a duplicate regardless of case and spaces, an empty and a long name (REQ-07)', async () => {
      const token = await account()
      await call('POST', 'categories', token, { name: 'Vyhadana' })

      for (const name of ['vyhadana', ' VYHADANA ', 'ПРОДУКТИ', 'продукти ', 'Vyhadana']) {
        const result = await call('POST', 'categories', token, { name })
        expect([name, result.status]).toEqual([name, 409])
      }
      for (const name of ['', '   ', 'x'.repeat(101)]) {
        expect((await call('POST', 'categories', token, { name })).status).toBe(422)
      }
      expect((await call('POST', 'categories', token, { name: 'x'.repeat(100) })).status).toBe(201)
      expect((await call('POST', 'categories', token, {})).status).toBe(422)
      expect((await categories(token)).size).toBe(19)
    })

    it('allows the same name in two accounts (REQ-07)', async () => {
      const first = await account()
      const second = await account()

      expect((await call('POST', 'categories', first, { name: 'Vyhadana' })).status).toBe(201)
      expect((await call('POST', 'categories', second, { name: 'Vyhadana' })).status).toBe(201)
    })

    it('removes an empty category (REQ-08)', async () => {
      const token = await account()
      const id = (await categories(token)).get('Тварини')!

      expect((await call('DELETE', `categories/${id}`, token)).status).toBe(204)
      expect((await categories(token)).has('Тварини')).toBe(false)
      expect((await call('DELETE', `categories/${id}`, token)).status).toBe(404)
    })

    it('refuses a used category without moveTo and names the count (REQ-09)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      await add(token, expense(food))
      await add(token, expense(food))

      const refused = await call('DELETE', `categories/${food}`, token)

      expect(refused.status).toBe(409)
      expect(refused.body).toMatchObject({
        error: 'The category holds 2 operations',
        operations: 2,
      })
      expect((await categories(token)).has('Продукти')).toBe(true)
      expect((await month(token)).body.total).toBe(2)
    })

    it('moves operations and remembered payees to the other category (REQ-09)', async () => {
      const token = await account()
      const all = await categories(token)
      const food = all.get('Продукти')!
      const car = all.get('Автомобіль')!
      await importRows(token, [SHOP])
      await add(token, expense(food))
      await db.query('UPDATE payee_categories SET "categoryId" = $1 WHERE "userId" = $2', [
        food,
        userId(token),
      ])
      await db.query('UPDATE operations SET "categoryId" = $1 WHERE "userId" = $2 AND type = $3', [
        food,
        userId(token),
        'EXPENSE',
      ])

      const moved = await call('DELETE', `categories/${food}?moveTo=${car}`, token)

      expect(moved.status).toBe(204)
      expect((await categories(token)).has('Продукти')).toBe(false)
      const operations = await db.query(
        'SELECT DISTINCT "categoryId" FROM operations WHERE "userId" = $1',
        [userId(token)],
      )
      expect(operations.rows).toEqual([{ categoryId: car }])
      const payees = await db.query(
        'SELECT "categoryId" FROM payee_categories WHERE "userId" = $1',
        [userId(token)],
      )
      expect(payees.rows).toEqual([{ categoryId: car }])
    })

    it('refuses moveTo that is the same, missing or of another account, changing nothing (REQ-09)', async () => {
      const token = await account()
      const other = await account()
      const food = (await categories(token)).get('Продукти')!
      const foreign = (await categories(other)).get('Продукти')!
      await add(token, expense(food))

      expect((await call('DELETE', `categories/${food}?moveTo=${food}`, token)).status).toBe(422)
      const missing = crypto.randomUUID()
      for (const moveTo of [foreign, missing]) {
        const refused = await call('DELETE', `categories/${food}?moveTo=${moveTo}`, token)

        expect(refused.status).toBe(422)
        expect(refused.body.errors).toEqual({ moveTo: ['Choose another category'] })
        expect(refused.body.error).toBeUndefined()
      }
      expect((await call('DELETE', `categories/${missing}?moveTo=${food}`, token)).status).toBe(404)
      expect((await call('DELETE', `categories/${missing}?moveTo=${foreign}`, token)).status).toBe(
        404,
      )
      expect((await call('DELETE', `categories/${food}?moveTo=nope`, token)).status).toBe(422)
      expect((await categories(token)).has('Продукти')).toBe(true)
      expect((await month(token)).body.data![0].categoryId).toBe(food)
    })

    it('never leaves an operation without a category when one lands while the category goes (REQ-09)', async () => {
      const token = await account()
      const all = await categories(token)
      const car = all.get('Автомобіль')!
      const other = all.get('Продукти')!
      const results = await Promise.all([
        ...Array.from({ length: 6 }, () => add(token, expense(car))),
        call('DELETE', `categories/${car}?moveTo=${other}`, token),
      ])

      for (const { status } of results) {
        expect([201, 204, 422]).toContain(status)
      }

      const rows = await db.query(`SELECT "categoryId" FROM operations WHERE "userId" = $1::uuid`, [
        userId(token),
      ])

      expect(rows.rows.length).toBe(results.filter(({ status }) => status === 201).length)
      for (const row of rows.rows) {
        expect(row.categoryId).toBe(other)
      }
    })
  })

  describe('matches with manual operations', () => {
    it('offers a manual operation of the same type and amount within two days (REQ-18)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      const near = (await add(token, expense(food, { date: '2026-11-07', description: 'Gotivka' })))
        .body
      await add(token, expense(food, { date: '2026-11-08' }))
      await add(token, expense(food, { date: '2026-11-05', amount: '1234.57' }))
      await add(token, { date: '2026-11-05', type: 'income', amount: '1234.56' })

      const [row] = await preview(token, [SHOP])

      expect(row.possibleMatch).toMatchObject({ id: near.id, description: 'Gotivka' })

      const gone = await db.query('SELECT count(*)::int AS n FROM operations WHERE "userId" = $1', [
        userId(token),
      ])
      expect(gone.rows[0].n).toBe(4)
    })

    it('does not offer a match three days away, another amount, another type or a transfer (REQ-18)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      await add(token, expense(food, { date: '2026-11-08' }))
      await add(token, expense(food, { amount: '1234.57' }))
      await add(token, { date: '2026-11-05', type: 'income', amount: '1234.56' })
      await add(token, { date: '2026-11-15', type: 'income', amount: '3000' })

      for (const row of await preview(token, [SHOP, OUT])) {
        expect(row.possibleMatch).toBeNull()
      }
    })

    it('goes by calendar date, whatever the time of day (REQ-18)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      await add(token, expense(food, { date: '2026-11-03' }))

      // 03.11 00:00 and 05.11 12:30: two days though more than 48 hours
      expect((await preview(token, [SHOP]))[0].possibleMatch).not.toBeNull()
    })

    it('pairs two rows with two manual operations closest first, one each (REQ-18)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      const early = (await add(token, expense(food, { date: '2026-11-04' }))).body
      const late = (await add(token, expense(food, { date: '2026-11-06' }))).body
      const second = { ...SHOP, date: '07.11.2026 12:30:00' }

      const rows = await preview(token, [SHOP, second])

      // 05.11 is one day from both; 07.11 is one day from 06.11 and three from 04.11
      expect(rows[0].possibleMatch!.id).toBe(early.id)
      expect(rows[1].possibleMatch!.id).toBe(late.id)

      // One manual operation, two rows: only the closest is asked about
      await call('DELETE', `operations/${early.id}`, token)
      const single = await preview(token, [SHOP, second])
      expect(single[0].possibleMatch!.id).toBe(late.id)
      expect(single[1].possibleMatch).toBeNull()
    })

    it('does not match an imported operation (REQ-18)', async () => {
      const token = await account()
      await importRows(token, [SHOP])

      expect(
        (await preview(token, [{ ...SHOP, date: '06.11.2026 10:00:00' }]))[0].possibleMatch,
      ).toBeNull()
    })

    it('keeps the manual operation and does not ask again when they are the same (REQ-18)', async () => {
      const token = await account()
      const all = await categories(token)
      const food = all.get('Продукти')!
      const manual = (await add(token, expense(food, { description: 'Mine' }))).body
      const rows = await preview(token, [SHOP, SALARY])
      const fallback = all.get('Накопичення')!

      const result = await send(token, rows, fallback, { 0: manual.id! })

      expect(result.body).toEqual({ saved: 1, alreadyImported: 0 })
      const listed = (await month(token)).body.data!
      expect(listed).toHaveLength(2)
      expect(listed.find((item) => item.id === manual.id)).toMatchObject({
        description: 'Mine',
        categoryId: food,
      })
      const again = await preview(token, [SHOP, SALARY])
      expect(again.map((row) => [row.imported, row.possibleMatch])).toEqual([
        [true, null],
        [true, null],
      ])
      // The remembered payee is not taught by a row that was not saved
      const payees = await db.query('SELECT payee FROM payee_categories WHERE "userId" = $1', [
        userId(token),
      ])
      expect(payees.rows.map((row) => row.payee)).not.toContain('vyhadanyi market')
    })

    it('offers the row again once the manual operation it was the same as is deleted (REQ-18)', async () => {
      const token = await account()
      const all = await categories(token)
      const food = all.get('Продукти')!
      const fallback = all.get('Накопичення')!
      const manual = (await add(token, expense(food))).body
      await send(token, await preview(token, [SHOP]), fallback, { 0: manual.id! })

      expect((await call('DELETE', `operations/${manual.id}`, token)).status).toBe(204)

      const rows = await preview(token, [SHOP])
      expect([rows[0].imported, rows[0].possibleMatch]).toEqual([false, null])
      expect((await send(token, rows, fallback)).body).toEqual({ saved: 1, alreadyImported: 0 })
      expect((await month(token)).body.total).toBe(1)
    })

    it('keeps the row skipped when that manual operation is only changed (REQ-18)', async () => {
      const token = await account()
      const all = await categories(token)
      const food = all.get('Продукти')!
      const manual = (await add(token, expense(food))).body
      const sent = await send(token, await preview(token, [SHOP]), food, { 0: manual.id! })
      expect(sent.body).toEqual({ saved: 0, alreadyImported: 0 })

      const changed = await call('PUT', `operations/${manual.id}`, token, {
        date: '2026-12-20',
        type: 'expense',
        amount: '1.00',
        categoryId: food,
      })
      expect(changed.status).toBe(200)

      expect((await preview(token, [SHOP]))[0].imported).toBe(true)
    })

    it('saves both when the person says they differ (REQ-18)', async () => {
      const token = await account()
      const all = await categories(token)
      await add(token, expense(all.get('Продукти')!))

      const rows = await preview(token, [SHOP])
      expect(rows[0].possibleMatch).not.toBeNull()

      expect((await send(token, rows, all.get('Накопичення')!)).body).toEqual({
        saved: 1,
        alreadyImported: 0,
      })
      expect((await month(token)).body.total).toBe(2)
    })

    it('refuses an invalid sameAsOperationId with 409 and saves nothing (REQ-18)', async () => {
      const token = await account()
      const other = await account()
      const all = await categories(token)
      const food = all.get('Продукти')!
      const fallback = all.get('Накопичення')!
      const foreign = (await add(other, expense((await categories(other)).get('Продукти')!))).body
      await importRows(token, [CAFE])
      const imported = (await month(token)).body.data![0]
      const farAway = (await add(token, expense(food, { date: '2026-11-08' }))).body
      const otherAmount = (await add(token, expense(food, { amount: '5' }))).body
      const income = (await add(token, { date: '2026-11-05', type: 'income', amount: '1234.56' }))
        .body
      const good = (await add(token, expense(food))).body
      const rows = await preview(token, [SHOP, SHOP])
      const before = await rowCount(token)

      for (const id of [
        foreign.id,
        imported.id,
        farAway.id,
        otherAmount.id,
        income.id,
        crypto.randomUUID(),
      ]) {
        const result = await send(token, rows, fallback, { 0: id! })
        expect([id, result.status]).toEqual([id, 409])
      }
      // The same operation for two rows
      expect((await send(token, rows, fallback, { 0: good.id!, 1: good.id! })).status).toBe(409)
      // A row of a transfer
      const transfer = await preview(token, [OUT])
      expect((await send(token, transfer, fallback, { 0: good.id! })).status).toBe(409)

      expect(await rowCount(token)).toBe(before)
      expect(await rowCount(token, 'ignored_source_keys')).toBe(0)
    })

    it('refuses sameAsOperationId on a row that is stored already (REQ-18)', async () => {
      const token = await account()
      const all = await categories(token)
      await importRows(token, [SHOP])
      const manual = (await add(token, expense(all.get('Продукти')!))).body
      const rows = await preview(token, [SHOP])

      expect((await send(token, rows, all.get('Накопичення')!, { 0: manual.id! })).status).toBe(409)
    })
  })

  describe('imports', () => {
    const imports = async (token: string): Promise<Body['data']> =>
      (await call('GET', 'imports', token)).body.data

    it('lists imports with date and count, newest first (REQ-19)', async () => {
      const token = await account()
      await importRows(token, [SHOP])
      await importRows(token, [SALARY, CAFE])
      await add(token, { date: '2026-11-07', type: 'income', amount: '1' })

      const listed = await imports(token)

      expect(listed!.map(({ operations }) => operations)).toEqual([2, 1])
      expect(new Date(listed![0].createdAt).getTime()).toBeGreaterThanOrEqual(
        new Date(listed![1].createdAt).getTime(),
      )
      expect(listed![0].id).toMatch(/^[0-9a-f-]{36}$/)
    })

    it('cancels one of two imports and keeps the manual operations (REQ-19)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      await add(token, expense(food))
      await importRows(token, [SHOP])
      await importRows(token, [SALARY, CAFE])
      const [second, first] = (await imports(token))!

      expect((await call('DELETE', `imports/${second.id}`, token)).status).toBe(204)

      const left = (await month(token)).body.data!
      expect(left.map(({ description }) => description).sort()).toEqual(['', 'Vyhadanyi Market'])
      expect((await imports(token))!.map(({ id }) => id)).toEqual([first.id])
      expect((await call('DELETE', `imports/${second.id}`, token)).status).toBe(404)
    })

    it('removes the operations of an import that were changed after it (REQ-19)', async () => {
      const token = await account()
      const car = (await categories(token)).get('Автомобіль')!
      await importRows(token, [SHOP])
      const { id } = (await month(token)).body.data![0]
      await call('PUT', `operations/${id}`, token, {
        date: '2026-12-20',
        type: 'expense',
        amount: '1',
        categoryId: car,
      })

      await call('DELETE', `imports/${(await imports(token))![0].id}`, token)

      expect((await month(token, '2026-12')).body.total).toBe(0)
    })

    it('brings the operations back when the same statement is uploaded again (REQ-19)', async () => {
      const token = await account()
      await importRows(token, [SHOP, SALARY])
      await call('DELETE', `imports/${(await imports(token))![0].id}`, token)
      expect((await month(token)).body.total).toBe(0)

      expect((await importRows(token, [SHOP, SALARY])).body).toEqual({
        saved: 2,
        alreadyImported: 0,
      })
      expect((await month(token)).body.total).toBe(2)
    })

    it('lists the 100 newest imports (REQ-19)', async () => {
      const token = await account()
      const id = userId(token)
      const importId = (n: number): string =>
        `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
      await db.query(
        `INSERT INTO operations (id, "userId", type, amount, "occurredAt", description, "bankCategory", "sourceKey", "importId", "createdAt")
         SELECT gen_random_uuid(), $1::uuid, 'INCOME', 1, now(), '', '', n::text,
           ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, now() - n * interval '1 minute'
         FROM generate_series(1, 105) AS n`,
        [id],
      )

      const listed = (await imports(token)) as { id: string }[]
      const ids = listed.map((item) => item.id)

      expect(listed).toHaveLength(100)
      expect(ids[0]).toBe(importId(1))
      expect(ids).toContain(importId(100))
      for (let n = 101; n <= 105; n++) {
        expect(ids).not.toContain(importId(n))
      }
    })
  })

  describe('another account (INV-1)', () => {
    it('answers foreign ids like missing ones and changes nothing', async () => {
      const first = await account()
      const second = await account()
      const food = (await categories(first)).get('Продукти')!
      const foodOfSecond = (await categories(second)).get('Продукти')!
      const operation = (await add(first, expense(food))).body
      await importRows(first, [SHOP])
      const importId = (await call('GET', 'imports', first)).body.data![0].id

      const put = await call('PUT', `operations/${operation.id}`, second, {
        date: '2026-11-07',
        type: 'expense',
        amount: '1',
        categoryId: foodOfSecond,
      })
      const results = [
        put,
        await call('DELETE', `operations/${operation.id}`, second),
        await call('DELETE', `categories/${food}`, second),
        await call('DELETE', `categories/${foodOfSecond}?moveTo=${food}`, second),
        await call('DELETE', `imports/${importId}`, second),
      ]

      expect(results.map(({ status }) => status)).toEqual([404, 404, 404, 422, 404])
      const stored = (await month(first)).body.data!
      expect(stored).toHaveLength(2)
      expect(stored.find(({ id }) => id === operation.id)).toMatchObject({ amount: '-1234.56' })
      expect((await categories(first)).has('Продукти')).toBe(true)
      expect((await call('GET', 'imports', first)).body.data).toHaveLength(1)
      expect(await rowCount(second, 'ignored_source_keys')).toBe(0)
    })

    it('answers 401 to a guest and 403 to an unconfirmed email', async () => {
      const email = newEmail(`correct${++accounts}`)
      const { body } = await post(app, 'sign-up', signUpBody(email))
      const token = (body as Tokens).accessToken
      const id = crypto.randomUUID()

      for (const [method, path, payload] of [
        ['POST', 'operations', {}],
        ['PUT', `operations/${id}`, {}],
        ['DELETE', `operations/${id}`, undefined],
        ['POST', 'categories', { name: 'x' }],
        ['DELETE', `categories/${id}`, undefined],
        ['GET', 'imports', undefined],
        ['DELETE', `imports/${id}`, undefined],
      ] as const) {
        expect((await call(method, path, undefined, payload)).status).toBe(401)
        expect((await call(method, path, token, payload)).status).toBe(403)
      }
    })
  })

  it('writes no amount, description, category name or card number to the logs (INV-4)', async () => {
    const token = await account()
    const all = await categories(token)
    const row: FixtureRow = {
      date: '07.11.2026 11:11:11',
      category: 'Перекази',
      card: '4149 **** **** 8647',
      description: 'Taiemnyi Oderzhuvach. Коментар: taiemnyi komentar',
      amount: '-7351.29',
    }
    const manual = (
      await add(
        token,
        expense(all.get('Продукти')!, { amount: '7351.29', description: 'taiemnyi opys' }),
      )
    ).body
    const rows = await preview(token, [row])

    await send(token, rows, all.get('Накопичення')!, { 0: manual.id! })
    await send(token, rows, all.get('Накопичення')!, { 0: crypto.randomUUID() })
    await add(token, {
      date: '2026-11-07',
      type: 'expense',
      amount: '7351.2999',
      description: 'taiemnyi',
    })
    await add(token, { date: 'taiemnyi', type: 'income', amount: '7351.29' })
    await call('PUT', `operations/${manual.id}`, token, {
      date: '2026-11-07',
      type: 'expense',
      amount: '7351.29',
      description: 'taiemnyi opys 2',
    })
    await call('POST', 'categories', token, { name: 'Taiemna Katehoriia' })
    await call('POST', 'categories', token, { name: 'Taiemna Katehoriia' })
    await call('POST', 'categories', token, { name: 'x'.repeat(101) })
    await call('DELETE', `categories/${all.get('Продукти')!}`, token)
    await call('DELETE', `categories/${all.get('Продукти')!}?moveTo=${all.get('Продукти')!}`, token)
    await call('GET', 'imports', token)
    await call('DELETE', `imports/${crypto.randomUUID()}`, token)
    await call('DELETE', `operations/${manual.id}`, token)
    await new Promise((resolve) => setTimeout(resolve, 500))

    const logs = app.logs()
    expect(logs).toContain('/api/v1/operations')
    expect(logs).not.toMatch(/(?<![-\w.])7351(?![-\w])|taiemn|Vyhadan|cardLast4|Продукти/i)
    expect(logs).not.toMatch(/(?<![-\w.])8647(?![-\w])/)
  })
})
