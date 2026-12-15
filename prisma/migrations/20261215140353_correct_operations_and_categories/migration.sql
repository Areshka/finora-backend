-- AlterTable
ALTER TABLE "operations" ALTER COLUMN "sourceKey" DROP NOT NULL,
ALTER COLUMN "importId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ignored_source_keys" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ignored_source_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ignored_source_keys_userId_sourceKey_idx" ON "ignored_source_keys"("userId", "sourceKey");

-- CreateIndex
CREATE INDEX "operations_userId_importId_idx" ON "operations"("userId", "importId");

-- AddForeignKey
ALTER TABLE "ignored_source_keys" ADD CONSTRAINT "ignored_source_keys_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A category name is unique per account regardless of case; Prisma cannot express this index
CREATE UNIQUE INDEX "categories_userId_lower_name_key" ON "categories"("userId", lower("name"));
