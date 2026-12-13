import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'

import {
  EmailSchema,
  PasswordSchema,
  PhoneNumberSchema,
  VerificationCodeSchema,
} from './common.dto'

const passwordsMatch = {
  path: ['confirmPassword'],
  message: 'The passwords do not match',
}

export class SignInRequest extends createZodDto(
  z.object({ email: EmailSchema, password: z.string().min(1).max(50) }),
) {}

export class SignUpRequest extends createZodDto(
  z
    .object({
      email: EmailSchema,
      phoneNumber: PhoneNumberSchema.optional(),
      password: PasswordSchema,
      confirmPassword: z.string(),
      terms: z.literal(true, { error: 'You must accept terms and conditions' }),
    })
    .refine((data) => data.password === data.confirmPassword, passwordsMatch),
) {}

export class VerifyEmailRequest extends createZodDto(z.object({ code: VerificationCodeSchema })) {}

export class ForgotPasswordRequest extends createZodDto(z.object({ email: EmailSchema })) {}

export class VerifyResetCodeRequest extends createZodDto(
  z.object({ email: EmailSchema, code: VerificationCodeSchema }),
) {}

export class ResetPasswordRequest extends createZodDto(
  z
    .object({
      email: EmailSchema,
      token: z.string().min(1),
      newPassword: PasswordSchema,
      confirmPassword: z.string(),
    })
    .refine((data) => data.newPassword === data.confirmPassword, passwordsMatch),
) {}

export class RefreshTokenRequest extends createZodDto(
  z.object({ refreshToken: z.string().min(1) }),
) {}

export class SignOutRequest extends createZodDto(z.object({ refreshToken: z.string().min(1) })) {}

export class GoogleSignInRequest extends createZodDto(z.object({ idToken: z.string().min(1) })) {}

export class GoogleSignUpRequest extends createZodDto(
  z.object({
    ticket: z.string().min(1),
    terms: z.literal(true, { error: 'You must accept terms and conditions' }),
  }),
) {}

const TokensSchema = z.object({ accessToken: z.string(), refreshToken: z.string() })

export class TokensResponse extends createZodDto(TokensSchema) {}

export class GoogleSignInResponse extends createZodDto(
  z.object({
    tokens: TokensSchema.optional().describe('A session of the account with this email'),
    signUp: z
      .object({ ticket: z.string(), email: z.string() })
      .optional()
      .describe('Instead of `tokens` for a new person, who has to accept the terms'),
  }),
) {}

export class ResetTokenResponse extends createZodDto(z.object({ token: z.string() })) {}
