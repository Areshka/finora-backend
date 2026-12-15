import { Module } from '@nestjs/common'

import { PrismaModule } from '@infrastructure/database/prisma.module'

import { CategoryService } from './category.service'
import { ConfirmImportUseCase } from './confirm-import.use-case'
import { ListOperationsUseCase } from './list-operations.use-case'
import { PreviewImportUseCase } from './preview-import.use-case'
import { StatementParserService } from './statement-parser.service'

@Module({
  imports: [PrismaModule],
  providers: [
    CategoryService,
    StatementParserService,
    PreviewImportUseCase,
    ConfirmImportUseCase,
    ListOperationsUseCase,
  ],
  exports: [CategoryService, PreviewImportUseCase, ConfirmImportUseCase, ListOperationsUseCase],
})
export class FinanceModule {}
