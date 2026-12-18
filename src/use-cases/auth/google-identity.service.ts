import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { createRemoteJWKSet, errors, jwtVerify } from 'jose'

import { env, GOOGLE_ISSUER } from '@infrastructure/configs/env.config'
import { LoggerService } from '@infrastructure/logger/logger-service'

type KeySet = ReturnType<typeof createRemoteJWKSet>

// What a bad token raises; anything else means that Google could not be asked
const REFUSALS = [
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
  errors.JWKSMultipleMatchingKeys,
  errors.JWKSNoMatchingKey,
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JWTClaimValidationFailed,
  errors.JWTExpired,
  errors.JWTInvalid,
]

const unavailable = (): ServiceUnavailableException =>
  new ServiceUnavailableException('Google sign-in is unavailable. Try again later')

const refused = (): UnauthorizedException =>
  new UnauthorizedException('Google sign-in failed. Try again')

export interface GoogleIdentity {
  email: string
  firstName: string | null
  lastName: string | null
}

const NAME_LENGTH = 100

const nameOf = (claim: unknown): string | null => {
  if (typeof claim !== 'string') return null
  const name = claim.trim().slice(0, NAME_LENGTH).trim()

  return name || null
}

/** Checks the ID token that the web app received from Google. */
@Injectable()
export class GoogleIdentityService {
  private readonly logger = new LoggerService(GoogleIdentityService.name)
  private keys?: Promise<KeySet>

  /** The email of the person, lowercased, once Google has proved that it is theirs. */
  async verify(idToken: string): Promise<GoogleIdentity> {
    const audience = this.clientId()
    let claims

    try {
      const { payload } = await jwtVerify(idToken, await this.keySet(), {
        // Google writes its issuer both with and without the scheme
        issuer:
          env.GOOGLE_ISSUER === GOOGLE_ISSUER
            ? [GOOGLE_ISSUER, 'accounts.google.com']
            : env.GOOGLE_ISSUER,
        audience,
        algorithms: ['RS256'],
        maxTokenAge: '10m',
        // The clock of this machine and Google's are never exactly the same
        clockTolerance: '1m',
      })
      claims = payload
    } catch (error) {
      if (REFUSALS.some((refusal) => error instanceof refusal)) throw refused()

      this.logger.error('Could not check a Google ID token', {
        reason: error instanceof Error ? error.message : String(error),
      })
      throw unavailable()
    }

    if (claims.email_verified !== true || typeof claims.email !== 'string') throw refused()

    return {
      email: claims.email.toLowerCase(),
      firstName: nameOf(claims.given_name),
      lastName: nameOf(claims.family_name),
    }
  }

  /** The OAuth client of this app; without one Google sign-in is off. */
  clientId(): string {
    if (!env.GOOGLE_CLIENT_ID) throw unavailable()

    return env.GOOGLE_CLIENT_ID
  }

  private keySet(): Promise<KeySet> {
    this.keys ??= this.discover().catch((error: unknown) => {
      this.keys = undefined
      throw error
    })

    return this.keys
  }

  private async discover(): Promise<KeySet> {
    const response = await fetch(`${env.GOOGLE_ISSUER}/.well-known/openid-configuration`, {
      signal: AbortSignal.timeout(5000),
    })

    if (!response.ok) throw new Error(`Google discovery answered ${response.status}`)

    const { jwks_uri: address } = (await response.json()) as { jwks_uri: string }

    return createRemoteJWKSet(new URL(address))
  }
}
