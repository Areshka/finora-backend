import { z } from 'zod'

/** The most operations one statement may hold. */
export const MAX_OPERATIONS = 10_000

export const OPERATION_TYPES = ['expense', 'income', 'transfer'] as const

// PostgreSQL cannot keep a NUL character in text
const text = (max: number): z.ZodString =>
  z
    .string()
    .max(max)
    .regex(/^[^\0]*$/)

const isRealDateTime = (value: string): boolean => {
  const date = new Date(`${value}Z`)

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

/** One operation of a bank statement, in the form it is read, sent back and saved. */
export const StatementOperationSchema = z.object({
  occurredAt: z
    .string()
    .regex(/^(19|20)\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
    .refine(isRealDateTime, 'Invalid date and time')
    .describe('Wall-clock time of the statement, without a time zone'),
  cardLast4: z
    .string()
    .regex(/^\d{4}$/)
    .nullable(),
  description: text(5000),
  bankCategory: text(200),
  amount: z
    .string()
    .regex(/^-?(0|[1-9]\d{0,11})\.\d{2}$/)
    .describe('Signed amount in hryvnias with two decimals; negative is money out'),
})

export type StatementOperation = z.infer<typeof StatementOperationSchema>

export type OperationTypeName = (typeof OPERATION_TYPES)[number]
