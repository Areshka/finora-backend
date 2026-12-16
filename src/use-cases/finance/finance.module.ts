import { Module } from '@nestjs/common'

import { PrismaModule } from '@infrastructure/database/prisma.module'

import { CancelImportUseCase } from './cancel-import.use-case'
import { CategoryService } from './category.service'
import { ConfirmImportUseCase } from './confirm-import.use-case'
import { CreateOperationUseCase } from './create-operation.use-case'
import { DashboardUseCase } from './dashboard.use-case'
import { DeleteOperationUseCase } from './delete-operation.use-case'
import { ListImportsUseCase } from './list-imports.use-case'
import { ListOperationsUseCase } from './list-operations.use-case'
import { PreviewImportUseCase } from './preview-import.use-case'
import { StatementParserService } from './statement-parser.service'
import { UpdateOperationUseCase } from './update-operation.use-case'

@Module({
  imports: [PrismaModule],
  providers: [
    CategoryService,
    StatementParserService,
    PreviewImportUseCase,
    ConfirmImportUseCase,
    ListOperationsUseCase,
    CancelImportUseCase,
    CreateOperationUseCase,
    DeleteOperationUseCase,
    ListImportsUseCase,
    UpdateOperationUseCase,
    DashboardUseCase,
  ],
  exports: [
    CategoryService,
    PreviewImportUseCase,
    ConfirmImportUseCase,
    ListOperationsUseCase,
    CancelImportUseCase,
    CreateOperationUseCase,
    DeleteOperationUseCase,
    ListImportsUseCase,
    UpdateOperationUseCase,
    DashboardUseCase,
  ],
})
export class FinanceModule {}
