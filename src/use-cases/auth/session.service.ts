import { Injectable, UnauthorizedException } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'

import type { User } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { AccessTokenPayload } from '@infrastructure/security/access-token'
import { generateRefreshToken, hashRefreshToken } from '@infrastructure/security/hashing'

export interface Tokens {
  accessToken: string
  refreshToken: string
}

@Injectable()
export class SessionService {
  constructor(
    private readonly db: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async start(user: User): Promise<Tokens> {
    const refreshToken = generateRefreshToken()
    const session = await this.db.session.create({
      data: { userId: user.id, refreshTokenHash: hashRefreshToken(refreshToken) },
    })

    return { accessToken: await this.signAccessToken(user, session.id), refreshToken }
  }

  /** New tokens for a session that is already open; the old refresh token stops working. */
  async reissue(user: User, sessionId: string): Promise<Tokens> {
    const refreshToken = generateRefreshToken()
    const { count } = await this.db.session.updateMany({
      where: { id: sessionId, userId: user.id },
      data: { refreshTokenHash: hashRefreshToken(refreshToken), lastUsedAt: new Date() },
    })

    if (count === 0) {
      throw new UnauthorizedException()
    }

    return { accessToken: await this.signAccessToken(user, sessionId), refreshToken }
  }

  private signAccessToken(user: User, sessionId: string): Promise<string> {
    const payload: AccessTokenPayload = {
      id: user.id,
      email: user.email,
      confirmed: user.emailConfirmedAt !== null,
      type: user.type === 'ADMIN' ? 'admin' : 'user',
      sid: sessionId,
    }

    return this.jwtService.signAsync({ ...payload })
  }
}
