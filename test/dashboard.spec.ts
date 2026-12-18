/// <reference types="jest" />

/**
 * API tests of refunds, the month of an income, the search of operations and the dashboard,
 * against the built app. Needs `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`.
 */

import { config } from 'dotenv'
import { Client } from 'pg'

import { type App, type Tokens, latestCode, newEmail, post, signUpBody, startApp } from './helpers'
import { type FixtureRow, statement } from './statement-fixture'

import { Prisma } from '../src/generated/prisma/client'
import { dailyLimit, incomeUsedPercent, kyivDate } from '../src/use-cases/finance/month'

config({ quiet: true })

interface Op {
  id: string
  occurredAt: string
  amount: string
  description: string
  bankCategory: string
  cardLast4: string | null
  type: string
  categoryId: string | null
  isRefund: boolean
  incomeMonth: string | null
  imported?: boolean
}

interface Body extends Partial<Op> {
  data?: (Op & { name: string })[]
  operations?: Op[]
  operationCount?: number
  income?: string
  expenses?: string
  balance?: string
  incomeUsedPercent?: number | null
  dailyLimit?: string | null
  previous?: { expenses: string; difference: string }
  categories?: { categoryId: string | null; amount: string }[]
  totals?: { income: string; expenses: string }
  total?: number
  saved?: number
  errors?: Record<string, string[]>
}

interface Result {
  status: number
  body: Body
}

const money = (value: string): Prisma.Decimal => new Prisma.Decimal(value)

