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
  avatar: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export class UserResponse extends createZodDto(z.object({ data: UserSchema })) {}

export class UpdateUserRequest extends createZodDto(
  z.object({
    firstName: z.string().max(100).nullable().optional(),
    lastName: z.string().max(100).nullable().optional(),
    phoneNumber: PhoneNumberSchema.optional(),
    avatar: z.string().max(2048).nullable().optional(),
  }),
) {}

export class ChangePasswordRequest extends createZodDto(
  z
    .object({
      currentPassword: z.string().min(1).max(50),
      newPassword: PasswordSchema,
      confirmPassword: z.string(),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
      path: ['confirmPassword'],
      message: 'The passwords do not match',
    }),
) {}
