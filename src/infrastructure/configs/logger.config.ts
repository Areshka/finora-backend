import { Level, LoggerOptions } from 'pino'
import { PrettyOptions } from 'pino-pretty'

import { env } from './env.config'

const prettyConfig: PrettyOptions = {
  colorize: true,
  levelFirst: true,
  translateTime: 'yyyy-mm-dd HH:MM:ss',
  ignore: 'pid,hostname,serviceContext,message,context,msg',
  messageFormat: '[{context}] "{message}" {traceId}',
  customColors: 'error:red,warn:yellow,info:green,debug:blue,trace:gray',
  customLevels: 'trace:10,debug:20,info:30,warn:40,error:50,fatal:60',
  singleLine: true,
}

const shouldUsePrettyLogging = (): boolean => {
  return (
    env.PRETTY_LOGGING ||
    env.NODE_ENV === 'development' ||
    (process.stdout.isTTY && env.NODE_ENV !== 'production')
  )
}

export const loggerOptions: LoggerOptions = {
  level: env.LOG_LEVEL as Level,
  base: {
    serviceContext: {
      service: 'finora-backend',
      version: env.VERSION,
    },
  },
  redact: {
    paths: [
      'pid',
      'hostname',
      'password',
      'token',
      'authorization',
      'body.password',
      'body.newPassword',
      'body.currentPassword',
      'body.confirmPassword',
      'body.refreshToken',
      'body.token',
      'body.code',
      'body.email',
      'body.phoneNumber',
      'body.firstName',
      'body.lastName',
      'body.idToken',
      'body.ticket',
      // Amounts, descriptions and card numbers of a statement
      'body.operations',
    ],
    remove: true,
  },
  formatters: {
    level: (label) => ({ level: label.toUpperCase() }),
  },
  transport: shouldUsePrettyLogging()
    ? {
        target: 'pino-pretty',
        options: prettyConfig,
      }
    : undefined,
}
