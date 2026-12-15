import { Injectable, UnprocessableEntityException } from '@nestjs/common'

import { Prisma, User } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'

import { GoogleAccountService } from './google-account.service'
import { GoogleIdentity, GoogleIdentityService } from './google-identity.service'
import { GoogleSignUpTicketService } from './google-sign-up-ticket.service'
import { Tokens } from './session.service'

@Injectable()
export class GoogleSignUpUseCase {
  constructor(
    private readonly db: PrismaService,
    private readonly identity: GoogleIdentityService,
    private readonly accounts: GoogleAccountService,
    private readonly tickets: GoogleSignUpTicketService,
  ) {}

  /** The person has accepted the terms: the account is made now, confirmed and without a password. */
  async execute(ticket: string): Promise<Tokens> {
    this.identity.clientId()
    const identity = await this.tickets.consume(ticket)

    if (!identity) {
      throw new UnprocessableEntityException('This sign-up has expired. Continue with Google again')
    }

    return this.accounts.open(await this.findOrCreate(identity))
  }

  // The email can have been registered since the ticket was issued
  private async findOrCreate(identity: GoogleIdentity): Promise<User> {
    const { email, firstName, lastName } = identity
    const existing = await this.db.user.findUnique({ where: { email } })
    if (existing) return existing

    const now = new Date()

    try {
      return await this.db.user.create({
        data: {
          email,
          firstName,
          lastName,
          createdWithGoogle: true,
          emailConfirmedAt: now,
          termsAcceptedAt: now,
        },
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.db.user.findUniqueOrThrow({ where: { email } })
      }
      throw error
    }
  }
}
