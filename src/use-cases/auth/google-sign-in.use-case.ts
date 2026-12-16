import { Injectable } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { GoogleAccountService } from './google-account.service'
import { GoogleIdentityService } from './google-identity.service'
import { GoogleSignUpTicketService } from './google-sign-up-ticket.service'
import { Tokens } from './session.service'

export type GoogleSignInResult =
  { tokens: Tokens; signUp?: never } | { tokens?: never; signUp: { ticket: string; email: string } }

@Injectable()
export class GoogleSignInUseCase {
  constructor(
    private readonly db: PrismaService,
    private readonly identity: GoogleIdentityService,
    private readonly accounts: GoogleAccountService,
    private readonly tickets: GoogleSignUpTicketService,
  ) {}

  async execute(idToken: string): Promise<GoogleSignInResult> {
    const identity = await this.identity.verify(idToken)
    const { email } = identity
    const user = await this.db.user.findUnique({ where: { email } })

    if (user) return { tokens: await this.accounts.open(user) }

    return { signUp: { ticket: await this.tickets.issue(identity), email } }
  }
}
