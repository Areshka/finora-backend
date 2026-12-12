import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common'
import { ApiOkResponse, ApiTags } from '@nestjs/swagger'

import { HealthCheckUseCase } from '~/use-cases/health-check/health-check.use-case'

import { HealthCheckStatusResponse } from '@presentation/dto/health-check.dto'

@Controller('health')
@ApiTags('Health check endpoint')
export class HealthCheckController {
  constructor(private readonly healthCheckUseCase: HealthCheckUseCase) {}

  @Get('/db')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    type: HealthCheckStatusResponse,
  })
  async dbHealthcheck(): Promise<HealthCheckStatusResponse> {
    return this.healthCheckUseCase.dbHealthcheck()
  }

  @Get('/http')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    type: HealthCheckStatusResponse,
  })
  async httpHealthCheck(): Promise<HealthCheckStatusResponse> {
    return this.healthCheckUseCase.httpHealthCheck()
  }

  @Get('/redis')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    type: HealthCheckStatusResponse,
  })
  async redisHealthCheck(): Promise<HealthCheckStatusResponse> {
    return this.healthCheckUseCase.redisHealthCheck()
  }
}
