/**
 * Made-up PrivatBank statements with the layout of the real export: one sheet `Виписки`, text
 * cells only and no default cell style. No real operation belongs here.
 */

import { crc32, deflateRawSync } from 'zlib'

export interface FixtureRow {
  date: string
  category: string
  card?: string
  description: string
  amount: string
  currency?: string
}

export const HEADERS = [
  'Дата',
  'Категорія',
  'Картка',
  'Опис операції',
  'Сума в валюті картки',
  'Валюта картки',
  'Сума в валюті транзакції',
  'Валюта транзакції',
  'Залишок на кінець періоду',
  'Валюта залишку',
]

export const CARD = '4149 **** **** 1111'
export const BALANCE = '98765.43'

const escape = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const zip = (files: Record<string, string>): Buffer => {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0

  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content)
    const packed = deflateRawSync(data)
    const fileName = Buffer.from(name)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(fileName.length, 26)

    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    local.copy(entry, 6, 4, 30)
    entry.writeUInt32LE(offset, 42)

    locals.push(local, fileName, packed)
    central.push(entry, fileName)
    offset += local.length + fileName.length + packed.length
  }

  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)

  return Buffer.concat([...locals, directory, end])
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** A workbook of text cells; a row of `cells` is one spreadsheet row. */
export const workbook = (cells: string[][], sheetName = 'Виписки'): Buffer => {
  const rows = cells.map(
    (row, rowIndex) =>
      `<row r="${rowIndex + 1}">${row
        .map((value, column) => cell(`${String.fromCharCode(65 + column)}${rowIndex + 1}`, value))
        .join('')}</row>`,
  )

  return rawWorkbook(rows.join(''), sheetName)
}

/** One text cell at any address, such as `A1`. */
export const cell = (address: string, value: string): string =>
  `<c r="${address}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`

/** A workbook with this markup inside `<sheetData>`, for sheets no statement would have. */
export const rawWorkbook = (sheetData: string, sheetName = 'Виписки'): Buffer => {
  return zip({
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONSHIPS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONSHIPS}"><sheets><sheet name="${escape(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONSHIPS}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `${XML}<worksheet xmlns="${MAIN}"><sheetData>${sheetData}</sheetData></worksheet>`,
  })
}

export const statementRow = ({
  date,
  category,
  card = CARD,
  description,
  amount,
  currency = 'UAH',
}: FixtureRow): string[] => [
  date,
  category,
  card,
  description,
  amount,
  currency,
  amount.replace('-', ''),
  currency,
  BALANCE,
  currency,
]

export const statement = (rows: FixtureRow[]): Buffer =>
  workbook([
    ['Історія операцій за період 01.01.2026 - 31.12.2026'],
    HEADERS,
    ...rows.map(statementRow),
  ])
