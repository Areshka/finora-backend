export interface MailMessage {
  /** `Name <address>` or a bare address */
  from: string
  to: string
  subject: string
  text: string
}

/** How an email leaves the API; a failure is thrown and the caller decides what the person sees. */
export abstract class MailTransport {
  abstract send(message: MailMessage): Promise<void>

  close(): void {
    // Most transports hold nothing to release
  }
}
