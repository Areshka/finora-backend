import { HttpException, HttpStatus } from '@nestjs/common'

/** Its own class, so that Sentry's `beforeSend` recognizes it as a client error and drops it. */
export class TooManyRequestsException extends HttpException {
  constructor(message: string) {
    super(message, HttpStatus.TOO_MANY_REQUESTS)
  }
}
