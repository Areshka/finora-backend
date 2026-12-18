import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UnprocessableEntityException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger'

import type { AccessTokenPayload } from '@infrastructure/security/access-token'

import { ErrorResponse } from '@presentation/dto/common.dto'
import {
  ConfirmImportRequest,
  ImportIdParam,
  ImportPreviewResponse,
  ImportResultResponse,
  ImportsResponse,
} from '@presentation/dto/import.dto'

import { CancelImportUseCase } from '@use-cases/finance/cancel-import.use-case'
import { ConfirmImportUseCase } from '@use-cases/finance/confirm-import.use-case'
import { ListImportsUseCase } from '@use-cases/finance/list-imports.use-case'
import { PreviewImportUseCase } from '@use-cases/finance/preview-import.use-case'
import { NOT_A_STATEMENT } from '@use-cases/finance/statement-parser.service'

import { CurrentUser } from '@common/decorators/current-user.decorator'
import { SensitiveData } from '@common/decorators/sensitive-data.decorator'
import { AccessTokenGuard } from '@common/guards/access-token.guard'
import { ConfirmedEmailGuard } from '@common/guards/confirmed-email.guard'

const MAX_FILE_BYTES = 5 * 1024 * 1024

@Controller('api/v1/imports')
@ApiTags('Imports')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiUnprocessableEntityResponse({ type: ErrorResponse })
@UseGuards(AccessTokenGuard, ConfirmedEmailGuard)
@SensitiveData()
export class ImportController {
  constructor(
    private readonly previewImport: PreviewImportUseCase,
    private readonly confirmImport: ConfirmImportUseCase,
    private readonly listImports: ListImportsUseCase,
    private readonly cancelImport: CancelImportUseCase,
  ) {}

  // The file stays in memory and is gone with the request
  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 0 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary', description: 'PrivatBank `.xlsx`, up to 5 MB' },
      },
    },
  })
  @ApiOkResponse({ type: ImportPreviewResponse })
  @ApiPayloadTooLargeResponse({ type: ErrorResponse })
  preview(
    @CurrentUser() user: AccessTokenPayload,
    @UploadedFile() file?: { buffer: Buffer },
  ): Promise<ImportPreviewResponse> {
    if (!file) {
      throw new UnprocessableEntityException(NOT_A_STATEMENT)
    }

    return this.previewImport.execute(user.id, file.buffer)
  }

  @Get()
  @ApiOkResponse({ type: ImportsResponse })
  async list(@CurrentUser() user: AccessTokenPayload): Promise<ImportsResponse> {
    return { data: await this.listImports.execute(user.id) }
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ErrorResponse, description: 'Not found, or already cancelled' })
  cancel(@CurrentUser() user: AccessTokenPayload, @Param() { id }: ImportIdParam): Promise<void> {
    return this.cancelImport.execute(user.id, id)
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ImportResultResponse })
  @ApiConflictResponse({
    type: ErrorResponse,
    description: 'A row is not the same as its operation',
  })
  confirm(
    @CurrentUser() user: AccessTokenPayload,
    @Body() body: ConfirmImportRequest,
  ): Promise<ImportResultResponse> {
    return this.confirmImport.execute(user.id, body.operations)
  }
}
