import { Injectable, UnauthorizedException } from '@nestjs/common'

import { PrismaService } from '@infrastructure/database/prisma.service'

import type { UserResponse } from '@presentation/dto/user.dto'

import { toProfile } from './user-profile'

@Injectable()
export class GetProfileUseCase {
  constructor(private readonly db: PrismaService) {}

  async execute(userId: string): Promise<UserResponse> {
    const user = await this.db.user.findUnique({ where: { id: userId } })

    // A token of an account that was deleted meanwhile
    if (!user) throw new UnauthorizedException()

    return toProfile(user)
  }
}
