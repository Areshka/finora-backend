import { env } from '@infrastructure/configs/env.config'

import { MailMessage, MailTransport } from './mail-transport'

const REQUEST_TIMEOUT_MS = 10_000

/**
 * The failure of one request to Brevo. The message is fixed and `code` is a status or a network
 * code: the response body can quote the address of the recipient, so it is never kept.
 */
export class BrevoRequestError extends Error {
  override readonly name = 'BrevoRequestError'

  constructor(readonly code: string) {
    super('The mail service did not accept the email')
  }
}

/** `Name <address>` into the parts Brevo wants; a bare address has no name. */
export const parseSender = (from: string): { email: string; name?: string } => {
  const match = /^\s*(?:"?([^"<]*?)"?\s*)?<([^<>]+)>\s*$/.exec(from)

  if (!match) return { email: from.trim() }

  const name = match[1]?.trim()

  return name ? { email: match[2].trim(), name } : { email: match[2].trim() }
}

const networkCode = (error: unknown): string => {
  if (error instanceof Error && error.name === 'TimeoutError') return 'ETIMEDOUT'

  const cause = (error as { cause?: { code?: unknown } } | null)?.cause

  return typeof cause?.code === 'string' ? cause.code : 'ENETWORK'
}

/** Brevo over HTTPS, for a host that closes outgoing SMTP. Needs a sender confirmed in Brevo. */
export class BrevoMailTransport extends MailTransport {
  async send({ from, to, subject, text }: MailMessage): Promise<void> {
    let response: Response

    try {
      response = await fetch(`${env.BREVO_API_URL}/v3/smtp/email`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'api-key': env.BREVO_API_KEY!,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          sender: parseSender(from),
          to: [{ email: to }],
          subject,
          textContent: text,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (error) {
      throw new BrevoRequestError(networkCode(error))
    }

    // The body is not read: only the status matters, and the body may quote the recipient
    await response.body?.cancel()

    if (!response.ok) throw new BrevoRequestError(String(response.status))
  }
}
