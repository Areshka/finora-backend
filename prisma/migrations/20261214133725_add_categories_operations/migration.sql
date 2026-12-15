-- CreateEnum
CREATE TYPE "OperationType" AS ENUM ('EXPENSE', 'INCOME', 'TRANSFER');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "categoriesSeededAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operations" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "OperationType" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "occurredAt" TIMESTAMP(0) NOT NULL,
    "cardLast4" VARCHAR(4),
    "description" TEXT NOT NULL,
    "bankCategory" TEXT NOT NULL,
    "categoryId" UUID,
    "sourceKey" TEXT NOT NULL,
    "importId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payee_categories" (
    "userId" UUID NOT NULL,
    "payee" TEXT NOT NULL,
    "categoryId" UUID NOT NULL,

    CONSTRAINT "payee_categories_pkey" PRIMARY KEY ("userId","payee")
);

-- CreateIndex
CREATE UNIQUE INDEX "categories_userId_name_key" ON "categories"("userId", "name");

-- CreateIndex
CREATE INDEX "operations_userId_occurredAt_idx" ON "operations"("userId", "occurredAt");

-- CreateIndex
CREATE INDEX "operations_userId_sourceKey_idx" ON "operations"("userId", "sourceKey");

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operations" ADD CONSTRAINT "operations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operations" ADD CONSTRAINT "operations_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payee_categories" ADD CONSTRAINT "payee_categories_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payee_categories" ADD CONSTRAINT "payee_categories_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
