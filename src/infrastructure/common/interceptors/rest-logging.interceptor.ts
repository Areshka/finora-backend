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

import { SENSITIVE_DATA } from '@common/decorators/sensitive-data.decorator'
import { withoutQuery } from '@common/utils/without-query'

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
  referer?: string
  contentLength?: number
}

export class RestLoggingInterceptor implements NestInterceptor {
  private readonly logger = new LoggerService(RestLoggingInterceptor.name)

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithOptionalUser>()
    const traceId = setTraceId(request.header('X-Request-Id'))

    context.switchToHttp().getResponse<Response>().set('X-Request-Id', traceId)

    const sensitive = Reflect.getMetadata(SENSITIVE_DATA, context.getClass()) === true

    const params: RequestLogData = {
      method: request.method,
      // The query of a search holds an amount or a part of a description
      url: sensitive ? withoutQuery(request.url) : request.url,
      // Logged neither here nor, through `params`, by any line below
      body: sensitive ? undefined : request.body,
      clientIp: this.extractClientIp(request),
      userAgent: request.get('User-Agent'),
      userId: request.user?.sub ?? 'anonymous',
      referer: sensitive ? withoutQuery(request.get('Referer')) : request.get('Referer'),
      contentLength: request.get('Content-Length')
        ? parseInt(request.get('Content-Length')!, 10)
        : undefined,
    }

    this.logger.debug(`Request started`, { ...params })
    const startedAt = process.hrtime.bigint()

    return next.handle().pipe(
      catchError((err) => {
        if (sensitive) {
          return this.failedSensitive(err, params, startedAt)
        }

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

  /**
   * The message of an error may quote the data, and so may the first lines of its stack: only
   * the name, the code and the places in the code are logged.
   */
  private failedSensitive(
    err: unknown,
    params: RequestLogData,
    startedAt: bigint,
  ): Observable<never> {
    const status = err instanceof HttpException ? err.getStatus() : 500
    const level: Level = this.isServerError(status) ? 'error' : 'debug'
    const { name, code, stack } = (err ?? {}) as { name?: string; code?: string; stack?: string }

    this.logger[level](`Request finished with error`, {
      ...params,
      duration: this.fromStarted(startedAt),
      status,
      errorName: name,
      errorCode: code,
      ...(level === 'error' && {
        frames: stack?.split('\n').filter((line) => /^\s+at .+:\d+:\d+\)?$/.test(line)),
      }),
    })

    return throwError(() =>
      err instanceof HttpException
        ? err
        : new InternalServerErrorException('Internal server error'),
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
