import { ExceptionFilter, Catch, ArgumentsHost, HttpStatus } from '@nestjs/common'

import { Prisma } from '~/generated/prisma/client'

import { BaseExceptionFilter, BaseErrorResponse } from './base.exception.filter'

type PrismaErrorHandler = (
  exception: Prisma.PrismaClientKnownRequestError,
) => Partial<BaseErrorResponse>

// Driver adapters report the columns in `driverAdapterError`, the classic engine in `target`
interface ConstraintMeta {
  target?: string[]
  driverAdapterError?: {
    cause?: { table?: string; constraint?: { fields?: string[]; index?: string } }
  }
}

const getConstraintField = (meta: unknown): string | undefined => {
  const { target, driverAdapterError } = (meta ?? {}) as ConstraintMeta
  const { table, constraint } = driverAdapterError?.cause ?? {}
  // PostgreSQL reports only the index, which Prisma names `<table>_<field>_key`
  const fromIndex =
    table && constraint?.index?.startsWith(`${table}_`) && constraint.index.endsWith('_key')
      ? constraint.index.slice(table.length + 1, -'_key'.length)
      : undefined
  const field = constraint?.fields?.[0] ?? target?.[0] ?? fromIndex

  return field?.replace(/"/g, '')
}

@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter extends BaseExceptionFilter implements ExceptionFilter {
  private readonly errorHandlers: Record<string, PrismaErrorHandler> = {
    P2002: (exception) => {
      const field = getConstraintField(exception.meta)
      return {
        statusCode: HttpStatus.CONFLICT,
        ...(field
          ? { errors: { [field]: [`${field} already exists`] } }
          : { error: 'Record already exists' }),
      }
    },
    P2025: () => ({
      statusCode: HttpStatus.NOT_FOUND,
      error: 'Record not found',
    }),
    P2003: () => ({
      statusCode: HttpStatus.CONFLICT,
      error: 'Related record constraint failed',
    }),
    P2014: () => ({
      statusCode: HttpStatus.CONFLICT,
      error: 'Invalid ID provided',
    }),
  }

  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost): void {
    this.handleError(exception, host)
  }

  protected handleSpecificError(
    exception: Prisma.PrismaClientKnownRequestError,
  ): Partial<BaseErrorResponse> {
    const handler = this.errorHandlers[exception.code]
    return handler ? handler(exception) : { error: 'Internal server error' }
  }

  protected getStatusCode(exception: Prisma.PrismaClientKnownRequestError): number {
    const handler = this.errorHandlers[exception.code]
    return handler?.(exception)?.statusCode || HttpStatus.INTERNAL_SERVER_ERROR
  }
}
