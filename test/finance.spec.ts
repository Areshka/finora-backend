/// <reference types="jest" />

/**
 * API tests of statement import and the month list against the built app.
 * Needs `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`. All statements are made up.
 */

import { randomBytes } from 'crypto'

import { config } from 'dotenv'
import { Client } from 'pg'

import { type App, type Tokens, latestCode, newEmail, post, signUpBody, startApp } from './helpers'
import {
  BALANCE,
  CARD,
  type FixtureRow,
  statement,
  statementRow,
  HEADERS,
  workbook,
  cell,
  rawWorkbook,
} from './statement-fixture'

config({ quiet: true })

const STARTING = [
  'Продукти',
  'Комунальні',
  'Автомобіль',
  'Дитина',
  'Оренда / Іпотека',
  "Інтернет та зв'язок",
  'Підписки',
  'Кредити / Борги',
  "Здоров'я та аптека",
  'Одяг та взуття',
  'Розваги та відпочинок',
  'Краса та догляд',
  'Дім та побут',
  'Подарунки',
  'Накопичення',
  'Непередбачені витрати',
  'Тварини',
]

const NOT_A_STATEMENT = 'This file is not a PrivatBank statement'
const UNREADABLE_ROW = 'A row of the statement could not be read'

interface Operation {
  id?: string
  occurredAt: string
  cardLast4: string | null
  description: string
  bankCategory: string
  amount: string
  type: 'expense' | 'income' | 'transfer'
  categoryId: string | null
  imported?: boolean
}

interface Body {
  data?: (Operation & { name: string })[]
  page?: number
  pageSize?: number
  total?: number
  totals?: { income: string; expenses: string }
  operations?: Operation[]
  skippedForeignCurrency?: number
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
const CASH: FixtureRow = {
  date: '12.11.2026 18:00:00',
  category: 'Зняття готівки',
  description: 'Vyhadanyi Bankomat',
  amount: '-500.00',
}
const OUT: FixtureRow = {
  date: '15.11.2026 10:00:00',
  category: 'Переказ на свою картку',
  description: 'На свою картку *2222',
  amount: '-3000.00',
}
const IN: FixtureRow = {
  date: '15.11.2026 10:00:00',
  category: 'Зарахування зі своєї картки',
  card: '5168 **** **** 2222',
  description: 'Зі своєї картки *1111',
  amount: '3000.00',
}
const utility = (month: string, comment: string, amount: string): FixtureRow => ({
  date: `20.${month}.2026 08:00:00`,
  category: 'Платежі за реквізитами',
  description: `Vyhadanyi Postachalnyk. Коментар: ${comment}`,
  amount,
})

describe('Statement import', () => {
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
    await db.query('DELETE FROM users WHERE email LIKE $1', ['finance%@example.com'])
    await db.end()
  })

  const signUp = async (): Promise<Tokens & { email: string }> => {
    const email = newEmail(`finance${++accounts}`)
    const { body } = await post(app, 'sign-up', signUpBody(email))

    return { email, ...(body as Tokens) }
  }

  /** The access token of a new account with a confirmed email. */
  const account = async (): Promise<string> => {
    const { email, accessToken } = await signUp()
    const { body } = await post(
      app,
      'verify-email',
      { code: await latestCode(email) },
      { token: accessToken },
    )

    return body.accessToken!
  }

  const call = async (path: string, token?: string, init: RequestInit = {}): Promise<Result> => {
    const response = await fetch(`${app.url}/api/v1/${path}`, {
      ...init,
      headers: { ...init.headers, ...(token && { Authorization: `Bearer ${token}` }) },
    })

    return { status: response.status, body: (await response.json()) as Body }
  }

