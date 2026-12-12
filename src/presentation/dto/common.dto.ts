import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

export const EmailSchema = z.email().max(254)

export const PhoneNumberSchema = z
  .string()
  .regex(/^\+[1-9]\d{1,14}$/, 'Please enter a valid phone number')

// Mirrors `passwordValidationRules` on the frontend
export const PasswordSchema = z
  .string()
  .min(8, 'At least 8 characters')
  .max(50)
  .regex(/\d/, 'At least 1 number')
  .regex(/[a-z]/, 'At least 1 lowercase letter')
  .regex(/[A-Z]/, 'At least 1 uppercase letter')

export const VerificationCodeSchema = z.string().regex(/^\d{6}$/, 'The code must be 6 digits')

export const ErrorResponseSchema = z.object({
  timestamp: z.string(),
  path: z.string(),
  statusCode: z.number().int(),
  requestId: z.string().optional(),
  error: z.string().optional().describe('Message to show to the user'),
  errors: z
    .record(z.string(), z.array(z.string()))
    .optional()
    .describe('Messages per request field, sent instead of `error`'),
})

export class ErrorResponse extends createZodDto(ErrorResponseSchema) {}

export const SuccessResponseSchema = z.object({
  success: z.boolean(),
  timestamp: z.string(),
})

export class SuccessResponse extends createZodDto(SuccessResponseSchema) {}
