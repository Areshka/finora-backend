import { createParamDecorator, ExecutionContext } from '@nestjs/common'
import { Request } from 'express'

import { toMailLocale } from '@infrastructure/mail/locale'

/** Language of the screen that made the request, from `Accept-Language`. */
export const ScreenLocale = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  toMailLocale(context.switchToHttp().getRequest<Request>().headers['accept-language']),
)
