-- AlterTable
ALTER TABLE "ignored_source_keys" ADD COLUMN     "manualOperationId" UUID;

-- CreateIndex
CREATE INDEX "ignored_source_keys_manualOperationId_idx" ON "ignored_source_keys"("manualOperationId");

-- AddForeignKey
ALTER TABLE "ignored_source_keys" ADD CONSTRAINT "ignored_source_keys_manualOperationId_fkey" FOREIGN KEY ("manualOperationId") REFERENCES "operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
