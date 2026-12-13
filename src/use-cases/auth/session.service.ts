import { Injectable, UnauthorizedException } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'

import type { User } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'
import { AccessTokenPayload } from '@infrastructure/security/access-token'
import { generateRefreshToken, hashRefreshToken } from '@infrastructure/security/hashing'

const IDLE_LIMIT_MS = 30 * 24 * 60 * 60 * 1000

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
    const session = await this.db.$transaction(async (tx) => {
      // The lock makes a password reset or a Google takeover either come first, so that nothing
      // matches, or wait and then end this session too
      const unchanged = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM users
        WHERE id = ${user.id}::uuid AND "passwordHash" IS NOT DISTINCT FROM ${user.passwordHash}
        FOR SHARE`

      if (unchanged.length === 0) {
        throw new UnauthorizedException('Wrong email or password')
      }

      return tx.session.create({
        data: { userId: user.id, refreshTokenHash: hashRefreshToken(refreshToken) },
      })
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

  /**
   * A new access token for a live session. The refresh token stays the same: the web
   * app renews from several places at once and could not always save a new one.
   */
  async renew(refreshToken: string): Promise<Tokens> {
    const session = await this.db.session.findUnique({
      where: { refreshTokenHash: hashRefreshToken(refreshToken) },
      include: { user: true },
    })

    if (!session) {
      throw new UnauthorizedException()
    }

    const now = Date.now()

    if (now - session.lastUsedAt.getTime() > IDLE_LIMIT_MS) {
      await this.db.session.deleteMany({ where: { id: session.id } })
      throw new UnauthorizedException()
    }

    // Zero rows: the session was signed out in the meantime
    const { count } = await this.db.session.updateMany({
      where: { id: session.id },
      data: { lastUsedAt: new Date(now) },
    })

    if (count === 0) {
      throw new UnauthorizedException()
    }

    return {
      accessToken: await this.signAccessToken(session.user, session.id),
      refreshToken,
    }
  }

  /** Ends the session of this token; a token without a session is not an error. */
  async revoke(refreshToken: string): Promise<void> {
    await this.db.session.deleteMany({
      where: { refreshTokenHash: hashRefreshToken(refreshToken) },
    })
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
