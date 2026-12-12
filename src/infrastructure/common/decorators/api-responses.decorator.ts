import { applyDecorators } from '@nestjs/common'
import { ApiResponse, ReferenceObject, SchemaObject } from '@nestjs/swagger'

type ApiResponseType = NonNullable<
  Extract<Parameters<typeof ApiResponse>[0], { type?: unknown }>['type']
>
type ApiResponseSchema = SchemaObject & Partial<ReferenceObject>

export interface ApiResponseConfig {
  status: number
  description: string
  type?: ApiResponseType
  schema?: ApiResponseSchema
}

export interface ApiResponseOverride {
  description?: string
  type?: ApiResponseType
  schema?: ApiResponseSchema
}

export interface StandardApiResponsesConfig {
  200?: ApiResponseOverride
  201?: ApiResponseOverride
  400?: ApiResponseOverride
  401?: ApiResponseOverride
  403?: ApiResponseOverride
  404?: ApiResponseOverride
  409?: ApiResponseOverride
  422?: ApiResponseOverride
  500?: ApiResponseOverride
}

const DEFAULT_RESPONSES: StandardApiResponsesConfig = {
  200: {
    description: 'Operation completed successfully',
  },
  400: {
    description: 'Bad request',
  },
  401: {
    description: 'Unauthorized',
  },
  403: {
    description: 'Forbidden',
  },
  404: {
    description: 'Resource not found',
  },
  409: {
    description: 'Resource already exists',
  },
  422: {
    description: 'Validation failed',
  },
  500: {
    description: 'Internal server error',
  },
}

export function StandardApiResponses(
  config: StandardApiResponsesConfig = {},
): MethodDecorator & ClassDecorator {
  const responses = { ...DEFAULT_RESPONSES, ...config }

  const decorators = Object.entries(responses)
    .map(([status, response]) => {
      if (!response) return null

      return ApiResponse({
        status: parseInt(status),
        description: response.description,
        type: response.type,
        schema: response.schema,
      })
    })
    .filter((decorator): decorator is NonNullable<typeof decorator> => decorator !== null)

  return applyDecorators(...decorators)
}

export function ApiResponses(...responses: ApiResponseConfig[]): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ...responses.map((response) =>
      ApiResponse({
        status: response.status,
        description: response.description,
        type: response.type,
        schema: response.schema,
      }),
    ),
  )
}
