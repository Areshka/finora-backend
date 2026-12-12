import { Injectable, UnprocessableEntityException } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { hashPassword } from '@infrastructure/security/password'

import { PasswordPauseService } from './password-pause.service'
import { PasswordResetTokenService } from './password-reset-token.service'

export interface ResetPasswordInput {
  email: string
  token: string
  newPassword: string
}

@Injectable()
export class ResetPasswordUseCase {
  constructor(
    private readonly db: PrismaService,
    private readonly resetTokens: PasswordResetTokenService,
    private readonly pause: PasswordPauseService,
  ) {}

  /** Ends every session of the account; the person signs in again with the new password. */
  async execute({ email, token, newPassword }: ResetPasswordInput): Promise<void> {
    const address = email.toLowerCase()
    const user = await this.db.user.findUnique({ where: { email: address } })

    if (!user || !(await this.resetTokens.consume(user.id, token))) {
      throw new UnprocessableEntityException('This password reset has expired. Request a new code')
    }

    const passwordHash = await hashPassword(newPassword)

    await this.db.$transaction([
      // First, so that the row is locked against a sign-in with the old password
      this.db.user.update({
        where: { id: user.id },
        // The emailed code has proved that the address is theirs
        data: { passwordHash, emailConfirmedAt: user.emailConfirmedAt ?? new Date() },
      }),
      this.db.session.deleteMany({ where: { userId: user.id } }),
      this.db.emailCode.deleteMany({ where: { userId: user.id } }),
    ])

    await this.pause.clear(address)
  }
}
