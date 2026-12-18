import { Global, Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'

import { env } from '@infrastructure/configs/env.config'

import { ACCESS_TOKEN_TTL } from './access-token'

// Global: the bearer guard is resolved in the module of the controller that uses it
@Global()
@Module({
  imports: [
    JwtModule.register({
      secret: env.AUTH_SECRET,
      signOptions: { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_TTL },
      verifyOptions: { algorithms: ['HS256'] },
    }),
  ],
  exports: [JwtModule],
})
export class SecurityModule {}
