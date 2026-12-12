import {
  CallHandler,
  ExecutionContext,
  HttpException,
  InternalServerErrorException,
  NestInterceptor,
} from '@nestjs/common'
import { Request, Response } from 'express'
import type { Level } from 'pino'
import { Observable, throwError } from 'rxjs'
import { catchError, tap } from 'rxjs/operators'

import { Prisma } from '~/generated/prisma/client'

import { setTraceId } from '@infrastructure/logger/logger'
import { LoggerService } from '@infrastructure/logger/logger-service'

interface RequestWithOptionalUser extends Request {
  user?: {
    sub?: string
    email?: string
  }
}

interface RequestLogData {
  method: string
  url: string
  body: unknown
  clientIp: string
  userAgent?: string
  userId?: string
  userEmail?: string
  referer?: string
  contentLength?: number
}

export class RestLoggingInterceptor implements NestInterceptor {
  private readonly logger = new LoggerService(RestLoggingInterceptor.name)

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithOptionalUser>()
    const traceId = setTraceId(request.header('X-Request-Id'))

    context.switchToHttp().getResponse<Response>().set('X-Request-Id', traceId)

    const params: RequestLogData = {
      method: request.method,
      url: request.url,
      body: request.body,
      clientIp: this.extractClientIp(request),
      userAgent: request.get('User-Agent'),
      userId: request.user?.sub ?? 'anonymous',
      userEmail: request.user?.email ?? 'anonymous',
      referer: request.get('Referer'),
      contentLength: request.get('Content-Length')
        ? parseInt(request.get('Content-Length')!, 10)
        : undefined,
    }

    this.logger.debug(`Request started`, { ...params })
    const startedAt = process.hrtime.bigint()

    return next.handle().pipe(
      catchError((err) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError) {
          this.logger.error('Request finished with Prisma error', {
            ...params,
            duration: this.fromStarted(startedAt),
            code: err.code,
            meta: err.meta,
            err,
          })

          return throwError(() => err)
        }

        if (err instanceof HttpException) {
          const status = err.getStatus()
          const level: Level = this.isServerError(status) ? 'error' : 'debug'

          this.logger[level](`Request finished with error`, {
            ...params,
            duration: this.fromStarted(startedAt),
            status,
            err,
          })

          return throwError(() => err)
        }

        this.logger.error(`Request finished with error`, {
          ...params,
          duration: this.fromStarted(startedAt),
          err,
        })

        return throwError(() => new InternalServerErrorException('Internal server error'))
      }),

      tap(() => {
        const response = context.switchToHttp().getResponse<Response>()
        this.logger.debug(`Request finished`, {
          ...params,
          duration: this.fromStarted(startedAt),
          statusCode: response.statusCode,
          responseSize: response.get('Content-Length'),
        })
      }),
    )
  }

  private fromStarted(startedAt: bigint): number {
    return parseFloat((process.hrtime.bigint() - startedAt).toString()) / 10 ** 9
  }

  private isServerError(status: number): boolean {
    return 500 <= status && status <= 599
  }

  private extractClientIp(request: Request): string {
    const xForwardedFor = request.get('X-Forwarded-For')
    const xRealIp = request.get('X-Real-IP')
    const xClientIp = request.get('X-Client-IP')
    const cfConnectingIp = request.get('CF-Connecting-IP')

    if (xForwardedFor) {
      const ips = xForwardedFor.split(',').map((ip) => ip.trim())
      return ips[0]
    }

    if (xRealIp) return xRealIp
    if (xClientIp) return xClientIp
    if (cfConnectingIp) return cfConnectingIp

    return request.socket.remoteAddress || 'unknown'
  }
}
