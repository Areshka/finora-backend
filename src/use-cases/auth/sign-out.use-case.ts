import { Injectable } from '@nestjs/common'

import { SessionService } from './session.service'

@Injectable()
export class SignOutUseCase {
  constructor(private readonly sessions: SessionService) {}

  execute(refreshToken: string): Promise<void> {
    return this.sessions.revoke(refreshToken)
  }
}
