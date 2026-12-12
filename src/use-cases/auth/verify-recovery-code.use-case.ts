import { Injectable, UnprocessableEntityException } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { EmailCodeService } from './email-code.service'
import { PasswordResetTokenService } from './password-reset-token.service'

@Injectable()
export class VerifyRecoveryCodeUseCase {
  constructor(
    private readonly db: PrismaService,
    private readonly emailCodes: EmailCodeService,
    private readonly resetTokens: PasswordResetTokenService,
  ) {}

  async execute({ email, code }: { email: string; code: string }): Promise<{ token: string }> {
    const user = await this.db.user.findUnique({ where: { email: email.toLowerCase() } })

    // An unknown email answers as a wrong code does
    if (!user || !(await this.emailCodes.consume(user.id, 'PASSWORD_RECOVERY', code))) {
      throw new UnprocessableEntityException({
        errors: { code: ['The code is wrong or no longer valid'] },
      })
    }

    return { token: await this.resetTokens.issue(user.id) }
  }
}
