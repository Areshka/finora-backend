import type { User } from '~/generated/prisma/client'

import type { UserResponse } from '@presentation/dto/user.dto'

export const toProfile = (user: User): UserResponse => ({
  data: {
    id: user.id,
    type: user.type === 'ADMIN' ? 'admin' : 'user',
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phoneNumber: user.phoneNumber,
    avatar: null,
    hasPassword: user.passwordHash !== null,
    createdWithGoogle: user.createdWithGoogle,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  },
})
