import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common'

import type { AuthenticatedRequest } from './access-token.guard'

/** For routes behind `AccessTokenGuard` that need a confirmed email. */
@Injectable()
export class ConfirmedEmailGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>()

    if (user?.confirmed !== true) {
      throw new ForbiddenException('Confirm your email first')
    }

    return true
  }
}
