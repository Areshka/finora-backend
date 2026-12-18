import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

import { PasswordSchema, PhoneNumberSchema } from './common.dto'

export const UserSchema = z.object({
  id: z.string(),
  type: z.enum(['user', 'admin']),
  email: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  // Not built yet: always `null`
  avatar: z.string().nullable(),
  hasPassword: z
    .boolean()
    .describe('False for an account made with Google that has not set a password yet'),
  createdWithGoogle: z
    .boolean()
    .describe(
      'True when the account was made by signing up with Google; false for older and password accounts',
    ),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export class UserResponse extends createZodDto(z.object({ data: UserSchema })) {}

const NameSchema = z.string().trim().max(100).nullable().optional()

/** Partial: an absent field stays; `null` or an empty string clears it. */
export class UpdateUserRequest extends createZodDto(
  z.strictObject({
    firstName: NameSchema,
    lastName: NameSchema,
    phoneNumber: PhoneNumberSchema.or(z.literal('')).nullable().optional(),
  }),
) {}

export class ChangePasswordRequest extends createZodDto(
  z
    .object({
      currentPassword: z
        .string()
        .max(50)
        .optional()
        .describe('Required when the account has a password; ignored when it has none'),
      newPassword: PasswordSchema,
      confirmPassword: z.string(),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
      path: ['confirmPassword'],
      message: 'The passwords do not match',
    }),
) {}

export class DeleteAccountRequest extends createZodDto(
  // A DELETE may arrive without a body
  z.preprocess(
    (value) => value ?? {},
    z.object({
      currentPassword: z
        .string()
        .max(50)
        .optional()
        .describe('Required when the account has a password'),
    }),
  ) as unknown as z.ZodObject<{ currentPassword: z.ZodOptional<z.ZodString> }>,
) {}
