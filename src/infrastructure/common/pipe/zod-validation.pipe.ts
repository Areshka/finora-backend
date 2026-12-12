import { UnprocessableEntityException } from '@nestjs/common'
import { createZodValidationPipe } from 'nestjs-zod'
import { ZodError } from 'zod'

export const ZodValidationPipe = createZodValidationPipe({
  createValidationException: (error: unknown) => {
    const zodError = error instanceof ZodError ? error : new ZodError([])
    const errors: Record<string, string[]> = {}

    zodError.issues.forEach((issue) => {
      const path = issue.path.join('.')
      errors[path] = [...(errors[path] ?? []), issue.message]
    })

    // An issue without a path is about the body as a whole, so no form field can show it
    return new UnprocessableEntityException(
      errors[''] ? { message: errors[''].join(', ') } : { errors },
    )
  },
})
