import { ExceptionFilter, Catch, ArgumentsHost, HttpException } from '@nestjs/common'
import * as Sentry from '@sentry/nestjs'

import { BaseExceptionFilter, BaseErrorResponse } from './base.exception.filter'

interface HttpExceptionResponse {
  message?: string | string[]
  errors?: Record<string, string[]>
  operations?: number
}

@Catch(HttpException)
export class HttpExceptionFilter extends BaseExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost): void {
    Sentry.captureException(exception)
    this.handleError(exception, host)
  }

  protected handleSpecificError(exception: HttpException): Partial<BaseErrorResponse> {
    const response = exception.getResponse() as string | HttpExceptionResponse

    if (typeof response === 'string') {
      return { error: response }
    }

    if (response.errors) {
      return { errors: response.errors }
    }

    const message = Array.isArray(response.message) ? response.message.join(', ') : response.message

    return {
      error: message ?? exception.message,
      ...(response.operations !== undefined && { operations: response.operations }),
    }
  }

  protected getStatusCode(exception: HttpException): number {
    return exception.getStatus()
  }
}
