export const ACCESS_TOKEN_TTL = '15m'

/** The web app reads `id`, `email`, `confirmed`, `type` and `exp`; `sid` names the session. */
export interface AccessTokenPayload {
  id: string
  email: string
  confirmed: boolean
  type: 'user' | 'admin'
  sid: string
}
