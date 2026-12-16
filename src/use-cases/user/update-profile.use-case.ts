import { Injectable, UnauthorizedException } from '@nestjs/common'

import { Prisma } from '~/generated/prisma/client'

import { PrismaService } from '@infrastructure/database/prisma.service'

import type { UpdateUserRequest, UserResponse } from '@presentation/dto/user.dto'

import { toProfile } from './user-profile'

/** An empty value clears the field. */
const orNull = (value: string | null): string | null => (value ? value : null)

@Injectable()
export class UpdateProfileUseCase {
  constructor(private readonly db: PrismaService) {}

  async execute(userId: string, input: UpdateUserRequest): Promise<UserResponse> {
    const data: Prisma.UserUpdateInput = {}

    if (input.firstName !== undefined) data.firstName = orNull(input.firstName)
    if (input.lastName !== undefined) data.lastName = orNull(input.lastName)
    if (input.phoneNumber !== undefined) data.phoneNumber = orNull(input.phoneNumber)

    try {
      return toProfile(await this.db.user.update({ where: { id: userId }, data }))
    } catch (error) {
      // The account was deleted meanwhile
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new UnauthorizedException()
      }

      throw error
    }
  }
}