describe('The month on a dashboard', () => {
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
    await db.query('DELETE FROM users WHERE email LIKE $1', ['dash%@example.com'])
    await db.end()
  })

  const account = async (): Promise<string> => {
    const email = newEmail(`dash${++accounts}`)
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

  const add = async (token: string, body: Record<string, unknown>): Promise<Body> => {
    const result = await call('POST', 'operations', token, body)

    expect(result.status).toBe(201)

    return result.body
  }

  const income = (
    token: string,
    amount: string,
    extra: Record<string, unknown> = {},
  ): Promise<Body> => add(token, { date: '2026-11-07', type: 'income', amount, ...extra })

  const expense = (
    token: string,
    categoryId: string,
    amount: string,
    extra: Record<string, unknown> = {},
  ): Promise<Body> =>
    add(token, { date: '2026-11-07', type: 'expense', amount, categoryId, ...extra })

  const dashboard = async (token: string, month = '2026-11'): Promise<Body> =>
    (await call('GET', `dashboard?month=${month}`, token)).body

  const list = (token: string, query: Record<string, string> = {}): Promise<Result> =>
    call('GET', `operations?${new URLSearchParams({ month: '2026-11', ...query })}`, token)

  const amounts = async (token: string, query: Record<string, string>): Promise<string[]> =>
    (await list(token, query)).body.data!.map(({ amount }) => amount).sort()

  const preview = async (token: string, rows: FixtureRow[]): Promise<Op[]> => {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(statement(rows))]), 'statement.xlsx')
    const response = await fetch(`${app.url}/api/v1/imports/preview`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    })

    return ((await response.json()) as Body).operations!
  }

  const importRows = async (token: string, rows: FixtureRow[]): Promise<Result> => {
    const fallback = (await categories(token)).get('Накопичення')!
    const operations = (await preview(token, rows)).map((operation) => ({
      occurredAt: operation.occurredAt,
      cardLast4: operation.cardLast4,
      description: operation.description,
      bankCategory: operation.bankCategory,
      amount: operation.amount,
      categoryId: operation.type === 'expense' ? fallback : null,
    }))

    return call('POST', 'imports', token, { operations })
  }

  describe('refunds', () => {
    it('takes a refund off expenses and its category, not counted as income (REQ-21)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      await income(token, '1000')
      await expense(token, food, '400')

      const named = await income(token, '100', { isRefund: true, categoryId: food })
      expect(named).toMatchObject({ isRefund: true, categoryId: food, amount: '100.00' })
      await income(token, '30', { isRefund: true })

      expect(await dashboard(token)).toMatchObject({
        operationCount: 4,
        income: '1000.00',
        expenses: '270.00',
        balance: '730.00',
        incomeUsedPercent: 27,
        categories: [
          { categoryId: food, amount: '300.00' },
          { categoryId: null, amount: '-30.00' },
        ],
      })
      expect((await list(token)).body.totals).toEqual({ income: '1000.00', expenses: '270.00' })
    })

    it('goes below zero when more came back than was spent (REQ-21)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      await expense(token, food, '50')
      await income(token, '80', { isRefund: true, categoryId: food })

      expect(await dashboard(token)).toMatchObject({
        income: '0.00',
        expenses: '-30.00',
        balance: '30.00',
        incomeUsedPercent: null,
        categories: [{ categoryId: food, amount: '-30.00' }],
      })
    })

    it('refuses a refund that is no income, and a foreign category (REQ-21)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      const foreign = (await categories(await account())).get('Продукти')!
      const base = { date: '2026-11-07', amount: '10' }
      const cases: [Record<string, unknown>, string][] = [
        [{ ...base, type: 'expense', categoryId: food, isRefund: true }, 'isRefund'],
        [{ ...base, type: 'income', isRefund: true, categoryId: foreign }, 'categoryId'],
        [{ ...base, type: 'expense', categoryId: food, incomeMonth: '2026-12' }, 'incomeMonth'],
        [{ ...base, type: 'income', isRefund: true, incomeMonth: '2026-12' }, 'incomeMonth'],
        [{ ...base, type: 'income', incomeMonth: '1999-12' }, 'incomeMonth'],
        [{ ...base, type: 'income', incomeMonth: '2101-01' }, 'incomeMonth'],
      ]

      for (const [body, field] of cases) {
        const result = await call('POST', 'operations', token, body)

        expect([result.status, Object.keys(result.body.errors ?? {})]).toEqual([422, [field]])
      }
      expect((await dashboard(token)).operationCount).toBe(0)
    })

    it('removes the mark and follows a deleted category (REQ-21)', async () => {
      const token = await account()
      const ids = await categories(token)
      const [food, home] = [ids.get('Продукти')!, ids.get('Дім та побут')!]
      const refund = await income(token, '100', { isRefund: true, categoryId: food })

      expect((await call('DELETE', `categories/${food}?moveTo=${home}`, token)).status).toBe(204)
      expect((await dashboard(token)).categories).toEqual([{ categoryId: home, amount: '-100.00' }])

      const plain = await call('PUT', `operations/${refund.id}`, token, {
        date: '2026-11-07',
        type: 'income',
        amount: '100',
        categoryId: home,
        isRefund: false,
      })
      expect(plain.body).toMatchObject({ isRefund: false, categoryId: null })
      expect(await dashboard(token)).toMatchObject({ income: '100.00', categories: [] })
    })

    it('keeps the mark of an imported operation and does not add it again (REQ-21)', async () => {
      const token = await account()
      const description = `Vyhadane Povernennia ${'x'.repeat(600)}`
      const rows: FixtureRow[] = [
        {
          date: '10.11.2026 09:00:00',
          category: 'Зарахування',
          description,
          amount: '250.00',
        },
      ]
      await importRows(token, rows)
      const [saved] = (await list(token)).body.data!
      const change = { date: '2026-11-10', type: 'income', amount: '250', isRefund: true }

      // A description from a statement may stay as long as it is, but not be typed anew
      const marked = await call('PUT', `operations/${saved.id}`, token, {
        ...change,
        description,
      })
      expect(marked.status).toBe(200)
      expect(marked.body).toMatchObject({ isRefund: true, description })

      const longer = await call('PUT', `operations/${saved.id}`, token, {
        ...change,
        description: `${description}y`,
      })
      expect([longer.status, Object.keys(longer.body.errors ?? {})]).toEqual([422, ['description']])

      expect((await preview(token, rows))[0].imported).toBe(true)
    })
  })

  describe('the month of an income', () => {
    it('counts and lists a moved income in that month only (REQ-22)', async () => {
      const token = await account()
      const salary = await income(token, '40000', {
        date: '2026-11-27',
        incomeMonth: '2026-12',
      })
      expect(salary).toMatchObject({ incomeMonth: '2026-12', occurredAt: '2026-11-27T00:00:00' })

      expect(await dashboard(token, '2026-12')).toMatchObject({ income: '40000.00' })
      expect(await dashboard(token, '2026-11')).toMatchObject({ income: '0.00' })
      expect((await list(token)).body.total).toBe(0)
      expect((await list(token, { month: '2026-12' })).body.total).toBe(1)

      // The month of its own date is no move
      const back = await call('PUT', `operations/${salary.id}`, token, {
        date: '2026-11-27',
        type: 'income',
        amount: '40000',
        incomeMonth: '2026-11',
      })
      expect(back.body.incomeMonth).toBeNull()
      expect((await list(token)).body.total).toBe(1)
    })

    it('moves a saved income, and keeps what a change does not send (REQ-22)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      const base = { date: '2026-11-07', type: 'income', amount: '100' }
      const salary = await income(token, '100')
      const refund = await income(token, '100', { isRefund: true, categoryId: food })
      const put = (id: string, body: Record<string, unknown>): Promise<Result> =>
        call('PUT', `operations/${id}`, token, body)

      expect((await put(salary.id!, { ...base, incomeMonth: '2026-12' })).status).toBe(200)
      expect(await dashboard(token, '2026-12')).toMatchObject({ income: '100.00' })

      // A form that knows neither field changes the values and nothing else
      expect((await put(salary.id!, base)).body).toMatchObject({ incomeMonth: '2026-12' })
      expect((await put(refund.id!, base)).body).toMatchObject({
        isRefund: true,
        categoryId: food,
      })

      expect((await put(salary.id!, { ...base, incomeMonth: null })).body.incomeMonth).toBeNull()
      // A change of type drops what the new one cannot have
      expect(
        (await put(refund.id!, { ...base, type: 'expense', categoryId: food })).body,
      ).toMatchObject({ isRefund: false, incomeMonth: null })
    })
  })

  describe('search and filters', () => {
    it('lists only what fits, with the totals of the whole month (REQ-24)', async () => {
      const token = await account()
      const ids = await categories(token)
      const [food, home] = [ids.get('Продукти')!, ids.get('Дім та побут')!]
      await expense(token, food, '100', { description: 'Вигаданий Ринок' })
      await expense(token, home, '250.50', { description: 'знижка 50% тут' })
      await expense(token, home, '99.99', { description: 'file_name' })
      await income(token, '100', { description: 'вигадана зарплата' })

      expect(await amounts(token, { categoryId: food })).toEqual(['-100.00'])
      expect(await amounts(token, { amountFrom: '100', amountTo: '100' })).toEqual([
        '-100.00',
        '100.00',
      ])
      expect(await amounts(token, { amountFrom: '100.01' })).toEqual(['-250.50'])
      expect(await amounts(token, { amountTo: '99.99' })).toEqual(['-99.99'])
      expect(await amounts(token, { search: 'вИГАДАН' })).toEqual(['-100.00', '100.00'])
      expect(await amounts(token, { search: '%' })).toEqual(['-250.50'])
      expect(await amounts(token, { search: '_' })).toEqual(['-99.99'])
      expect(await amounts(token, { search: 'вигадан', categoryId: food })).toEqual(['-100.00'])

      const none = await list(token, { search: 'nothing' })
      expect(none.body).toMatchObject({
        total: 0,
        data: [],
        totals: { income: '100.00', expenses: '450.49' },
      })
    })

    it('refuses wrong bounds (REQ-24)', async () => {
      const token = await account()
      const cases: [Record<string, string>, string][] = [
        [{ amountFrom: '10', amountTo: '9' }, 'amountTo'],
        [{ amountFrom: 'ten' }, 'amountFrom'],
        [{ search: 'x'.repeat(101) }, 'search'],
      ]

      for (const [query, field] of cases) {
        const result = await list(token, query)

        expect([result.status, Object.keys(result.body.errors ?? {})]).toEqual([422, [field]])
      }
    })
  })

  describe('the dashboard', () => {
    it('compares with the month before, transfers left out (REQ-25–REQ-30)', async () => {
      const token = await account()
      const food = (await categories(token)).get('Продукти')!
      await expense(token, food, '500', { date: '2026-10-31' })
      await expense(token, food, '400')
      await income(token, '200')
      await importRows(token, [
        {
          date: '15.11.2026 10:00:00',
          category: 'Переказ на свою картку',
          description: 'Na svoiu kartku',
          amount: '-3000.00',
        },
      ])

      expect(await dashboard(token)).toEqual({
        operationCount: 3,
        income: '200.00',
        expenses: '400.00',
        balance: '-200.00',
        incomeUsedPercent: 200,
        dailyLimit: null,
        previous: { expenses: '500.00', difference: '-100.00' },
        categories: [{ categoryId: food, amount: '400.00' }],
      })
      expect((await dashboard(token, '2026-10')).previous).toEqual({
        expenses: '0.00',
        difference: '500.00',
      })
    })

    it('gives a daily limit for the current month (REQ-29)', async () => {
      const token = await account()
      const today = kyivDate(new Date())
      const food = (await categories(token)).get('Продукти')!
      await income(token, '300', { date: today })
      await expense(token, food, '100', { date: today })
      const month = today.slice(0, 7)

      expect((await dashboard(token, month)).dailyLimit).toBe(
        dailyLimit(money('200'), month, today)!.toFixed(2),
      )
    })

    it('shows another account nothing (INV-1)', async () => {
      const owner = await account()
      const food = (await categories(owner)).get('Продукти')!
      await expense(owner, food, '10', { description: 'svoie' })
      const other = await account()

      expect(await dashboard(other)).toMatchObject({ operationCount: 0, expenses: '0.00' })
      expect((await list(other, { categoryId: food })).body).toMatchObject({
        total: 0,
        data: [],
      })
      expect((await call('GET', 'dashboard?month=2026-11')).status).toBe(401)
    })

    it('keeps the search out of the logs (INV-4)', async () => {
      const token = await account()
      await list(token, { search: 'Taiemnyi', amountFrom: '7351' })
      await list(token, { search: 'Sekretnyi', amountFrom: 'x' })
      await list('', { search: 'Prykhovanyi' })
      await dashboard(token)
      await fetch(`${app.url}/api/v1/dashboard?month=2026-11`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Referer: 'http://localhost/operations?month=2026-11&search=Zvidky',
        },
      })

      const logs = app.logs()
      expect(logs).toContain('/api/v1/operations')
      expect(logs).not.toMatch(/Taiemnyi|Sekretnyi|Prykhovanyi|Zvidky|amountFrom=|search=/)
    })
  })

  describe('rules of the month', () => {
    it('shares the balance over the days left, today included (REQ-29)', () => {
      const limit = (balance: string, month: string, today: string): string | null =>
        dailyLimit(money(balance), month, today)?.toFixed(2) ?? null

      expect(limit('300', '2026-11', '2026-11-28')).toBe('100.00')
      expect(limit('100', '2026-11', '2026-11-28')).toBe('33.33')
      expect(limit('-5', '2026-11', '2026-11-28')).toBe('0.00')
      expect(limit('300', '2026-10', '2026-11-28')).toBeNull()
      expect(limit('300', '2026-12', '2026-11-28')).toBeNull()
    })

    it('tells today in Kyiv (REQ-29)', () => {
      expect(kyivDate(new Date('2026-11-30T22:30:00Z'))).toBe('2026-12-01')
      expect(kyivDate(new Date('2026-06-30T20:59:00Z'))).toBe('2026-06-30')
    })

    it('gives a whole percentage, never below zero (REQ-28)', () => {
      expect(incomeUsedPercent(money('1000'), money('1500'))).toBe(150)
      expect(incomeUsedPercent(money('1000'), money('-30'))).toBe(0)
      expect(incomeUsedPercent(money('0'), money('30'))).toBeNull()
    })
  })
})