  const preview = (token: string | undefined, file: Buffer): Promise<Result> => {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(file)]), 'statement.xlsx')

    return call('imports/preview', token, { method: 'POST', body: form })
  }

  const confirm = (token: string | undefined, operations: unknown): Promise<Result> =>
    call('imports', token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operations }),
    })

  const month = (token: string | undefined, value = '2026-11', page = ''): Promise<Result> =>
    call(`operations?month=${value}${page && `&page=${page}`}`, token)

  const categories = async (token: string): Promise<Map<string, string>> => {
    const { body } = await call('categories', token)

    return new Map(body.data!.map(({ name, id }) => [name, id!]))
  }

  /** The previewed list as the web app sends it back, with `fallback` where one is missing. */
  const reviewed = (operations: Operation[], fallback: string): unknown[] =>
    operations.map((operation) => ({
      occurredAt: operation.occurredAt,
      cardLast4: operation.cardLast4,
      description: operation.description,
      bankCategory: operation.bankCategory,
      amount: operation.amount,
      categoryId:
        operation.categoryId ?? (operation.type === 'expense' && fallback ? fallback : null),
    }))

  const importFile = async (token: string, rows: FixtureRow[]): Promise<Result> => {
    const fallback = (await categories(token)).get('Накопичення')!
    const { body } = await preview(token, statement(rows))

    return confirm(token, reviewed(body.operations!, fallback))
  }

  const count = async (token: string): Promise<number> => {
    const { id } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
    const { rows } = await db.query(
      'SELECT count(*)::int AS n FROM operations WHERE "userId" = $1',
      [id],
    )

    return rows[0].n
  }

  it('answers a guest with 401 (REQ-01)', async () => {
    for (const result of [
      await call('categories'),
      await preview(undefined, statement([SHOP])),
      await confirm(undefined, []),
      await month(undefined),
    ]) {
      expect(result.status).toBe(401)
    }
  })

  it('answers an unconfirmed email with 403 and reads nothing (INV-1)', async () => {
    const { accessToken, email } = await signUp()

    for (const result of [
      await call('categories', accessToken),
      await preview(accessToken, statement([SHOP])),
      await confirm(accessToken, []),
      await month(accessToken),
    ]) {
      expect(result.status).toBe(403)
    }

    const { rows } = await db.query(
      'SELECT count(*)::int AS n FROM categories c JOIN users u ON u.id = c."userId" WHERE u.email = $1',
      [email],
    )
    expect(rows[0].n).toBe(0)
  })

  it('makes the starting categories once, even for parallel requests (REQ-06)', async () => {
    const token = await account()
    const results = await Promise.all(Array.from({ length: 8 }, () => call('categories', token)))

    for (const { status, body } of results) {
      expect(status).toBe(200)
      expect(body.data!.map(({ name }) => name)).toEqual(STARTING)
    }
    expect((await categories(token)).size).toBe(STARTING.length)
  })

  it('lists every operation of several cards and saves nothing (REQ-10, 14, 20)', async () => {
    const token = await account()
    const ids = await categories(token)
    const { status, body } = await preview(token, statement([IN, OUT, CASH, SALARY, SHOP]))

    expect(status).toBe(200)
    expect(body.skippedForeignCurrency).toBe(0)
    expect(body.operations).toEqual([
      expect.objectContaining({ type: 'transfer', cardLast4: '2222', categoryId: null }),
      expect.objectContaining({ type: 'transfer', cardLast4: '1111', categoryId: null }),
      expect.objectContaining({ type: 'expense', amount: '-500.00', categoryId: null }),
      expect.objectContaining({ type: 'income', amount: '40000.00', categoryId: null }),
      {
        occurredAt: '2026-11-05T12:30:00',
        cardLast4: '1111',
        description: 'Vyhadanyi Market',
        bankCategory: 'Супермаркети та продукти',
        amount: '-1234.56',
        type: 'expense',
        categoryId: ids.get('Продукти'),
        imported: false,
      },
    ])
    expect(await count(token)).toBe(0)
  })

  it('suggests a starting category after it is renamed', async () => {
    const token = await account()
    const id = (await categories(token)).get('Продукти')
    const renamed = await call(`categories/${id}`, token, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Yizha', icon: null, color: 1 }),
    })
    expect(renamed.status).toBe(200)

    const { body } = await preview(token, statement([SHOP]))

    expect(body.operations).toEqual([expect.objectContaining({ categoryId: id })])
  })

  it('leaves out rows of a card not in hryvnias and says how many (REQ-10)', async () => {
    const token = await account()
    const { body } = await preview(
      token,
      statement([SHOP, { ...SHOP, currency: 'USD' }, { ...CASH, currency: 'EUR' }]),
    )

    expect(body.operations).toHaveLength(1)
    expect(body.skippedForeignCurrency).toBe(2)
  })

  it.each([
    ['another spreadsheet', workbook([['Name'], ['Qty', 'Price']], 'Sheet1'), NOT_A_STATEMENT],
    ['a sheet with other headers', workbook([['t'], ['Дата', 'Сума']]), NOT_A_STATEMENT],
    ['a text file', Buffer.from('Дата;Сума\n01.11.2026;-1'), NOT_A_STATEMENT],
    ['an empty file', Buffer.alloc(0), NOT_A_STATEMENT],
    ['a damaged file', statement([SHOP]).subarray(0, 600), NOT_A_STATEMENT],
    [
      'a row with a bad date',
      statement([SHOP, { ...CASH, date: '31.11.2026 10:00:00' }]),
      UNREADABLE_ROW,
    ],
    ['a row with a bad amount', statement([SHOP, { ...CASH, amount: 'п’ять' }]), UNREADABLE_ROW],
    ['a row with a bad card', statement([{ ...SHOP, card: 'готівка' }]), UNREADABLE_ROW],
    [
      'a row without a currency',
      workbook([['t'], HEADERS, statementRow({ ...SHOP, currency: '' })]),
      UNREADABLE_ROW,
    ],
  ])('lists nothing from %s (REQ-11)', async (_name, file, error) => {
    const token = await account()
    const { status, body } = await preview(token, file)

    expect(status).toBe(422)
    expect(body.error).toBe(error)
    expect(body.operations).toBeUndefined()
    expect(await count(token)).toBe(0)
  })

  it('refuses a file over 5 MB and a request without a file (REQ-11)', async () => {
    const token = await account()

    const large = await preview(token, Buffer.alloc(5 * 1024 * 1024 + 1))
    expect(large.status).toBe(413)
    expect(large.body.error).toBe('File too large')

    const none = await call('imports/preview', token, { method: 'POST', body: new FormData() })
    expect(none.status).toBe(422)
    expect(none.body.error).toBe(NOT_A_STATEMENT)
  })

  it.each([
    [
      'a cell at the far corner of the sheet',
      rawWorkbook(
        `<row r="1">${cell('A1', 'a')}</row><row r="1048576">${cell('XFD1048576', 'b')}</row>`,
      ),
    ],
    [
      'thousands of rows as wide as a sheet can be',
      rawWorkbook(
        Array.from(
          { length: 5000 },
          (_, row) => `<row r="${row + 1}">${cell(`XFD${row + 1}`, 'b')}</row>`,
        ).join(''),
      ),
    ],
    [
      'a sheet that unpacks to 40 MB',
      rawWorkbook(`<row r="1">${cell('A1', 'a'.repeat(40 * 1024 * 1024))}</row>`),
    ],
  ])(
    'refuses a small file with %s and keeps answering (REQ-11)',
    async (_name, file) => {
      const token = await account()
      expect(file.length).toBeLessThan(5 * 1024 * 1024)

      const { status, body } = await preview(token, file)

      expect(status).toBe(413)
      expect(body.error).toBe('File too large')
      expect((await preview(token, statement([SHOP]))).status).toBe(200)
    },
    60_000,
  )

  it('saves every new operation, keeping no balance and only four digits (REQ-12)', async () => {
    const token = await account()
    const { status, body } = await importFile(token, [IN, OUT, CASH, SALARY, SHOP])

    expect(status).toBe(200)
    expect(body).toEqual({ saved: 5, alreadyImported: 0 })

    const { body: listed } = await month(token)
    expect(listed.data).toHaveLength(5)

    const { id } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
    const { rows } = await db.query('SELECT * FROM operations WHERE "userId" = $1', [id])
    const stored = JSON.stringify(rows)
    expect(stored).not.toContain(BALANCE)
    expect(stored).not.toContain(CARD)
    expect(stored).not.toContain('4149')
    expect(new Set(rows.map((row) => row.importId)).size).toBe(1)
  })

  it('saves none of a list with an invalid operation (REQ-12)', async () => {
    const token = await account()
    const fallback = (await categories(token)).get('Продукти')!
    const { body } = await preview(token, statement([SHOP, CASH]))
    const list = reviewed(body.operations!, fallback) as Record<string, unknown>[]

    for (const bad of [
      { amount: '-5' },
      { occurredAt: '2026-02-30T10:00:00' },
      { description: 'a\u0000b' },
    ]) {
      const result = await confirm(token, [list[0], { ...list[1], ...bad }])
      expect(result.status).toBe(422)
    }
    expect((await confirm(token, [])).status).toBe(422)
    expect(await count(token)).toBe(0)
  })

  it('does not save an operation twice (REQ-13)', async () => {
    const token = await account()
    await importFile(token, [SALARY, SHOP])

    const again = await preview(token, statement([SALARY, SHOP]))
    expect(again.body.operations!.map(({ imported }) => imported)).toEqual([true, true])
    // An operation saved before needs no category
    const confirmed = await confirm(token, reviewed(again.body.operations!, ''))
    expect(confirmed.body).toEqual({ saved: 0, alreadyImported: 2 })

    const overlapping = await importFile(token, [CASH, SALARY, SHOP])
    expect(overlapping.body).toEqual({ saved: 1, alreadyImported: 2 })
    expect(await count(token)).toBe(3)
  })

  it('saves once when confirmed twice at the same moment (REQ-13)', async () => {
    const token = await account()
    const fallback = (await categories(token)).get('Продукти')!
    const { body } = await preview(token, statement([SALARY, SHOP]))
    const list = reviewed(body.operations!, fallback)

    const results = await Promise.all(Array.from({ length: 4 }, () => confirm(token, list)))

    expect(results.map(({ status }) => status)).toEqual([200, 200, 200, 200])
    expect(results.reduce((sum, result) => sum + result.body.saved!, 0)).toBe(2)
    expect(await count(token)).toBe(2)
  })

  it('saves both of two equal rows once, and only the third one later (REQ-13)', async () => {
    const token = await account()

    expect((await importFile(token, [SHOP, SHOP])).body).toEqual({ saved: 2, alreadyImported: 0 })
    expect((await importFile(token, [SHOP, SHOP])).body).toEqual({ saved: 0, alreadyImported: 2 })

    const { body } = await preview(token, statement([SHOP, SHOP, SHOP]))
    expect(body.operations!.map(({ imported }) => imported)).toEqual([true, true, false])
    expect((await importFile(token, [SHOP, SHOP, SHOP])).body).toEqual({
      saved: 1,
      alreadyImported: 2,
    })
  })

  it('counts an own-card transfer as neither expense nor income (REQ-14, 23)', async () => {
    const token = await account()
    await importFile(token, [IN, OUT, CASH, SALARY, SHOP])
    // One side only
    await importFile(token, [{ ...OUT, date: '16.11.2026 10:00:00' }])

    const { body } = await month(token)
    expect(body.totals).toEqual({ income: '40000.00', expenses: '1734.56' })
    expect(body.data!.filter(({ type }) => type === 'transfer')).toHaveLength(3)
  })

  it('suggests the remembered category of a payee before the bank one (REQ-15, 17)', async () => {
    const token = await account()
    const ids = await categories(token)

    const first = await preview(token, statement([SHOP, utility('10', 'o/r 000111', '-800.00')]))
    expect(first.body.operations!.map(({ categoryId }) => categoryId)).toEqual([
      ids.get('Продукти'),
      null,
    ])

    const [shop, bill] = reviewed(first.body.operations!, ids.get('Комунальні')!) as object[]
    await confirm(token, [{ ...shop, categoryId: ids.get('Подарунки') }, bill])

    // Another month, another comment, other letter case
    const next = await preview(
      token,
      statement([
        { ...SHOP, date: '05.12.2026 12:30:00', description: 'VYHADANYI MARKET' },
        utility('12', 'o/r 000222', '-900.00'),
      ]),
    )
    expect(next.body.operations!.map(({ categoryId }) => categoryId)).toEqual([
      ids.get('Подарунки'),
      ids.get('Комунальні'),
    ])
  })

  it.each([
    ['Супермаркети та продукти', 'Продукти'],
    ['Аптеки', "Здоров'я та аптека"],
    ['АЗС', 'Автомобіль'],
    ['Авто', 'Автомобіль'],
    ['Освіта', 'Дитина'],
    ['Медичні послуги', 'Дитина'],
    ['Книги та канцтовари', 'Дитина'],
    ['Ресторани, кафе, бари', 'Розваги та відпочинок'],
    ['Розваги', 'Розваги та відпочинок'],
    ['Комуналка та Інтернет', "Інтернет та зв'язок"],
    ['Поповнення мобільного', "Інтернет та зв'язок"],
    ['Цифрові товари', 'Підписки'],
    ['Краса', 'Краса та догляд'],
    ['Дім та ремонт', 'Дім та побут'],
    ['Тварини', 'Тварини'],
    ['Кредити', 'Кредити / Борги'],
    ['Перекази', undefined],
    ['Послуги', undefined],
    ['Зняття готівки', undefined],
  ])('suggests for the bank category %s: %s (REQ-15)', async (category, name) => {
    const token = await account()
    const ids = await categories(token)
    const { body } = await preview(token, statement([{ ...SHOP, category }]))

    expect(body.operations![0].categoryId).toBe(name ? ids.get(name) : null)
  })

  it('saves nothing while an expense has no category (REQ-16)', async () => {
    const token = await account()
    const { body } = await preview(token, statement([SALARY, CASH]))

    const result = await confirm(token, reviewed(body.operations!, ''))

    expect(result.status).toBe(422)
    expect(result.body.errors).toEqual({ 'operations.1.categoryId': ['Choose a category'] })
    expect(await count(token)).toBe(0)
  })

  it('saves nothing with a category of another account (INV-1)', async () => {
    const other = await account()
    const foreign = (await categories(other)).get('Продукти')!
    const token = await account()
    const own = (await categories(token)).get('Продукти')!
    const { body } = await preview(token, statement([SALARY, SHOP, CASH]))
    const list = reviewed(body.operations!, own) as object[]

    // On an income too, where a category would not be kept
    for (const row of [0, 2]) {
      const result = await confirm(
        token,
        list.map((item, index) => (index === row ? { ...item, categoryId: foreign } : item)),
      )

      expect(result.status).toBe(422)
      expect(result.body.errors).toEqual({ [`operations.${row}.categoryId`]: ['Unknown category'] })
    }
    expect(await count(token)).toBe(0)
  })

  it('shows each account only its own operations (INV-1)', async () => {
    const first = await account()
    const second = await account()
    await importFile(first, [SHOP])

    expect((await month(second)).body.data).toEqual([])
    // What another account saved does not make a row imported
    const { body } = await preview(second, statement([SHOP]))
    expect(body.operations![0].imported).toBe(false)
  })

  it('lists one month, newest first, and an empty month (REQ-23)', async () => {
    const token = await account()
    await importFile(token, [
      { ...SHOP, date: '01.11.2026 00:00:00' },
      { ...CASH, date: '30.11.2026 23:59:59' },
      SALARY,
      { ...SHOP, date: '31.10.2026 23:59:59' },
      { ...SHOP, date: '01.12.2026 00:00:00' },
    ])

    const { body } = await month(token)
    expect(body.data!.map(({ occurredAt }) => occurredAt)).toEqual([
      '2026-11-30T23:59:59',
      '2026-11-10T09:00:00',
      '2026-11-01T00:00:00',
    ])
    expect((await month(token, '2026-09')).body).toEqual({
      data: [],
      page: 1,
      pageSize: 25,
      total: 0,
      totals: { income: '0.00', expenses: '0.00' },
    })
    expect((await month(token, '2026-13')).status).toBe(422)
  })

  describe('pages of a month of 60 operations (REQ-23)', () => {
    // 30 expenses of 1..30, 20 incomes of 100 each, 10 own-card transfers; one minute apart
    const rows: FixtureRow[] = Array.from({ length: 60 }, (_, index) => {
      const date = `10.11.2026 ${String(Math.floor(index / 60) + 8).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}:00`
      if (index < 30)
        return {
          ...SHOP,
          date,
          description: `Vyhadanyi Market ${index}`,
          amount: `-${index + 1}.00`,
        }
      if (index < 50)
        return { ...SALARY, date, description: `Vyhadana Zarplata ${index}`, amount: '100.00' }

      return { ...OUT, date, description: `На свою картку *22${index}`, amount: '-7.00' }
    })
    let token: string

    beforeAll(async () => {
      token = await account()
      expect((await importFile(token, rows)).body.saved).toBe(60)
    }, 30_000)

    it('returns pages of 25, 25 and 10 with the totals of all 60', async () => {
      const pages = [
        await month(token, '2026-11', '1'),
        await month(token, '2026-11', '2'),
        await month(token, '2026-11', '3'),
      ]

      expect(pages.map(({ body }) => body.data!.length)).toEqual([25, 25, 10])
      for (const { status, body } of pages) {
        expect(status).toBe(200)
        expect(body.total).toBe(60)
        expect(body.pageSize).toBe(25)
        expect(body.totals).toEqual({ income: '2000.00', expenses: '465.00' })
      }
      expect(pages.map(({ body }) => body.page)).toEqual([1, 2, 3])

      const times = pages.flatMap(({ body }) => body.data!.map(({ occurredAt }) => occurredAt))
      expect(new Set(times).size).toBe(60)
      expect([...times].sort().reverse()).toEqual(times)
    })

    it('defaults to page 1 and answers beyond the last page with an empty list', async () => {
      const first = await month(token)
      expect(first.body.page).toBe(1)
      expect(first.body.data).toHaveLength(25)

      const far = await month(token, '2026-11', '99')
      expect(far.status).toBe(200)
      expect(far.body.data).toEqual([])
      expect(far.body.total).toBe(60)
    })

    it('keeps the order stable when operations share one second', async () => {
      const same = await account()
      const equal = Array.from({ length: 30 }, (_, index) => ({
        ...SHOP,
        description: `Vyhadanyi Market ${index}`,
        amount: `-${index + 1}.00`,
      }))
      expect((await importFile(same, equal)).body.saved).toBe(30)

      const first = await month(same, '2026-11', '1')
      const second = await month(same, '2026-11', '2')
      const ids = [...first.body.data!, ...second.body.data!].map(({ id }) => id)

      expect(ids).toHaveLength(30)
      expect(new Set(ids).size).toBe(30)
      expect([...ids].sort()).toEqual(ids)
    })

    it('rejects a bad page', async () => {
      for (const page of ['0', 'abc', '-1', '1.5']) {
        expect((await month(token, '2026-11', page)).status).toBe(422)
      }
    })

    it('shows nothing of it to another account (INV-1)', async () => {
      const { status, body } = await month(await account(), '2026-11', '1')

      expect(status).toBe(200)
      expect(body).toEqual({
        data: [],
        page: 1,
        pageSize: 25,
        total: 0,
        totals: { income: '0.00', expenses: '0.00' },
      })
    })
  })

  it('saves and remembers a payee longer than the key can hold (REQ-17)', async () => {
    const token = await account()
    const ids = await categories(token)
    // Random, so that the index cannot compress it under its limit
    const description = randomBytes(2500).toString('hex')
    const long = { ...SHOP, description }

    expect((await importFile(token, [long])).body).toEqual({ saved: 1, alreadyImported: 0 })

    const next = await preview(
      token,
      statement([{ ...long, date: '05.12.2026 12:30:00', category: 'Перекази' }]),
    )
    expect(next.body.operations![0].categoryId).toBe(ids.get('Продукти'))
  })

  it('takes a long statement', async () => {
    const token = await account()
    const rows = Array.from({ length: 1500 }, (_, index) => ({
      ...SHOP,
      amount: `-${index + 1}.00`,
      description: `Vyhadanyi Market ${index}. Коментар: ${'x'.repeat(100)}`,
    }))

    expect((await importFile(token, rows)).body).toEqual({ saved: 1500, alreadyImported: 0 })
    expect(await count(token)).toBe(1500)
  })

  it('writes no amount, description, card number or balance to the logs (INV-4)', async () => {
    const token = await account()
    const rows = [
      {
        date: '07.11.2026 11:11:11',
        category: 'Перекази',
        card: '4149 **** **** 8647',
        description: 'Taiemnyi Oderzhuvach. Коментар: taiemnyi komentar',
        amount: '-7351.29',
      },
    ]
    const fallback = (await categories(token)).get('Продукти')!
    const { body } = await preview(token, statement(rows))
    const list = reviewed(body.operations!, fallback) as Record<string, unknown>[]

    await confirm(token, reviewed(body.operations!, ''))
    await confirm(token, [{ ...list[0], amount: '-7351.2' }])
    await confirm(token, list[0])
    await confirm(token, list)
    await month(token)
    await month(token, '2026-11', '2')
    await preview(token, statement([{ ...rows[0], date: 'taiemnyi' }]))
    await call('imports', token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"operations": [{"amount": "-7351.29" taiemnyi',
    })
    await new Promise((resolve) => setTimeout(resolve, 500))

    const logs = app.logs()
    expect(logs).toContain('/api/v1/imports')
    // Amounts with their decimals and the card digits on their own: a bare run of four digits
    // can occur in a random id
    expect(logs).not.toMatch(/7351\.2|1234\.56|40000\.00|taiemn|Vyhadan|cardLast4/i)
    expect(logs).not.toMatch(/(?<![-\w.])8647(?![-\w])/)
    expect(logs).not.toContain(BALANCE)
  })
})
