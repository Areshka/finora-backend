import { CustomDecorator, SetMetadata } from '@nestjs/common'

export const SENSITIVE_DATA = 'sensitive-data'

/**
 * For a controller that receives financial data: the request log leaves out the body and the
 * text of errors, which can quote it.
 */
export const SensitiveData = (): CustomDecorator => SetMetadata(SENSITIVE_DATA, true)
