import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { Request } from 'express'

import { AccessTokenPayload } from '@infrastructure/security/access-token'

export interface AuthenticatedRequest extends Request {
  // `sub` and `email` are what the request log reads
  user: AccessTokenPayload & { sub: string }
}

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>()
    const [scheme, token] = request.headers.authorization?.split(' ') ?? []

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException()
    }

    try {
      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token)
      request.user = { ...payload, sub: payload.id }
    } catch {
      throw new UnauthorizedException()
    }

    return true
  }
}
