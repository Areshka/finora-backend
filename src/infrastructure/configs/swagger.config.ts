import { OpenAPIObject } from '@nestjs/swagger'

export const openApiDocument: Omit<OpenAPIObject, 'paths'> = {
  openapi: '3.1.0',
  info: {
    title: 'Finora API',
    description: 'Personal finance application API',
    version: '0.0.1',
  },
  components: {
    securitySchemes: {
      bearer: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
}
