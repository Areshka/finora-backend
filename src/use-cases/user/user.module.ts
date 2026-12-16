import { Module } from '@nestjs/common'

import { PrismaModule } from '@infrastructure/database/prisma.module'

import { AuthModule } from '@use-cases/auth/auth.module'

import { ChangePasswordUseCase } from './change-password.use-case'
import { CurrentPasswordService } from './current-password.service'
import { DeleteAccountUseCase } from './delete-account.use-case'
import { GetProfileUseCase } from './get-profile.use-case'
import { UpdateProfileUseCase } from './update-profile.use-case'

@Module({
  imports: [PrismaModule, AuthModule],
  providers: [
    CurrentPasswordService,
    GetProfileUseCase,
    UpdateProfileUseCase,
    ChangePasswordUseCase,
    DeleteAccountUseCase,
  ],
  exports: [GetProfileUseCase, UpdateProfileUseCase, ChangePasswordUseCase, DeleteAccountUseCase],
})
export class UserModule {}
