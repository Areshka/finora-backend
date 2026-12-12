import { Injectable, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { EmailCodeService } from './email-code.service'
import { SessionService, Tokens } from './session.service'

export interface VerifyEmailInput {
  userId: string
  sessionId: string
  code: string
}

@Injectable()
export class VerifyEmailUseCase {
  constructor(
    private readonly db: PrismaService,
    private readonly emailCodes: EmailCodeService,
    private readonly sessions: SessionService,
  ) {}

  async execute({ userId, sessionId, code }: VerifyEmailInput): Promise<Tokens> {
    const user = await this.db.user.findUnique({ where: { id: userId } })

    if (!user) {
      throw new UnauthorizedException()
    }

    if (!(await this.emailCodes.consume(user.id, 'EMAIL_VERIFICATION', code))) {
      throw new UnprocessableEntityException({
        errors: { code: ['The code is wrong or no longer valid'] },
      })
    }

    const confirmed = await this.db.user.update({
      where: { id: user.id },
      data: { emailConfirmedAt: new Date() },
    })

    return this.sessions.reissue(confirmed, sessionId)
  }
}
