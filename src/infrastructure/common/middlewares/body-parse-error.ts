import { BadRequestException } from '@nestjs/common'
import { NextFunction, Request, Response } from 'express'

/**
 * The JSON parser quotes the body it could not read, password included, and that
 * message ends up in the logs. Replace it.
 */
export const bodyParseErrorMiddleware = (
  error: Error & { type?: string },
  _request: Request,
  _response: Response,
  next: NextFunction,
): void => {
  next(
    error.type === 'entity.parse.failed'
      ? new BadRequestException('The request body is not valid JSON')
      : error,
  )
}
