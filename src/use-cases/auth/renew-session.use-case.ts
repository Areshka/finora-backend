import { Injectable } from '@nestjs/common'

import { SessionService, Tokens } from './session.service'

@Injectable()
export class RenewSessionUseCase {
  constructor(private readonly sessions: SessionService) {}

  execute(refreshToken: string): Promise<Tokens> {
    return this.sessions.renew(refreshToken)
  }
}
