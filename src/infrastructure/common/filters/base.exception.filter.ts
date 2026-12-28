import { ArgumentsHost, HttpStatus } from '@nestjs/common'
import { Request, Response } from 'express'

import { getTraceId } from '@infrastructure/logger/logger'
import { LoggerService } from '@infrastructure/logger/logger-service'

import { withoutQuery } from '@common/utils/without-query'

/**
 * Error body expected by the frontend: either `error` (a message to show)
 * or `errors` (messages per form field), never both.
 */
export interface BaseErrorResponse {
  timestamp: string
  path: string
  statusCode: number
  requestId?: string
  error?: string
  errors?: Record<string, string[]>
  /** How many operations a category holds, beside `error` when it cannot be deleted */
  operations?: number
}

export abstract class BaseExceptionFilter {
  protected readonly logger = new LoggerService(BaseExceptionFilter.name)
  protected abstract handleSpecificError(error: Error): Partial<BaseErrorResponse>

  protected createBaseResponse(request: Request, statusCode: number): BaseErrorResponse {
    return {
      timestamp: new Date().toISOString(),
      path: withoutQuery(request.url),
      statusCode,
      requestId: getTraceId() ?? (request.headers['x-request-id'] as string),
    }
  }

  protected addSecurityHeaders(response: Response): void {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('X-Frame-Options', 'DENY')
    response.setHeader('X-XSS-Protection', '1; mode=block')
  }

  protected logError(error: Error, request: Request, errorResponse: BaseErrorResponse): void {
    const data = {
      method: request.method,
      response: errorResponse,
      exception: { name: error.name, message: error.message, stack: error.stack },
    }

    if (errorResponse.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error('Exception caught', data)
      return
    }

    this.logger.debug('Exception caught', data)
  }

  protected handleError(error: Error, host: ArgumentsHost): void {
    const ctx = host.switchToHttp()
    const response = ctx.getResponse<Response>()
    const request = ctx.getRequest<Request>()

    const statusCode = this.getStatusCode(error)
    const finalResponse = {
      ...this.createBaseResponse(request, statusCode),
      ...this.handleSpecificError(error),
    }

    this.logError(error, request, finalResponse)
    this.addSecurityHeaders(response)

    response.status(finalResponse.statusCode).json(finalResponse)
  }

  protected abstract getStatusCode(error: Error): number
}
